(function(root){
'use strict';
function create(hooks){
 const B=root.DKRiskBridge,client=B.createClient(()=>root.DKTradeLabCloud.backupToken());
 let projection=null,known=null,scope='',request=0,lastAttempt=0,busy=false,error='',running=false,inOptions=false,started=false;
 const receipts=new Map(),importReceipts=new Map(),sending=new Set(),returning=new Set(),mutationEpochs=new Map();
 let receiptSweep=null,queuedSweep=null,riskFlight=null,queuedRisk=false,lastWake=-Infinity,wasFresh=false,lastInteraction=0;
 const connectionChecks=new Map();
 const gate=root.DKSyncGate?.createSyncGate('market-risk-v2',{idleMs:60000,leaseMs:30000});
 const markMutation=k=>mutationEpochs.set(k,(mutationEpochs.get(k)||0)+1);
 const owner=()=>hooks.owner()||'',key=r=>owner()+'|'+r.id,scopeNow=()=>owner()+'|'+hooks.account();
 const isLinkedRecord=r=>!!r?.riskDeskEntry&&r.riskDeskEntry.recordId===r.id;
 const archived=r=>!!hooks.archived?.(r.id);
 const inFlight=r=>sending.has(key(r))||returning.has(key(r));
 const authenticated=()=>typeof root.DKTradeLabCloud.riskSessionReady!=='function'||root.DKTradeLabCloud.riskSessionReady();
 const current=()=>scope===scopeNow()&&authenticated()&&!error&&root.navigator?.onLine!==false?projection:null;
 const lastKnown=()=>scope===scopeNow()?known:null;
 const status=r=>{
  if(returning.has(key(r)))return {status:'return_pending',reason:'Waiting for Risk Desk acknowledgement'};
  let source;try{source=B.resolveLinkedSource([r]);}catch(e){return {status:'conflict',reason:e.message};}
  const cached=receipts.get(key(r))||{status:'pending'};
  if(['accepted','returned','closed'].includes(cached.status)&&(cached.entryRevisionId??null)!==source.revisionId)return {status:'pending',reason:'Execution correction awaiting acknowledgement'};
  return cached;
 };
 const pending=account=>hooks.records().some(r=>isLinkedRecord(r)&&r.riskDeskEntry.accountKey===account&&(sending.has(key(r))||returning.has(key(r))||!['accepted','returned','closed'].includes(status(r).status)))||(hooks.imports?.()||[]).some(i=>i.riskDeskExport&&i.accountLabel===account&&(sending.has(key(i))||importReceipts.get(key(i))?.status!=='verified'));
 const notify=()=>hooks.onChange?.();
 function invalidate(){projection=null;request++;lastAttempt=0;notify();}
 const visible=()=>!root.document?.hidden&&(hooks.visible?.()??true);
 const eligible=()=>hooks.enabled()&&hooks.instrument()==='0DTE'&&!!hooks.account();
 const sameRisk=(a,b)=>!!a&&!!b&&B.canonicalEntry({...a,generatedAtMs:0})===B.canonicalEntry({...b,generatedAtMs:0});
 async function refresh(force=false){
  if(!eligible()){inOptions=false;return;}
  if(!inOptions){inOptions=true;force=true;}
  const nextScope=scopeNow();
  if(scope!==nextScope){scope=nextScope;projection=null;known=null;error='';lastAttempt=0;request++;force=true;}
  if(!authenticated()||!owner()){const changed=projection!==null||error!=='Checking Cloud sign-in…';projection=null;error='Checking Cloud sign-in…';lastAttempt=0;if(changed)notify();return;}
  if(root.navigator?.onLine===false){const changed=projection!==null||error!=='Offline — risk capacity unverified';projection=null;error='Offline — risk capacity unverified';if(changed)notify();return;}
  if(!force&&!visible())return;
  if(riskFlight){if(riskFlight.id!==request||riskFlight.scope!==nextScope)queuedRisk=true;return riskFlight.promise;}
  const cadence=error?120000:known?.planningPreview?25000:25000;
  if(!force&&Date.now()-lastAttempt<cadence)return;
  if(!force&&gate&&!gate.allow(nextScope,25000))return;
  const id=++request,accountKey=hooks.account(),flight={id,scope:nextScope,promise:null};
  riskFlight=flight;busy=true;lastAttempt=Date.now();
  if(!B.isFreshRisk(current()))notify();
  flight.promise=(async()=>{
   let changed=false;
   try{
    const r=await client.call('risk',{accountKey,planningPreview:true});
    if(id===request&&scopeNow()===nextScope&&eligible()&&authenticated()&&root.navigator?.onLine!==false){
     if(!B.isFreshRisk(r))throw Error('Invalid or expired risk response');
     const previous=known;
     if(previous&&r.sourceRevision<previous.sourceRevision)throw Error('Older Desk risk revision received; refreshing');
     changed=!!error||!B.isFreshRisk(projection)||!sameRisk(projection,r);
     projection=r;known=r;error='';wasFresh=true;gate?.done(true);
     if(previous&&previous.sourceRevision!==r.sourceRevision)void recheckReceipts(nextScope,r.sourceRevision);
    }
   }catch(e){gate?.done(false);if(id===request&&scopeNow()===nextScope){projection=null;const message=e.code==='NOT_LINKED'?'Link this Options account in Settings.':e.message;changed=error!==message||wasFresh;error=message;wasFresh=false;}}
   finally{
    if(riskFlight===flight){riskFlight=null;busy=false;if(changed||id!==request||!B.isFreshRisk(current()))notify();
     const again=queuedRisk;queuedRisk=false;if(again&&eligible()&&authenticated()&&owner()&&root.navigator?.onLine!==false)await refresh(true);
    }
   }
  })();
  return flight.promise;
 }
 async function readReceipt(record){
  if(!hooks.enabled()||!isLinkedRecord(record)||!owner())throw Error('Linked account unavailable');
  const k=key(record),savedOwner=owner(),epoch=mutationEpochs.get(k)||0;
  if(inFlight(record))throw Error('Trade mutation awaiting acknowledgement');
  const result=await client.call('receipt',{accountKey:record.riskDeskEntry.accountKey,recordId:record.id});
  if(savedOwner!==owner()||epoch!==(mutationEpochs.get(k)||0)||inFlight(record))throw Error('Trade or cloud account changed while checking receipt');
  const prior=receipts.get(k),value=result.receipt||{status:'pending',reason:'No receipt yet'};
  if(!result.receipt&&['accepted','returned','closed'].includes(prior?.status))throw Error('Existing receipt unavailable; refresh required');
  if(Number.isSafeInteger(prior?.ledgerRevision)&&Number.isSafeInteger(value.ledgerRevision)&&value.ledgerRevision<prior.ledgerRevision)throw Error('Older receipt revision received');
  receipts.set(k,value);if(B.canonicalEntry(prior)!==B.canonicalEntry(value))notify();return value;
 }
 async function readReceiptBatch(list){
  if(!list.length)return;
  const byAccount=new Map();
  for(const r of list){if(inFlight(r))continue;const a=r.riskDeskEntry.accountKey;if(!byAccount.has(a))byAccount.set(a,[]);byAccount.get(a).push(r);}
  const savedOwner=owner();
  for(const [accountKey,records] of byAccount)for(let i=0;i<records.length;i+=40){
   const batch=records.slice(i,i+40),epochs=batch.map(r=>mutationEpochs.get(key(r))||0);
   const result=await client.call('receipts',{accountKey,recordIds:batch.map(r=>r.id)});
   if(savedOwner!==owner())throw Error('Cloud account changed');
   if(!Array.isArray(result.receipts)||result.receipts.length!==batch.length)throw Error('Incomplete receipt batch');
   for(let j=0;j<batch.length;j++){
    const r=batch[j],k=key(r),row=result.receipts[j];if(row?.recordId!==r.id||inFlight(r)||epochs[j]!==(mutationEpochs.get(k)||0))continue;
    const prior=receipts.get(k),value=row.receipt||{status:'pending',reason:'No receipt yet'};
    if(!row.receipt&&['accepted','returned','closed'].includes(prior?.status))continue;
    if(Number.isSafeInteger(prior?.ledgerRevision)&&Number.isSafeInteger(value.ledgerRevision)&&value.ledgerRevision<prior.ledgerRevision)continue;
    receipts.set(k,value);
   }
   notify();
  }
 }
 // A Desk-originated Undo or settings change increments its revision. Check
 // recent active records immediately and independently of the 30s outbox
 // scan. This path is read-only and never submits/restores any record.
 async function recheckReceipts(expectedScope,revision){
  queuedSweep={scope:expectedScope,revision};
  if(receiptSweep)return receiptSweep;
  receiptSweep=(async()=>{
   while(queuedSweep){
    const job=queuedSweep;queuedSweep=null;
    if(job.scope!==scopeNow()||!authenticated()||root.navigator?.onLine===false)continue;
    const selected=hooks.account(),today=B.etParts().day,list=hooks.records().filter(r=>isLinkedRecord(r)&&r.riskDeskEntry.accountKey===selected&&!archived(r)&&!inFlight(r)&&(r.calendarDate===today||!['closed','returned'].includes(status(r).status)))
      .sort((a,b)=>String(b.calendarDate||'').localeCompare(String(a.calendarDate||''))||Number(b.recordedAt||0)-Number(a.recordedAt||0));
    for(let i=0;i<list.length;i+=40){
     if(job.scope!==scopeNow()||!authenticated()||root.navigator?.onLine===false||queuedSweep)break;
     try{await readReceiptBatch(list.slice(i,i+40).filter(r=>!inFlight(r)));}catch{break;}
    }
   }
  })();
  try{await receiptSweep;}finally{receiptSweep=null;}
 }
 async function submit(record,{quiet=false,force=false}={}){
  if(!hooks.enabled()||!isLinkedRecord(record)||archived(record)||sending.has(key(record))||returning.has(key(record)))return;
  if(!force&&hooks.wasArchived?.(record.id))return;
  const k=key(record),savedOwner=owner();
  if(!force&&['accepted','review','returned','closed','conflict'].includes(status(record).status))return;
  markMutation(k);sending.add(k);receipts.set(k,{status:'pending'});invalidate();
  try{
   const source=B.resolveLinkedSource([record]),accountKey=source.entry.accountKey;
   await root.DKTradeLabCloud.syncRiskDeskRecord(record.id);
   if(savedOwner!==owner()||archived(record))throw Error('Cloud account or archive state changed');
   const response=await client.call(source.revision?'correct':'submit',{accountKey,entry:source.entry,revisionId:source.revisionId,explicitRetry:force});
   if(savedOwner!==owner())throw Error('Cloud account changed');
   receipts.set(k,response.receipt||{status:response.status,reason:response.reason});
   if(!quiet)hooks.onReceipt?.(record,response);
  }catch(e){receipts.set(k,{status:'pending',reason:e.message});if(!quiet)hooks.onError?.(record,e);}
  finally{sending.delete(k);invalidate();void refresh(true);}
 }
 async function resubmit(record,expected=null){
  const before=status(record);
  if(archived(record)||before.status!=='returned'||!before.returnId||expected&&expected.returnId!==before.returnId||sending.has(key(record))||returning.has(key(record)))return;
  const k=key(record),savedOwner=owner();markMutation(k);sending.add(k);receipts.set(k,{status:'pending'});invalidate();
  try{
   await root.DKTradeLabCloud.syncRiskDeskRecord(record.id);
   if(savedOwner!==owner()||archived(record))throw Error('Cloud account or archive state changed');
   const source=B.resolveLinkedSource([record]);
   const out=await client.call('resubmit',{accountKey:source.entry.accountKey,entry:source.entry,revisionId:source.revisionId,returnId:before.returnId});
   if(savedOwner!==owner())throw Error('Cloud account changed');
   receipts.set(k,out.receipt||{status:out.status});hooks.onReceipt?.(record,out);
  }catch(e){receipts.set(k,{...before,reason:e.message});hooks.onError?.(record,e);}
  finally{sending.delete(k);invalidate();void refresh(true);}
 }
 // A return is an explicit, online, single-attempt action. Never queue a stale
 // financial mutation for later. Archive the journal only after acknowledgement.
 async function returnEntry(record,expected,{fromArchive=false}={}){
  if(!hooks.enabled()||!isLinkedRecord(record)||archived(record)!==fromArchive||!owner()||sending.has(key(record))||returning.has(key(record)))throw Error('Trade is not ready for return');
  const source=B.resolveLinkedSource([record]),k=key(record),savedOwner=owner();
  if(expected?.status!=='accepted'||expected.returnEligible!==true||!Number.isSafeInteger(expected.ledgerRevision)||(expected.entryRevisionId??null)!==source.revisionId)throw Error('Refresh the current provisional receipt before undo');
  markMutation(k);returning.add(k);invalidate();
  try{
   await root.DKTradeLabCloud.syncRiskDeskRecord(record.id);
   if(savedOwner!==owner()||archived(record)!==fromArchive)throw Error('Cloud account or archive state changed');
   const result=await client.call('return',{accountKey:source.entry.accountKey,entry:source.entry,revisionId:source.revisionId,positionId:expected.positionId,ledgerRevision:expected.ledgerRevision,confirmedErroneous:true});
   if(savedOwner!==owner()||result.receipt?.status!=='returned'||result.receipt.positionId!==expected.positionId||(result.receipt.entryRevisionId??null)!==source.revisionId)throw Error('Return not acknowledged; check the current receipt');
   receipts.set(k,result.receipt);return result.receipt;
  }catch(e){receipts.set(k,{status:'pending',reason:'Return not confirmed — '+e.message});throw e;}
  finally{returning.delete(k);invalidate();void refresh(true);}
 }
 // Recovery is a separate explicit acknowledgement; it may also be invoked
 // on an archived journal without restoring or resubmitting its execution.
 async function confirmLegacyReturn(record,expected){
  if(!hooks.enabled()||!isLinkedRecord(record)||!owner()||inFlight(record))throw Error('Trade is not ready for recovery');
  const source=B.resolveLinkedSource([record]),k=key(record),savedOwner=owner();
  if(expected?.status!=='review'||!expected.legacyReturnId||!Number.isSafeInteger(expected.ledgerRevision)||(expected.entryRevisionId??null)!==source.revisionId)throw Error('Refresh the exact incomplete undo before confirming');
  markMutation(k);returning.add(k);invalidate();
  try{
   await root.DKTradeLabCloud.syncRiskDeskRecord(record.id);
   if(savedOwner!==owner())throw Error('Cloud account changed');
   const result=await client.call('confirmLegacyReturn',{accountKey:source.entry.accountKey,entry:source.entry,revisionId:source.revisionId,positionId:expected.positionId,returnId:expected.legacyReturnId,ledgerRevision:expected.ledgerRevision,confirmedErroneous:true});
   if(savedOwner!==owner()||result.receipt?.status!=='returned'||result.receipt.positionId!==expected.positionId||result.receipt.returnId!==expected.legacyReturnId||(result.receipt.entryRevisionId??null)!==source.revisionId)throw Error('Recovery not acknowledged; check the current receipt');
   receipts.set(k,result.receipt);return result.receipt;
  }catch(e){receipts.set(k,{...expected,reason:e.message});throw e;}
  finally{returning.delete(k);invalidate();void refresh(true);}
 }
 async function reconcile(imp,{quiet=false,force=false}={}){
  if(!hooks.enabled()||!imp?.riskDeskExport||sending.has(key(imp)))return;
  const k=key(imp),savedOwner=owner();
  if(!force&&importReceipts.get(k)?.status==='verified')return;
  sending.add(k);importReceipts.set(k,{status:'pending'});invalidate();
  try{
   await root.DKTradeLabCloud.syncRiskDeskImport(imp.id);
   if(savedOwner!==owner())throw Error('Cloud account changed');
   const result=await client.call('reconcile',{accountKey:imp.accountLabel,importId:imp.id});
   if(savedOwner!==owner()||!result?.report)throw Error('Broker acknowledgement not confirmed');
   importReceipts.set(k,result.report);if(!quiet)hooks.onImport?.(imp,result.report);
  }catch(e){importReceipts.set(k,{status:'pending',reason:e.message});if(!quiet)hooks.onError?.(imp,e);}
  finally{sending.delete(k);invalidate();void refresh(true);}
 }
 async function scan(){
  if(running||!hooks.enabled()||root.document?.hidden||root.navigator?.onLine===false||!owner()||!authenticated())return;
  running=true;const savedOwner=owner();
  try{
   // Broker evidence first. An unresolved import keeps capacity unavailable.
   for(const imp of (hooks.imports?.()||[]).filter(x=>x.riskDeskExport)){if(savedOwner!==owner())return;if(importReceipts.get(key(imp))?.status!=='verified')await reconcile(imp,{quiet:true});}
   const unresolved=hooks.records().filter(r=>isLinkedRecord(r)&&!inFlight(r)&&!['accepted','returned','closed','review','conflict'].includes(status(r).status));
   const unread=unresolved.filter(r=>!receipts.has(key(r))||archived(r)||hooks.wasArchived?.(r.id)||receipts.get(key(r))?.reason?.startsWith('Return not confirmed'));
   if(unread.length){try{await readReceiptBatch(unread);}catch{return;}}
   for(const r of unresolved){
    if(savedOwner!==owner())return;
    if(sending.has(key(r))||returning.has(key(r)))continue;
    const state=status(r).status;
    // Acknowledged records are rechecked on a Desk revision change or explicit action, not every sweep.
    if(['accepted','returned','closed','review','conflict'].includes(state))continue;
    if(archived(r)||hooks.wasArchived?.(r.id)||state!=='pending'||!receipts.has(key(r))||receipts.get(key(r))?.reason?.startsWith('Return not confirmed')){
     // An old tab, a restored journal, or a failed acknowledgement is never
     // permission to restore a returned execution.
     if(!receipts.has(key(r)))continue;
    }
    if(!archived(r)&&!hooks.wasArchived?.(r.id)&&status(r).status==='pending'&&!receipts.get(key(r))?.reason?.startsWith('Return not confirmed'))await submit(r,{quiet:true});
   }
  }finally{running=false;notify();void refresh();}
 }
 function start(){
  if(!hooks.enabled()||started)return;started=true;
  root.addEventListener('dk:cloud-session',()=>{invalidate();known=null;error='';if(authenticated()){void refresh(true);void scan();}else{error='Sign in to Cloud sync';notify();}});
  const wake=()=>{if(root.document?.hidden)return;const at=Date.now();lastInteraction=at;if(at-lastWake<500)return;lastWake=at;void refresh(true);void scan();};
  root.addEventListener('focus',wake);
  root.addEventListener('online',()=>{lastWake=-Infinity;wake();});
  root.addEventListener('offline',()=>{invalidate();error='Offline — risk capacity unverified';notify();});
  root.document.addEventListener('visibilitychange',()=>{if(!root.document.hidden)wake();});
  // Local clock/expiry rendering is cheap. Never fetch merely because a timer ticks on an idle page.
  const interacted=()=>{if(!visible()||!eligible())return;lastInteraction=Date.now();void refresh();};
  root.document.addEventListener('pointerdown',interacted,{passive:true});
  root.document.addEventListener('keydown',interacted,{passive:true});
  root.addEventListener('dk:cloud-events',()=>{if(visible()){invalidate();void refresh(true);void scan();}});
  setInterval(()=>{if(visible()&&eligible()){const fresh=B.isFreshRisk(current());if(fresh!==wasFresh||fresh&&current()?.locked){wasFresh=fresh;notify();}if(Date.now()-lastInteraction<60000)void refresh();}},1000);
  setInterval(()=>{if(visible()&&eligible()&&Date.now()-lastInteraction<60000&&pending(hooks.account()))void scan();},120000);
  lastInteraction=Date.now();void scan();void refresh(true);
 }
 return {current,lastKnown,pending,status,readReceipt,returnEntry,confirmLegacyReturn,inFlight,importStatus:i=>importReceipts.get(key(i))||{status:'pending'},refresh,submit,resubmit,reconcile,scan,start,get loading(){return busy;},get error(){return error;},pair:async(accountKey,code)=>{const result=await client.call('redeem',{accountKey,code});connectionChecks.delete(owner()+'|'+accountKey);return result;},check:accountKey=>{const k=owner()+'|'+accountKey,at=Date.now(),prev=connectionChecks.get(k);if(prev&&at-prev.at<120000)return prev.promise;const promise=client.call('risk',{accountKey});connectionChecks.set(k,{at,promise});return promise;}};
}
root.DKRiskBridgeUI={create};
if(typeof module!=='undefined'&&module.exports)module.exports={create};
})(typeof globalThis!=='undefined'?globalThis:this);
