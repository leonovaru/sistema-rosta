import { json, requireUser, readJson, newId } from "../../_lib/auth.js";
import { normalizeWeeklyReview } from "../../_lib/weekly-review.js";

function localDate(timeZone){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
 return values.year+"-"+values.month+"-"+values.day;
}
function validDate(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||"")))return false;
 const date=new Date(value+"T12:00:00Z");
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export async function onRequestGet({request,env}){
 const user=await requireUser(request,env);
 if(!user)return json({error:"Необходим вход"},401);
 const settings=await env.DB.prepare("SELECT timezone FROM settings WHERE user_id=?").bind(user.id).first();
 const today=localDate(settings?.timezone||"Europe/Moscow"),url=new URL(request.url);
 const weekStart=url.searchParams.get("week_start")||today;
 if(!validDate(weekStart))return json({error:"Укажите корректную дату периода"},400);
 const review=await env.DB.prepare("SELECT week_start,selected_focus,reflection,focus_type,focus_id,updated_at FROM weekly_planning_reviews WHERE user_id=? AND week_start=?").bind(user.id,weekStart).first();
 return json({review:review||{week_start:weekStart,selected_focus:"balanced",reflection:"",focus_type:null,focus_id:null,updated_at:null}});
}
export async function onRequestPut({request,env}){
 const user=await requireUser(request,env);
 if(!user)return json({error:"Необходим вход"},401);
 const body=await readJson(request)||{},settings=await env.DB.prepare("SELECT timezone FROM settings WHERE user_id=?").bind(user.id).first();
 const today=localDate(settings?.timezone||"Europe/Moscow"),weekStart=String(body.week_start||today);
 const normalized=normalizeWeeklyReview(body);
 if(weekStart!==today)return json({error:"Можно сохранить обзор только для текущего недельного периода"},400);
 if(!normalized.ok)return json({error:normalized.error},400);
 const {selected_focus,reflection,focus_type,focus_id}=normalized;
 if(focus_type){
  const checks={
   direction:"SELECT id FROM directions WHERE id=? AND user_id=? AND active=1",
   project:"SELECT id FROM projects WHERE id=? AND user_id=? AND status IN ('active','waiting')",
   life_area:"SELECT id FROM life_areas WHERE id=? AND user_id=? AND active=1"
  };
  const target=await env.DB.prepare(checks[focus_type]).bind(focus_id,user.id).first();
  if(!target)return json({error:"Выбранная цель или сфера не найдена или больше не активна"},404);
 }
 await env.DB.prepare("INSERT INTO weekly_planning_reviews (id,user_id,week_start,selected_focus,reflection,focus_type,focus_id,updated_at) VALUES (?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(user_id,week_start) DO UPDATE SET selected_focus=excluded.selected_focus,reflection=excluded.reflection,focus_type=excluded.focus_type,focus_id=excluded.focus_id,updated_at=datetime('now')").bind(newId(),user.id,weekStart,selected_focus,reflection,focus_type,focus_id).run();
 const review=await env.DB.prepare("SELECT week_start,selected_focus,reflection,focus_type,focus_id,updated_at FROM weekly_planning_reviews WHERE user_id=? AND week_start=?").bind(user.id,weekStart).first();
 return json({ok:true,review});
}
