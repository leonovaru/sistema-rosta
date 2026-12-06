import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {DatabaseSync} from "node:sqlite";

const root=join(dirname(fileURLToPath(import.meta.url)),"..");

test("base schema and every ordered D1 migration apply to a clean SQLite database",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec(readFileSync(join(root,"schema.sql"),"utf8"));
  const migrations=readdirSync(join(root,"migrations"))
   .filter(name=>/^[0-9]+_.+\.sql$/.test(name))
   .sort((a,b)=>a.localeCompare(b));
  assert.ok(migrations.length>=50,"expected the complete migration history");
  for(const name of migrations){
   try{db.exec(readFileSync(join(root,"migrations",name),"utf8"));}
   catch(error){throw new Error(`Migration ${name} failed: ${error.message}`);}
  }
  const settingsColumns=db.prepare("PRAGMA table_info(settings)").all();
  const planningBufferColumn=settingsColumns.find(column=>column.name==="daily_planning_buffer_percent");
  assert.ok(planningBufferColumn,"missing configurable daily planning buffer");
  assert.equal(String(planningBufferColumn.dflt_value),"10");
  const planningModeColumn=settingsColumns.find(column=>column.name==="planning_mode");
  assert.ok(planningModeColumn,"missing optional gentle planning mode");
  assert.equal(String(planningModeColumn.dflt_value),"'standard'");
  const reviewColumns=db.prepare("PRAGMA table_info(weekly_planning_reviews)").all().map(column=>column.name);
  assert.ok(reviewColumns.includes("focus_type")&&reviewColumns.includes("focus_id"),"weekly review focus target columns missing");
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name);
  for(const name of ["task_time_entries","daily_task_allocations","daily_block_logs","planned_cashflow_realizations","planned_cashflows","clients","projects","deals","weekly_planning_reviews"]){
   assert.ok(tables.includes(name),`missing table ${name}`);
  }
  const triggers=db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all().map(row=>row.name);
  for(const name of ["trg_cashflow_realization_before_insert","trg_cashflow_realization_after_insert","trg_cashflow_realization_after_delete","trg_cashflow_income_amount_guard","trg_cashflow_expense_amount_guard","trg_bucket_expense_balance_insert","trg_bucket_debt_payment_balance_insert","trg_bucket_obligation_payment_balance_insert","trg_debt_payment_balance_before_insert","trg_debt_payment_balance_after_insert","trg_bucket_allocation_validate_insert","trg_bucket_allocation_balance_update","trg_bucket_allocation_balance_delete","trg_income_amount_allocation_guard"]){
   assert.ok(triggers.includes(name),`missing trigger ${name}`);
  }
  db.prepare("INSERT INTO users(id,email,password_hash,password_salt) VALUES(?,?,?,?)").run("u1","u1@example.test","hash","salt");
  db.prepare("INSERT INTO projects(id,user_id,title) VALUES(?,?,?)").run("project1","u1","Проект");
  db.prepare("INSERT INTO planned_cashflows(id,user_id,flow_type,title,amount,expected_date,project_id) VALUES(?,?,?,?,?,?,?)").run("plan1","u1","income","Этап проекта",1000,"2026-12-01","project1");
  db.prepare("INSERT INTO income_entries(id,user_id,amount,received_on,project_id) VALUES(?,?,?,?,?)").run("income1","u1",600,"2026-11-16","project1");
  db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,income_entry_id,amount) VALUES(?,?,?,?,?)").run("real1","u1","plan1","income1",600);
  assert.equal(db.prepare("SELECT status FROM planned_cashflows WHERE id='plan1'").get().status,"planned");
  assert.throws(()=>db.prepare("UPDATE income_entries SET amount=1200 WHERE id='income1'").run(),/Изменение суммы превысит плановый платёж/);
  db.prepare("UPDATE income_entries SET amount=1000 WHERE id='income1'").run();
  assert.equal(db.prepare("SELECT amount FROM planned_cashflow_realizations WHERE id='real1'").get().amount,1000);
  assert.equal(db.prepare("SELECT status FROM planned_cashflows WHERE id='plan1'").get().status,"realized");
  db.prepare("DELETE FROM income_entries WHERE id='income1'").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM planned_cashflow_realizations WHERE id='real1'").get().count,0);
  assert.equal(db.prepare("SELECT status FROM planned_cashflows WHERE id='plan1'").get().status,"planned");
  db.prepare("INSERT INTO income_entries(id,user_id,amount,received_on,project_id) VALUES(?,?,?,?,?)").run("income2","u1",1200,"2026-11-17","project1");
  assert.throws(()=>db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,income_entry_id,amount) VALUES(?,?,?,?,?)").run("real2","u1","plan1","income2",1200),/Плановый платёж недоступен или превышен/);
  // A valid actual can be linked once; unique indexes protect duplicate/concurrent links.
  db.prepare("INSERT INTO planned_cashflows(id,user_id,flow_type,title,amount,expected_date,project_id) VALUES(?,?,?,?,?,?,?)").run("plan2","u1","income","Другой этап",1500,"2026-12-02","project1");
  db.prepare("INSERT INTO planned_cashflows(id,user_id,flow_type,title,amount,expected_date,project_id) VALUES(?,?,?,?,?,?,?)").run("plan3","u1","income","Третий этап",1500,"2026-12-03","project1");
  db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,income_entry_id,amount) VALUES(?,?,?,?,?)").run("real2","u1","plan2","income2",1200);
  assert.throws(()=>db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,income_entry_id,amount) VALUES(?,?,?,?,?)").run("real_duplicate","u1","plan3","income2",1200),/UNIQUE constraint failed|Период обязательства уже оплачен/);
  assert.throws(()=>db.prepare("UPDATE planned_cashflow_realizations SET amount=1199 WHERE id='real2'").run(),/Связь не соответствует фактической операции/);
  // A realization must match the actual operation's amount, project, owner and flow type.
  db.prepare("INSERT INTO income_entries(id,user_id,amount,received_on,project_id) VALUES(?,?,?,?,?)").run("income3","u1",1000,"2026-11-18","project1");
  assert.throws(()=>db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,income_entry_id,amount) VALUES(?,?,?,?,?)").run("real_wrong_amount","u1","plan3","income3",900),/Связь не соответствует фактической операции/);
  db.prepare("INSERT INTO users(id,email,password_hash,password_salt) VALUES(?,?,?,?)").run("u2","u2@example.test","hash","salt");
  db.prepare("INSERT INTO income_entries(id,user_id,amount,received_on) VALUES(?,?,?,?)").run("income_other_user","u2",100,"2026-11-19");
  assert.throws(()=>db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,income_entry_id,amount) VALUES(?,?,?,?,?)").run("real_wrong_owner","u1","plan3","income_other_user",100),/Связь не соответствует фактической операции/);
  db.prepare("INSERT INTO planned_cashflows(id,user_id,flow_type,title,amount,expected_date,project_id) VALUES(?,?,?,?,?,?,?)").run("wrong_type_plan","u1","expense","Неверный тип",1500,"2026-12-04","project1");
  assert.throws(()=>db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,income_entry_id,amount) VALUES(?,?,?,?,?)").run("real_wrong_type","u1","wrong_type_plan","income3",1000),/Связь не соответствует фактической операции/);
  // Expense realizations follow the same partial/full, amount-sync and delete rules.
  db.prepare("INSERT INTO planned_cashflows(id,user_id,flow_type,title,amount,expected_date,project_id) VALUES(?,?,?,?,?,?,?)").run("expense_plan","u1","expense","Расход проекта",500,"2026-12-10","project1");
  db.prepare("INSERT INTO expenses(id,user_id,title,amount,spent_on,project_id) VALUES(?,?,?,?,?,?)").run("expense_actual","u1","Первая часть",300,"2026-11-16","project1");
  db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,expense_id,amount) VALUES(?,?,?,?,?)").run("expense_real","u1","expense_plan","expense_actual",300);
  assert.equal(db.prepare("SELECT status FROM planned_cashflows WHERE id='expense_plan'").get().status,"planned");
  assert.throws(()=>db.prepare("UPDATE expenses SET amount=600 WHERE id='expense_actual'").run(),/Изменение суммы превысит плановый платёж/);
  assert.equal(db.prepare("SELECT amount FROM expenses WHERE id='expense_actual'").get().amount,300);
  db.prepare("UPDATE expenses SET amount=500 WHERE id='expense_actual'").run();
  assert.equal(db.prepare("SELECT amount FROM planned_cashflow_realizations WHERE id='expense_real'").get().amount,500);
  assert.equal(db.prepare("SELECT status FROM planned_cashflows WHERE id='expense_plan'").get().status,"realized");
  db.prepare("DELETE FROM expenses WHERE id='expense_actual'").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM planned_cashflow_realizations WHERE id='expense_real'").get().count,0);
  assert.equal(db.prepare("SELECT status FROM planned_cashflows WHERE id='expense_plan'").get().status,"planned");

  // Partial payment deletion must reopen a plan, while a cancelled plan stays cancelled.
  db.prepare("INSERT INTO planned_cashflows(id,user_id,flow_type,title,amount,expected_date) VALUES(?,?,?,?,?,?)").run("cancelled_plan","u1","expense","Отменённый платёж",100,"2026-12-11");
  db.prepare("UPDATE planned_cashflows SET status='cancelled' WHERE id='cancelled_plan'").run();
  db.prepare("INSERT INTO expenses(id,user_id,title,amount,spent_on) VALUES(?,?,?,?,?)").run("cancelled_expense","u1","Старый расход",50,"2026-11-16");
  assert.throws(()=>db.prepare("INSERT INTO planned_cashflow_realizations(id,user_id,planned_cashflow_id,expense_id,amount) VALUES(?,?,?,?,?)").run("cancelled_real","u1","cancelled_plan","cancelled_expense",50),/Плановый платёж недоступен или превышен|Связь не соответствует фактической операции/);
   // Bucket spending is guarded in SQLite across expenses and both payment types.
   db.prepare("INSERT INTO income_buckets(id,user_id,title,percentage) VALUES(?,?,?,?)").run("bucket_test","u1","Тестовая корзина",100);
   db.prepare("INSERT INTO income_entries(id,user_id,amount,received_on) VALUES(?,?,?,?)").run("bucket_income","u1",100,"2026-11-20");
   db.prepare("INSERT INTO income_bucket_allocations(id,user_id,income_id,bucket_id,percentage,amount) VALUES(?,?,?,?,?,?)").run("bucket_alloc","u1","bucket_income","bucket_test",100,100);
   db.prepare("INSERT INTO debts(id,user_id,title,initial_amount,balance) VALUES(?,?,?,?,?)").run("debt_test","u1","Долг",100,100);
   db.prepare("INSERT INTO payment_obligations(id,user_id,title,amount,due_date) VALUES(?,?,?,?,?)").run("obligation_test","u1","Платёж",50,"2026-12-01");
   db.prepare("INSERT INTO obligation_payments(id,user_id,obligation_id,amount,paid_on,scheduled_due_date) VALUES(?,?,?,?,?,?)").run("obligation_once","u1","obligation_test",1,"2026-11-20","2026-12-01");
   assert.throws(()=>db.prepare("INSERT INTO obligation_payments(id,user_id,obligation_id,amount,paid_on,scheduled_due_date) VALUES(?,?,?,?,?,?)").run("obligation_twice","u1","obligation_test",1,"2026-11-20","2026-12-01"),/UNIQUE constraint failed|Период обязательства уже оплачен/);
   db.prepare("INSERT INTO expenses(id,user_id,title,amount,spent_on,bucket_id) VALUES(?,?,?,?,?,?)").run("bucket_expense","u1","Расход",60,"2026-11-20","bucket_test");
   db.prepare("INSERT INTO debt_payments(id,user_id,debt_id,amount,paid_on,bucket_id) VALUES(?,?,?,?,?,?)").run("bucket_debt_payment","u1","debt_test",30,"2026-11-20","bucket_test");
   assert.throws(()=>db.prepare("INSERT INTO obligation_payments(id,user_id,obligation_id,amount,paid_on,bucket_id) VALUES(?,?,?,?,?,?)").run("bucket_obligation_payment","u1","obligation_test",11,"2026-11-20","bucket_test"),/Недостаточно средств в корзине/);
   assert.throws(()=>db.prepare("UPDATE expenses SET amount=71 WHERE id='bucket_expense'").run(),/Недостаточно средств в корзине/);
   assert.equal(db.prepare("SELECT amount FROM expenses WHERE id='bucket_expense'").get().amount,60);
   assert.equal(db.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM debt_payments WHERE user_id='u1' AND bucket_id='bucket_test'").get().total,30);
   assert.equal(db.prepare("SELECT balance FROM debts WHERE id='debt_test'").get().balance,70);
   assert.throws(()=>db.prepare("INSERT INTO debt_payments(id,user_id,debt_id,amount,paid_on) VALUES(?,?,?,?,?)").run("debt_overpay","u1","debt_test",71,"2026-11-21"),/Платёж превышает текущий остаток долга или долг уже закрыт/);

   // A recorded spend cannot be invalidated by shrinking/deleting its source allocation.
   assert.throws(()=>db.prepare("UPDATE income_bucket_allocations SET amount=89 WHERE id='bucket_alloc'").run(),/Нельзя изменить распределение|Распределение не соответствует/);
   assert.throws(()=>db.prepare("DELETE FROM income_bucket_allocations WHERE id='bucket_alloc'").run(),/Нельзя удалить распределение/);
   assert.throws(()=>db.prepare("UPDATE income_entries SET amount=99 WHERE id='bucket_income'").run(),/Сумма дохода меньше уже распределенных средств/);
   assert.throws(()=>db.prepare("DELETE FROM income_entries WHERE id='bucket_income'").run(),/Нельзя удалить распределение/);
   assert.throws(()=>db.prepare("DELETE FROM income_buckets WHERE id='bucket_test'").run(),/Нельзя удалить распределение/);
   assert.equal(db.prepare("SELECT amount FROM income_bucket_allocations WHERE id='bucket_alloc'").get().amount,100);
   assert.equal(db.prepare("SELECT amount FROM income_entries WHERE id='bucket_income'").get().amount,100);
   // Removing an expense restores only its bucket availability and reverses linked planned cashflow.
   assert.equal(db.prepare("SELECT 100 - SUM(amount) AS available FROM (SELECT amount FROM expenses WHERE user_id='u1' AND bucket_id='bucket_test' UNION ALL SELECT amount FROM debt_payments WHERE user_id='u1' AND bucket_id='bucket_test' UNION ALL SELECT amount FROM obligation_payments WHERE user_id='u1' AND bucket_id='bucket_test')").get().available,10);
   db.prepare("DELETE FROM expenses WHERE id='bucket_expense' AND user_id='u1'").run();
   assert.equal(db.prepare("SELECT 100 - SUM(amount) AS available FROM (SELECT amount FROM expenses WHERE user_id='u1' AND bucket_id='bucket_test' UNION ALL SELECT amount FROM debt_payments WHERE user_id='u1' AND bucket_id='bucket_test' UNION ALL SELECT amount FROM obligation_payments WHERE user_id='u1' AND bucket_id='bucket_test')").get().available,70);
   assert.equal(db.prepare("SELECT COUNT(*) AS count FROM expenses WHERE id='bucket_expense'").get().count,0);
   // Reversing a debt payment restores principal and the original bucket exactly once.
   db.prepare("INSERT INTO debt_payment_reversals(id,user_id,debt_payment_id,amount,reversed_on,reason,request_id) VALUES(?,?,?,?,?,?,?)").run("debt_reverse_test","u1","bucket_debt_payment",30,"2026-11-22","Проверка отмены платежа","debt-reversal-request-001");
   assert.equal(db.prepare("SELECT balance FROM debts WHERE id='debt_test'").get().balance,100);
   assert.equal(db.prepare("SELECT amount FROM debt_payment_bucket_net WHERE user_id='u1' AND bucket_id='bucket_test'").get().amount,0);
   assert.throws(()=>db.prepare("INSERT INTO debt_payment_reversals(id,user_id,debt_payment_id,amount,reversed_on,reason) VALUES(?,?,?,?,?,?)").run("debt_reverse_duplicate","u1","bucket_debt_payment",30,"2026-11-23","Повторная отмена"),/UNIQUE constraint failed/);
   assert.equal(db.prepare("SELECT balance FROM debts WHERE id='debt_test'").get().balance,100);
   assert.equal(db.prepare("SELECT COUNT(*) AS count FROM debt_payment_reversals WHERE debt_payment_id='bucket_debt_payment'").get().count,1);


    // Editing debt terms must not rewrite principal, current balance or payment history.
    db.prepare("UPDATE debts SET title=?,interest_rate=?,minimum_payment=?,due_day=?,notes=?,updated_at=datetime('now') WHERE id=? AND user_id=?").run("Долг с новыми условиями",18.5,15,12,"Уточнённый график","debt_test","u1");
    const editedDebt=db.prepare("SELECT initial_amount,balance,title,interest_rate,minimum_payment,due_day,notes FROM debts WHERE id='debt_test'").get();
    assert.deepEqual({...editedDebt},{initial_amount:100,balance:100,title:"Долг с новыми условиями",interest_rate:18.5,minimum_payment:15,due_day:12,notes:"Уточнённый график"});
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM debt_payments WHERE debt_id='debt_test'").get().count,1);

   // Malformed cross-tenant reversal rows must not reduce another account's bucket net.
   // Drop only the insertion guard to model legacy/corrupt data; the view must remain safe.
   db.prepare("INSERT INTO debt_payments(id,user_id,debt_id,amount,paid_on,bucket_id) VALUES(?,?,?,?,?,?)")
    .run("debt_payment_cross_owner","u1","debt_test",10,"2026-11-24","bucket_test");
   db.exec("DROP TRIGGER trg_debt_payment_reversal_before_insert");
   db.prepare("INSERT INTO debt_payment_reversals(id,user_id,debt_payment_id,amount,reversed_on,reason) VALUES(?,?,?,?,?,?)")
    .run("debt_reversal_cross_owner","u2","debt_payment_cross_owner",10,"2026-11-25","Некорректная межпользовательская отмена");
   assert.equal(db.prepare("SELECT amount FROM debt_payment_bucket_net WHERE user_id='u1' AND bucket_id='bucket_test'").get().amount,10);

   db.prepare("INSERT INTO obligation_payments(id,user_id,obligation_id,amount,paid_on,scheduled_due_date,bucket_id) VALUES(?,?,?,?,?,?,?)")
    .run("obligation_payment_cross_owner","u1","obligation_test",5,"2026-11-26","2027-01-01","bucket_test");
   db.exec("DROP TRIGGER trg_obligation_payment_reversal_before_insert");
   db.prepare("INSERT INTO obligation_payment_reversals(id,user_id,obligation_payment_id,amount,reversed_on,reason) VALUES(?,?,?,?,?,?)")
    .run("obligation_reversal_cross_owner","u2","obligation_payment_cross_owner",5,"2026-11-27","Некорректная межпользовательская отмена");
   assert.equal(db.prepare("SELECT amount FROM obligation_payment_bucket_net WHERE user_id='u1' AND bucket_id='bucket_test'").get().amount,5);

   db.prepare("INSERT INTO cash_reserves(id,user_id,title,target_amount,current_amount) VALUES(?,?,?,?,?)")
    .run("reserve_cross_owner","u1","Резерв для проверки",100,0);
   db.prepare("INSERT INTO bucket_funding_transfers(id,user_id,source_bucket_id,target_type,target_id,amount,transferred_on,note,request_id) VALUES(?,?,?,?,?,?,?,?,?)")
    .run("transfer_cross_owner","u1","bucket_test","reserve","reserve_cross_owner",20,"2026-11-28","Тест изоляции","transfer-cross-owner-request");
   db.exec("DROP TRIGGER trg_funding_reversal_validate");
   db.prepare("INSERT INTO bucket_funding_transfer_reversals(id,user_id,transfer_id,amount,reversed_on,reason,request_id) VALUES(?,?,?,?,?,?,?)")
    .run("transfer_reversal_cross_owner","u2","transfer_cross_owner",20,"2026-11-29","Некорректная межпользовательская отмена","transfer-reversal-cross-owner-request");
   assert.equal(db.prepare("SELECT amount FROM bucket_funding_transfer_net WHERE user_id='u1' AND source_bucket_id='bucket_test'").get().amount,20);
   assert.equal(db.prepare("SELECT current_amount FROM cash_reserves WHERE id='reserve_cross_owner' AND user_id='u1'").get().current_amount,20);

   // Goal funding caps must ignore malformed reversals owned by another tenant.
   db.prepare("INSERT INTO financial_goals(id,user_id,title,target_amount,saved_amount) VALUES(?,?,?,?,?)")
    .run("goal_cross_owner","u1","Цель для проверки",10,0);
   db.prepare("INSERT INTO bucket_funding_transfers(id,user_id,source_bucket_id,target_type,target_id,amount,transferred_on,note,request_id) VALUES(?,?,?,?,?,?,?,?,?)")
    .run("goal_transfer_cross_owner","u1","bucket_test","goal","goal_cross_owner",8,"2026-11-30","Тест лимита цели","goal-transfer-cross-owner-request");
   db.prepare("INSERT INTO bucket_funding_transfer_reversals(id,user_id,transfer_id,amount,reversed_on,reason,request_id) VALUES(?,?,?,?,?,?,?)")
    .run("goal_reversal_cross_owner","u2","goal_transfer_cross_owner",8,"2026-12-01","Некорректная межпользовательская отмена","goal-reversal-cross-owner-request");
   assert.equal(db.prepare("SELECT amount FROM bucket_funding_transfer_net WHERE user_id='u1' AND source_bucket_id='bucket_test'").get().amount,28);
   assert.throws(()=>db.prepare("INSERT INTO bucket_funding_transfers(id,user_id,source_bucket_id,target_type,target_id,amount,transferred_on,note,request_id) VALUES(?,?,?,?,?,?,?,?,?)")
    .run("goal_transfer_over_cap","u1","bucket_test","goal","goal_cross_owner",5,"2026-12-02","Попытка превысить лимит","goal-transfer-over-cap-request"),/Перевод превысит целевую сумму цели/);
   assert.equal(db.prepare("SELECT COUNT(*) AS count FROM bucket_funding_transfers WHERE user_id='u1' AND target_type='goal' AND target_id='goal_cross_owner'").get().count,1);





  // Historical financial attribution must survive subsequent client/project renames.
  db.prepare("INSERT INTO clients(id,user_id,name,status) VALUES(?,?,?,?)").run("client1","u1","Старое имя клиента","active");
  db.prepare("UPDATE projects SET client_id=?,title=?,status=? WHERE id=? AND user_id=?").run("client1","Старое название проекта","active","project1","u1");
  db.prepare("INSERT INTO income_entries(id,user_id,amount,received_on,note,client_id,project_id,client_id_snapshot,client_name_snapshot,project_id_snapshot,project_title_snapshot) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
   .run("income_history","u1",500,"2026-11-16","", "client1","project1","client1","Старое имя клиента","project1","Старое название проекта");
  db.prepare("INSERT INTO expenses(id,user_id,title,amount,spent_on,client_id,project_id,client_id_snapshot,client_name_snapshot,project_id_snapshot,project_title_snapshot) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
   .run("expense_history","u1","Расход",100,"2026-11-16","client1","project1","client1","Старое имя клиента","project1","Старое название проекта");
  db.prepare("UPDATE clients SET name='Новое имя клиента' WHERE id='client1'").run();
  db.prepare("UPDATE projects SET title='Новое название проекта' WHERE id='project1'").run();
  const historicalIncome=db.prepare("SELECT client_name_snapshot,project_title_snapshot FROM income_entries WHERE id='income_history'").get();
  const historicalExpense=db.prepare("SELECT client_name_snapshot,project_title_snapshot FROM expenses WHERE id='expense_history'").get();
  assert.deepEqual({...historicalIncome},{client_name_snapshot:"Старое имя клиента",project_title_snapshot:"Старое название проекта"});
  assert.deepEqual({...historicalExpense},{client_name_snapshot:"Старое имя клиента",project_title_snapshot:"Старое название проекта"});

  // An active task timer blocks archiving its client/project at the SQL update boundary.
  db.prepare("INSERT INTO tasks(id,user_id,title,client_id,project_id,status) VALUES(?,?,?,?,?,?)").run("task_archive","u1","Работа","client1","project1","doing");
  db.prepare("INSERT INTO task_time_entries(id,user_id,task_id,started_at) VALUES(?,?,?,?)").run("timer_archive","u1","task_archive","2026-11-16T10:00:00Z");
  const archiveClient=db.prepare("UPDATE clients SET status='closed' WHERE id=? AND user_id=? AND NOT EXISTS (SELECT 1 FROM task_time_entries e JOIN tasks t ON t.id=e.task_id AND t.user_id=e.user_id LEFT JOIN projects p ON p.id=t.project_id AND p.user_id=t.user_id WHERE e.user_id=clients.user_id AND e.ended_at IS NULL AND (t.client_id=clients.id OR p.client_id=clients.id))").run("client1","u1");
  const archiveProject=db.prepare("UPDATE projects SET status='archived' WHERE id=? AND user_id=? AND NOT EXISTS (SELECT 1 FROM task_time_entries e JOIN tasks t ON t.id=e.task_id AND t.user_id=e.user_id WHERE e.user_id=projects.user_id AND e.ended_at IS NULL AND t.project_id=projects.id)").run("project1","u1");
  assert.equal(archiveClient.changes,0);
  assert.equal(archiveProject.changes,0);
  assert.equal(db.prepare("SELECT status FROM clients WHERE id='client1'").get().status,"active");
  assert.equal(db.prepare("SELECT status FROM projects WHERE id='project1'").get().status,"active");
  db.prepare("UPDATE task_time_entries SET ended_at='2026-11-16T10:05:00Z',duration_minutes=5 WHERE id='timer_archive'").run();
  assert.equal(db.prepare("UPDATE clients SET status='closed' WHERE id='client1'").run().changes,1);
  assert.equal(db.prepare("UPDATE projects SET status='archived' WHERE id='project1'").run().changes,1);

 }finally{db.close();}
});


test("two-account task listing never exposes a foreign direction label",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec(readFileSync(join(root,"schema.sql"),"utf8"));
  const migrations=readdirSync(join(root,"migrations"))
   .filter(name=>/^[0-9]+_.+\\.sql$/.test(name))
   .sort((a,b)=>a.localeCompare(b));
  for(const name of migrations)db.exec(readFileSync(join(root,"migrations",name),"utf8"));
  db.prepare("INSERT INTO users(id,email,password_hash,password_salt) VALUES(?,?,?,?)").run("tenant_a","a@example.test","hash","salt");
  db.prepare("INSERT INTO users(id,email,password_hash,password_salt) VALUES(?,?,?,?)").run("tenant_b","b@example.test","hash","salt");
  db.prepare("INSERT INTO directions(id,user_id,title) VALUES(?,?,?)").run("direction_b","tenant_b","Private direction B");
  // Deliberately malformed cross-tenant relation: the FK accepts a globally valid ID,
  // while the row itself remains owned by tenant A.
  db.prepare("INSERT INTO tasks(id,user_id,direction_id,title) VALUES(?,?,?,?)").run("task_a","tenant_a","direction_b","Task A");
  const rows=db.prepare(`
   SELECT t.id,t.title,d.title AS direction_title
   FROM tasks t
   LEFT JOIN directions d ON d.id=t.direction_id AND d.user_id=t.user_id
   WHERE t.user_id=?
  `).all("tenant_a");
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,"task_a");
  assert.equal(rows[0].direction_title,null);
  const unsafe=db.prepare(`
   SELECT t.id,d.title AS direction_title
   FROM tasks t LEFT JOIN directions d ON d.id=t.direction_id
   WHERE t.user_id=?
  `).all("tenant_a");
  assert.equal(unsafe[0].direction_title,"Private direction B");
 }finally{db.close();}
});
