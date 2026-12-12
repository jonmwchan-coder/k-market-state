const test=require('node:test'),assert=require('node:assert/strict');
require('../trade-lab-plan.js');const P=globalThis.DKTradePlan,C=require('../trade-lab-core.js');
test('QQQ chart prices use five NQ integer digits, without changing option fields or confluence',()=>{
 for(const k of ['plannedEntry','structuralInvalidationPrice','tp1','tp2']){
  const s=P.planPriceWheelSymbol(k,'QQQ');assert.equal(s,'NQ');assert.equal(P.priceWheelParts(0,s).integer.length,5);
  assert.equal(P.priceWheelParts(0,P.planPriceWheelSymbol(k,'SPX')).integer.length,4);
 }
 assert.equal(P.planPriceWheelSymbol('plannedPremiumEntry','QQQ'),'QQQ');
 assert.equal(P.planPriceWheelSymbol('strike','QQQ'),'QQQ');
 assert.equal(P.priceWheelParts(28366.25,'NQ').integer.join(''),'28366');
 assert.equal(P.supportIndex('0DTE','QQQ'),'SPX');assert.equal(P.supportIndex('0DTE','SPX'),'NQ');
});
test('daily preset counts active live journal records, including gaps and restored records, not original aliases',()=>{
 const day='2026-12-12',other='2026-12-11',row=(id,label,status='live',calendarDate=day)=>({id,fields:{label},status,calendarDate});
 const records=[row('a','A'),row('b','B'),row('c','Z'),row('m','M1','missed'),row('u','U1','unfilled'),row('x','C1','cancelled'),row('y','F','live',other)];
 const events=[],active=()=>records.filter(r=>!C.isRemoved(r.id,events)),set=(id,removed)=>events.push({id:String(events.length),recordId:id,removed,recordedAt:events.length});
 assert.equal(C.dailyTradeLabel([],day),'A');assert.equal(C.dailyTradeLabel(active(),day),'D');
 set('a',true);assert.equal(C.dailyTradeLabel(active(),day),'C');set('b',true);assert.equal(C.dailyTradeLabel(active(),day),'B');
 set('a',false);set('b',false);assert.equal(C.dailyTradeLabel(active(),day),'D');
 assert.equal(C.dailyTradeLabel(active(),other),'B');assert.equal(records[2].fields.label,'Z');
 assert.equal(C.dailyTradeLabel(Array.from({length:26},(_,i)=>row('r'+i,'A')),day),'Unknown');
 assert.equal(C.nextCloneLabel(records,day),'AA');assert.equal(C.nextLabel(records,day,'missed'),'M2');
});
