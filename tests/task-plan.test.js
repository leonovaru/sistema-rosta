import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTaskPlan } from "../functions/_lib/task-plan.js";

test("normalizes a valid proposal without persisting or marking steps complete",()=>{
 const result=normalizeTaskPlan([{title:"Собрать исходные данные",minutes:25},{title:"Проверить расчёт",minutes:40}]);
 assert.deepEqual(result,{ok:true,steps:[{title:"Собрать исходные данные",estimated_minutes:25},{title:"Проверить расчёт",estimated_minutes:40}]});
});
test("rejects empty, excessive, blank and invalid-duration proposals",()=>{
 assert.equal(normalizeTaskPlan([]).ok,false);
 assert.equal(normalizeTaskPlan(Array.from({length:9},(_,i)=>({title:"Шаг "+i,minutes:10}))).ok,false);
 assert.equal(normalizeTaskPlan([{title:" ",minutes:10}]).ok,false);
 assert.equal(normalizeTaskPlan([{title:"Шаг",minutes:4}]).ok,false);
 assert.equal(normalizeTaskPlan([{title:"Шаг",minutes:10001}]).ok,false);
});
test("trims and bounds step titles",()=>{
 const result=normalizeTaskPlan([{title:"  "+ "А".repeat(220),minutes:15}]);
 assert.equal(result.steps[0].title.length,180);
});
