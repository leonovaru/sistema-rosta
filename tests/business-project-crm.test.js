import test from "node:test";
import assert from "node:assert/strict";
import { summarizeRepeatPurchases, matchBusinessCatalogDirections } from "../functions/_lib/business-project-crm.js";

test("repeat purchase metrics count unique customers and won orders only",()=>{
 const result=summarizeRepeatPurchases([
  {client_id:"a",stage:"won",amount:100},
  {client_id:"a",stage:"won",amount:300},
  {client_id:"b",stage:"won",amount:200},
  {client_id:"b",stage:"lost",amount:900},
  {client_id:"c",stage:"proposal",amount:500},
  {client_id:null,stage:"won",amount:50}
 ]);
 assert.deepEqual(result,{
  paying_clients:2,repeat_customers:1,repeat_purchase_rate:50,
  won_orders:3,won_revenue:600,average_order_value:200,average_customer_value:300
 });
});

test("repeat purchase metrics handle an empty sales history",()=>{
 assert.deepEqual(summarizeRepeatPurchases([]),{
  paying_clients:0,repeat_customers:0,repeat_purchase_rate:0,
  won_orders:0,won_revenue:0,average_order_value:0,average_customer_value:0
 });
});

test("starter catalog matches the registered tutoring and Решай360 direction",()=>{
 const matched=matchBusinessCatalogDirections([
  {id:"google",title:"Google Таблицы и автоматизация"},
  {id:"tutoring",title:"Репетиторство и Решай360"},
  {id:"coaching",title:"Коучинг и стратегические сессии"}
 ]);
 assert.equal(matched.google.id,"google");
 assert.equal(matched.mathematics.id,"tutoring");
 assert.equal(matched.coaching.id,"coaching");
});
