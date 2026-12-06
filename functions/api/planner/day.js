import { json, requireUser, readJson, newId } from "../../_lib/auth.js";
import { expandRecurringEvents, createSleepCalendarEvents } from "../../_lib/calendar.js";
import { mergeMinuteIntervals, intersectMinuteIntervals, allocateTaskSlots } from "../../_lib/planner-scheduling.js";
import { taskTimeIntervalsForLocalDay, calculateUnionWorkMinutes } from "../../_lib/work-time-overlap.js";
import { orderPlannerTasks, normalizePlannerItems, calibrateTaskEstimates } from "../../_lib/planner-priorities.js";
import { calculatePlanningCapacity, applyPlanningMode } from "../../_lib/planning-capacity.js";
import { taskMatchesWeeklyFocus } from "../../_lib/weekly-review.js";

function localDate(timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type,part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function localDateTime(date, minute) {
  const value=new Date(date+"T00:00:00Z");value.setUTCMinutes(minute);
  return value.toISOString().slice(0,16);
}
function parseJson(value) {
  if (typeof value !== "string") return value;
  const clean = value.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(clean); } catch { return null; }
}
function fallbackPlan(tasks, capacity, weeklyReview={}) {
  const priority = { high: 3, medium: 2, low: 1 };
  const sorted = [...tasks].sort((a,b) => {
    const overdueA = a.due_date && a.due_date < a.today ? 1 : 0;
    const overdueB = b.due_date && b.due_date < b.today ? 1 : 0;
    return Number(b.status === "doing")-Number(a.status === "doing") || overdueB-overdueA || priority[b.priority]-priority[a.priority] ||
      (a.due_date || "9999").localeCompare(b.due_date || "9999") || Number(taskMatchesWeeklyFocus(b,weeklyReview))-Number(taskMatchesWeeklyFocus(a,weeklyReview));
  });
  let used = 0;
  const selected = [];
  for (const task of sorted) {
    const minutes = Number(task.planning_minutes) || Number(task.estimated_minutes) || 30;
    if (used + minutes <= capacity) {
      selected.push({ task_id: task.id, title: task.title, minutes, reason: task.due_date && task.due_date < task.today ? "Просроченный срок" : task.priority === "high" ? "Высокий приоритет" : "Подходит по доступному времени" });
      used += minutes;
    }
  }
  return { headline: "Начни с самого срочного, затем двигай доходные направления", focus: "Сначала выполни выбранные задачи; оставь резерв на непредвиденное.", items: selected, total_minutes: used, reserve_minutes: Math.max(0,capacity-used) };
}

export async function onRequestGet({ request, env }) {
  const user = await requireUser(request, env);
  if (!user) return json({ error: "Необходим вход" }, 401);
  const settings = await env.DB.prepare("SELECT timezone FROM settings WHERE user_id=?").bind(user.id).first();
  const date = localDate(settings?.timezone || "Europe/Moscow");
  const saved = await env.DB.prepare("SELECT plan_date,available_minutes,plan_json,updated_at FROM daily_plans WHERE user_id=? AND plan_date=?").bind(user.id,date).first();
  return json({ date, plan: saved ? { ...saved, ...parseJson(saved.plan_json) } : null });
}

export async function onRequestPost({ request, env }) {
  const user = await requireUser(request, env);
  if (!user) return json({ error: "Необходим вход" }, 401);
  const body = await readJson(request) || {};
  const settings = await env.DB.prepare("SELECT monthly_target,timezone,daily_capacity_minutes,daily_planning_buffer_percent,planning_mode FROM settings WHERE user_id=?").bind(user.id).first();
  const timezone = settings?.timezone || "Europe/Moscow";
  const today = localDate(timezone);
  const date = String(body.date || today);
  const weeklyReview = await env.DB.prepare("SELECT selected_focus,focus_type,focus_id FROM weekly_planning_reviews WHERE user_id=? AND week_start=?").bind(user.id,today).first() || {selected_focus:"balanced",focus_type:null,focus_id:null};
  if (date !== today) return json({ error: "План можно сформировать только на текущий день" }, 400);
  const baseDailyCapacity = Math.round(Number(body.available_minutes ?? settings?.daily_capacity_minutes ?? 360));
  if (!Number.isInteger(baseDailyCapacity) || baseDailyCapacity < 30 || baseDailyCapacity > 960) return json({ error: "Доступное время должно быть от 30 до 960 минут" }, 400);
  const dailyCapacity = applyPlanningMode(baseDailyCapacity,settings?.planning_mode||"standard");
  const clockParts = new Intl.DateTimeFormat("en-GB", { timeZone:timezone, hour:"2-digit", minute:"2-digit", hourCycle:"h23" }).formatToParts(new Date());
  const clock = Object.fromEntries(clockParts.map(part => [part.type,part.value]));
  const nowMinute = Number(clock.hour)*60 + Number(clock.minute);
  const tomorrow = new Date(today+"T12:00:00Z"); tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
  const tomorrowKey = tomorrow.toISOString().slice(0,10);
  const calendarQuery = await env.DB.prepare("SELECT id,title,event_type,start_at,end_at,actual_start_at,actual_end_at,status,mode,location,repeat_rule,repeat_until FROM calendar_events WHERE user_id=? AND status!='cancelled' AND ((start_at < ? AND end_at > ?) OR (repeat_rule!='none' AND start_at < ? AND repeat_until >= ?)) ORDER BY start_at").bind(user.id,tomorrowKey+"T00:00",today+"T00:00",tomorrowKey+"T00:00",today).all();
  const calendarEvents = expandRecurringEvents(calendarQuery.results,today+"T00:00",tomorrowKey+"T00:00");
  const yesterday = new Date(today+"T12:00:00Z"); yesterday.setUTCDate(yesterday.getUTCDate()-1);
  const sleepQuery = await env.DB.prepare("SELECT * FROM sleep_sessions WHERE user_id=? AND sleep_date>=? AND sleep_date<=? AND fell_asleep_at IS NOT NULL AND woke_at IS NOT NULL").bind(user.id,yesterday.toISOString().slice(0,10),tomorrowKey).all();
  const sleepEvents = createSleepCalendarEvents(sleepQuery.results,today+"T00:00",tomorrowKey+"T00:00",timezone,calendarEvents);
  calendarEvents.push(...sleepEvents);
  const busyIntervals = calendarEvents.filter(event => event.event_type !== "work").map(event => {
    const startValue = event.status === "completed" && event.actual_start_at ? event.actual_start_at : event.start_at;
    const endValue = event.status === "completed" && event.actual_end_at ? event.actual_end_at : event.end_at;
    const startDate = startValue.slice(0,10), endDate = endValue.slice(0,10);
    const start = startDate < today ? 0 : startDate > today ? 1440 : Number(startValue.slice(11,13))*60+Number(startValue.slice(14,16));
    const end = endDate > today ? 1440 : endDate < today ? 0 : Number(endValue.slice(11,13))*60+Number(endValue.slice(14,16));
    return { start:Math.max(nowMinute,start), end:Math.max(nowMinute,end), event };
  }).filter(item => item.end > item.start);
  const sortedBusy = [...busyIntervals].sort((a,b)=>a.start-b.start);
  let busyFutureMinutes = 0, cursor = nowMinute;
  const freeIntervals=[];
  for (const interval of sortedBusy) {
    const start=Math.max(cursor,interval.start);
    if(interval.start>cursor) freeIntervals.push({start:cursor,end:interval.start});
    if(interval.end>start){busyFutureMinutes+=interval.end-start;cursor=interval.end;}
  }
  if(cursor<1440) freeIntervals.push({start:cursor,end:1440});
  const hasExplicitWorkWindows=calendarEvents.some(event=>event.event_type==="work");
  const workWindows=mergeMinuteIntervals(calendarEvents.filter(event=>event.event_type==="work").map(event=>{
    const startDate=event.start_at.slice(0,10),endDate=event.end_at.slice(0,10);
    const start=startDate<today?0:startDate>today?1440:Number(event.start_at.slice(11,13))*60+Number(event.start_at.slice(14,16));
    const end=endDate>today?1440:endDate<today?0:Number(event.end_at.slice(11,13))*60+Number(event.end_at.slice(14,16));
    return {start:Math.max(nowMinute,start),end:Math.min(1440,end)};
  }));
  const schedulingIntervals=hasExplicitWorkWindows?intersectMinuteIntervals(freeIntervals,workWindows):freeIntervals;
  const workIntervals = calendarEvents.filter(event=>event.event_type==="work"&&(event.status==="completed"||event.actual_start_at||event.actual_end_at)).map(event=>{
    const endValue=event.status==="completed"&&event.actual_end_at?event.actual_end_at:event.end_at;
    const startValue=event.status==="completed"&&event.actual_start_at?event.actual_start_at:event.start_at;
    const startDate=startValue.slice(0,10), endDate=endValue.slice(0,10);
    const start=startDate<today?0:startDate>today?1440:Number(startValue.slice(11,13))*60+Number(startValue.slice(14,16));
    const end=endDate>today?1440:endDate<today?0:Number(endValue.slice(11,13))*60+Number(endValue.slice(14,16));
    return {start:Math.max(0,start),end:Math.min(nowMinute,end)};
  }).filter(interval=>interval.end>interval.start).sort((a,b)=>a.start-b.start);
  const utcQueryEnd=new Date(today+"T00:00:00Z");utcQueryEnd.setUTCDate(utcQueryEnd.getUTCDate()+2);
  const utcQueryStart=new Date(today+"T00:00:00Z");utcQueryStart.setUTCDate(utcQueryStart.getUTCDate()-1);
  const trackedRows=await env.DB.prepare("SELECT started_at,ended_at FROM task_time_entries WHERE user_id=? AND started_at<? AND (ended_at IS NULL OR ended_at>?)").bind(user.id,utcQueryEnd.toISOString(),utcQueryStart.toISOString()).all();
  const trackedIntervals=taskTimeIntervalsForLocalDay(trackedRows.results,today,timezone);
  const workDoneMinutes=calculateUnionWorkMinutes(workIntervals,trackedIntervals);
  const remainingWorkCapacity=Math.max(0,dailyCapacity-workDoneMinutes);
  const freeAfterCalendar=schedulingIntervals.reduce((sum,interval)=>sum+interval.end-interval.start,0);
  const capacityBreakdown=calculatePlanningCapacity({grossCapacityMinutes:dailyCapacity,completedWorkMinutes:workDoneMinutes,calendarBusyMinutes:Math.max(0,dailyCapacity-freeAfterCalendar),bufferPercent:settings?.daily_planning_buffer_percent??10});
  const capacity=Math.min(capacityBreakdown.plannable_minutes,remainingWorkCapacity,freeAfterCalendar);
  const tasksResult = await env.DB.prepare(`
    SELECT t.id,t.title,t.description,t.status,t.priority,t.due_date,t.estimated_minutes,t.actual_minutes,COALESCE(t.direction_id,p.direction_id,c.direction_id) AS direction_id,t.project_id,t.life_area_id,d.title AS direction_title,d.target_month AS direction_target
    FROM tasks t LEFT JOIN projects p ON p.id=t.project_id AND p.user_id=t.user_id LEFT JOIN clients c ON c.id=t.client_id AND c.user_id=t.user_id LEFT JOIN directions d ON d.id=COALESCE(t.direction_id,p.direction_id,c.direction_id) AND d.user_id=t.user_id
    WHERE t.user_id=? AND t.status IN ('todo','doing') AND (t.due_date IS NULL OR t.due_date<=?)
    ORDER BY CASE t.status WHEN 'doing' THEN 0 ELSE 1 END,t.due_date IS NULL,t.due_date,
      CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END
    LIMIT 60
  `).bind(user.id,today).all();
  const historyResult = await env.DB.prepare("SELECT direction_id,estimated_minutes,actual_minutes FROM tasks WHERE user_id=? AND status='done' AND estimated_minutes>=5 AND actual_minutes>0 ORDER BY completed_at DESC LIMIT 100").bind(user.id).all();
  const calibratedTasks = calibrateTaskEstimates(tasksResult.results, historyResult.results);
  const tasks = orderPlannerTasks(calibratedTasks.map(task => ({ ...task, today })), today);
  const monthStart = today.slice(0,7) + "-01";
  const actualRow = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS actual FROM income_entries WHERE user_id=? AND received_on>=? AND received_on<=?").bind(user.id,monthStart,today).first();
  const day = Number(today.slice(8,10));
  const [year,month] = today.slice(0,7).split("-").map(Number);
  const daysInMonth = new Date(year,month,0).getDate();
  const monthlyTarget = Number(settings?.monthly_target || 300000);
  const actual = Number(actualRow?.actual || 0);
  const remaining = Math.max(0,monthlyTarget-actual);
  const dailyPace = remaining / Math.max(1,daysInMonth-day+1);
  const directionRows = await env.DB.prepare("SELECT title,target_month FROM directions WHERE user_id=? AND active=1 ORDER BY sort_order").bind(user.id).all();
  const context = { date, available_minutes:capacity, daily_capacity_minutes:dailyCapacity, base_daily_capacity_minutes:baseDailyCapacity, planning_mode:settings?.planning_mode||"standard", work_already_done_minutes:workDoneMinutes, protected_buffer_minutes:capacityBreakdown.protected_buffer_minutes, current_local_time:clock.hour+":"+clock.minute, available_intervals:schedulingIntervals.map(interval=>({start:localDateTime(today,interval.start),end:localDateTime(today,interval.end)})), calendar_events:calendarEvents, monthly_target:monthlyTarget, actual_month:actual, remaining_to_target:remaining, required_daily_income_pace:Math.round(dailyPace), days_left_including_today:daysInMonth-day+1, directions:directionRows.results, weekly_focus:weeklyReview, tasks };
  let plan = fallbackPlan(tasks,capacity,weeklyReview);
  let source = "algorithm";
  if (env.AI) {
    try {
      const response = await env.AI.run("@cf/google/gemma-4-26b-a4b-it", {
        messages: [
          { role:"system", content:"Ты персональный операционный директор. Составь реалистичный план на сегодня на русском. Учитывай просроченные и близкие сроки, высокий приоритет, длительность, задачи которые двигают выручку и финансовый разрыв до месячной цели. После срочности и высокого приоритета учитывай сохранённый недельный фокус и привязанную к нему сферу; не ставь фокус выше обязательных сроков. Не выдумывай задачи и не включай завершённые. Не превышай доступное время после вычета календарных событий и уже отработанных часов. Уважай сон, дорогу, встречи и личное время. Выбирай 3–7 задач, если хватает задач и времени; оставляй резерв. Для каждой задачи верни существующий task_id, minutes (не больше оценки более чем на 25%, если оценка задана), reason (коротко и конкретно). Не обещай гарантированный доход. Верни только JSON: {headline:string,focus:string,items:[{task_id:string,minutes:integer,reason:string}],total_minutes:integer,reserve_minutes:integer}. Если задач нет, верни пустой items и объясни это." },
          { role:"user", content:JSON.stringify(context) }
        ],
        max_tokens:1000,
        temperature:0.2
      });
      const parsed = parseJson(response?.response);
      if (!parsed || !Array.isArray(parsed.items)) throw new Error("Invalid planner response");
      const bounded = normalizePlannerItems(parsed.items, tasks, capacity);
      const used = bounded.reduce((sum, item) => sum + item.minutes, 0);
      plan = { headline:String(parsed.headline||"План на сегодня").slice(0,180),focus:String(parsed.focus||"Двигай самые важные задачи").slice(0,400),items:bounded,total_minutes:used,reserve_minutes:capacity-used };
      source = "ai";
    } catch { /* безопасно используем алгоритмический план */ }
  }
  const allocation = allocateTaskSlots(plan.items, schedulingIntervals, today);
  plan.items = allocation.items;
  plan.total_minutes = allocation.scheduled_minutes;
  plan.reserve_minutes = Math.max(0, capacity - plan.total_minutes);
  plan.unscheduled_count = allocation.unscheduled_count;
  plan.source = source;
  plan.daily_capacity_minutes = dailyCapacity;
  plan.base_daily_capacity_minutes = baseDailyCapacity;
  plan.planning_mode = settings?.planning_mode||"standard";
  plan.weekly_focus = weeklyReview;
  plan.available_minutes = capacity;
  plan.work_already_done_minutes = workDoneMinutes;
  plan.protected_buffer_minutes = capacityBreakdown.protected_buffer_minutes;
  plan.available_before_buffer_minutes = capacityBreakdown.available_before_buffer_minutes;
  plan.calendar_busy_minutes_remaining = busyFutureMinutes;
  const id = newId();
  await env.DB.prepare(`INSERT INTO daily_plans (id,user_id,plan_date,available_minutes,plan_json,updated_at)
    VALUES (?,?,?,?,?,datetime('now'))
    ON CONFLICT(user_id,plan_date) DO UPDATE SET available_minutes=excluded.available_minutes,plan_json=excluded.plan_json,updated_at=datetime('now')`)
    .bind(id,user.id,date,capacity,JSON.stringify(plan)).run();
  return json({ date, available_minutes:capacity, daily_capacity_minutes:dailyCapacity, base_daily_capacity_minutes:baseDailyCapacity, planning_mode:settings?.planning_mode||"standard", plan });
}