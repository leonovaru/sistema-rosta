import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWeeklyReview, taskMatchesWeeklyFocus } from "../functions/_lib/weekly-review.js";

test("normalizes a valid weekly focus and trims reflection",()=>{
 assert.deepEqual(normalizeWeeklyReview({selected_focus:"income",reflection:"  Продолжить работу над предложением  "}),{ok:true,selected_focus:"income",reflection:"Продолжить работу над предложением",focus_type:null,focus_id:null});
});
test("defaults an empty review to balanced focus",()=>{
 assert.deepEqual(normalizeWeeklyReview({}),{ok:true,selected_focus:"balanced",reflection:"",focus_type:null,focus_id:null});
});
test("rejects unknown focus and non-text reflection",()=>{
 assert.equal(normalizeWeeklyReview({selected_focus:"unknown"}).ok,false);
 assert.equal(normalizeWeeklyReview({reflection:{unexpected:true}}).ok,false);
});
test("limits reflection to one thousand characters",()=>{
 assert.equal(normalizeWeeklyReview({reflection:"x".repeat(1001)}).ok,false);
 assert.equal(normalizeWeeklyReview({reflection:"x".repeat(1000)}).ok,true);
});

test("accepts a complete focus target and rejects partial or unknown targets",()=>{
 assert.deepEqual(normalizeWeeklyReview({focus_type:"project",focus_id:"p1"}),{ok:true,selected_focus:"balanced",reflection:"",focus_type:"project",focus_id:"p1"});
 assert.equal(normalizeWeeklyReview({focus_type:"project"}).ok,false);
 assert.equal(normalizeWeeklyReview({focus_type:"unknown",focus_id:"x"}).ok,false);
});

test("matches daily tasks to a selected focus or concrete target without overriding other tasks",()=>{
 assert.equal(taskMatchesWeeklyFocus({direction_id:"d1"},{selected_focus:"income"}),true);
 assert.equal(taskMatchesWeeklyFocus({life_area_id:"home"},{selected_focus:"life"}),true);
 assert.equal(taskMatchesWeeklyFocus({project_id:"p1"},{focus_type:"project",focus_id:"p1",selected_focus:"balanced"}),true);
 assert.equal(taskMatchesWeeklyFocus({project_id:"p2"},{focus_type:"project",focus_id:"p1"}),false);
 assert.equal(taskMatchesWeeklyFocus({title:"Обычная задача"},{selected_focus:"balanced"}),false);
});
