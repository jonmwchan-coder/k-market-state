const assert=require('node:assert/strict'),B=require('../trade-lab-risk-bridge.js');
require('../trade-lab-plan.js');const P=globalThis.DKTradePlan;
const now=Date.parse('2026-12-11T15:00:00-05:00'),fields={instrument:'0DTE',account:'IBKR 0DTE',plannedPremiumEntry:'1.40',stressedStopPct:'40',maxLossUsd:'120'},actual={confirmed:true,ticker:'SPXW',strike:'7050',optionType:'Put',price:'1.35',qty:'1',time:'14:59:00'};
const f=B.makeConfirmedEntry({recordId:'trade-1',accountKey:fields.account,fields,actual,now});
assert.equal(f.entry.price,1.35);assert.equal(f.entry.plannedPremiumUsd,1.4);assert.equal(f.entry.date,'2026-12-11');assert.equal(f.entry.qty,1);assert.equal(f.entry.optionType,'Put');
assert.throws(()=>B.makeConfirmedEntry({recordId:'trade-1',accountKey:'Main',fields,actual,now}));assert.throws(()=>B.makeConfirmedEntry({recordId:'trade-1',accountKey:fields.account,fields,actual:{...actual,confirmed:false},now}));assert.throws(()=>B.makeConfirmedEntry({recordId:'trade-1',accountKey:fields.account,fields,actual:{...actual,time:'15:01:00'},now}));assert.throws(()=>B.makeConfirmedEntry({recordId:'trade-1',accountKey:fields.account,fields,actual:{...actual,qty:1.5},now}));
const risk={version:1,currency:'CAD',sessionDateET:'2026-12-11',generatedAtMs:now,sourceRevision:1,remainingCad:120,spendableCad:120,perTradeCapCad:120,fxCadPerUsd:1.4,estimatedBuyFeeUsd:1,estimatedSellFeeUsd:1,roundStepCad:25,reserveMode:'stress',locked:false,unresolvedReceipts:0,syncStatus:'confirmed',contractMultiplier:100};
const base=P.optionRisk(fields);assert.equal(base.recommended,2);assert.equal(B.linkedQuantity(base,fields,risk,now).recommended,2);assert.equal(B.linkedQuantity(base,fields,risk,now).deskRecommended,1);
assert.equal(B.linkedQuantity(base,fields,{...risk,remainingCad:75,spendableCad:75},now).deskRecommended,0);
assert.equal(B.linkedQuantity(base,fields,{...risk,reserveMode:'strict'},now).deskRecommended,0);
assert.equal(B.linkedQuantity(base,fields,{...risk,locked:true,spendableCad:0},now).deskRecommended,0);
assert.equal(B.linkedQuantity(base,fields,{...risk,unresolvedReceipts:1},now).deskRecommended,0);
assert.equal(B.linkedQuantity(base,fields,risk,now+31000).deskStatus,'unverified');
assert.equal(B.linkedQuantity(base,fields,risk,now,true).deskStatus,'unverified');
assert.equal(B.linkedQuantity(P.optionRisk({...fields,tradeQuantity:'2'}),{...fields,tradeQuantity:'2'},risk,now).deskOver,true);
assert.equal(B.isFreshRisk({...risk,remainingCad:-1},now),false);assert.equal(B.isFreshRisk(risk,Date.parse('2026-12-12T00:00:00-05:00')),false);
console.log('Market State linked entry and risk sizing tests passed');

const example={...fields,plannedEntry:'7875.80',plannedPremiumEntry:'2.30',stressedStopPct:'50',maxLossUsd:'900'};
const manual=P.optionRisk(example);
assert.equal(manual.recommended,7);assert.equal(manual.perContract,115);assert.equal(manual.plannedLoss,805);assert.equal(manual.extraForNext,20);
const actualBudget={...risk,remainingCad:131.40,spendableCad:131.40,perTradeCapCad:131.40,fxCadPerUsd:1.4257,roundStepCad:0};
const capped=B.linkedQuantity(manual,example,actualBudget,now);
assert.equal(capped.deskRecommended,0);assert.equal(capped.quantity,7);assert.equal(manual.recommended,7);
const reviewing=B.linkedQuantity(manual,example,{...actualBudget,spendableCad:0,unresolvedReceipts:1,syncStatus:'review'},now);
assert.equal(reviewing.deskRecommended,0);assert.equal(reviewing.deskStatus,'locked');
assert.equal(B.confirmationDefaults({...example,plannedTradeQuantity:capped.quantity}).qty,7);

const past=B.makeConfirmedEntry({recordId:'delayed-prior-day',accountKey:fields.account,fields,actual:{...actual,time:'14:55:00'},now:clockForPast(),sessionDate:'2026-12-10'});function clockForPast(){return now;}
assert.equal(past.entry.date,'2026-12-10');assert.equal(past.entry.expiry,'2026-12-10');assert.equal(past.entry.time,'14:55:00');

assert.equal(B.plannedRiskPercent('50','1.00','1'),50);
assert.equal(B.plannedRiskPercent('50','1.00','2'),25);
assert.equal(B.plannedRiskPercent('150','1.00','1'),100);
assert.equal(B.plannedRiskPercent('','1.00','1'),null);
assert.throws(()=>B.plannedRiskPercent('-50','1.00','1'));
assert.throws(()=>B.plannedRiskPercent('50','1.00','0'));
const plan50=B.makeConfirmedEntry({recordId:'plan50',accountKey:fields.account,fields:{...fields,maxLossUsd:'50',stressedStopPct:'75'},actual:{...actual,price:'1.00',qty:'1'},now});
assert.equal(plan50.entry.plannedLossPct,50);assert.equal(plan50.entry.stressPct,75);
const old=structuredClone(plan50),src={entry:plan50,revisionId:null};
const edited=B.makeCorrectedEntry(src,{...actual,price:'1.00',qty:'2',stressPct:75,lotto:false},now,{...fields,maxLossUsd:'50'});
assert.equal(edited.entry.plannedLossPct,25);assert.equal(edited.entry.stressPct,75);assert.equal(edited.entry.date,old.entry.date);assert.deepEqual(plan50,old);
assert.equal(B.makeCorrectedEntry(src,{...actual,price:'1.00',qty:'1',stressPct:75,lotto:false},now).entry.plannedLossPct,50);
assert.equal(B.makeCorrectedEntry(src,{...actual,price:'1.00',qty:'1',stressPct:75,lotto:false},now,{...fields,maxLossUsd:''}).entry.plannedLossPct,null);

assert.equal(B.plannedRiskPercent('.50','1.00','1'),.5);
assert.equal(B.plannedRiskPercent('50.','1.00','1'),50);
assert.throws(()=>B.plannedRiskPercent('50.001','1.00','1'));

// Risk budget is advisory under all Desk states, not merely when it is fresh.
const five={...fields,plannedPremiumEntry:'2.00',stressedStopPct:'50',maxLossUsd:'500'},fivePlan=P.optionRisk(five);
for(const [r,pending,t] of [[risk,false,now],[{...risk,remainingCad:0,spendableCad:0},false,now],[{...risk,locked:true,spendableCad:0},false,now],[{...risk,unresolvedReceipts:1},false,now],[risk,true,now],[risk,false,now+31000],[null,false,now]]){
 const x=B.linkedQuantity(fivePlan,five,r,t,pending);
 for(const k of ['recommended','quantity','plannedLoss','overBudget','extraForNext','perContract'])assert.equal(x[k],fivePlan[k],k);
 assert.equal(B.confirmationDefaults({...five,plannedTradeQuantity:x.quantity}).qty,5);
 const override={...five,tradeQuantity:'6'},y=B.linkedQuantity(P.optionRisk(override),override,r,t,pending);
 assert.equal(y.quantity,6);assert.equal(y.plannedLoss,600);assert.equal(y.overBudget,true);
 assert.equal(B.confirmationDefaults({...override,plannedTradeQuantity:y.quantity}).qty,6);
}
const invalid={...five,tradeQuantity:'1.5'};assert.equal(B.linkedQuantity(P.optionRisk(invalid),invalid,risk,now).quantity,null);
