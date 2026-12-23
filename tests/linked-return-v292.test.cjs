const test=require('node:test');
const assert=require('node:assert/strict');
const B=require('../trade-lab-risk-bridge.js');
const {create}=require('../trade-lab-risk-ui.js');

const accountKey='IBKR 0DTE',now=()=>Date.now();
const fields={instrument:'0DTE',account:accountKey,direction:'Short',tradePlanSymbol:'SPX',plannedEntry:'7050.25',plannedPremiumEntry:'1.40',plannedTradeQuantity:1,tradeQuantity:'2',stressedStopPct:'40',lottoMode:'false'};
function record(){
 const t=now(),date=B.etParts(t).day;
 const raw=B.makeConfirmedEntry({recordId:'fixture-return',accountKey,fields,actual:{confirmed:true,ticker:'SPXW',optionType:'Put',strike:'7050.25',price:'1.40',qty:'2',time:B.etParts(t).time},now:t});
 return {id:raw.recordId,status:'live',calendarDate:date,fields,riskDeskEntry:raw,notes:[]};
}
test('confirmation carries newest plan and quantity with two-decimal strike; original activation time retained',()=>{
 const old=record().riskDeskEntry.entry;
 const defaults=B.confirmationDefaults({...fields,plannedStrike:'7060',plannedEntry:'7059.75',plannedPremiumEntry:'1.8',tradeQuantity:'3',lottoMode:'true'},old,true);
 assert.equal(defaults.strike,'7060.00');assert.equal(defaults.price,1.8);assert.equal(defaults.qty,3);assert.equal(defaults.lotto,true);assert.equal(defaults.stressPct,100);assert.equal(defaults.time,old.time);
 const unchanged=B.confirmationDefaults(fields,old,false);assert.equal(unchanged.strike,'7050.25');
});
test('explicit confirmation required and strike precision validated',()=>{
 const r=record(),entry=r.riskDeskEntry.entry;
 const call=actual=>B.makeConfirmedEntry({recordId:r.id,accountKey,fields,actual,now:now()});
 assert.throws(()=>call({...entry,confirmed:false}));
 assert.throws(()=>call({...entry,confirmed:true,strike:7050.251}));
 assert.equal(call({...entry,confirmed:true}).entry.qty,2);
});
function projection(accountName='Cash'){
 return {version:1,currency:'CAD',sessionDateET:B.etParts().day,generatedAtMs:now(),sourceRevision:9,remainingCad:120,spendableCad:120,perTradeCapCad:60,fxCadPerUsd:1.4,estimatedBuyFeeUsd:1,estimatedSellFeeUsd:1,roundStepCad:0,reserveMode:'stress',locked:false,unresolvedReceipts:0,syncStatus:'confirmed',contractMultiplier:100,accountName,allocationCad:120,realizedLossCad:0,reservedRiskCad:0,exceededCad:0};
}
function fixture(){
 const r=record(),calls=[];let archived=false,wasArchived=false,owner='owner-a',account=accountKey,receipt={status:'accepted',positionId:'position-fixture',ledgerRevision:9,returnEligible:true,entryRevisionId:null},failReturn=false,holdReturn=null;
 globalThis.DKRiskBridge={...B,createClient:()=>({call:async(action,data)=>{
  calls.push({action,data});
  if(action==='risk')return projection(account);
  if(action==='receipt')return {receipt:structuredClone(receipt)};
  if(action==='receipts')return {receipts:data.recordIds.map(recordId=>({recordId,receipt:structuredClone(receipt)}))};
  if(action==='return'){
   if(failReturn)throw Error('offline');
   if(holdReturn)await holdReturn;
   receipt={...receipt,status:'returned',returnEligible:false,returnId:'return-fixture',ledgerRevision:10};return {status:'returned',receipt:structuredClone(receipt)};
  }
  if(action==='resubmit'||action==='submit'||action==='correct')throw Error('unexpected financial mutation');
  throw Error('unexpected action '+action);
 }})};
 globalThis.DKTradeLabCloud={backupToken:async()=>'fixture',syncRiskDeskRecord:async()=>{}};
 const ui=create({enabled:()=>true,owner:()=>owner,account:()=>account,instrument:()=>'0DTE',records:()=>[r],imports:()=>[],archived:()=>archived,wasArchived:()=>wasArchived});
 return {r,ui,calls,archive(v){archived=v;if(v)wasArchived=true;},setReceipt(v){receipt=v;},setOwner(v){owner=v;},setAccount(v){account=v;},failReturn(){failReturn=true;},holdReturn(p){holdReturn=p;},get receipt(){return receipt;}};
}
test('archive journal only and restore never auto submit or release risk',async()=>{
 const f=fixture();f.archive(true);await f.ui.scan();f.archive(false);await f.ui.scan();
 assert.equal(f.calls.filter(c=>['submit','resubmit','correct','return'].includes(c.action)).length,0);
});
test('return invalidates available risk while waiting, and only acknowledges exact receipt',async()=>{
 const f=fixture();await f.ui.refresh(true);assert.ok(f.ui.current());
 const expected=await f.ui.readReceipt(f.r);let release;f.holdReturn(new Promise(r=>release=r));
 const result=f.ui.returnEntry(f.r,expected);
 assert.equal(f.ui.current(),null);assert.ok(f.ui.lastKnown());assert.equal(f.ui.pending(accountKey),true);
 await assert.rejects(()=>f.ui.returnEntry(f.r,expected));release();const out=await result;
 assert.equal(out.status,'returned');assert.equal(f.calls.filter(c=>c.action==='return').length,1);
 assert.equal(f.calls.find(c=>c.action==='return').data.ledgerRevision,9);
 assert.equal(f.calls.find(c=>c.action==='return').data.confirmedErroneous,true);
});
test('verified or closed executions cannot call return, including forged user button attempt',async()=>{
 const f=fixture();for(const receipt of [{...f.receipt,returnEligible:false},{...f.receipt,status:'closed'}]){
  await assert.rejects(()=>f.ui.returnEntry(f.r,receipt));
 }
 assert.equal(f.calls.some(c=>c.action==='return'),false);
});
test('failed return stays unverified and cannot auto restore',async()=>{
 const f=fixture();const expected=await f.ui.readReceipt(f.r);f.failReturn();
 await assert.rejects(()=>f.ui.returnEntry(f.r,expected));assert.equal(f.ui.pending(accountKey),true);
 await f.ui.scan();assert.equal(f.calls.filter(c=>['submit','resubmit','correct'].includes(c.action)).length,0);
});
test('last known risk cannot cross account or owner boundary',async()=>{
 const f=fixture();await f.ui.refresh(true);assert.ok(f.ui.current());assert.ok(f.ui.lastKnown());
 f.setAccount('Other');assert.equal(f.ui.current(),null);assert.equal(f.ui.lastKnown(),null);
 await f.ui.refresh(true);f.setOwner('owner-b');assert.equal(f.ui.current(),null);assert.equal(f.ui.lastKnown(),null);
});
test('risk sizing preserves strict, stress, fee/FX, stale, lockout and pending boundaries',()=>{
 const plan={...fields,tradeQuantity:''},base={recommended:5,quantity:5,validOverride:true,perContract:56,plannedLoss:280,extraForNext:1,overBudget:false},r=projection();
 const enough={...r,perTradeCapCad:100,spendableCad:100};
 // Preserve the exact previous budget boundaries as advisory metrics; only
 // the user-authorized effect on the independent Market State plan changes.
 for(const [projection,pending,expected] of [[r,false,0],[enough,false,1],[{...enough,reserveMode:'strict'},false,0],[{...enough,locked:true},false,0],[enough,true,null],[{...enough,generatedAtMs:now()-60000},false,null]]){
  const result=B.linkedQuantity(base,plan,projection,now(),pending);
  assert.equal(result.deskRecommended,expected);
  assert.equal(result.recommended,5);assert.equal(result.quantity,5);assert.equal(result.plannedLoss,280);assert.equal(result.overBudget,false);
  if(expected!==null)assert.equal(result.deskOver,true);
  else assert.equal(result.deskStatus,'unverified');
 }
});

test('saved journal strike displays immediately without changing confirmed execution',()=>{
 const r=record(),before=structuredClone(r.riskDeskEntry),fieldsNew={...r.fields,plannedStrike:'6999',plannedEntry:'6998.50'};
 const edit={at:Date.now()+1,fields:fieldsNew};
 assert.equal(B.captureHeadingOption(r,fieldsNew,edit).strike,6999);
 assert.deepEqual(r.riskDeskEntry,before);
 assert.equal(B.captureHeadingOption(r,fieldsNew,null).strike,before.entry.strike);
});
test('legacy recovery is explicit and scoped to a current receipt',async()=>{
 const f=fixture(),expected={...f.receipt,status:'review',legacyReturnId:'legacy-fixture'};
 globalThis.DKRiskBridge={...B,createClient:()=>({call:async(action,data)=>{
  assert.equal(action,'confirmLegacyReturn');assert.equal(data.confirmedErroneous,true);assert.equal(data.returnId,'legacy-fixture');return {receipt:{...expected,status:'returned',returnId:'legacy-fixture'}};
 }})};
 const ui=create({enabled:()=>true,owner:()=>'owner',account:()=>accountKey,instrument:()=>'Futures',records:()=>[f.r],imports:()=>[],archived:()=>true});
 await assert.rejects(()=>ui.confirmLegacyReturn(f.r,{...expected,legacyReturnId:null}));
 const result=await ui.confirmLegacyReturn(f.r,expected);assert.equal(result.status,'returned');
});

test('an archived test can be explicitly returned without restoring journal or auto submitting',async()=>{
 const f=fixture();f.archive(true);const expected=await f.ui.readReceipt(f.r);
 await assert.rejects(()=>f.ui.returnEntry(f.r,expected));
 const out=await f.ui.returnEntry(f.r,expected,{fromArchive:true});
 assert.equal(out.status,'returned');await f.ui.scan();assert.equal(f.calls.filter(c=>c.action==='return').length,1);assert.equal(f.calls.filter(c=>['submit','resubmit','correct'].includes(c.action)).length,0);
});

test('risk waits for auth readiness and requests immediately on sign-in, Options entry and account switch',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),listeners=new Map(),calls=[];let ready=false,mode='0DTE',account='A',owner='owner-a',release=null;
 const context={DKRiskBridge:{...B,createClient:()=>({call:async(action,data)=>{calls.push({action,...data});if(action==='risk'){if(release)await release;return projection(data.accountKey);}throw Error('unexpected action');}})},DKTradeLabCloud:{riskSessionReady:()=>ready},navigator:{onLine:true},document:{hidden:false,addEventListener(){}},addEventListener:(name,fn)=>listeners.set(name,fn),setInterval(){},Date};
 vm.runInNewContext(fs.readFileSync(require.resolve('../trade-lab-risk-ui.js'),'utf8'),context);
 const ui=context.DKRiskBridgeUI.create({enabled:()=>true,owner:()=>owner,account:()=>account,instrument:()=>mode,records:()=>[],imports:()=>[]});
 ui.start();assert.equal(calls.length,0);assert.equal(ui.current(),null);
 ready=true;listeners.get('dk:cloud-session')();assert.equal(calls[0].accountKey,'A');
 await new Promise(setImmediate);assert.equal(ui.current().accountName,'A');
 const n=calls.length;mode='Futures';await ui.refresh();mode='0DTE';await ui.refresh();assert.equal(calls.length,n+1);
 account='B';await ui.refresh();assert.equal(ui.current().accountName,'B');
 ready=false;listeners.get('dk:cloud-session')();assert.equal(ui.current(),null);assert.equal(ui.lastKnown(),null);
 const before=calls.length;await ui.refresh(true);assert.equal(calls.length,before);
 ready=true;listeners.get('dk:cloud-session')();await new Promise(setImmediate);assert.equal(ui.current().accountName,'B');
});

test('closed-market preview has zero spendable risk and cannot modify independent sizing',()=>{
 const r={...projection(),riskDateET:B.etParts().day,planningPreview:true,spendableCad:0};
 assert.equal(B.isFreshRisk(r),true);assert.equal(B.isFreshRisk({...r,spendableCad:1}),false);
 assert.equal(B.isFreshRisk({...r,riskDateET:'2000-01-01'}),false);
 const base={recommended:5,quantity:5,plannedLoss:280,overBudget:false};
 const result=B.linkedQuantity(base,fields,r,now());assert.equal(result.deskStatus,'preview');assert.equal(result.deskRecommended,null);assert.equal(result.quantity,5);assert.equal(result.plannedLoss,280);
});
test('Desk revision change triggers read-only receipt refresh without waiting for outbox scan',async()=>{
 const r=record(),calls=[];let rev=9,receipt={status:'accepted',positionId:'pos',entryRevisionId:null,ledgerRevision:9,returnEligible:true};
 globalThis.DKRiskBridge={...B,createClient:()=>({call:async(action,data)=>{calls.push({action,data});if(action==='risk')return {...projection(),sourceRevision:rev,remainingCad:rev===9?40:120,spendableCad:rev===9?40:120};if(action==='receipt')return {receipt:structuredClone(receipt)};
  if(action==='receipts')return {receipts:data.recordIds.map(recordId=>({recordId,receipt:structuredClone(receipt)}))};throw Error('unexpected mutation');}})};
 globalThis.DKTradeLabCloud={backupToken:async()=>'fixture'};
 const ui=create({enabled:()=>true,owner:()=>'owner-a',account:()=>accountKey,instrument:()=>'0DTE',records:()=>[r],imports:()=>[],archived:()=>false});
 await ui.refresh(true);await ui.readReceipt(r);assert.equal(ui.status(r).status,'accepted');
 rev=10;receipt={...receipt,status:'returned',returnId:'return-a',ledgerRevision:10,returnEligible:false};
 await ui.refresh(true);await new Promise(setImmediate);
 assert.equal(ui.current().remainingCad,120);assert.equal(ui.status(r).status,'returned');assert.ok(calls.some(c=>c.action==='risk'&&c.data.planningPreview===true));
 assert.equal(calls.some(c=>!['risk','receipt','receipts'].includes(c.action)),false);
});
test('a delayed older receipt cannot overwrite a newer returned receipt',async()=>{
 const r=record();let first=true,release;
 globalThis.DKRiskBridge={...B,createClient:()=>({call:async(action)=>{assert.equal(action,'receipt');if(first){first=false;return new Promise(resolve=>{release=()=>resolve({receipt:{status:'accepted',positionId:'pos',entryRevisionId:null,ledgerRevision:9}})});}return {receipt:{status:'returned',positionId:'pos',returnId:'ret',entryRevisionId:null,ledgerRevision:10}};}})};
 globalThis.DKTradeLabCloud={backupToken:async()=>'fixture'};
 const ui=create({enabled:()=>true,owner:()=>'owner',account:()=>accountKey,instrument:()=>'0DTE',records:()=>[r],imports:()=>[],archived:()=>false});
 const delayed=ui.readReceipt(r);const newer=await ui.readReceipt(r);assert.equal(newer.status,'returned');
 release();await assert.rejects(()=>delayed,/Older receipt revision/);assert.equal(ui.status(r).status,'returned');
});

test('risk refresh coalesces duplicate events, polls only visible 0DTE and updates revised maximum',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),listeners=new Map(),ticks=[],calls=[];let time=Date.now(),limit=120,rev=9,shown=true,mode='0DTE',release=null,waitFor=null,changes=0;
 class Clock extends Date{static now(){return time;}}
 const risk=()=>({...projection(),sessionDateET:B.etParts(time).day,generatedAtMs:time,sourceRevision:rev,allocationCad:limit,remainingCad:limit-20,spendableCad:0,riskDateET:B.etParts(time).day,planningPreview:true});
 const ctx={DKRiskBridge:{...B,isFreshRisk:(r)=>B.isFreshRisk(r,time),createClient:()=>({call:async(action,data)=>{assert.equal(action,'risk');assert.equal(data.planningPreview,true);calls.push(data);const captured=risk();if(waitFor)await waitFor;return captured;}})},DKTradeLabCloud:{riskSessionReady:()=>true},navigator:{onLine:true},document:{hidden:false,addEventListener:(n,f)=>listeners.set(n,f)},addEventListener:(n,f)=>listeners.set(n,f),setInterval:(f,ms)=>ticks.push({f,ms}),Date:Clock};
 vm.runInNewContext(fs.readFileSync(require.resolve('../trade-lab-risk-ui.js'),'utf8'),ctx);
 const ui=ctx.DKRiskBridgeUI.create({enabled:()=>true,owner:()=>'owner',account:()=>accountKey,instrument:()=>mode,visible:()=>shown,records:()=>[],imports:()=>[],onChange:()=>changes++});
 ui.start();await new Promise(setImmediate);assert.equal(calls.length,1);assert.equal(ui.current().allocationCad,120);
 const interval=ticks.find(x=>x.ms===1000).f;time+=1000;const priorChanges=changes;interval();await new Promise(setImmediate);assert.equal(calls.length,1);assert.equal(changes,priorChanges);
 limit=150;rev=10;time+=25000;interval();await new Promise(setImmediate);assert.equal(calls.length,2);assert.equal(ui.current().allocationCad,150);assert.equal(ui.current().remainingCad,130);
 shown=false;time+=12000;interval();await new Promise(setImmediate);assert.equal(calls.length,2);shown=true;ctx.document.hidden=true;interval();await new Promise(setImmediate);assert.equal(calls.length,2);ctx.document.hidden=false;
 waitFor=new Promise(r=>release=r);const a=ui.refresh(true),b=ui.refresh(true);listeners.get('focus')();listeners.get('visibilitychange')();assert.equal(calls.length,3);release();waitFor=null;await Promise.all([a,b]);await new Promise(setImmediate);assert.equal(calls.length,3);
 time+=120000;interval();await new Promise(setImmediate);assert.equal(calls.length,3,'idle tick must not request risk');
 mode='Futures';time+=12000;interval();await new Promise(setImmediate);assert.equal(calls.length,3);
 mode='0DTE';await ui.refresh();assert.equal(calls.length,4);
});
test('an invalidated in-flight risk response cannot overwrite newer account or mutation state',async()=>{
 const calls=[];let account='A',release,held=true;
 globalThis.DKRiskBridge={...B,createClient:()=>({call:async(action,data)=>{assert.equal(action,'risk');calls.push(data.accountKey);const p=projection(data.accountKey);if(held){held=false;await new Promise(r=>release=r);}return p;}})};
 globalThis.DKTradeLabCloud={backupToken:async()=>'fixture'};
 const ui=create({enabled:()=>true,owner:()=>'owner',account:()=>account,instrument:()=>'0DTE',records:()=>[],imports:()=>[]});
 const first=ui.refresh(true);account='B';const second=ui.refresh(true);assert.equal(ui.current(),null);assert.deepEqual(calls,['A']);release();await Promise.all([first,second]);assert.deepEqual(calls,['A','B']);assert.equal(ui.current().accountName,'B');
});
test('acknowledged records do not repeat expensive receipt requests on later scans',async()=>{
 const f=fixture();await f.ui.readReceipt(f.r);const reads=f.calls.filter(x=>x.action==='receipt').length;
 await f.ui.scan();await f.ui.scan();assert.equal(f.calls.filter(x=>x.action==='receipt').length,reads);
 assert.equal(f.calls.filter(x=>['submit','correct','reconcile'].includes(x.action)).length,0);
});

test('startup receipt verification uses one batch and never resubmits acknowledged records',async()=>{
 const f=fixture();await f.ui.scan();assert.equal(f.ui.status(f.r).status,'accepted');
 assert.equal(f.calls.filter(x=>x.action==='receipts').length,1);
 assert.equal(f.calls.filter(x=>x.action==='receipt').length,0);
 assert.equal(f.calls.filter(x=>['submit','correct','reconcile'].includes(x.action)).length,0);
 await f.ui.scan();assert.equal(f.calls.filter(x=>x.action==='receipts').length,1);
});
