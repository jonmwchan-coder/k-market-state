(function(root){
'use strict';
const ENDPOINT='https://qgfahvkcbdqfmjbpxgec.supabase.co/functions/v1/risk-bridge';
const PUBLIC_KEY='sb_publishable_W3B9JwUFJ8KvlzkN6YqUOA_EuRMtfk8';
const ID=/^[A-Za-z0-9_-]{1,120}$/;
const num=(x,min,max,integer=false)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max&&(!integer||Number.isInteger(x));
function etParts(now=Date.now()){
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now));
 const get=k=>p.find(x=>x.type===k)?.value;
 return {day:get('year')+'-'+get('month')+'-'+get('day'),time:get('hour')+':'+get('minute')+':'+get('second')};
}
// Shared calculation with the plan editor; Node fixtures use the same module.
function planModule(){if(!root.DKTradePlan&&typeof module!=='undefined'&&module.exports)require('./trade-lab-plan.js');return root.DKTradePlan;}
function stressFor(fields){if(fields.lottoMode===true||fields.lottoMode==='true')return '100';return Object.hasOwn(fields,'plannedLossPct')?planModule().optionStressPercent(fields):String(fields.stressedStopPct??'').trim();}
// Defaults are suggestions only; explicit fill confirmation remains mandatory.
function confirmationDefaults(fields={},existing=null,preferPlan=true){
 const positive=(v,max,integer=false)=>{const n=Number(v);return String(v??'').trim()&&Number.isFinite(n)&&n>0&&n<=max&&(!integer||Number.isInteger(n))?n:null;};
 const first=(...xs)=>xs.find(x=>x!==null&&x!==undefined&&x!=='')??'';
 const strikeValue=v=>{const n=positive(v,99999.99);return n!==null&&Math.abs(n*100-Math.round(n*100))<1e-6?n.toFixed(2):null;};
 const plannedQty=first(positive(fields.tradeQuantity,99999,true),positive(fields.plannedTradeQuantity,99999,true));
 const choose=(planned,old)=>preferPlan?first(planned,old):first(old,planned);
 const lotto=preferPlan&&Object.hasOwn(fields,'lottoMode')?fields.lottoMode===true||fields.lottoMode==='true':existing?existing.lotto===true:fields.lottoMode===true||fields.lottoMode==='true';
 const stress=lotto?100:Object.hasOwn(fields,'plannedLossPct')?(positive(stressFor({...fields,lottoMode:lotto}),100)??''):choose(positive(fields.stressedStopPct,100),existing?.lotto?null:positive(existing?.stressPct,100));
 const root=String(fields.tradePlanSymbol||'').trim().toUpperCase(),ticker=root==='SPX'?'SPXW':root;
 return {ticker:choose(ticker,existing?.ticker),optionType:choose(fields.direction==='Long'?'Call':fields.direction==='Short'?'Put':null,existing?.optionType),strike:choose(strikeValue(fields.plannedStrike),strikeValue(existing?.strike)),price:choose(positive(fields.plannedPremiumEntry,100000),positive(existing?.price,100000)),qty:choose(plannedQty,positive(existing?.qty,99999,true)),time:existing?.time||etParts().time,lotto,stressPct:stress};
}
// Planned loss is a USD scenario, not the stress reserve or permission to trade.
// Derive a percentage of confirmed gross position premium, not the planned
// quote or the underlying index. Desk retains its existing fee-inclusive
// estimates and separate stress/strict reserve calculation.
function plannedRiskPercent(lossUsd,price,qty){
 const raw=String(lossUsd??'').trim();
 if(!raw)return null;
 const loss=Number(raw),p=Number(price),q=Number(qty);
 if(!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)||raw.split('.')[0].length>6||!num(loss,0.01,999999.99))throw Error('Enter a valid positive Max Loss USD or clear it.');
 if(!num(p,.0001,100000)||!num(q,1,99999,true))throw Error('Confirm actual premium and whole contract quantity to calculate planned risk.');
 return Math.min(100,Math.round(loss/(p*q*100)*100*1e8)/1e8);
}
// Explicit new stops are percentages of premium, never the USD sizing ceiling.
// Legacy plans retain the previous conversion or existing receipt percentage.
function plannedEntryLossPercent(fields,price,qty,existing=null){
 if(Object.hasOwn(fields,'plannedLossPct')){
  const v=String(fields.plannedLossPct??'').trim();
  if(!v)return null;
  if(!planModule().validPlanNumber(v,planModule().planNumberSpec('plannedLossPct')))throw Error('Enter a valid Planned Loss % or clear it.');
  return Number(v);
 }
 return Object.hasOwn(fields,'maxLossUsd')?plannedRiskPercent(fields.maxLossUsd,price,qty):existing?.plannedLossPct??null;
}
function makeConfirmedEntry({recordId,accountKey,fields,actual,now=Date.now(),sessionDate=null}){
 if(!ID.test(recordId||'')||typeof accountKey!=='string'||!accountKey.trim()||fields?.instrument!=='0DTE'||fields.account!==accountKey||actual?.confirmed!==true)throw Error('Confirm actual 0DTE execution and account.');
 const current=etParts(now),date=sessionDate||current.day,ticker=String(actual.ticker||'').trim().toUpperCase(),optionType=actual.optionType,strike=Number(actual.strike),price=Number(actual.price),qty=Number(actual.qty),lotto=fields.lottoMode===true||fields.lottoMode==='true',stress=Number(stressFor(fields)),time=String(actual.time||'').length===5?actual.time+':00':String(actual.time||'');
 if(!/^[A-Z][A-Z0-9.-]{0,11}$/.test(ticker)||!['Call','Put'].includes(optionType)||!num(strike,.01,99999.99)||Math.abs(strike*100-Math.round(strike*100))>1e-6||!num(price,.0001,100000)||!num(qty,1,99999,true)||!lotto&&(!stressFor(fields)||!num(stress,0,100))||!/^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/.test(time)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>current.day||date===current.day&&time>current.time)throw Error('Enter the actual contract, quantity, premium, ET execution time and stress assumption.');
 const optional=(x,min,max)=>{if(x===undefined||x===null||String(x).trim()==='')return null;const n=Number(x);if(!num(n,min,max))throw Error('Invalid optional planning value');return n;};
 return {recordId,accountKey,instrument:'0DTE',status:'live',confirmedActualFill:true,entry:{ticker,optionType,strike,expiry:date,date,time,qty,price,stressPct:stress,lotto,plannedLossPct:plannedEntryLossPercent(fields,price,qty),plannedPremiumUsd:optional(fields.plannedPremiumEntry,.0001,100000),underlyingAtEntry:optional(actual.underlyingAtEntry,.0001,100000000)}};
}
function makeCorrectedEntry(source,actual,now=Date.now(),fields=null){
 const prior=source?.entry;
 if(!prior?.entry)throw Error('Original confirmed entry unavailable');
 const old=prior.entry;
 const result=makeConfirmedEntry({recordId:prior.recordId,accountKey:prior.accountKey,fields:{instrument:'0DTE',account:prior.accountKey,lottoMode:actual.lotto===true,stressedStopPct:actual.stressPct,plannedPremiumEntry:old.plannedPremiumUsd,...(fields&&Object.hasOwn(fields,'plannedLossPct')?{plannedLossPct:fields.plannedLossPct,stressLossMultiple:fields.stressLossMultiple}:{})},actual:{...actual,underlyingAtEntry:old.underlyingAtEntry},now,sessionDate:old.date});
 result.entry.plannedLossPct=plannedEntryLossPercent(fields||{},result.entry.price,result.entry.qty,old);
 return result;
}
function validRiskView(r){
 if(!r)return false;
 if(r.planningPreview===undefined&&r.riskDateET===undefined)return true; // legacy bridge
 return typeof r.planningPreview==='boolean'&&/^\d{4}-\d{2}-\d{2}$/.test(r.riskDateET||'')&&
  (r.planningPreview?r.riskDateET>=r.sessionDateET&&r.spendableCad===0:r.riskDateET===r.sessionDateET);
}
function isFreshRisk(r,now=Date.now()){
 return !!r&&validRiskView(r)&&r.version===1&&r.currency==='CAD'&&r.sessionDateET===etParts(now).day&&num(r.generatedAtMs,now-30000,now+5000)&&Number.isSafeInteger(r.sourceRevision)&&r.sourceRevision>=0&&num(r.remainingCad,0,1e12)&&num(r.spendableCad,0,r.remainingCad)&&num(r.perTradeCapCad,0,1e12)&&num(r.fxCadPerUsd,.000001,100)&&num(r.estimatedBuyFeeUsd,0,1000)&&num(r.estimatedSellFeeUsd,0,1000)&&num(r.roundStepCad,0,1e9)&&['strict','stress'].includes(r.reserveMode)&&typeof r.locked==='boolean'&&Number.isSafeInteger(r.unresolvedReceipts)&&r.unresolvedReceipts>=0&&r.contractMultiplier===100;
}
function linkedQuantity(base,fields,r,now=Date.now(),localPending=false){
 if(!base)return null;
 if(!isFreshRisk(r,now)||localPending)return {...base,deskStatus:'unverified',deskRecommended:null};
 if(r.planningPreview&&!r.locked&&!r.unresolvedReceipts&&r.syncStatus==='confirmed')return {...base,deskStatus:'preview',deskRecommended:null};
 const blocked=r.locked||r.unresolvedReceipts>0||r.syncStatus!=='confirmed',allowance=blocked?0:Math.min(r.perTradeCapCad,r.spendableCad);
 const stress=Number(stressFor(fields)),price=Number(fields.plannedPremiumEntry),round2=n=>Math.round((n+Number.EPSILON)*100)/100;
 const cost=q=>{
  if(q<=0)return 0;
  const buy=round2(q*r.estimatedBuyFeeUsd),sell=round2(q*r.estimatedSellFeeUsd),premium=q*price*100;
  const raw=(premium+buy)*r.fxCadPerUsd*(r.reserveMode==='strict'?1:stress/100);
  const reserve=r.roundStepCad>0?Math.ceil((raw-1e-8)/r.roundStepCad)*r.roundStepCad:raw;
  return Math.max(reserve,(premium*stress/100+buy+sell)*r.fxCadPerUsd);
 };
 const fits=q=>!blocked&&q<=99999&&cost(q)<=allowance+.005;
 let lo=0,hi=Math.min(base.recommended,99999);
 while(lo<hi){const m=Math.ceil((lo+hi)/2);if(fits(m))lo=m;else hi=m-1;}
 // Desk capacity is advisory. Never replace the USD plan, manual quantity,
 // planned stress loss, or local over-budget flag with a CAD-derived value.
 const recommended=lo,quantity=base.quantity;
 return {...base,deskRecommended:recommended,deskStatus:blocked?'locked':'confirmed',deskLimited:blocked||recommended<base.recommended||!fits(recommended+1),deskOver:quantity!==null&&quantity>0&&!fits(quantity),deskExceededCad:blocked||quantity===null?null:Math.max(0,Math.ceil((cost(quantity)-allowance)*100-1e-8)/100),deskLimitKind:r.perTradeCapCad<r.spendableCad?'per-trade':'daily'};
}
function createClient(getToken,{fetcher=root.fetch,endpoint=ENDPOINT}={}){
 const blocked=new Map();
 return {async call(action,data={}){
  const read=['risk','receipt','receipts'].includes(action),scope=data.accountKey||'',backgroundKey=scope+'|'+action;
  if(read&&Date.now()<Math.max(blocked.get(scope)||0,blocked.get(backgroundKey)||0))throw Object.assign(Error('Risk Desk temporarily throttled; retry shortly'),{status:429,code:'RATE_LIMITED'});
  const token=await getToken();if(!token)throw Error('Sign in to Market State cloud sync.');
  const res=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json',apikey:PUBLIC_KEY,Authorization:'Bearer '+token},body:JSON.stringify({...data,action,bridgeProtocol:2}),cache:'no-store',signal:AbortSignal.timeout(15000)});
  let out;try{out=await res.json();}catch{throw Error('Risk Desk response unavailable');}
  if(!res.ok){if(read&&res.status===429)blocked.set(scope,Date.now()+60000);else if(read&&action!=='receipt'&&res.status>=500)blocked.set(backgroundKey,Date.now()+30000);throw Object.assign(Error(out.error||'Risk Desk unavailable'),{code:out.code||'',status:res.status});}
  return out;
 }};
}
// Resolve immutable execution amendments, never by "latest timestamp wins".
// Concurrent branches, conflicting revisions and account/date changes fail closed.
const amendmentKind='risk_desk_entry_revision';
const revisionToken=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const canonicalEntry=v=>Array.isArray(v)?'['+v.map(canonicalEntry).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonicalEntry(v[k])).join(',')+'}':JSON.stringify(v)??'null';
function resolveLinkedSource(records){
 if(!Array.isArray(records)||!records.length)throw Error('Saved confirmed execution unavailable');
 const first=records[0],original=first?.riskDeskEntry;
 if(!original||!revisionToken(original.recordId)||first.id!==original.recordId||first.status!=='live'||first.fields?.instrument!=='0DTE'||first.fields?.account!==original.accountKey||first.calendarDate!==original.entry?.date)throw Error('Invalid original execution');
 const amendments=new Map();
 for(const r of records){
  if(!r||r.id!==first.id||r.status!==first.status||r.fields?.instrument!=='0DTE'||r.fields?.account!==original.accountKey||r.calendarDate!==first.calendarDate||canonicalEntry(r.riskDeskEntry)!==canonicalEntry(original))throw Error('Conflicting original trade snapshots');
  for(const note of r.notes||[]){
   if(note?.kind!==amendmentKind)continue;
   if(!revisionToken(note.id)||!(note.parentRevisionId===null||revisionToken(note.parentRevisionId))||typeof note.basePositionId!=='string'||!note.basePositionId||note.basePositionId.length>400||!(note.returnId===null||typeof note.returnId==='string'&&note.returnId.length>0&&note.returnId.length<=160)||!Number.isSafeInteger(note.at))throw Error('Invalid execution amendment');
   const raw=note.entry;
   if(!raw||raw.recordId!==original.recordId||raw.accountKey!==original.accountKey||raw.instrument!=='0DTE'||raw.status!=='live'||raw.confirmedActualFill!==true||raw.entry?.date!==original.entry.date||raw.entry?.expiry!==original.entry.date)throw Error('Execution correction changes linked account or session; reconcile separately');
   if(amendments.has(note.id)&&canonicalEntry(amendments.get(note.id))!==canonicalEntry(note))throw Error('Conflicting execution amendment');
   amendments.set(note.id,note);
  }
 }
 let revision=null,entry=original;
 const used=new Set();
 for(;;){
  const next=[...amendments.values()].filter(n=>n.parentRevisionId===(revision?.id??null));
  if(!next.length)break;
  if(next.length!==1||used.has(next[0].id))throw Error('Concurrent execution corrections; review before syncing');
  revision=next[0];used.add(revision.id);entry=revision.entry;
 }
 if(used.size!==amendments.size)throw Error('Execution correction history incomplete');
 return {entry,revision,revisionId:revision?.id??null,original};
}

// Display-only: use the latest saved journal contract if it was edited
// after the last confirmed Desk execution. Broker evidence is handled by the
// caller and remains higher priority. Never mutate actual-fill history.
function captureHeadingOption(record,fields,details){
 const source=resolveLinkedSource([record]),e=source.entry.entry;
 const edited=details&&Number(details.at)>Number(source.revision?.at??record.recordedAt??0);
 const strike=Number(fields?.plannedStrike),symbol=String(fields?.tradePlanSymbol||'').trim().toUpperCase();
 if(edited&&fields?.instrument==='0DTE'&&String(fields.plannedStrike??'').trim()&&num(strike,.01,99999.99)&&/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)&&['Long','Short'].includes(fields.direction)){
  return {underlying:symbol==='SPX'?'SPXW':symbol,strike,right:fields.direction==='Long'?'C':'P',expiry:e.expiry};
 }
 return {underlying:e.ticker,strike:e.strike,right:e.optionType==='Call'?'C':'P',expiry:e.expiry};
}
const api={captureHeadingOption,plannedRiskPercent,plannedEntryLossPercent,etParts,confirmationDefaults,makeConfirmedEntry,makeCorrectedEntry,isFreshRisk,linkedQuantity,createClient,resolveLinkedSource,canonicalEntry,amendmentKind};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKRiskBridge=api;
})(typeof globalThis!=='undefined'?globalThis:this);
