const test=require('node:test'),assert=require('node:assert/strict'),B=require('../trade-lab-risk-bridge.js');
require('../trade-lab-plan.js');
const P=globalThis.DKTradePlan,now=Date.parse('2026-12-11T15:00:00-05:00'),day='2026-12-11',accountKey='IBKR 0DTE';
const raw=B.makeConfirmedEntry({recordId:'trade-g',accountKey,fields:{instrument:'0DTE',account:accountKey,stressedStopPct:'40',plannedPremiumEntry:'1.40'},actual:{confirmed:true,ticker:'SPXW',optionType:'Call',strike:'6700',price:'1.4',qty:'2',time:'14:59:00'},now});
const record={id:raw.recordId,status:'live',calendarDate:day,fields:{instrument:'0DTE',account:accountKey},riskDeskEntry:raw,notes:[]};
test('corrected actual fill retains original journal identity and date',()=>{
 const original=B.resolveLinkedSource([record]),edited=B.makeCorrectedEntry(original,{...raw.entry,confirmed:true,strike:'6710',stressPct:'40'},now+86400000);
 assert.equal(edited.entry.strike,6710);assert.equal(edited.entry.date,day);assert.equal(edited.recordId,raw.recordId);assert.equal(record.riskDeskEntry.entry.strike,6700);
 const note={id:'amend-1',kind:B.amendmentKind,at:now,parentRevisionId:null,basePositionId:'old-position',returnId:'return-1',entry:edited};
 assert.equal(B.resolveLinkedSource([record,{...record,notes:[note]}]).entry.entry.strike,6710);
 assert.throws(()=>B.resolveLinkedSource([{...record,notes:[note,{...note,id:'fork'}]}]));
 assert.throws(()=>B.resolveLinkedSource([{...record,notes:[{...note,entry:{...edited,accountKey:'wrong'}}]}]));
 const unchanged=B.makeCorrectedEntry(original,{...raw.entry,confirmed:true,stressPct:'40'},now);
 assert.equal(B.canonicalEntry(unchanged),B.canonicalEntry(raw));
});
test('actual fill wheels preserve strike decimals, premium decimals and integer quantity',()=>{
 const strike=P.priceWheelParts(6710.125,'SPX',{width:4,precision:3});assert.equal(P.priceWheelValue(strike.integer,strike.fraction,3),'6710.125');
 const premium=P.priceWheelParts(1.2345,'SPX',{width:3,precision:4});assert.equal(P.priceWheelValue(premium.integer,premium.fraction,4),'1.2345');
 const quantity=P.priceWheelParts(2,'SPX',{width:2,precision:0});assert.equal(quantity.fraction,'');assert.equal(P.priceWheelValue(quantity.integer,quantity.fraction,0),'2');
});
