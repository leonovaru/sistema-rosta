export function summarizeRepeatPurchases(dealRows=[]){
 const byClient=new Map();
 for(const deal of dealRows){
  if(deal.stage!=="won"||!deal.client_id)continue;
  const current=byClient.get(deal.client_id)||{orders:0,revenue:0};
  current.orders++;
  current.revenue+=Math.max(0,Number(deal.amount)||0);
  byClient.set(deal.client_id,current);
 }
 const payingClients=byClient.size;
 const repeatCustomers=[...byClient.values()].filter(x=>x.orders>1).length;
 const wonOrders=[...byClient.values()].reduce((sum,x)=>sum+x.orders,0);
 const wonRevenue=[...byClient.values()].reduce((sum,x)=>sum+x.revenue,0);
 return {
  paying_clients:payingClients,
  repeat_customers:repeatCustomers,
  repeat_purchase_rate:payingClients?Math.round(repeatCustomers/payingClients*1000)/10:0,
  won_orders:wonOrders,
  won_revenue:wonRevenue,
  average_order_value:wonOrders?wonRevenue/wonOrders:0,
  average_customer_value:payingClients?wonRevenue/payingClients:0
 };
}

export function matchBusinessCatalogDirections(directions=[]){
 const normalized=direction=>String(direction?.title||"").toLowerCase();
 return {
  google:directions.find(direction=>/google|гугл|таблиц/.test(normalized(direction)))||null,
  mathematics:directions.find(direction=>/математ|репетитор|решай/.test(normalized(direction)))||null,
  coaching:directions.find(direction=>/коуч/.test(normalized(direction)))||null
 };
}
