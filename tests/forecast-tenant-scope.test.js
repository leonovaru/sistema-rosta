import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("irregular expense forecast occurrence subqueries stay within the owning account",()=>{
 const source=readFileSync(new URL("../functions/api/finance/forecast.js",import.meta.url),"utf8");
 assert.equal((source.match(/irregular_expense_id=e\.id AND [ou]\.user_id=e\.user_id/g)||[]).length,2);
});
