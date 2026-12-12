(function(root){
'use strict';
function create(hooks){
 const B=root.DKRiskBridge,client=B.createClient(()=>root.DKTradeLabCloud.backupToken());
 let projection=null,scope='',request=0,lastAttempt=0,busy=false,error='',running=false;
 const receipts=new Map(),importReceipts=new Map(),sending=new Set(),owner=()=>hooks.owner()||'',key=r=>owner()+'|'+r.id,scopeNow=()=>owner()+'|'+hooks.account();
 const isLinkedRecord=r=>!!r?.riskDeskEntry&&r.riskDeskEntry.recordId===r.id;
 const current=()=>scope===scopeNow()?projection:null;
 const pending=account=>hooks.records().some(r=>isLinkedRecord(r)&&r.riskDeskEntry.accountKey===account&&!['accepted','returned','closed'].includes(status(r).status))||(hooks.imports?.()||[]).some(i=>i.riskDeskExport&&i.accountLabel===account&&importReceipts.get(key(i))?.status!=='verified');
 const status=r=>{
  let source;try{source=B.resolveLinkedSource([r]);}catch(e){return {status:'conflict',reason:e.message};}
  const cached=receipts.get(key(r))||{status:'pending'};
  if(['accepted','returned','closed'].includes(cached.status)&&(cached.entryRevisionId??null)!==source.revisionId)return {status:'pending',reason:'Execution correction awaiting acknowledgement'};
  return cached;
 };
 const notify=()=>hooks.onChange?.();
 async function refresh(force=false){
  if(!hooks.enabled()||hooks.instrument()!=='0DTE'||!hooks.account())return;
  const nextScope=scopeNow();
  if(scope!==nextScope){scope=nextScope;projection=null;busy=false;error='';lastAttempt=0;request++;}
  if(busy||!force&&Date.now()-lastAttempt<10000)return;
  const id=++request,accountKey=hooks.account();busy=true;lastAttempt=Date.now();notify();
  try{const r=await client.call('risk',{accountKey});if(id===request&&scopeNow()===nextScope){projection=r;error='';}}
  catch(e){if(id===request){projection=null;error=e.code==='NOT_LINKED'?'Link this Options account in Settings.':e.message;}}
  finally{if(id===request){busy=false;notify();}}
 }
 async function submit(record,{quiet=false,force=false}={}){
  if(!hooks.enabled()||!isLinkedRecord(record)||sending.has(key(record)))return;
  const k=key(record),savedOwner=owner();
  if(!force&&['accepted','review','returned','closed','conflict'].includes(status(record).status))return;
  sending.add(k);receipts.set(k,{status:'pending'});notify();
  try{
   const source=B.resolveLinkedSource([record]),accountKey=source.entry.accountKey;
   // Always verify immutable source and signature on a pending retry; receipt lookup alone must not acknowledge a different payload.
   await root.DKTradeLabCloud.syncRiskDeskRecord(record.id);
   if(savedOwner!==owner())throw Error('Cloud account changed');
   const response=await client.call(source.revision?'correct':'submit',{accountKey,entry:source.entry,revisionId:source.revisionId});
   if(savedOwner!==owner())throw Error('Cloud account changed');
   receipts.set(k,response.receipt||{status:response.status,reason:response.reason});
   if(!quiet)hooks.onReceipt?.(record,response);
  }catch(e){receipts.set(k,{status:'pending',reason:e.message});if(!quiet)hooks.onError?.(record,e);}
  finally{sending.delete(k);notify();void refresh(true);}
 }
 async function resubmit(record){
  const before=status(record);
  if(before.status!=='returned'||!before.returnId||sending.has(key(record)))return;
  const k=key(record),savedOwner=owner();sending.add(k);receipts.set(k,{status:'pending'});notify();
  try{
   await root.DKTradeLabCloud.syncRiskDeskRecord(record.id);
   if(savedOwner!==owner())throw Error('Cloud account changed');
   const source=B.resolveLinkedSource([record]);
   const out=await client.call('resubmit',{accountKey:source.entry.accountKey,entry:source.entry,revisionId:source.revisionId,returnId:before.returnId});
   if(savedOwner!==owner())throw Error('Cloud account changed');
   receipts.set(k,out.receipt||{status:out.status});hooks.onReceipt?.(record,out);
  }catch(e){receipts.set(k,{...before,reason:e.message});hooks.onError?.(record,e);}
  finally{sending.delete(k);notify();void refresh(true);}
 }
 async function reconcile(imp,{quiet=false,force=false}={}){
  if(!hooks.enabled()||!imp?.riskDeskExport||sending.has(key(imp)))return;
  const k=key(imp),savedOwner=owner();
  if(!force&&importReceipts.get(k)?.status==='verified')return;
  sending.add(k);importReceipts.set(k,{status:'pending'});notify();
  try{
   await root.DKTradeLabCloud.syncRiskDeskImport(imp.id);
   if(savedOwner!==owner())throw Error('Cloud account changed');
   const result=await client.call('reconcile',{accountKey:imp.accountLabel,importId:imp.id});
   if(savedOwner!==owner()||!result?.report)throw Error('Broker acknowledgement not confirmed');
   importReceipts.set(k,result.report);if(!quiet)hooks.onImport?.(imp,result.report);
  }catch(e){importReceipts.set(k,{status:'pending',reason:e.message});if(!quiet)hooks.onError?.(imp,e);}
  finally{sending.delete(k);notify();void refresh(true);}
 }
 async function scan(){
  if(running||!hooks.enabled()||document.hidden||!navigator.onLine||!owner())return;
  running=true;
  try{
   // A persisted record is the outbox. No second trade is created on retries.
   // Process sequentially; keep older unresolved executions visible as risk.
   for(const r of hooks.records().filter(isLinkedRecord)){
    const state=status(r).status;
    if(state==='pending')await submit(r,{quiet:true});
    else if(['accepted','returned','closed','review'].includes(state)&&r.calendarDate===B.etParts().day){
     try{const x=await client.call('receipt',{accountKey:r.riskDeskEntry.accountKey,recordId:r.id});if(x.receipt)receipts.set(key(r),x.receipt);}catch{}
    }
   }
   for(const imp of (hooks.imports?.()||[]).filter(x=>x.riskDeskExport))if(importReceipts.get(key(imp))?.status!=='verified')await reconcile(imp,{quiet:true});
  }finally{running=false;notify();void refresh(true);}
 }
 function start(){
  if(!hooks.enabled())return;
  window.addEventListener('focus',()=>{void refresh(true);void scan();});
  window.addEventListener('online',()=>{void refresh(true);void scan();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){void refresh(true);void scan();}});
  setInterval(()=>{if(!document.hidden){void refresh();notify();}},1000);
  setInterval(()=>{void scan();},30000);
  void scan();
 }
 return {current,pending,status,importStatus:i=>importReceipts.get(key(i))||{status:'pending'},refresh,submit,resubmit,reconcile,scan,start,get loading(){return busy;},get error(){return error;},pair:(accountKey,code)=>client.call('redeem',{accountKey,code}),check:accountKey=>client.call('risk',{accountKey})};
}
root.DKRiskBridgeUI={create};
})(typeof globalThis!=='undefined'?globalThis:this);
