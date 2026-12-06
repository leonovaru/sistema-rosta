import { json, requireUser, readJson } from "../_lib/auth.js";
import { roundMoney } from "../_lib/finance.js";

export async function onRequestGet({ request, env }) {
  const user = await requireUser(request, env);
  if (!user) return json({ error: "Необходим вход" }, 401);
  const settings = await env.DB.prepare("SELECT monthly_target,timezone,daily_capacity_minutes,work_capacity_configured,working_days_json,daily_planning_buffer_percent,planning_mode FROM settings WHERE user_id=?").bind(user.id).first();
  if (settings) {
    try { settings.working_days=JSON.parse(settings.working_days_json||"[]"); } catch { settings.working_days=[]; }
    settings.work_capacity_configured=Number(settings.work_capacity_configured)===1;
  }
  return json({ settings });
}

export async function onRequestPut({ request, env }) {
  const user = await requireUser(request, env);
  if (!user) return json({ error: "Необходим вход" }, 401);
  const body = await readJson(request);
  const target = roundMoney(body?.monthly_target);
  const timezone = String(body?.timezone || "Europe/Moscow");
  const capacity = Math.round(Number(body?.daily_capacity_minutes ?? 360));
  const current = await env.DB.prepare("SELECT daily_planning_buffer_percent,planning_mode FROM settings WHERE user_id=?").bind(user.id).first();
  const bufferPercent = Math.round(Number(body?.daily_planning_buffer_percent ?? current?.daily_planning_buffer_percent ?? 10));
  const planningMode = String(body?.planning_mode ?? current?.planning_mode ?? "standard");
  if (!["standard","gentle"].includes(planningMode)) return json({ error: "Некорректный режим планирования" }, 400);
  if (!Number.isInteger(bufferPercent) || bufferPercent < 0 || bufferPercent > 25) return json({ error: "Защищённый резерв должен быть от 0 до 25%" }, 400);
  if (!Number.isInteger(capacity) || capacity < 30 || capacity > 960) return json({ error: "Доступное время должно быть от 30 до 960 минут" }, 400);
  if (!Number.isFinite(target) || target < 0 || target > 100000000) return json({ error: "Некорректная цель" }, 400);
  try { new Intl.DateTimeFormat("ru-RU", { timeZone: timezone }); } catch { return json({ error: "Некорректный часовой пояс" }, 400); }
  if (Array.isArray(body?.working_days)) {
    const days=[...new Set(body.working_days.map(Number))].sort((a,b)=>a-b);
    if (!days.length || days.some(day=>!Number.isInteger(day)||day<1||day>7)) return json({ error:"Выбери хотя бы один рабочий день" },400);
    await env.DB.prepare("UPDATE settings SET monthly_target=?,timezone=?,daily_capacity_minutes=?,daily_planning_buffer_percent=?,planning_mode=?,working_days_json=?,work_capacity_configured=1,updated_at=datetime('now') WHERE user_id=?")
      .bind(target,timezone,capacity,bufferPercent,planningMode,JSON.stringify(days),user.id).run();
  } else {
    await env.DB.prepare("UPDATE settings SET monthly_target=?,timezone=?,daily_capacity_minutes=?,daily_planning_buffer_percent=?,planning_mode=?,updated_at=datetime('now') WHERE user_id=?")
      .bind(target,timezone,capacity,bufferPercent,planningMode,user.id).run();
  }
  return json({ ok: true });
}
