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
