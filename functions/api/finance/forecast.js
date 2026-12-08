import { json, requireUser, readJson, newId } from "../../_lib/auth.js";
import { addDays, roundMoney } from "../../_lib/finance.js";
import { buildCashflowForecast } from "../../_lib/cashflow-forecast.js";
import { buildVariableExpenseForecast } from "../../_lib/variable-expense-forecast.js";
import { buildMonthlyVariableExpenseSchedule } from "../../_lib/monthly-variable-expense-schedule.js";
import { detectVariableRecurringExpenses } from "../../_lib/variable-recurring-expenses.js";
import { buildDealCashflowScenarios } from "../../_lib/deal-cashflow-scenarios.js";
import { buildFinancialRiskActions, buildRiskSalesPlan } from "../../_lib/financial-risk-actions.js";
const DATE=/^\d{4}-\d{2}-\d{2}$/;
function validDate(v){if(!DATE.test(v))return false;const d=new Date(v+"T12:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
function shiftMonth(date,delta){const [y,m]=date.slice(0,7).split("-").map(Number),d=new Date(Date.UTC(y,m-1+delta,1,12));return d.toISOString().slice(0,10);}
function todayInZone(zone){const p=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()),o=Object.fromEntries(p.map(x=>[x.type,x.value]));return o.year+"-"+o.month+"-"+o.day;}
async function onRequestGetInternal({request,env}){
 const user=await requireUser(request,env);if(!user)return json({error:"Необходим вход"},401);
 const settings=await env.DB.prepare("SELECT timezone,starting_balance FROM settings WHERE user_id=?").bind(user.id).first(),today=todayInZone(settings?.timezone||"Europe/Moscow"),url=new URL(request.url),horizon=Number(url.searchParams.get("days")||90);
 if(![30,90].includes(horizon))return json({error:"Период прогноза должен быть 30 или 90 дней"},400);
 const end=addDays(today,horizon),monthStart=today.slice(0,7)+"-01";
 const [rawExpenseHistory,budgets]=await Promise.all([
  env.DB.prepare("SELECT e.id,e.title,e.category,e.amount-COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r WHERE r.expense_id=e.id AND r.user_id=e.user_id),0) AS amount,e.spent_on FROM expenses e WHERE e.user_id=? AND e.spent_on>=? AND e.spent_on<? ORDER BY e.spent_on").bind(user.id,shiftMonth(monthStart,-6),monthStart).all(),
  env.DB.prepare("SELECT month,category,planned_amount FROM category_budgets WHERE user_id=? AND month>=? AND month<=?").bind(user.id,today.slice(0,7),addDays(end,0).slice(0,7)).all()
 ]);
 const variableRecurring=detectVariableRecurringExpenses(rawExpenseHistory.results,{today,horizonDays:horizon});
 const matched=new Set(variableRecurring.matched_expense_ids),monthlyTotals=new Map();
 for(const row of rawExpenseHistory.results){if(matched.has(row.id))continue;const key=String(row.category||"Прочее")+"|"+row.spent_on.slice(0,7);monthlyTotals.set(key,(monthlyTotals.get(key)||0)+Number(row.amount||0));}
 const expenseHistory=[...monthlyTotals.entries()].map(([key,total])=>{const [category,month]=key.split("|");return {category,month,total};});
 const variableExpenseForecast=buildVariableExpenseForecast(expenseHistory,{today});
 const variableExpensesByMonth=buildMonthlyVariableExpenseSchedule({historicalCategories:variableExpenseForecast.categories,budgets:budgets.results,today,horizonDays:horizon});
 const [planned,obligations,debts,reserves,goalFundings,goals,irregularExpenses,deals,directions]=await Promise.all([
  env.DB.prepare("SELECT p.*,d.title direction_title,pr.title project_title,cl.name client_name FROM planned_cashflows p LEFT JOIN directions d ON d.id=p.direction_id AND d.user_id=p.user_id LEFT JOIN projects pr ON pr.id=p.project_id AND pr.user_id=p.user_id LEFT JOIN clients cl ON cl.id=p.client_id AND cl.user_id=p.user_id WHERE p.user_id=? AND p.status='planned' AND p.expected_date>=? AND p.expected_date<=? ORDER BY p.expected_date").bind(user.id,today,end).all(),
  env.DB.prepare("SELECT p.*,COALESCE((SELECT GROUP_CONCAT(o.scheduled_due_date, ',') FROM obligation_payment_occurrences o WHERE o.obligation_id=p.id AND o.user_id=p.user_id AND o.status='paid'), '') AS paid_occurrences,COALESCE((SELECT GROUP_CONCAT(o.scheduled_due_date, ',') FROM obligation_payment_occurrences o WHERE o.obligation_id=p.id AND o.user_id=p.user_id AND o.status='unpaid' AND o.scheduled_due_date<p.due_date), '') AS unpaid_occurrences FROM payment_obligations p WHERE p.user_id=? AND p.active=1 AND (p.due_date<=? OR EXISTS(SELECT 1 FROM obligation_payment_occurrences u WHERE u.obligation_id=p.id AND u.user_id=p.user_id AND u.status='unpaid' AND u.scheduled_due_date<p.due_date AND u.scheduled_due_date<=?)) ORDER BY p.due_date").bind(user.id,end,end).all(),
  env.DB.prepare("SELECT d.title,d.balance,d.interest_rate,d.minimum_payment,d.due_day,d.status,COALESCE(p.paid_this_month,0) AS paid_this_month FROM debts d LEFT JOIN (SELECT p.debt_id,SUM(p.amount-COALESCE(r.amount,0)) AS paid_this_month FROM debt_payments p LEFT JOIN debt_payment_reversals r ON r.debt_payment_id=p.id AND r.user_id=p.user_id WHERE p.user_id=? AND p.paid_on>=? AND p.paid_on<=? GROUP BY p.debt_id) p ON p.debt_id=d.id WHERE d.user_id=? AND d.status='open'").bind(user.id,monthStart,today,user.id).all(),
  env.DB.prepare("SELECT title,target_amount,current_amount,monthly_contribution,target_date,active FROM cash_reserves WHERE user_id=?").bind(user.id).all(),
  env.DB.prepare("SELECT COALESCE((SELECT SUM(saved_amount) FROM financial_goals WHERE user_id=?),0)+COALESCE((SELECT SUM(t.amount-COALESCE(r.amount,0)) FROM bucket_funding_transfers t LEFT JOIN bucket_funding_transfer_reversals r ON r.transfer_id=t.id AND r.user_id=t.user_id WHERE t.user_id=? AND t.target_type='goal'),0) AS total").bind(user.id,user.id).first(),
  env.DB.prepare("SELECT g.target_amount,g.monthly_contribution,g.target_date,g.saved_amount+COALESCE((SELECT SUM(t.amount-COALESCE((SELECT SUM(r.amount) FROM bucket_funding_transfer_reversals r WHERE r.transfer_id=t.id AND r.user_id=t.user_id),0)) FROM bucket_funding_transfers t WHERE t.user_id=g.user_id AND t.target_type='goal' AND t.target_id=g.id),0) AS effective_saved_amount FROM financial_goals g WHERE g.user_id=? AND g.status='active' AND g.monthly_contribution>0").bind(user.id).all(),
  env.DB.prepare("SELECT e.id,e.title,e.category,e.amount,e.next_date,e.frequency,e.recurrence_day,COALESCE((SELECT GROUP_CONCAT(o.scheduled_due_date, ',') FROM irregular_expense_payment_occurrences o WHERE o.irregular_expense_id=e.id AND o.user_id=e.user_id AND o.status='unpaid' AND o.scheduled_due_date<e.next_date), '') AS unpaid_occurrences FROM irregular_expenses e WHERE e.user_id=? AND e.active=1 AND (e.next_date<=? OR EXISTS(SELECT 1 FROM irregular_expense_payment_occurrences u WHERE u.irregular_expense_id=e.id AND u.user_id=e.user_id AND u.status='unpaid' AND u.scheduled_due_date<e.next_date AND u.scheduled_due_date<=?)) ORDER BY e.next_date").bind(user.id,end,end).all(),
  env.DB.prepare("SELECT id,title,amount,probability_percent,expected_payment_date expected_close_date FROM deals WHERE user_id=? AND stage NOT IN ('won','lost') AND (expected_payment_date IS NULL OR (expected_payment_date>=? AND expected_payment_date<=?)) ORDER BY expected_payment_date").bind(user.id,today,end).all(),
  env.DB.prepare("SELECT d.id direction_id,d.title,COALESCE(t.share_percent,0) share_percent,COALESCE(t.average_sale_amount,0) average_sale_amount,COALESCE(f.contact_to_lead_percent,40) contact_to_lead_percent,COALESCE(f.lead_to_sale_percent,20) lead_to_sale_percent FROM directions d LEFT JOIN direction_revenue_targets t ON t.direction_id=d.id AND t.user_id=d.user_id LEFT JOIN direction_sales_funnels f ON f.direction_id=d.id AND f.user_id=d.user_id WHERE d.user_id=? ORDER BY d.sort_order,d.id").bind(user.id).all()
 ]);
 const forecast=buildCashflowForecast({today,horizonDays:horizon,startingBalance:settings?.starting_balance||0,planned:planned.results,obligations:obligations.results,debts:debts.results,variableExpensesByMonth,reserves:reserves.results,goalFundings:goalFundings.total,goals:goals.results,irregularExpenses:irregularExpenses.results,variableRecurringEvents:variableRecurring.events});
 const deal_scenarios=buildDealCashflowScenarios({days:forecast.days,deals:deals.results});
 const financial_risk_actions=buildFinancialRiskActions({days:forecast.days,deals:deals.results});
 const risk_sales_plan=buildRiskSalesPlan({risk:financial_risk_actions.first_risk,directions:directions.results,today});
 return json({...forecast,deal_scenarios,financial_risk_actions,risk_sales_plan,planned:planned.results,starting_balance:Number(settings?.starting_balance||0),variable_expense_forecast:variableExpenseForecast,variable_expenses_by_month:variableExpensesByMonth,variable_recurring_expenses:variableRecurring.suggestions,reserves:reserves.results,goal_fundings:Number(goalFundings.total||0),irregular_expenses:irregularExpenses.results});
}
export async function onRequestPost({request,env}){
 const user=await requireUser(request,env);if(!user)return json({error:"Необходим вход"},401);
 const body=await readJson(request),action=String(body?.action||"");
 if(action==="starting_balance"){
  const amount=roundMoney(body.amount);if(!Number.isFinite(amount)||amount<0||amount>1000000000)return json({error:"Укажи корректный остаток"},400);
  await env.DB.prepare("UPDATE settings SET starting_balance=? WHERE user_id=?").bind(amount,user.id).run();return json({ok:true,starting_balance:amount});
 }
 const title=String(body?.title||"").trim(),amount=roundMoney(body?.amount),date=String(body?.expected_date||""),type=String(body?.flow_type||"");
 if(!title||title.length>180||!Number.isFinite(amount)||amount<=0||amount>100000000||!validDate(date)||!["income","expense"].includes(type))return json({error:"Проверь название, сумму, дату и тип записи"},400);
 const settings=await env.DB.prepare("SELECT timezone FROM settings WHERE user_id=?").bind(user.id).first();
 if(date<todayInZone(settings?.timezone||"Europe/Moscow"))return json({error:"Нельзя планировать запись на прошедшую дату"},400);
 const directionId=body.direction_id?String(body.direction_id):null;
 if(directionId&&!await env.DB.prepare("SELECT id FROM directions WHERE id=? AND user_id=?").bind(directionId,user.id).first())return json({error:"Направление не найдено"},404);
 const id=newId();
 await env.DB.prepare("INSERT INTO planned_cashflows (id,user_id,direction_id,flow_type,title,amount,expected_date,note) VALUES (?,?,?,?,?,?,?,?)").bind(id,user.id,directionId,type,title,amount,date,String(body.note||"").slice(0,500)).run();
 return json({ok:true,id},201);
}
export async function onRequestDelete({request,env}){
 const user=await requireUser(request,env);if(!user)return json({error:"Необходим вход"},401);
 const body=await readJson(request),id=String(body?.id||"");if(!id)return json({error:"Не указана запись"},400);
 const result=await env.DB.prepare("DELETE FROM planned_cashflows WHERE id=? AND user_id=?").bind(id,user.id).run();
 if(!result.meta.changes)return json({error:"Плановая запись не найдена"},404);
 return json({ok:true});
}


// Temporary preview diagnostics: turn uncaught Worker exceptions into readable API errors.
export async function onRequestGet(context) {
  try {
    return await onRequestGetInternal(context);
  } catch (error) {
    console.error("[functions/api/finance/forecast.js] GET failed", error?.stack || error);
    return json({ error: "Ошибка при формировании данных", diagnostic: String(error?.stack || error?.message || error).slice(0, 4000) }, 500);
  }
}
