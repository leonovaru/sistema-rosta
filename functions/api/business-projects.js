import { json, requireUser, readJson, newId } from "../_lib/auth.js";
import { isDirectionSelectable, isClientSelectable } from "../_lib/workspace-entity-availability.js";
import { matchBusinessCatalogDirections } from "../_lib/business-project-crm.js";

async function projectAndStage(env,userId,projectId,stageId){
 const project=await env.DB.prepare("SELECT id,direction_id,active FROM business_projects WHERE id=? AND user_id=?").bind(projectId,userId).first();
 if(!project)return {error:json({error:"Проект направления не найден"},404)};
 const stage=await env.DB.prepare("SELECT id FROM business_project_stages WHERE id=? AND user_id=? AND business_project_id=?").bind(stageId,userId,projectId).first();
 if(!stage)return {error:json({error:"Этап не относится к выбранному проекту"},400)};
 return {project,stage};
}

export async function onRequestGet({request,env}){
 const user=await requireUser(request,env);
 if(!user)return json({error:"Необходим вход"},401);
 const url=new URL(request.url),clientId=url.searchParams.get("client_id");
 const [projects,memberships]=await Promise.all([
  env.DB.prepare(`SELECT bp.*,d.title AS direction_title,
    (SELECT COUNT(*) FROM client_business_projects cbp WHERE cbp.user_id=bp.user_id AND cbp.business_project_id=bp.id AND cbp.status='active') AS active_clients
    FROM business_projects bp JOIN directions d ON d.id=bp.direction_id AND d.user_id=bp.user_id
    WHERE bp.user_id=? ORDER BY d.sort_order,bp.sort_order,bp.title`).bind(user.id).all(),
  env.DB.prepare(`SELECT cbp.*,c.name AS client_name,bp.title AS business_project_title,bp.direction_id,d.title AS direction_title,
    s.title AS stage_title,s.sort_order AS stage_sort_order,s.is_initial,s.is_terminal
    FROM client_business_projects cbp
    JOIN clients c ON c.id=cbp.client_id AND c.user_id=cbp.user_id
    JOIN business_projects bp ON bp.id=cbp.business_project_id AND bp.user_id=cbp.user_id
    JOIN directions d ON d.id=bp.direction_id AND d.user_id=bp.user_id
    JOIN business_project_stages s ON s.id=cbp.stage_id AND s.user_id=cbp.user_id AND s.business_project_id=bp.id
    WHERE cbp.user_id=? AND cbp.status!='removed' ${clientId?"AND cbp.client_id=?":""}
    ORDER BY d.sort_order,bp.sort_order,s.sort_order,c.name`).bind(...(clientId?[user.id,clientId]:[user.id])).all()
 ]);
 const stages=await env.DB.prepare("SELECT * FROM business_project_stages WHERE user_id=? ORDER BY business_project_id,sort_order,id").bind(user.id).all();
 return json({business_projects:projects.results,memberships:memberships.results,stages:stages.results});
}

export async function onRequestPost({request,env}){
 const user=await requireUser(request,env);
 if(!user)return json({error:"Необходим вход"},401);
 const b=await readJson(request)||{},action=String(b.action||"");
 const allowedColors=new Set(["blue","green","yellow","orange","red","purple","gray"]);
 if(action==="seed_defaults"){
  const directions=await env.DB.prepare("SELECT id,title FROM directions WHERE user_id=? AND active=1 ORDER BY sort_order").bind(user.id).all();
  const {google,mathematics:math,coaching}=matchBusinessCatalogDirections(directions.results);
  const catalog=[
   ...(google?[
    [google.id,"Финансовый учёт для бизнеса","ДДС, ОПУ, платёжный календарь и баланс по фондам."],
    [google.id,"Аудит и автоматизация бизнес-процессов","Анализ процессов, ролей, узких мест и план улучшений."],
    [google.id,"Автоматизация учёта продаж","Объединение данных менеджеров, сводные отчёты и дашборды."],
    [google.id,"Ускорение Google Таблиц","Оптимизация формул, IMPORTRANGE, Apps Script и тяжёлых файлов."],
    [google.id,"Разовые доработки и автоматизация","Исправление формул, отчёты и небольшие скрипты."],
    [google.id,"Обучение Google Таблицам","Индивидуальное обучение и разбор рабочих задач."]
   ]:[]),
   ...(math?[
    [math.id,"Решай360","Диагностика знаний по математике."],
    [math.id,"Индивидуальные уроки","Персональные занятия по математике."],
    [math.id,"Тематические марафоны","Групповые программы по отдельным темам."]
   ]:[]),
   ...(coaching?[[coaching.id,"Коучинг и самоисследование","Индивидуальная работа с целями, вопросами и изменениями."]]:[])
  ];
  let created=0,existing=0;
  for(const [directionId,title,description] of catalog){
   const found=await env.DB.prepare("SELECT id FROM business_projects WHERE user_id=? AND direction_id=? AND lower(title)=lower(?)").bind(user.id,directionId,title).first();
   if(found){existing++;continue;}
   const projectId=newId(),stageId=newId();
   await env.DB.batch([
    env.DB.prepare("INSERT INTO business_projects (id,user_id,direction_id,title,description,sort_order) VALUES (?,?,?,?,?,?)").bind(projectId,user.id,directionId,title,description,created),
    env.DB.prepare("INSERT INTO business_project_stages (id,user_id,business_project_id,title,sort_order,is_initial) VALUES (?,?,?,'Новый клиент',0,1)").bind(stageId,user.id,projectId)
   ]);
   created++;
  }
  return json({ok:true,created,existing,matched_directions:{google:!!google,mathematics:!!math,coaching:!!coaching}});
 }
 if(action==="create_project"){
  const title=String(b.title||"").trim(),description=String(b.description||"").trim().slice(0,3000),directionId=String(b.direction_id||"");
  if(!title||title.length>160)return json({error:"Укажи название проекта (до 160 символов)"},400);
  const direction=await env.DB.prepare("SELECT id,active FROM directions WHERE id=? AND user_id=?").bind(directionId,user.id).first();
  if(!isDirectionSelectable(direction))return json({error:"Направление не найдено или отключено"},404);
  const projectId=newId(),stageId=newId();
  await env.DB.batch([
   env.DB.prepare("INSERT INTO business_projects (id,user_id,direction_id,title,description,sort_order) VALUES (?,?,?,?,?,?)").bind(projectId,user.id,directionId,title,description,Number(b.sort_order)||0),
   env.DB.prepare("INSERT INTO business_project_stages (id,user_id,business_project_id,title,sort_order,is_initial) VALUES (?,?,?,'Новый клиент',0,1)").bind(stageId,user.id,projectId)
  ]);
  return json({ok:true,id:projectId,initial_stage_id:stageId},201);
 }
 if(action==="update_project"){
  const id=String(b.id||""),title=String(b.title||"").trim(),description=String(b.description||"").trim().slice(0,3000);
  if(!id||!title||title.length>160)return json({error:"Проверь название проекта (до 160 символов)"},400);
  const current=await env.DB.prepare("SELECT id,direction_id FROM business_projects WHERE id=? AND user_id=?").bind(id,user.id).first();
  if(!current)return json({error:"Проект направления не найден"},404);
  const duplicate=await env.DB.prepare("SELECT id FROM business_projects WHERE user_id=? AND direction_id=? AND lower(title)=lower(?) AND id!=?").bind(user.id,current.direction_id,title,id).first();
  if(duplicate)return json({error:"В этом направлении уже есть проект с таким названием"},409);
  await env.DB.prepare("UPDATE business_projects SET title=?,description=?,updated_at=datetime('now') WHERE id=? AND user_id=?").bind(title,description,id,user.id).run();
  return json({ok:true,id});
 }
 if(action==="create_stage"){
  const projectId=String(b.business_project_id||""),title=String(b.title||"").trim();
  if(!title||title.length>100)return json({error:"Укажи название этапа (до 100 символов)"},400);
  const project=await env.DB.prepare("SELECT id FROM business_projects WHERE id=? AND user_id=? AND active=1").bind(projectId,user.id).first();
  if(!project)return json({error:"Проект направления не найден или отключён"},404);
  const last=await env.DB.prepare("SELECT COALESCE(MAX(sort_order),-1)+1 AS next_order FROM business_project_stages WHERE user_id=? AND business_project_id=?").bind(user.id,projectId).first();
  const id=newId();
  try{await env.DB.prepare("INSERT INTO business_project_stages (id,user_id,business_project_id,title,sort_order,color,is_terminal) VALUES (?,?,?,?,?,?,?)").bind(id,user.id,projectId,title,Number(last.next_order)||0,allowedColors.has(String(b.color))?String(b.color):"blue",b.is_terminal?1:0).run();}
  catch{return json({error:"Этап с таким названием уже существует"},409);}
  return json({ok:true,id},201);
 }
 if(action==="update_stage"){
  const id=String(b.id||""),title=String(b.title||"").trim(),order=Number(b.sort_order),color=String(b.color||"blue");
  if(!id||!title||title.length>100||!Number.isInteger(order)||order<0||!allowedColors.has(color))return json({error:"Проверь название, порядок и цвет этапа"},400);
  const currentStage=await env.DB.prepare("SELECT is_initial,title,is_terminal FROM business_project_stages WHERE id=? AND user_id=?").bind(id,user.id).first();
  if(!currentStage)return json({error:"Этап не найден"},404);
  if(Number(currentStage.is_initial)===1&&(title!==currentStage.title||order!==0))return json({error:"Начальный этап «Новый клиент» остаётся первым воронки"},400);
  let r;
  try {
   r=await env.DB.prepare("UPDATE business_project_stages SET title=?,sort_order=?,color=?,is_terminal=?,updated_at=datetime('now') WHERE id=? AND user_id=?").bind(title,order,color,(b.is_terminal===undefined?currentStage.is_terminal:(b.is_terminal?1:0)),id,user.id).run();
  } catch {
   return json({error:"Этап с таким названием уже существует"},409);
  }
  if(!r.meta.changes)return json({error:"Этап не найден"},404);
  return json({ok:true});
 }
 if(action==="link_client"){
  const clientId=String(b.client_id||""),projectId=String(b.business_project_id||"");
  const [client,project,initial]=await Promise.all([
   env.DB.prepare("SELECT id,status FROM clients WHERE id=? AND user_id=?").bind(clientId,user.id).first(),
   env.DB.prepare("SELECT id,active FROM business_projects WHERE id=? AND user_id=?").bind(projectId,user.id).first(),
   env.DB.prepare("SELECT id FROM business_project_stages WHERE user_id=? AND business_project_id=? AND is_initial=1").bind(user.id,projectId).first()
  ]);
  if(!client)return json({error:"Клиент не найден"},404);
  if(!isClientSelectable(client))return json({error:"Нельзя добавить закрытого клиента в воронку"},409);
  if(!project||!project.active||!initial)return json({error:"Проект направления или его начальный этап не найден"},404);
  const existing=await env.DB.prepare("SELECT id,status,stage_id FROM client_business_projects WHERE user_id=? AND client_id=? AND business_project_id=?").bind(user.id,clientId,projectId).first();
  if(existing&&existing.status!=="removed")return json({ok:true,id:existing.id,already_linked:true});
  const id=existing?.id||newId();
  if(existing){
   await env.DB.batch([
    env.DB.prepare("UPDATE client_business_projects SET stage_id=?,status='active',linked_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND user_id=?").bind(initial.id,id,user.id),
    env.DB.prepare("INSERT INTO client_business_project_events (id,user_id,client_business_project_id,from_stage_id,to_stage_id,event_type) VALUES (?,?,?,? ,?,'linked')").bind(newId(),user.id,id,existing.stage_id,initial.id)
   ]);
  }else{
   await env.DB.batch([
    env.DB.prepare("INSERT INTO client_business_projects (id,user_id,client_id,business_project_id,stage_id) VALUES (?,?,?,?,?)").bind(id,user.id,clientId,projectId,initial.id),
    env.DB.prepare("INSERT INTO client_business_project_events (id,user_id,client_business_project_id,to_stage_id,event_type) VALUES (?,?,?,?,'linked')").bind(newId(),user.id,id,initial.id)
   ]);
  }
  return json({ok:true,id},201);
 }
 if(action==="move_client"){
  const membershipId=String(b.id||""),stageId=String(b.stage_id||"");
  const membership=await env.DB.prepare("SELECT id,business_project_id,stage_id,status FROM client_business_projects WHERE id=? AND user_id=?").bind(membershipId,user.id).first();
  if(!membership||membership.status==="removed")return json({error:"Клиент не найден в этой воронке"},404);
  const checked=await projectAndStage(env,user.id,membership.business_project_id,stageId);
  if(checked.error)return checked.error;
  if(membership.stage_id===stageId)return json({ok:true,unchanged:true});
  await env.DB.batch([
   env.DB.prepare("UPDATE client_business_projects SET stage_id=?,updated_at=datetime('now') WHERE id=? AND user_id=?").bind(stageId,membershipId,user.id),
   env.DB.prepare("INSERT INTO client_business_project_events (id,user_id,client_business_project_id,from_stage_id,to_stage_id,event_type) VALUES (?,?,?,?,?,'stage_changed')").bind(newId(),user.id,membershipId,membership.stage_id,stageId)
  ]);
  return json({ok:true});
 }
 if(action==="membership_status"){
  const id=String(b.id||""),status=String(b.status||"");
  if(!["active","paused","completed","removed"].includes(status))return json({error:"Недопустимый статус"},400);
  const current=await env.DB.prepare("SELECT id,stage_id,status FROM client_business_projects WHERE id=? AND user_id=?").bind(id,user.id).first();
  if(!current)return json({error:"Связь клиента с проектом не найдена"},404);
  const eventType=status==="removed"?"removed":status==="paused"?"paused":status==="completed"?"completed":"resumed";
  await env.DB.batch([
   env.DB.prepare("UPDATE client_business_projects SET status=?,updated_at=datetime('now') WHERE id=? AND user_id=?").bind(status,id,user.id),
   env.DB.prepare("INSERT INTO client_business_project_events (id,user_id,client_business_project_id,from_stage_id,to_stage_id,event_type) VALUES (?,?,?,?,?,?)").bind(newId(),user.id,id,current.stage_id,current.stage_id,eventType)
  ]);
  return json({ok:true});
 }
 return json({error:"Неизвестное действие"},400);
}
