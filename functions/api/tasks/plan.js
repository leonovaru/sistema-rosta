import { json, requireUser, readJson, newId } from "../../_lib/auth.js";
import { isTaskAvailableForPlanning } from "../../_lib/task-planning-availability.js";
import { normalizeTaskPlan } from "../../_lib/task-plan.js";

function parseJson(value) {
  if (typeof value !== "string") return value;
  const clean = value.replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "");
  try { return JSON.parse(clean); } catch { return null; }
}
async function getAvailableTask(env,userId,taskId) {
 return env.DB.prepare("SELECT t.id,t.title,t.description,t.status,p.status AS project_status,c.status AS client_status,pc.status AS project_client_status FROM tasks t LEFT JOIN projects p ON p.id=t.project_id AND p.user_id=t.user_id LEFT JOIN clients c ON c.id=t.client_id AND c.user_id=t.user_id LEFT JOIN clients pc ON pc.id=p.client_id AND pc.user_id=p.user_id WHERE t.id=? AND t.user_id=?").bind(taskId,userId).first();
}
export async function onRequestPost({ request, env }) {
 const user=await requireUser(request,env);
 if(!user)return json({error:"Необходим вход"},401);
 if(!env.AI)return json({error:"Для создания плана подключи Workers AI binding AI."},503);
 const body=await readJson(request),taskId=String(body?.task_id||"");
 if(!taskId)return json({error:"Не выбрана задача"},400);
 const task=await getAvailableTask(env,user.id,taskId);
 if(!task)return json({error:"Задача не найдена"},404);
 if(task.status==="done"||!isTaskAvailableForPlanning(task))return json({error:"Нельзя изменять план завершённой задачи или задачи закрытого проекта/клиента"},409);
 try{
  const response=await env.AI.run("@cf/google/gemma-4-26b-a4b-it",{
   messages:[
    {role:"system",content:"Разбей задачу на 2–8 конкретных выполнимых шагов. Каждый шаг должен начинаться с действия и иметь проверяемый результат. Не включай абстрактные советы. Оцени активное рабочее время в минутах. Верни только JSON вида {steps:[{title:string,minutes:integer}]}. Не придумывай, что уже выполнил шаги. Ответ на русском."},
    {role:"user",content:"Задача: "+task.title+(task.description?"\nКонтекст: "+task.description:"")}
   ],
   max_tokens:700,
   temperature:0.2
  });
  const parsed=parseJson(response?.response),normalized=normalizeTaskPlan(parsed?.steps);
  if(!normalized.ok)throw new Error("Invalid plan");
  return json({proposal:{task_id:task.id,steps:normalized.steps},requires_confirmation:true});
 }catch{
  return json({error:"Не удалось составить план задачи. Попробуй ещё раз."},502);
 }
}
export async function onRequestPut({ request, env }) {
 const user=await requireUser(request,env);
 if(!user)return json({error:"Необходим вход"},401);
 const body=await readJson(request)||{},taskId=String(body.task_id||"");
 if(!taskId)return json({error:"Не выбрана задача"},400);
 const task=await getAvailableTask(env,user.id,taskId);
 if(!task)return json({error:"Задача не найдена"},404);
 if(task.status==="done"||!isTaskAvailableForPlanning(task))return json({error:"Нельзя изменять план завершённой задачи или задачи закрытого проекта/клиента"},409);
 const normalized=normalizeTaskPlan(body.steps);
 if(!normalized.ok)return json({error:normalized.error},400);
 const steps=normalized.steps.map((step,index)=>({id:newId(),...step,sort_order:index}));
 const statements=[
  env.DB.prepare("DELETE FROM task_steps WHERE task_id=? AND user_id=?").bind(task.id,user.id),
  ...steps.map(step=>env.DB.prepare("INSERT INTO task_steps (id,task_id,user_id,title,estimated_minutes,sort_order) VALUES (?,?,?,?,?,?)").bind(step.id,task.id,user.id,step.title,step.estimated_minutes,step.sort_order))
 ];
 await env.DB.batch(statements);
 return json({ok:true,steps});
}
