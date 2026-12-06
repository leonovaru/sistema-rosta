import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("project plan never joins a foreign client or direction by id alone",()=>{
 const api=source("functions/api/projects/plan.js");
 assert.match(api,/LEFT JOIN clients c ON c\.id=p\.client_id AND c\.user_id=p\.user_id/);
 assert.match(api,/LEFT JOIN directions d ON d\.id=p\.direction_id AND d\.user_id=p\.user_id/);
 assert.match(api,/WHERE p\.id=\? AND p\.user_id=\?/);
});

test("workspace client and project labels are joined only within the owning account",()=>{
 const api=source("functions/api/workspace.js");
 assert.match(api,/FROM clients c LEFT JOIN directions d ON d\.id=c\.direction_id AND d\.user_id=c\.user_id WHERE c\.user_id=\?/);
 assert.match(api,/FROM projects p LEFT JOIN clients c ON c\.id=p\.client_id AND c\.user_id=p\.user_id LEFT JOIN directions d ON d\.id=p\.direction_id AND d\.user_id=p\.user_id WHERE p\.user_id=\?/);
});


test("task list joins direction labels only within the owning account",()=>{
 const api=source("functions/api/tasks.js");
 assert.match(api,/LEFT JOIN directions d ON d\.id=t\.direction_id AND d\.user_id=t\.user_id/);
 assert.match(api,/WHERE t\.user_id=\?/);
});


test("payment history joins debt and obligation labels only within the owning account",()=>{
 const api=source("functions/api/finance.js");
 assert.match(api,/JOIN debts d ON d\.id=p\.debt_id AND d\.user_id=p\.user_id/);
 assert.match(api,/JOIN payment_obligations o ON o\.id=p\.obligation_id AND o\.user_id=p\.user_id/);
});


test("financial reversal aggregates cannot mix rows across account owners",()=>{
 const finance=source("functions/api/finance.js");
 const irregular=source("functions/api/finance/irregular-expenses.js");
 const buckets=source("functions/api/finance/buckets.js");
 assert.match(finance,/JOIN debt_payments rp ON rp\.id=r\.debt_payment_id AND r\.user_id=rp\.user_id/);
 assert.match(finance,/JOIN obligation_payments p ON p\.id=r\.obligation_payment_id AND r\.user_id=p\.user_id/);
 assert.match(finance,/JOIN bucket_funding_transfers t ON t\.id=r\.transfer_id AND r\.user_id=t\.user_id/);
 assert.match(irregular,/JOIN debt_payments p ON p\.id=r\.debt_payment_id AND r\.user_id=p\.user_id/);
 assert.match(irregular,/JOIN obligation_payments p ON p\.id=r\.obligation_payment_id AND r\.user_id=p\.user_id/);
 assert.match(irregular,/JOIN bucket_funding_transfers t ON t\.id=r\.transfer_id AND r\.user_id=t\.user_id/);
 assert.match(buckets,/LEFT JOIN bucket_funding_transfer_reversals r ON r\.transfer_id=t\.id AND r\.user_id=t\.user_id/);
 assert.match(buckets,/JOIN debt_payments p ON p\.id=r\.debt_payment_id AND p\.user_id=r\.user_id/);
 assert.match(buckets,/JOIN obligation_payments p ON p\.id=r\.obligation_payment_id AND p\.user_id=r\.user_id/);
});


test("planner task and weekly history joins keep direction labels tenant-scoped",()=>{
 const day=source("functions/api/planner/day.js");
 const week=source("functions/api/planner/week.js");
 assert.match(day,/LEFT JOIN directions d ON d\.id=COALESCE\(t\.direction_id,p\.direction_id,c\.direction_id\) AND d\.user_id=t\.user_id/);
 assert.match(day,/LEFT JOIN projects p ON p\.id=t\.project_id AND p\.user_id=t\.user_id/);
 assert.match(day,/LEFT JOIN clients c ON c\.id=t\.client_id AND c\.user_id=t\.user_id/);
 assert.equal((week.match(/LEFT JOIN directions d ON d\.id=COALESCE\(t\.direction_id,p\.direction_id,c\.direction_id\) AND d\.user_id=t\.user_id/g)||[]).length,3);
 assert.match(week,/LEFT JOIN directions d ON d\.id=COALESCE\(t\.direction_id,p\.direction_id\) AND d\.user_id=t\.user_id/);
});

test("dream plan reversal totals only include reversals owned by the payment or transfer owner",()=>{
 const api=source("functions/api/dreams/plan.js");
 assert.match(api,/JOIN debt_payments p ON p\.id=r\.debt_payment_id AND p\.user_id=r\.user_id/);
 assert.match(api,/JOIN obligation_payments p ON p\.id=r\.obligation_payment_id AND p\.user_id=r\.user_id/);
 assert.match(api,/LEFT JOIN bucket_funding_transfer_reversals r ON r\.transfer_id=t\.id AND r\.user_id=t\.user_id/);
});


test("dream funding balance reversal joins and voice task-step labels stay tenant-scoped",()=>{
 const dreams=source("functions/api/dreams.js");
 const voice=source("functions/api/tasks/voice-intake.js");
 assert.match(dreams,/JOIN debt_payments p ON p\.id=r\.debt_payment_id AND p\.user_id=r\.user_id WHERE r\.user_id=g\.user_id AND p\.user_id=g\.user_id/);
 assert.match(dreams,/JOIN obligation_payments p ON p\.id=r\.obligation_payment_id AND p\.user_id=r\.user_id WHERE r\.user_id=g\.user_id AND p\.user_id=g\.user_id/);
 assert.match(voice,/JOIN tasks t ON t\.id=s\.task_id AND t\.user_id=s\.user_id WHERE s\.user_id=\?/);
});

test("financial bucket net views scope reversal rows to the same tenant",()=>{
 const migration=source("migrations/0084_scope_financial_reversal_views.sql");
 assert.match(migration,/JOIN obligation_payments rp ON rp\.id=r\.obligation_payment_id AND rp\.user_id=r\.user_id/);
 assert.match(migration,/ON r\.transfer_id=t\.id AND r\.user_id=t\.user_id/);
 assert.match(migration,/DROP VIEW IF EXISTS obligation_payment_bucket_net/);
 assert.match(migration,/DROP VIEW IF EXISTS bucket_funding_transfer_net/);
});


test("funding transfer guards scope irregular-expense reversals to the same tenant",()=>{
 const migration=source("migrations/0085_scope_funding_transfer_guards.sql");
 const expected=[
  "trg_funding_transfer_validate",
  "trg_funding_transfer_spend_guard_expense",
  "trg_funding_transfer_spend_guard_debt",
  "trg_funding_transfer_spend_guard_obligation",
  "trg_funding_transfer_expense_update",
  "trg_funding_transfer_allocation_update",
  "trg_funding_transfer_allocation_delete"
 ];
 for(const name of expected) assert.match(migration,new RegExp("CREATE TRIGGER IF NOT EXISTS "+name));
 const joins=migration.match(/JOIN expenses e ON e\.id=r\.expense_id AND e\.user_id=r\.user_id/g)||[];
 assert.equal(joins.length,8);
});


test("goal funding cap subtracts only same-owner transfer reversals",()=>{
 const migration=source("migrations/0086_scope_goal_funding_reversal.sql");
 assert.match(migration,/r\.transfer_id=t\.id AND r\.user_id=t\.user_id/);
 assert.match(migration,/t\.user_id=NEW\.user_id AND t\.target_type='goal'/);
 assert.match(migration,/DROP TRIGGER IF EXISTS trg_funding_transfer_goal_cap/);
});


test("debt payment bucket net view scopes reversals to the source payment owner",()=>{
 const migration=source("migrations/0087_scope_debt_payment_net_view.sql");
 assert.match(migration,/JOIN debt_payments rp ON rp\.id=r\.debt_payment_id AND rp\.user_id=r\.user_id/);
 assert.match(migration,/WHERE rp\.user_id=p\.user_id AND rp\.bucket_id=p\.bucket_id/);
 assert.match(migration,/DROP VIEW IF EXISTS debt_payment_bucket_net/);
});
