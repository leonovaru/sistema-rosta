export function normalizeTaskPlan(input) {
 if(!Array.isArray(input)||input.length<1||input.length>8)return {ok:false,error:"План должен содержать от 1 до 8 шагов"};
 const steps=[];
 for(const item of input){
  const title=String(item?.title||"").trim().slice(0,180);
  const minutes=Number(item?.minutes);
  if(!title||!Number.isInteger(minutes)||minutes<5||minutes>10000)return {ok:false,error:"Проверь названия и оценки времени шагов"};
  steps.push({title,estimated_minutes:minutes});
 }
 return {ok:true,steps};
}
