import test from "node:test";
import assert from "node:assert/strict";
import { calculatePlanningCapacity, applyPlanningMode, additionalOverloadMinutes } from "../functions/_lib/planning-capacity.js";

test("uses ten percent buffer with a fifteen-minute minimum",()=>{
 const result=calculatePlanningCapacity({grossCapacityMinutes:360,bufferPercent:10});
 assert.equal(result.protected_buffer_minutes,36);
 assert.equal(result.plannable_minutes,324);
});
test("applies minimum buffer to shorter workdays",()=>{
 const result=calculatePlanningCapacity({grossCapacityMinutes:120,bufferPercent:10});
 assert.equal(result.protected_buffer_minutes,15);
 assert.equal(result.plannable_minutes,105);
});
test("subtracts completed work and calendar commitments before the buffer",()=>{
 const result=calculatePlanningCapacity({grossCapacityMinutes:360,calendarBusyMinutes:0,completedWorkMinutes:300,bufferPercent:10});
 assert.equal(result.available_before_buffer_minutes,60);
 assert.equal(result.protected_buffer_minutes,36);
 assert.equal(result.plannable_minutes,24);
});
test("never protects more time than remains available",()=>{
 const result=calculatePlanningCapacity({grossCapacityMinutes:360,calendarBusyMinutes:340,bufferPercent:10});
 assert.equal(result.protected_buffer_minutes,20);
 assert.equal(result.plannable_minutes,0);
});
test("zero percent disables the buffer and percentage is bounded",()=>{
 assert.equal(calculatePlanningCapacity({grossCapacityMinutes:360,bufferPercent:0}).plannable_minutes,360);
 assert.equal(calculatePlanningCapacity({grossCapacityMinutes:360,bufferPercent:90}).buffer_percent,25);
});

test("gentle mode reduces planning capacity to sixty percent without changing standard mode",()=>{
 assert.equal(applyPlanningMode(360,"standard"),360);
 assert.equal(applyPlanningMode(360,"gentle"),216);
 assert.equal(applyPlanningMode(121,"gentle"),72);
});

test("reports only the increase over an already existing overload",()=>{
 assert.equal(additionalOverloadMinutes(150,160,100),10);
 assert.equal(additionalOverloadMinutes(150,140,100),0);
 assert.equal(additionalOverloadMinutes(80,120,100),20);
 assert.equal(additionalOverloadMinutes(80,90,100),0);
});
