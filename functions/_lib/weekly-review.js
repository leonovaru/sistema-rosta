const FOCUSES=new Set(["balanced","income","life","reduce_load"]);
export function normalizeWeeklyReview(input={}) {
 const focus=String(input?.selected_focus||"balanced");
 if(!FOCUSES.has(focus))return {ok:false,error:"Выберите допустимый фокус следующего периода"};
 const focusType=input?.focus_type?String(input.focus_type):null;
 const focusId=input?.focus_id?String(input.focus_id):null;
 if(Boolean(focusType)!==Boolean(focusId)||focusType&&!["direction","project","life_area"].includes(focusType))return {ok:false,error:"Выберите корректную цель или сферу"};
 if(focusId&&focusId.length>128)return {ok:false,error:"Некорректный идентификатор цели"};
 if(input?.reflection!==undefined&&input?.reflection!==null&&typeof input.reflection!=="string")return {ok:false,error:"Заметка должна быть текстом"};
 const reflection=String(input?.reflection||"").trim();
 if(reflection.length>1000)return {ok:false,error:"Заметка должна быть не длиннее 1000 символов"};
 return {ok:true,selected_focus:focus,reflection,focus_type:focusType,focus_id:focusId};
}
