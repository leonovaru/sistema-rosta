import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roundMoney } from "../functions/_lib/finance.js";
import { allocateIncome, calculateBucketBalances } from "../functions/_lib/income-buckets.js";

test("roundMoney rounds positive half-cent values consistently and keeps sub-half cents below a cent",()=>{
 assert.equal(roundMoney(1.005),1.01);
 assert.equal(roundMoney(10.005),10.01);
 assert.equal(roundMoney(1.004),1);
 assert.equal(roundMoney(0.004),0);
 assert.equal(roundMoney(-1.005),-1.01);
});

test("income allocation normalizes the source amount before distributing cents",()=>{
 const rows=allocateIncome(1.005,[{id:"a",percentage:50},{id:"b",percentage:50}]);
 assert.deepEqual(rows,[{bucket_id:"a",percentage:50,amount:0.51},{bucket_id:"b",percentage:50,amount:0.5}]);
 assert.equal(rows.reduce((sum,row)=>sum+row.amount,0),1.01);
});

test("bucket balances return cent-normalized totals",()=>{
 const rows=calculateBucketBalances(
  [{id:"b",active:1}],
  [{bucket_id:"b",amount:1.005}],
  [{bucket_id:"b",amount:0.004}],
  [{source_bucket_id:"b",amount:0.004}]
 );
 assert.equal(rows[0].allocated,1.01);
 assert.equal(rows[0].spent,0);
 assert.equal(rows[0].transferred,0);
 assert.equal(rows[0].balance,1.01);
});

test("income and expense endpoints use shared cent normalization before ledger writes",()=>{
 const income=readFileSync(new URL("../functions/api/income.js",import.meta.url),"utf8");
 const finance=readFileSync(new URL("../functions/api/finance.js",import.meta.url),"utf8");
 const irregular=readFileSync(new URL("../functions/api/finance/irregular-expenses.js",import.meta.url),"utf8");
 const forecast=readFileSync(new URL("../functions/api/finance/forecast.js",import.meta.url),"utf8");
 const settings=readFileSync(new URL("../functions/api/settings.js",import.meta.url),"utf8");
 const budget=readFileSync(new URL("../functions/api/finance/budget.js",import.meta.url),"utf8");
 const revenue=readFileSync(new URL("../functions/api/finance/revenue-plan.js",import.meta.url),"utf8");
 const reserves=readFileSync(new URL("../functions/api/finance/reserves.js",import.meta.url),"utf8");
 assert.ok(income.includes("amount=roundMoney(body.amount)"));
 assert.ok(income.includes("const amount = roundMoney(body?.amount)"));
 assert.ok(finance.includes("const amount=roundMoney(raw)"));
 assert.ok(irregular.includes("amount=roundMoney(b.amount)"));
 assert.ok(forecast.includes("const amount=roundMoney(body.amount)"));
 assert.ok(forecast.includes("amount=roundMoney(body?.amount)"));
 assert.ok(settings.includes("const target = roundMoney(body?.monthly_target)"));
 assert.ok(budget.includes("amount=roundMoney(body?.planned_amount)"));
 assert.ok(revenue.includes("const amount=value=>{const n=roundMoney(value)"));
 assert.ok(reserves.includes("target=roundMoney(b.target_amount)"));
});
