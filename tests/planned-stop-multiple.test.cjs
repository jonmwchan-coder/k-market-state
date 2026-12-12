const test=require('node:test'),assert=require('node:assert/strict');
require('../trade-lab-plan.js');const P=globalThis.DKTradePlan,B=require('../trade-lab-risk-bridge.js'),C=require('../trade-lab-core.js');
const account='IBKR 0DTE',now=Date.parse('2026-12-11T15:00:00-05:00');
const base={instrument:'0DTE',account,direction:'Short',tradePlanSymbol:'SPX',plannedPremiumEntry:'2.00',plannedLossPct:'25',stressLossMultiple:'2',stressedStopPct:'99',maxLossUsd:'500'};
const actual={confirmed:true,ticker:'SPXW',optionType:'Put',strike:'7050.25',price:'2.00',qty:'5',time:'14:59:00'};
const make=(f=base,a=actual)=>B.makeConfirmedEntry({recordId:'stop-fixture',accountKey:account,fields:f,actual:a,now});
test('planned loss and multiple drive sizing, actual loss is separate from max USD',()=>{
 assert.equal(P.optionStressPercent(base),'50');
 const r=P.optionRisk(base);assert.equal(r.recommended,5);assert.equal(r.plannedLoss,500);assert.equal(r.extraForNext,100);
 assert.equal(P.optionRisk({...base,stressLossMultiple:'3'}).recommended,3);
 assert.equal(P.optionRisk({...base,tradeQuantity:'6'}).plannedLoss,600);
 const a=make();assert.equal(a.entry.plannedLossPct,25);assert.equal(a.entry.stressPct,50);
 const b=make({...base,maxLossUsd:'900'},{...actual,qty:'2',price:'1.25'});assert.equal(b.entry.plannedLossPct,25);assert.equal(b.entry.stressPct,50);
 assert.equal(B.confirmationDefaults(base).stressPct,50);
});
test('cap, precision, missing, invalid and Lotto assumptions',()=>{
 assert.equal(P.optionStressPercent({...base,plannedLossPct:'60'}),'100');
 assert.equal(P.optionStressPercent({...base,plannedLossPct:'12.34',stressLossMultiple:'1.25'}),'15.43');
 assert.equal(P.optionStressPercent({...base,stressLossMultiple:''}),'50');
 for(const f of [{plannedLossPct:''},{plannedLossPct:'0'},{plannedLossPct:'101'},{stressLossMultiple:'0.99'},{stressLossMultiple:'10'},{stressLossMultiple:'NaN'}]){
  const v={...base,...f};assert.equal(P.optionRisk(v),null);assert.throws(()=>make(v));
 }
 const lotto={...base,lottoMode:'true',plannedLossPct:''};assert.equal(P.optionStressPercent(lotto),'100');assert.equal(make(lotto).entry.plannedLossPct,null);assert.equal(make(lotto).entry.stressPct,100);
});
test('legacy and corrected plans retain history; explicit stops survive clone',()=>{
 const legacy={instrument:'0DTE',account,plannedPremiumEntry:'2.00',stressedStopPct:'40',maxLossUsd:'100'};
 const original=make(legacy);assert.equal(original.entry.plannedLossPct,10);assert.equal(original.entry.stressPct,40);
 const corrected=B.makeCorrectedEntry({entry:original},{...actual,stressPct:50,lotto:false},now,base);
 assert.equal(corrected.entry.plannedLossPct,25);assert.equal(corrected.entry.stressPct,50);assert.equal(original.entry.stressPct,40);assert.equal(original.entry.plannedLossPct,10);
 const clone=C.cloneTradeDraft({id:'source',fields:base},base,{handoffId:'clone',label:'B',now});
 assert.equal(clone.fields.plannedLossPct,'25');assert.equal(clone.fields.stressLossMultiple,'2');
 const oldClone=C.cloneTradeDraft({id:'source',fields:legacy},legacy,{handoffId:'clone',label:'B',now});
 assert.equal(Object.hasOwn(oldClone.fields,'plannedLossPct'),false);
});

test('computed stress feeds the existing Desk advisory calculation, not the intended stop',()=>{
 const risk={version:1,currency:'CAD',sessionDateET:B.etParts(now).day,generatedAtMs:now,sourceRevision:1,remainingCad:450,spendableCad:450,perTradeCapCad:450,fxCadPerUsd:1.4,estimatedBuyFeeUsd:1,estimatedSellFeeUsd:1,roundStepCad:25,reserveMode:'stress',locked:false,unresolvedReceipts:0,syncStatus:'confirmed',contractMultiplier:100};
 const old={plannedPremiumEntry:'2.00',stressedStopPct:'50',maxLossUsd:'500'},a=B.linkedQuantity(P.optionRisk(base),base,risk,now),b=B.linkedQuantity(P.optionRisk(old),old,risk,now);
 assert.deepEqual(a,b);assert.equal(a.quantity,5);assert.equal(a.deskOver,true);
});
