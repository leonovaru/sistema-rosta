export function calculatePlanningCapacity({grossCapacityMinutes=0,calendarBusyMinutes=0,completedWorkMinutes=0,bufferPercent=10}={}) {
 const gross=Math.max(0,Math.round(Number(grossCapacityMinutes)||0));
 const busy=Math.max(0,Math.round(Number(calendarBusyMinutes)||0));
 const completed=Math.max(0,Math.round(Number(completedWorkMinutes)||0));
 const percent=Math.max(0,Math.min(25,Math.round(Number(bufferPercent)||0)));
 const raw=Math.max(0,Math.min(gross-completed,gross-busy));
 const configuredBuffer=percent===0?0:Math.max(15,Math.min(60,Math.round(gross*percent/100)));
 const buffer=Math.min(raw,configuredBuffer);
 return {gross_capacity_minutes:gross,calendar_busy_minutes:busy,completed_work_minutes:completed,available_before_buffer_minutes:raw,buffer_percent:percent,protected_buffer_minutes:buffer,plannable_minutes:Math.max(0,raw-buffer)};
}

export function applyPlanningMode(dailyCapacityMinutes=0,mode="standard") {
 const capacity=Math.max(0,Math.round(Number(dailyCapacityMinutes)||0));
 return mode==="gentle"?Math.floor(capacity*0.6):capacity;
}

export function additionalOverloadMinutes(currentPlannedMinutes=0,proposedPlannedMinutes=0,availableMinutes=0) {
 const available=Math.max(0,Number(availableMinutes)||0);
 const previous=Math.max(0,(Number(currentPlannedMinutes)||0)-available);
 const proposed=Math.max(0,(Number(proposedPlannedMinutes)||0)-available);
 return Math.max(0,proposed-previous);
}
