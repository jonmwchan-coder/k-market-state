/* DK Trade Lab v1. Local device only. Does not change market-state locks or place orders. */
(async function(){
'use strict';
const C=window.DKTradeLabCore,R=window.DKTradeLabReview;if(!C||!R)return;
const ACCOUNT_PREVIEW_ONLY=false; // Production storage namespace; bridge activation is server-controlled.
 const K=ACCOUNT_PREVIEW_ONLY?'dk-trade-lab-v29-account-preview':'dk-trade-lab-v1',DRAFT=K+'-draft',DB=K+'-candles';
const $=id=>document.getElementById(id);
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2);
const snapshot=()=>({at:Date.now(),...window.dkMarketStateSnapshot()});
const initial={schema:'dk-trade-lab-v1',records:[],states:[],levels:[]};
let store,draft={},datasets=[],dbPromise,levelPreview=[],cursor=null,playing=null,chartLoader=null;
let storageFault=false,restoreInProgress=false,pendingStateEvents=[],storageIssue=null,storageMigrationWarning=null;
let v258Ideas=null,v258ReviewDialog=null;const v258OpenRecords=new Set();
const H=window.DKTradeLabHistoryStorage;if(!H||!window.DKIndexedJournal||!window.DKTradeLabCloud?.mergeLocal){const p=document.createElement('p');p.textContent='Journal storage update not loaded. Reopen the app before recording.';p.style.cssText='color:#fecaca;background:#451a1a;padding:12px;text-align:center';document.body.prepend(p);return;}
const bootMain=document.querySelector('main.app'),bootStatus=document.createElement('p');bootStatus.textContent='Checking local journal storage…';bootStatus.setAttribute('role','status');bootStatus.style.cssText='color:#c4b5fd;text-align:center;font-size:13px';bootMain?.before(bootStatus);if(bootMain)bootMain.inert=true;
const legacyStorage=H.create(localStorage,H.createVault(window.indexedDB,K+'-storage-migration'),K,window.DKTradeLabCloud?.mergeLocal,()=>localStorage.getItem('dk-trade-lab-owner-v1'));
const historyStorage=window.DKIndexedJournal.create({
 idb:window.indexedDB,storage:localStorage,key:K,legacy:legacyStorage,
 owner:()=>localStorage.getItem('dk-trade-lab-owner-v1'),merge:window.DKTradeLabCloud.mergeLocal,parse:H.parse,
 onError:e=>showStorageIssue(e),onChange:refreshIndexedHistory
});
try{
 await historyStorage.init();
 store=structuredClone(historyStorage.read());
 H.current=()=>structuredClone(historyStorage.read());
}catch(e){
 // Never initialize cloud, editors or empty history from an unreadable profile.
 bootStatus.textContent='Market State V31.13 · Journal unavailable. '+e.message+' Existing copies retained. Reopen to retry. Do not clear site data.';
 const exportButton=document.createElement('button');exportButton.textContent='Export journal recovery copy';bootStatus.append(' ',exportButton);
 exportButton.onclick=async()=>{
  try{
   const raw={schema:'dk-journal-recovery-v1',legacy:localStorage.getItem(K),compact:localStorage.getItem(legacyStorage.compactKey),incrementalHistory:legacyStorage.queuedRaw(),activeDraftRaw:localStorage.getItem(DRAFT)};
   try{raw.indexed=await historyStorage.recovery();}catch{raw.warning='Indexed journal unavailable. Keep the original device copy.';}
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(raw)],{type:'application/json'}));link.download='market-state-recovery.json';link.textContent='Save journal recovery file';exportButton.replaceWith(link);link.click();
  }catch{exportButton.textContent='Export failed. Retain this device copy.';}
 };
 return;
}
try{draft=JSON.parse(localStorage.getItem(DRAFT)||'{}');}catch(e){storageFault=true;storageIssue=e;draft={};}
finally{bootStatus.remove();if(bootMain)bootMain.inert=false;}
function persist(next,fromCloud=false){
 if(restoreInProgress)return false;
 if(storageFault){showStorageIssue(storageIssue||Error('Existing journal storage cannot be read. No history has been overwritten.'));return false;}
 try{
  if(pendingStateEvents.length){const states=new Map((next.states||[]).map(x=>[x.id,x]));for(const row of pendingStateEvents)if(!states.has(row.id))states.set(row.id,row);next={...next,states:[...states.values()].sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id)))};}
  const changed=historyStorage.write(next,store);
  store=next;const hadPending=pendingStateEvents.length>0;pendingStateEvents=[];clearStorageIssue();
  if(changed&&(!fromCloud||hadPending)){try{window.DKTradeLabCloud?.schedule();}catch(e){console.warn('Local save succeeded; cloud sync scheduling failed',e);}}return true;
 }catch(e){showStorageIssue(e);return false;}
}
// V25.9: frequent state and checkpoint saves are individually durable.
let lastFullFailure=-Infinity,draftWriteFailed=false;
let archiveRenderTimer=null;
const draftTextBuffer=C.createTextSaveBuffer(()=>{if(restoreInProgress)return false;draft.fields=readFields();const attempted=draft,ok=saveDraft();if(!ok){draft=attempted;return false;}refreshGate();return true;});
const reviewTextBuffers=new Map();
function flushReviewTextBuffers(root=null,release=false){
 let ok=true;
 for(const [input,buffer] of reviewTextBuffers){
  if(root&&!root.contains(input))continue;
  if(root||release||!input.isConnected)input._cancelReviewIdle?.();
  const saved=buffer.flush();if(!saved)ok=false;
  else if(release||!input.isConnected)reviewTextBuffers.delete(input);
 }
 return ok;
}
function appendHistoryEvent(field,event){
 if(restoreInProgress||storageFault)return false;
 try{historyStorage.withSpace(()=>historyStorage.append(field,event));}catch(e){console.warn('Incremental save unavailable; attempting journal save',e);return false;}
 const rows=[...(store[field]||[]).filter(x=>x.id!==event.id),event];if(field==='states')rows.sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id)));
 store={...store,[field]:rows};if(!pendingStateEvents.length)clearStorageIssue();
 try{window.DKTradeLabCloud?.schedule();}catch(e){console.warn('Incremental event saved; follow-up scheduling failed',e);}
 return true;
}
function scheduleArchiveRender(){clearTimeout(archiveRenderTimer);archiveRenderTimer=setTimeout(()=>{renderCaptureArchive();if(!panels.dailyJournal.hidden&&!thoughtsBox.hidden)renderSessionThoughts($('dkJournalDay').value);},300);}
function saveDraft(){
 if(restoreInProgress)return false;
 const textPending=draftTextBuffer.pending();
 try{
  const previous=JSON.parse(localStorage.getItem(DRAFT)||'{}');
  if(meaningfulCapture(draft)&&!draft.handoffId)draft.handoffId=uid();if($('dkTradeNoteDraft'))$('dkTradeNoteDraft').dataset.dkTradeNoteCapture=draft.handoffId||'new';
  if(meaningfulCapture(previous)&&(!meaningfulCapture(draft)||previous.handoffId&&previous.handoffId!==draft.handoffId)){
   if(!checkpointDraft(previous,'retained_before_close')){draft=previous;return false;}
  }
  if(meaningfulCapture(draft))draft.lastSavedMarket=C.draftSavedMarket(draft,snapshot());
  const raw=JSON.stringify(draft);
  historyStorage.withSpace(()=>localStorage.setItem(DRAFT,raw));
  if(localStorage.getItem(DRAFT)!==raw)throw Error('Draft read-back failed.');
  draftWriteFailed=false;
  clearTimeout(draftBackupTimer);draftBackupTimer=null;
  if(meaningfulCapture(draft)){
   if(textPending){if(!checkpointDraft(draft))return false;}
   else draftBackupTimer=setTimeout(()=>{draftBackupTimer=null;checkpointDraft(draft);},1500);
  }
  draftTextBuffer.cancel();return true;
 }catch(e){draftWriteFailed=true;showStorageIssue(e);$('dkJStatus').textContent='Draft storage unavailable — do not close the app.';return false;}
}
function recordMarketObservation(event){
 if(event?.recordingVersion!==1||typeof event.id!=='string'||!Number.isFinite(event.at)||typeof event.deviceId!=='string')return false;
 if(restoreInProgress||storageFault)return false;
 const existing=store.states.find(x=>x.id===event.id);if(existing)return true;
 if(!pendingStateEvents.some(x=>x.id===event.id))pendingStateEvents.push(event);
 if(pendingStateEvents.length===1&&appendHistoryEvent('states',event)){pendingStateEvents=[];clearStorageIssue();refreshMarketStateHistory();return true;}
 const saved=persist(store);if(saved)refreshMarketStateHistory();return saved;
}
function el(tag,txt,cls){const x=document.createElement(tag);if(txt!==undefined)x.textContent=txt;if(cls)x.className=cls;return x;}
function opt(select,values){select.replaceChildren(...values.map(v=>{let o=el('option',v.label??v);o.value=v.value??v;return o;}));}
function tell(id,s){$(id).textContent=s;}
function evaluationStates(){return window.DKMarketStateRecorder.evaluationStates(store.states);}
function confirmWorkspaceAction(title,message,action){
 return new Promise(resolve=>{
  const dialog=el('dialog',undefined,'dk-modal'),actions=el('div',undefined,'dk-actions');
  const cancel=el('button','Cancel'),accept=el('button',action,'dk-primary');
  cancel.type=accept.type='button';cancel.autofocus=true;
  dialog.setAttribute('aria-label',title);dialog.style.width='min(420px,calc(100% - 24px))';
  actions.append(cancel,accept);dialog.append(el('h3',title),el('p',message),actions);document.body.append(dialog);
  cancel.onclick=()=>dialog.close();accept.onclick=()=>dialog.close('confirm');
  dialog.addEventListener('close',()=>{dialog.remove();resolve(dialog.returnValue==='confirm');},{once:true});
  dialog.showModal();
 });
}
function mountMarketStateHistory(){
 const card=$('dkDecisionWindowSeconds')?.closest('.dk-card');if(!card)return;
 const panel=el('details'),controls=el('div',undefined,'dk-ms-history-controls');
 const date=el('input'),dateLabel=el('label','Date (ET)'),clear=el('button','All dates');
 const scroll=el('div',undefined,'dk-ms-history-scroll'),table=el('table'),head=el('thead'),header=el('tr'),body=el('tbody');
 const paging=el('div',undefined,'dk-ms-history-controls'),previous=el('button','Previous'),next=el('button','Next'),pageLabel=el('span');
 const status=el('p','','dk-status'),pageSize=25;
 const columns=[['HTF','htf'],['Regime','regime'],['Leg','leg'],['Lean','lean'],['Pressure','pressure'],['Filter','noTrade']];
 const format=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'numeric',second:'numeric'});
 let page=0;
 panel.id='dkMarketStateHistory';date.type='date';dateLabel.append(date);
 clear.type=previous.type=next.type='button';status.setAttribute('role','status');
 controls.append(dateLabel,clear);paging.append(previous,pageLabel,next);
 scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Saved Market State captures');
 for(const label of ['Captured (ET)',...columns.map(([name])=>name),'Action']){const cell=el('th',label);cell.scope='col';header.append(cell);}
 head.append(header);table.append(head,body);scroll.append(table);panel.append(el('summary','Market State history'),controls,scroll,paging,status);card.append(panel);
 function render(){
  const rows=evaluationStates().filter(x=>x.type==='market_state_locked'&&x.state&&Number.isFinite(x.at)&&(!date.value||C.etDate(x.at)===date.value)).sort((a,b)=>b.at-a.at||String(b.id).localeCompare(String(a.id)));
  const pages=Math.ceil(rows.length/pageSize);page=Math.max(0,Math.min(page,pages-1));
  previous.disabled=page===0;next.disabled=page+1>=pages;clear.disabled=!date.value;
  pageLabel.textContent=pages?'Page '+(page+1)+' of '+pages+' · '+rows.length+' captures':'No captures';
  body.replaceChildren(...rows.slice(page*pageSize,(page+1)*pageSize).map(row=>{
   const tr=el('tr'),when=format.format(row.at),action=el('td'),remove=el('button','Remove');
   remove.type='button';remove.setAttribute('aria-label','Remove capture from '+when+' ET');
   remove.onclick=async()=>{
    if(!await confirmWorkspaceAction('Remove Market State capture?','The full capture from '+when+' ET will be excluded from future evaluations.','Remove'))return;
    const marker={id:uid(),type:'market_state_capture_removed',captureId:row.id,at:Date.now()};
    if(persist({...store,states:[...store.states,marker]})){render();status.textContent='Capture removed from future evaluations.';status.tabIndex=-1;status.focus();}
    else status.textContent='Could not save removal. Try again.';
   };
   action.append(remove);
   tr.append(el('td',when),...columns.map(([,key])=>el('td',key==='noTrade'?(row.state[key]===true?'No trade':row.state[key]===false?'Open':'—'):String(row.state[key]??'—'))),action);
   return tr;
  }));
 }
 function selectPage(n){page=n;render();scroll.scrollTop=0;}
 previous.onclick=()=>selectPage(page-1);next.onclick=()=>selectPage(page+1);
 date.onchange=()=>selectPage(0);clear.onclick=()=>{date.value='';selectPage(0);};
 panel.ontoggle=()=>{if(panel.open)render();};
 return ()=>{if(panel.open&&!panels.settings.hidden&&!document.querySelector('dialog[open]'))render();};
}
let refreshMarketStateHistory=()=>{};
const layout=document.createElement('style');layout.textContent=
'.dk-nav,.dk-panel{width:min(1080px,100%);margin:0 auto 14px}.dk-nav{display:flex;gap:8px;overflow:auto;padding-bottom:2px}.dk-nav button,.dk-panel button,.dk-panel input,.dk-panel select,.dk-panel textarea{font:inherit;font-size:16px}.dk-nav button,.dk-panel button{background:#191520;border:1px solid #3a2e49;color:#e8def8;min-height:44px;border-radius:12px;padding:9px 14px;cursor:pointer;touch-action:manipulation}.dk-nav button[aria-selected=true],.dk-panel button.dk-primary{background:#6d28d9;color:#fff;border-color:#a78bfa}.dk-nav button{flex:1;white-space:nowrap}.dk-panel[hidden],main.app[hidden]{display:none!important}.dk-panel{display:grid;gap:12px}.dk-card{padding:18px;border:1px solid #2b2435;border-radius:20px;background:#121019;min-width:0}.dk-card h2,.dk-card h3{margin:0 0 12px}.dk-muted,.dk-panel small{color:#b8aec7;font-size:13px;line-height:1.45}.dk-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.dk-form label,.dk-panel label.dk-field{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:700;color:#d9ceef;min-width:0}.dk-panel input:not([type=checkbox]),.dk-panel select,.dk-panel textarea{width:100%;min-height:44px;color:#f7f2ff;background:#191520;border:1px solid #3a2e49;border-radius:10px;padding:9px;min-width:0}.dk-panel textarea{resize:vertical}.dk-wide{grid-column:1/-1}.dk-chips,.dk-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.dk-chips label{display:flex;align-items:center;gap:5px;padding:8px;border:1px solid #3a2e49;border-radius:9px;min-height:42px}.dk-actions button{flex:1;min-width:max-content}.dk-panel button.dk-live{background:#166534;border-color:#4ade80;color:#fff}.dk-panel button.dk-missed{background:#713f12;border-color:#eab308;color:#fff}.dk-panel button.dk-cancel{background:#7f1d1d;border-color:#f87171;color:#fff}.dk-list{display:grid;gap:8px;margin-top:12px}.dk-record{border:1px solid #332a40;border-radius:12px;padding:12px;overflow-wrap:anywhere}.dk-record p{margin:6px 0;white-space:pre-wrap}.dk-list button{min-height:40px}.dk-status{min-height:20px;color:#d8c5ff;white-space:pre-wrap;overflow-wrap:anywhere}.dk-chart{height:930px;width:100%;background:#0e0b15;border-radius:12px;overflow:hidden}.dk-chart-note{font-size:12px;color:#aaa1b8}.dk-panel a{color:#c4b5fd}.dk-panel input[type=file]{font-size:14px}.dk-panel button:disabled{opacity:.5;cursor:not-allowed}@media(max-width:650px){.dk-form{grid-template-columns:1fr}.dk-card{padding:13px}.dk-nav{gap:5px}.dk-nav button{font-size:13px;padding:9px 10px}.dk-chart{height:780px}}';
layout.textContent+='@media(min-width:700px){.dk-form select,.dk-form input:not([type=checkbox]),.dk-nav button,.dk-actions button{min-height:52px}.dk-chips label{min-height:48px;font-size:16px}.dk-chips input{width:20px;height:20px}.dk-card textarea{min-height:112px}.dk-actions{gap:12px}.dk-form{gap:14px}}';layout.textContent+=`.dk-order{width:100%;border:1px solid #a78bfa;border-radius:14px;background:#6d28d9;color:white;padding:15px;font:inherit;font-weight:700;font-size:18px;min-height:50px;cursor:pointer;grid-column:1/-1}.dk-nav button:last-child{flex:0 0 48px;font-size:22px}.dk-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.dk-head h2{margin:0}.dk-icon-actions{display:flex;gap:8px}.dk-icon-actions button{min-width:48px;font-size:22px}.dk-state-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:14px 0}.dk-state-cell{background:#1b1625;border:1px solid #3a2e49;padding:10px 6px;border-radius:12px;text-align:center;min-width:0}.dk-state-cell small{display:block}.dk-state-cell strong{display:block;font-size:16px;margin-top:6px;overflow-wrap:anywhere}.dk-good{color:#86efac}.dk-bad{color:#fca5a5}.dk-neutral{color:#ddd6fe}.dk-flow{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.dk-flow span{border:1px solid #3a2e49;border-radius:8px;padding:8px;font-weight:600;font-size:13px}.dk-flow .dk-good{border-color:#166534}.dk-flow .dk-bad{border-color:#7f1d1d}.dk-pa-chip{background:#241b34!important}.dk-modal{width:min(540px,calc(100% - 28px));max-height:85vh;overflow:auto;border:1px solid #6d5490;border-radius:18px;padding:20px;background:#17121f;color:#f7f2ff}.dk-modal::backdrop{background:#0009}.dk-modal .dk-form{margin:12px 0}.dk-record-top{display:flex;justify-content:space-between;align-items:center;gap:8px}.dk-record-top button{flex:none;min-width:44px}.dk-panel details summary{cursor:pointer;padding:9px 0}.dk-summary{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.dk-note-status{font-size:12px;color:#b8aec7}.dk-record-note{white-space:pre-wrap;overflow-wrap:anywhere}.dk-panel input,.dk-panel select,.dk-panel textarea{box-sizing:border-box}@media(max-width:650px){.dk-state-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.dk-state-cell strong{font-size:14px}.dk-nav button:last-child{flex-basis:42px}.dk-nav button{padding:8px 9px}}`;document.head.append(layout);
const original=document.querySelector('main.app');
let storageBanner=null,storageBannerText=null,storageExportStatus=null;
function makeStorageBanner(){if(storageBanner)return;storageBanner=el('section');storageBanner.id='dkStorageIssue';storageBanner.hidden=true;storageBanner.setAttribute('role','region');storageBanner.setAttribute('aria-label','Journal storage warning');storageBannerText=el('p');storageBannerText.setAttribute('role','alert');storageBannerText.style.margin='0 0 6px';const title=el('strong','Journal save needs attention'),actions=el('div',undefined,'dk-actions'),retry=el('button','Retry save'),backup=el('button','Export read-only backup');retry.type=backup.type='button';retry.onclick=async()=>{if(storageFault){storageExportStatus.textContent='Storage could not be read. Export first, then reopen the app.';return;}lastFullFailure=-Infinity;
 try{await historyStorage.flush();}catch(e){showStorageIssue(e);return;}
 if(!saveDailyNote()||!persist(store)){storageExportStatus.textContent='Save still blocked. Keep this screen open and export a copy.';return;}
 if(draftWriteFailed||draftTextBuffer.pending()||$('dkTradeNoteDraft')?.value){
  draft.fields=readFields();
  if(!saveDraft()||!checkpointDraft(draft)){showStorageIssue(storageIssue||Error('Draft checkpoint failed. Keep this page open.'));return;}
 }
 clearStorageIssue();showCaptureReceipt('Storage writable again','Check retained text and retry any failed submission');};backup.onclick=async()=>{backup.disabled=true;try{storageExportStatus.textContent='Preparing a backup without saving or syncing…';const result=await exportStorageEmergency();storageExportStatus.textContent=result;}catch(e){storageExportStatus.textContent='Backup failed: '+(e.message||String(e));}finally{backup.disabled=false;}};storageExportStatus=el('p','','dk-status');actions.append(retry,backup);storageBanner.append(title,storageBannerText,actions,storageExportStatus);original.before(storageBanner);}
function showStorageIssue(e){storageIssue=e;console.warn('Journal persistence failed',e);makeStorageBanner();const name=e?.name||'Error',reason=e?.message||String(e);const message=(name==='QuotaExceededError'?'Browser site storage quota reached (not necessarily device disk space).':name==='SecurityError'?'Browser storage access denied.':name+': '+reason)+' Existing saved history has not been intentionally deleted. '+(pendingStateEvents.length?pendingStateEvents.length+' Market State observation(s) not saved; retained in this open session. ':'')+'Export before closing if the warning remains.';if(storageBannerText.textContent!==message)storageBannerText.textContent=message;storageBanner.hidden=false;}
function clearStorageIssue(){if(draftWriteFailed||historyStorage.fault)return;storageIssue=null;if(storageBanner)storageBanner.hidden=true;}
layout.textContent+='#dkStorageIssue{box-sizing:border-box;width:min(1080px,100%);margin:0 auto 10px;padding:12px;border:1px solid #fbbf24;border-radius:12px;color:#fef3c7;background:#392714;font:inherit;overflow-wrap:anywhere}#dkStorageIssue[hidden]{display:none!important}#dkStorageIssue strong{display:block;margin-bottom:6px}#dkStorageIssue button{background:#262032;color:#fef3c7;border:1px solid #ae854b;padding:7px;border-radius:7px;font-size:13px}#dkStorageIssue .dk-status:empty{display:none}';
layout.textContent+='#dk-replay{width:100%;max-width:none;min-width:0}#dk-replay .dk-card{min-width:0}#dkChart{min-width:0}#dkChart .dk-chart-host{height:clamp(300px,45vh,520px);width:100%;margin-top:8px;overflow:hidden}#dkReplayToolbar{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;position:sticky;top:env(safe-area-inset-top,0px);z-index:8;background:#121019;border:1px solid #332a40;border-radius:12px;padding:8px;margin:12px 0}#dkReplayToolbar button{flex:0 0 auto;display:grid;place-items:center;min-width:48px;min-height:46px;padding:7px 10px}#dkReplayToolbar button svg{width:25px;height:25px;pointer-events:none}#dkReplayToolbar button[aria-pressed=true]{background:#6d28d9;border-color:#c4b5fd}#dkReplayToolbar #dkReveal{font-size:13px;padding:8px 12px}#dkNoteDateStatus{color:#b8aec7;margin:5px 0 0}#dkNoteDateStatus.dk-past-note{color:#fbbf24;font-weight:700}#dkNoteHistoryList{display:grid;gap:8px;margin-top:8px}#dkNoteHistoryList pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;color:#e8def8}#dkSavedDraftsList{display:grid;gap:8px;margin-top:8px}#dkNoteUndo,#dkNoteRedo{font-size:22px;min-width:44px;padding:5px 10px}#dkNoteStatus{font-size:12px;text-align:right}';
layout.textContent+=
'#dkReplayWorkspace{padding:8px;border:0;background:transparent;min-width:0;overflow:visible}#dkReplaySticky{position:sticky;top:env(safe-area-inset-top,0px);z-index:12;padding:9px 10px 6px;background:#121019;border:1px solid #332a40;border-radius:12px;margin-bottom:8px;box-shadow:0 4px 15px #0005}#dkReplaySticky label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#c9bedb;min-width:0}#dkReplaySticky input,#dkReplaySticky select{min-height:40px;padding:6px 8px;font-size:14px}#dkReplaySticky .dk-replay-selectors{display:grid;grid-template-columns:minmax(140px,0.8fr) minmax(0,2.2fr);gap:8px}#dkReplaySticky .dk-replay-control-row{display:flex;align-items:end;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:6px}#dkReplaySticky .dk-overlay-controls{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:6px;flex:1 1 300px;min-width:0}#dkReplayToolbar{position:static;flex:0 1 auto;margin:0;padding:0;border:0;gap:4px;background:transparent;justify-content:flex-start}#dkReplayToolbar button{min-height:40px;min-width:40px;padding:5px 7px}#dkReplayToolbar button svg{width:22px;height:22px}#dkReplayToolbar #dkReveal{font-size:12px;padding:5px 9px}#dkReplaySticky .dk-replay-info{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-height:16px;font-size:11px;color:#b8aec7;margin-top:4px}#dkReplayStatus{margin:0;font-size:11px;min-height:0;line-height:1.3;overflow-wrap:anywhere}#dkMarketStatus{white-space:nowrap}#dkChart{height:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;width:100%;background:transparent;overflow:visible;min-width:0}#dkChart .dk-replay-pane{display:flex;flex-direction:column;min-width:0;min-height:0;padding:6px;border:1px solid #332a40;border-radius:10px;background:#121019;overflow:hidden}#dkChart .dk-replay-pane .dk-record-top{display:flex;align-items:center;gap:5px;justify-content:space-between;min-height:32px;margin-bottom:3px}#dkChart .dk-replay-pane .dk-record-top strong{font-size:13px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;min-width:0;flex:1}#dkChart .dk-pane-tools{display:flex;align-items:center;gap:4px;flex-shrink:0}#dkChart .dk-pane-tools select,#dkChart .dk-pane-tools button{min-height:30px;width:auto;font-size:12px;padding:4px 7px;border-radius:7px}#dkChart .dk-chart-host{height:clamp(230px,37vh,420px);width:100%;margin:0;overflow:hidden;min-width:0}#dkChart .dk-replay-pane[data-slot=main] .dk-chart-host{height:clamp(300px,49vh,560px)}#dkCandleImport summary{cursor:pointer;font-weight:700}#dkCandleImport .dk-import-status{font-size:12px;overflow-wrap:anywhere;color:#b8aec7}#dk-replay [hidden],#dkRetroClose[hidden]{display:none!important}#dkRetroClose{color:#fca5a5}'+
'@media(min-width:1050px),(min-width:850px) and (orientation:landscape){#dkChart{grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);grid-template-rows:repeat(2,minmax(0,1fr));height:max(360px,calc(100svh - var(--dk-replay-sticky-height,130px) - 20px));}#dkChart .dk-replay-pane[data-slot=main]{grid-column:1;grid-row:1/3}#dkChart .dk-replay-pane[data-slot=spx]{grid-column:2;grid-row:1}#dkChart .dk-replay-pane[data-slot=context]{grid-column:2;grid-row:2}#dkChart .dk-replay-pane .dk-chart-host,#dkChart .dk-replay-pane[data-slot=main] .dk-chart-host{height:0;flex:1;min-height:0}}'+
'@media(min-width:590px) and (max-width:1049px) and (orientation:portrait){#dkChart{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:minmax(0,1.35fr) minmax(0,1fr);height:max(540px,calc(100svh - var(--dk-replay-sticky-height,155px) - 20px));}#dkChart .dk-replay-pane[data-slot=main]{grid-column:1/3;grid-row:1}#dkChart .dk-replay-pane[data-slot=spx]{grid-column:1;grid-row:2}#dkChart .dk-replay-pane[data-slot=context]{grid-column:2;grid-row:2}#dkChart .dk-replay-pane .dk-chart-host,#dkChart .dk-replay-pane[data-slot=main] .dk-chart-host{height:0;flex:1;min-height:0}}'+
'@media(max-width:589px){#dkReplayWorkspace{padding:0}#dkReplaySticky{padding:7px}#dkReplaySticky .dk-replay-selectors{grid-template-columns:minmax(112px,.8fr) minmax(0,1.5fr);gap:5px}#dkReplayToolbar{width:100%;justify-content:center;gap:3px}#dkReplayToolbar button{min-width:36px;min-height:38px;padding:5px}#dkReplaySticky .dk-overlay-controls{flex-basis:100%}#dkReplaySticky .dk-replay-info{font-size:10px}}';
layout.textContent+='#dkReplayBottom{position:sticky;bottom:env(safe-area-inset-bottom,0px);z-index:13;padding:6px 10px;background:#121019;border:1px solid #332a40;border-radius:12px;margin-top:6px;box-shadow:0 -4px 15px #0005}#dkReplayBottom #dkReplayToolbar{display:flex;flex-direction:column;align-items:center;width:100%;gap:5px;margin:0;padding:0;border:0;background:transparent;position:static}#dkReplayBottom .dk-transport-row{display:flex;align-items:center;justify-content:center;gap:7px;flex-wrap:wrap}#dkReplayBottom .dk-transport-row button{min-width:46px;min-height:36px;padding:4px 10px}#dkReplayBottom .dk-jump-row button{min-height:32px;font-size:12px}#dkReplayBottom .dk-jump-row svg{width:21px;height:21px}#dkReplayBottom .dk-jump-row #dkReveal{font-size:12px}#dkChart:focus-visible{outline:2px solid #a78bfa;outline-offset:2px}#dkORPanel summary{cursor:pointer;font-weight:700}';
layout.textContent+='.dk-capture-field{min-width:0;display:flex;flex-direction:column;gap:6px}.dk-capture-caption{font-size:13px;color:#d9ceef;font-weight:700}.dk-capture-choices{display:flex;flex-wrap:wrap;gap:6px}.dk-panel .dk-capture-choice{min-height:42px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 10px;border-radius:9px;background:#191520;border:1px solid #3a2e49;font-size:14px;white-space:nowrap;flex:1 0 auto;color:#ddd6fe}.dk-capture-choice .dk-choice-glyph{font-size:19px;line-height:1;font-weight:800}.dk-capture-choice[data-tone=good] .dk-choice-glyph{color:#4ade80}.dk-capture-choice[data-tone=bad] .dk-choice-glyph{color:#fb7185}.dk-capture-choice[data-tone=amber] .dk-choice-glyph{color:#fbbf24}.dk-capture-choice[data-tone=blue] .dk-choice-glyph{color:#7dd3fc}.dk-capture-choice[data-tone=violet] .dk-choice-glyph{color:#c4b5fd}.dk-panel .dk-capture-choice[aria-pressed=true]{background:#37235d;border-color:#c4b5fd;color:#fff;box-shadow:inset 0 0 0 1px #a78bfa}.dk-panel .dk-capture-choice[data-tone=good][aria-pressed=true]{background:#14532d;border-color:#4ade80;box-shadow:inset 0 0 0 1px #4ade80}.dk-panel .dk-capture-choice[data-tone=bad][aria-pressed=true]{background:#7f1d1d;border-color:#fb7185;box-shadow:inset 0 0 0 1px #fb7185}.dk-panel .dk-capture-choice[data-tone=amber][aria-pressed=true]{background:#713f12;border-color:#fbbf24;box-shadow:inset 0 0 0 1px #fbbf24}.dk-panel .dk-capture-choice[data-tone=blue][aria-pressed=true]{background:#164e63;border-color:#7dd3fc;box-shadow:inset 0 0 0 1px #7dd3fc}.dk-capture-choice:focus-visible{outline:2px solid #fff;outline-offset:2px}.dk-capture-field [hidden]{display:none!important}'+
'html.dk-replay-active{scroll-snap-type:none;scroll-padding-top:env(safe-area-inset-top,0px)}html.dk-replay-active body{padding-left:max(5px,env(safe-area-inset-left));padding-right:max(5px,env(safe-area-inset-right))}html.dk-replay-active .dk-nav{scroll-snap-align:none}#dkReplayWorkspace{display:grid;grid-template-rows:auto minmax(0,1fr) auto;height:calc(100dvh - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));min-height:360px;gap:5px;padding:0;scroll-snap-align:none;scroll-snap-stop:normal;overflow:visible}#dkReplaySticky{position:relative;top:auto;margin:0;padding:5px 8px;z-index:14;align-self:start;box-shadow:none;touch-action:pan-y}#dkReplaySticky label{font-size:11px;gap:2px}#dkReplaySticky input,#dkReplaySticky select{min-height:36px;padding:4px 7px;font-size:13px}#dkReplaySticky .dk-replay-info{margin-top:3px;min-height:13px;font-size:10px}#dkReplayStatus{font-size:10px}#dkReplayWorkspace #dkChart{height:100%;min-height:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:minmax(0,1.2fr) minmax(0,1fr);gap:5px;overflow:hidden}#dkChart .dk-replay-pane[data-slot=main]{grid-column:1/3;grid-row:1}#dkChart .dk-replay-pane[data-slot=spx]{grid-column:1;grid-row:2}#dkChart .dk-replay-pane[data-slot=context]{grid-column:2;grid-row:2}#dkReplayWorkspace #dkChart .dk-replay-pane{min-height:0;padding:4px;overflow:hidden}#dkReplayWorkspace #dkChart .dk-replay-pane .dk-chart-host{height:0;flex:1;min-height:0}#dkChart .dk-replay-pane .dk-record-top{min-height:27px;margin-bottom:2px}#dkChart .dk-pane-tools select,#dkChart .dk-pane-tools button{min-height:27px;padding:2px 5px;font-size:11px}#dkReplayBottom{position:relative;bottom:auto;z-index:14;margin:0;padding:4px 5px;align-self:end;box-shadow:none;touch-action:pan-y}#dkReplayBottom #dkReplayToolbar{display:flex;flex-direction:row;align-items:center;justify-content:center;flex-wrap:nowrap;gap:6px}#dkReplayBottom .dk-transport-row{display:flex;flex-wrap:nowrap;gap:4px;min-width:0}#dkReplayBottom .dk-jump-row{padding-left:6px;border-left:1px solid #4b405c}#dkReplayBottom .dk-transport-row button{min-width:38px;min-height:36px;padding:4px 7px;flex:0 0 auto}#dkReplayBottom .dk-transport-row button svg{width:22px;height:22px}#dkReplayBottom .dk-jump-row #dkReveal{white-space:nowrap;font-size:12px;padding:4px 7px}#dkReplayWorkspace+details{scroll-snap-align:none;scroll-margin-top:6px}#dkReplayWorkspace button,#dkReplayWorkspace select{touch-action:manipulation}'+
'@media(max-width:480px){#dkReplaySticky .dk-replay-selectors{grid-template-columns:minmax(106px,.85fr) minmax(0,1.3fr)}#dkReplayBottom #dkReplayToolbar{gap:3px}#dkReplayBottom .dk-transport-row{gap:2px}#dkReplayBottom .dk-jump-row{padding-left:3px}#dkReplayBottom .dk-transport-row button{min-width:32px;padding:3px 4px}#dkReplayBottom .dk-transport-row button svg{width:19px;height:19px}#dkReplayBottom .dk-jump-row #dkReveal{font-size:11px;padding:3px 5px}#dkChart .dk-replay-pane .dk-record-top strong{font-size:11px}#dkChart .dk-pane-tools{gap:2px}#dkChart .dk-pane-tools button{font-size:0;min-width:24px}#dkChart .dk-pane-tools button::after{content:"Fit";font-size:10px}#dkChart .dk-pane-tools select{min-width:37px;max-width:56px}}'+
'@media(max-height:420px){#dkReplayWorkspace{min-height:440px}}';
layout.textContent+='#dkCaptureCard #dkSnapshot{padding:9px 0 13px;border-bottom:1px solid #3b3048;margin:0 0 12px;gap:7px}#dkCaptureCard .dk-capture-header{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:0 0 7px}#dkCaptureTitle:not([hidden]){flex:1;font-weight:700;color:#c4b5fd}#dkCaptureCard .dk-icon-actions{display:flex;gap:5px}#dkCaptureCard .dk-editing-banner{position:sticky;top:env(safe-area-inset-top,0px);z-index:25;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:7px;margin:0 0 10px;padding:8px 10px;border:1px solid #b45356;border-radius:10px;background:#38202b;box-shadow:0 4px 14px #0007}#dkCaptureCard .dk-editing-banner[data-mode=restore]{background:#28203f;border-color:#9372cf}#dkCaptureCard .dk-editing-info{flex:1 1 180px;min-width:0}#dkCaptureCard .dk-editing-info strong,#dkCaptureCard .dk-editing-info small{display:block;overflow-wrap:anywhere}#dkCaptureCard .dk-editing-info strong{color:#fecdd3;font-size:14px}#dkCaptureCard .dk-editing-info small{color:#e7bfc9;font-size:11px;line-height:1.35;margin-top:2px}#dkCaptureCard .dk-editing-banner[data-mode=restore] .dk-editing-info strong{color:#e9d5ff}#dkCaptureCard .dk-editing-banner[data-mode=restore] .dk-editing-info small{color:#cbbade}#dkCaptureCard .dk-editing-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex:none;max-width:100%}#dkCaptureCard .dk-editing-actions button{flex:0 1 auto;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;min-height:44px;padding:7px 10px;border-radius:8px;white-space:nowrap}#dkCaptureCard #dkRetroClose{color:#fff1f2;background:#7f1d2d;border:1px solid #fb7185}#dkCaptureCard #dkModeSave{background:#6d28d9;border-color:#c4b5fd;color:#fff}#dkCaptureCard .dk-editing-actions button:focus-visible{outline:2px solid #ddd6fe;outline-offset:2px}#dkCaptureCard[data-capture-mode=edit] #dkCaptureContext,#dkCaptureCard[data-capture-mode=restore] #dkCaptureContext{position:static;box-shadow:none}@media(max-width:470px){#dkCaptureCard .dk-editing-info{flex-basis:100%}#dkCaptureCard .dk-editing-actions{width:100%}#dkCaptureCard .dk-editing-actions button{flex:1;min-width:0;padding:7px 6px;font-size:12px}}#dkCaptureCard .dk-capture-identity{display:grid;grid-template-columns:minmax(110px,1.2fr) minmax(70px,.65fr) minmax(0,2fr);gap:7px;align-items:end;padding:8px;border:1px solid #382c46;border-radius:10px;background:#15111d;margin:0 0 3px}#dkCaptureCard .dk-capture-identity label{min-width:0;font-size:12px}#dkCaptureCard .dk-capture-identity input,#dkCaptureCard .dk-capture-identity select{min-width:0;width:100%;font-size:13px;min-height:38px;padding:6px}#dkCaptureCard .dk-choice-glyph{display:inline-flex;align-items:center;justify-content:center;min-width:19px}#dkCaptureCard .dk-choice-glyph svg{width:26px;height:23px;display:block;flex-shrink:0}#dkCaptureCard .dk-confluence-field{padding:9px 0;border-top:1px solid #332a40;border-bottom:1px solid #332a40;display:flex;flex-direction:column;gap:6px}#dkCaptureCard .dk-confluence-field .dk-capture-choice{flex:0 1 auto}#dkCaptureCard .dk-fib-icon svg{width:38px;height:29px}#dkRefOpen .dk-choice-glyph svg{width:29px}#dkCaptureCard #dkRefSummary{font-size:12px;line-height:1.4}#dkCaptureCard #dkRefSummary:empty{display:none}#dkCaptureCard [hidden]{display:none!important}.dk-journal-actions{display:flex;gap:6px;flex-wrap:wrap}.dk-journal-actions button{font-size:12px;min-height:36px;padding:5px 9px}.dk-journal-actions .dk-archive-record{color:#aaa1b8}.dk-record .dk-details-history{margin-top:6px;font-size:12px}.dk-record .dk-details-history button{min-height:32px;padding:5px 9px;font-size:12px}@media(max-width:400px){#dkCaptureCard .dk-capture-identity{grid-template-columns:minmax(90px,1fr) minmax(65px,.7fr) minmax(0,1.5fr);gap:4px;padding:5px}#dkCaptureCard .dk-capture-identity label{font-size:10px}#dkCaptureCard .dk-capture-identity input,#dkCaptureCard .dk-capture-identity select{font-size:12px;padding:4px}}';
layout.textContent+='#dkCaptureCard{overflow:visible}#dkCaptureContext{position:sticky;top:env(safe-area-inset-top,0px);z-index:15;background:#121019;border:1px solid #3b3048;border-radius:12px;padding:7px;margin:0 0 12px;box-shadow:0 5px 14px #0007;min-width:0}#dkCaptureContext[data-mode=frozen]{border-color:#a78bfa}#dkCaptureContext .dk-context-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;min-width:0}#dkContextMode{font-size:12px;font-weight:700;color:#b8aec7;overflow-wrap:anywhere}#dkCaptureContext[data-mode=frozen] #dkContextMode{color:#c4b5fd}#dkCaptureContext #dkFreeze{flex:none;min-height:36px;font-size:12px;padding:5px 9px;border-radius:8px;white-space:nowrap}#dkCaptureContext[data-mode=frozen] #dkFreeze{background:#302044;border-color:#a78bfa}#dkCaptureCard #dkCaptureContext #dkSnapshot{margin:0;padding:0;border:0;gap:4px}#dkCaptureContext .dk-state-cell{border-radius:8px;padding:5px 3px}#dkCaptureContext .dk-state-cell small{font-size:10px;line-height:1.2}#dkCaptureContext .dk-state-cell strong{font-size:13px;margin-top:3px;line-height:1.2}#dkCaptureContext[data-mode=retro] #dkSnapshot{grid-template-columns:1fr}@media(max-width:650px){#dkCaptureContext{padding:5px}#dkCaptureContext .dk-state-cell strong{font-size:12px}#dkContextMode{font-size:11px}}';
layout.textContent+='#dkCaptureCard .dk-capture-field[data-field=spx] .dk-capture-choice{white-space:normal;min-width:0;overflow-wrap:anywhere}#dkGexFields[hidden]{display:none!important}';
layout.textContent+='#dkCaptureCard [data-field=direction] .dk-capture-choice[data-tone=good]{background:#14532d;border-color:#32884d;color:#bbf7d0;box-shadow:none}#dkCaptureCard [data-field=direction] .dk-capture-choice[data-tone=bad]{background:#7f1d1d;border-color:#b64b4b;color:#fecaca;box-shadow:none}#dkCaptureCard [data-field=direction] .dk-capture-choice[data-tone=good][aria-pressed=true]{background:#15803d;color:#fff;border-color:#86efac;box-shadow:inset 0 0 0 2px #86efac}#dkCaptureCard [data-field=direction] .dk-capture-choice[data-tone=bad][aria-pressed=true]{background:#b91c1c;color:#fff;border-color:#fca5a5;box-shadow:inset 0 0 0 2px #fca5a5}#dkCaptureCard [data-field=direction] .dk-capture-choice[data-tone=good] .dk-choice-glyph{color:#86efac}#dkCaptureCard [data-field=direction] .dk-capture-choice[data-tone=bad] .dk-choice-glyph{color:#fca5a5}#dkCaptureCard [data-field=direction] .dk-capture-choice[aria-pressed=true] .dk-choice-glyph{color:inherit}#dkManualExitDialog .dk-actions{flex-wrap:wrap}#dkManualExitDialog [hidden]{display:none!important}';
layout.textContent+='#dkCaptureCard #dkConfluence{display:flex;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;gap:4px;min-width:0;max-width:100%;padding:2px 0 5px;scrollbar-width:thin;scrollbar-color:#5c4877 transparent;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y}#dkCaptureCard #dkConfluence .dk-capture-choice{flex:1 0 auto;min-width:44px;min-height:51px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:3px 5px;font-size:11px;line-height:1.1;white-space:nowrap;border-radius:8px}#dkCaptureCard #dkConfluence .dk-choice-glyph{min-width:0;height:22px}#dkCaptureCard #dkConfluence .dk-choice-glyph svg{width:24px;height:21px}#dkCaptureCard #dkConfluence .dk-fib-icon svg{width:30px;height:23px}#dkCaptureCard #dkConfluence #dkRefOpen{font-size:10px}#dkCaptureCard #dkConfluence #dkRefOpen .dk-choice-glyph svg{width:24px}@media(max-width:450px){#dkCaptureCard #dkConfluence .dk-capture-choice{padding:3px 4px;font-size:10px}}';
layout.textContent+='#dkRangeFeedback{color:#fca5a5;font-size:13px;font-weight:600;margin:5px 0}#dkRelevantRange [aria-invalid=true]{border-color:#f87171!important;box-shadow:0 0 0 1px #f87171}#dkCaptureReceipt{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:12px;width:max-content;max-width:calc(100vw - 28px);box-sizing:border-box;padding:12px 14px;border-radius:13px;background:#123a27;color:#dcfce7;border:1px solid #4ade80;box-shadow:0 8px 30px #0009;font:inherit}#dkCaptureReceipt[hidden]{display:none!important}#dkCaptureReceipt:is([data-tone=warning],[data-tone=opportunity]){background:#472c14;border-color:#fbbf24;color:#fef3c7}#dkCaptureReceipt[data-tone=opportunity]{top:calc(14px + env(safe-area-inset-top,0px));bottom:auto;max-width:calc(100vw - 28px);overflow-wrap:anywhere}#dkCaptureReceipt strong{display:block;font-size:15px}#dkCaptureReceipt small{display:block;line-height:1.4;font-size:12px;margin-top:3px}#dkCaptureReceipt button{background:transparent;color:inherit;border:0;font-size:20px;min-width:44px;min-height:44px;padding:4px;cursor:pointer}';
layout.textContent+='#dkEditSavedBanner{display:flex;align-items:center;gap:10px;padding:10px 12px;margin:0 0 10px;border:1px solid #4ade80;border-radius:10px;background:#123a27;color:#dcfce7}#dkEditSavedBanner[hidden]{display:none!important}#dkEditSavedBanner strong{display:block;font-size:14px}#dkEditSavedBanner small{display:block;color:#bbf7d0;font-size:12px;line-height:1.4;margin-top:3px}#dkEditSavedBanner button{margin-left:auto;min-width:40px;min-height:40px;background:transparent;border:0;color:#bbf7d0;font-size:20px;padding:4px;cursor:pointer}#dkRecords .dk-record[data-just-edited=true]{border-color:#4ade80;box-shadow:inset 0 0 0 1px #4ade80}#dkRecords .dk-edit-saved-mark{font-size:12px;color:#86efac;font-weight:700}';
layout.textContent+='#dkRangeCarryStatus{font-size:12px;color:#b8aec7;margin:4px 0 8px}#dkClearRange{min-height:36px;font-size:12px;padding:5px 10px}#dkRangeFeedback[hidden]{display:none!important}#dkEditSavedBanner{scroll-margin-top:12px}#dkEditSavedBanner:is([data-tone=warning],[data-tone=opportunity]){background:#472c14;border-color:#fbbf24;color:#fef3c7}#dkEditSavedBanner:is([data-tone=warning],[data-tone=opportunity]) small{color:#fef3c7}#dkEditSavedBanner[data-tone=opportunity] button{color:inherit}#dkEditSavedBanner #dkEditSavedTime{font-size:17px;font-weight:800;color:inherit;letter-spacing:.015em}';
const nav=el('nav',undefined,'dk-nav');nav.setAttribute('aria-label','App sections');
const panels={};
for(const [id,name] of [['market','Market State'],['journal','Order Entry'],['replay','Replay'],['dailyJournal','Journal'],['levels','Levels'],['settings','⚙']]){
 const b=el('button',name);b.type='button';b.dataset.dkTab=id;if(id==='settings'){b.setAttribute('aria-label','Settings');b.title='Settings';}b.setAttribute('aria-selected',String(id==='market'));b.onclick=()=>show(id);nav.append(b);
 if(id==='market')panels[id]=original;else{let p=el('section',undefined,'dk-panel');p.id='dk-'+id;p.hidden=true;document.body.append(p);panels[id]=p;}
}
original.before(nav);const syncMini=el('p','Local saves enabled','dk-muted');syncMini.id='dkSyncMini';syncMini.style.cssText='margin:0 auto 6px;text-align:center;font-size:11px;max-width:1080px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';nav.after(syncMini);
const fields=[
 ['direction','Direction',['Long','Short']],
 ['instrument','Instrument',['Futures','0DTE']],
 ['thesis','Trade thesis',Object.keys(R.decisionDefinitions.theses)],
 ['expectedMove','Expected move',Object.keys(R.decisionDefinitions.expectedMove)],
 ['location','Where is the battle?',['AOI','IH','IL','S/R flip','DK level','My Level','Secret Sauce','Trendline','Reactive','Other']],
 ['observedEffortSide','Whose effort are you tracking?',['Buyers','Sellers']],
 ['effortAttempt','What objective are you monitoring?',Object.keys(R.decisionDefinitions.effortAttempt)],
 ['effortStatus','Status at decision time',Object.keys(R.decisionDefinitions.effortStatus)],
 ['approachQuality','Approach to entry',Object.keys(R.decisionDefinitions.approachQuality)],
 ['entryBasis','Entry basis',Object.keys(R.decisionDefinitions.entryBasis)],
 ['spx','SPX',['Aligned','Analogous S/R - anticipated','Analogous S/R - responding','Divergence (aligned with trade)']]
];
panels.journal.innerHTML='<section class="dk-card" id="dkCaptureCard"><div id="dkEditingBanner" class="dk-editing-banner" hidden><div class="dk-editing-info"><strong id="dkEditingRecordTitle" role="status"></strong><small id="dkEditingDescription"></small></div><div class="dk-editing-actions"><button type="button" id="dkRetroClose">✕ Cancel editing</button><button type="button" id="dkModeSave" class="dk-primary">Save changes</button></div></div><div id="dkCaptureContext" data-mode="live"><div class="dk-context-head"><span id="dkContextMode" role="status">Live market state</span><button type="button" id="dkFreeze" class="dk-primary" aria-pressed="false">Freeze Market State</button></div><div id="dkSnapshot" class="dk-state-grid"></div></div><div id="dkEditSavedBanner" hidden><span id="dkSavedBannerIcon" aria-hidden="true" style="font-size:22px;font-weight:800">✓</span><div><strong id="dkEditSavedTitle"></strong><small id="dkEditSavedTime"></small><small id="dkEditSavedDetail"></small></div><button type="button" id="dkEditSavedDismiss" aria-label="Dismiss save confirmation">×</button></div><div class="dk-capture-header"><span id="dkCaptureTitle" role="status" class="dk-muted" hidden></span><div class="dk-icon-actions"><button id="dkClear" type="button" title="Clear draft (recoverable)" aria-label="Clear draft">Clear</button></div></div><form id="dkForm" class="dk-form"><div id="dkEntryTimeRow" class="dk-wide dk-entry-time-row"><button type="button" id="dkEntryClock" title="Set optional entry time (ET); blank uses submission time" aria-label="Set optional entry time (Eastern Time)" aria-expanded="false" aria-controls="dkPastTimeDialog" class="dk-entry-clock"><svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="21" height="21" rx="4" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.8"/><path d="M8 3v5m11-5v5M3 12h21" stroke="currentColor" stroke-width="2"/><path d="M8 17h3m-3 4h3m4-4h2" stroke="currentColor" stroke-width="1.8"/><circle cx="23" cy="23" r="8" fill="var(--dk-entry-clock-bg,#1b1525)" stroke="var(--dk-entry-clock-accent,#7dd3fc)" stroke-width="2"/><path d="M23 18.5V23l3 1.8" stroke="var(--dk-entry-clock-accent,#7dd3fc)" stroke-width="2"/></svg></button><button type="button" id="dkEntryTimeValue" hidden title="Edit entry date and time (ET)" aria-label="Edit entry date and time (ET)"></button><button type="button" id="dkRetroCancelTime" hidden title="Clear entry time only" aria-label="Clear entry time only">×</button><div id="dkEntryTimeEditor" class="dk-entry-time-control" hidden><input id="dkRetroTime" type="datetime-local" step="1" aria-describedby="dkEntryTimeHint" aria-label="Optional entry date and time, Eastern Time"><button type="button" id="dkEntryTimeDone" title="Done editing entry time" aria-label="Done editing entry time">✓</button></div><small id="dkEntryTimeHint" role="status" class="dk-muted dk-entry-time-hint">Blank = time of submission</small></div><div id="dkPastTradeTimes" class="dk-wide dk-form" hidden><label>Entry (ET)<input id="dkPastEntryTime" type="datetime-local" step="1" hidden><button type="button" id="dkPastEntryPick" class="dk-capture-choice">Set entry time</button></label><label>Exit (ET) · optional<input id="dkPastExitTime" type="datetime-local" step="1" hidden><button type="button" id="dkPastExitPick" class="dk-capture-choice">Set exit time</button></label><p id="dkPastTimeHelp" class="dk-wide dk-muted" aria-live="polite">User-reported times; leave exit blank if still open.</p></div><div class="dk-wide dk-capture-identity"><label>Account<select name="account" id="dkCaptureAccount"></select></label><label>Trade name<select name="label" id="dkTradeLabel"></select></label></div><div id="dkFields" style="display:contents"></div><div class="dk-wide dk-confluence-field"><span class="dk-capture-caption">Additional confluence</span><div id="dkConfluence" class="dk-capture-choices"></div><div id="dkGexFields" class="dk-form" hidden><label class="dk-wide">SPX GEX wall price (optional)<input id="dkGexPrice" name="gexWallPrice" type="text" inputmode="decimal" placeholder="e.g. 7300" autocomplete="off" disabled></label></div><div id="dkRefSummary" class="dk-muted"></div></div><div class="dk-wide dk-range-row" id="dkRelevantRange"><span id="dkRangeSummary" class="dk-capture-caption">Relevant range</span><select id="dkRangeSymbol" name="rangeSymbol" aria-label="Range instrument"><option value="NQ">NQ</option><option value="SPX">SPX</option></select><input id="dkRangeUpper" name="rangeUpper" type="text" inputmode="decimal" autocomplete="off" placeholder="UB" aria-label="Upper Bound (UB)" aria-describedby="dkRangeFeedback"><span class="dk-range-dash" aria-hidden="true">–</span><input id="dkRangeLower" name="rangeLower" type="text" inputmode="decimal" autocomplete="off" placeholder="LB" aria-label="Lower Bound (LB)" aria-describedby="dkRangeFeedback"><button type="button" id="dkClearRange" title="Clear daily relevant range" aria-label="Clear relevant range">×</button><p id="dkRangeCarryStatus" aria-live="polite" hidden></p><p id="dkRangeFeedback" role="alert" hidden></p></div><section class="dk-wide dk-note-composer" id="dkTradeNoteComposer"><div class="dk-head"><strong>Trade-specific notes</strong></div><div id="dkTradeLegacyNotes"></div><div id="dkTradeNoteFeed" class="dk-list"></div><div id="dkTradeNoteEditor"><textarea name="tradeNoteDraft" id="dkTradeNoteDraft" rows="3" aria-label="New trade note" placeholder="Dictate or type one observation…"></textarea><button type="button" id="dkTradeNoteClear" class="dk-note-clear" data-note-clear aria-label="Clear current trade notes">Clear</button><button type="button" id="dkTradeNoteSubmit" class="dk-primary dk-note-submit" data-note-submit>✓ Submit Note</button><p id="dkTradeNoteStatus" class="dk-status" role="status"></p></div></section></form><section class="dk-record" style="margin-top:12px" aria-live="polite"><div id="dkAlignment" class="dk-flow"></div><p id="dkGateQuestion"></p><p class="dk-muted" id="dkGateStatus"></p><small>LOCATION → RESPONSE → SPX → ROOM → WRONG · Self-check, not a grade.</small></section><div class="dk-actions" style="margin-top:12px"><button id="dkSaveDraft">Save draft</button></div><p id="dkFrozen" class="dk-muted"></p><div class="dk-actions"><button id="dkSubmit" class="dk-live">Submit trade</button><button id="dkMiss" class="dk-missed">Missed trade</button><button id="dkUnfilled" class="dk-missed" title="Order placed; expected move happened without a fill.">Not filled</button><button id="dkCancel" class="dk-cancel">Cancelled trade</button></div><p class="dk-muted">Submit only after a fill. Missed = no order; Not filled = bid/offer placed, expected move happened without a fill; Cancelled = idea/order withdrawn for another reason. None of these buttons places or cancels a broker order.</p><p id="dkJStatus" class="dk-status" role="status"></p><details id="dkSavedDrafts"><summary>Saved capture drafts</summary><div id="dkSavedDraftsList"></div></details></section><section class="dk-card"><div class="dk-head"><h2>Daily Journal</h2><div class="dk-icon-actions"><button type="button" id="dkNoteUndo" title="Undo daily journal edit" aria-label="Undo daily journal edit">↶</button><button type="button" id="dkNoteRedo" title="Redo daily journal edit" aria-label="Redo daily journal edit">↷</button></div></div><div class="dk-form"><label>Journal date (ET)<input id="dkJournalDay" type="date"></label><button type="button" id="dkJournalToday" style="align-self:end">Today</button></div><p id="dkNoteDateStatus" class="dk-muted"></p><textarea id="dkDailyNote" rows="8" placeholder="What I did right, what I learned, psychology, improvements..." style="margin-top:12px"></textarea><div id="dkNoteStatus" class="dk-note-status" role="status"></div><div id="dkNoteConflict"></div><details id="dkNoteHistory"><summary>Revision history / recover previous text</summary><p class="dk-muted">Every saved version remains available. Restoring a revision creates a new version; it never deletes the old text.</p><div id="dkNoteHistoryList"></div></details></section><section class="dk-card"><div class="dk-head"><h2 id="dkTally">Today’s records</h2></div><div id="dkRecords" class="dk-list"></div><details><summary>Add a note to one trade (optional)</summary><div class="dk-form"><label>Trade<select id="dkRecordPick"></select></label><div class="dk-wide dk-note-composer"><label for="dkAddNote">Trade-specific follow-up</label><textarea id="dkAddNote" rows="3"></textarea><button type="button" id="dkAppend" class="dk-primary dk-note-submit" data-note-submit>✓ Submit Note</button></div></div></details><details><summary>Archived records / restore</summary><p class="dk-muted">Newest archive action first for the selected date. Archived journal entries are excluded from Replay and daily reviews. Active missed, cancelled and not-filled setups remain reviewable. Imported broker executions are retained independently.</p><div id="dkRemoved" class="dk-list"></div></details></section>';
// The existing editor moves intact, retaining all storage keys, revisions and handlers.
const dailyEditor=$('dkDailyNote').closest('.dk-card');
panels.dailyJournal.append(dailyEditor);
const journalDateRow=$('dkJournalDay').closest('.dk-form');
journalDateRow.classList.add('dk-journal-date-row');
const journalPrev=el('button','‹'),journalNext=el('button','›');
for(const [b,label] of [[journalPrev,'Previous journal day'],[journalNext,'Next journal day']]){b.type='button';b.setAttribute('aria-label',label);b.title=label;}
journalDateRow.prepend(journalPrev);$('dkJournalToday').before(journalNext);
function moveJournalDay(delta){const d=$('dkJournalDay').value;if(!/^\d{4}-\d\d-\d\d$/.test(d))return;switchJournalDay(new Date(Date.parse(d+'T12:00:00Z')+delta*86400000).toISOString().slice(0,10));}
journalPrev.onclick=()=>moveJournalDay(-1);journalNext.onclick=()=>moveJournalDay(1);
const journalTrades=el('section',undefined,'dk-card');journalTrades.innerHTML='<h2>Trades for this day</h2><p id="dkJournalTradeSummary" class="dk-muted" role="status"></p><div id="dkJournalTradeRows" class="dk-journal-trade-rows"></div><p class="dk-muted">Saved records and imported executions only. Unmatched entries may refer to the same trade; missing records are not evidence of no trades.</p>';
panels.dailyJournal.append(journalTrades);
const dailyImportBox=el('details',undefined,'dk-card');dailyImportBox.id='dkDailyImports';dailyImportBox.innerHTML='<summary>Broker executions, market data &amp; reconciliation</summary><h2>Broker executions</h2><p id="dkDailyImportDate" class="dk-muted"></p><div id="dkDailyAccounts" class="dk-list"></div><h2>Market data required for replay</h2><p id="dkDailyCoverageStatus" class="dk-muted" role="status"></p><div id="dkDailyCoverage" class="dk-list"></div><details><summary>All saved market data for this date</summary><div id="dkDailySavedData" class="dk-list"></div></details><div id="dkDailyDrop" class="dk-batch-drop"><strong>Drop all your CSV files here</strong><small class="dk-muted">Topstep · IBKR · NQ · SPX cash / CFD · stocks · exact option premiums</small><button type="button" id="dkDailyChooseFiles" class="dk-primary">Choose files</button><input type="file" id="dkDailyFiles" accept=".csv,text/csv" multiple hidden></div><p id="dkDailyBatchStatus" class="dk-status" role="status"></p><div id="dkDailyBatch" class="dk-list"></div><div class="dk-actions"><button type="button" id="dkDailyImportReady" class="dk-primary" disabled>Import confirmed files</button><button type="button" id="dkDailyClearBatch">Clear file list</button></div><details id="dkDailyBrokerDetails"><summary>Reconcile trades / individual import</summary></details><button type="button" id="dkDailyReplay" style="margin-top:10px">Open replay for this date</button>';
const thoughtsBox=el('details',undefined,'dk-card');thoughtsBox.id='dkSessionThoughts';
thoughtsBox.innerHTML='<summary><span>Session thoughts</span><span class="dk-thought-count"></span><span class="dk-thought-check">✓ Included in GPT export</span></summary><div class="dk-thought-list"></div>';
panels.dailyJournal.append(thoughtsBox,dailyImportBox);
layout.textContent+=`
#dkSessionThoughts{min-width:0;container-type:inline-size}
#dkSessionThoughts summary{cursor:pointer;font-weight:750;line-height:24px}
.dk-thought-count{display:inline-block;margin-left:8px;background:#382952;color:#ddc7ff;font-size:12px;padding:0 8px;border-radius:20px;line-height:21px}
.dk-thought-check{float:right;color:#71dfb2;font-size:12px;font-weight:600}
.dk-thought-list{clear:both;margin-top:8px;max-height:320px;overflow:auto}
.dk-thought-line{display:grid;grid-template-columns:82px minmax(0,1fr) 135px;gap:4px 12px;align-items:baseline;padding:10px 2px;border-top:1px solid var(--studio-border);font-size:14px;line-height:1.4}
.dk-thought-line time{font-variant-numeric:tabular-nums;color:#ceb3ff;font-weight:650}
.dk-thought-line span{white-space:pre-wrap;overflow-wrap:anywhere}
.dk-thought-line small{color:var(--studio-muted);text-align:right;font-size:12px}
.dk-thought-head{font-size:12px;font-weight:600;color:var(--studio-muted);padding-bottom:6px}
@container (max-width:540px){
 .dk-thought-line{grid-template-columns:1fr auto}
 .dk-thought-line span{grid-row:2;grid-column:1/-1}
 .dk-thought-head{display:none}
 .dk-thought-line time:after{content:" ET"}
}
@container (max-width:370px){.dk-thought-check{float:none;display:block;margin-left:18px}}
`;
function renderSessionThoughts(day,items){
 if(!items){
  const start=C.fromET(day+'T00:00:00'),next=new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);
  items=sessionThoughts(captureDraftArchive(),store.records,start,C.fromET(next+'T00:00:00'));
 }
 thoughtsBox.querySelector('.dk-thought-count').textContent=items.length;
 thoughtsBox.querySelector('.dk-thought-check').hidden=!items.length;
 const list=thoughtsBox.querySelector('.dk-thought-list');
 list.replaceChildren();
 if(!items.length){list.append(el('p','No session thoughts for this date.','dk-muted'));return;}
 const head=el('div',undefined,'dk-thought-line dk-thought-head');
 head.append(el('div','Time (ET)'),el('div','Thought'),el('small','Source'));list.append(head);
 for(const n of items){
  const line=el('div',undefined,'dk-thought-line'),time=el('time',(n.atET||n.checkpointAtET).slice(11));
  time.dateTime=n.atUtc||n.checkpointAtUtc;
  const source=n.captureId===draft.handoffId?'Active draft':n.clearedForm?'Cleared form':'Saved draft';
  line.append(time,el('span',n.text),el('small',source+(n.checkpointAt!=null?' · Backup time':'')));
  list.append(line);
 }
}

const journalExportBox=el('section',undefined,'dk-card');journalExportBox.id='dkJournalExportBox';journalExportBox.innerHTML='<h2>Daily review export</h2><p id="dkJournalExportDate" class="dk-muted"></p><button type="button" id="dkJournalExport" class="dk-primary">Share / export this day to GPT</button><p id="dkJournalExportStatus" class="dk-status" role="status"></p>';
panels.dailyJournal.append(journalExportBox);
 const aiImportBox=el('section',undefined,'dk-card');aiImportBox.id='dkAIReviewImport';
 aiImportBox.innerHTML='<h2>AI Review Corrections</h2><p class="dk-muted">Import reviewed classifications for the selected date. Original submissions, market-state events, broker fills, notes and risk remain unchanged.</p><input type="file" id="dkAIReviewFile" accept=".json,application/json" aria-label="Import AI review corrections JSON"><p id="dkAIReviewStatus" class="dk-status" role="status"></p><div id="dkAIReviewPreview"></div>';
 panels.dailyJournal.append(aiImportBox);
 const aiSourceBox=el('div',undefined,'dk-ai-journal-source');aiSourceBox.id='dkAIReviewSource';
 aiSourceBox.innerHTML='<select id="dkAIReviewMode" aria-label="Classification view" title="Classification view: approved AI reviews are retrospective; other fields remain original. Execution figures and timing stay unchanged."><option value="reviewed">AI reviewed</option><option value="original">Original</option><option value="compare">Compare</option></select>';
 panels.dailyJournal.append(aiSourceBox);
 let aiPreview=null,aiPreviewDay=null,aiReviewReturn=null;
 function clearAIReviewReturn(){aiReviewReturn=null;const b=$('dkAIReviewReturn');if(b)b.hidden=true;}
 $('dkAIReviewMode').onchange=()=>{journalLimit=100;renderJournalTrades();};
 $('dkAIReviewFile').onchange=async()=>{const input=$('dkAIReviewFile'),file=input.files[0],day=$('dkJournalDay').value;input.value='';if(!file)return;
  aiPreview=null;aiPreviewDay=null;clearAIReviewReturn();$('dkAIReviewPreview').replaceChildren();
  try{if(file.size>2*1024*1024)throw Error('Correction JSON exceeds 2 MB.');const packet=JSON.parse(await file.text());if($('dkJournalDay').value!==day)throw Error('Journal date changed. Select the file again.');
   const rows=R.aiPacket(packet,visibleRecords(),day);aiPreview=packet;aiPreviewDay=day;renderAIImport(rows);
  }catch(e){tell('dkAIReviewStatus',e.message||String(e));}
 };
layout.textContent+='#dkDailyImports>summary{cursor:pointer;font-weight:750;overflow-wrap:anywhere}#dkDailyImports[open]>summary{margin-bottom:10px}#dkJournalExportBox button{width:100%}#dkDailyExportDialog .dk-export-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:4px 8px;padding:8px 0;border-bottom:1px solid #382d47}#dkDailyExportDialog .dk-export-row small{grid-column:1/-1;overflow-wrap:anywhere}#dkDailyExportDialog .dk-export-row strong{overflow-wrap:anywhere}#dkDailyExportDialog .dk-actions{flex-wrap:wrap}#dkDailyExportDialog p{overflow-wrap:anywhere}';
layout.textContent+='#dkDailyImports h2{margin:12px 0 7px}#dkDailyImports>h2:first-child{margin-top:0}#dkDailyImports .dk-record{display:grid;gap:4px}#dkDailyImports .dk-data-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#dkDailyImports .dk-data-title{flex:1;min-width:120px}#dkDailyImports .dk-data-status{font-size:12px;font-weight:700;min-width:0;max-width:100%;overflow-wrap:anywhere;flex:0 1 auto}#dkDailyImports .dk-batch-drop{display:flex;flex-direction:column;align-items:center;gap:8px;border:1px dashed #786394;border-radius:12px;background:#21192e;padding:18px 10px;text-align:center;margin-top:14px}#dkDailyImports .dk-batch-drop[data-drag=true]{border-color:#c4b5fd;background:#352348}#dkDailyImports .dk-batch-options{display:grid;gap:8px;grid-template-columns:minmax(0,1fr)}#dkDailyImports .dk-batch-options input[type=text],#dkDailyImports .dk-batch-options select{width:100%;min-width:0}#dkDailyImports .dk-batch-options label{white-space:normal}#dkDailyImports #dkDailyBrokerDetails>section{margin:10px 0 0;padding:8px}';
let dailyCandleLoaded=false,dailyCandleError='';
const journalSubnav=el('nav',undefined,'dk-journal-subnav');journalSubnav.setAttribute('aria-label','Journal sections');panels.dailyJournal.prepend(journalSubnav);
const studio=window.DKDailyReview.mount({panel:panels.dailyJournal,editor:dailyEditor,subnav:journalSubnav,dateRow:journalDateRow,trades:journalTrades,el});
let journalView='daily',journalLimit=100;
const journalFilters=el('section',undefined,'dk-card dk-journal-filters');
journalFilters.innerHTML='<div class="dk-journal-filter-grid"><label>Period<select id="dkJournalRange"><option value="all">All dates</option><option value="today">Today</option><option value="week">This week</option><option value="30">Last 30 days</option><option value="custom">Custom</option></select></label><label id="dkJournalFromLabel" hidden>From<input id="dkJournalFrom" type="date"></label><label id="dkJournalToLabel" hidden>To<input id="dkJournalTo" type="date"></label><label>Account<select id="dkJournalAccount"></select></label><label>Instrument<select id="dkJournalInstrument"></select></label><label>Thesis<select id="dkJournalThesis"></select></label><label>Regime<select id="dkJournalRegime"></select></label><label>Currency<select id="dkJournalCurrency"></select></label><label id="dkJournalStatusLabel">Status<select id="dkJournalStatus"></select></label><label id="dkJournalEligibleLabel">Execution<select id="dkJournalEligible"><option value="">All records</option><option value="closed">Verified closed</option></select></label><label id="dkJournalSearchLabel">Search<input id="dkJournalSearch" type="search" placeholder="Symbol, trade, notes"></label></div><p id="dkJournalFilterStatus" class="dk-muted" role="status"></p>';
journalFilters.hidden=true;panels.dailyJournal.append(journalFilters);
const journalHistoryPanel=el('section',undefined,'dk-card');journalHistoryPanel.innerHTML='<div class="dk-head"><h2>All Trades</h2><button type="button" id="dkJournalMore" hidden>Show more</button></div><p id="dkJournalHistoryStatus" class="dk-muted"></p><div id="dkJournalHistoryRows"></div>';
const journalPerformancePanel=el('section',undefined,'dk-card');journalPerformancePanel.innerHTML='<h2>Performance</h2><div id="dkJournalPerformanceContent"></div>';
journalHistoryPanel.hidden=true;journalPerformancePanel.hidden=true;panels.dailyJournal.append(journalHistoryPanel,journalPerformancePanel);
const dailyColumns=window.DKDailyReview.mountColumns({header:journalTrades.querySelector('h2'),view:'daily',hosts:[$('dkJournalTradeRows')],el});
const historyColumns=window.DKDailyReview.mountColumns({header:journalHistoryPanel.querySelector('.dk-head'),view:'history',hosts:[$('dkJournalHistoryRows')],el});
 const dailyClassificationHost=journalTrades.querySelector('.dk-columns-control'),historyClassificationHost=journalHistoryPanel.querySelector('.dk-columns-control'),performanceClassificationHost=journalPerformancePanel.querySelector('h2');
 performanceClassificationHost.classList.add('dk-ai-performance-heading');
 function positionJournalClassification(){
  const host=journalView==='daily'?dailyClassificationHost:journalView==='history'?historyClassificationHost:performanceClassificationHost;
  if(aiSourceBox.parentElement!==host){if(journalView==='performance')host.append(aiSourceBox);else host.prepend(aiSourceBox);}
 }
 positionJournalClassification();
 function closeClassificationColumnMenus(){dailyColumns.close();historyColumns.close();}
 $('dkAIReviewMode').addEventListener('pointerdown',closeClassificationColumnMenus);
 $('dkAIReviewMode').addEventListener('focus',closeClassificationColumnMenus);
 layout.textContent+='#dk-dailyJournal .dk-columns-control{gap:6px;max-width:100%}#dkAIReviewSource{display:inline-flex;align-items:center;min-width:0;max-width:100%;flex:0 1 auto}#dkAIReviewSource select{width:118px;max-width:100%;min-width:0;min-height:36px;padding:4px 5px;margin:0;font-size:12px;font-weight:500;border-radius:8px;color:#e9dcfa;background:#261e35;border:1px solid #59456f}#dk-dailyJournal .dk-ai-performance-heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px}';
for(const [id,name] of [['daily','Daily'],['history','All Trades'],['performance','Performance']]){const b=el('button',name);b.type='button';b.dataset.journalView=id;b.setAttribute('aria-selected',String(id==='daily'));b.onclick=()=>selectJournalView(id);journalSubnav.append(b);}
for(const id of ['dkJournalRange','dkJournalFrom','dkJournalTo','dkJournalAccount','dkJournalInstrument','dkJournalThesis','dkJournalRegime','dkJournalCurrency','dkJournalStatus','dkJournalEligible'])$(id).onchange=()=>{journalLimit=100;renderJournalTrades();};
$('dkJournalSearch').oninput=()=>{journalLimit=100;renderJournalTrades();};
$('dkJournalMore').onclick=()=>{journalLimit+=100;renderJournalTrades();};
$('dkJournalFrom').value=C.etDate();$('dkJournalTo').value=C.etDate();
function selectJournalView(id){if(!saveDailyNote())return false;journalView=id;journalLimit=100;renderJournalTrades();return true;}
layout.textContent+=`
#dk-dailyJournal{width:min(1700px,100%);max-width:100%;min-width:0}
#dk-dailyJournal> .dk-card{min-width:0}
#dk-dailyJournal[data-view=daily]{width:min(1250px,100%)}
.dk-journal-subnav{display:flex;gap:6px}
.dk-journal-subnav button{flex:1;font-size:14px;min-height:38px;padding:6px 9px;white-space:nowrap}
.dk-journal-subnav button[aria-selected=true]{background:#39235c;border-color:#8b5cf6;color:#ede4ff}
.dk-journal-filter-grid{display:flex;gap:8px;flex-wrap:wrap;align-items:end}
.dk-journal-filter-grid label{display:flex;flex-direction:column;gap:3px;font-size:11px;color:#b8aec7;min-width:90px;flex:1 1 100px;max-width:230px}
.dk-journal-filter-grid label[hidden],#dk-dailyJournal [hidden]{display:none!important}
.dk-journal-filter-grid input,.dk-journal-filter-grid select{min-height:36px!important;font-size:12px!important;padding:5px 8px!important}
.dk-journal-table-scroll{overflow:auto;width:100%;max-width:100%;border:1px solid #30273c;border-radius:9px;margin:8px 0;overscroll-behavior-x:contain}
.dk-journal-table{width:100%;border-collapse:collapse;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:12px;text-align:left}
.dk-journal-table th{font-size:10px;letter-spacing:.05em;text-transform:uppercase;color:#ada1bd;background:#1e1828;font-weight:650;text-align:left;padding:8px 7px}
.dk-journal-table td{padding:3px 7px;height:35px;border-top:1px solid #2a2334;white-space:nowrap}
.dk-journal-table tbody tr:nth-child(even){background:#17131e}
.dk-journal-table tbody tr:hover{background:#2a2138}
.dk-journal-table .dk-journal-num{text-align:right}
.dk-journal-table .dk-journal-muted{color:#a99db7}
.dk-journal-table .dk-trade-status{font-size:10px;color:#93879f;font-weight:400;margin-left:3px}
.dk-journal-table .dk-market-compact{font-size:11px;color:#c7bbd8}
.dk-state-good{color:#4ade80!important;font-weight:650}
.dk-state-bad{color:#fb7185!important;font-weight:650}
.dk-state-amber{color:#fbbf24!important;font-weight:600}
.dk-state-neutral{color:#a99db7!important}
.dk-state-separator{color:#756781;font-weight:400}
.dk-market-compact .dk-state-good,.dk-market-compact .dk-state-bad,.dk-market-compact .dk-state-amber{font-weight:650}
.dk-journal-table .dk-journal-link{padding:3px 4px!important;min-height:26px!important;font-size:12px!important;background:transparent!important;border:0!important;color:#c4b5fd!important}
.dk-journal-table .dk-journal-link:hover{text-decoration:underline}
.dk-journal-table .dk-journal-replay{min-height:27px!important;padding:3px 6px!important;font-size:11px!important}
.dk-journal-table .dk-journal-actions-cell{white-space:nowrap}
.dk-journal-table .dk-journal-link:focus-visible,.dk-journal-table .dk-journal-replay:focus-visible{outline:2px solid #a78bfa}
.dk-journal-stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:7px;margin:9px 0}
.dk-journal-stat{padding:10px;border:1px solid #3a2e49;border-radius:10px;background:#191520;min-width:0}
.dk-journal-stat small{display:block;font-size:10px;letter-spacing:.03em;text-transform:uppercase}
.dk-journal-stat strong{display:block;font-size:17px;margin-top:5px;overflow-wrap:anywhere}
.dk-journal-analytics{margin-top:12px;padding-top:12px;border-top:1px solid #33283f}
.dk-journal-analytics h3{margin-bottom:6px}
.dk-journal-chart{display:block;width:100%;height:155px;margin:6px 0;background:#100d17;border-radius:8px}
@media(max-width:650px){#dk-dailyJournal .dk-card{padding:10px}.dk-journal-table td{height:34px;padding:3px 6px}.dk-journal-table th{padding:6px}.dk-journal-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
const journalDialog=el('dialog',undefined,'dk-modal');journalDialog.id='dkJournalTradeDialog';journalDialog.setAttribute('aria-label','Trade details');panels.dailyJournal.append(journalDialog);
layout.textContent+='#dkJournalTradeDialog{width:min(640px,calc(100% - 24px))}#dkJournalTradeDialog .dk-journal-popup-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px 10px;margin:9px 0}.dk-journal-popup-grid>div{min-width:0;padding:5px 0;border-bottom:1px solid #352a43}.dk-journal-popup-grid small,.dk-journal-popup-grid strong{display:block;overflow-wrap:anywhere}.dk-journal-popup-grid strong{font-size:13px;margin-top:3px}.dk-journal-popup-actions{position:sticky;bottom:0;background:#17121f;padding:9px 0 0;border-top:1px solid #3a2e49;margin-top:12px}@media(max-width:380px){#dkJournalTradeDialog .dk-journal-popup-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}';
layout.textContent+='#dkJournalTradeDialog .dk-journal-popup-footer{position:sticky;bottom:0;background:#17121f;padding:8px 0 0;border-top:1px solid #3a2e49;margin-top:12px}#dkJournalTradeDialog .dk-journal-popup-actions{position:static;border:0;padding:0;margin:8px 0 0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}#dkJournalTradeDialog .dk-journal-popup-actions button{min-width:0;white-space:normal;font-size:12px;padding:7px 4px;min-height:43px}#dkJournalTradeDialog .dk-journal-time-row{display:grid;grid-template-columns:1fr 1fr;gap:7px}#dkJournalTradeDialog .dk-journal-time-cell{display:grid;grid-template-columns:1fr auto;gap:2px 5px;align-items:center;padding:6px;border:1px solid #3a2e49;border-radius:8px;min-width:0}#dkJournalTradeDialog .dk-journal-time-cell small{grid-column:1;line-height:1.15;font-size:10px}#dkJournalTradeDialog .dk-journal-time-cell strong{grid-column:1;font-variant-numeric:tabular-nums;font-size:13px}#dkJournalTradeDialog .dk-journal-time-cell button{grid-column:2;grid-row:1/3;font-size:11px;padding:4px 6px;min-height:36px;white-space:normal}#dkBrokerArchiveConfirm .dk-actions button{min-height:44px}#dkBrokerArchiveYes:disabled{opacity:.45;filter:grayscale(1);cursor:not-allowed}';
const orderDateLabel=el('label','Record date (ET)','dk-field'),orderDate=el('input');orderDate.type='date';orderDate.id='dkOrderDay';orderDate.value=C.etDate();orderDateLabel.append(orderDate);$('dkRecords').before(orderDateLabel);
orderDate.onchange=()=>{if(!/^\d{4}-\d\d-\d\d$/.test(orderDate.value))orderDate.value=C.etDate();refreshRecords();};
function switchOrderDay(day){if(/^\d{4}-\d\d-\d\d$/.test(day))orderDate.value=day;refreshRecords();}
layout.textContent+='.dk-journal-date-row{grid-template-columns:auto minmax(120px,1fr) auto auto;align-items:end;gap:6px}.dk-journal-date-row button{min-width:40px;padding:7px 10px}.dk-journal-trade-rows{display:grid;gap:6px;margin:10px 0}.dk-panel .dk-journal-trade{display:grid;grid-template-columns:minmax(0,1fr) auto 16px;gap:7px;align-items:center;text-align:left;width:100%;background:#191520;border:1px solid #3a2e49;padding:10px 12px;border-radius:10px}.dk-journal-trade strong,.dk-journal-trade small{display:block;overflow-wrap:anywhere}.dk-journal-trade small{font-size:12px;margin-top:3px}.dk-journal-trade .dk-journal-state{font-size:11px;color:#b8aec7;text-align:right;max-width:112px}.dk-journal-trade[data-tone=good] .dk-journal-state{color:#86efac}.dk-journal-trade[data-tone=warn] .dk-journal-state{color:#fbbf24}.dk-journal-chevron{color:#a78bfa}.dk-journal-note-text{white-space:pre-wrap;overflow-wrap:anywhere}.dk-journal-note-block{padding:10px;border:1px solid #3a2e49;border-radius:10px;margin:9px 0}.dk-journal-note-block p{margin:6px 0 0}.dk-journal-note-block h4{margin:0;font-size:13px;color:#d9ceef}#dkJournalTradeDialog h3{margin:0}@media(max-width:420px){.dk-journal-date-row{grid-template-columns:auto minmax(0,1fr) auto auto}.dk-journal-date-row button{min-width:34px;padding:6px}.dk-journal-trade .dk-journal-state{max-width:85px}}';
panels.settings.innerHTML='<details id="dkSyncConflicts" class="dk-card" hidden><summary id="dkSyncConflictSummary">Preserved sync versions</summary><p class="dk-muted">Conflicting immutable records are never silently replaced. All variants remain in your account or local backup. Export the versions for reconciliation.</p><div id="dkSyncConflictList" class="dk-list"></div><button id="dkExportConflicts" type="button">Export conflicting versions</button></details><section class="dk-card"><h2>Trading accounts</h2><div id="dkAccountList" class="dk-list"></div><div class="dk-form"><label>Account label<input id="dkNewAccount" placeholder="New account name"></label><label>Broker<select id="dkNewBroker"><option>Topstep</option><option>IBKR</option></select></label><label>Account type<select id="dkNewAccountType"><option value="">Choose type</option><option>Futures</option><option>Options</option></select></label></div><button id="dkAccountAdd" style="margin-top:10px">Add account</button><p id="dkAccountStatus" class="dk-status"></p></section><section class="dk-card"><h2>Daily review export</h2><label class="dk-field">Export / reconciliation date (ET)<input id="dkDay" type="date"></label><div class="dk-actions" style="margin-top:12px"><button id="dkExport" class="dk-primary">Export daily review</button><button id="dkShare">Share daily review</button></div><label class="dk-field" style="margin-top:12px">Import daily review package (additive)<input id="dkImport" type="file" accept=".json,application/json"></label><p id="dkExportStatus" class="dk-status"></p><p class="dk-muted">Daily export includes your journal, original observations, broker fills, account labels, levels and audit history. Attach market CSVs separately for independent review.</p></section><section class="dk-card" id="dkBackupDashboard"><div class="dk-head"><h2>Backup &amp; Recovery</h2><button id="dkBackupHealthRefresh" type="button">Refresh status</button></div><p class="dk-muted">Actual device and cloud status. A local checkpoint is not an off-site backup.</p><div id="dkBackupHealth" role="status" aria-live="polite"></div><div class="dk-backup-actions"><button id="dkCheckpoint" type="button" class="dk-primary">Local checkpoint</button><button id="dkBackup" type="button">Export full backup</button><button id="dkVerifyBackup" type="button">Verify latest checkpoint</button><button id="dkOpenVault" type="button">View backup history</button></div><p class="dk-muted">Local checkpoint stores a verified snapshot on this device. Export downloads a portable file, including local-only preferences and drafts.</p><h3 class="dk-drive-heading"><svg class="dk-drive-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#0F9D58" d="M8 2h7L5 20 1 13z"/><path fill="#F4B400" d="M8 2h7l8 14h-8z"/><path fill="#4285F4" d="M5 20l4-7h12l2 3-4 4z"/></svg><span>Google Drive Backup</span></h3><div class="dk-backup-actions"><button id="dkDriveConnect" type="button"><svg class="dk-drive-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#0F9D58" d="M8 2h7L5 20 1 13z"/><path fill="#F4B400" d="M8 2h7l8 14h-8z"/><path fill="#4285F4" d="M5 20l4-7h12l2 3-4 4z"/></svg><span id="dkDriveConnectText">Connect Google Drive</span></button><button id="dkDriveNow" type="button" disabled><svg class="dk-drive-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#0F9D58" d="M8 2h7L5 20 1 13z"/><path fill="#F4B400" d="M8 2h7l8 14h-8z"/><path fill="#4285F4" d="M5 20l4-7h12l2 3-4 4z"/></svg><span>Back up to Drive now</span></button></div><p id="dkDriveStatus" class="dk-status" role="status">Sign in to Cloud sync to check Drive backup.</p><details id="dkDriveHistory"><summary>Google Drive backup history</summary><p class="dk-muted">Nightly server snapshots contain synchronized cloud journal events and candle chunks. No automatic deletion of dated files. Download a .json.gz file from Drive and use Smart import below.</p><div id="dkDriveHistoryList" class="dk-list"></div></details><label class="dk-field" style="margin-top:12px">Smart import / recover missing history<input id="dkMergeBackup" type="file" accept=".json,.gz,application/json,application/gzip"></label><p class="dk-muted">Recommended: merge older or newer full backups and legacy history files. Current records, recent revisions, existing settings and cloud history are never replaced. Conflicting versions are preserved for review. Both the incoming backup and a current checkpoint are saved in the local recovery vault first.</p><p id="dkFullBackupStatus" class="dk-status" role="status"></p><details id="dkRecoveryVault" open><summary>Recovery Vault &amp; import history</summary><p class="dk-muted">Verified on-device snapshots, including manual checkpoints and pre-import history. Download them to retain an independent copy. Full exports do not recursively include older snapshots.</p><div id="dkRecoveryVaultList" class="dk-list"></div><button id="dkVaultRefresh" type="button">Refresh recovery vault</button></details><details><summary>Advanced: isolated point-in-time recovery</summary><p class="dk-muted">For inspecting an exact older snapshot, use a new, signed-out browser profile. Never replaces your working database. Sign-in later will merge current cloud history.</p><label class="dk-field">Open full backup in fresh profile<input id="dkRestoreFull" type="file" accept=".json,application/json"></label></details><details id="dkRecoveryExample"><summary>How smart recovery protects newer history</summary><p class="dk-muted">Illustrative example, not your actual records.</p><div class="dk-backup-example"><span>Current history</span><div class="dk-backup-days"><b>Dec 1</b><b>Dec 2</b><b>Dec 3</b><b>Dec 4</b><b>Dec 5</b><b>Dec 6</b><b>Dec 7</b></div><span>Dec 4 backup</span><div class="dk-backup-days dk-backup-old"><b>Dec 1</b><b>Dec 2</b><b>Dec 3</b><b>Dec 4</b><i>—</i><i>—</i><i>—</i></div><span>After merge</span><div class="dk-backup-days"><b>Dec 1</b><b>Dec 2</b><b>Dec 3</b><b>Dec 4</b><b>Dec 5</b><b>Dec 6</b><b>Dec 7</b></div></div><p class="dk-muted">Identical IDs are skipped, compatible history is added, newer data remains, and conflicts are preserved for inspection.</p></details></section>';
opt($('dkTradeLabel'),[{label:'Unknown',value:'Unknown'},...Array.from({length:26},(_,i)=>String.fromCharCode(65+i))]);
const quickCapture=new Map(),confluenceButtons=new Map();
const captureIcons={
 direction:{Long:['↑','Long','good'],Short:['↓','Short','bad']},
 instrument:{Futures:['▥','Futures','violet'],'0DTE':['◴','0DTE/1DTE','blue']},
 entryBasis:{'Planned retest':['↪','Retest','blue'],'Anticipatory entry':['◈','Anticipatory','amber'],Reactionary:['↯','Reactionary','violet'],'Qualified retest':['↪','Qualified retest','blue'],'Developing PA':['↯','Developing PA','violet'],'Developing 1min Candles':['↯','Developing 1min Candles','violet'],'Confirmed Trigger':['✓','Confirmed Trigger','good']},
 expectedMove:{'Bounded move':['🎯','Bounded move','blue'],'Directional expansion':['🚀','Expansion','violet']},
 effortScope:{'Structural battle':['▰','Structural battle','violet'],'Local PA':['⌁','Local PA','blue'],Both:['⇄','Both','good']},
 location:{AOI:['▱','AOI','amber'],IH:['⌃','IH','amber'],IL:['⌄','IL','amber'],'S/R flip':['⇄','S/R','blue'],'DK level':['◆','DK','bad'],'My Level':['◇','My Lvl','neutral'],Trendline:['╱','TL','blue'],Reactive:['↯','Reactive','amber'],Other:['⋯','Other','neutral']},
 effort:{Buyers:['↓','Buyers','bad'],Sellers:['↑','Sellers','good'],Neutral:['↔','Neutral','neutral'],Demonstrated:['✓','Yes (legacy)','neutral'],Partial:['◐','Partial (legacy)','amber'],'Not demonstrated':['×','No (legacy)','neutral']},
 observedEffortSide:{Buyers:['↑','Buyers','good'],Sellers:['↓','Sellers','bad']},
 effortAttempt:{'Break through':['↗','Break through','blue'],'Hold beyond':['⊣','Hold beyond','blue'],Reclaim:['↪','Reclaim','blue'],'Continue leg':['↗','Continue leg','blue']},
 effortStatus:{Pending:['◷','Pending','neutral'],Progressing:['→','Progressing','blue'],Stalling:['Ⅱ','Stalling','amber'],Failed:['×','Failed','bad'],Achieved:['✓','Achieved','good']},
 approachQuality:{'Shallow pullback':['⌁','Shallow pullback','good'],'Deepening pullback':['⌁','Deepening pullback','amber'],Decelerating:['⌁','Decelerating','blue'],'Strong opposing move':['↯','Strong opposing move','bad'],'Rotation / Chop':['≈','Rotation / Chop','neutral'],'Retest after reaction':['↪','Retest after reaction','blue']},
 spx:{Unavailable:['—','N/A','neutral'],Aligned:['⇄','Aligned','good'],'Analogous S/R - anticipated':['◎','Analogous S/R · Anticipated','amber'],'Analogous S/R - responding':['◉','Analogous S/R · Responding','good'],'At analogous S/R':['≋','Analogous S/R','amber'],'Divergence (aligned with trade)':['⇅','Divergence','amber']},
 room:{'Under 10 pts':['↔','<10','bad'],'10 pts':['↔','~10','amber'],'15 pts':['↔','~15','blue'],'20+ pts':['↔','~20+','good']},
 invalidation:{Defined:['⊣','Defined','good'],Unclear:['?','Unclear','amber']}
};
// Detailed schematic PA illustrations. Geometry is mirrored; colors follow price direction.
const directionalGlyphs={
 'Break through':{level:[24],segments:[['neutral',[[5,39],[16,32],[25,37],[34,29]]],['with',[[34,29],[43,17],[52,19],[69,5]]]],points:[[38,24]],arrow:true,tip:'Price crosses a structural boundary and moves beyond it.'},
 'Hold beyond':{level:[27],segments:[['neutral',[[5,42],[16,35],[24,37]]],['with',[[24,37],[34,13],[42,8]]],['against',[[42,8],[51,25]]],['with',[[51,25],[58,16],[63,18],[72,6]]]],points:[[51,25]],arrow:true,tip:'Price breaks the boundary, tests it from the other side, and holds beyond it.'},
 Reclaim:{level:[23],segments:[['neutral',[[5,11],[14,16]]],['against',[[14,16],[23,29],[31,39],[39,33]]],['with',[[39,33],[49,15],[57,12],[63,16],[72,7]]]],points:[[31,39],[45,23]],arrow:true,tip:'Price loses the original level, reverses, and recovers that same level.'},
 'Continue leg':{segments:[['with',[[5,42],[20,28]]],['against',[[20,28],[27,33]]],['with',[[27,33],[40,16]]],['against',[[40,16],[48,22]]],['with',[[48,22],[61,6],[65,9],[73,3]]]],structure:[[15,28,26],[35,16,47]],arrow:true,tip:'Directional swings continue making progress, with higher highs and higher lows for buyers or lower lows and lower highs for sellers.'},
 'Shallow pullback':{level:[24],segments:[['with',[[5,42],[14,31],[20,34],[34,7],[42,5]]],['against',[[42,5],[50,15],[57,12],[65,20],[72,23]]]],points:[[72,23]],tip:'Established directional leg followed by a small opposing retracement into the entry area.'},
 'Deepening pullback':{level:[38],segments:[['with',[[5,42],[15,29],[21,33],[34,7],[40,5]]],['against',[[40,5],[47,17],[53,13],[61,28],[66,24],[73,38]]]],points:[[73,38]],tip:'Opposing swings expand and retrace a much larger portion of the prior directional leg.'},
 Decelerating:{level:[40],segments:[['against',[[5,6],[19,25],[27,20],[39,34],[47,30],[57,38],[64,36],[73,40]]]],points:[[73,40]],tip:'Opposing approach loses speed: successive pushes become smaller near the reference.'},
 'Strong opposing move':{level:[40],segments:[['with',[[5,38],[13,24],[20,28],[29,7]]],['against',[[29,7],[34,12],[39,12],[46,25],[51,25],[61,34],[66,34],[73,40]]]],points:[[73,40]],candles:[[42,14,24],[53,25,32],[65,33,39]],tip:'Strong opposing displacement with large directional bodies and minimal retracement.'},
 'Rotation / Chop':{level:[10,38],segments:[['neutral',[[5,24],[12,11],[20,34],[28,15],[36,37],[44,13],[51,34],[59,12],[66,25],[73,37]]]],points:[[73,37]],tip:'Overlapping swings rotate between range boundaries and approach the intended entry-side boundary without clear directional progress.'},
 'Retest after reaction':{level:[36],segments:[['against',[[5,8],[14,19],[20,14],[28,38]]],['with',[[28,38],[37,20],[44,9],[51,13]]],['against',[[51,13],[59,23],[64,21],[73,35]]]],points:[[28,38],[73,35]],tip:'A meaningful response already occurred at the reference. Price returns to retest the relevant structure; the next reaction is not assumed.'}
};
function directionalGlyphMarkup(key,bearish=false){
 const d=directionalGlyphs[key];if(!d)return '';
 const colors={with:bearish?'#fb7185':'#4ade80',against:bearish?'#4ade80':'#fb7185',neutral:'#b0a5c2'};
 const level=(y,x1=3,x2=76)=>'<path d="M'+x1+' '+y+'H'+x2+'" stroke="#e6bb69" stroke-width="1.5" stroke-dasharray="4 2.8" opacity=".95"/>';
 const paths=d.segments.map(([role,pts])=>'<polyline points="'+pts.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="'+colors[role]+'" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>').join('');
 const levels=(d.level||[]).map(y=>level(y)).join('')+(d.structure||[]).map(([x1,y,x2])=>level(y,x1,x2)).join('');
 const points=(d.points||[]).map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="2.9" fill="#211a2a" stroke="#fde68a" stroke-width="1.6"/>').join('');
 const candles=(d.candles||[]).map(([x,y1,y2])=>'<path d="M'+x+' '+(y1-2)+'V'+(y2+2)+'" stroke="'+colors.against+'" opacity=".75"/><rect x="'+(x-2.4)+'" y="'+y1+'" width="4.8" height="'+(y2-y1)+'" rx=".6" fill="'+colors.against+'" opacity=".9"/>').join('');
 let arrow='';if(d.arrow){const [role,pts]=d.segments[d.segments.length-1],a=pts[pts.length-2],b=pts[pts.length-1],angle=Math.atan2(b[1]-a[1],b[0]-a[0]),len=6;const p=[b[0]-len*Math.cos(angle-.62),b[1]-len*Math.sin(angle-.62)],q=[b[0]-len*Math.cos(angle+.62),b[1]-len*Math.sin(angle+.62)];arrow='<path d="M'+p.join(' ')+'L'+b.join(' ')+'L'+q.join(' ')+'" stroke="'+colors[role]+'" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';}
 return '<svg viewBox="0 0 80 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g'+(bearish?' transform="translate(0 48) scale(1 -1)"':'')+'>'+levels+candles+paths+points+arrow+'</g></svg>';
}
function updateDirectionalGlyphs(group,bearish){
 if(!group)return;
 const orientation=bearish?'down':'up';
 for(const glyph of group.querySelectorAll('[data-directional-glyph]')){
  if(glyph.dataset.orientation===orientation)continue;
  glyph.innerHTML=directionalGlyphMarkup(glyph.dataset.directionalGlyph,bearish);glyph.dataset.orientation=orientation;
 }
}
const chartGlyphs={
 'Xenith Structure':'<g stroke="currentColor" stroke-width="1.65" fill="none" stroke-linecap="round"><path d="M5 5v15M2 11h6M14 2v15M11 12h6M23 7v15M20 13h6"/></g>',
 'Anomaly Doji':'<g stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"><path d="M14 2v20M9 12h10"/></g>',
 'C. Shoulder':'<path d="M2 20 6 10 9 13 13 3 16 17 21 10 26 22" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 10h19" stroke="currentColor" stroke-dasharray="2 2" stroke-width=".9"/><circle cx="21" cy="10" r="2.3" stroke="currentColor" stroke-width="1.2" fill="none"/>',
 'Bull Flag':'<path d="M2 22 9 4 12 10 15 8 18 14 22 11 26 2" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 3 22 9M10 11 22 16" stroke="currentColor" stroke-dasharray="2 1.5" stroke-width=".9"/>',
 'Bear Flag':'<path d="M2 2 9 20 12 14 15 16 18 10 22 13 26 22" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 21 22 15M10 13 22 8" stroke="currentColor" stroke-dasharray="2 1.5" stroke-width=".9"/>',
 '2B':'<path d="M2 21 7 8 12 17 19 3 22 11 26 22" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 8h22" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2"/><circle cx="19" cy="3" r="1.8" fill="currentColor"/>',
 'Confirmed 2B':'<path d="M2 21 7 8 12 17 19 3 22 11 26 22" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 8h22" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2"/><circle cx="19" cy="3" r="1.8" fill="currentColor"/>',
 'Anticipatory 2B':'<path d="M2 21 7 8 12 17 19 3" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 8h22" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2"/><circle cx="19" cy="3" r="1.8" fill="currentColor"/><path d="M19 3 22 11 26 22" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.1 2.1" opacity=".85" fill="none" stroke-linecap="round"/>',
 'RSI DIV':'<path d="M2 8 8 3 15 7 22 2 26 6" stroke="#94a3b8" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M2 21 8 12 14 20 22 16 26 22" stroke="#c084fc" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 3 22 2" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="2 1"/><path d="M8 12 22 16" stroke="#e9d5ff" stroke-width="1" stroke-dasharray="2 1"/><circle cx="8" cy="12" r="1.3" fill="#c084fc"/><circle cx="22" cy="16" r="1.3" fill="#c084fc"/>',
 GEX:'<path d="M2 21h24" stroke="#94a3b8" stroke-width=".9"/><g fill="#a78bfa" fill-opacity=".75"><rect x="3" y="14" width="3.5" height="7" rx=".6"/><rect x="8" y="9" width="3.5" height="12" rx=".6"/><rect x="18" y="11" width="3.5" height="10" rx=".6"/><rect x="23" y="16" width="3" height="5" rx=".6"/></g><rect x="13" y="2" width="3.5" height="19" rx=".6" fill="#fbbf24"/>',
 POC:'<g fill="#7dd3fc" fill-opacity=".55"><rect x="3" y="2" width="7" height="3" rx=".6"/><rect x="3" y="6" width="13" height="3" rx=".6"/><rect x="3" y="14" width="17" height="3" rx=".6"/><rect x="3" y="18" width="10" height="3" rx=".6"/></g><rect x="3" y="10" width="22" height="3" rx=".6" fill="#fbbf24"/><path d="M1 11.5h26" stroke="#fbbf24" stroke-width=".8" stroke-dasharray="2 1"/>',
 AOI:'<rect x="3" y="6" width="22" height="12" rx="1.5" fill="#f97316" fill-opacity=".32" stroke="#fb923c" stroke-width="1.5"/>',
 IH:'<path d="M8 11v10M20 3v18" stroke="#fbbf24" stroke-width="2.6" stroke-linecap="round"/><path d="M16 3h8" stroke="#fbbf24" stroke-width="1.4"/>',
 IL:'<path d="M8 3v10M20 3v18" stroke="#fbbf24" stroke-width="2.6" stroke-linecap="round"/><path d="M16 21h8" stroke="#fbbf24" stroke-width="1.4"/>',
 'S/R flip':'<path d="M8 20V4M4 8l4-4 4 4M20 4v16m-4-4 4 4 4-4" stroke="#7dd3fc" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
 'DK level':'<path d="M2 12h24" stroke="#f87171" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="1 4"/>',
 'My Level':'<path d="M2 12h24" stroke="#a1a1aa" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="1 4"/>',
 Trendline:'<path d="M3 20 25 4" stroke="#7dd3fc" stroke-width="1.8" fill="none"/><circle cx="3" cy="20" r="2" fill="#7dd3fc"/><circle cx="25" cy="4" r="2" fill="#7dd3fc"/>',
 Fib:'<g stroke-width="1.1"><path d="M1 3h12" stroke="#a78bfa"/><path d="M1 9h12" stroke="#4ade80"/><path d="M1 15h12" stroke="#fbbf24"/><path d="M1 21h12" stroke="#60a5fa"/></g><g font-size="5.5" font-family="sans-serif" fill="#e9e0f7"><text x="14" y="5">.618</text><text x="14" y="11">.650</text><text x="14" y="17">.705</text><text x="14" y="23">.786</text></g>',
 'Secret Sauce':'<path d="M3 4h22M3 9h22M3 15h22M3 20h22" stroke="#c4b5fd" stroke-width="1.2" stroke-dasharray="5 2"/><path d="M3 12h22" stroke="#fbbf24" stroke-width="1.7"/>',
 MA:'<path d="M2 17c6 4 8-8 13-8s5 5 11-5" fill="none" stroke="#7dd3fc" stroke-width="2"/><path d="M2 21c7-1 11-6 24-9" fill="none" stroke="#a78bfa" stroke-width="1.2"/>',
 'Swing reference':'<path d="M4 16V8M11 21V5M18 18V3M25 19V10" stroke="#a1a1aa" stroke-width="2"/><path d="M2 5h24M2 21h24" stroke="#a1a1aa" stroke-dasharray="1 3" stroke-width="1"/>'
};
function captureGlyph(key,fallback=''){
 const glyph=el('span',fallback,'dk-choice-glyph');glyph.setAttribute('aria-hidden','true');
 if(directionalGlyphs[key]){glyph.dataset.directionalGlyph=key;glyph.dataset.orientation='up';glyph.innerHTML=directionalGlyphMarkup(key,false);}
 else if(chartGlyphs[key]){glyph.innerHTML='<svg viewBox="0 0 28 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">'+chartGlyphs[key]+'</svg>';if(key==='Fib')glyph.classList.add('dk-fib-icon');}
 return glyph;
}
function setCaptureValues(values){const form=$('dkForm');for(const [name,value] of Object.entries(values)){const input=form.elements.namedItem(name);if(input&&Array.from(input.options||[]).some(o=>o.value===value))input.value=value;}}
function thesisGlyph(value){
 const shapes={
  'Trend continuation':['M7 52 L24 30 L35 39 L53 15 L65 27 L91 4','M65 27 L91 4',''],
  'Leg continuation':['M7 48 L30 33 L40 39 L57 24 L68 28 L91 12','M68 28 L91 12','M6 7 H94 M6 55 H94'],
  'Leg reversal':['M7 12 L22 27 L34 19 L52 49 L64 34 L73 39 L91 20','M52 49 L64 34 L73 39 L91 20',''],
  'Regime reversal / transition':['M7 4 L24 24 L35 15 L50 47 L61 29 L71 36 L92 8','M50 47 L61 29 L71 36 L92 8','M30 20 H94'],
  'Range rotation':['M7 15 L24 49 L42 13 L58 49 L75 17 L84 24 L92 12','M58 49 L75 17 L84 24 L92 12','M4 9 H96 M4 53 H96'],
  'Range breakout / release':['M7 40 L23 21 L36 43 L51 25 L64 40 L76 23 L93 3','M64 40 L76 23 L93 3','M4 19 H76 M4 46 H76'],
  'Reaction only':['M7 5 L25 22 L36 16 L53 52 L72 34 L85 38','M53 52 L72 34','M4 54 H96']
 };
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 100 60');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','dk-thesis-glyph');
 const g=document.createElementNS(svg.namespaceURI,'g');svg.append(g);
 const [base,focus,guide]=shapes[value]||['','',''];
 for(const [d,cls] of [[guide,'dk-thesis-guide'],[base,'dk-thesis-base'],[focus,'dk-thesis-focus']]){if(!d)continue;const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',d);path.setAttribute('class',cls);g.append(path);}
 return svg;
}
function syncCaptureButtons(){
 const inst=$('dkForm').elements.namedItem('instrument')?.value,ticker=$('dkForm').elements.namedItem('tradePlanSymbol')?.value,caption=$('dkCaptureCard').querySelector('[data-field=spx] .dk-capture-caption');if(caption)caption.textContent=window.DKTradePlan.supportIndex(inst,ticker);
 for(const [name,{select,buttons,legacy}] of quickCapture){
  const selected=name==='spx'?Array.from(select.selectedOptions,o=>o.value).filter(Boolean):[select.value];
  for(const [value,button] of buttons){button.setAttribute('aria-pressed',String(selected.includes(value)));if(name==='direction'){const label=inst==='0DTE'?(value==='Long'?'Call':'Put'):value;button.lastElementChild.textContent=label;button.title=label;button.setAttribute('aria-label',label);}}
  if(legacy){const old=selected.filter(v=>v&&!buttons.has(v));legacy.hidden=!old.length;if(old.length)legacy.textContent='Original legacy value: '+old.join(' · ')+'. Select a current option only if you intend to revise this.';}
 }
 const effortSide=quickCapture.get('observedEffortSide')?.select.value||'',tradeDirection=quickCapture.get('direction')?.select.value||'';
 // Effort illustrates the monitored side's objective; approach illustrates price returning
 // toward the planned entry area. These are independent dimensions of the decision.
 const bearishEffort=effortSide==='Sellers'||(effortSide!=='Buyers'&&tradeDirection==='Short');
 const bearishApproach=tradeDirection==='Short';
 const thesisGroup=$('dkCaptureCard').querySelector('[data-field=thesis]');if(thesisGroup){thesisGroup.dataset.direction=tradeDirection;for(const g of thesisGroup.querySelectorAll('.dk-thesis-glyph g'))g.setAttribute('transform',bearishApproach?'translate(0 60) scale(1 -1)':'translate(0 0)');}
 const effortGroup=$('dkCaptureCard').querySelector('[data-field=effortAttempt]');if(effortGroup){effortGroup.dataset.side=effortSide;updateDirectionalGlyphs(effortGroup,bearishEffort);}
 const approachGroup=$('dkCaptureCard').querySelector('[data-field=approachQuality]');if(approachGroup){approachGroup.dataset.direction=tradeDirection;updateDirectionalGlyphs(approachGroup,bearishApproach);}
 const patternGroup=$('dkPatternGroup');if(patternGroup){
  patternGroup.dataset.direction=tradeDirection;
  const setup=quickCapture.get('pattern');
  if(setup){
   for(const [value,button] of setup.buttons)button.hidden=!C.patternAllowedForDirection(value,tradeDirection);
   // Do not silently revise older trades or restored drafts on load.
   if(setup.select.value&&!C.patternAllowedForDirection(setup.select.value,tradeDirection)&&setup.legacy){
    setup.legacy.hidden=false;setup.legacy.textContent='Original setup retained: '+setup.select.value+' (opposite direction). Select a current setup if you intend to revise this.';
   }
  }
 }
 for(const {input,button} of confluenceButtons.values())button.setAttribute('aria-pressed',String(input.checked));
 const gex=!!confluenceButtons.get('GEX')?.input.checked;$('dkGexFields').hidden=!gex;$('dkGexPrice').disabled=!gex;
}
const captureTop=el('div',undefined,'dk-wide dk-capture-top');$('dkFields').append(captureTop);let thesisHelp=null;
function formIdentity(){return $('dkForm').querySelector('.dk-capture-identity');}
layout.textContent+='#dkCaptureCard .dk-capture-top{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;min-width:0}#dkCaptureCard .dk-capture-top .dk-capture-choices{display:grid;grid-template-columns:1fr;gap:5px}#dkCaptureCard .dk-capture-top .dk-capture-choice{min-width:0;width:100%;min-height:44px;padding:6px 3px;gap:4px;white-space:normal;font-size:12px;line-height:1.15;overflow-wrap:anywhere}#dkCaptureCard .dk-capture-top .dk-capture-choice .dk-choice-glyph{font-size:16px;flex:none}#dkCaptureCard .dk-capture-top .dk-capture-caption{font-size:12px}#dkCaptureCard .dk-compact-definition{font-size:11px;color:#b8aec7;line-height:1.4}#dkCaptureCard .dk-compact-definition p{margin:5px 0}#dkCaptureCard .dk-capture-field[data-field=expectedMove] .dk-capture-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}#dkCaptureCard .dk-capture-field[data-field=expectedMove] .dk-capture-choice{min-width:0;white-space:normal;font-size:13px}#dkCaptureCard .dk-capture-field[data-field=effortScope] .dk-capture-choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}#dkCaptureCard .dk-capture-field[data-field=effortScope] .dk-capture-choice{min-width:0;white-space:normal;overflow-wrap:anywhere;font-size:12px;padding:6px 4px}@media(min-width:900px){#dkCaptureCard .dk-capture-top .dk-capture-choices{grid-template-columns:repeat(2,minmax(0,1fr))}#dkCaptureCard .dk-capture-top .dk-capture-choice{font-size:13px}}@media(max-width:280px){#dkCaptureCard .dk-capture-top{grid-template-columns:repeat(2,minmax(0,1fr))}#dkCaptureCard .dk-capture-top .dk-capture-field:last-child{grid-column:1/-1}}';
function definitionHelp(title,entries,note){const details=el('details',undefined,'dk-compact-definition dk-wide');details.append(el('summary',title));for(const [name,description] of Object.entries(entries)){const p=el('p');p.append(el('strong',name+' — '),document.createTextNode(description));details.append(p);}if(note)details.append(el('p',note,'dk-muted'));return details;}
for(const [name,label,values] of fields){
  if(quickCapture.has(name))continue;
 const select=el('select');select.name=name;
 if(name==='thesis'){
  const thesisGroup=el('div',undefined,'dk-wide dk-capture-field dk-thesis-field');thesisGroup.dataset.field='thesis';
  opt(select,[{label:'Unclear / Not recorded',value:''},...values]);select.hidden=true;select.style.display='none';select.tabIndex=-1;select.setAttribute('aria-hidden','true');
  const thesisChoices=el('div',undefined,'dk-capture-choices dk-thesis-choices');thesisChoices.setAttribute('role','group');thesisChoices.setAttribute('aria-label',label);
  const thesisButtons=new Map();
  for(const v of values){
   const button=el('button',undefined,'dk-capture-choice dk-thesis-choice');button.type='button';button.dataset.tone='violet';button.dataset.thesis=v;button.title=R.decisionDefinitions.theses[v];button.setAttribute('aria-label',v);button.setAttribute('aria-pressed','false');
   button.append(thesisGlyph(v),el('span',v));button.onclick=()=>{select.value=select.value===v?'':v;syncCaptureButtons();select.dispatchEvent(new Event('input',{bubbles:true}));};thesisChoices.append(button);thesisButtons.set(v,button);
  }
  const thesisLegacy=el('small','','dk-muted');thesisLegacy.hidden=true;thesisGroup.append(el('span',label,'dk-capture-caption'),select,thesisChoices,thesisLegacy);quickCapture.set('thesis',{select,buttons:thesisButtons,legacy:thesisLegacy});const help=el('details',undefined,'dk-wide');help.append(el('summary','Thesis & market-state definitions'));for(const [name,definition] of Object.entries(R.decisionDefinitions.theses)){const p=el('p');p.append(el('strong',name+' — '),document.createTextNode(definition));help.append(p);}for(const k of ['regime','leg','transition','range']){const p=el('p');p.append(el('strong',k[0].toUpperCase()+k.slice(1)+' — '),document.createTextNode(R.decisionDefinitions.marketState[k]));help.append(p);}help.append(el('p',R.decisionDefinitions.precedence,'dk-muted'));const group=el('div',undefined,'dk-wide dk-capture-field dk-pattern-field');group.id='dkPatternGroup';group.dataset.field='pattern';
  const pattern=el('select');pattern.name='pattern';pattern.hidden=true;pattern.style.display='none';pattern.tabIndex=-1;pattern.setAttribute('aria-hidden','true');opt(pattern,[{label:'Not recorded',value:''},...C.tradePatterns]);
  const choices=el('div',undefined,'dk-pattern-choices');choices.setAttribute('role','group');choices.setAttribute('aria-label','Setup (optional)');const buttons=new Map();
  for(const v of C.tradePatterns){const button=el('button',undefined,'dk-capture-choice dk-pattern-choice');button.type='button';button.dataset.pattern=v;button.dataset.tone=v==='Bull Flag'?'good':v==='Bear Flag'?'bad':'violet';button.title=v==='C. Shoulder'?'Complacency shoulder':v==='Anticipatory 2B'?'Anticipatory 2B — prospective reversal; dashed path illustrates an anticipated response, not a confirmed reclaim.':v==='Confirmed 2B'?'Confirmed 2B — observed sweep, failed acceptance and loss or reclaim of the original swing level. User-selected setup, not automatic verification.':v==='Xenith Structure'?'Xenith Structure — sequential, varying dojis; potential turning area, not automatic reversal confirmation.':v==='Anomaly Doji'?'Anomaly Doji — a single standout doji; potential turning area, not automatic reversal confirmation.':v;button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed','false');button.append(captureGlyph(v),el('span',v));buttons.set(v,button);
   button.onclick=()=>{const selected=pattern.value===v?'':v,change=C.patternSelectionChange(readFields(),selected);pattern.value=selected;setCaptureValues(change.values);draft.fields={...draft.fields,patternAutoFields:change.autoFields};syncCaptureButtons();pattern.dispatchEvent(new Event('input',{bubbles:true}));};choices.append(button);
  }
  const legacySetup=el('small','','dk-muted');legacySetup.hidden=true;
  group.append(el('span','Setup','dk-capture-caption'),pattern,choices,legacySetup);quickCapture.set('pattern',{select:pattern,buttons,legacy:legacySetup});captureTop.append(thesisGroup);$('dkFields').append(group);thesisHelp=help;continue;
 }
 const group=el('div',undefined,'dk-capture-field'+(['expectedMove','location','observedEffortSide','effortAttempt','effortStatus','approachQuality','entryBasis','spx'].includes(name)?' dk-wide':'')),caption=el('span',label,'dk-capture-caption'),choices=el('div',undefined,'dk-capture-choices');
 group.dataset.field=name;
 const valuesWithLegacy=name==='location'?[...values,'Midrange']:values;
 select.multiple=name==='spx';opt(select,name==='spx'?valuesWithLegacy:[{label:'Not recorded',value:''},...valuesWithLegacy]);select.hidden=true;select.style.display='none';select.setAttribute('aria-hidden','true');select.tabIndex=-1;
 choices.setAttribute('role','group');choices.setAttribute('aria-label',label);
 const buttons=new Map();
 for(const v of values){
  const [icon,short,tone]=captureIcons[name]?.[v]||['',v,'neutral'],button=el('button',undefined,'dk-capture-choice');
  button.type='button';button.dataset.tone=tone;button.title=name==='instrument'?short:v;button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed','false');
  const glyph=captureGlyph(v,icon);if(directionalGlyphs[v])button.title=v+' — '+directionalGlyphs[v].tip;button.append(glyph,el('span',v==='Secret Sauce'?'SS':short));
  if(name==='instrument'&&v==='0DTE'){
   const label=button.lastElementChild;
   label.style.whiteSpace='normal';label.style.overflowWrap='normal';
   label.replaceChildren('0DTE/',document.createElement('wbr'),'1DTE');
  }
  buttons.set(v,button);
  button.onclick=()=>{if(name==='spx'){const selected=C.toggleSpxSelection(Array.from(select.selectedOptions,o=>o.value),v);for(const o of select.options)o.selected=selected.includes(o.value);}else{const optional=!['direction','instrument'].includes(name),next=optional&&select.value===v?'':v;if(name==='direction'&&next!==select.value){const previous=readFields(),change=C.patternDirectionChange(previous,next);select.value=next;setCaptureValues(change.values);if(previous.observedEffortSideSource==='direction_default'){quickCapture.get('observedEffortSide').select.value='';}draft.fields={...draft.fields,patternAutoFields:change.autoFields};}else {select.value=next;if(name==='observedEffortSide')draft.fields={...draft.fields,observedEffortSideSource:'user_selected'};}}syncCaptureButtons();select.dispatchEvent(new Event('input',{bubbles:true}));};
  choices.append(button);
 }
 const legacy=['location','effort','entryBasis','expectedMove','effortScope','spx'].includes(name)?el('small','','dk-muted'):null;if(legacy)legacy.hidden=true;
 group.append(caption,select,choices);if(legacy)group.append(legacy);
 if(name==='instrument')formIdentity().append(group);else (name==='direction'?captureTop:$('dkFields')).append(group);
  if(name==='effortStatus')$('dkFields').append(definitionHelp('Effort & status definitions',{...R.decisionDefinitions.effortAttempt,...R.decisionDefinitions.effortStatus},R.decisionDefinitions.effortNotes));
 quickCapture.set(name,{select,buttons,legacy});
}
// The direction stays on its own row; entry basis follows observed/anticipated effort and approach.
layout.textContent+='#dkCaptureCard [data-field=entryBasis] .dk-capture-choice{white-space:normal;min-width:0;overflow-wrap:anywhere;padding:6px 4px;font-size:12px;line-height:1.15;min-height:42px}#dkCaptureCard [data-field=entryBasis] .dk-capture-choices{display:grid;gap:4px}';
 // Reference definitions belong below the live capture and recorded-trade controls.
layout.textContent+=`
#dkCaptureCard .dk-capture-identity{grid-template-columns:minmax(0,1fr) minmax(0,.64fr) minmax(0,1.35fr);gap:6px;align-items:end}
#dkCaptureCard .dk-capture-identity .dk-capture-field{min-width:0;gap:4px;margin:0}
#dkCaptureCard .dk-capture-identity .dk-capture-caption{font-size:12px}
#dkCaptureCard .dk-capture-identity .dk-capture-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
#dkCaptureCard .dk-capture-identity .dk-capture-choice{min-width:0;min-height:38px;padding:5px 3px;font-size:12px;white-space:nowrap;gap:2px}
#dkCaptureCard .dk-capture-top{grid-template-columns:minmax(0,2fr) minmax(0,3.4fr);gap:7px}
#dkCaptureCard .dk-capture-top .dk-capture-choices{grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
#dkCaptureCard [data-field=entryBasis] .dk-capture-choices{grid-template-columns:repeat(3,minmax(0,1fr))}
#dkCaptureCard .dk-capture-top .dk-capture-choice{min-width:0;min-height:38px;white-space:nowrap;padding:5px 3px;gap:3px;font-size:12px}
@media(max-width:550px){#dkCaptureCard #dkForm{grid-template-columns:minmax(0,1fr);min-width:0}#dkCaptureCard #dkForm > *{min-width:0;max-width:100%}#dkCaptureCard .dk-capture-identity{grid-template-columns:minmax(0,1fr) minmax(0,.65fr) minmax(0,1.35fr);gap:4px;padding:5px}
#dkCaptureCard .dk-capture-identity .dk-capture-caption,#dkCaptureCard .dk-capture-identity label{font-size:10px}
#dkCaptureCard .dk-capture-identity .dk-capture-choice,#dkCaptureCard .dk-capture-top .dk-capture-choice{font-size:10px;min-height:36px;padding:4px 2px}
#dkCaptureCard .dk-capture-identity .dk-choice-glyph,#dkCaptureCard [data-field=entryBasis] .dk-choice-glyph{display:none}
#dkCaptureCard .dk-capture-top{gap:5px;grid-template-columns:minmax(0,1.35fr) minmax(0,3fr)}
#dkCaptureCard .dk-capture-top [data-field=direction] .dk-choice-glyph{display:none}
}
@media(max-width:340px){#dkCaptureCard .dk-capture-top{grid-template-columns:minmax(0,1fr)}#dkCaptureCard .dk-capture-top .dk-capture-field:last-child{grid-column:1/-1}}
`;
// Keep the receipt visible even after leaving Order Entry.
syncMini.after($('dkEditSavedBanner'));
layout.textContent+='#dkEditSavedBanner{max-width:1080px;width:calc(100% - 24px);box-sizing:border-box;margin:0 auto 10px}#dkCaptureCard [data-field=direction] .dk-capture-choice[aria-pressed=false][data-tone=good]{background:#14231a;border-color:#304a37;color:#81a98b;box-shadow:none}#dkCaptureCard [data-field=direction] .dk-capture-choice[aria-pressed=false][data-tone=bad]{background:#2b191c;border-color:#513238;color:#c08b91;box-shadow:none}#dkCaptureCard [data-field=direction] .dk-capture-choice[aria-pressed=false] .dk-choice-glyph{color:inherit}#dkCaptureCard [data-field=direction] .dk-capture-choice[aria-pressed=true][data-tone=good]{background:#16a34a;color:#fff;border-color:#bbf7d0;box-shadow:inset 0 0 0 2px #bbf7d0}#dkCaptureCard [data-field=direction] .dk-capture-choice[aria-pressed=true][data-tone=bad]{background:#dc2626;color:#fff;border-color:#fecaca;box-shadow:inset 0 0 0 2px #fecaca}#dkCaptureCard [data-field=direction] .dk-capture-choice[aria-pressed=true] .dk-choice-glyph{color:inherit}';
layout.textContent+=`
#dkCaptureCard .dk-capture-top .dk-thesis-select{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:12px}
#dkCaptureCard .dk-capture-top .dk-thesis-select select{min-width:0;width:100%;min-height:44px;padding:6px 5px;font-size:13px;overflow:hidden;text-overflow:ellipsis}
#dkCaptureCard .dk-pattern-field{min-width:0;gap:4px;container-type:inline-size;container-name:dk-pattern}
#dkCaptureCard .dk-pattern-choices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;min-width:0}
#dkCaptureCard .dk-pattern-choice[hidden]{display:none!important}
@container dk-pattern (min-width:420px){#dkPatternGroup[data-direction=Long] .dk-pattern-choices,#dkPatternGroup[data-direction=Short] .dk-pattern-choices{grid-template-columns:repeat(6,minmax(0,1fr))}}
@container dk-pattern (min-width:490px){#dkCaptureCard .dk-pattern-choices{grid-template-columns:repeat(7,minmax(0,1fr))}}
@container dk-pattern (min-width:331px) and (max-width:419px){#dkPatternGroup[data-direction=Long] .dk-pattern-choices,#dkPatternGroup[data-direction=Short] .dk-pattern-choices{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container dk-pattern (max-width:330px){#dkCaptureCard .dk-pattern-choices{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container dk-pattern (max-width:220px){#dkCaptureCard .dk-pattern-choices{grid-template-columns:repeat(2,minmax(0,1fr))}}
#dkCaptureCard .dk-pattern-choice{min-width:0;min-height:52px;flex-direction:column;gap:2px;padding:4px 2px;line-height:1.1;font-size:10px;white-space:normal;overflow-wrap:anywhere;text-align:center;background:#201b27;border-color:#3b3542;color:#817987;box-shadow:none}
#dkCaptureCard .dk-pattern-choice .dk-choice-glyph{color:inherit}
#dkCaptureCard .dk-pattern-choice .dk-choice-glyph svg{width:27px;height:23px}
#dkCaptureCard .dk-pattern-choice[aria-pressed=false]{background:#201b27;border-color:#3b3542;color:#817987;box-shadow:none}
#dkCaptureCard .dk-pattern-choice[aria-pressed=true]{background:#4b286b;color:#f3e8ff;border-color:#c084fc;box-shadow:inset 0 0 0 1px #c084fc}
#dkCaptureCard .dk-pattern-choice[data-tone=good][aria-pressed=true]{background:#166534;color:#dcfce7;border-color:#86efac;box-shadow:inset 0 0 0 1px #86efac}
#dkCaptureCard .dk-pattern-choice[data-tone=bad][aria-pressed=true]{background:#991b1b;color:#fee2e2;border-color:#fca5a5;box-shadow:inset 0 0 0 1px #fca5a5}
#dkPatternGroup[data-direction=Long] .dk-pattern-choice[data-pattern="C. Shoulder"] svg,#dkPatternGroup[data-direction=Long] .dk-pattern-choice[data-pattern="2B"] svg,#dkPatternGroup[data-direction=Long] .dk-pattern-choice[data-pattern="Anticipatory 2B"] svg,#dkPatternGroup[data-direction=Long] .dk-pattern-choice[data-pattern="Confirmed 2B"] svg{transform:scaleY(-1)}
@media(max-width:540px){#dkCaptureCard .dk-pattern-choice{font-size:11px}#dkCaptureCard .dk-capture-top .dk-thesis-select select{font-size:12px}}
`;
layout.textContent+=`
#dkCaptureCard .dk-icon-actions{flex-wrap:wrap;justify-content:flex-end}
#dkCaptureCard #dkClear{font-size:12px;padding:5px 10px;min-height:34px;color:#e4dae9}
#dkCaptureCard .dk-range-row{display:grid;grid-template-columns:minmax(88px,1.1fr) minmax(54px,.65fr) minmax(0,1fr) 12px minmax(0,1fr) 34px;align-items:center;gap:5px;min-width:0}
#dkCaptureCard .dk-range-row #dkRangeSummary{font-size:12px;line-height:1.2}
#dkCaptureCard .dk-range-row input,#dkCaptureCard .dk-range-row select{width:100%;min-width:0;min-height:40px;padding:6px 5px;font-size:13px;box-sizing:border-box}
#dkCaptureCard .dk-range-row .dk-range-dash{text-align:center;color:#a9a1b7}
#dkCaptureCard .dk-range-row #dkClearRange{min-width:0;min-height:40px;padding:3px;font-size:20px;line-height:1}
#dkCaptureCard .dk-range-row p{grid-column:1/-1;margin:1px 0}
#dkCaptureCard #dkRangeCarryStatus[hidden]{display:none!important}
@media(max-width:470px){#dkCaptureCard .dk-range-row{grid-template-columns:minmax(0,.7fr) minmax(0,1fr) 10px minmax(0,1fr) 30px;gap:4px}#dkCaptureCard #dkRangeSummary{grid-column:1/-1}#dkCaptureCard .dk-range-row input,#dkCaptureCard .dk-range-row select{font-size:12px}}
`;
const orderDefinitions=el('section',undefined,'dk-card');orderDefinitions.id='dkOrderDefinitions';orderDefinitions.append(el('h2','Definitions & reference'));
if(thesisHelp)orderDefinitions.append(thesisHelp);
orderDefinitions.append(definitionHelp('Expected move & entry basis definitions',{...R.decisionDefinitions.expectedMove,...R.decisionDefinitions.entryBasis},R.decisionDefinitions.entryBasisNotes));
panels.journal.append(orderDefinitions);
layout.textContent+='#dkOrderDefinitions details{margin-top:8px;font-size:12px;color:#b8aec7;line-height:1.5}#dkOrderDefinitions p{margin:6px 0}';
for(const v of ['Fib','Secret Sauce','DK','MA','Trendline','My Level','AOI','POC','GEX','RSI DIV']){const i=el('input'),b=el('button',undefined,'dk-capture-choice');i.type='checkbox';i.name='confluence';i.value=v;i.hidden=true;i.tabIndex=-1;i.setAttribute('aria-hidden','true');b.type='button';b.dataset.tone=v==='DK'?'bad':v==='My Level'?'neutral':v==='AOI'?'amber':v==='RSI DIV'?'violet':'blue';b.setAttribute('aria-pressed','false');b.title=v==='POC'?'Point of Control (VPVR)':v==='AOI'?'Area of Interest':v==='GEX'?'Gamma exposure wall (manual level)':v==='RSI DIV'?'RSI divergence':v;b.setAttribute('aria-label',v);b.append(captureGlyph(v==='DK'?'DK level':v),el('span',v==='Trendline'?'TL':v==='My Level'?'My Lvl':v==='Fib'?'Fibs':v==='Secret Sauce'?'SS':v));b.onclick=()=>{i.checked=!i.checked;syncCaptureButtons();i.dispatchEvent(new Event('input',{bubbles:true}));};confluenceButtons.set(v,{input:i,button:b});$('dkConfluence').append(i,b);}
$('dkDay').value=C.etDate();$('dkJournalDay').value=C.etDate();const form=$('dkForm');
 const planHost=el('div');$('dkConfluence').closest('.dk-confluence-field').before(planHost);
 let riskUI=null;
 const planUI=window.DKTradePlan.install(planHost,{direction:()=>form.elements.namedItem('direction').value,instrument:()=>form.elements.namedItem('instrument').value,tickerHost:formIdentity(),account:()=>form.elements.namedItem('account')?.value||'',linkedRisk:()=>riskUI?.current()||null,localPending:()=>riskUI?.pending($('dkCaptureAccount').value)||false,allowMaxLossPreference:()=>!draft.editRecordId&&!draft.cloneSession&&!draft.restoreSession&&!draft.restoredDraftContext&&!draft.retro?.tradeId,autoOnSizingEdit:()=>!draft.editRecordId&&!draft.retro?.tradeId,useLinkedRisk:()=>!ACCOUNT_PREVIEW_ONLY&&!draft.editRecordId&&!draft.cloneSession&&!draft.retro?.tradeId&&(!draft.retro?.enabled||captureDay()===C.etDate())});
 layout.textContent+="\n#dkCaptureCard .dk-plan-grid [data-futures-plan][hidden],#dkCaptureCard .dk-plan-grid [data-option-plan][hidden]{display:none!important}\n#dkCaptureCard .dk-option-risk-row,#dkCaptureCard .dk-option-qty-row{grid-column:1/-1;display:grid;gap:7px;min-width:0;align-items:end}\n#dkCaptureCard .dk-option-risk-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(62px,.72fr)}\n#dkCaptureCard .dk-option-qty-row{grid-template-columns:minmax(0,1fr)}\n#dkCaptureCard .dk-lotto-cell{display:flex;flex-direction:column;gap:4px;font-size:12px;min-width:0}\n#dkCaptureCard .dk-lotto-cell button{min-height:40px;width:100%;padding:5px;font-size:13px}\n#dkCaptureCard .dk-lotto-cell button[aria-pressed=true]{background:#583881;color:#fff;border-color:#c4b5fd}\n#dkCaptureCard input[name=stressedStopPct]:disabled{opacity:.45;background:#27232e;color:#aaa2b2}\n#dkCaptureCard .dk-option-recommend{font-size:12px;display:flex;flex-direction:column;gap:4px;min-width:0}\n#dkCaptureCard .dk-option-recommend .dk-qty-edit{display:flex;align-items:center;gap:8px}#dkCaptureCard .dk-option-recommend input[name=tradeQuantity]{flex:1;min-width:0;width:100%;max-width:180px;color:#c4b5fd;font-size:20px;font-weight:700}#dkCaptureCard [data-qty-auto]{min-height:40px;padding:4px 12px}#dkCaptureCard [data-qty-auto][hidden]{display:none!important}#dkCaptureCard [data-qty-mode]{font-size:10px;color:#b9aecb;margin-left:5px}\n#dkCaptureCard .dk-option-recommend small{font-size:10px;overflow-wrap:anywhere}\n#dkCaptureCard [data-option-exposure]{grid-column:1/-1}\n#dkCaptureCard [data-option-exposure][data-over=true]{font-weight:700}\n#dkCaptureCard .dk-option-risk-row{grid-template-columns:minmax(0,1fr);align-items:end}#dkCaptureCard .dk-option-stop-row,#dkCaptureCard .dk-option-budget-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(64px,.72fr) minmax(0,1fr);gap:7px;align-items:end;min-width:0}#dkCaptureCard .dk-option-budget-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(60px,.65fr)}#dkCaptureCard .dk-option-stop-row label{min-width:0}#dkCaptureCard .dk-multiple-input{display:flex;align-items:center;position:relative;min-width:0}#dkCaptureCard .dk-multiple-input input{width:100%;min-width:0;text-align:center;padding-right:17px}#dkCaptureCard .dk-multiple-input span{position:absolute;right:7px;pointer-events:none;color:#c8b8dd}#dkCaptureCard .dk-stress-result input{color:#e1dfe7;background:#292730;border-color:#57545f;font-weight:700;text-align:center;cursor:default}#dkCaptureCard .dk-stress-result input[data-lotto=true]{opacity:.65}#dkCaptureCard .dk-option-stress-readout{display:flex;flex-direction:column;gap:4px;color:#c0bdc8;font-size:12px;min-width:0}#dkCaptureCard .dk-option-stress-readout output{display:flex;align-items:center;justify-content:center;min-height:40px;background:#292730;border:1px solid #57545f;border-radius:8px;color:#e1dfe7;font-size:16px;font-weight:700;text-align:center;overflow-wrap:anywhere;padding:3px 5px}#dkCaptureCard .dk-option-recommend>label{text-align:center;font-size:14px;font-weight:700}#dkCaptureCard .dk-option-recommend .dk-qty-edit{display:grid;grid-template-columns:minmax(0,1fr) minmax(70px,110px) minmax(0,1fr);gap:7px;align-items:center}#dkCaptureCard .dk-option-recommend input[name=tradeQuantity]{grid-column:2;width:100%;max-width:none;text-align:center;font-size:26px;min-height:46px}#dkCaptureCard [data-qty-auto]{grid-column:1;grid-row:1;justify-self:end}#dkCaptureCard .dk-option-recommend [data-extra-qty]{grid-column:3;grid-row:1;font-size:14px;font-weight:700;color:#d8c4ff;line-height:1.3}#dkCaptureCard [data-desk-quantity]{text-align:center}\n\n@media(max-width:340px){#dkCaptureCard .dk-option-risk-row,#dkCaptureCard .dk-option-stop-row,#dkCaptureCard .dk-option-budget-row{gap:4px}#dkCaptureCard .dk-option-risk-row label,#dkCaptureCard .dk-lotto-cell{font-size:10px}}\n";
 layout.textContent+="#dkCaptureCard .dk-capture-identity{grid-template-columns:minmax(0,1fr) minmax(0,64px) minmax(0,1.45fr)}\n#dkCaptureCard .dk-capture-identity[data-option-ticker=true]{grid-template-columns:minmax(0,1fr) minmax(0,64px) minmax(0,1.45fr) minmax(0,100px)}\n#dkCaptureCard .dk-plan-ticker{position:relative;min-width:0;display:flex;flex-direction:column;gap:4px}\n#dkCaptureCard .dk-plan-ticker[hidden],#dkCaptureCard .dk-plan-ticker [hidden],#dkCaptureCard .dk-plan-grid [data-option-plan][hidden]{display:none!important}\n#dkCaptureCard .dk-plan-ticker-toggle{width:100%;min-width:0;min-height:38px;padding:5px 4px;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n#dkCaptureCard .dk-plan-ticker-menu{position:absolute;z-index:30;top:100%;right:0;width:min(245px,76vw);padding:8px;border:1px solid #69517f;border-radius:10px;background:#21192e;box-shadow:0 8px 25px #0009}\n#dkCaptureCard .dk-plan-ticker-list{max-height:210px;overflow:auto}\n#dkCaptureCard .dk-plan-ticker-item,#dkCaptureCard .dk-plan-ticker-add{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px;margin:3px 0}\n#dkCaptureCard .dk-plan-ticker-item button,#dkCaptureCard .dk-plan-ticker-add button{min-height:36px;padding:4px 8px;font-size:12px}\n#dkCaptureCard .dk-plan-ticker-item button:first-child{text-align:left;overflow:hidden;text-overflow:ellipsis}\n#dkCaptureCard .dk-plan-ticker-item button[aria-pressed=true]{border-color:#a78bfa;background:#39235c}\n#dkCaptureCard .dk-plan-ticker-add input{min-width:0;width:100%;font-size:16px;padding:5px}\n#dkCaptureCard .dk-plan-ticker-error{color:#fecdd3;font-size:11px}\n#dkCaptureCard input[name=plannedPremiumEntry]{font-variant-numeric:tabular-nums}\n@media(max-width:550px){#dkCaptureCard .dk-capture-identity[data-option-ticker=true]{grid-template-columns:minmax(0,54px) minmax(0,1.55fr) minmax(0,.8fr);gap:5px}#dkCaptureCard .dk-capture-identity[data-option-ticker=true]>label:first-child{grid-column:1/-1}#dkCaptureCard .dk-capture-identity:not([data-option-ticker=true]){grid-template-columns:minmax(0,1fr) minmax(0,54px) minmax(0,1.45fr)}#dkCaptureCard .dk-plan-ticker-toggle{font-size:11px;min-height:36px}}\n";
 const legacyPlan=el('small','','dk-wide dk-muted');legacyPlan.hidden=true;planHost.after(legacyPlan);
 layout.textContent+='#dkCaptureCard .dk-capture-top{grid-template-columns:minmax(0,7fr) minmax(0,3fr);align-items:end}#dkCaptureCard [data-field=entryBasis] .dk-capture-choices{grid-template-columns:repeat(4,minmax(0,1fr))}#dkCaptureCard .dk-capture-top .dk-capture-choice{white-space:normal;overflow-wrap:anywhere}#dkCaptureCard [data-field=effortAttempt] .dk-capture-choices,#dkCaptureCard [data-field=spx] .dk-capture-choices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}#dkCaptureCard [data-field=effortStatus] .dk-capture-choices{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}#dkCaptureCard [data-field=approachQuality] .dk-capture-choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}#dkCaptureCard [data-field=observedEffortSide] .dk-capture-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}#dkCaptureCard [data-field=effortAttempt] .dk-capture-choice,#dkCaptureCard [data-field=approachQuality] .dk-capture-choice{flex-direction:column;gap:2px}#dkCaptureCard [data-field=effortAttempt] .dk-capture-choice,#dkCaptureCard [data-field=effortStatus] .dk-capture-choice,#dkCaptureCard [data-field=approachQuality] .dk-capture-choice,#dkCaptureCard [data-field=spx] .dk-capture-choice{white-space:normal;min-width:0;padding:6px 3px;overflow-wrap:anywhere;font-size:12px}#dkCaptureCard [data-field=effortAttempt] .dk-choice-glyph[data-directional-glyph],#dkCaptureCard [data-field=approachQuality] .dk-choice-glyph[data-directional-glyph]{width:100%;min-width:0;max-width:88px;height:auto}#dkCaptureCard [data-field=effortAttempt] .dk-choice-glyph[data-directional-glyph] svg,#dkCaptureCard [data-field=approachQuality] .dk-choice-glyph[data-directional-glyph] svg{width:100%;height:auto;max-height:50px;transform:none;display:block}#dkCaptureCard [data-field=effortAttempt] .dk-capture-choice,#dkCaptureCard [data-field=approachQuality] .dk-capture-choice{min-height:78px;justify-content:center;gap:4px}#dkCaptureCard .dk-trade-plan{border:1px solid #4d3b66;background:#191322;border-radius:12px;padding:10px;min-width:0}#dkCaptureCard .dk-plan-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px}#dkCaptureCard .dk-plan-symbol[hidden]{display:none!important}#dkCaptureCard .dk-plan-symbol{display:flex;align-items:center;gap:5px;font-size:12px}#dkCaptureCard .dk-plan-symbol select{min-height:30px;padding:3px 6px}#dkCaptureCard .dk-plan-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}#dkCaptureCard .dk-plan-grid label{min-width:0;font-size:12px;display:flex;flex-direction:column;gap:4px}#dkCaptureCard .dk-plan-grid input,#dkCaptureCard .dk-plan-grid select{width:100%;min-width:0;min-height:40px;font-size:16px;padding:7px}#dkCaptureCard .dk-plan-grid input[aria-invalid=true]{border-color:#fb7185}#dkCaptureCard .dk-plan-grid small,#dkCaptureCard .dk-plan-summary{font-size:11px;color:#b9a9d2;margin:2px 0 0}#dkCaptureCard .dk-plan-summary:empty{display:none}@media(max-width:500px){#dkCaptureCard [data-field=effortStatus] .dk-capture-choice{font-size:10px;flex-direction:column}#dkCaptureCard [data-field=spx] .dk-capture-choices{grid-template-columns:repeat(2,minmax(0,1fr))}#dkCaptureCard [data-field=entryBasis] .dk-capture-choices{grid-template-columns:repeat(2,minmax(0,1fr))}}';
layout.textContent+=`
#dkCaptureCard .dk-capture-top{grid-template-columns:minmax(0,1fr);align-items:stretch}
#dkCaptureCard .dk-capture-top [data-field=direction] .dk-capture-choice{min-height:44px;font-size:13px}
#dkCaptureCard .dk-capture-top .dk-thesis-choices{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
#dkCaptureCard .dk-capture-top .dk-thesis-choice{min-width:0;min-height:82px;flex-direction:column;justify-content:center;gap:3px;padding:5px 3px;font-size:12px;line-height:1.17;text-align:center;white-space:normal;overflow-wrap:normal;color:#d9d0e6;background:#201b27;border-color:#40354c}
#dkCaptureCard .dk-capture-top .dk-thesis-choice[aria-pressed=true]{background:#4b286b;border-color:#c084fc;color:#fff;box-shadow:inset 0 0 0 1px #c084fc}
#dkCaptureCard .dk-thesis-choice:focus-visible{outline:2px solid #d8b4fe;outline-offset:2px}
#dkCaptureCard .dk-thesis-glyph{width:100%;max-width:82px;height:42px;display:block;flex:none}
#dkCaptureCard .dk-thesis-glyph path{fill:none;stroke-linecap:round;stroke-linejoin:round}
#dkCaptureCard .dk-thesis-guide{stroke:#9389a8;stroke-width:1.3;stroke-dasharray:4 3;opacity:.7}
#dkCaptureCard .dk-thesis-base{stroke:#a5a9b8;stroke-width:2.2}
#dkCaptureCard .dk-thesis-focus{stroke:#a78bfa;stroke-width:3.5}
#dkCaptureCard [data-field=thesis][data-direction=Long] .dk-thesis-focus{stroke:#4ade80}
#dkCaptureCard [data-field=thesis][data-direction=Short] .dk-thesis-focus{stroke:#fb7185}
@media(max-width:560px){#dkCaptureCard .dk-capture-top .dk-thesis-choices{grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}#dkCaptureCard .dk-capture-top .dk-thesis-choice{font-size:11px;min-height:80px}#dkCaptureCard .dk-thesis-choice:last-child{grid-column:2}}
#dkCaptureCard #dkTradeNoteEditor[hidden]{display:none!important}
`;
function readFields(){const fd=new FormData(form),x=Object.fromEntries(fd);const planFields=planUI.capture();Object.assign(x,readRangeInputs(),planFields);for(const k of ['plannedLossPct','stressLossMultiple'])if(!Object.hasOwn(planFields,k))delete x[k];if(draft.editRecordId||draft.retro?.tradeId){const previous=store.records.find(r=>r.id===(draft.editRecordId||draft.retro?.tradeId));if(previous){const pf=currentDetails(previous);if(pf.instrument===x.instrument&&(!pf.tradePlanSymbol||pf.tradePlanSymbol===x.tradePlanSymbol)&&JSON.stringify(C.spxSelections(pf))===JSON.stringify(C.spxSelections({spxSelections:fd.getAll('spx')})))x.confluenceIndex=pf.confluenceIndex||'SPX';}}if(draft.cloneSession)x.label=suggestLabel();if(Object.hasOwn(draft.fields||{},'notes'))x.notes=draft.fields.notes;if(Array.isArray(draft.fields?.tradeNotes))x.tradeNotes=structuredClone(draft.fields.tradeNotes);if(!x.tradeNoteDraft)delete x.tradeNoteDraft;for(const k of ['effort','effortScope','room','invalidation'])if(Object.hasOwn(draft.fields||{},k))x[k]=draft.fields[k];if(x.observedEffortSide)x.observedEffortSideSource=draft.fields?.observedEffortSideSource||'user_selected';if(Object.hasOwn(draft.fields||{},'reference'))x.reference=draft.fields.reference;x.confluence=fd.getAll('confluence');x.spxSelections=C.spxSelections({spxSelections:fd.getAll('spx')});x.spx=C.spxSummary(x);if(x.confluence.includes('GEX')){x.gexWallSymbol='SPX';x.gexWallPrice=String(x.gexWallPrice||'').trim();}else{delete x.gexWallSymbol;delete x.gexWallPrice;}x.paReferences=structuredClone(draft.fields?.paReferences||[]);if(x.pattern)x.patternAutoFields=C.patternAutoValues({...x,patternAutoFields:draft.fields?.patternAutoFields});for(const k of ['family','regimeIntent5m','legIntent1m','environment','control'])if(draft.fields?.[k])x[k]=draft.fields[k];if(draft.retro?.enabled&&draft.fields?.retrospectiveMarketState)x.retrospectiveMarketState=structuredClone(draft.fields.retrospectiveMarketState);const oldVersion=draft.fields?.decisionDefinitionsVersion,legacy=oldVersion&&oldVersion!==R.decisionDefinitions.version;const newEvidence=!!(x.effortAttempt||x.effortStatus||x.approachQuality||['Qualified retest','Developing PA','Developing 1min Candles','Confirmed Trigger'].includes(x.entryBasis)||x.tradePlanPriceSource||x.spxSelections.some(v=>v.startsWith('Analogous S/R - ')));if(legacy)x.legacyDecisionDefinitionsVersion=draft.fields?.legacyDecisionDefinitionsVersion||oldVersion;else if(draft.fields?.legacyDecisionDefinitionsVersion)x.legacyDecisionDefinitionsVersion=draft.fields.legacyDecisionDefinitionsVersion;x.decisionDefinitionsVersion=legacy&&!newEvidence?oldVersion:R.decisionDefinitions.version;return x;}
const DAILY_RANGE_KEY=K+'-daily-range-v1',RANGE_NAMES=['rangeSymbol','rangeUpper','rangeLower'];
const rangePriceUI=window.DKTradePlan.installRangePriceWheels($('dkRelevantRange'),{getSymbol:()=>$('dkRangeSymbol').value||'NQ',allowReference:()=>!draft.cloneSession&&!draft.retro?.enabled&&!draft.editRecordId&&!draft.restoredDraftContext&&!restoreInProgress});
function readRangeInputs(){return {rangeSymbol:$('dkRangeSymbol').value||'NQ',rangeUpper:$('dkRangeUpper').value.trim(),rangeLower:$('dkRangeLower').value.trim()};}
function relevantRange(f){return C.validateRelevantRange(f).range||null;}
function dailyRangeStored(){try{return JSON.parse(localStorage.getItem(DAILY_RANGE_KEY)||'null');}catch(e){return null;}}
function carryRangeForToday(){return C.dailyRangePreference(C.etDate(),dailyRangeStored(),visibleRecords());}
function rememberDailyRange(f,allowBlank=false,commitClone=false){
 if(draft.cloneSession&&!commitClone||draft.retro?.enabled||draft.editRecordId||draft.restoredDraftContext||restoreInProgress)return true;
 const v=C.validateRelevantRange(f);if(!v.ok||(!v.range&&!allowBlank))return true;
 const fields=v.range?{rangeSymbol:v.range.symbol,rangeUpper:String(v.range.upper),rangeLower:String(v.range.lower)}:{rangeSymbol:f.rangeSymbol||'NQ',rangeUpper:'',rangeLower:''},day=C.etDate(),old=dailyRangeStored();
 if(old?.day===day&&RANGE_NAMES.every(k=>old.fields?.[k]===fields[k]))return true;
 try{localStorage.setItem(DAILY_RANGE_KEY,JSON.stringify({day,at:Date.now(),fields}));return true;}catch(e){$('dkRangeCarryStatus').hidden=false;tell('dkRangeCarryStatus','Range saved in draft only; daily preference storage unavailable.');return false;}
}
function setRangeInputs(fields){
 const p=$('dkRangeSymbol'),symbol=C.underlyingSymbol(fields?.rangeSymbol)||'NQ';if(!Array.from(p.options).some(o=>o.value===symbol)){const o=el('option',symbol);o.value=symbol;p.append(o);}
 p.value=symbol;$('dkRangeUpper').value=fields?.rangeUpper??'';$('dkRangeLower').value=fields?.rangeLower??'';
 updateRangeSummary();
}
function updateRangeSummary(){const f=readRangeInputs(),v=C.validateRelevantRange(f),p=$('dkRangeCarryStatus');$('dkRangeSummary').title='UB – LB. Valid range carries forward today (ET).';const historical=!!(draft.cloneSession||draft.retro?.enabled||draft.editRecordId),message=v.swapped?'Bounds reversed — automatically reordered on save.':historical?'This trade only; live daily range unchanged.':'';p.hidden=!message;tell('dkRangeCarryStatus',message);}
function staleRangeOnlyDraft(){const fields={...draft.fields};for(const k of RANGE_NAMES)delete fields[k];return !!(draft.rangeDay&&draft.rangeDay!==C.etDate()&&!meaningfulCapture({...draft,fields}));}
function applyRangeOnLoad(){
 if(staleRangeOnlyDraft()){const carry=carryRangeForToday();draft={...draft,fields:{...draft.fields,...carry},rangeExplicit:false,rangeInherited:true,rangeDay:C.etDate()};setRangeInputs(carry);return;}
 if(draft.retro?.enabled||draft.editRecordId||draft.plan||draft.rangeExplicit||(!draft.rangeInherited&&(String(draft.fields?.rangeUpper??'').trim()||String(draft.fields?.rangeLower??'').trim()))){setRangeInputs(draft.fields||{});return;}
 if(draft.rangeInherited&&meaningfulCapture(draft)&&draft.fields&&Object.hasOwn(draft.fields,'rangeUpper')&&Object.hasOwn(draft.fields,'rangeLower')){setRangeInputs(draft.fields);return;}
 setRangeInputs(carryRangeForToday());draft.rangeInherited=true;draft.rangeDay=C.etDate();
}
function refreshIdleRange(){if((!meaningfulCapture(draft)||staleRangeOnlyDraft())&&!RANGE_NAMES.includes(document.activeElement?.name)){applyRangeOnLoad();}}
function clearRangeFeedback(){const p=$('dkRangeFeedback');p.hidden=true;p.textContent='';for(const name of RANGE_NAMES)form.elements.namedItem(name)?.removeAttribute('aria-invalid');}
function checkRangeForCapture(f,action='save'){
 clearRangeFeedback();const result=C.validateRelevantRange(f);if(result.ok)return true;
 const p=$('dkRangeFeedback');p.hidden=false;p.textContent=result.message;const input=form.elements.namedItem(result.field);input?.setAttribute('aria-invalid','true');tell('dkJStatus','Relevant range: '+result.message);
 if(confirm(result.message+'\n\nThe range is optional. '+(action==='freeze'?'Freeze the plan':'Save the journal record')+' anyway? Your entered values will be retained as unverified.'))return true;
 input?.focus();return false;
}
function capturedRangeFields(f){const result=C.validateRelevantRange(f);if(!result.ok)return {...f,rangeValidationWarning:result.message};const fields=C.normalizeRelevantRange(f);if(result.swapped)fields.rangeAutoCorrection={enteredUpper:f.rangeUpper,enteredLower:f.rangeLower,reason:'Upper and lower bounds automatically reordered on save'};return fields;}
function rangeSaveNote(f){return f?.rangeAutoCorrection?'Range corrected: UB '+f.rangeUpper+' · LB '+f.rangeLower:f?.rangeValidationWarning?'Range saved as unverified':'';}
function savedTimeText(at){return 'Saved at '+C.etInput(at).slice(11,19)+' ET';}
$('dkClearRange').onclick=()=>{const f=readRangeInputs();setRangeInputs({...f,rangeUpper:'',rangeLower:''});draft.rangeExplicit=true;draft.rangeInherited=false;draft.rangeDay=C.etDate();draft.fields=readFields();clearRangeFeedback();rememberDailyRange(draft.fields,true);saveDraft();refreshGate();};
const captureReceipt=el('div');captureReceipt.id='dkCaptureReceipt';captureReceipt.hidden=true;captureReceipt.dataset.tone='success';captureReceipt.innerHTML='<span id="dkCaptureReceiptIcon" aria-hidden="true" style="font-size:23px;font-weight:800">✓</span><div role="status" aria-live="polite" aria-atomic="true"><strong id="dkCaptureReceiptTitle"></strong><small id="dkCaptureReceiptText"></small></div><button type="button" aria-label="Dismiss confirmation">×</button>';document.body.append(captureReceipt);
const CAPTURE_CONFIRMATION_MS=3000;
 layout.textContent+='#dkCaptureReceipt,#dkEditSavedBanner,.dk-review-saved{transition:opacity .24s ease}#dkCaptureReceipt.dk-fading,#dkEditSavedBanner.dk-fading,.dk-review-saved.dk-fading{opacity:0}.dk-review-saved{color:#86efac}@media(min-width:768px) and (pointer:fine){html.dk-replay-active #dkReplayWorkspace{scroll-snap-stop:normal}}#dkRecords .dk-record-detail-body[hidden]{display:none!important}.dk-record-title{display:flex;align-items:center;gap:6px}.dk-record-title button{min-width:32px;padding:4px 8px}#dkRecords .dk-journal-actions{flex-wrap:wrap}#dkOrderReviewDialog textarea{width:100%;box-sizing:border-box}';
let receiptTimer,receiptFadeTimer,receiptPaintFrame=0;function hideCaptureReceipt(){clearTimeout(receiptTimer);clearTimeout(receiptFadeTimer);cancelAnimationFrame(receiptPaintFrame);receiptPaintFrame=0;receiptTimer=null;captureReceipt.hidden=true;captureReceipt.classList.remove('dk-fading');}function fadeCaptureReceipt(){captureReceipt.classList.add('dk-fading');receiptFadeTimer=setTimeout(hideCaptureReceipt,240);}captureReceipt.querySelector('button').onclick=hideCaptureReceipt;
function showCaptureReceipt(title,detail,tone='success'){clearTimeout(receiptTimer);clearTimeout(receiptFadeTimer);cancelAnimationFrame(receiptPaintFrame);receiptPaintFrame=0;captureReceipt.classList.remove('dk-fading');captureReceipt.dataset.tone=tone;tell('dkCaptureReceiptIcon',tone==='warning'?'!':'✓');captureReceipt.hidden=false;tell('dkCaptureReceiptTitle',title);tell('dkCaptureReceiptText',detail);if(tone==='success')receiptTimer=setTimeout(fadeCaptureReceipt,CAPTURE_CONFIRMATION_MS);else if(tone==='opportunity'){// Start the full visible interval only after a painted frame.
 receiptPaintFrame=requestAnimationFrame(()=>{receiptPaintFrame=requestAnimationFrame(()=>{receiptPaintFrame=0;receiptTimer=setTimeout(fadeCaptureReceipt,CAPTURE_CONFIRMATION_MS);});});}}
function receiptForRecord(r,savedAt){
 const label=r.fields.label||'Unknown',past=r.status==='live'&&r.retrospective,linked=r.status==='live'&&!!r.riskDeskEntry;
 const title=past?'Past trade '+label+' saved':linked?'Trade '+label+' journal saved':r.status==='live'?'Trade '+label+' submitted successfully':({missed:'Missed trade',unfilled:'Not filled',cancelled:'Cancelled trade'}[r.status]||'Record')+' '+label+' saved';
 return {title,savedAt,tone:['missed','unfilled','cancelled'].includes(r.status)?'opportunity':'success',mark:past||linked?'Journal saved':r.status==='live'?'Trade submitted':'Record saved',detail:[r.fields.direction,C.accountLabel(r.fields.account||''),rangeSaveNote(r.fields),'Saved on this device',linked?'Desk acknowledgement shown on trade record':past&&r.brokerMatch?'Broker-linked journal · existing execution retained':past?'Historical journal · actual entry time retained':''].filter(Boolean).join(' · ')};
}
function gexWallValid(f){if(!f.confluence?.includes('GEX')||!f.gexWallPrice)return true;return /^\d+(?:\.\d+)?$/.test(f.gexWallPrice)&&Number.isFinite(Number(f.gexWallPrice))&&Number(f.gexWallPrice)>0;}
function gexWallLabel(f){return f?.confluence?.includes('GEX')&&f.gexWallPrice&&gexWallValid(f)?(f.gexWallSymbol||'SPX')+' '+f.gexWallPrice:null;}
const accountRiskStatus=el('div',undefined,'dk-wide dk-record');accountRiskStatus.id='dkLinkedRiskStatus';accountRiskStatus.setAttribute('role','status');formIdentity().after(accountRiskStatus);
 if(ACCOUNT_PREVIEW_ONLY){const banner=el('p','V29 ACCOUNT PREVIEW · local test data only. Cloud sync and live Risk Desk connection are disabled. Do not use for actual trading.','dk-record');banner.style.cssText='border-color:#b88636;color:#facc15';document.querySelector('main.app')?.before(banner);}
 function instrumentMemoryKey(){return K+'-order-instrument-'+(localStorage.getItem('dk-trade-lab-owner-v1')||'local');}
 function rememberedInstrument(){try{const v=localStorage.getItem(instrumentMemoryKey());return ['Futures','0DTE','Options'].includes(v)?v:'Futures';}catch{return 'Futures';}}
 function rememberInstrument(mode){if(['Futures','0DTE','Options'].includes(mode))try{localStorage.setItem(instrumentMemoryKey(),mode);}catch{}}
 function accountMemoryKey(mode){return K+'-account-choice-'+(localStorage.getItem('dk-trade-lab-owner-v1')||'local')+'-'+mode;}
 function historicalAccountContext(){return !!(draft.editRecordId||draft.retro?.tradeId);}
 function syncAccountMode({choose=false}={}){
  const list=accounts(),capture=$('dkCaptureAccount'),mode=form.elements.namedItem('instrument').value||'Futures',historical=historicalAccountContext();
  for(const option of capture.options){const a=list.find(x=>x.key===option.value);option.disabled=!!option.value&&!historical&&!C.compatibleTradingAccount(a,mode);}
  if(!historical&&choose){capture.value=C.chooseTypedAccount(list,mode,capture.value,localStorage.getItem(accountMemoryKey(mode))||'');}
  const current=list.find(x=>x.key===capture.value),ok=C.compatibleTradingAccount(current,mode);
  accountRiskStatus.hidden=mode!=='0DTE';
  if(!ok||ACCOUNT_PREVIEW_ONLY){accountRiskStatus.textContent=!ok?'Choose a compatible Options account.':current.label+' - Risk Desk not connected.';accountRiskStatus.style.color='#facc15';}else{riskUI?.render();void riskUI?.refresh();}
  if(!historical&&capture.value&&ok&&choose)localStorage.setItem(accountMemoryKey(mode),capture.value);
 }
if(window.DKRiskBridgeView)riskUI=window.DKRiskBridgeView.mount({
 enabled:()=>!ACCOUNT_PREVIEW_ONLY,owner:()=>localStorage.getItem('dk-trade-lab-owner-v1'),records:()=>store.records,imports:()=>store.brokerImports||[],
 archived:id=>C.isRemoved(id,store.visibility),wasArchived:id=>(store.visibility||[]).some(e=>e.recordId===id&&e.removed===true),archive:id=>changeRemoved(id,true),currentDetails:r=>currentDetails(r),detailConflict:r=>detailHeads(r).length>1,executionProtected:r=>brokerArchiveProtection(r),
 newRevisionId:()=>uid(),saveCorrection:(id,note)=>{
  const r=store.records.find(x=>x.id===id);
  if(!r||C.isRemoved(id,store.visibility)||window.DKRiskBridge.resolveLinkedSource([r]).revisionId!==note.parentRevisionId)throw Error('Trade changed on this device; reopen the current record.');
  const next={...r,notes:[...(r.notes||[]),note]};
  window.DKRiskBridge.resolveLinkedSource([next]);
  if(!persist({...store,records:store.records.map(x=>x.id===id?next:x)}))return null;
  refreshRecords();return store.records.find(x=>x.id===id);
 },
 account:()=>$('dkCaptureAccount').value,instrument:()=>form.elements.namedItem('instrument').value,statusBox:accountRiskStatus,visible:()=>!accountRiskStatus.closest('[hidden]'),paint:()=>planUI.paint(),
 onReceipt:(r,response)=>showCaptureReceipt(response.status==='accepted'?'Trade received by Risk Desk':'Trade retained - Risk Desk review',response.warnings?.join(' / ')||response.receipt?.reason||'Original journal record preserved.',response.status==='accepted'?'success':'warning'),
 onImport:(imp,report)=>tell('dkBrokerStatus',report.status==='verified'?'Risk Desk reconciliation verified - '+report.matched+' matched, '+report.added+' added, '+report.duplicates+' duplicate executions skipped.':'Risk Desk review required - '+report.pending+' pending. Original export retained.'),
 onError:(r,e)=>showCaptureReceipt('Trade saved - Risk Desk not confirmed',e.message+' / retry the same record.','warning')
 });
 function accounts(){return C.typedTradingAccounts(store.accounts||[],store.brokerImports||[]);}
function refreshAccounts(){
 const a=accounts(),capture=$('dkCaptureAccount'),old=capture.value;opt(capture,[{label:'Choose account',value:''},...a.map(x=>({label:x.label+' · '+(x.accountType||'Unclassified'),value:x.key}))]);
 capture.value=a.some(x=>x.key===old)?old:'';
 if(historicalAccountContext()&&draft.fields?.account&&!a.some(x=>x.key===draft.fields.account)){const legacy=el('option',draft.fields.account+' (historical)');legacy.value=draft.fields.account;capture.append(legacy);capture.value=legacy.value;}
 syncAccountMode();
 if($('dkBrokerAccount')){const b=$('dkBrokerAccount'),prev=b.value||C.accountKey(localStorage.getItem('dk-broker-account-label'));opt(b,a.map(x=>({label:x.label,value:x.key})));b.value=a.some(x=>x.key===prev)?prev:'Main';updateBrokerAccount();}
 const rows=a.map(x=>{const card=el('div',undefined,'dk-record'),label=el('label',x.label+' · '+x.broker),select=el('select');opt(select,[{label:'Unclassified — choose type',value:''},'Futures','Options']);select.value=x.accountType||'';select.setAttribute('aria-label','Account type for '+x.label);select.onchange=()=>{const type=select.value;if(!['Futures','Options'].includes(type)){select.value=x.accountType||'';return;}if(type===x.accountType)return;if(!persist({...store,accounts:[...(store.accounts||[]),{id:uid(),key:x.key,label:x.label,broker:x.broker,accountType:type,recordedAt:Date.now()}]})){select.value=x.accountType||'';return;}refreshAccounts();tell('dkAccountStatus','Account type updated. Original trades unchanged.');};label.append(select);card.append(label);riskUI?.linkControl(card,x);return card;});
 $('dkAccountList').replaceChildren(...rows);
}
function defaultAccount(){const mode=draft.fields?.instrument||'Futures';const last=localStorage.getItem(accountMemoryKey(mode))||C.accountKey(localStorage.getItem('dk-capture-account'));return C.chooseTypedAccount(accounts(),mode,'',last)||(mode==='Futures'&&C.compatibleTradingAccount(accounts().find(x=>x.key==='Main'),mode)?'Main':'');}
$('dkAccountAdd').onclick=()=>{const label=$('dkNewAccount').value.trim(),broker=$('dkNewBroker').value,key=C.accountKey(label),accountType=$('dkNewAccountType').value;if(!label||accounts().some(x=>x.key.toLowerCase()===key.toLowerCase()))return tell('dkAccountStatus','Enter a new, unique account name.');if(!['Futures','Options'].includes(accountType))return tell('dkAccountStatus','Choose Futures or Options.');if(persist({...store,accounts:[...(store.accounts||[]),{id:uid(),key,label,broker,accountType,recordedAt:Date.now()}]})){$('dkNewAccount').value='';$('dkNewAccountType').value='';refreshAccounts();tell('dkAccountStatus','Account added.');}};
function loadDraft(){clearRangeFeedback();const savedTicker=C.underlyingSymbol(draft.fields?.rangeSymbol),rangePick=$('dkRangeSymbol');if(savedTicker&&!Array.from(rangePick.options).some(o=>o.value===savedTicker)){const o=el('option',savedTicker);o.value=savedTicker;rangePick.append(o);}for(const name of ['thesis','expectedMove','entryBasis','pattern']){const select=Array.from(form.elements).find(e=>e.name===name),saved=draft.fields?.[name];for(const o of [...select.options])if(o.dataset.legacy==='true')o.remove();if(saved&&![...select.options].some(o=>o.value===saved)){const o=el('option',saved+' (legacy)');o.value=saved;o.dataset.legacy='true';select.append(o);}}const labelPick=$('dkTradeLabel'),savedLabel=draft.fields?.label;if(savedLabel&&!Array.from(labelPick.options).some(o=>o.value===savedLabel)){const option=el('option',savedLabel);option.value=savedLabel;labelPick.append(option);}for(const e of form.elements){if(!e.name||RANGE_NAMES.includes(e.name))continue;if(e.name==='spx'&&e.multiple){const saved=C.spxSelections(draft.fields);for(const o of [...e.options])if(o.dataset.legacy==='true')o.remove();for(const v of saved)if(!Array.from(e.options).some(o=>o.value===v)){const o=el('option',v+' (legacy)');o.value=v;o.dataset.legacy='true';e.append(o);}for(const o of e.options)o.selected=saved.includes(o.value);continue;}if(e.type==='checkbox')e.checked=!!draft.fields?.confluence?.includes(e.value);else e.value=draft.fields?.[e.name]||(e.name==='label'?suggestLabel():e.name==='instrument'?rememberedInstrument():e.name==='account'?defaultAccount():e.name==='rangeSymbol'?'NQ':'');}syncAccountMode({choose:!draft.fields?.account&&!historicalAccountContext()});planUI.load(draft.fields||{},{usePreference:!draft.cloneSession&&!draft.retro?.enabled&&!draft.editRecordId&&!draft.restoredDraftContext&&(!draft.fields?.decisionDefinitionsVersion||draft.fields.decisionDefinitionsVersion===R.decisionDefinitions.version)});const legacyParts=['effort','effortScope','room','invalidation'].filter(k=>draft.fields?.[k]).map(k=>k+': '+draft.fields[k]);legacyPlan.hidden=!legacyParts.length;legacyPlan.textContent=legacyParts.length?'Original legacy fields preserved: '+legacyParts.join(' · '):'';applyRangeOnLoad();$('dkFreeze').disabled=!!draft.retro?.enabled;showRefs();updateRetroUI();refreshCaptureTitle();syncCaptureButtons();renderCaptureNotes();}
// Only a successfully inserted voice transcript arms this capture's idle timer.
const voiceInput=$('dkTradeNoteDraft'),voiceStatus=$('dkTradeNoteStatus');
let voiceCapture=null,voiceTimer,composingNote=false;
function cancelVoiceNote(){
 clearTimeout(voiceTimer);
 voiceCapture=null;
}
function scheduleVoiceNote(){
 if(!voiceCapture)return;
 clearTimeout(voiceTimer);
 if(composingNote)return;
 const value=voiceInput.value;
 if(!value.trim()||voiceCapture!==draft.handoffId)return cancelVoiceNote();
 voiceStatus.textContent='';
 voiceTimer=setTimeout(()=>{
  const same=voiceCapture===draft.handoffId&&voiceInput.isConnected&&voiceInput.value===value;
  cancelVoiceNote();
  if(same&&!$('dkClearTradeNotesDialog')?.open&&!window.DKTradeLabDictation?.isBusy(voiceInput))submitCaptureNote();
 },5000);
}
voiceInput.addEventListener('dk-voice-start',cancelVoiceNote);
voiceInput.addEventListener('dk-voice-added',()=>{
 if(draft.editRecordId)return;
 voiceCapture=voiceInput.dataset.dkTradeNoteCapture;
 scheduleVoiceNote();
});
voiceInput.addEventListener('input',scheduleVoiceNote);
voiceInput.addEventListener('compositionstart',()=>{composingNote=true;clearTimeout(voiceTimer);});
voiceInput.addEventListener('compositionend',()=>{composingNote=false;scheduleVoiceNote();});
window.addEventListener('pagehide',cancelVoiceNote);
function renderCaptureNotes(){
 cancelVoiceNote();
 tell('dkTradeNoteStatus','');
 const input=$('dkTradeNoteDraft'),legacy=$('dkTradeLegacyNotes'),feed=$('dkTradeNoteFeed');
 input.dataset.dkTradeNoteCapture=draft.handoffId||(draft.handoffId=uid());window.DKTradeLabDictation?.refreshRecovery?.(input);
 legacy.replaceChildren();const text=draft.fields?.notes;
 if(typeof text==='string'&&text.trim())addTradeNoteBlock(legacy,'Previously entered notes',text,'Legacy text retained exactly; individual submission times unknown.');
 feed.replaceChildren();
 for(const n of draft.editRecordId?C.tradeNarrationTimeline(editTarget()):C.tradeNarrationNotes(draft.fields)){const item=el('div',undefined,'dk-record');item.append(el('small',C.etInput(n.at).replace('T',' ')+' ET'+(!draft.editRecordId&&n.captureId!==draft.handoffId?' · from earlier capture':''),'dk-muted'),el('p',n.text,'dk-journal-note-text'));feed.append(item);}
 if(!feed.children.length&&!legacy.children.length)feed.append(el('p','No submitted notes yet.','dk-muted'));
}
function submitCaptureNote(){
 cancelVoiceNote();
 if(draft.editRecordId)return;
 const input=$('dkTradeNoteDraft'),status=$('dkTradeNoteStatus');
 try{
  if(window.DKTradeLabDictation?.isBusy(input))throw Error('Finish dictating before submitting.');
  const at=Date.now(),captureId=draft.handoffId||uid(),fields=readFields();
  const n=C.makeTradeNarration(input.value,at,uid(),captureId,draft.editRecordId?'journal_revision':'capture',!!(draft.retro?.enabled||draft.editRecordId));
  if(draft.editRecordId)n.recordIdAtNote=draft.editRecordId;
  const previous=draft;delete fields.tradeNoteDraft;fields.tradeNotes=[...(fields.tradeNotes||[]),n];
  draft={...draft,handoffId:captureId,fields};
  if(!saveDraft()){draft=previous;throw Error('Note could not be saved. Your text is retained.');}
  input.value='';renderCaptureNotes();refreshGate();status.textContent='✓ Note submitted';
 }catch(e){status.textContent=e.message||String(e);}
}
$('dkTradeNoteSubmit').onclick=submitCaptureNote;
// Clear only editable capture notes. Checkpoint the original before changing any note field.
function confirmClearCaptureNotes(){
 if(draft.editRecordId)return;
 const input=$('dkTradeNoteDraft'),status=$('dkTradeNoteStatus');
 if(window.DKTradeLabDictation?.isBusy(input))return tell('dkTradeNoteStatus','Finish dictating before clearing trade notes.');
 if($('dkClearTradeNotesDialog'))return;
 const fields=readFields();
 if(!String(fields.notes||'').trim()&&!C.tradeNarrationNotes(fields).length&&!input.value.trim())return tell('dkTradeNoteStatus','No current trade notes to clear.');
 const captureId=draft.handoffId;
 const d=el('dialog',undefined,'dk-modal');d.id='dkClearTradeNotesDialog';d.setAttribute('aria-labelledby','dkClearTradeNotesTitle');d.setAttribute('aria-describedby','dkClearTradeNotesDescription');
 const title=el('h3','Clear trade notes?');title.id='dkClearTradeNotesTitle';
 const description=el('p','Clear the submitted notes and unfinished text from this trade form? Your setup, prices, risk, frozen plan and saved trade history will stay unchanged.');description.id='dkClearTradeNotesDescription';
 const detail=el('p','The previous notes are retained in Saved capture drafts. Recovered voice transcripts remain separate.','dk-muted');
 const feedback=el('p',undefined,'dk-status');feedback.id='dkClearTradeNotesFeedback';feedback.setAttribute('role','status');
 const actions=el('div',undefined,'dk-actions'),cancel=el('button','Cancel'),yes=el('button','Clear notes','dk-primary');cancel.type=yes.type='button';cancel.id='dkClearTradeNotesNo';yes.id='dkClearTradeNotesYes';cancel.autofocus=true;actions.append(cancel,yes);d.append(title,description,detail,feedback,actions);document.body.append(d);
 d.style.width='min(420px,calc(100% - 24px))';d.addEventListener('close',()=>{d.remove();scheduleVoiceNote();},{once:true});cancel.onclick=()=>d.close();
 let outside=false;const isOutside=e=>{const b=d.getBoundingClientRect();return e.target===d&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom);};
 d.addEventListener('pointerdown',e=>{outside=isOutside(e);});d.addEventListener('click',e=>{if(outside&&isOutside(e))d.close();outside=false;});
 yes.onclick=()=>{
  if(!d.open||draft.handoffId!==captureId){feedback.textContent='The active capture changed. Close and reopen this confirmation.';return;}
  if(window.DKTradeLabDictation?.isBusy(input)){feedback.textContent='Finish dictating before clearing.';return;}
  draft.fields=readFields();
  if(!saveDraft()||!checkpointDraft(draft,'before_clear_trade_notes')){feedback.textContent='Could not retain the previous notes. Nothing was cleared.';return;}
  const previous=draft,nextFields={...previous.fields};delete nextFields.notes;delete nextFields.tradeNotes;delete nextFields.tradeNoteDraft;
  draft={...previous,fields:nextFields};
  if(!saveDraft()){draft=previous;feedback.textContent='Could not save the cleared notes. Original notes are retained.';return;}
  input.value='';renderCaptureNotes();refreshGate();status.textContent='Trade notes cleared. Other trade details unchanged.';d.close();
 };
 clearTimeout(voiceTimer);d.showModal();cancel.focus({preventScroll:true});
}
$('dkTradeNoteClear').onclick=confirmClearCaptureNotes;
function captureDay(){return draft.retro?.enabled&&draft.retro.time?draft.retro.time.slice(0,10):C.etDate();}
function suggestLabel(){if(draft.cloneSession)return C.nextCloneLabel(store.records,captureDay(),'live');return C.dailyTradeLabel(visibleRecords(),captureDay());}
function detailsRevisions(r){return (r?.notes||[]).filter(n=>n.kind==='journal_details_revision'&&n.fields&&typeof n.fields==='object').sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));}
function latestDetails(r){return detailsRevisions(r).at(-1)||null;}
function detailHeads(r){const rows=detailsRevisions(r),parents=new Set(rows.flatMap(x=>x.parents||[]));return rows.filter(x=>!parents.has(x.id));}
function currentDetails(r){return latestDetails(r)?.fields||r?.fields||{};}
function editTarget(){return draft.editRecordId?store.records.find(r=>r.id===draft.editRecordId):null;}
 // Historical corrections are journal revisions, never new observations or trades.
 function correctedMarketState(r){
  const original=R.retrospectiveStateValue(r?.fields),latest=latestDetails(r),revised=R.retrospectiveStateValue(latest?.fields);
  return revised&&JSON.stringify(revised)!==JSON.stringify(original)?revised:null;
 }
 function savedMarketStateSeed(r,fields=currentDetails(r)){
  const t=R.thesis(r),state=R.retrospectiveStateValue(fields)?.state||t?.market?.state||t?.retrospectiveMarketState?.state||{};
  return R.makeRetrospectiveState(state,cutoffOf(r),0).state;
 }
 function historicalStateSummary(state){
  return appendStateValues(el('p',undefined,'dk-retro-saved'),R.retrospectiveStateRows(state).map(s=>({text:s.label+': '+(s.value??'Not set'),value:s.value})));
 }
 function savedStateButton(r,options={}){
  const b=el('button','Edit Market State','dk-capture-choice');b.type='button';b.dataset.editMarketState=r.id;if(options.draftOnly)b.id='dkEditHistoricalState';b.onclick=()=>openSavedMarketState(r.id,options);return b;
 }
 function openSavedMarketState(id,{draftOnly=false,afterSave=null}={}){
  if($('dkSavedStateDialog'))return;
  if(!saveDailyNote()||!draftTextBuffer.flush()||!flushReviewTextBuffers())return;
  const r=visibleRecords().find(x=>x.id===id);
  if(!r||r.rawBroker)return;
  if(draftOnly?draft.editRecordId!==id:draft.editRecordId===id){showCaptureReceipt('Finish the active trade edit first','Save or cancel the active edit before changing this record.','warning');return;}
  const handoff=draft.handoffId,headKey=()=>JSON.stringify(detailHeads(visibleRecords().find(x=>x.id===id)).map(n=>n.id).sort()),heads=headKey();
  const fields=draftOnly?draft.fields:currentDetails(r),seed=savedMarketStateSeed(r,fields),state={...seed};
  const d=el('dialog',undefined,'dk-modal');d.id='dkSavedStateDialog';d.setAttribute('aria-labelledby','dkSavedStateTitle');
  const title=el('h3','Edit Market State');title.id='dkSavedStateTitle';
  const caption=el('p','Trade '+(fields?.label||r.fields?.label||'')+' · '+r.calendarDate+' ET','dk-muted');
  const help=el('p',draftOnly?'Changes apply to this trade only when you save the journal edit.':'Correct this trade’s saved state only. Original observations, fills, notes and risk remain unchanged.','dk-muted');
  const grid=el('div',undefined,'dk-saved-state-grid'),status=el('p',undefined,'dk-status');status.setAttribute('role','status');
  const actions=el('div',undefined,'dk-actions'),cancel=el('button','Cancel'),save=el('button',draftOnly?'Apply changes':'Save Market State','dk-primary');cancel.type=save.type='button';save.id='dkSaveHistoricalState';cancel.id='dkCancelHistoricalState';actions.append(cancel,save);
  const labels={htf:'65m HTF',regime:'5m Regime',leg:'1m Leg',lean:'Lean',pressure:'Pressure',noTrade:'Trading filter'};
  function signature(s){return JSON.stringify(Object.entries(R.retrospectiveStateChoices).map(([key])=>[key,s[key]??null]));}
  function render(){
   grid.replaceChildren(...Object.entries(R.retrospectiveStateChoices).map(([field,values])=>{
    const row=el('div',undefined,'dk-saved-state-row'),group=el('div',undefined,'dk-saved-state-options');group.setAttribute('role','group');group.setAttribute('aria-label',labels[field]);row.append(el('small',labels[field]));
    for(const v of values){
     const b=el('button',field==='noTrade'?(v?'NO TRADE':'CHOP'):v==='TrendBull'?'Trend ↑':v==='TrendBear'?'Trend ↓':String(v),'dk-capture-choice');b.type='button';b.dataset.stateField=field;b.dataset.stateValue=String(v);b.dataset.tone=field==='noTrade'?(v?'bad':'neutral'):marketStateTone(v);b.setAttribute('aria-pressed',String(state[field]===v));b.onclick=()=>{if(state[field]===v)delete state[field];else state[field]=v;for(const child of group.children)child.setAttribute('aria-pressed',String(Object.hasOwn(state,field)&&String(state[field])===child.dataset.stateValue));save.disabled=signature(state)===signature(seed);};group.append(b);
    }
    row.append(group);return row;
   }));save.disabled=signature(state)===signature(seed);
  }
  const reset=el('button','Reset selections','dk-capture-choice');reset.type='button';reset.onclick=()=>{for(const key of Object.keys(state))delete state[key];Object.assign(state,seed);render();};
  d.append(title,caption,help,grid,el('small','Tap a selected option again to leave that field unrecorded. No live Market State timer is affected.','dk-muted'),reset,status,actions);document.body.append(d);render();
  cancel.onclick=()=>d.close();d.addEventListener('close',()=>d.remove(),{once:true});
  save.onclick=()=>{
   if(save.disabled||!d.open)return;
   const current=visibleRecords().find(x=>x.id===id);
   if(!current||headKey()!==heads||(draftOnly&&(draft.editRecordId!==id||draft.handoffId!==handoff))){status.textContent='Trade or revision changed. Cancel and reopen to avoid overwriting another edit.';return;}
   const at=Date.now(),correction=R.makeRetrospectiveState(state,cutoffOf(current),at,'saved_trade_correction');
   if(draftOnly){
    const previous=draft;draft={...draft,fields:{...readFields(),retrospectiveMarketState:correction}};
    if(!saveDraft()){draft=previous;status.textContent='State not saved. Try again.';return;}
    d.close();refreshSnapshot();return;
   }
   const revision={id:uid(),kind:'journal_details_revision',at,parents:detailHeads(current).map(n=>n.id),fields:{...structuredClone(currentDetails(current)),retrospectiveMarketState:correction},text:'Market state corrected retrospectively; original observations retained.'};
   if(!persist({...store,records:store.records.map(x=>x.id===id?{...x,notes:[...(x.notes||[]),revision]}:x)})){status.textContent='Market State not saved. Try again.';return;}
   d.close();refreshRecords();if(!panels.dailyJournal.hidden)renderJournalTrades();if(!panels.replay.hidden)renderTradeThesis(selectedRecord());
   showCaptureReceipt('Market State saved','Trade '+(revision.fields.label||'')+' · Original history retained');
   afterSave?.(visibleRecords().find(x=>x.id===id));
  };
  d.showModal();
 }
 layout.textContent+=`#dkSavedStateDialog{width:min(560px,calc(100% - 20px));max-height:90dvh;overflow:auto}#dkSavedStateDialog h3{margin:0;color:#e9d5ff}#dkSavedStateDialog .dk-saved-state-grid{display:grid;gap:7px;margin:10px 0}#dkSavedStateDialog .dk-saved-state-row{display:grid;grid-template-columns:76px minmax(0,1fr);gap:6px;align-items:center}#dkSavedStateDialog .dk-saved-state-row small{font-size:12px;color:#c9bedb;font-weight:700}#dkSavedStateDialog .dk-saved-state-options{display:flex;gap:4px;min-width:0}#dkSavedStateDialog .dk-saved-state-options button{flex:1;min-width:0;min-height:42px;padding:4px 3px;font-size:11px;white-space:normal;overflow-wrap:anywhere}#dkSavedStateDialog button[aria-pressed=true][data-tone=good]{background:#163a29;border-color:#4ade80;color:#bbf7d0}#dkSavedStateDialog button[aria-pressed=true][data-tone=bad]{background:#48202e;border-color:#fb7185;color:#fecdd3}#dkSavedStateDialog button[aria-pressed=true][data-tone=amber]{background:#49351b;border-color:#fbbf24;color:#fde68a}#dkSavedStateDialog button[aria-pressed=true][data-tone=neutral]{background:#3c2c57;border-color:#a78bfa;color:#ede9fe}#dkSavedStateDialog .dk-actions{margin-top:10px}#dkSavedStateDialog .dk-actions button{min-height:44px}#dkSavedStateDialog>small{display:block;margin:7px 0;color:#c9bedb}#dkCaptureContext #dkEditHistoricalState{min-height:40px;margin-top:5px}@media(max-width:420px){#dkSavedStateDialog .dk-saved-state-row{grid-template-columns:58px minmax(0,1fr)}#dkSavedStateDialog .dk-saved-state-options button{font-size:10px;min-height:44px}}`;
 
function refreshCaptureTitle(){
 const p=$('dkTradeLabel');p.disabled=!!draft.cloneSession;if(draft.cloneSession){const next=suggestLabel();if(!Array.from(p.options).some(o=>o.value===next)){const o=el('option',next);o.value=next;p.append(o);}p.value=next;}else if(!draft.labelManual&&!draft.retro?.tradeId&&!draft.editRecordId)p.value=suggestLabel();
 const target=$('dkCaptureTitle');target.hidden=true;target.textContent='';refreshCaptureModeBanner();v258Ideas?.refresh();
}
layout.textContent+='#dkCaptureCard .dk-editing-banner[data-mode=clone]{background:#28203f;border-color:#a78bfa}#dkCaptureCard .dk-editing-banner[data-mode=clone] .dk-editing-info strong{color:#e9d5ff}#dkCaptureCard .dk-editing-banner[data-mode=clone] .dk-editing-info small{color:#cbbade}#dkCaptureCard[data-capture-mode=clone] #dkCaptureContext{position:static;box-shadow:none}.dk-journal-actions .dk-clone-record{color:#e9d5ff;border-color:#8061b4}';
function refreshCaptureModeBanner(){
 const editing=!!draft.editRecordId,cloning=!editing&&!!draft.cloneSession,restoring=!editing&&!cloning&&!!draft.restoreSession,mode=editing?'edit':cloning?'clone':restoring?'restore':'normal',banner=$('dkEditingBanner'),cancel=$('dkRetroClose'),save=$('dkModeSave');
 $('dkTradeNoteEditor').hidden=editing;
 $('dkTradeNoteDraft').readOnly=editing;
 $('dkCaptureCard').dataset.captureMode=mode;banner.dataset.mode=mode;banner.hidden=mode==='normal';cancel.hidden=mode==='normal';save.hidden=mode==='normal';
 $('dkClear').hidden=mode!=='normal';$('dkSubmit').hidden=cloning;$('dkSaveDraft').hidden=cloning;save.textContent=cloning?'Confirm Clone':'Save changes';save.disabled=false;
 if(cloning){
  const x=draft.cloneSession;tell('dkEditingRecordTitle','Clone '+x.sourceLabel+' → Trade '+suggestLabel());tell('dkEditingDescription','Adjust this new trade. Confirm Clone only after a fill.');cancel.textContent='Cancel';cancel.title='Cancel clone and restore the previous form';cancel.setAttribute('aria-label','Cancel clone');save.title='Submit this clone as a new executed trade';
 }else if(editing){
  const r=editTarget();tell('dkEditingRecordTitle','Editing Trade '+(currentDetails(r).label||draft.fields?.label||'Unknown')+' · '+(r?.calendarDate||captureDay())+' ET');
  tell('dkEditingDescription','Add post-trade observations in Review Notes.');
  cancel.textContent='✕ Cancel editing';cancel.title='Leave this edit without changing the saved trade';cancel.setAttribute('aria-label','Cancel editing saved trade');save.title='Save a revision to the existing trade';
 }else if(restoring){
  const x=draft.restoreSession,stamp=Number.isFinite(x.savedAt)?C.etInput(x.savedAt).replace('T',' ')+' ET':'unknown saved time';
  tell('dkEditingRecordTitle','Restoring Draft '+x.sourceLabel+' · '+stamp);
  tell('dkEditingDescription','New Order Entry form · Save changes keeps the draft; Submit trade logs a new trade.');
  cancel.textContent='✕ Cancel restore';cancel.title='Return to the form before restoring; original draft unchanged';cancel.setAttribute('aria-label','Cancel draft restore');save.title='Keep the loaded form as your active draft, without submitting a trade';
 }
}
function retroChoices(){const day=captureDay(),linked=new Set(visibleRecords().flatMap(r=>r.brokerMatch?.sourceIds||[]));return daySequence(day).entries.filter(e=>e.status==='unlogged'&&!e.sourceIds.some(id=>linked.has(id)));}
function setEntryTimeEditor(open){
 const input=$('dkRetroTime'),editor=$('dkEntryTimeEditor'),clock=$('dkEntryClock');
 const visible=!!open&&!input.disabled;
 editor.hidden=!visible;clock.setAttribute('aria-expanded',String(visible));$('dkEntryTimeRow').dataset.editorOpen=String(visible);
}
function compactEntryTime(time,today){
 const match=String(time||'').match(/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)(?::(\d\d))?/);
 if(!match)return '';
 const [h,t,u,period]=window.DKTradePlan.splitReferenceTime(match[2]);
 return (match[1]===today?'':match[1].slice(5).replace('-','/')+' ')+Number(h)+':'+t+u+(match[3]&&match[3]!=='00'?':'+match[3]:'')+' '+period;
}
function syncPastTimeControls(){
 const input=$('dkRetroTime'),editing=!!draft.editRecordId,linked=!!draft.retro?.tradeId,clear=$('dkClear'),cancel=$('dkRetroCancelTime'),clock=$('dkEntryClock'),value=$('dkEntryTimeValue'),row=$('dkEntryTimeRow');
 clear.textContent='Clear form';clear.title='Clear entire draft (recoverable)';clear.setAttribute('aria-label',clear.title);
 const invalid=input.getAttribute('aria-invalid')==='true'||!!input.validity?.badInput,hasTime=!!input.value||!!draft.retro?.enabled||invalid;
 cancel.hidden=true;cancel.disabled=true;
 const canEditPast=!editing||!!editTarget()?.retrospective;clock.disabled=!canEditPast;value.disabled=!canEditPast;
 row.dataset.mode=editing?'editing':invalid?'invalid':hasTime?'retro':'live';
 value.hidden=!hasTime;value.textContent=invalid?'!':compactEntryTime(input.value||draft.retro?.time,C.etDate());
 const past=!editing&&hasTime&&!invalid,sendToDesk=past&&!linked&&form.elements.namedItem('instrument').value==='0DTE'&&!ACCOUNT_PREVIEW_ONLY;
 const message=invalid?'Check the entry date/time — not saved.':editing?'Original entry time retained':past?(linked?'Broker-linked journal · existing execution retained':sendToDesk?'Past trade · submits actual fill to Swing Desk':'Past trade · actual entry time retained'):'Blank = time of submission';
 if(!editing)$('dkSubmit').textContent=draft.retro?.enabled?(linked?'Save linked journal':sendToDesk?'Submit past trade':'Save past trade'):'Submit trade';
 tell('dkEntryTimeHint',message);value.title=message;clock.title=hasTime?message:'Set optional entry time (ET); blank uses submission time';
 $('dkEntryTimeHint').dataset.visible=String(invalid||past);$('dkEntryTimeHint').dataset.tone=invalid?'error':past?'past':'normal';
 if(input.disabled)setEntryTimeEditor(false);
}
layout.textContent+=`
#dkCaptureCard #dkEntryTimeRow{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:0;border:0;background:none;min-width:0;width:fit-content;max-width:100%;justify-self:start;margin-bottom:0}
#dkCaptureCard #dkEntryClock,#dkCaptureCard #dkRetroCancelTime,#dkCaptureCard #dkEntryTimeDone{display:inline-flex;align-items:center;justify-content:center;flex:none;min-width:30px;width:30px;min-height:30px;height:30px;padding:3px;border-radius:7px;line-height:1}
#dkCaptureCard #dkEntryClock{color:#c4b5fd;--dk-entry-clock-accent:#7dd3fc;--dk-entry-clock-bg:#1b1525;min-width:42px;width:42px;min-height:42px;height:42px;padding:5px}#dkCaptureCard #dkEntryClock svg{width:28px;height:28px;flex:none}
#dkCaptureCard #dkEntryTimeValue{font-size:11px;font-variant-numeric:tabular-nums;min-height:30px;padding:3px 6px;white-space:nowrap}
#dkCaptureCard #dkRetroCancelTime{font-size:19px;color:#e9defc}
#dkCaptureCard #dkEntryTimeRow[data-mode=retro] #dkEntryClock,#dkCaptureCard #dkEntryTimeRow[data-mode=retro] #dkEntryTimeValue{color:#fcd34d;border-color:#88633a;background:#302519}
#dkCaptureCard #dkEntryTimeRow[data-mode=retro] #dkEntryClock{--dk-entry-clock-accent:#fef3c7;--dk-entry-clock-bg:#302519}
#dkCaptureCard #dkEntryTimeRow[data-mode=invalid] #dkEntryClock,#dkCaptureCard #dkEntryTimeRow[data-mode=invalid] #dkEntryTimeValue{color:#fecdd3;border-color:#fb7185}
#dkCaptureCard .dk-entry-time-control{display:flex;align-items:center;gap:5px;flex:1 1 240px;min-width:0;max-width:100%}
#dkCaptureCard #dkRetroTime{flex:1 1 auto;min-width:0;width:100%;max-width:100%;box-sizing:border-box;min-height:36px;font-size:13px;padding:4px 6px}
#dkCaptureCard #dkEntryTimeRow[data-editor-open=true]{width:100%}
#dkCaptureCard #dkPastTradeTimes[hidden]{display:none!important}
#dkCaptureCard #dkPastTradeTimes{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;align-items:end}
#dkCaptureCard #dkPastTradeTimes input{min-width:0;width:100%;font-size:12px}
#dkCaptureCard #dkEntryTimeRow[data-inline-past=true] #dkEntryClock,#dkCaptureCard #dkEntryTimeRow[data-inline-past=true] #dkEntryTimeValue{display:none!important}
@media(max-width:420px){#dkCaptureCard #dkPastTradeTimes{grid-template-columns:1fr}}
#dkCaptureCard #dkEntryTimeHint{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
#dkCaptureCard #dkEntryTimeHint[data-visible=true]{position:static;flex-basis:100%;width:auto;height:auto;overflow:visible;clip-path:none;white-space:normal;color:#fecdd3;font-size:11px}#dkCaptureCard #dkEntryTimeHint[data-tone=past]{color:#fcd34d;font-weight:650}
@media(pointer:coarse){#dkCaptureCard #dkEntryClock{min-height:44px;height:44px;min-width:44px;width:44px}#dkCaptureCard #dkRetroCancelTime,#dkCaptureCard #dkEntryTimeDone{min-height:38px;height:38px;min-width:38px;width:38px}#dkCaptureCard #dkEntryTimeValue{min-height:38px}}
`;
function updatePastTradeTimes(){
 const box=$('dkPastTradeTimes'),enabled=!!draft.retro?.enabled&&!draft.editRecordId,row=$('dkEntryTimeRow');
 box.hidden=true;row.dataset.inlinePast='false';
 if(!enabled){
  // A fresh past trade must not inherit a prior broker exit or its lock.
  $('dkPastExitTime').value='';$('dkPastExitTime').disabled=false;return;
 }
 setEntryTimeEditor(false);
 const entry=$('dkPastEntryTime'),exit=$('dkPastExitTime'),linked=draft.retro.tradeId?retroChoices().find(x=>x.tradeId===draft.retro.tradeId)?.trade:null;
 entry.value=linked&&Number.isFinite(linked.entryAt)?C.etInput(linked.entryAt):draft.retro.time||'';
 exit.value=linked&&Number.isFinite(linked.exitAt)?C.etInput(linked.exitAt):draft.retro.exitTime||'';
 entry.disabled=!!draft.retro.tradeId;exit.disabled=Number.isFinite(linked?.exitAt);entry.max=exit.max=C.etInput();exit.min=entry.value;
 $('dkPastEntryPick').textContent=compactEntryTime(entry.value,C.etDate())||'Set entry time';$('dkPastEntryPick').disabled=entry.disabled;
 $('dkPastExitPick').textContent=compactEntryTime(exit.value,C.etDate())||'Set exit time';$('dkPastExitPick').disabled=exit.disabled;
 tell('dkPastTimeHelp',linked?'Imported broker entry'+(exit.disabled?' and exit retained.':'; optional exit.'): 'Exit optional.');
}
function syncPastTradeTimes(){
 if(!draft.retro?.enabled||draft.editRecordId)return syncEntryTime();
 const entry=$('dkPastEntryTime'),exit=$('dkPastExitTime'),entryText=entry.value,exitText=exit.value;
 try{
  if(entry.validity?.badInput||exit.validity?.badInput)throw Error('Complete the date and time fields.');
  C.pastTradeTimes(entryText,exitText);
  if(!entry.disabled){$('dkRetroTime').value=entryText;if(!syncEntryTime())return false;}
  const next=exit.disabled?'':exitText;
  if((draft.retro.exitTime||'')!==next){const previous=structuredClone(draft);draft.retro={...draft.retro,exitTime:next};draft.fields=readFields();if(!saveDraft()){draft=previous;return false;}}
  $('dkPastExitTime').value=exitText;$('dkPastExitTime').min=entryText;tell('dkPastTimeHelp',exit.disabled?'Imported broker entry and exit are retained.':'User-reported times in Eastern Time. Exit is optional; leave blank if still open.');return true;
 }catch(e){tell('dkPastTimeHelp',e.message);tell('dkJStatus',e.message);return false;}
}
$('dkPastEntryTime').addEventListener('change',syncPastTradeTimes);
$('dkPastExitTime').addEventListener('change',syncPastTradeTimes);
function updateRetroUI(){
 const enabled=!!draft.retro?.enabled,editing=!!draft.editRecordId,input=$('dkRetroTime');
 input.value=draft.retro?.time||'';input.removeAttribute('aria-invalid');input.disabled=editing||!!draft.retro?.tradeId;if(!enabled||input.disabled)setEntryTimeEditor(false);
 refreshCaptureModeBanner();
 $('dkFreeze').disabled=enabled;$('dkFreeze').hidden=enabled;if(enabled)tell('dkFrozen',editing?'Changes are saved as a new journal revision. Original entry evidence remains intact.':'');
 $('dkMiss').disabled=enabled;$('dkUnfilled').disabled=enabled;$('dkCancel').disabled=enabled;$('dkSubmit').textContent=editing?'Save changes':enabled?'Save past trade':'Submit trade';syncPastTimeControls();updatePastTradeTimes();
}
function enterRetro(time,tradeId,openedSnapshot=snapshot(),override=null){
 if(!time&&!tradeId||draft.editRecordId)return false;
 let entryAt;try{entryAt=C.fromET(time);if(!Number.isFinite(entryAt)||entryAt>Date.now())throw Error('Choose a valid past trade date and time.');time=C.etInput(entryAt);}catch(e){tell('dkJStatus',e.message);return false;}
 const day=C.etDate(entryAt),linked=new Set(visibleRecords().flatMap(r=>r.brokerMatch?.sourceIds||[]));
 const e=tradeId?daySequence(day).entries.find(x=>x.tradeId===tradeId&&x.status==='unlogged'&&!x.sourceIds.some(id=>linked.has(id))):null;
 if(tradeId&&!e){tell('dkJStatus','Execution is already linked or unavailable. Use Edit journal details on the saved trade.');return false;}
 const fields=readFields();
 const previous=draft,first=!draft.retro?.enabled;
 // Keep the pre-existing live plan intact as a return target, never as past-trade evidence.
 const liveReturn=first?{plan:draft.plan?structuredClone(draft.plan):null,planHistory:structuredClone(draft.planHistory||[])}:draft.retro.liveReturn;
 if(first){if(!checkpointDraft({...draft,fields},'before_past_trade'))return false;draft={...draft,handoffId:draft.cloneSession?draft.handoffId:uid(),plan:null,planHistory:[]};}else draft={...draft};
 draft.retro={enabled:true,time,tradeId:tradeId||'',...(!first&&previous.retro?.exitTime?{exitTime:previous.retro.exitTime}:{}),...(liveReturn?{liveReturn}:{})};draft.fields=fields;
 if(e)draft.labelManual=false;
 const recalled=R.retrospectiveStateValue(fields);
 if(first&&!recalled&&!draft.restoredDraftContext&&openedSnapshot?.state)draft.fields.retrospectiveMarketState=R.makeRetrospectiveState(structuredClone(openedSnapshot.state),entryAt,openedSnapshot.at,'current_state_at_open');
 else if(recalled&&recalled.entryReferenceAt!==entryAt)draft.fields.retrospectiveMarketState=R.makeRetrospectiveState(recalled.state,entryAt,recalled.recordedAt,recalled.captureMethod==='current_state_confirmed'?'current_state_copied_unconfirmed':recalled.captureMethod);
 if(override){
  const existing=R.retrospectiveStateValue(draft.fields),method=override.changed?'custom_state_from_current':override.captureMethod||'current_state_at_open';
  draft.fields.retrospectiveMarketState=R.makeRetrospectiveState(override.state,entryAt,override.changed?Date.now():override.recordedAt??openedSnapshot.at,method==='current_state_confirmed'&&existing?.entryReferenceAt!==entryAt?'current_state_copied_unconfirmed':method);
  if(Object.hasOwn(override,'exitTime'))draft.retro.exitTime=override.exitTime||'';
 }
 if(e){draft.retro.time=C.etInput(e.trade.entryAt);draft.fields.direction=e.trade.direction;draft.fields.instrument=e.trade.instrument;draft.fields.account=C.accountKey(e.trade.accountLabel||e.trade.account);draft.fields.label=e.label;}else if(!draft.labelManual)draft.fields.label=suggestLabel();
 if(!saveDraft()){draft=previous;return false;}loadDraft();refreshSnapshot();return true;
}
function cancelPastTradeDraft(value,fields,today){
 const next={...value,fields:{...fields}};
 const liveReturn=value.retro?.liveReturn;
 delete next.retro;
 // Recalled state stays in the archived retrospective draft, never in live capture.
 delete next.fields.retrospectiveMarketState;
 if(liveReturn){next.plan=liveReturn.plan||null;next.planHistory=liveReturn.planHistory||[];}
 // Preserve the visible range, even an intentionally empty range, without changing the daily preference.
 next.rangeExplicit=true;next.rangeInherited=false;next.rangeDay=today;
 return next;
}
function leaveRetro(){
 const input=$('dkRetroTime');
 if(!draft.retro?.enabled){input.value='';input.removeAttribute('aria-invalid');setEntryTimeEditor(false);syncPastTimeControls();return true;}
 const previous=draft,editing=!!draft.editRecordId,fields=readFields();
 // A saved-record edit is not a new live trade. Cancel it without changing its saved record.
 if(!checkpointDraft({...draft,fields},editing?'cancelled_saved_edit':'cancelled_past_time'))return false;
 draft=editing?{}:cancelPastTradeDraft(draft,fields,C.etDate());
 if(!saveDraft()){draft=previous;return false;}
 loadDraft();syncPastTimeControls();refreshSnapshot();renderCaptureArchive();
 tell('dkJStatus',editing?'Editing cancelled. The saved trade is unchanged; unsaved edits are recoverable.':'Past trade time cleared. Trade details retained; '+(draft.plan?'previous frozen plan restored.':'live market state restored.')+' Recalled historical state remains in Saved capture drafts.');
 return true;
}
$('dkRetroClose').onclick=()=>draft.cloneSession?cancelTradeClone():draft.restoreSession&&!draft.editRecordId?cancelDraftRestore():leaveRetro();
$('dkModeSave').onclick=()=>draft.cloneSession?confirmTradeClone():draft.editRecordId?capture('live'):saveRestoredTemplate();
$('dkRetroCancelTime').onclick=leaveRetro;
function syncEntryTime(){
 const input=$('dkRetroTime');
 if(draft.editRecordId||draft.retro?.tradeId)return true;
 const fail=message=>{input.setAttribute('aria-invalid','true');tell('dkJStatus',message);syncPastTimeControls();return false;};
 if(input.validity?.badInput)return fail('Enter a complete valid entry date and time, or clear the time field.');
 const time=input.value;
 if(!time){if(draft.retro?.enabled&&!leaveRetro())return fail('Could not clear the past entry time. Try again before submitting.');input.removeAttribute('aria-invalid');syncPastTimeControls();return true;}
 let at;try{at=C.fromET(time);if(!Number.isFinite(at)||at>Date.now())throw Error('Choose a valid entry date and time that is not in the future.');}catch(e){return fail(e.message);}
 if(C.etInput(at)!==draft.retro?.time||!draft.retro?.enabled){if(!enterRetro(C.etInput(at),''))return fail('Entry time was not saved. Correct it or clear the field before submitting.');}
 input.removeAttribute('aria-invalid');syncPastTimeControls();return true;
}
$('dkRetroTime').addEventListener('input',()=>{if(!$('dkRetroTime').validity?.badInput)$('dkRetroTime').removeAttribute('aria-invalid');syncPastTimeControls();});
$('dkRetroTime').onchange=syncEntryTime;
// Keep the canonical inputs for submission/validation, but never open native
// date/time pickers from Order Entry. One stable modal for both manual times.
const pastTimeDialog=el('dialog',undefined,'dk-modal');pastTimeDialog.id='dkPastTimeDialog';
pastTimeDialog.setAttribute('aria-labelledby','dkPastTimeDialogTitle');
function pastClockMarkup(prefix,title){
 return '<section class="dk-past-clock" id="'+prefix+'Host"><div class="dk-past-clock-heading"><strong>'+title+'</strong></div><div id="'+prefix+'Controls"><label>Date (ET)<input id="'+prefix+'Date" type="date" aria-label="'+title+' date Eastern Time"><span data-ref-date-nav hidden><button type="button" data-ref-date-prev aria-label="Previous day">‹</button><button type="button" data-ref-date-trade>Today</button><button type="button" data-ref-date-next aria-label="Next day">›</button></span></label><input id="'+prefix+'Time" type="time" step="60" hidden><input id="'+prefix+'Seconds" type="hidden" value="00"><div data-ref-inline-time><div class="dk-ref-time-head"><strong data-ref-time-preview aria-live="polite"></strong><button type="button" data-ref-time-now>Now</button></div><div class="dk-price-wheels" data-ref-time-wheels role="group" aria-label="'+title+' hour, minute and seconds"></div><div class="dk-clock-labels"><span>Hour / minute</span><span>Sec</span></div><div class="dk-ref-period" role="group" aria-label="AM or PM"><button type="button" class="dk-capture-choice" data-ref-period="AM">AM</button><button type="button" class="dk-capture-choice" data-ref-period="PM">PM</button></div></div></div></section>';
}
pastTimeDialog.innerHTML='<div class="dk-head"><h2 id="dkPastTimeDialogTitle">Past trade</h2><button type="button" id="dkPastTimeDone" class="dk-primary" aria-label="Save time and state and close">✓</button></div><div class="dk-past-clock-grid">'+pastClockMarkup('dkPastPicker','Entry Time')+pastClockMarkup('dkPastExitPicker','Exit Time')+'</div><p class="dk-status" id="dkPastPickerStatus" role="status"></p><small class="dk-muted">Tap ✓ or outside to save time and market state.</small>';
const pastModule=el('section',undefined,'dk-past-state-module');pastModule.id='dkPastCombinedState';pastModule.innerHTML='<div class="dk-head"><strong>Override Current Market State</strong><button type="button" id="dkPastUseCurrent" class="dk-capture-choice">Use current</button></div><small class="dk-muted">Defaults to current Market State. Changes apply only to this trade.</small><div id="dkPastCombinedChoices" class="dk-past-state-rows"></div><button type="button" id="dkPastClearEntry">Use submission time instead</button>';pastTimeDialog.querySelector('#dkPastPickerStatus').before(pastModule);
panels.journal.append(pastTimeDialog);
const stillOpen=el('label',undefined,'dk-past-still-open');stillOpen.innerHTML='<input type="checkbox" id="dkPastStillOpen" checked> Still in trade';$('dkPastExitPickerHost').querySelector('.dk-past-clock-heading').append(stillOpen);
function installPastClock(prefix,title){
 return window.DKTradePlan.installReferenceTime({host:$(prefix+'Host'),date:$(prefix+'Date'),time:$(prefix+'Time'),seconds:$(prefix+'Seconds'),clockLabel:title+' ',getDay:()=>C.etDate(),getTime:()=>C.etInput().slice(11,16),getSeconds:()=>C.etInput().slice(17,19),onNow:()=>{$(prefix+'Date').value=C.etDate();}});
}
const pastPicker=installPastClock('dkPastPicker','Entry'),exitPicker=installPastClock('dkPastExitPicker','Exit');
let pastPickerSession=null;
const sameTime=el('button','Same as entry');
sameTime.type='button';sameTime.id='dkPastSameTime';$('dkPastExitPickerHost').append(sameTime);
function pickerTimestamp(prefix='dkPastPicker'){
 const sec=$(prefix+'Seconds'),raw=sec.value.trim();
 if(sec.validity?.badInput||raw!==''&&(!/^\d{1,2}$/.test(raw)||Number(raw)>59))throw Error('Seconds must be 0 to 59.');
 return $(prefix+'Date').value.trim()+'T'+$(prefix+'Time').value+':'+String(Number(raw)||0).padStart(2,'0');
}
function resetPastClock(picker,seed){picker.reset({date:seed.slice(0,10),time:seed.slice(11,16),seconds:seed.slice(17,19)||'00'});}
function updateExitClock(){
 const locked=!!pastPickerSession?.exitLocked,off=$('dkPastStillOpen').checked;
 $('dkPastExitPickerControls').inert=locked||off;
 $('dkPastExitPickerControls').style.opacity=locked||off?'.4':'';
 $('dkPastStillOpen').disabled=locked;
 sameTime.disabled=locked||off;
}
$('dkPastStillOpen').onchange=()=>{
 if(!$('dkPastStillOpen').checked&&!pastPickerSession?.exitSeeded){
  resetPastClock(exitPicker,pastPickerSession?.timeLocked?draft.retro.time:pickerTimestamp());
  pastPickerSession.exitSeeded=true;
 }
 updateExitClock();
};
sameTime.onclick=()=>{
 const p=pastPickerSession;
 if(!p||!pastTimeDialog.open||p.exitLocked||$('dkPastStillOpen').checked)return;
 try{
  const entry=p.timeLocked?draft.retro.time:pickerTimestamp();
  C.pastTradeTimes(entry,entry);
  resetPastClock(exitPicker,entry);p.exitSeeded=true;
  tell('dkPastPickerStatus','');
 }catch(e){tell('dkPastPickerStatus',e.message);}
};
function renderCombinedPastState(){
 const p=pastPickerSession;if(!p)return;const host=$('dkPastCombinedChoices');
 const captions={htf:'65m HTF',regime:'5m Regime',leg:'1m Leg',lean:'Lean',pressure:'Pressure'},labels={TrendBull:'Trend ↑',TrendBear:'Trend ↓'};
 host.replaceChildren(...Object.entries(R.retrospectiveStateChoices).filter(([k])=>k!=='noTrade').map(([k,values])=>{
  const row=el('div',undefined,'dk-past-state-row'),group=el('div',undefined,'dk-past-state-options');row.append(el('small',captions[k]));group.setAttribute('role','group');group.setAttribute('aria-label',captions[k]);
  for(const v of values){const b=el('button',labels[v]||v,'dk-capture-choice');b.type='button';b.dataset.tone=marketStateTone(v);b.dataset.stateField=k;b.dataset.stateValue=v;b.setAttribute('aria-pressed',String(p.state[k]===v));b.onclick=()=>{if(pastPickerSession!==p)return;if(p.state[k]===v)return;p.state[k]=v;p.changed=true;for(const x of group.children)x.setAttribute('aria-pressed',String(x.dataset.stateValue===v));};group.append(b);}
  row.append(group);return row;
 }));
}
function openPastTime(kind='entry'){
 if(pastTimeDialog.open||draft.editRecordId&&!editTarget()?.retrospective)return;
 if(kind==='exit'&&(!draft.retro?.enabled||$('dkPastExitTime').disabled||draft.editRecordId))return;
 const live=snapshot();if(!draftTextBuffer.flush())return;const seed=draft.retro?.time||C.etInput(live.at).slice(0,16);
 const recalled=R.retrospectiveStateValue(draft.fields),state=structuredClone(recalled?.state||live.state||{});
 if(!recalled)delete state.noTrade;
 const linked=!!draft.retro?.tradeId,editing=!!draft.editRecordId,timeLocked=linked||editing||kind==='exit';
 const exitSeed=$('dkPastExitTime').value||draft.retro?.exitTime||'',exitLocked=editing||$('dkPastExitTime').disabled;
 pastPickerSession={kind,openedSnapshot:structuredClone(live),handoffId:draft.handoffId||null,state,changed:false,captureMethod:recalled?.captureMethod||'current_state_at_open',recordedAt:recalled?.recordedAt??live.at,timeLocked,exitLocked,exitSeeded:!!exitSeed};
 tell('dkPastTimeDialogTitle',kind==='entry'?'Past trade':'Final exit time');tell('dkPastPickerStatus','');
 resetPastClock(pastPicker,seed);resetPastClock(exitPicker,exitSeed||seed);
 $('dkPastPickerControls').inert=timeLocked;$('dkPastPickerControls').style.opacity=timeLocked?'.6':'';
 $('dkPastStillOpen').checked=!exitSeed;
 $('dkPastExitPickerHost').hidden=editing;updateExitClock();
 pastModule.hidden=kind!=='entry';$('dkPastClearEntry').hidden=editing||!draft.retro?.enabled;
 renderCombinedPastState();pastTimeDialog.showModal();
}
function finishPastTime(clear=false){
 if(!pastPickerSession||!pastTimeDialog.open)return;
 const p=pastPickerSession,{kind,openedSnapshot,handoffId}=p;
 if((draft.handoffId||null)!==handoffId){tell('dkPastPickerStatus','The active draft changed. Reopen this editor.');pastPickerSession=null;pastTimeDialog.close();return;}
 try{
  const value=p.timeLocked?draft.retro.time:pickerTimestamp();
  const exitTime=p.exitLocked?(draft.retro?.exitTime||''):clear||$('dkPastStillOpen').checked?'':pickerTimestamp('dkPastExitPicker');
  if(kind==='entry'){
   if(draft.editRecordId){
    if(p.changed){const previous=draft,at=C.fromET(draft.retro.time);draft={...draft,fields:{...readFields(),retrospectiveMarketState:R.makeRetrospectiveState(p.state,at,Date.now(),'custom_state_from_current')}};if(!saveDraft()){draft=previous;throw Error('Entry state was not saved.');}}
   }else{
    C.pastTradeTimes(value,exitTime);
    if(!enterRetro(value,draft.retro?.tradeId||'',openedSnapshot,{...p,exitTime}))throw Error('Entry time and state were not saved. Your changes are still here.');
   }
  }else{
   C.pastTradeTimes(draft.retro.time,exitTime);
   if((draft.retro.exitTime||'')!==exitTime){const previous=draft;draft={...draft,fields:readFields(),retro:{...draft.retro,exitTime}};if(!saveDraft()){draft=previous;throw Error('Exit time was not saved.');}updatePastTradeTimes();}
  }
  pastPickerSession=null;pastTimeDialog.close();
 }catch(e){tell('dkPastPickerStatus',e.message||String(e));}
}
$('dkPastUseCurrent').onclick=()=>{const p=pastPickerSession;if(!p)return;p.state=structuredClone(snapshot().state||{});delete p.state.noTrade;p.changed=true;renderCombinedPastState();};
$('dkPastClearEntry').onclick=()=>{if(leaveRetro()){pastPickerSession=null;pastTimeDialog.close();}};
$('dkPastTimeDone').onclick=()=>finishPastTime();
pastTimeDialog.addEventListener('cancel',e=>{e.preventDefault();finishPastTime();});
let pastBackdropDown=false;
const outsidePast=e=>{const b=pastTimeDialog.getBoundingClientRect();return e.target===pastTimeDialog&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom);};
pastTimeDialog.addEventListener('pointerdown',e=>{pastBackdropDown=outsidePast(e);});
pastTimeDialog.addEventListener('click',e=>{if(pastBackdropDown&&outsidePast(e))finishPastTime();pastBackdropDown=false;});
function toggleEntryTimeEditor(){openPastTime('entry');}
$('dkEntryClock').onclick=toggleEntryTimeEditor;$('dkEntryTimeValue').onclick=toggleEntryTimeEditor;
$('dkPastEntryPick').onclick=()=>openPastTime('entry');$('dkPastExitPick').onclick=()=>openPastTime('exit');
$('dkEntryTimeDone').onclick=()=>{if(syncEntryTime())setEntryTimeEditor(false);};
layout.textContent+='#dkCaptureCard #dkPastTradeTimes input[hidden],:is(#dkPastTimeDialog,#dkManualTimesDialog) [hidden]{display:none!important}#dkCaptureCard #dkPastTradeTimes button{min-height:44px;width:100%;white-space:normal}:is(#dkPastTimeDialog,#dkManualTimesDialog){box-sizing:border-box;max-height:90dvh}:is(#dkPastTimeDialog,#dkManualTimesDialog) [data-ref-date-nav]{display:grid;grid-template-columns:1fr 2fr 1fr;gap:6px;margin-top:5px}:is(#dkPastTimeDialog,#dkManualTimesDialog) [data-ref-date-nav] button{min-height:42px;padding:4px}:is(#dkPastTimeDialog,#dkManualTimesDialog) .dk-ref-time-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:2px 0 5px}:is(#dkPastTimeDialog,#dkManualTimesDialog) .dk-ref-time-head strong{font-size:22px;font-variant-numeric:tabular-nums}:is(#dkPastTimeDialog,#dkManualTimesDialog) [data-ref-time-wheels]{max-width:300px;margin:auto}:is(#dkPastTimeDialog,#dkManualTimesDialog) [data-ref-time-wheels] .dk-price-digit{height:122px}:is(#dkPastTimeDialog,#dkManualTimesDialog) .dk-ref-period{display:grid;grid-template-columns:1fr 1fr;gap:6px;max-width:300px;margin:6px auto 0}:is(#dkPastTimeDialog,#dkManualTimesDialog) .dk-past-seconds{display:flex;flex-direction:row;align-items:center;justify-content:space-between}:is(#dkPastTimeDialog,#dkManualTimesDialog) .dk-past-seconds input{width:90px;min-height:38px}:is(#dkPastTimeDone,#dkManualTimesDone){min-width:48px;min-height:44px;font-size:23px}@media(max-width:420px){:is(#dkPastTimeDialog,#dkManualTimesDialog){padding:12px;width:calc(100% - 16px)}:is(#dkPastTimeDialog,#dkManualTimesDialog) .dk-form{gap:8px}}';
const CAPTURE_ARCHIVE=K+'-capture-archive-v1',CAPTURE_DEVICE=K+'-capture-device-v1';
let captureDeviceId,draftBackupTimer=null;
try{captureDeviceId=localStorage.getItem(CAPTURE_DEVICE)||uid();localStorage.setItem(CAPTURE_DEVICE,captureDeviceId);}catch(e){captureDeviceId=uid();}
function legacyCaptureArchive(){try{const x=JSON.parse(localStorage.getItem(CAPTURE_ARCHIVE)||'[]');return Array.isArray(x)?x:[];}catch(e){return [];}}
function captureDraftArchive(){const map=new Map(legacyCaptureArchive().map(x=>[x.id,x]));for(const x of store.captureDrafts||[])map.set(x.id,x);return [...map.values()];}
function meaningfulCapture(value=draft){return !!(value?.cloneSession||value?.restoreSession||value?.restoredDraftContext||value?.plan||value?.planHistory?.length||value?.retro?.enabled||value?.labelManual||Object.entries(value?.fields||{}).some(([k,v])=>!['account','label','instrument','rangeSymbol','decisionDefinitionsVersion','legacyDecisionDefinitionsVersion','tradePlanSymbol','confluenceIndex','executionStopPoints','observedEffortSideSource'].includes(k)&&!(value?.rangeInherited&&['rangeUpper','rangeLower'].includes(k))&&(Array.isArray(v)?v.length>0:typeof v==='string'&&v.trim())));}
function checkpointDraft(value=draft,reason='autosave'){
 if(!meaningfulCapture(value))return true;
 const savedMarket=C.draftSavedMarket(value,value===draft?snapshot():null),copy=structuredClone(value);
 copy.lastSavedMarket=savedMarket;
 if(!copy.handoffId)copy.handoffId=value===draft?(draft.handoffId=uid()):'legacy-'+(copy.plan?.at||copy.retro?.time||uid());
 const prior=(store.captureDrafts||[]).filter(x=>x.deviceId===captureDeviceId&&x.draftId===copy.handoffId).sort((a,b)=>a.savedAt-b.savedAt||a.id.localeCompare(b.id)).at(-1);
 const content=v=>{const {lastSavedMarket,...rest}=v||{};return JSON.stringify(rest);};
 if(reason!=='cleared_form'&&prior?.savedMarket&&content(prior.draft)===content(copy)&&C.savedMarketSignature(prior.savedMarket)===C.savedMarketSignature(savedMarket))return true;
 const now=Date.now(),entry={id:uid(),draftId:copy.handoffId,deviceId:captureDeviceId,savedAt:now,recordedAt:now,reason,draft:copy,savedMarket};
 let ok=appendHistoryEvent('captureDrafts',entry);
 if(!ok&&(reason!=='autosave'||performance.now()-lastFullFailure>30000)){
  ok=persist({...store,captureDrafts:[...(store.captureDrafts||[]),entry]});
  if(!ok&&storageIssue?.name==='QuotaExceededError')lastFullFailure=performance.now();
 }
 if(ok&&value===draft)try{draft.lastSavedMarket=savedMarket;localStorage.setItem(DRAFT,JSON.stringify(draft));}catch(e){}
 if(!ok)tell('dkJStatus','Draft backup not saved; original local draft is retained. Export history before closing.');
 if(ok)scheduleArchiveRender();return ok;
}
function archiveCaptureDraft(){return checkpointDraft(draft,'archived');}
function migrateCaptureArchive(){
 const existing=new Set((store.captureDrafts||[]).map(x=>x.id)),legacy=legacyCaptureArchive().filter(x=>x?.id&&x.draft&&!existing.has(x.id)).map(x=>({...x,deviceId:x.deviceId||captureDeviceId,draftId:x.draftId||x.draft.handoffId||'legacy-'+x.id,recordedAt:x.savedAt||Date.now(),reason:'legacy_archive'}));
 if(legacy.length)persist({...store,captureDrafts:[...(store.captureDrafts||[]),...legacy]});
}
function returnToOrderEntryTop(){window.scrollTo({top:0,left:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
function previousFormCheckpoint(){
 draft.fields=readFields();
 if(!saveDraft())return {ok:false};
 if(!meaningfulCapture(draft))return {ok:true,id:null};
 if(!checkpointDraft(draft,'before_template_restore'))return {ok:false};
 const latest=(store.captureDrafts||[]).filter(x=>x.deviceId===captureDeviceId&&x.draftId===draft.handoffId).slice().sort((a,b)=>a.savedAt-b.savedAt||String(a.id).localeCompare(String(b.id))).at(-1);
 if(!latest){tell('dkJStatus','Could not keep the previous form. Draft not restored.');return {ok:false};}
 return {ok:true,id:latest.id};
}
// A clone is an isolated, recoverable draft until explicit confirmation.
// Cancel returns to the checkpoint of the previously active form.
function openTradeClone(id){
 if(draft.cloneSession||draft.editRecordId||draft.restoreSession)return tell('dkJStatus','Finish the active clone, edit or restore first.');
 if(window.DKTradeLabDictation?.isBusy($('dkTradeNoteDraft')))return tell('dkJStatus','Finish dictating before cloning.');
 const source=visibleRecords().find(r=>r.id===id);if(!source||source.rawBroker)return tell('dkJStatus','Saved trade no longer available.');
 const oldDay=orderDate.value,returnAfterSave=entryReturnScreen(),saved=previousFormCheckpoint();if(!saved.ok)return;
 const previous=structuredClone(draft),revision=latestDetails(source);
 try{
  draft=C.cloneTradeDraft(source,currentDetails(source),{handoffId:uid(),returnCheckpointId:saved.id,label:C.nextCloneLabel(store.records,C.etDate(),'live'),revisionId:revision?.id||null});
  draft.cloneSession.previousOrderDay=oldDay;draft.returnAfterSave=returnAfterSave;
  if(!saveDraft())throw Error('Could not save the clone preview.');
 }catch(e){draft=previous;loadDraft();refreshSnapshot();tell('dkJStatus',e.message||String(e));return;}
 clearSavedJournalEdit();loadDraft();refreshSnapshot();switchOrderDay(C.etDate());show('journal');renderCaptureArchive();tell('dkJStatus','Clone loaded. Original trade unchanged. Confirm only after a fill.');returnToOrderEntryTop();
}
function cancelTradeClone(){
 const session=draft.cloneSession;if(!session)return false;
 if(window.DKTradeLabDictation?.isBusy($('dkTradeNoteDraft')))return tell('dkJStatus','Finish dictating before cancelling the clone.');
 const target=session.returnCheckpointId?captureDraftArchive().find(x=>x.id===session.returnCheckpointId):null;
 if(session.returnCheckpointId&&!target?.draft)return tell('dkJStatus','Previous form backup unavailable; clone draft retained.');
 draft.fields=readFields();if(!saveDraft()||!checkpointDraft(draft,'cancelled_clone_preview'))return false;
 const previous=structuredClone(draft);draft=target?structuredClone(target.draft):{};
 if(!saveDraft()){draft=previous;loadDraft();refreshSnapshot();return false;}
 loadDraft();refreshSnapshot();switchOrderDay(session.previousOrderDay||C.etDate());renderCaptureArchive();tell('dkJStatus','Clone cancelled. Previous form restored; no trade created.');returnToOrderEntryTop();return true;
}
function confirmTradeClone(){if(!draft.cloneSession)return false;return capture('live');}
function loadDraftTemplate(x){
 if(draft.cloneSession){tell('dkJStatus','Confirm or cancel the active clone first.');return false;}
 const saved=previousFormCheckpoint();if(!saved.ok)return false;
 const previous=structuredClone(draft),context=C.restoredDraftMarket(x,evaluationStates());
 draft=C.restoreDraftTemplate(x,context,uid(),saved.id);
 if(!saveDraft()){draft=previous;loadDraft();refreshSnapshot();return false;}
 loadDraft();refreshSnapshot();renderCaptureArchive();tell('dkJStatus','Draft inputs loaded as a new Order Entry form. No saved trade has been changed.');showCaptureReceipt('Draft loaded',C.draftMarketSourceText(context.original.source));returnToOrderEntryTop();return true;
}
function cancelDraftRestore(){
 const session=draft.restoreSession;if(!session||draft.editRecordId)return false;
 const target=session.returnCheckpointId?captureDraftArchive().find(x=>x.id===session.returnCheckpointId):null;
 if(session.returnCheckpointId&&!target?.draft){tell('dkJStatus','Previous form backup unavailable. Your current draft is retained.');return false;}
 draft.fields=readFields();if(!saveDraft()||!checkpointDraft(draft,'cancelled_template_restore'))return false;
 const previous=structuredClone(draft);draft=target?structuredClone(target.draft):{};
 if(!saveDraft()){draft=previous;loadDraft();refreshSnapshot();return false;}
 loadDraft();refreshSnapshot();renderCaptureArchive();tell('dkJStatus','Restore cancelled. Previous form loaded; saved trades unchanged.');showCaptureReceipt('Restore cancelled','Previous form restored');returnToOrderEntryTop();return true;
}
function saveRestoredTemplate(){
 if(!draft.restoreSession||draft.editRecordId)return false;
 if(!syncPastTradeTimes())return false;
 draft.fields=readFields();const previous=structuredClone(draft);
 // Keep the chosen Market State and all inputs, just finish loading the template.
 delete draft.restoreSession;
 if(!saveDraft()||!checkpointDraft(draft,'template_loaded')){draft=previous;saveDraft();loadDraft();refreshSnapshot();return false;}
 loadDraft();refreshSnapshot();renderCaptureArchive();tell('dkJStatus','Draft saved. Submit trade separately to create a new journal record.');showCaptureReceipt('Draft saved','Form ready · no trade submitted');return true;
}
function renderCaptureArchive(){
 const details=$('dkSavedDrafts'),root=$('dkSavedDraftsList');if(!details||!root)return;
 const groups=new Map();for(const x of captureDraftArchive().filter(x=>x?.draft).sort((a,b)=>b.savedAt-a.savedAt||b.id.localeCompare(a.id))){
  const key=(x.deviceId||captureDeviceId)+'|'+(x.draftId||x.draft.handoffId||x.id);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(x);
 }
 const summary=details.querySelector('summary');if(summary)summary.textContent='Saved capture drafts · '+groups.size+' recoverable'+(groups.size?' (includes synced backups)':'');
 if(!details.open)return;root.replaceChildren();
 if(!groups.size){root.append(el('p','No saved capture drafts.','dk-muted'));return;}
 function card(x){
  const box=el('div',undefined,'dk-record'),restore=el('button','Restore draft');restore.type='button';
  restore.onclick=()=>loadDraftTemplate(x);
  box.append(el('strong',C.etInput(x.savedAt).replace('T',' ')+' ET · '+(!x.deviceId||x.deviceId===captureDeviceId?'This device':'Other device')),el('p',(x.draft.fields?.label||'Unsubmitted')+' · '+(x.draft.fields?.direction||'Direction not selected')+' · '+(x.draft.fields?.notes||C.tradeNarrationNotes(x.draft.fields).at(-1)?.text||x.draft.fields?.tradeNoteDraft||x.draft.fields?.reference||'Saved capture draft'),'dk-muted'),restore);
  const context=C.restoredDraftMarket(x,evaluationStates());box.insertBefore(el('small',C.draftMarketSourceText(context.original.source)+(Number.isFinite(context.original.market?.at)?' · '+C.etInput(context.original.market.at).replace('T',' ')+' ET':''),'dk-muted'),restore);
  return box;
 }
 for(const group of groups.values()){
  const box=card(group[0]);if(group.length>1){const history=el('details'),summary=el('summary',(group.length-1)+' older backup version(s)'),list=el('div');history.append(summary,list);history.addEventListener('toggle',()=>{if(history.open&&!list.children.length)for(const x of group.slice(1))list.append(card(x));});box.append(history);}root.append(box);
 }
}
$('dkSavedDrafts').addEventListener('toggle',renderCaptureArchive);
function renderSyncConflicts(){
 const root=$('dkSyncConflicts');if(!root)return;
 const rows=store.syncConflicts||[];root.hidden=!rows.length;
 const summary=$('dkSyncConflictSummary');summary.textContent=rows.length+' conflicting version(s) retained — inspect / export';
 const list=$('dkSyncConflictList');if(!root.open)return;list.replaceChildren(...rows.map(e=>{const x=el('div',undefined,'dk-record');x.append(el('strong',e.kind+' · '+e.payload.id),el('p',e.reason+(e.recoveryOnly?' · Backup alternative; retained locally and in full exports, not uploaded as a competing cloud record.':''),'dk-muted'));return x;}));
}
function flushLocalHandoff({background=false,requireRecorder=false}={}){
 if(restoreInProgress)return true;if(storageFault)return false;const recOk=!window.dkRecordMarketObservation||window.dkFlushMarketRecorder?.()!==false;if(requireRecorder&&!recOk)return false;if(pendingStateEvents.length&&!persist(store))return false;
 // Routine cloud polling must not turn every keystroke into a revision.
 const noteOk=background&&dailyNoteBuffer.pending()?true:saveDailyNote();
 const draftOk=background&&draftTextBuffer.pending()?true:(draftTextBuffer.flush()&&checkpointDraft(draft));
 const reviewOk=background?true:flushReviewTextBuffers();
 return noteOk!==false&&draftOk!==false&&reviewOk!==false;
}
function entryReturnScreen(){return !panels.dailyJournal.hidden?'dailyJournal':!panels.settings.hidden?'settings':'market';}
function journalBrokerTrade(t){
 if(draft.cloneSession)return tell('dkJStatus','Confirm or cancel the active clone first.');
 const linked=visibleRecords().find(r=>r.brokerMatch?.sourceIds?.some(id=>brokerIds(t).includes(id)));if(linked)return editJournalDetails(linked.id);
 if(!archiveCaptureDraft())return;
 const returnAfterSave=entryReturnScreen();draft={};saveDraft();loadDraft();show('journal');if(enterRetro(C.etInput(t.entryAt),t.id)){draft.returnAfterSave=returnAfterSave;saveDraft();}renderCaptureArchive();
 tell('dkJStatus','Past trade opened as a draft. Nothing is added to the journal until Save past trade.');
 $('dkCaptureCard').scrollIntoView({block:'start',behavior:'smooth'});
}
let lastSavedJournalEdit=null,savedBannerTimer=null,savedBannerFadeTimer=null;
function clearSavedJournalEdit(){clearTimeout(savedBannerTimer);clearTimeout(savedBannerFadeTimer);savedBannerTimer=null;lastSavedJournalEdit=null;$('dkEditSavedBanner').hidden=true;$('dkEditSavedBanner').classList.remove('dk-fading');for(const card of $('dkRecords').querySelectorAll('[data-just-edited=true]')){delete card.dataset.justEdited;card.querySelector('.dk-edit-saved-mark')?.remove();}}
$('dkEditSavedDismiss').onclick=()=>{clearSavedJournalEdit();hideCaptureReceipt();};
function renderSavedBanner(receipt,tone='success',warning=''){
 clearTimeout(savedBannerTimer);savedBannerTimer=null;
 clearTimeout(savedBannerFadeTimer);const banner=$('dkEditSavedBanner');banner.classList.remove('dk-fading');banner.dataset.tone=tone;tell('dkSavedBannerIcon',tone==='warning'?'!':'✓');tell('dkEditSavedTitle',receipt.title);tell('dkEditSavedTime',savedTimeText(receipt.savedAt));tell('dkEditSavedDetail',[receipt.detail,warning].filter(Boolean).join(' · '));banner.hidden=false;
 // A newer confirmation replaces the old timer. Warnings must stay visible.
 if((tone==='success'||tone==='opportunity')&&!warning)savedBannerTimer=setTimeout(()=>{banner.classList.add('dk-fading');savedBannerFadeTimer=setTimeout(clearSavedJournalEdit,240);},CAPTURE_CONFIRMATION_MS);
 else if(captureReceipt.dataset.tone==='success')hideCaptureReceipt();
}
function finishSavedCapture(r,receipt){
 // Confirmation is called only after durable local persistence (or a known saved revision).
 clearSavedJournalEdit();const time=savedTimeText(receipt.savedAt),tone=receipt.tone||'success';
 lastSavedJournalEdit={recordId:r.id,at:receipt.savedAt,mark:receipt.mark,title:receipt.title,detail:receipt.detail};
 if(tone!=='opportunity'){showCaptureReceipt(receipt.title,time+' · '+receipt.detail,tone);renderSavedBanner(receipt,tone);}tell('dkJStatus',receipt.title+' · '+time);
 // A saved trade never changes the active tab. Retain the live instrument
 // preference; a historical edit must not override the last live mode.
 if(!historicalAccountContext()&&!draft.cloneSession&&!draft.restoreSession)rememberInstrument(form.elements.namedItem('instrument').value);
 draft={};
 if(!saveDraft()){const warning='Record saved, but draft reset failed. Do not submit again; recover or clear the draft after storage is available.';tell('dkJStatus',warning);showCaptureReceipt(receipt.title,time+' · '+warning,'warning');renderSavedBanner(receipt,'warning',warning);return false;}
 try{document.activeElement?.blur?.();loadDraft();tell('dkTradeNoteStatus','');refreshSnapshot();switchOrderDay(r.calendarDate);refreshRecords();refreshBroker();}
 catch(e){console.warn('Saved capture refresh failed',e);const warning='Record saved, but the screen could not refresh. Do not submit again.';tell('dkJStatus',warning);showCaptureReceipt(receipt.title,time+' · '+warning,'warning');renderSavedBanner(receipt,'warning',warning);return false;}
 if(tone==='opportunity'){window.scrollTo({top:0,left:0,behavior:'instant'});showCaptureReceipt(receipt.title,time+' · '+receipt.detail,tone);}else returnToOrderEntryTop();
 renderSavedBanner(receipt,tone);tell('dkJStatus',receipt.title+' · '+time);return true;
}
function finishSavedJournalRevision(r,rev,savedAt=rev.at){
 const fields=rev.fields||r.fields||{},tradeLabel=fields.label||r.fields?.label||'Unknown';
 const ok=finishSavedCapture(r,{title:'Changes saved to Trade '+tradeLabel,savedAt,mark:'Changes saved',detail:[r.calendarDate,fields.direction,C.accountLabel(fields.account||''),rangeSaveNote(fields),'Saved on this device','Original history retained'].filter(Boolean).join(' · ')});
 if(ok&&r.riskDeskEntry&&riskUI&&!ACCOUNT_PREVIEW_ONLY){
  const savedDraft=draft;
  void riskUI.promptReturnedAfterSave(r.id,()=>draft===savedDraft&&lastSavedJournalEdit?.recordId===r.id&&lastSavedJournalEdit.at===savedAt&&latestDetails(store.records.find(x=>x.id===r.id)||r)?.id===rev.id);
 }
 return ok;
}
function editJournalDetails(id,revisionId){
 if(draft.cloneSession)return tell('dkJStatus','Confirm or cancel the active clone first.');
 const r=store.records.find(x=>x.id===id);
 if(!r||C.isRemoved(id,store.visibility))return tell('dkJStatus','Record is unavailable. Restore it first if archived.');
 if(!archiveCaptureDraft())return;
 clearSavedJournalEdit();const revision=revisionId===null?null:revisionId?detailsRevisions(r).find(n=>n.id===revisionId):latestDetails(r);
 const fields=structuredClone(revision?.fields||r.fields),time=C.etInput(cutoffOf(r));
 draft={handoffId:uid(),returnAfterSave:entryReturnScreen(),editRecordId:id,editParentIds:detailHeads(r).map(n=>n.id),labelManual:true,fields,retro:{enabled:true,time,tradeId:r.brokerMatch?.trade?.id||''}};
 if(!saveDraft())return;
 show('journal');switchOrderDay(r.calendarDate);loadDraft();refreshSnapshot();
 tell('dkJStatus','Editing '+(fields.label||'trade')+'. Save changes adds a revision; the original trade, fills and notes are preserved.');
 $('dkCaptureCard').scrollIntoView({block:'start',behavior:'smooth'});
}
function saveJournalRevision(fields){
 const r=editTarget();if(!r||C.isRemoved(r.id,store.visibility))return tell('dkJStatus','Original trade no longer active. Restore it before saving.');
 const bt=r.brokerMatch?.trade;
 if(bt&&(fields.direction!==bt.direction||fields.instrument!==bt.instrument||C.accountKey(fields.account)!==C.accountKey(bt.accountLabel||bt.account)))return tell('dkJStatus','Account, direction and instrument must match the original broker execution.');
 const rev={id:draft.pendingRevisionId||uid(),kind:'journal_details_revision',at:Date.now(),parents:[...(draft.editParentIds||[])],fields:structuredClone(fields),text:'Journal details revised retrospectively; original observations retained.'};
 draft.pendingRevisionId=rev.id;const existing=detailsRevisions(r).find(n=>n.id===rev.id);if(existing){if(JSON.stringify(existing.fields)===JSON.stringify(fields))return finishSavedJournalRevision(r,existing);rev.id=uid();draft.pendingRevisionId=rev.id;rev.parents=[...new Set([...rev.parents,existing.id])];}
 if(!saveDraft())return false;
 if(!persist({...store,records:store.records.map(x=>x.id===r.id?{...x,notes:[...(x.notes||[]),rev]}:x)}))return false;
 return finishSavedJournalRevision(r,rev,Date.now());
}
function frozenPlanHistory(r){
 const prior=r.planHistory||[];if(!r.plan&&!prior.length)return null;
 const box=el('details',undefined,'dk-details-history');box.append(el('summary','Frozen plan history · '+(prior.length+(r.plan?1:0))+' snapshot(s)'));
 for(const p of [...prior,...(r.plan?[r.plan]:[])]){
  const cell=el('div',undefined,'dk-record'),s=p.market?.state||{},fields=p.fields||{};
  cell.append(el('strong',C.etInput(p.at).replace('T',' ')+' ET · '+(p.unfrozenAt?'Unfrozen '+C.etInput(p.unfrozenAt).replace('T',' ')+' ET':'Active at submission')),appendStateValues(el('p',undefined,'dk-muted'),[['HTF',s.htf],['Regime',s.regime],['Leg',s.leg],['Lean',s.lean],['Pressure',s.pressure]].map(([label,value])=>({text:label+' '+stateLabel(value),value})), ' · '));
  if(fields.thesis||fields.direction||fields.pattern)cell.append(el('p',[fields.direction,fields.pattern,fields.thesis].filter(Boolean).join(' · '),'dk-muted'));
  if(gexWallLabel(fields))cell.append(el('p','GEX wall · '+gexWallLabel(fields),'dk-muted'));if(fields.notes)cell.append(el('p',fields.notes));for(const n of C.tradeNarrationNotes(fields))cell.append(el('p',C.etInput(n.at).replace('T',' ')+' ET · '+n.text));box.append(cell);
 }
 return box;
}
function journalHistory(r){
 const rows=detailsRevisions(r);if(!rows.length)return null;
 const box=el('details',undefined,'dk-details-history'),heads=detailHeads(r);box.append(el('summary',rows.length+' saved edit'+(rows.length===1?'':'s')+(heads.length>1?' · '+heads.length+' concurrent versions':'')+' · history'));
 const original=el('div',undefined,'dk-record'),orig=el('button','Open original details');orig.onclick=()=>editJournalDetails(r.id,null);original.append(el('p','Original observation · '+C.etInput(r.recordedAt).replace('T',' ')+' ET'),orig);box.append(original);
 for(const n of rows.slice().reverse()){const line=el('div',undefined,'dk-record'),btn=el('button','Open this version');btn.onclick=()=>editJournalDetails(r.id,n.id);line.append(el('p',C.etInput(n.at).replace('T',' ')+' ET'+(n.id===latestDetails(r)?.id?' · displayed version':'')),el('p',n.fields.notes||C.tradeNarrationNotes(n.fields).at(-1)?.text||n.fields.reference||n.fields.thesis||'Journal revision','dk-muted'),btn);box.append(line);}
 return box;
}
// One shared semantic palette for live and historical market-state displays.
function marketStateTone(value){
 const v=String(value??'').trim().toLowerCase();
 if(['bullish','trendbull','bullish trend','trend ↑','trend up','up','long','↑'].includes(v))return 'good';
 if(['bearish','trendbear','bearish trend','trend ↓','trend down','down','short','↓','no trade'].includes(v))return 'bad';
 if(['transition','trans.','range','rotational','↔'].includes(v))return 'amber';
 return 'neutral';
}
function tone(v){return 'dk-state-'+marketStateTone(v);}
function stateFieldTone(label,value){return ['HTF','Regime','Leg','Lean','Pressure','Filter','Underlying direction'].includes(label)?tone(value):'';}
function appendStateValues(root,parts,separator=' · '){
 for(const [i,part] of parts.entries()){if(i)root.append(el('span',separator,'dk-state-separator'));const item=el('span',part.text,tone(part.value));item.title=part.title||String(part.value??'Not recorded');root.append(item);}
 return root;
}
function stateLabel(v){return v==='TrendBull'?'Bullish trend':v==='TrendBear'?'Bearish trend':v||'Not set';}
function planContext(value,live){return value?.retro?.enabled?null:value?.restoredDraftContext?(value.restoredDraftContext.selected?.market||{state:{}}):value?.plan?.market||live;}
function releaseFrozenPlan(value,at){if(!value?.plan)return value;return {...value,plan:null,planHistory:[...(value.planHistory||[]),{...structuredClone(value.plan),unfrozenAt:at}]};}
// Past entry state is now edited in the same time popup; the live market state
// and original journal observations remain untouched.
layout.textContent+=`#dkCaptureCard #dkTradeNoteComposer[hidden]{display:none!important}#dkPastSameTime{min-height:42px;margin:6px 6px 0 0;font-size:13px}:is(#dkPastTimeDialog,#dkManualTimesDialog){width:min(610px,calc(100% - 20px));max-height:90dvh;overflow:auto}#dkPastCombinedState{margin:12px 0 8px;padding:10px;border:1px solid #514064;background:#1c1626;border-radius:11px}#dkPastCombinedState .dk-head{gap:7px;margin:0 0 4px}#dkPastCombinedState .dk-head strong{font-size:14px;color:#e9d5ff}#dkPastUseCurrent{min-height:36px;font-size:11px;white-space:nowrap}#dkPastCombinedState .dk-past-state-rows{display:grid;gap:5px;margin-top:9px}#dkPastCombinedState .dk-past-state-row{display:grid;grid-template-columns:76px minmax(0,1fr);align-items:center;gap:6px}#dkPastCombinedState .dk-past-state-row small{font-size:11px;font-weight:700;color:#c9bedb}#dkPastCombinedState .dk-past-state-options{display:flex;gap:4px;min-width:0}#dkPastCombinedState .dk-past-state-options button{flex:1 1 0;min-width:0;padding:5px 3px;min-height:38px;font-size:11px;white-space:normal;overflow-wrap:anywhere;border-radius:7px}#dkPastCombinedState button[aria-pressed=true][data-tone=good]{background:#163a29;border-color:#4ade80;color:#bbf7d0}#dkPastCombinedState button[aria-pressed=true][data-tone=bad]{background:#48202e;border-color:#fb7185;color:#fecdd3}#dkPastCombinedState button[aria-pressed=true][data-tone=amber]{background:#49351b;border-color:#fbbf24;color:#fde68a}#dkPastCombinedState button[aria-pressed=true][data-tone=neutral]{background:#3c2c57;border-color:#a78bfa;color:#ede9fe}#dkPastClearEntry{width:100%;margin-top:9px;min-height:38px;font-size:12px}#dkCaptureContext[hidden],#dkCaptureCard #dkRetroCancelTime,#dkCaptureCard #dkPastTradeTimes[hidden]{display:none!important}@media(max-width:420px){#dkPastCombinedState{padding:7px}#dkPastCombinedState .dk-past-state-row{grid-template-columns:62px minmax(0,1fr)}#dkPastCombinedState .dk-past-state-options button{font-size:10px;min-height:40px}:is(#dkPastTimeDialog,#dkManualTimesDialog) [data-ref-time-wheels] .dk-price-digit{height:96px}}`;
layout.textContent+=`:is(#dkPastTimeDialog,#dkManualTimesDialog){width:min(850px,calc(100% - 16px));max-width:850px}.dk-past-clock-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.dk-past-clock{border:1px solid #514064;border-radius:10px;padding:9px;min-width:0}.dk-past-clock-heading{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;min-height:30px;margin-bottom:5px}.dk-past-still-open{display:flex!important;align-items:center;gap:4px;font-size:12px;white-space:nowrap}.dk-past-still-open input{width:16px!important;min-height:0!important;margin:0}.dk-past-clock label{display:block;font-size:12px}.dk-past-clock label>input:not([type=checkbox]){display:block;width:100%;box-sizing:border-box;min-width:0}.dk-past-clock .dk-clock-labels{display:flex;justify-content:space-between;max-width:300px;margin:auto;font-size:10px;color:#c9bedb}.dk-past-clock .dk-clock-seconds{flex:.8;min-width:0;font-size:15px}.dk-past-clock .dk-clock-seconds .dk-price-digit-row{font-size:16px}.dk-past-clock [data-ref-time-wheels] .dk-price-digit{min-width:0}.dk-past-clock #dkPastSameTime{width:100%;margin:6px 0 0}.dk-past-clock .dk-ref-time-head button{min-width:0;padding:4px 7px}@media(max-width:420px){:is(#dkPastTimeDialog,#dkManualTimesDialog){padding:8px}.dk-past-clock-grid{gap:5px}.dk-past-clock{padding:5px}.dk-past-clock-heading{min-height:46px;align-content:start}.dk-past-clock .dk-ref-time-head{flex-wrap:wrap;gap:2px}:is(#dkPastTimeDialog,#dkManualTimesDialog) .dk-ref-time-head strong{font-size:13px}.dk-past-clock .dk-price-wheels{gap:1px}.dk-past-clock .dk-price-digit-row{font-size:19px}.dk-past-clock .dk-clock-seconds .dk-price-digit-row{font-size:13px}.dk-past-clock .dk-price-wheel-dot{font-size:12px}.dk-past-clock [data-ref-date-nav] button{font-size:11px}.dk-past-clock .dk-ref-period button{min-width:0;padding:4px}.dk-past-clock .dk-past-still-open{font-size:11px}}`;
layout.textContent+='#dkCaptureContext[data-mode=retro]{position:static;box-shadow:none;border-color:#88633a}#dkCaptureContext[data-mode=retro] #dkContextMode{color:#fcd34d}#dkCaptureContext[data-mode=retro] #dkSnapshot{display:block}#dkCaptureContext[data-mode=retro] .dk-retro-state-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}#dkCaptureContext .dk-retro-state-field{min-width:0;border:1px solid #443654;background:#1c1626;border-radius:9px;padding:6px}#dkCaptureContext .dk-retro-state-field small{display:block;color:#c9bedb;font-weight:700;font-size:12px;margin-bottom:5px}#dkCaptureContext .dk-retro-state-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}#dkCaptureContext .dk-retro-state-choices button{min-height:39px;width:100%;min-width:0;font-size:12px;padding:5px 3px;white-space:normal;overflow-wrap:anywhere;border-radius:7px}#dkCaptureContext .dk-retro-state-choices button[aria-pressed=true][data-tone=good]{background:#163a29;border-color:#4ade80;color:#bbf7d0}#dkCaptureContext .dk-retro-state-choices button[aria-pressed=true][data-tone=bad]{background:#48202e;border-color:#fb7185;color:#fecdd3}#dkCaptureContext .dk-retro-state-choices button[aria-pressed=true][data-tone=amber]{background:#49351b;border-color:#fbbf24;color:#fde68a}#dkCaptureContext .dk-retro-state-choices button[aria-pressed=true][data-tone=neutral]{background:#3c2c57;border-color:#a78bfa;color:#ede9fe}#dkCaptureContext .dk-retro-state-footer{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:7px}#dkCaptureContext .dk-retro-state-footer button{font-size:11px;min-height:32px;padding:3px 6px}@media(max-width:600px){#dkCaptureContext[data-mode=retro] .dk-retro-state-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}';
layout.textContent+='#dkCaptureContext .dk-retro-quick{display:flex;align-items:center;flex-wrap:wrap;gap:6px}#dkCaptureContext .dk-retro-quick button{font-size:12px;min-height:36px;padding:5px 10px}#dkCaptureContext .dk-retro-quick button[aria-pressed=true]{background:#3c2c57;border-color:#a78bfa;color:#ede9fe}#dkCaptureContext .dk-retro-quick small{font-size:11px;flex:1 1 130px}#dkCaptureContext .dk-retro-saved{font-size:12px;line-height:1.5;margin:5px 0}#dkCaptureContext .dk-retro-editor{margin-top:6px;font-size:12px}#dkCaptureContext .dk-retro-editor summary{cursor:pointer;padding:5px 0;color:#c9bedb}';
layout.textContent+='#dkCaptureContext .dk-restored-state-heading{padding:8px 9px;background:#292039;border:1px solid #735b97;border-radius:8px;margin:2px 0 6px}#dkCaptureContext .dk-restored-state-heading strong{display:block;color:#e9d5ff;font-size:13px;line-height:1.35}#dkCaptureContext .dk-restored-state-heading small{display:block;font-size:11px;margin-top:3px}';
function renderRestoredDraftMarket(){
 const context=draft.restoredDraftContext,host=$('dkSnapshot'),state=context.selected?.market?.state||{},key=String(draft.handoffId||'');
 const open=host.dataset.restoredEditorKey===key&&!!host.querySelector('.dk-retro-editor')?.open;host.dataset.restoredEditorKey=key;
 const when=at=>Number.isFinite(at)?C.etInput(at).replace('T',' ')+' ET':'time unavailable';
 function choose(selected,selection){
  const previous=structuredClone(draft);draft.fields=readFields();draft.restoredDraftContext={...context,selected:structuredClone(selected),selection,selectedAt:Date.now()};
  if(!saveDraft()){draft=previous;return;}refreshSnapshot();
 }
 const original=context.original||{source:'unknown',market:null},selected=context.selected||original;
 const summary=el('p','Draft saved: '+when(context.checkpointAt),'dk-muted');
 const isSaved=context.selection==='saved',sourceAt=when(selected.market?.at);
 const headline=selected.market?.state?(isSaved?'Market State from saved draft · '+sourceAt:context.selection==='current'?'Live Market State copied at '+sourceAt:'Edited draft Market State · '+sourceAt):'Saved draft Market State unavailable';
 const active=el('div',undefined,'dk-restored-state-heading');active.append(el('strong',headline),el('small',C.draftMarketSourceText(selected.source)+(selected.source==='reconstructed_state_log'?' · reconstructed from the historical log, not an exact saved snapshot':'')+' · '+(isSaved?'Not your current live Market State.':'Original saved state is still retained.')+' Not verified entry evidence.','dk-muted'));
 const values=el('div',undefined,'dk-retro-saved');appendStateValues(values,R.retrospectiveStateRows(state).map(x=>({text:x.label+': '+stateLabel(x.value),value:x.value})));
 const quick=el('div',undefined,'dk-retro-quick'),reset=el('button','Restore original draft state','dk-capture-choice'),current=el('button','Copy live Market State now','dk-capture-choice');
 reset.type=current.type='button';reset.disabled=context.selection==='saved';reset.onclick=()=>choose(original,'saved');current.title='Copy the current Market tab selections into this form; do not alter the original draft';current.onclick=()=>choose({source:'current_copy',market:snapshot()},'current');quick.append(reset,current);
 const controls=el('div',undefined,'dk-retro-state-grid');
 for(const [field,options] of Object.entries(R.retrospectiveStateChoices)){
  const cell=el('div',undefined,'dk-retro-state-field'),choices=el('div',undefined,'dk-retro-state-choices');cell.append(el('small',({htf:'65m HTF',regime:'5m Regime',leg:'1m Leg',lean:'Lean',pressure:'Pressure',noTrade:'Trade filter'})[field]));
  for(const value of options){
   const label=field==='noTrade'?(value?'No trade':'Not blocked'):stateLabel(value),b=el('button',label,'dk-capture-choice');b.type='button';b.dataset.tone=field==='noTrade'?(value?'bad':'neutral'):marketStateTone(value);b.setAttribute('aria-pressed',String(state[field]===value));
   b.onclick=()=>{const next={...state};if(next[field]===value)delete next[field];else next[field]=value;choose({source:'user_edited',market:{at:Date.now(),state:next}},'edited');};choices.append(b);
  }
  cell.append(choices);controls.append(cell);
 }
 const editor=el('details',undefined,'dk-retro-editor');editor.open=open;editor.append(el('summary','Edit restored Market State'),el('p','Changes apply only to this draft. The original snapshot remains in its recovery history.','dk-muted'),controls);
 host.replaceChildren(active,summary,values,quick,editor);
}
function refreshSnapshot(){
 if(!$('dkSnapshot'))return;const live=snapshot(),context=planContext(draft,live),frozen=!!draft.plan&&!draft.retro?.enabled,retro=!!draft.retro?.enabled,history=draft.planHistory?.length||0;
 const wrap=$('dkCaptureContext'),button=$('dkFreeze');wrap.hidden=retro&&!draft.editRecordId&&!draft.restoredDraftContext;wrap.dataset.mode=retro?'retro':frozen?'frozen':'live';button.hidden=retro;button.disabled=retro;button.setAttribute('aria-pressed',String(frozen));button.textContent=frozen?'Unfreeze Market State':'Freeze Market State';
 if(draft.restoredDraftContext&&!draft.editRecordId){wrap.dataset.mode='retro';button.hidden=true;button.disabled=true;tell('dkContextMode','Restored draft Market State');tell('dkFrozen','Historical context retained separately from actual submission and original frozen plans. Set past entry and exit times if reporting an earlier execution.');renderRestoredDraftMarket();refreshGate();return;}
 if(retro){if(draft.editRecordId){tell('dkContextMode','Editing saved trade · original state retained');const target=editTarget();$('dkSnapshot').replaceChildren(...(target?[historicalStateSummary(savedMarketStateSeed(target,draft.fields)),savedStateButton(target,{draftOnly:true}),el('small','Save changes above to record the revision. Original history remains intact.','dk-muted')]:[el('div','Saved trade unavailable.','dk-muted')]));}else $('dkSnapshot').replaceChildren();refreshGate();return;}
 const s=context.state;
 tell('dkContextMode',frozen?'Frozen · '+C.etInput(draft.plan.at).replace('T',' ')+' ET':'Live market state'+(history?' · '+history+' prior snapshot'+(history===1?'':'s'):''));
 tell('dkFrozen',frozen?'Frozen market state and original reasoning retained. Entry fields remain editable; final fields and market state at submission are saved separately. Unfreeze to follow live context.':'Freeze the plan above to pin this trade’s market state and reasoning before placing the order. '+(history?history+' prior frozen snapshot(s) retained. ':'')+'Save draft does not freeze the live context.');
 const cells=[['65m HTF',s.htf],['5m Regime',s.regime],['1m Leg',s.leg],['Lean',s.lean],['Pressure',s.pressure]].map(([name,value])=>{const cell=el('div',undefined,'dk-state-cell');cell.append(el('small',name),el('strong',stateLabel(value),tone(value)));return cell;});if(s.noTrade)cells.push(el('div','NO TRADE active','dk-state-cell dk-bad'));$('dkSnapshot').replaceChildren(...cells);refreshGate();
}
const pa=el('dialog',undefined,'dk-modal');pa.id='dkReferenceDialog';pa.innerHTML='<div class="dk-head"><h2>Other IH / IL / Swing HL</h2><button type="button" id="dkRefClose" aria-label="Close">✕</button></div><div class="dk-form"><label>Instrument<select id="dkRefSymbol"><option>NQ</option><option>SPX</option></select></label><label>Date (ET)<input id="dkRefDate" type="date" aria-label="Reference date Eastern Time"><span data-ref-date-nav hidden><button type="button" data-ref-date-prev aria-label="Previous day">‹</button><button type="button" data-ref-date-trade>Trade date</button><button type="button" data-ref-date-next aria-label="Next day">›</button></span></label><div class="dk-wide dk-capture-field"><span class="dk-capture-caption" id="dkRefKindLabel">Significance</span><input type="hidden" id="dkRefKind" value="Initial High"><div id="dkRefKindChoices" role="group" aria-labelledby="dkRefKindLabel" class="dk-capture-choices"></div></div><div class="dk-wide dk-capture-field"><label for="dkRefTime" class="dk-capture-caption">1m candle time (ET)</label><input id="dkRefTime" type="time" step="60"><div data-ref-inline-time hidden><div class="dk-ref-time-head"><strong data-ref-time-preview aria-live="polite"></strong><button type="button" data-ref-time-now>Now</button></div><div class="dk-price-wheels" data-ref-time-wheels role="group" aria-label="Eastern time hour and minute"></div><div class="dk-ref-period" role="group" aria-label="AM or PM"><button type="button" class="dk-capture-choice" data-ref-period="AM" aria-pressed="false">AM</button><button type="button" class="dk-capture-choice" data-ref-period="PM" aria-pressed="false">PM</button></div><small class="dk-muted">Swipe or tap the digits · 12-hour time</small></div></div></div><button type="button" id="dkRefAdd" class="dk-primary">Save reference</button><p id="dkRefStatus" class="dk-status"></p><div id="dkRefList" class="dk-list"></div><button type="button" id="dkRefDone" style="margin-top:10px">Done</button>';panels.journal.append(pa);const paButton=el('button',undefined,'dk-capture-choice');paButton.dataset.tone='neutral';paButton.title='Other IH / IL / Swing HL';paButton.type='button';paButton.id='dkRefOpen';$('dkConfluence').append(paButton);$('dkRefDate').value=C.etDate();
const refKinds=[['Initial High','IH'],['Initial Low','IL'],['Swing High','Swing High'],['Swing Low','Swing Low']];
function selectRefKind(value){$('dkRefKind').value=value;for(const b of $('dkRefKindChoices').children)b.setAttribute('aria-pressed',String(b.dataset.kind===value));}
for(const [kind,label] of refKinds){const b=el('button',label,'dk-capture-choice');b.type='button';b.dataset.kind=kind;b.title=kind;b.setAttribute('aria-label',kind);b.onclick=()=>selectRefKind(kind);$('dkRefKindChoices').append(b);}
selectRefKind('Initial High');
const refTimeUI=window.DKTradePlan.installReferenceTime({host:pa,date:$('dkRefDate'),time:$('dkRefTime'),getDay:captureDay,getTime:()=>C.etInput().slice(11,16)});
layout.textContent+='#dkReferenceDialog{box-sizing:border-box;max-height:90dvh}#dkReferenceDialog [hidden]{display:none!important}#dkReferenceDialog #dkRefKindChoices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}#dkReferenceDialog #dkRefKindChoices button{min-width:0;white-space:normal;min-height:44px;padding:6px 3px;font-size:13px}#dkReferenceDialog [data-ref-date-nav]{display:grid;grid-template-columns:1fr 2fr 1fr;gap:4px;margin-top:4px}#dkReferenceDialog [data-ref-date-nav] button{min-width:0;padding:4px 2px;min-height:40px;font-size:12px}#dkReferenceDialog [data-ref-date-nav] button:first-child,#dkReferenceDialog [data-ref-date-nav] button:last-child{font-size:23px}#dkReferenceDialog .dk-ref-time-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:2px 0 5px}#dkReferenceDialog .dk-ref-time-head strong{font-size:22px;font-variant-numeric:tabular-nums;color:#eee5f9}#dkReferenceDialog .dk-ref-time-head button{min-height:38px;padding:4px 10px}#dkReferenceDialog [data-ref-time-wheels]{max-width:300px;margin:0 auto}#dkReferenceDialog [data-ref-time-wheels] .dk-price-digit{height:122px}#dkReferenceDialog [data-ref-inline-time] small{display:block;text-align:center;margin-top:4px}#dkReferenceDialog #dkRefAdd{width:100%;min-height:46px}@media(max-width:420px){#dkReferenceDialog{padding:12px;width:calc(100% - 16px)}#dkReferenceDialog h2{font-size:16px}#dkReferenceDialog .dk-form{gap:8px}#dkReferenceDialog #dkRefKindChoices button{font-size:12px}}';
// Popup drafts are local preferences, never journal entries or evidence.
function popupDraftKey(scope){return K+'-popup-draft-v1|'+(localStorage.getItem('dk-trade-lab-owner-v1')||'local')+'|'+scope;}
function popupDraftRead(scope){try{return JSON.parse(localStorage.getItem(popupDraftKey(scope))||'null');}catch{return null;}}
function popupDraftWrite(scope,value){try{localStorage.setItem(popupDraftKey(scope),JSON.stringify(value));return true;}catch{return false;}}
function popupDraftClear(scope){try{localStorage.removeItem(popupDraftKey(scope));return true;}catch{return false;}}
let refPopupScope=null;
function rememberRefSettings(){
 if(!refPopupScope)return true;
 const value={date:$('dkRefDate').value,symbol:$('dkRefSymbol').value,kind:$('dkRefKind').value};
 if(popupDraftWrite(refPopupScope,value))return true;
 tell('dkRefStatus','Could not retain reference settings locally. Keep this window open.');return false;
}
function closeRef(){if(pa.open&&rememberRefSettings())pa.close();}
paButton.onclick=()=>{refTimeUI.reset();refPopupScope='reference|'+captureDay();const saved=popupDraftRead(refPopupScope);$('dkRefSymbol').value=['NQ','SPX'].includes(saved?.symbol)?saved.symbol:'NQ';selectRefKind(refKinds.some(([kind])=>kind===saved?.kind)?saved.kind:'Initial High');if(/^\d{4}-\d{2}-\d{2}$/.test(saved?.date||''))$('dkRefDate').value=saved.date;tell('dkRefStatus','');showRefs();pa.showModal();};
$('dkRefClose').onclick=closeRef;$('dkRefDone').onclick=closeRef;pa.addEventListener('cancel',e=>{e.preventDefault();closeRef();});
layout.textContent+='#dkReferenceDialog .dk-ref-period{display:grid;grid-template-columns:1fr 1fr;gap:6px;max-width:300px;margin:6px auto 0}#dkReferenceDialog .dk-ref-period button{min-height:38px;padding:5px 10px}';
function refTimeLabel(time){if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time||''))return time||'';const [h,t,u,period]=window.DKTradePlan.splitReferenceTime(time);return Number(h)+':'+t+u+' '+period;}
function showRefs(){const refs=draft.fields?.paReferences||[];paButton.replaceChildren(captureGlyph('Swing reference'),el('span','IL/IH/Swing?'+(refs.length?' ('+refs.length+')':'')));paButton.setAttribute('aria-pressed',String(!!refs.length));tell('dkRefSummary',refs.map(r=>r.symbol+' '+r.date.slice(5)+' '+refTimeLabel(r.time)+' '+r.significance).join(' · '));$('dkRefList').replaceChildren(...refs.map((r,i)=>{let line=el('div',undefined,'dk-record'),b=el('button','Remove');b.type='button';b.onclick=()=>{draft.fields=readFields();draft.fields.paReferences.splice(i,1);saveDraft();showRefs();};line.append(el('p',r.symbol+' '+r.date+' '+refTimeLabel(r.time)+' ET · '+r.significance),b);return line;}));}
$('dkRefAdd').onclick=()=>{try{const date=$('dkRefDate').value,time=$('dkRefTime').value,at=C.fromET(date+'T'+time);if(at>Date.now())throw Error('Reference candle is in the future');const r={symbol:$('dkRefSymbol').value,date,time,at,timeframe:'1m',significance:$('dkRefKind').value,recordedAt:Date.now()};draft.fields=readFields();if(!draft.fields.paReferences.some(x=>x.symbol===r.symbol&&x.at===r.at&&x.significance===r.significance))draft.fields.paReferences.push(r);if(!saveDraft())throw Error('Reference draft could not be saved. Keep this window open.');rememberRefSettings();showRefs();tell('dkRefStatus','Reference saved. Add another or tap Done.');}catch(e){tell('dkRefStatus',e.message);}};
const legacyTheses={'Continuation':'Trend continuation','LTF reversal':'Leg reversal','Regime reversal':'Regime reversal / transition','Reaction / scalp':'Reaction only'};
const thesisKey=v=>legacyTheses[v]||v;
const gateQuestions={'Trend continuation':'Is the established 5m trend intact, and does the observed progress or pullback context support the intended continuation? Distinguish anticipated from observed evidence.','Leg reversal':'What shows the current 1m leg is losing control? Is the expected move local rather than a 5m regime change?','Leg continuation':'Is the established 1m leg still progressing in your direction, without requiring a new or resumed 5m trend?','Regime reversal / transition':'Which meaningful 5m pivot is losing acceptance? What supports a new opposite 5m swing sequence?','Range rotation':'Is the range boundary defended, and is there usable room inside the range?','Range breakout / release':'What supports acceptance beyond the range or compression and real expansion, rather than another failed excursion?','Reaction only':'Is a bounded response supported by structure and room to the first meaningful obstruction?'};

function gate(f,m){
 const r=C.relation(m.state,f.direction),warnings=[],thesis=thesisKey(f.thesis),side=f.observedEffortSide||R.effortSide(f.effort);
 if(m.state.noTrade)warnings.push('NO TRADE filter active');
 if(!m.state.htf||!m.state.regime||!m.state.leg||!m.state.lean)warnings.push('Market-state selection incomplete');
 if(!f.direction||!f.instrument||!f.thesis)warnings.push('Select direction, instrument and thesis');
 if(thesis==='Trend continuation'&&r.regime!=='aligned')warnings.push('Trend continuation requires an established 5m trend in the trade direction — reassess the thesis or regime');
 if(thesis==='Trend continuation'&&r.leg==='opposed')warnings.push('1m pullback: assess whether existing directional control and location still qualify the bid; distinguish anticipated from observed response.');
 if(['Leg reversal','Leg continuation'].includes(thesis)&&r.regime==='aligned')warnings.push('If expecting the established 5m trend to resume, use Trend continuation');
 if(thesis==='Leg reversal'&&r.leg==='aligned')warnings.push('1m leg already aligned: distinguish an already-completed reversal from continuation; record the prior state if relevant');
 if(thesis==='Leg continuation'&&r.leg!=='aligned')warnings.push('Leg continuation needs an established aligned 1m leg; reassess the thesis or leg');
 if(thesis==='Regime reversal / transition'&&r.regime==='aligned')warnings.push('If expecting the current 5m trend to continue, use Trend continuation');
 if(thesis==='Range rotation'&&m.state.regime!=='Range')warnings.push('Range rotation requires a defined defended range; identify it in notes');
 if(!f.expectedMove)warnings.push('Expected move not recorded');
 if(thesis==='Reaction only'&&f.expectedMove==='Directional expansion')warnings.push('Reaction only and expansion conflict: clarify the actual intended move');
 if(!f.entryBasis)warnings.push('Entry basis not recorded; if none fits, explain in notes');
 if(f.entryBasis==='Anticipatory entry')warnings.push('Anticipatory plan: predicted response is not demonstrated entry evidence');
 if(['Developing 1min Candles','Developing PA','Reactionary'].includes(f.entryBasis))warnings.push('Developing trigger: identify the forming candle or immediate price-action cue; not necessarily confirmed.');
 if(!f.location||f.location==='Midrange')warnings.push('Name a meaningful location; midrange needs particular justification');
 if(f.location==='Reactive')warnings.push('Reactive location: specify the actual structure and response in your note');
 if(!f.observedEffortSide||!f.effortAttempt||!f.effortStatus)warnings.push('Record the side, attempted objective and current status if known');
 if(f.effortStatus==='Pending'||f.effortStatus==='Stalling')warnings.push('Expected or incomplete response is not confirmed failure');
 const tradeSide=f.direction==='Long'?'Buyers':f.direction==='Short'?'Sellers':null;
 if(f.observedEffortSide===tradeSide&&f.effortStatus==='Failed'||f.observedEffortSide&&tradeSide&&f.observedEffortSide!==tradeSide&&['Progressing','Achieved'].includes(f.effortStatus))warnings.push('Observed effort may conflict with the trade — reassess control');
 if(['Planned retest','Qualified retest'].includes(f.entryBasis))warnings.push('Retest: prior structural evidence must remain relevant at fill');
 const spx=C.spxSelections(f);
 if(!spx.some(v=>['Aligned','At analogous S/R','Analogous S/R - anticipated','Analogous S/R - responding','Divergence (aligned with trade)'].includes(v)))warnings.push((f.confluenceIndex||'SPX')+' confluence not recorded');
 if(spx.includes('Analogous S/R - anticipated')||spx.includes('At analogous S/R'))warnings.push('Analogous S/R is anticipated context, not proof of a supportive response');
 if(spx.includes('Divergence (aligned with trade)'))warnings.push('Trade-aligned divergence is context, not a guaranteed catch-up — verify NQ response and SPX acceptance.');
 if(!f.tp1||!f.plannedEntry||!(Number(f.tp1Distance)>0))warnings.push('First obstruction / usable target not mapped');
 if(!f.structuralInvalidationPrice||!(Number(f.structuralInvalidationDistance)>0)||!f.invalidationBasis||f.invalidationBasis==='Undefined')warnings.push('Structural wrong not defined');
 if(f.stopInsideStructure)warnings.push('Execution stop inside structural invalidation: a stop-out may not end the thesis; requalify any new attempt');
 if(f.instrument==='0DTE'){const risk=window.DKTradePlan.optionRisk(f);if(risk?.overBudget)warnings.push('Planned stress loss exceeds entered max loss');if(risk?.quantity===0)warnings.push('Max loss below one contract');if(risk&&!risk.validOverride)warnings.push('Trade QTY must be a positive whole number');}
 if(f.instrument==='0DTE'&&(thesis==='Reaction only'||f.expectedMove==='Bounded move'))warnings.push('Your 0DTE trial requires broader, timely expansion; reaction alone does not qualify');
 return {alignment:r,question:gateQuestions[thesis]||'Choose the trade thesis.',warnings,definitionsVersion:R.decisionDefinitions.version,effortSide:R.effortSide(f.effort),observedEffortSide:f.observedEffortSide||null,effortAttempt:f.effortAttempt||null,effortStatus:f.effortStatus||null,approachQuality:f.approachQuality||null,effortScope:f.effortScope||null,expectedMove:f.expectedMove||null,entryBasis:f.entryBasis||null,source:'advisory based on user selections only'};
}
function refreshGate(){syncAccountMode();planUI.sync();rangePriceUI.refresh();syncCaptureButtons();v258Ideas?.refresh();if(draft.retro?.enabled){$('dkAlignment').replaceChildren();tell('dkGateQuestion','Retrospective journal details');tell('dkGateStatus','Current market state is not used to assess this past trade.');return;}const f=readFields(),g=gate(f,planContext(draft,snapshot())),a=g.alignment;const flow=$('dkAlignment');if(!f.direction){flow.replaceChildren();}else{const badge=(label,val)=>el('span',label+' '+(val==='aligned'?'aligned':val==='opposed'?'opposed':'not directional'),val==='aligned'?'dk-good':val==='opposed'?'dk-bad':'dk-neutral');flow.replaceChildren(badge('Regime',a.regime),el('small','→'),badge('Leg',a.leg),el('small','→'),el('span',f.thesis||'Choose thesis'));}tell('dkGateQuestion',g.question);tell('dkGateStatus',(draft.restoredDraftContext?'Restored historical context · ':draft.plan?'Frozen context · ':'')+(g.warnings.length?g.warnings.join(' · '):'Selections complete. Verify actual response, room and structural wrong.'));}
form.addEventListener('submit',e=>e.preventDefault());function captureInput(e){if(!e.target?.name)return;
 if(e.target.tagName==='TEXTAREA'){
  if(e.type==='input'){draft.fields=readFields();clearTimeout(draftBackupTimer);draftBackupTimer=null;draftTextBuffer.mark();}
  else draftTextBuffer.flush();
  return;
 }
 if(e.target.name==='instrument'){if(!historicalAccountContext()&&!draft.cloneSession&&!draft.restoreSession)rememberInstrument(e.target.value);syncAccountMode({choose:true});syncPastTimeControls();}else if(e.target.name==='account'){const mode=form.elements.namedItem('instrument').value;if(C.compatibleTradingAccount(accounts().find(a=>a.key===$('dkCaptureAccount').value),mode))localStorage.setItem(accountMemoryKey(mode),$('dkCaptureAccount').value);syncAccountMode();}
 planUI.sync();const isRange=RANGE_NAMES.includes(e.target.name);if(isRange){clearRangeFeedback();draft.rangeExplicit=true;draft.rangeInherited=false;draft.rangeDay=C.etDate();}if(e.target.name==='label')draft.labelManual=true;if(C.patternManagedFields.includes(e.target.name)&&draft.fields?.patternAutoFields)delete draft.fields.patternAutoFields[e.target.name];draft.fields=readFields();if(isRange){updateRangeSummary();rememberDailyRange(draft.fields,true);}saveDraft();refreshGate();}form.addEventListener('input',captureInput);form.addEventListener('change',captureInput);form.addEventListener('focusout',e=>{if(e.target.tagName==='TEXTAREA')draftTextBuffer.flush();});$('dkTradeLabel').addEventListener('change',()=>{draft.labelManual=true;draft.fields=readFields();saveDraft();});$('dkCaptureAccount').addEventListener('change',()=>{localStorage.setItem('dk-capture-account',$('dkCaptureAccount').value);});
$('dkFreeze').onclick=()=>{
 if(draft.retro?.enabled)return tell('dkJStatus','Past trades cannot be frozen retrospectively.');
 draft.fields=readFields();
 if(draft.plan){
  if(!saveDraft()||!checkpointDraft(draft,'before_unfreeze'))return;
  const previous=draft;draft=releaseFrozenPlan(draft,Date.now());
  if(!saveDraft()){draft=previous;refreshSnapshot();return;}
  refreshSnapshot();
  if(checkpointDraft(draft,'unfrozen_plan'))tell('dkJStatus','Plan unfrozen. Live context is displayed again; the original frozen snapshot is retained. Freeze again only if this is your updated pre-order reasoning.');
  return;
 }
 if(!checkRangeForCapture(draft.fields,'freeze'))return;const frozenFields=capturedRangeFields(draft.fields);const planFields=structuredClone(frozenFields);delete planFields.tradeNoteDraft;rememberDailyRange(frozenFields,!!draft.rangeExplicit);
 if(!gexWallValid(draft.fields))return tell('dkJStatus','SPX GEX wall: enter a positive price, or leave price blank.');
 const market=structuredClone(snapshot()),previous=draft;draft={...draft,fields:frozenFields,plan:{at:market.at,market,fields:planFields,gate:gate(planFields,market)}};
 if(!saveDraft()){draft=previous;refreshSnapshot();return;}
 loadDraft();refreshSnapshot();
 if(checkpointDraft(draft,'frozen_plan'))tell('dkJStatus','Plan and market state frozen. '+(draft.plan.gate.warnings.length?'Recorded with gate warnings. ':'')+'Save the draft or record the outcome when known.'+(rangeSaveNote(frozenFields)?' '+rangeSaveNote(frozenFields)+'.':''));
};
$('dkSaveDraft').onclick=()=>{draft.fields=readFields();rememberDailyRange(draft.fields,!!draft.rangeExplicit);if(!meaningfulCapture(draft))return tell('dkJStatus','Nothing to save yet.');if(saveDraft()&&checkpointDraft(draft,'manual_save'))tell('dkJStatus','Draft saved on this device; cloud sync when signed in. Restore from Saved capture drafts.');};
$('dkClear').onclick=()=>{draft.fields=readFields();rememberDailyRange(draft.fields,!!draft.rangeExplicit);if(!saveDraft()||!checkpointDraft(draft,(draft.fields.tradeNotes?.length||draft.fields.tradeNoteDraft)?'cleared_form':'archived'))return;draft={};if(!saveDraft())return;loadDraft();syncPastTimeControls();refreshSnapshot();tell('dkJStatus','Draft cleared. Today’s relevant range retained; clear the range separately with ×.');};
function capture(status,confirmedEntry=null){
  if(draft.riskDeskRecordId){const existing=store.records.find(r=>r.id===draft.riskDeskRecordId);if(existing)return finishSavedCapture(existing,receiptForRecord(existing,Date.now()));}
 const cloneSession=draft.cloneSession;if(cloneSession){const already=store.records.find(r=>r.id==='clone-'+cloneSession.id);if(already)return finishSavedCapture(already,receiptForRecord(already,Date.now()));}
 if(!draft.editRecordId&&(window.DKTradeLabDictation?.isBusy($('dkTradeNoteDraft'))||$('dkTradeNoteDraft').value.trim())){const message='Finish dictating and press Submit Note before saving the trade.';tell('dkTradeNoteStatus',message);$('dkTradeNoteComposer').scrollIntoView({block:'center'});if(status!=='live')showCaptureReceipt('Trade not saved',message,'warning');return;}
 if(!syncPastTradeTimes())return;
 const rawFields=readFields();if(!checkRangeForCapture(rawFields))return;const fields=capturedRangeFields(rawFields);if(!gexWallValid(fields))return tell('dkJStatus','SPX GEX wall: enter a positive price, or leave price blank.');if(!fields.direction||!fields.instrument){const message='Select direction and instrument. Other unknowns may remain blank.';tell('dkJStatus',message);if(status!=='live')showCaptureReceipt('Trade not saved',message,'warning');return;}
 if(draft.editRecordId)return saveJournalRevision(fields);
 if(!draft.retro?.tradeId&&!C.compatibleTradingAccount(accounts().find(a=>a.key===fields.account),fields.instrument)){const message='Select a compatible '+(fields.instrument==='0DTE'?'Options':'Futures')+' account before recording.';if(status!=='live')showCaptureReceipt('Trade not saved',message,'warning');return tell('dkJStatus',message);}
 // A new, manually reported past fill is the same financial entry as a
 // contemporaneous fill. An explicitly linked broker execution is not new.
 const pastEntry=draft.retro?.enabled?C.etInput(C.fromET(draft.retro.time)):null;
 const sessionDate=pastEntry?pastEntry.slice(0,10):C.etDate();
 if(!ACCOUNT_PREVIEW_ONLY&&status==='live'&&fields.instrument==='0DTE'&&!draft.retro?.tradeId&&!confirmedEntry){
  if(!riskUI||!window.DKRiskBridge)return tell('dkJStatus','Risk integration module unavailable. Refresh before recording.');
  const draftId=draft.handoffId,sourceTime=draft.retro?.time||null;
  riskUI.confirm(fields,actual=>{
   if(draftId!==draft.handoffId||(draft.retro?.time||null)!==sourceTime||draft.retro?.tradeId||readFields().account!==fields.account)throw Error('Draft changed. Reopen confirmation.');
   const id=draft.cloneSession?'clone-'+draft.cloneSession.id:draft.riskDeskRecordId||uid();
   const entry=window.DKRiskBridge.makeConfirmedEntry({recordId:id,accountKey:fields.account,fields:readFields(),actual,sessionDate});
   if(pastEntry&&entry.entry.time!==pastEntry.slice(11))throw Error('Entry time changed. Use the past-trade calendar to adjust it.');
   draft.riskDeskRecordId=id;return capture('live',entry);
  },null,true,pastEntry);return false;
 }
 if(confirmedEntry&&(confirmedEntry.accountKey!==fields.account||confirmedEntry.recordId!==draft.riskDeskRecordId||confirmedEntry.entry.date!==sessionDate||draft.retro?.tradeId||pastEntry&&confirmedEntry.entry.time!==pastEntry.slice(11)))return tell('dkJStatus','Confirmed execution no longer matches this draft. Reopen confirmation.');
 const now=Date.now(),retro=!!draft.retro?.enabled,market=retro?null:snapshot();let reportedEntryAt=null,reportedExitAt=null,match=null,day=C.etDate(now);
 if(retro){if(status!=='live')return tell('dkJStatus','Past trade capture is for executed trades.');try{const times=C.pastTradeTimes(draft.retro.time,draft.retro.exitTime||'',now);reportedEntryAt=times.entryAt;reportedExitAt=times.exitAt;day=C.etDate(reportedEntryAt);if(draft.retro.tradeId){const e=retroChoices().find(x=>x.tradeId===draft.retro.tradeId);if(!e)throw Error('This broker execution is already linked or no longer available.');const t=e.trade;if(fields.direction!==t.direction||fields.instrument!==t.instrument||C.accountKey(fields.account)!==C.accountKey(t.accountLabel||t.account))throw Error('Account, instrument or direction differs from selected broker execution.');match={sourceIds:e.sourceIds,trade:t,linkedAt:now,source:'broker CSV; explicit retrospective journal link'};reportedEntryAt=t.entryAt;day=C.etDate(t.entryAt);if(Number.isFinite(t.exitAt))reportedExitAt=null;else if(reportedExitAt!==null&&reportedExitAt<reportedEntryAt)throw Error('Exit cannot precede the imported entry.');}}catch(e){return tell('dkJStatus',e.message);}}
 if(status==='live'){fields.label=cloneSession?C.nextCloneLabel(store.records,day,'live'):(!draft.labelManual&&!draft.retro?.tradeId?C.dailyTradeLabel(visibleRecords(),day):fields.label)||'Unknown';if(fields.label!=='Unknown'&&visibleRecords().some(r=>r.calendarDate===day&&r.status==='live'&&r.fields.label===fields.label)&&!confirm('Trade '+fields.label+' already exists for this date. Save anyway? Reconciliation will resolve the order.'))return;}else{fields.requestedLabel=fields.label||'Unknown';fields.label=cloneSession?C.nextCloneLabel(store.records,day,status):C.nextLabel(visibleRecords(),day,status);}
 draft.fields=readFields();if(!saveDraft()||!checkpointDraft(draft,'before_'+status))return;
  const rec={id:confirmedEntry?.recordId||(cloneSession?'clone-'+cloneSession.id:uid()),...(confirmedEntry?{riskDeskEntry:confirmedEntry}:{}),...(cloneSession?{clonedFrom:{recordId:cloneSession.sourceRecordId,revisionId:cloneSession.sourceRevisionId,openedAt:cloneSession.startedAt,sourceLabel:cloneSession.sourceLabel,source:'editable setup copied only; new observation'}}:{}),recordedAt:now,calendarDate:day,status,fields,plan:retro?null:draft.plan||null,...(!retro&&draft.planHistory?.length?{planHistory:structuredClone(draft.planHistory)}:{}),marketAtRecord:market,gateAtRecord:retro?null:gate(fields,market),...(draft.restoredDraftContext?{restoredDraftContext:structuredClone(draft.restoredDraftContext),restoredDraftGate:retro?null:gate(fields,planContext(draft,market))}:{}),...(draft.handoffId?{sourceDraftId:draft.handoffId}:{}),...(draft.restoredFrom?{restoredFrom:draft.restoredFrom}:{}),notes:reportedExitAt!==null?[{id:uid(),kind:'manual_exit_time',at:now,exitAt:reportedExitAt,source:'user-reported final exit; reconciliation only',text:'Manual final exit time: '+C.etInput(reportedExitAt).replace('T',' ')+' ET (not broker verified)'}]:[],fills:null,provenance:retro?'retrospective user observation; not contemporaneous': 'user observation; execution not broker-verified',...(retro?{retrospective:true,reportedEntryAt}:{}),...(match?{brokerMatch:match}:{})};
 if(!persist({...store,records:[...store.records,rec]}))return;
 if(!retro&&draft.savedIdeaId&&status==='live')v258Ideas?.recordUse(draft.savedIdeaId);
 const savedAt=Date.now();if(!retro)rememberDailyRange(fields,true,!!cloneSession);
 const done=finishSavedCapture(rec,receiptForRecord(rec,savedAt));if(rec.riskDeskEntry)void riskUI?.submit(rec);return done;
}
$('dkSubmit').onclick=()=>capture('live');$('dkMiss').onclick=()=>capture('missed');$('dkUnfilled').onclick=()=>capture('unfilled');$('dkCancel').onclick=()=>capture('cancelled');
function visibleRecords(){return store.records.filter(r=>!C.isRemoved(r.id,store.visibility));}
function recordsOn(day,all=false){return (all?store.records:visibleRecords()).filter(r=>r.calendarDate===day).sort((a,b)=>a.recordedAt-b.recordedAt);}
function dayRecords(){return recordsOn($('dkDay').value);}
function label(r,reconciled){
 const fields=currentDetails(r),original=r.fields?.label||'Unknown',current=fields.label||original,name=reconciled?.label||current;
 const aliases=[];if(current!==name)aliases.push('edited '+current);if(original!==name&&original!==current)aliases.push('originally '+original);else if(original!==name&&original===current)aliases.push('logged '+original);
 return name+(aliases.length?' ('+aliases.join(' · ')+')':'')+' · '+r.status+' · '+(fields.direction||'');
}
function recordHeadingParts(f={},status="",trade=null,option=null,name="Unknown"){
 const opt=!!option||["0DTE","Options"].includes(f.instrument)||["0DTE","Options"].includes(trade?.instrument);
 const dir=f.direction||trade?.direction||"";
 const right=String(option?.right||"").toUpperCase();
 const side=opt?(right==="C"?"Call":right==="P"?"Put":f.instrument==="0DTE"&&!trade?(dir==="Long"?"Call":dir==="Short"?"Put":"Option"):"Option"):(dir==="Long"||dir==="Short"?dir:"");
 const validSymbol=v=>{const s=String(v||"").trim().toUpperCase();return /^[A-Z][A-Z0-9.-]{0,14}$/.test(s)?s:"";};
 const contract=String(trade?.contract||f.contract||"").trim().toUpperCase();
 const futureRoot=contract.match(/^([A-Z]+?)[FGHJKMNQUVXZ]\d{1,4}$/)?.[1]||"";
 const ticker=opt?(validSymbol(option?.underlying||option?.root)||validSymbol(f.tradePlanSymbol)):(futureRoot||validSymbol(f.tradePlanSymbol)||(f.instrument==="Futures"?"NQ":""));
 const state=({live:"Live",cancelled:"Cancelled",missed:"Missed",unfilled:"Not filled",broker:"Broker only"})[status]||status;
 return {name,state,side,ticker:(ticker==="SPXW"?"SPX":ticker||"—")+(opt&&option&&Number.isFinite(Number(option.strike))&&["C","P"].includes(right)?" "+Number(option.strike)+right:""),statusTone:status==="live"?"live":"muted",sideTone:["Put","Short"].includes(side)?"bad":["Call","Long"].includes(side)?"good":"muted",planned:opt&&!option&&!!side&&side!=="Option"};
}
function captureRecordHeading(r,reconciled){
 const f=currentDetails(r),original=r.fields?.label||'Unknown',current=f.label||original,name=reconciled?.label||current;
 const aliases=[];if(current!==name)aliases.push('edited '+current);if(original!==name&&original!==current)aliases.push('originally '+original);else if(original!==name&&original===current)aliases.push('logged '+original);
 const trade=reconciled?.trade||window.DKTradeLabBroker?.activeMatch(r)?.trade||r.brokerMatch?.trade||null;
 let linked=null;try{linked=window.DKRiskBridge?.captureHeadingOption(r,f,latestDetails(r));}catch{}
 const option=trade?.option||C.optionFromText(trade?.contract)||linked||C.optionFromText(f.contract)||C.optionForRecord(r);
 return renderCaptureHeading(recordHeadingParts(f,r.status,trade,option,name+(aliases.length?' ('+aliases.join(' · ')+')':'')));
}
function renderCaptureHeading(p){
 const heading=el('strong',undefined,'dk-capture-record-heading');
 heading.append(el('span',p.name));
 for(const [value,tone] of [[p.state,p.statusTone],[p.side,p.sideTone],[p.ticker,'ticker']]){
  if(!value)continue;
  heading.append(el('span',' - ','dk-capture-heading-separator'),el('span',value,'dk-capture-heading-'+tone));
 }
 if(p.planned)heading.title='Call/put shown from planned underlying direction; option contract not broker verified.';
 return heading;
}
layout.textContent+='#dkRecords .dk-capture-record-heading{overflow-wrap:anywhere;line-height:1.4}#dkRecords .dk-capture-heading-live{color:var(--purple-2,#a78bfa)}#dkRecords .dk-capture-heading-muted,#dkRecords .dk-capture-heading-separator{color:var(--muted-2,#756d82)}#dkRecords .dk-capture-heading-bad{color:var(--trend-red,#ef4444)}#dkRecords .dk-capture-heading-good{color:var(--trend-green,#22c55e)}#dkRecords .dk-capture-heading-ticker{color:var(--text,#f7f2ff)}';

function archiveRecordIdentity(r,events){
 const archived=(events||[]).filter(e=>e.recordId===r.id).slice().sort((a,b)=>a.recordedAt-b.recordedAt||String(a.id).localeCompare(String(b.id))).at(-1);
 const fields=currentDetails(r),when=at=>Number.isFinite(at)?C.etInput(at).replace('T',' ')+' ET':'Time unavailable';
 return {title:label(r),submitted:'Submitted '+when(r.recordedAt),archived:archived?.removed===true?'Archived '+when(archived.recordedAt):'',archivedAt:archived?.removed===true?archived.recordedAt:null,account:fields.account?C.accountLabel(fields.account):'',revision:latestDetails(r),entry:r.brokerMatch?.trade?.entryAt??C.manualEntryAt(r)??r.reportedEntryAt??null,when};
}
function archivedRecordsOn(day){
 return recordsOn(day,true).filter(r=>C.isRemoved(r.id,store.visibility)).map(r=>({r,identity:archiveRecordIdentity(r,store.visibility)})).sort((a,b)=>(b.identity.archivedAt??-Infinity)-(a.identity.archivedAt??-Infinity)||b.r.recordedAt-a.r.recordedAt||String(b.r.id).localeCompare(String(a.r.id)));
}
function setRemoved(id,removed){const rec=store.records.find(r=>r.id===id);if(!rec)return false;if(!persist({...store,visibility:[...(store.visibility||[]),{id:uid(),recordId:id,removed,recordedAt:Date.now(),source:removed?'explicit_archive_action':'explicit_restore_action'}]}))return false;refreshRecords();refreshBroker();return true;}
function changeRemoved(id,removed){const before=C.isRemoved(id,store.visibility);if(before===removed)return false;return setRemoved(id,removed);}
function brokerArchiveProtection(r){
 return !!(r.brokerMatch||window.DKTradeLabBroker?.activeMatch(r)||r.fills?.broker||r.fills?.sourceIds?.length||(r.notes||[]).some(n=>n.kind==='broker_mapping'&&(n.match||n.previousMatch)));
}
function confirmBrokerJournalArchive(r,commit){
 if($('dkBrokerArchiveConfirm'))return;
 const d=el('dialog',undefined,'dk-modal');d.id='dkBrokerArchiveConfirm';d.setAttribute('aria-labelledby','dkBrokerArchiveTitle');
 const title=el('h3','Archive broker-linked journal?');title.id='dkBrokerArchiveTitle';
 const p=el('p','Trade '+(currentDetails(r).label||r.fields?.label||'')+' · '+replayDateOf(r)+' ET');
 const detail=el('p','Only the journal record will be archived. Imported executions, P&L, original notes, and Risk Desk reservations remain intact. You can restore the journal record later.','dk-muted');
 const status=el('p',undefined,'dk-status');status.setAttribute('role','status');
 const actions=el('div',undefined,'dk-actions'),cancel=el('button','Cancel'),yes=el('button','Confirm archive (3s)','dk-archive-record');cancel.type=yes.type='button';yes.disabled=true;yes.id='dkBrokerArchiveYes';actions.append(cancel,yes);d.append(title,p,detail,status,actions);document.body.append(d);
 d.style.width='min(420px,calc(100% - 24px))';
 const deadline=performance.now()+3000;
 function tick(){const left=Math.max(0,Math.ceil((deadline-performance.now())/1000));yes.disabled=left>0;yes.textContent=left?'Confirm archive ('+left+'s)':'Confirm archive';}
 const timer=setInterval(tick,100);d.addEventListener('close',()=>{clearInterval(timer);d.remove();},{once:true});cancel.onclick=()=>d.close();
 yes.onclick=()=>{if(performance.now()<deadline||yes.disabled||!d.open)return;const current=visibleRecords().find(x=>x.id===r.id);if(!current){d.close();return;}if(commit(current))d.close();else status.textContent='Journal not archived. Your data is retained.';};d.showModal();tick();
}
function archiveJournalRecord(r,{fromJournal=false,brokerVerified=false}={}){
 const current=visibleRecords().find(x=>x.id===r.id);if(!current||current.rawBroker)return;
 if(!saveDailyNote()||!draftTextBuffer.flush()||!flushReviewTextBuffers())return;
 const protectedBroker=brokerVerified||brokerArchiveProtection(current);
 function archiveOnly(latest){if(!changeRemoved(latest.id,true))return false;if(fromJournal&&journalDialog.open)journalDialog.close();showCaptureReceipt('Journal archived','Original notes and executions retained');return true;}
 // A broker-linked archive must never call the financial return endpoint.
 if(protectedBroker){confirmBrokerJournalArchive(current,archiveOnly);return;}
 if(current.riskDeskEntry&&riskUI&&!ACCOUNT_PREVIEW_ONLY){if(fromJournal&&journalDialog.open)journalDialog.close();void riskUI.archiveRecord(current);return;}
 if(confirm('Archive '+label(current)+'?\nSubmitted '+C.etInput(current.recordedAt).replace('T',' ')+' ET.\nOriginal journal details remain recoverable.'))archiveOnly(current);
}
let noteDay=$('dkJournalDay').value,noteParents=[],noteDirty=false,notePendingId=null,lastObservedToday=C.etDate();
const dailyNoteBuffer=C.createTextSaveBuffer(commitDailyNote,{delay:10000});
const DAILY_NOTE_TEMPLATE=window.DKDailyReview.template;
 // An unedited template is a virtual starting point, never a stored revision.
 // Existing saved text, including an intentionally empty note, takes precedence.
 function dailyNoteText(rev){return rev?rev.text:DAILY_NOTE_TEMPLATE;}
 const NOTE_PENDING_PREFIX=K+'-note-pending-';
let noteDeviceTab;try{noteDeviceTab=sessionStorage.getItem(K+'-journal-tab')||uid();sessionStorage.setItem(K+'-journal-tab',noteDeviceTab);}catch(e){noteDeviceTab=uid();}
const NOTE_PENDING=NOTE_PENDING_PREFIX+noteDeviceTab;
function noteRows(day=noteDay){return (store.dailyNotes||[]).filter(e=>e.day===day).sort((a,b)=>a.recordedAt-b.recordedAt||a.id.localeCompare(b.id));}
function noteHeads(day=noteDay){return C.noteHeads(store.dailyNotes||[],day);}
function noteById(id){return id?(store.dailyNotes||[]).find(e=>e.id===id&&e.day===noteDay):null;}
function displayedVersion(){return noteById(noteParents[0]);}
function historyOf(base){
 if(!base)return {undo:[],redo:[]};
 if(base.history&&Array.isArray(base.history.undo)&&Array.isArray(base.history.redo))return {undo:[...base.history.undo],redo:[...base.history.redo]};
 const undo=[],seen=new Set([base.id]);let p=base;
 while(p){const id=p.parents?.[0]||null;if(id&&seen.has(id))break;undo.unshift(id);if(!id)break;seen.add(id);p=noteById(id);}
 return {undo,redo:[]};
}
function updateNoteControls(){
 const h=historyOf(displayedVersion()),today=C.etDate();
 $('dkNoteUndo').disabled=!noteDirty&&!h.undo.length;$('dkNoteRedo').disabled=noteDirty||!h.redo.length;
 const dateStatus=$('dkNoteDateStatus');dateStatus.textContent=(noteDay===today?'Today · ':noteDay<today?'Editing a past date · ':'Future date · ')+noteDay+' ET'+(noteDay<today?' · Today is '+today+' ET':'');dateStatus.classList.toggle('dk-past-note',noteDay<today);
 $('dkJournalToday').disabled=noteDay===today;
}
function readPending(key){try{return JSON.parse(localStorage.getItem(key)||'null');}catch(e){return null;}}
function writePending(){
 if(!notePendingId)notePendingId=uid();
 try{historyStorage.withSpace(()=>localStorage.setItem(NOTE_PENDING,JSON.stringify({id:notePendingId,day:noteDay,text:studio.text,parents:[...noteParents],recordedAt:Date.now()})));return true;}
 catch(e){return false;}
}
function clearPending(){
 try{const p=readPending(NOTE_PENDING);if(p?.id===notePendingId)localStorage.removeItem(NOTE_PENDING);}catch(e){}
 notePendingId=null;
}
function appendDailyRevision(text,parents,history,action='edit',id=uid()){
 const r={id,day:noteDay,text,parents:[...new Set(parents.filter(Boolean))],recordedAt:Date.now(),action,history:{undo:history.undo.slice(-150),redo:history.redo.slice(-150)}};
 if(!persist({...store,dailyNotes:[...(store.dailyNotes||[]),r]})){tell('dkNoteStatus','Not saved — storage unavailable. Draft retained if possible.');return false;}
 noteDirty=false;clearPending();noteParents=[r.id];studio.load(text);
 tell('dkNoteStatus','Saved · '+noteDay+' '+C.etInput(r.recordedAt).slice(11,19)+' ET');
 updateNoteControls();renderNoteConflict();renderNoteHistory();return true;
}
function saveDailyNote(){return dailyNoteBuffer.flush();}
function commitDailyNote(){
 if(restoreInProgress)return false;
 if(!noteDirty)return true;
 const text=studio.text,base=displayedVersion();
 if(text===dailyNoteText(base)&&noteParents.length<2){noteDirty=false;clearPending();tell('dkNoteStatus',base?'Saved · '+noteDay+' '+C.etInput(base.recordedAt).slice(11,19)+' ET':'No journal saved for '+noteDay);updateNoteControls();return true;}
 // Persist a recoverable pending copy only at the actual checkpoint, not per character.
 writePending();
 const h=historyOf(base);h.undo.push(base?.id||null);h.redo=[];
 return appendDailyRevision(text,noteParents,h,'edit',notePendingId||uid());
}
function restoreDailyText(text,parents=null,action='restore'){
 if(!saveDailyNote())return false;
 const base=displayedVersion(),h=historyOf(base);h.undo.push(base?.id||null);h.redo=[];
 return appendDailyRevision(text,parents||noteParents,h,action);
}
function undoDailyNote(redo=false){
 if(!saveDailyNote())return;
 const base=displayedVersion(),h=historyOf(base),src=redo?h.redo:h.undo,dst=redo?h.undo:h.redo;
 if(!src.length)return;
 const target=src.pop(),rev=noteById(target);if(target&&!rev)return tell('dkNoteStatus','Revision missing on this device; sync or use revision history.');
 dst.push(base?.id||null);appendDailyRevision(dailyNoteText(rev),noteParents,h,redo?'redo':'undo');
}
function renderNoteConflict(){
 const heads=noteHeads(),target=$('dkNoteConflict');target.replaceChildren();if(heads.length<2)return;
 target.append(el('p','Different versions exist from your devices. All are preserved. Choose one or combine the text.','dk-muted'));
 for(const h of heads){const card=el('div',undefined,'dk-record'),b=el('button','Use this version');b.onclick=()=>{if(saveDailyNote())restoreDailyText(h.text,noteHeads().map(x=>x.id),'resolve_conflict');};card.append(el('small',C.etInput(h.recordedAt)+' ET'),el('p',h.text,'dk-record-note'),b);target.append(card);}
 const combine=el('button','Combine all versions');combine.onclick=()=>{if(saveDailyNote())restoreDailyText([...new Set(noteHeads().map(x=>x.text))].join('\n\n'),noteHeads().map(x=>x.id),'combine_conflict');};target.append(combine);
}
function pendingForDay(){
 const rows=[];try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key?.startsWith(NOTE_PENDING_PREFIX))continue;const p=readPending(key);if(p?.day===noteDay&&p.id&&typeof p.text==='string'&&!noteById(p.id))rows.push({...p,key});}}catch(e){}return rows;
}
let historyLimit=30;
function renderNoteHistory(){
 const details=$('dkNoteHistory');if(!details.open)return;
 const root=$('dkNoteHistoryList'),rows=noteRows().reverse(),pending=pendingForDay();root.replaceChildren();
 for(const p of pending){const box=el('div',undefined,'dk-record'),b=el('button','Recover this draft');b.onclick=()=>{if(restoreDailyText(p.text,null,'recover_pending')){try{if(readPending(p.key)?.id===p.id)localStorage.removeItem(p.key);}catch(e){}renderNoteHistory();}};box.append(el('strong','Unsaved recovery draft · '+C.etInput(p.recordedAt).replace('T',' ')+' ET'),el('p',p.text,'dk-record-note'),b);root.append(box);}
 if(!rows.length&&!pending.length)root.append(el('p','No earlier revisions for '+noteDay+'.','dk-muted'));
 for(const r of rows.slice(0,historyLimit)){
  const box=el('details',undefined,'dk-record'),summary=el('summary',C.etInput(r.recordedAt).replace('T',' ')+' ET · '+(r.action||'saved')+(noteParents.includes(r.id)?' · current':'')+' · '+r.text.length+' characters'),pre=el('pre',r.text||'(blank journal)'),actions=el('div',undefined,'dk-actions'),restore=el('button','Restore version'),copy=el('button','Copy text');restore.disabled=noteParents.includes(r.id)&&!noteDirty;restore.onclick=()=>restoreDailyText(r.text,null,'restore_revision');copy.onclick=async()=>{try{await navigator.clipboard.writeText(r.text);tell('dkNoteStatus','Version copied. Select the intended journal date to paste it.');}catch(e){tell('dkNoteStatus','Copy unavailable; select and copy the revision text manually.');}};actions.append(restore,copy);box.append(summary,pre,actions);root.append(box);
 }
 if(rows.length>historyLimit){const more=el('button','Show older revisions ('+(rows.length-historyLimit)+')');more.onclick=()=>{historyLimit+=30;renderNoteHistory();};root.append(more);}
}
function loadDailyNote(force=false){
 if(noteDirty&&!force)return;
 const h=C.noteVersion(store.dailyNotes||[],noteDay),text=dailyNoteText(h);studio.load(text,force);noteParents=h?[h.id]:[];noteDirty=false;notePendingId=null;
 tell('dkNoteStatus',h?'Saved · '+noteDay+' '+C.etInput(h.recordedAt).slice(11,19)+' ET':'No journal saved for '+noteDay);
 updateNoteControls();renderNoteConflict();renderNoteHistory();
}
function switchJournalDay(day){
 if(!/^\d{4}-\d\d-\d\d$/.test(day||'')){$('dkJournalDay').value=noteDay;return false;}
 if(!saveDailyNote()){$('dkJournalDay').value=noteDay;return false;}
 if(day!==noteDay){noteDay=day;historyLimit=30;$('dkJournalDay').value=day;loadDailyNote(true);}
 else {$('dkJournalDay').value=day;updateNoteControls();}
 refreshRecords();return true;
}
function checkJournalDate(){
 const today=C.etDate();if(today===lastObservedToday){updateNoteControls();return true;}
 // The editor is pinned to noteDay until its pending changes are committed.
 // Do not transfer the previous day's text to the new date.
 const previous=lastObservedToday;if(!switchJournalDay(today))return false;if($('dkDay').value===previous)$('dkDay').value=today;if(orderDate.value===previous)switchOrderDay(today);lastObservedToday=today;return true;
}
function recoverOwnPending(){
 const p=readPending(NOTE_PENDING);if(!p?.id||!p.day||typeof p.text!=='string')return;
 if((store.dailyNotes||[]).some(r=>r.id===p.id)){try{localStorage.removeItem(NOTE_PENDING);}catch(e){}return;}
 // Restore only the current tab's interrupted draft. Keep the recorded day
 // and parent IDs; the currently selected date does not change.
 const oldDay=noteDay;noteDay=p.day;const base=noteById(p.parents?.[0]),h=historyOf(base);h.undo.push(base?.id||null);h.redo=[];
 const r={id:p.id,day:p.day,text:p.text,parents:p.parents||[],recordedAt:p.recordedAt||Date.now(),action:'recovered_pending',history:{undo:h.undo.slice(-150),redo:[]}};
 if(persist({...store,dailyNotes:[...(store.dailyNotes||[]),r]})){try{localStorage.removeItem(NOTE_PENDING);}catch(e){}}
 noteDay=oldDay;
}
$('dkNoteUndo').onclick=()=>undoDailyNote(false);$('dkNoteRedo').onclick=()=>undoDailyNote(true);
$('dkNoteHistory').addEventListener('toggle',renderNoteHistory);
$('dkJournalToday').onclick=()=>{if(switchJournalDay(C.etDate()))lastObservedToday=C.etDate();};
for(const field of studio.inputs){
field.addEventListener('beforeinput',e=>{if(!checkJournalDate()){e.preventDefault();return;}if(e.inputType==='historyUndo'||e.inputType==='historyRedo'){e.preventDefault();undoDailyNote(e.inputType==='historyRedo');}});
field.addEventListener('input',()=>{if(!noteDirty){noteDirty=true;tell('dkNoteStatus','Editing · saves every 10 seconds or on leaving the field');updateNoteControls();}dailyNoteBuffer.mark();});
field.addEventListener('focus',checkJournalDate);field.addEventListener('blur',saveDailyNote);
}
$('dkJournalDay').onchange=()=>{if(switchJournalDay($('dkJournalDay').value))lastObservedToday=C.etDate();};
setInterval(checkJournalDate,10000);window.addEventListener('focus',checkJournalDate);window.addEventListener('pageshow',checkJournalDate);window.addEventListener('pagehide',saveDailyNote);document.addEventListener('visibilitychange',()=>{if(document.hidden)saveDailyNote();else checkJournalDate();});
function refreshIndexedHistory(){try{
 const disk=historyStorage.read();if(!disk)return;if(window.DKTradeLabCloud?.mergeLocal)store=window.DKTradeLabCloud.mergeLocal(store,disk);
 else {const map=new Map((store.dailyNotes||[]).map(x=>[x.id,x]));for(const r of disk.dailyNotes||[])if(!map.has(r.id))map.set(r.id,r);store={...store,dailyNotes:[...map.values()]};}
 if(!noteDirty&&!studio.editing)loadDailyNote();else{renderNoteConflict();renderNoteHistory();}
 refreshRecords();refreshLevels();refreshBroker();renderCaptureArchive();renderSyncConflicts();refreshMarketStateHistory();
}catch(err){showStorageIssue(err);}}

// Saved-record timestamps use the same clock markup and wheel installer as Past Trade.
// Edits remain reconciliation notes; broker fills and original journal evidence are immutable.
const manualTimesDialog=el('dialog',undefined,'dk-modal');manualTimesDialog.id='dkManualTimesDialog';
manualTimesDialog.setAttribute('aria-labelledby','dkManualTimesTitle');
manualTimesDialog.innerHTML='<div class="dk-head"><h2 id="dkManualTimesTitle">Edit Entry/Exit Time</h2><button type="button" id="dkManualTimesDone" class="dk-primary" aria-label="Save entry and exit times">✓</button><button type="button" id="dkManualTimesClose" aria-label="Close without saving">✕</button></div><div class="dk-past-clock-grid">'+pastClockMarkup('dkManualEntryPicker','Entry Time')+pastClockMarkup('dkManualExitPicker','Exit Time')+'</div><p id="dkManualTimesStatus" class="dk-status" role="status"></p><small class="dk-muted">Manual times are reconciliation hints only. Original fills and P/L are retained.</small>';
panels.journal.append(manualTimesDialog);
const manualStillOpen=el('label',undefined,'dk-past-still-open');manualStillOpen.innerHTML='<input type="checkbox" id="dkManualStillOpen"> Still in trade';$('dkManualExitPickerHost').querySelector('.dk-past-clock-heading').append(manualStillOpen);
const manualEntryPicker=installPastClock('dkManualEntryPicker','Entry'),manualExitPicker=installPastClock('dkManualExitPicker','Exit');
function manualClockButton(host,id,label){const b=el('button',label);b.type='button';b.id=id;b.className='dk-manual-clock-action';$(host).append(b);return b;}
const manualSame=manualClockButton('dkManualExitPickerHost','dkManualSameTime','Same as entry'),
 manualClearEntry=manualClockButton('dkManualEntryPickerHost','dkManualEntryClear','Clear manual entry time'),
 manualClearExit=manualClockButton('dkManualExitPickerHost','dkManualExitClear','Clear manual exit time');
layout.textContent+='#dkManualTimesDialog .dk-manual-clock-action{width:100%;min-height:42px;margin-top:6px;font-size:13px}#dkManualTimesDialog .dk-head h2{flex:1;min-width:0}#dkManualTimesDialog .dk-head button{flex:none}';
let manualTimesSession=null;
function manualExitText(at){return C.etInput(at).replace('T',' ')+' ET';}
function manualTimesBasis(r){
 const entry=C.manualEntryAt(r),exit=C.manualExitAt(r),broker=r.brokerMatch?.trade,
 entryFallback=broker?.entryAt??r.fills?.entryAt??r.reportedEntryAt??r.recordedAt,
 exitFallback=broker?.exitAt??r.fills?.exits?.at(-1)?.at??null;
 return {entry,exit,entryFallback,exitFallback,entryEvent:C.manualEntryEvent(r)?.id??null,exitEvent:C.manualExitEvent(r)?.id??null,day:r.calendarDate};
}
function manualTimeValue(at){return Number.isFinite(at)?C.etInput(at):'';}
function updateManualExitClock(){
 const off=$('dkManualStillOpen').checked;
 $('dkManualExitPickerControls').inert=off;$('dkManualExitPickerControls').style.opacity=off?'.4':'';
 manualSame.disabled=off;
}
function openManualTimes(id){
 const r=visibleRecords().find(x=>x.id===id);if(!r||r.status!=='live'||manualTimesDialog.open)return;
 const basis=manualTimesBasis(r),entryDefault=manualTimeValue(basis.entry??basis.entryFallback),exitDefault=manualTimeValue(basis.exit??basis.exitFallback);
 const entrySaved=popupDraftRead('manual-entry|'+id),exitSaved=popupDraftRead('manual-exit|'+id),entryValue=entrySaved?.baseline===basis.entry&&typeof entrySaved.value==='string'?entrySaved.value:entryDefault,exitValue=exitSaved?.baseline===basis.exit&&typeof exitSaved.value==='string'?exitSaved.value:exitDefault;
 manualTimesSession={id,basis,entryDefault,exitDefault,clearEntry:entryValue==='',clearExit:exitValue===''&&!!exitDefault,exitSeeded:!!exitValue};
 resetPastClock(manualEntryPicker,entryValue||manualTimeValue(basis.entryFallback));
 resetPastClock(manualExitPicker,exitValue||manualTimeValue(basis.exitFallback)||entryDefault);
 $('dkManualStillOpen').checked=!exitValue&&!Number.isFinite(basis.exitFallback);
 $('dkManualStillOpen').disabled=Number.isFinite(basis.exitFallback);
 manualClearEntry.hidden=basis.entry===null;manualClearExit.hidden=basis.exit===null||!Number.isFinite(basis.exitFallback);
 updateManualExitClock();tell('dkManualTimesTitle','Edit Entry/Exit Time · '+(currentDetails(r).label||'Trade'));tell('dkManualTimesStatus','');manualTimesDialog.showModal();
}
function manualCurrentValues(){
 const p=manualTimesSession,entry=pickerTimestamp('dkManualEntryPicker'),exit=pickerTimestamp('dkManualExitPicker');
 return {entry:p.clearEntry&&entry===manualTimeValue(p.basis.entryFallback)?'':entry,exit:$('dkManualStillOpen').checked?'':p.clearExit&&exit===manualTimeValue(p.basis.exitFallback)?'':exit};
}
$('dkManualStillOpen').onchange=()=>{
 const p=manualTimesSession;if(!p)return;
 if(!$('dkManualStillOpen').checked&&!p.exitSeeded){resetPastClock(manualExitPicker,pickerTimestamp('dkManualEntryPicker'));p.exitSeeded=true;}
 p.clearExit=false;updateManualExitClock();
};
manualSame.onclick=()=>{if(!manualTimesSession||manualSame.disabled)return;try{const entry=pickerTimestamp('dkManualEntryPicker');C.pastTradeTimes(entry,entry);resetPastClock(manualExitPicker,entry);manualTimesSession.exitSeeded=true;manualTimesSession.clearExit=false;tell('dkManualTimesStatus','');}catch(e){tell('dkManualTimesStatus',e.message);}};
manualClearEntry.onclick=()=>{const p=manualTimesSession;if(!p)return;resetPastClock(manualEntryPicker,manualTimeValue(p.basis.entryFallback));p.clearEntry=true;tell('dkManualTimesStatus','Manual entry will be cleared on save.');};
manualClearExit.onclick=()=>{const p=manualTimesSession;if(!p)return;resetPastClock(manualExitPicker,manualTimeValue(p.basis.exitFallback));p.clearExit=true;tell('dkManualTimesStatus','Manual exit will be cleared on save.');};
function closeManualTimes(){
 const p=manualTimesSession;if(!p)return;
 const {entry,exit}=manualCurrentValues();
 const remember=(kind,value,initial,baseline)=>value===initial?popupDraftClear('manual-'+kind+'|'+p.id):popupDraftWrite('manual-'+kind+'|'+p.id,{baseline,value});
 if(!remember('entry',entry,p.entryDefault,p.basis.entry)||!remember('exit',exit,p.exitDefault,p.basis.exit)){tell('dkManualTimesStatus','Could not retain this time draft locally. Keep the window open.');return;}
 manualTimesSession=null;manualTimesDialog.close();
}
function saveManualTimes(){
 const p=manualTimesSession;if(!p)return;
 const r=visibleRecords().find(x=>x.id===p.id);
 if(!r||r.status!=='live'||JSON.stringify(manualTimesBasis(r))!==JSON.stringify(p.basis)){tell('dkManualTimesStatus','Record or timestamps changed. Close and reopen the editor.');return;}
 try{
  const {entry,exit}=manualCurrentValues(),now=Date.now();
  const entryAt=entry===p.entryDefault?p.basis.entry:entry?C.pastTradeTimes(entry,'',now).entryAt:null;
  let exitAt=p.basis.exit;
  if(exit!==p.exitDefault)exitAt=exit?C.pastTradeTimes(exit,'',now).entryAt:null;
  const events=[];
  // Monotonic event time protects the latest revision even when two edits are made within one millisecond.
  const at=Math.max(now,(C.manualEntryEvent(r)?.at??0)+1,(C.manualExitEvent(r)?.at??0)+1);
  if(entryAt!==p.basis.entry)events.push({id:uid(),kind:'manual_entry_time',at,entryAt,source:'user-reported entry; reconciliation only',text:entryAt===null?'Manual entry cleared; history retained.':'Manual entry time: '+manualExitText(entryAt)+' (not broker verified)'});
  if(exitAt!==p.basis.exit)events.push({id:uid(),kind:'manual_exit_time',at,exitAt,source:'user-reported final exit; reconciliation only',text:exitAt===null?'Manual exit time cleared; earlier versions retained.':'Manual final exit time: '+manualExitText(exitAt)+' (not broker verified)'});
  if(events.length){
   const candidate={...r,notes:[...(r.notes||[]),...events]};
   // Validate against the final pair, not the old opposite time.
   const entryError=entryAt!==null?C.validateManualEntry(candidate,entryAt,now):null,exitError=exitAt!==null?C.validateManualExit(candidate,exitAt,now):null;
   if(entryError||exitError)throw Error(entryError||exitError);
   if(entryAt!==null&&exitAt!==null&&exitAt<entryAt)throw Error('Exit cannot precede entry.');
   if(!persist({...store,records:store.records.map(x=>x.id===r.id?candidate:x)}))throw Error('Could not save times.');
  }
  popupDraftClear('manual-entry|'+r.id);popupDraftClear('manual-exit|'+r.id);manualTimesSession=null;manualTimesDialog.close();
  if(events.length){refreshRecords();refreshBroker();showCaptureReceipt('Entry/exit times saved','Original history retained');tell('dkJStatus','Manual times saved for reconciliation.');}
 }catch(e){tell('dkManualTimesStatus',e.message||String(e));}
}
$('dkManualTimesDone').onclick=saveManualTimes;$('dkManualTimesClose').onclick=closeManualTimes;manualTimesDialog.addEventListener('cancel',e=>{e.preventDefault();closeManualTimes();});
function manualExitHistory(r){const events=(r.notes||[]).filter(n=>n.kind==='manual_exit_time').slice().sort((a,b)=>b.at-a.at||String(b.id).localeCompare(String(a.id)));if(!events.length)return null;const d=el('details',undefined,'dk-details-history');d.append(el('summary','Manual exit time history · '+events.length));for(const n of events)d.append(el('p',manualExitText(n.at)+' · '+(n.exitAt===null?'Cleared':'Reported exit '+manualExitText(n.exitAt)),'dk-muted'));return d;}
// Both views reference the same journal records and broker reconciliation sequence.
function journalStatus(r,e){return window.DKDailyReview.reconciliation(r,e);}
function journalTitle(r,e){
 const f=r.rawBroker?r.fields:currentDetails(r),t=r.brokerMatch?.trade;
 return {label:e?.label||r.reconciledLabel||f.label||r.fields?.label||'Trade',instrument:t?.contract||f.instrument||'Instrument unknown',direction:t?.direction||f.direction||'Direction unknown',account:C.accountLabel(t?.accountLabel||t?.account||f.account||'')};
}
function journalTime(r){const at=cutoffOf(r);return Number.isFinite(at)?C.etInput(at).slice(11,19)+' ET':'Time unknown';}
function journalTradeRows(day,sequence=null,records=null){
 const seq=sequence||daySequence(day),linked=new Map(seq.entries.filter(e=>e.recordId).map(e=>[e.recordId,e]));
 const rows=(records||visibleRecords()).filter(r=>replayDateOf(r)===day).map(r=>({r,e:linked.get(r.id)}));
 for(const e of seq.entries){if(e.recordId&&rows.some(x=>x.r.id===e.recordId))continue;const t=e.trade;rows.push({e,r:{id:'raw-broker|'+t.id,rawBroker:true,status:'live',recordedAt:t.entryAt,calendarDate:day,reconciledLabel:e.label,fields:{direction:t.direction,instrument:t.instrument,account:t.accountLabel||C.accountKey(t.account)},brokerMatch:{trade:t,sourceIds:e.sourceIds}}});}
 return {rows:rows.sort((a,b)=>cutoffOf(b.r)-cutoffOf(a.r)||a.r.id.localeCompare(b.r.id)),excluded:seq.excluded||[]};
}
function addTradeNoteBlock(root,title,text,meta){
 const b=el('section',undefined,'dk-journal-note-block');b.append(el('h4',title));if(meta)b.append(el('small',meta,'dk-muted'));b.append(el('p',String(text||'No notes recorded.'),'dk-journal-note-text'));root.append(b);
}
function appendPostTradeReviewNotes(root,r,{editable=false,origin='replay'}={}){
 const section=el('section',undefined,'dk-journal-note-block'),list=el('div'),status=el('p',undefined,'dk-status');
 section.append(el('h4','Trade review notes'),el('p','Follow-up observations — not original entry evidence. Actual submission time and source are retained.','dk-muted'),list);
 function renderNotes(record){
  list.replaceChildren();const notes=C.postTradeReviewNotes(record);
  if(!notes.length)list.append(el('p','No review notes saved yet.','dk-muted'));
  for(const n of notes){
   const item=el('div',undefined,'dk-record'),when=C.etInput(n.at).replace('T',' ')+' ET',replayAt=Number.isFinite(n.replayCursorAt)?' · Replay at '+C.etInput(n.replayCursorAt).replace('T',' ')+' ET':'';
   const source=n.origin==='order_entry'?'Order Entry':n.origin==='replay'||String(n.source||'').includes('replay')?'Replay':'Source unknown';const exit=n.tradeExitAtAtNote??record.brokerMatch?.trade?.exitAt??C.manualExitAt(record),delta=Number.isFinite(exit)?Math.round((n.at-exit)/1000):null;const offset=delta===null?'':(' · '+Math.abs(delta)+'s '+(delta<0?'before':'after')+' recorded exit');item.append(el('small',source+' · '+when+replayAt+offset,'dk-muted'),el('p',n.text,'dk-journal-note-text'));list.append(item);
  }
 }
 renderNotes(r);
 if(editable){
  if(r.rawBroker){section.append(el('p','Reconcile this execution with a journal entry or add journal details before saving a review note.','dk-muted'));}
  else {
   const key='dk-post-trade-review-draft|'+(origin==='order_entry'?'order|':'')+r.id,input=el('textarea'),save=el('button','Submit Note','dk-primary');
   save.classList.add('dk-note-submit');save.dataset.noteSubmit='true';save.textContent='✓ Submit Note';input.rows=4;input.placeholder=origin==='order_entry'?'Immediate thoughts, feelings, observations…':'What did I notice in replay? What can I improve?';input.dataset.dkReviewRecord=r.id;input.setAttribute('aria-label','Post-trade review note');status.id=origin==='replay'?'dkReplayReviewStatus':'dkOrderReviewStatus';save.type='button';status.setAttribute('role','status');
   const replayAt=origin==='replay'&&Number.isFinite(cursor)?cursor*1000:null;
   try{input.value=localStorage.getItem(key)||'';}catch{}
   const reviewBuffer=C.createTextSaveBuffer(()=>{try{localStorage.setItem(key,input.value);return true;}catch{status.textContent='Review draft not saved locally. Keep this editor open or submit the note.';return false;}});
   reviewTextBuffers.set(input,reviewBuffer);
   let reviewTimer,composingReview=false;
   const cancelReviewIdle=()=>clearTimeout(reviewTimer);
   const scheduleReviewIdle=()=>{
    cancelReviewIdle();
    if(origin!=='order_entry'||composingReview||!input.value.trim()||window.DKTradeLabDictation?.isBusy(input))return;
    const value=input.value,owner=localStorage.getItem('dk-trade-lab-owner-v1');
    reviewTimer=setTimeout(()=>{
     if(input.isConnected&&input.closest('dialog')?.open&&!document.hidden&&localStorage.getItem('dk-trade-lab-owner-v1')===owner&&input.value===value&&!composingReview&&!window.DKTradeLabDictation?.isBusy(input))save.onclick();
    },5000);
   };
   input.addEventListener('input',()=>{reviewBuffer.mark();scheduleReviewIdle();});
   input.addEventListener('dk-voice-start',cancelReviewIdle);
   input.addEventListener('dk-voice-added',scheduleReviewIdle);
   input.addEventListener('compositionstart',()=>{composingReview=true;cancelReviewIdle();});
   input.addEventListener('compositionend',()=>{composingReview=false;scheduleReviewIdle();});
   input._cancelReviewIdle=cancelReviewIdle;
   input.addEventListener('blur',()=>reviewBuffer.flush());
   save.onclick=()=>{
    cancelReviewIdle();
    if(!input.value.trim())return;
    try{
     if(window.DKTradeLabDictation?.isBusy(input))throw Error('Finish dictating before saving this review note.');
     const current=visibleRecords().find(x=>x.id===r.id);if(!current)throw Error('Journal record no longer available.');
     const n=C.makePostTradeReviewNote(current,input.value,Date.now(),uid(),replayAt,origin);
     if(!persist({...store,records:store.records.map(x=>x.id===current.id?{...x,notes:[...(x.notes||[]),n]}:x)}))throw Error('Could not save review note. Your input has been retained.');
     reviewBuffer.cancel();input.value='';try{localStorage.removeItem(key);}catch{}
     renderNotes(store.records.find(x=>x.id===current.id)||current);clearTimeout(status._dkTimer);clearTimeout(status._dkFadeTimer);status.classList.remove('dk-fading');status.classList.add('dk-review-saved');status.textContent=origin==='order_entry'?'✓ Note submitted':'Review note saved · '+C.etInput(n.at).replace('T',' ')+' ET';status._dkTimer=setTimeout(()=>{status.classList.add('dk-fading');status._dkFadeTimer=setTimeout(()=>{status.textContent='';status.classList.remove('dk-fading','dk-review-saved');},240);},3000);showCaptureReceipt('Review note saved',origin==='order_entry'?'Order Entry':'Replay');if(origin==='replay')renderTradeThesis(selectedRecord());const btn=[...$('dkRecords').querySelectorAll('[data-review-id]')].find(b=>b.dataset.reviewId===r.id);if(btn)btn.textContent='Review Notes ('+C.postTradeReviewNotes(store.records.find(x=>x.id===r.id)).length+')';
    }catch(e){clearTimeout(status._dkTimer);clearTimeout(status._dkFadeTimer);status.classList.remove('dk-fading','dk-review-saved');status.textContent=e.message||String(e);}
   };
   const composer=el('div',undefined,'dk-note-composer');composer.append(input,save,status);section.append(composer);
  }
 }
 root.append(section);
}
function appendTradeNarrationTimeline(root,r){
 const timeline=C.tradeNarrationTimeline(r);if(!timeline.length)return;
 const section=el('section',undefined,'dk-journal-note-block');section.append(el('h4','Timestamped trade notes'));
 for(const n of timeline){const item=el('div',undefined,'dk-record');item.append(el('small',C.etInput(n.at).replace('T',' ')+' ET'+(n.copiedFromAnotherCapture?' · copied from earlier capture':n.retrospective?' · retrospective note':''),'dk-muted'),el('p',n.text,'dk-journal-note-text'));section.append(item);}
 root.append(section);
}

 function aiValue(value){return Array.isArray(value)?(value.length?value.join(' · '):'None recorded'):value===null||value===undefined||value===''?'Unknown / not recorded':value==='TrendBull'?'Trend ↑':value==='TrendBear'?'Trend ↓':typeof value==='boolean'?(value?'NO TRADE':'Not blocked'):String(value);}
 function aiClass(value){return String(value||'').replaceAll('_',' ');}
 function appendAIReviewComparison(root,r){
  if(r.rawBroker)return;
  const box=el('section',undefined,'dk-journal-note-block');box.dataset.aiReviewComparison=r.id;root.append(box);
  function render(){
   const latest=visibleRecords().find(x=>x.id===r.id)||r,review=R.aiSummary(latest),table=el('table',undefined,'dk-journal-table'),head=el('thead'),tr=el('tr'),body=el('tbody'),wrap=el('div',undefined,'dk-journal-table-scroll');
   box.replaceChildren(el('h4','AI Review · original vs reviewed'),el('p','Approved values are separate retrospective classifications, not changes to your original trade or chart timeline.','dk-muted'));
   for(const name of ['Field','Original','AI reviewed'])tr.append(el('th',name));head.append(tr);
   for(const [key,label] of Object.entries(R.aiLabels)){
    const row=el('tr'),value=Object.hasOwn(review.reviewed,key)?aiValue(review.reviewed[key]):review.conflicts.includes(key)?'Conflict — unresolved':'Not reviewed';
    row.append(el('td',label),el('td',aiValue(review.original[key])),el('td',value,Object.hasOwn(review.reviewed,key)?'dk-state-amber':'dk-muted'));body.append(row);
   }
   table.append(head,body);wrap.append(table);box.append(wrap);
   for(const [field,a] of Object.entries(review.active)){
    const detail=el('details',undefined,'dk-record');detail.append(el('summary',R.aiLabels[field]+' · '+aiClass(a.classification)+' · '+a.confidence+' confidence'),el('p',a.reason),el('p','Entry cutoff '+C.etInput(a.cutoffAt).replace('T',' ')+' ET · reviewed '+C.etInput(a.reviewedAt).replace('T',' ')+' ET','dk-muted'));
    for(const e of a.evidence)detail.append(el('p',C.etInput(e.at).replace('T',' ')+' ET · '+e.kind+' · '+e.reference,'dk-muted'));box.append(detail);
   }
   for(const field of [...Object.keys(review.active),...review.conflicts]){
    const b=el('button',review.conflicts.includes(field)?'Resolve conflict: revert '+R.aiLabels[field]:'Revert reviewed '+R.aiLabels[field]);b.type='button';b.onclick=()=>{
     try{const current=visibleRecords().find(x=>x.id===r.id);if(!current)throw Error('Record no longer active.');if(!flushLocalHandoff())throw Error('Save pending notes first.');
      const fresh=visibleRecords().find(x=>x.id===r.id);if(!fresh)throw Error('Record no longer active.');
      const note=R.aiUndo(fresh,field,review.heads[field],Date.now(),uid());
      if(!persist({...store,records:store.records.map(x=>x.id===r.id?{...x,notes:[...(x.notes||[]),note]}:x)}))throw Error('Review reversal not saved.');
      render();renderJournalTrades();showCaptureReceipt('AI review reverted','Original and review history retained');
     }catch(e){box.append(el('p',e.message||String(e),'dk-status'));}
    };box.append(b);
   }
   if(review.history.length){const history=el('details',undefined,'dk-record');history.append(el('summary','AI review history · '+review.history.length));for(const n of review.history.slice().reverse())history.append(el('p',C.etInput(n.at).replace('T',' ')+' ET · '+R.aiLabels[n.ai.field]+' · '+n.ai.action+(n.ai.action==='undo'?'':' · '+aiValue(n.ai.original)+' → '+aiValue(n.ai.reviewed)+' · '+aiClass(n.ai.classification)+' · '+n.ai.reason),'dk-muted'));box.append(history);}
  }
  render();
 }
 function renderAIImport(rows){
  const host=$('dkAIReviewPreview');host.replaceChildren();
  const choices=[];let duplicates=0;
  for(const item of rows){
   const p=item.proposal,r=visibleRecords().find(x=>x.id===p.recordId),card=el('div',undefined,'dk-record');
   const identity='Trade '+(r?.fields?.label||p.recordId)+' · '+R.aiLabels[p.field];
    const replay=el('button','Review at entry →');replay.type='button';replay.dataset.aiReviewReplay=p.recordId;replay.setAttribute('aria-label','Review '+identity+' at broker entry in Replay');
    const entry=el('strong','Entry · '+C.etInput(p.cutoffAt).replace('T',' ')+' ET');entry.dataset.aiReviewEntry=String(p.cutoffAt);
    const entryRow=el('div',undefined,'dk-actions');entryRow.append(entry,replay);
    replay.onclick=()=>{const fresh=visibleRecords().find(x=>x.id===p.recordId);if(!fresh||fresh.brokerMatch?.trade?.entryAt!==p.cutoffAt){tell('dkAIReviewStatus','Broker entry changed; re-open the corrections file.');return;}if(!show('replay',{day:C.etDate(p.cutoffAt),id:p.recordId}))return;aiReviewReturn={day:aiPreviewDay,card,replay};$('dkAIReviewReturn').hidden=false;};
    card.append(el('strong',identity),entryRow,el('p',aiValue(p.original)+' → '+aiValue(p.reviewed)),el('small',aiClass(p.classification)+' · '+p.confidence+' confidence','dk-muted'),el('p',p.reason));
   const evidence=el('details');evidence.append(el('summary','Pre-entry evidence'));for(const e of p.evidence)evidence.append(el('p',C.etInput(e.at).replace('T',' ')+' ET · '+e.kind+' · '+e.reference,'dk-muted'));card.append(evidence);
   if(item.duplicate){duplicates++;card.append(el('p','Already processed — no duplicate write.','dk-muted'));}
   else{const label=el('label','Decision '),select=el('select');for(const [val,name] of [['skip','Skip'],['approve','Approve'],['reject','Reject']]){const option=el('option',name);option.value=val;select.append(option);}select.setAttribute('aria-label','Trade '+(r?.fields?.label||'')+' '+R.aiLabels[p.field]+' decision');label.append(select);card.append(label);choices.push({p,select});}
   host.append(card);
  }
  tell('dkAIReviewStatus',choices.length+' proposed fields · '+duplicates+' previously processed. Nothing saved until you apply decisions.');
  if(!choices.length)return;
  const actions=el('div',undefined,'dk-actions'),high=el('button','Select high-confidence'),all=el('button','Approve all'),apply=el('button','Apply decisions','dk-primary'),cancel=el('button','Cancel');
  for(const b of [high,all,apply,cancel])b.type='button';
  high.onclick=()=>{for(const x of choices)x.select.value=x.p.confidence==='high'?'approve':'skip';};
  all.onclick=()=>{for(const x of choices)x.select.value='approve';};
  cancel.onclick=()=>{aiPreview=null;aiPreviewDay=null;clearAIReviewReturn();host.replaceChildren();tell('dkAIReviewStatus','Preview discarded. No changes saved.');};
  apply.onclick=()=>{
   try{
    const selected=choices.filter(x=>x.select.value!=='skip');if(!selected.length)throw Error('Choose at least one approval or rejection.');
    if(!aiPreview||aiPreviewDay!==$('dkJournalDay').value)throw Error('Journal date or preview changed.');
    if(!flushLocalHandoff())throw Error('Save pending notes before applying review.');
    const fresh=R.aiPacket(aiPreview,visibleRecords(),aiPreviewDay),byKey=new Map(fresh.map(x=>[x.proposal.recordId+'|'+x.proposal.field,x])),notes=new Map(),now=Date.now();
    for(const x of selected){const p=x.p,item=byKey.get(p.recordId+'|'+p.field),record=visibleRecords().find(r=>r.id===p.recordId);if(!item||item.duplicate||!record)throw Error('Review changed after preview; re-open the file.');
     const note=R.aiDecision(record,item.proposal,x.select.value,now,uid());if(!notes.has(record.id))notes.set(record.id,[]);notes.get(record.id).push(note);
    }
    if(!persist({...store,records:store.records.map(r=>notes.has(r.id)?{...r,notes:[...(r.notes||[]),...notes.get(r.id)]}:r)}))throw Error('No review decisions saved; storage unavailable.');
    const count=selected.length;aiPreview=null;aiPreviewDay=null;clearAIReviewReturn();host.replaceChildren();tell('dkAIReviewStatus',count+' decisions saved. Original observations and broker data preserved.');renderJournalTrades();showCaptureReceipt('AI review decisions saved',count+' fields · original records preserved');
   }catch(e){tell('dkAIReviewStatus',e.message||String(e));}
  };
  actions.append(high,all,apply,cancel);host.append(actions);
 }

function appendAdditionalTradeNotes(root,r,t,{reviewEditor=false}={}){
 const original=String(t.notes||'').trim(),submission=String(r.fields?.notes||'').trim();
 if(submission&&submission!==original)addTradeNoteBlock(root,'Notes saved at submission',submission,C.etInput(r.recordedAt).replace('T',' ')+' ET · timing not assumed pre-entry');
 const rev=latestDetails(r),latest=String(rev?.fields?.notes||'').trim();
 const revisedState=correctedMarketState(r);
 if(revisedState){const block=el('section',undefined,'dk-journal-note-block');block.append(el('h4','Corrected market state · retrospective'),historicalStateSummary(revisedState.state),el('small',C.etInput(revisedState.recordedAt??rev.at).replace('T',' ')+' ET · original observations retained','dk-muted'));root.append(block);}
 if(rev&&latest!==submission&&latest!==original)addTradeNoteBlock(root,'Revised trade notes',latest||'(Notes cleared in this revision; earlier text retained.)',C.etInput(rev.at).replace('T',' ')+' ET · retrospective edit');
 const versions=detailsRevisions(r).filter(n=>n.fields?.notes!==undefined);
 if(versions.length){const d=el('details',undefined,'dk-journal-note-block');d.append(el('summary','Trade note revision history · '+versions.length));for(const n of versions.slice().reverse())addTradeNoteBlock(d,'Saved revision',n.fields.notes||'(Blank)',C.etInput(n.at).replace('T',' ')+' ET · retrospective');root.append(d);}
 for(const n of (r.notes||[]).filter(n=>!['journal_details_revision','manual_exit_time','manual_entry_time','broker_mapping','independent_review','post_trade_review','trade_narration','ai_review_correction'].includes(n.kind)&&typeof n.text==='string'&&n.text.trim()).sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id))))addTradeNoteBlock(root,'Follow-up note',n.text,Number.isFinite(n.at)?C.etInput(n.at).replace('T',' ')+' ET · follow-up, not original entry evidence':'Follow-up · time unknown');
 appendAIReviewComparison(root,r);appendTradeNarrationTimeline(root,r);appendPostTradeReviewNotes(root,r,{editable:reviewEditor});
}
function openJournalTrade(r,e){
 const x=journalRowInfo({r,e}),name=x.name,status=x.status,t=R.thesis(r),f=t.originalFields||{},head=el('div',undefined,'dk-head'),close=el('button','✕');close.type='button';close.setAttribute('aria-label','Close trade details');close.onclick=()=>journalDialog.close();
 head.append(el('h3','Trade '+name.label+' · '+x.side+' · '+x.contract),close);
 journalDialog.replaceChildren(head,el('p',[x.day+' ET',name.account,status.label].filter(Boolean).join(' · '),'dk-muted'));
 const execution=el('section',undefined,'dk-journal-note-block'),rrInfo=window.DKDailyReview.realizedInfo(x),realized=rrInfo.result;execution.append(el('h4','Execution details'));
 function facts(root,items){const grid=el('div',undefined,'dk-journal-popup-grid');for(const [label,value,cls,tip] of items){const cell=el('div');cell.append(el('small',label,'dk-muted'),el('strong',value==null||value===''?'—':String(value),cls||stateFieldTone(label,value)));if(tip)cell.title=tip;grid.append(cell);}root.append(grid);}
 facts(execution,[
  ['Side',x.side,tone(name.direction),x.sideDetail],['Underlying direction',name.direction],['Quantity',x.qty],
  ['Realized R',realized?.text||'—'],
  ['Net P&L',journalMoney(x.net,x.currency,true),x.net>0?'dk-good':x.net<0?'dk-bad':''],
  ['Entry price',journalPrice(x.entryPx)],['Exit price',journalPrice(x.exitPx)],['Account',x.account],
  ...(x.option?[['Option type',x.option.right==='P'?'Put':'Call'],['Strike',x.option.strike],['Expiry',x.option.expiry]]:[])
 ]);
 execution.append(el('p',x.sourceVerified?(x.closed?'Closed broker execution; net P&L as imported.':x.open?'Open or missing final exit; † last recorded exit is not confirmed closed.':'Broker execution linked, but closed net P&L is unavailable.'):'* Entry/exit times and prices may be reported or manual, not verified broker fills. Missing fields remain unknown.','dk-muted'));
 if(realized)execution.append(el('p','1R = $'+realized.risk.toFixed(2)+' USD · '+realized.basis,'dk-muted'));else execution.append(el('p','RR unavailable: '+rrInfo.reason,'dk-muted'));
 if(x.sideDetail)execution.append(el('p',x.sideDetail,'dk-muted'));
 journalDialog.append(execution);
 if(r.rawBroker){
  journalDialog.append(el('p','Imported execution only. No linked trade notes or saved market state.','dk-muted'));
  if(e?.status==='suggested'||e?.status==='ambiguous'||e?.status==='conflict')journalDialog.append(el('p','Review proposed or conflicting links in Settings. No match is confirmed automatically.','dk-muted'));
 }else{
  const basis=t.basis==='frozen_before_reported_entry'?'Frozen plan before entry':t.basis==='retrospective_or_late'?'Retrospective or late — not original pre-entry evidence':t.basis==='frozen_plan_fill_unverified'?'Frozen plan · fill time unverified':t.basis==='recorded_before_reported_entry'?'Recorded before reported entry':t.basis==='at_opportunity_decision'?'Opportunity observation':'Saved entry observation · timing unverified';
  const context=el('section',undefined,'dk-journal-note-block');context.append(el('h4',r.retrospective?'Retrospective trade thesis & recalled state':'Original trade thesis & market state'),el('p',basis,'dk-muted'));
  facts(context,[['Thesis',t.strategy],...(t.states||[]).map(state=>[state.label,state.value])]);
  context.append(savedStateButton(r,{afterSave:fresh=>{if(fresh&&journalDialog.open){journalDialog.close();openJournalTrade(fresh,e);}}}));
  const setup=el('details');setup.append(el('summary','Entry setup & confluence'));
  facts(setup,[['Setup',f.pattern],['Location',f.location],['Reference',f.reference],['Entry basis',f.entryBasis],['Expected move',f.expectedMove],['Observed effort',R.effortSummary(f)],['Effort attempt',f.effortAttempt],['Effort status',f.effortStatus],['Approach',f.approachQuality],['Legacy effort',R.effortDescription(f.effort)],['Failure scope (legacy)',f.effortScope],[f.confluenceIndex||'SPX',C.spxSummary(f)],['Room (legacy)',f.room],['Invalidation (legacy)',f.invalidation],['Plan underlying',f.tradePlanPriceSource?f.tradePlanSymbol:null],['Strike',f.plannedStrike],[f.instrument==='0DTE'?'Planned entry (underlying)':'Planned entry',f.plannedEntry],['Planned premium entry',f.plannedPremiumEntry],['Planned loss (%)',f.plannedLossPct],['Stress loss multiple',f.stressLossMultiple],['Stress loss (%)',f.stressedStopPct],['Max loss USD',f.maxLossUsd],['Lotto',f.lottoMode==='true'?'Yes':null],['Recommended QTY',f.recommendedQuantity],['Trade QTY',f.plannedTradeQuantity],['Planned stress loss USD',f.plannedStressLossUsd],['Stop distance',f.executionStopPoints],['Execution stop',f.executionStopPrice],['Structural invalidation',f.structuralInvalidationPrice],['Invalidation basis',f.invalidationBasis],['TP1',f.tp1],['TP2',f.tp2],['Confluence',f.confluence?.join(', ')],...(gexWallLabel(f)?[['GEX wall',gexWallLabel(f)]]:[])]);
  context.append(setup);journalDialog.append(context);
  addTradeNoteBlock(journalDialog,'Original trade notes',t.notes,basis);appendAdditionalTradeNotes(journalDialog,r,t);
 }
 const footer=el('div',undefined,'dk-journal-popup-footer'),times=el('div',undefined,'dk-journal-time-row'),actions=el('div',undefined,'dk-actions dk-journal-popup-actions'),replay=el('button','Open in Replay →','dk-primary');
 for(const [kind,at,mark] of [['Entry',x.inAt,x.sourceVerified?'':'*'],['Exit',x.exit,Number.isFinite(x.exit)&&!x.sourceVerified?'*':x.open&&Number.isFinite(x.exit)?'†':'']]){
  const cell=el('div',undefined,'dk-journal-time-cell'),caption=el('small',kind+' (ET)','dk-muted');cell.append(caption,el('strong',journalClock(at)+mark));if(!r.rawBroker&&r.status==='live'){const btn=el('button',(kind==='Entry'?C.manualEntryAt(r):C.manualExitAt(r))===null?'Add time':'Edit time');btn.type='button';btn.setAttribute('aria-label',(btn.textContent)+' · '+kind+' time');btn.onclick=()=>{if(!saveDailyNote())return;journalDialog.close();(kind==='Entry'?openManualEntry:openManualExit)(r.id);};cell.append(btn);}times.append(cell);
 }replay.type='button';replay.onclick=()=>{if(!saveDailyNote())return;journalDialog.close();show('replay',{day:replayDateOf(r),id:r.id});};actions.append(replay);
 if(r.rawBroker&&e?.status==='unlogged'){const add=el('button','Add journal details');add.type='button';add.onclick=()=>{if(!saveDailyNote())return;journalDialog.close();journalBrokerTrade(e.trade);};actions.append(add);}
 else if(!r.rawBroker){const edit=el('button','Edit trade details');edit.type='button';edit.onclick=()=>{if(!saveDailyNote())return;journalDialog.close();editJournalDetails(r.id);};const archive=el('button','Archive','dk-archive-record');archive.type='button';archive.dataset.journalArchive=r.id;archive.onclick=()=>archiveJournalRecord(r,{fromJournal:true,brokerVerified:!!r.brokerMatch||!!(e?.recordId===r.id&&e?.trade&&x.sourceVerified)});actions.append(edit,archive);}
 footer.append(times,actions);journalDialog.append(footer);journalDialog.showModal();
}
// Canonical history: one row per linked record or unlinked broker campaign. No guessed fills.
function journalHistoryRows(){
 const records=visibleRecords(),trades=brokerRows(),byDay=new Map(),recordsByDay=new Map(),dates=new Set();
 for(const r of records){const day=replayDateOf(r);dates.add(day);if(!recordsByDay.has(day))recordsByDay.set(day,[]);recordsByDay.get(day).push(r);}
 for(const t of trades){if(!Number.isFinite(t.entryAt))continue;const day=C.etDate(t.entryAt);dates.add(day);if(!byDay.has(day))byDay.set(day,[]);byDay.get(day).push(t);}
 const minutes=Math.min(15,Math.max(1,Number($('dkBrokerTolerance')?.value)||3)),rows=[],excluded=[];
 for(const day of [...dates].sort().reverse()){
  const recs=recordsByDay.get(day)||[],seq=window.DKTradeLabBroker.sequence(byDay.get(day)||[],recs,minutes),result=journalTradeRows(day,seq,recs);
  for(const x of result.rows)rows.push({...x,day});
  for(const x of result.excluded)excluded.push({...x,day});
 }
 return {rows,excluded};
}
function journalThesisInfo(r){
 const t=R.thesis(r),review=R.aiSummary(r),mode=$('dkAIReviewMode')?.value,useAI=mode!=='original',compare=mode==='compare',active=useAI?review.reviewed:{},conflicts=useAI?review.conflicts:[];
 const has=k=>Object.hasOwn(active,k),value=(k,fallback)=>conflicts.includes(k)?null:has(k)?active[k]:fallback;
 const strategy=value('thesis',t.strategy)||'',retrospective=!!r.retrospective,known=!!strategy,reviewed=Object.keys(active).length>0,conflicted=conflicts.length>0;
 const group=known?strategy+(retrospective&&!has('thesis')?' (retrospective)':''):'Unclassified';
 const values=Object.fromEntries((t.states||[]).map(x=>[x.label,x.value])),originalValues={...values};
 for(const [key,label] of Object.entries({htf:'HTF',regime:'Regime',leg:'Leg',lean:'Lean',pressure:'Pressure'})){const v=value(key,values[label]);values[label]=key==='regime'&&v==='TrendBull'?'Trend ↑':key==='regime'&&v==='TrendBear'?'Trend ↓':v;}
 if(has('noTrade')||conflicts.includes('noTrade'))values.Filter=value('noTrade',null)===true?'NO TRADE':value('noTrade',null)===false?'CHOP / not blocked':null;
 const direction={Bullish:'↑',Bearish:'↓',Up:'↑',Down:'↓',Long:'↑',Short:'↓',Neutral:'—',Rotational:'↔',Range:'Range',Transition:'Trans.','Trend ↑':'Trend ↑','Trend ↓':'Trend ↓'};
 const short=v=>v==null?'?':direction[v]||String(v);
 const hasState=['HTF','Regime','Leg','Lean','Pressure'].some(k=>values[k]!=null);
 const parts=hasState?[['HTF','HTF '],['Regime',''],['Leg','Leg '],['Lean','Lean '],['Pressure','P '],...(values.Filter==='NO TRADE'?[['Filter','']]:[])].map(([label,prefix])=>({text:prefix+(compare&&values[label]!==originalValues[label]?short(originalValues[label])+' → '+short(values[label]):short(values[label])),value:values[label],title:label+': '+(values[label]??'Unknown')+(compare?' · original '+(originalValues[label]??'Unknown'):'')})):[];
 const summary=hasState?parts.map(p=>p.text).join(' · '):'—';
 const timing=t.basis==='frozen_before_reported_entry'?'Frozen before entry':t.basis==='recorded_before_reported_entry'?'Recorded before reported entry':retrospective?'Retrospective':t.basis==='no_journal'?'No original journal':'Timing not verified / late';
 return {group,strategy,display:compare&&has('thesis')&&strategy!==(t.strategy||'')?(t.strategy||'Unknown')+' → '+(strategy||'Unknown'):known?strategy+(retrospective&&!has('thesis')?' (retro)':''):'—',regime:values.Regime||'Unknown',summary,parts,hasState,timing,reviewed,conflicted,preEntry:t.basis==='frozen_before_reported_entry'||t.basis==='recorded_before_reported_entry',detail:[timing,reviewed?'AI-reviewed fields: '+Object.keys(active).join(', ')+'; other fields original':useAI?'Original (no approved review)':'Original view',conflicted?'Review conflict: '+conflicts.join(', '):null,...Object.entries(values).map(([k,v])=>k+': '+(v??'Unknown'))].filter(Boolean).join(' · ')};
}
function journalRowInfo(x){
 const {r,e}=x,n=journalTitle(r,e),t=e?.trade||r.brokerMatch?.trade||null,f=currentDetails(r),thesis=journalThesisInfo(r),status=journalStatus(r,e);
 // The broker parser's net field already includes reported cash costs. Never infer a manual trade's P&L.
 // Topstep CSV contains no currency column; the app's Topstep futures accounts are USD.
 const currency=t?(t.currency?String(t.currency).toUpperCase():t.broker==='Topstep'?'USD':''):'';
 const sourceVerified=!!e?.trade&&e.status!=='conflict'&&!t?.uncertainStart&&!t?.unresolved;
 const closed=sourceVerified&&Number.isFinite(t.exitAt)&&Number.isFinite(t.net)&&(t.broker==='Topstep'||t.status==='closed')&&!!currency;
 const round=v=>Math.round((v+Math.sign(v)*Number.EPSILON)*100)/100;
 const net=closed?round(t.net):null,qty=t?.quantity??t?.entryQuantity??null;
 const option=t?.option||C.optionForRecord(r)||C.optionFromText(f.contract),contract=option?option.underlying+' '+option.strike+option.right:t?.contract||f.contract||f.instrument||'—';
 const isOption=!!option||['0DTE','Options'].includes(t?.instrument||f.instrument),openingSide=t?.fills?.[0]?.side,knownDirection=['Long','Short'].includes(n.direction),right=option?.right==='C'?'CALL':option?.right==='P'?'PUT':null;
 const side=isOption?(right?(openingSide==='SELL'?'SELL '+right:openingSide==='BUY'?right:right+'*'):(knownDirection?n.direction.toUpperCase()+' bias':'—')):knownDirection?n.direction.toUpperCase():'—';
 const sideDetail=isOption?(right?(openingSide==='SELL'?'Sold to open':openingSide==='BUY'?'Bought to open':'Opening buy/sell side not verified')+' · '+right+(knownDirection?' · recorded '+n.direction.toLowerCase()+' underlying direction':''):'Call/put and opening buy/sell side unknown; showing recorded underlying direction only'):t?'Verified broker futures direction':'Recorded futures direction · not broker verified';
 const exit=t&&Number.isFinite(t.exitAt)?t.exitAt:C.manualExitAt(r)??r.fills?.exits?.at(-1)?.at??null;
 const accountKey=t?.accountLabel||t?.account||f.account||'';
 const inAt=cutoffOf(r);
 return {...x,day:x.day||C.etDate(inAt),name:n,status,thesis,accountKey,account:n.account||'—',contract,option,side,sideDetail,inAt,exit,qty,entryPx:t?.entryPrice??r.fills?.entryPrice??null,exitPx:t?.exitPrice??null,net,currency,closed,open:t?.status==='open_or_missing_exit',sourceVerified,executionId:e?.tradeId||null,instrument:t?.instrument||f.instrument||'Unknown'};
}
function journalMoney(value,currency,withCode=false){if(!Number.isFinite(value))return '—';const prefix=value<0?'−':value>0?'+':'';return prefix+'$'+Math.abs(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+(withCode&&currency?' '+currency:'');}
function journalPrice(v){return Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:4}):'—';}
function journalClock(at){return Number.isFinite(at)?C.etInput(at).slice(11,16):'—';}
function journalTable(host,rows){
 host.replaceChildren();
 if(!rows.length){host.append(el('p','No matching saved trade records.','dk-muted'));return;}
 const D=window.DKDailyReview,headers=D.columns('history'),wrap=el('div',undefined,'dk-journal-table-scroll'),table=el('table',undefined,'dk-journal-table'),head=D.columnHeader(el,headers),body=el('tbody');
 for(const x of rows){
  const {r,e,name,status,thesis}=x,tr=el('tr');
  function cell(text,cls='',title=''){const td=el('td',text,cls);td.dataset.journalColumn=headers[tr.children.length];if(title)td.title=title;tr.append(td);return td;}
  cell(x.day,'dk-journal-muted');
  const tradeCell=cell(undefined),link=el('button',name.label,'dk-journal-link');link.type='button';link.setAttribute('aria-label','Open trade '+name.label+' notes');link.onclick=()=>openJournalTrade(r,e);
  tradeCell.append(link);cell(undefined,'dk-reconcile-cell').append(D.statusMark(x,el));
  cell(x.side,tone(x.name.direction),x.sideDetail);
  cell(thesis.display+(thesis.conflicted?' · conflict':thesis.reviewed?' · AI':''),'',thesis.detail);
  const stateCell=cell(undefined,'dk-market-compact',thesis.detail);
  if(thesis.hasState){appendStateValues(stateCell,thesis.parts);if(!thesis.preEntry)stateCell.append(el('span',' *','dk-state-neutral'));}else stateCell.append(el('span','—','dk-state-neutral'));
  tr.addEventListener('click',event=>{if(!event.target.closest('button,a,select,input'))openJournalTrade(r,e);});tr.style.cursor='pointer';
  const entry=cell(journalClock(x.inAt)+(!x.sourceVerified?'*':''),'dk-journal-muted',C.etInput(x.inAt).replace('T',' ')+' ET'+(!x.sourceVerified?' · decision or reported time; not broker verified':''));
  cell(journalClock(x.exit)+(Number.isFinite(x.exit)&&!x.sourceVerified?'*':x.open&&Number.isFinite(x.exit)?'†':''),'dk-journal-muted',Number.isFinite(x.exit)?C.etInput(x.exit).replace('T',' ')+' ET'+(!x.sourceVerified?' · unverified':x.open?' · last recorded exit, not confirmed closed':''):'Exit unavailable');
  cell(x.account,'dk-journal-muted');
  cell(x.contract,'',x.option?'Expiry: '+x.option.expiry:x.contract);
  cell(x.qty==null?'—':String(x.qty),'dk-journal-num',x.qty==null?'Quantity unavailable':'Total opening quantity');
  cell(journalPrice(x.entryPx),'dk-journal-num',x.sourceVerified?'Broker entry price':'Manual or unavailable');cell(journalPrice(x.exitPx),'dk-journal-num','Broker average exit price, if available');
  cell(journalMoney(x.net,x.currency,true),'dk-journal-num '+(x.net>0?'dk-good':x.net<0?'dk-bad':'dk-journal-muted'),x.closed?'Closed broker execution; net as imported':'Unknown / ineligible; not breakeven');

  const rrInfo=D.realizedInfo(x),rr=rrInfo.result;cell(rr?.text||'—','dk-journal-num '+(rr?.value>0?'dk-good':rr?.value<0?'dk-bad':'dk-journal-muted'),rr?'Broker net P&L ÷ risk · '+rr.basis:rrInfo.reason);
  const actions=cell(undefined,'dk-journal-actions-cell'),notes=el('button','Notes','dk-journal-link'),replay=el('button','▶','dk-journal-replay');notes.type=replay.type='button';notes.onclick=()=>openJournalTrade(r,e);replay.title='Replay at entry';replay.setAttribute('aria-label','Replay trade '+name.label+' at entry');replay.onclick=()=>show('replay',{day:replayDateOf(r),id:r.id});actions.append(notes,replay);body.append(tr);
 }
 table.append(head,body);wrap.append(table);host.append(wrap);
}
function journalOptionList(id,values,allLabel){
 const select=$(id),old=select.value,map=new Map();
 for(const v of values){const key=typeof v==='string'?v:v.value,label=typeof v==='string'?v:v.label;if(key&&!map.has(key))map.set(key,label);}
 opt(select,[{label:allLabel,value:''},...[...map.entries()].sort((a,b)=>a[1].localeCompare(b[1])).map(([value,label])=>({value,label}))]);select.value=map.has(old)?old:'';
}
function journalDateRange(){
 const p=$('dkJournalRange').value,today=C.etDate(),shift=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
 if(p==='today')return [today,today];
 if(p==='week'){const dow=new Date(today+'T12:00:00Z').getUTCDay();return [shift(today,-((dow+6)%7)),today];}
 if(p==='30')return [shift(today,-29),today];
 if(p==='custom')return [$('dkJournalFrom').value,$('dkJournalTo').value];
 return ['',''];
}
function journalFilterRows(rows,{history=false}={}){
 const [from,to]=journalDateRange(),account=$('dkJournalAccount').value,instrument=$('dkJournalInstrument').value,thesis=$('dkJournalThesis').value,regime=$('dkJournalRegime').value,currency=$('dkJournalCurrency').value,status=history?$('dkJournalStatus').value:'',eligible=history?$('dkJournalEligible').value:'',query=history?$('dkJournalSearch').value.trim().toLowerCase():'';
 if(from&&to&&from>to)return [];
 return rows.filter(x=>(!from||x.day>=from)&&(!to||x.day<=to)&&(!account||x.accountKey===account)&&(!instrument||x.instrument===instrument)&&(!thesis||x.thesis.group===thesis)&&(!regime||x.thesis.regime===regime)&&(!currency||x.currency===currency)&&(!status||x.status.label===status)&&(!eligible||x.closed)&&(!query||[x.name.label,x.account,x.contract,x.thesis.display,x.thesis.summary,x.r.fields?.notes,currentDetails(x.r).notes,...C.tradeNarrationTimeline(x.r).map(n=>n.text),...(x.r.notes||[]).map(n=>n.text)].filter(Boolean).join(' ').toLowerCase().includes(query)));
}
function journalStats(rows){
 const wins=rows.filter(x=>x.net>0),losses=rows.filter(x=>x.net<0),be=rows.length-wins.length-losses.length;
 const gain=wins.reduce((s,x)=>s+x.net,0),loss=-losses.reduce((s,x)=>s+x.net,0),total=gain-loss,avgWin=wins.length?gain/wins.length:null,avgLoss=losses.length?loss/losses.length:null;
 return {n:rows.length,wins:wins.length,losses:losses.length,be,gain,loss,total,avgWin,avgLoss,winRate:rows.length?wins.length/rows.length:null,pf:loss>0?gain/loss:null,ratio:avgWin!==null&&avgLoss>0?avgWin/avgLoss:null,expectancy:rows.length?total/rows.length:null};
}
function journalRatio(value){return Number.isFinite(value)?value.toFixed(2):'—';}
function journalPct(v){return Number.isFinite(v)?(v*100).toFixed(1)+'%':'—';}
function journalClosedRows(rows){
 const byId=new Map();
 for(const x of rows)if(x.closed&&x.executionId&&!byId.has(x.executionId))byId.set(x.executionId,x);
 return [...byId.values()];
}
function journalChart(root,rows,currency){
 if(!rows.length)return;
 const sorted=rows.slice().sort((a,b)=>a.exit-b.exit||String(a.executionId).localeCompare(String(b.executionId))),series=[0];for(const x of sorted)series.push(series.at(-1)+x.net);
 const low=Math.min(0,...series),high=Math.max(0,...series),lo=low===high?-1:low,hi=low===high?1:high,spread=hi-lo,ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('class','dk-journal-chart');svg.setAttribute('viewBox','0 0 700 160');svg.setAttribute('role','img');svg.setAttribute('aria-label','Cumulative closed net P&L in '+currency);
 function node(tag,attrs,text){const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;svg.append(n);return n;}
 const px=i=>76+610*i/Math.max(1,series.length-1),py=v=>12+116*(hi-v)/spread;
 for(const v of [hi,(hi+lo)/2,lo]){node('line',{x1:76,y1:py(v),x2:686,y2:py(v),stroke:'#382d47','stroke-dasharray':'3 4'});node('text',{x:70,y:py(v)+4,fill:'#b8aec7','font-size':10,'text-anchor':'end'},journalMoney(v,currency));}
 node('line',{x1:76,y1:py(0),x2:686,y2:py(0),stroke:'#766584','stroke-width':1});
 node('polyline',{points:series.map((v,i)=>px(i)+','+py(v)).join(' '),fill:'none',stroke:series.at(-1)>=0?'#4ade80':'#fb7185','stroke-width':2.3,'stroke-linejoin':'round'});
 node('text',{x:76,y:150,fill:'#b8aec7','font-size':10},C.etDate(sorted[0].exit));node('text',{x:686,y:150,fill:'#b8aec7','font-size':10,'text-anchor':'end'},C.etDate(sorted.at(-1).exit));
 root.append(svg);
}
function journalDailyBars(root,rows,currency){
 const grouped=new Map();for(const x of rows){const day=C.etDate(x.exit);grouped.set(day,(grouped.get(day)||0)+x.net);}
 const series=[...grouped.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
 if(!series.length)return;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('class','dk-journal-chart');svg.setAttribute('viewBox','0 0 700 160');svg.setAttribute('role','img');svg.setAttribute('aria-label','Daily realized net P&L in '+currency);
 const max=Math.max(1,...series.map(x=>Math.abs(x[1]))),zero=76,w=600/series.length;
 function node(tag,attrs,text){const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;svg.append(n);return n;}
 node('line',{x1:76,y1:zero,x2:686,y2:zero,stroke:'#766584'});
 for(const [i,[day,value]] of series.entries()){
  const height=Math.abs(value)/max*60,x=80+i*w,y=value>=0?zero-height:zero;
  const rect=node('rect',{x,y,width:Math.max(.8,Math.min(22,w*.72)),height:Math.max(1,height),fill:value>0?'#4ade80':value<0?'#fb7185':'#9584a8',rx:1});
  const title=document.createElementNS(ns,'title');title.textContent=day+' · '+journalMoney(value,currency,true);rect.append(title);
 }
 node('text',{x:70,y:20,fill:'#b8aec7','font-size':10,'text-anchor':'end'},journalMoney(max,currency));
 node('text',{x:70,y:80,fill:'#b8aec7','font-size':10,'text-anchor':'end'},'$0');
 node('text',{x:70,y:140,fill:'#b8aec7','font-size':10,'text-anchor':'end'},journalMoney(-max,currency));
 node('text',{x:76,y:150,fill:'#b8aec7','font-size':10},series[0][0]);node('text',{x:686,y:150,fill:'#b8aec7','font-size':10,'text-anchor':'end'},series.at(-1)[0]);
 root.append(svg,el('p','Exit dates with eligible closed executions only; omitted dates are not assumed zero.','dk-muted'));
}
function journalAccountSummary(root,rows,currency){
 const details=el('details');details.append(el('summary','Performance by account'));
 const groups=new Map();for(const x of rows){const key=x.accountKey||'Unknown';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(x);}
 const wrap=el('div',undefined,'dk-journal-table-scroll'),table=el('table',undefined,'dk-journal-table'),head=el('thead'),tr=el('tr'),body=el('tbody');
 for(const h of ['Account','Trades','Win rate','Net P&L','Expectancy','Profit factor'])tr.append(el('th',h));head.append(tr);
 for(const [key,list] of groups){const m=journalStats(list),row=el('tr');for(const [v,cls] of [[list[0].account||key,''],[String(m.n),''],[journalPct(m.winRate),''],[journalMoney(m.total,currency),m.total>0?'dk-good':m.total<0?'dk-bad':''],[journalMoney(m.expectancy,currency),m.expectancy>0?'dk-good':m.expectancy<0?'dk-bad':''],[journalRatio(m.pf),'']])row.append(el('td',v,cls));body.append(row);}
 table.append(head,body);wrap.append(table);details.append(wrap);root.append(details);
}
function renderJournalPerformance(filtered){
 const root=$('dkJournalPerformanceContent'),verified=journalClosedRows(filtered);root.replaceChildren();
 root.append(el('p',verified.length+' eligible closed broker executions · '+filtered.length+' visible records (may include unmatched duplicates, open trades and opportunities). Dates filter by entry day; cumulative chart is ordered by exit time.','dk-muted'));
 if(!verified.length){root.append(el('p','No eligible closed executions in this selection. Missing data is not zero P&L.','dk-muted'));return;}
 const groups=new Map();for(const x of verified){if(!groups.has(x.currency))groups.set(x.currency,[]);groups.get(x.currency).push(x);}
 for(const [currency,rows] of groups){
  const a=journalStats(rows),section=el('section',undefined,'dk-journal-analytics');section.append(el('h3',currency+' performance'));
  const stats=el('div',undefined,'dk-journal-stat-grid'),items=[['Net P&L',journalMoney(a.total,currency),a.total],['Win rate',journalPct(a.winRate)],['Closed trades',String(a.n)],['Breakeven',String(a.be)],['Average win',journalMoney(a.avgWin,currency)],['Average loss',journalMoney(a.avgLoss===null?null:-a.avgLoss,currency)],['Avg win / loss',journalRatio(a.ratio)],['Profit factor',journalRatio(a.pf)],['Expectancy / trade',journalMoney(a.expectancy,currency),a.expectancy]];
  for(const [label,val,tone] of items){const card=el('div',undefined,'dk-journal-stat');card.append(el('small',label),el('strong',val,tone>0?'dk-good':tone<0?'dk-bad':''));stats.append(card);}section.append(stats,el('h3','Cumulative realized P&L'));journalChart(section,rows,currency);
  section.append(el('h3','Performance by trade thesis'),el('p','Grouped by the selected classification view. Approved AI fields are retrospective; other fields fall back to original selections. Conflicting or explicitly unknown reviewed fields are unclassified. Timing coverage remains original pre-entry evidence, not AI verification.','dk-muted'));
  const wrap=el('div',undefined,'dk-journal-table-scroll'),table=el('table',undefined,'dk-journal-table'),head=el('thead'),tr=el('tr'),body=el('tbody');
  for(const h of ['Trade thesis','Trades','Win rate','Net P&L','Avg win / loss','Profit factor','Expectancy','Pre-entry recorded',''])tr.append(el('th',h));
  head.append(tr);
  const byThesis=new Map();for(const x of rows){const key=x.thesis.group;if(!byThesis.has(key))byThesis.set(key,[]);byThesis.get(key).push(x);}
  for(const [name,list] of [...byThesis.entries()].sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]))){
   const m=journalStats(list),row=el('tr'),go=el('button',name,'dk-journal-link'),first=el('td');go.type='button';go.title='Filter All Trades to this thesis and currency';go.onclick=()=>{$('dkJournalThesis').value=name;$('dkJournalCurrency').value=currency;$('dkJournalStatus').value='';$('dkJournalEligible').value='closed';$('dkJournalSearch').value='';selectJournalView('history');};first.append(go);row.append(first);
   for(const [v,cls] of [[String(m.n),''],[journalPct(m.winRate),''],[journalMoney(m.total,currency),m.total>=0?'dk-good':'dk-bad'],[journalRatio(m.ratio),''],[journalRatio(m.pf),''],[journalMoney(m.expectancy,currency),m.expectancy>=0?'dk-good':'dk-bad'],[list.filter(x=>x.thesis.preEntry).length+'/'+m.n,'dk-journal-muted']])row.append(el('td',v,cls));
   row.append(el('td','›','dk-journal-muted'));body.append(row);
  }
  table.append(head,body);wrap.append(table);section.append(wrap,el('p','Win rate includes breakeven in the denominator. Ratios are shown only when their denominator exists. Small samples are descriptive, not proof of an edge. Topstep is treated as USD; IBKR uses its reported currency.','dk-muted'));const daily=el('details');daily.append(el('summary','Daily realized P&L'));journalDailyBars(daily,rows,currency);section.append(daily);journalAccountSummary(section,rows,currency);root.append(section);
 }
}
function studioRows(host,rows){
 host.replaceChildren();
 if(!rows.length){host.append(el('p','No executed trades for this date.','dk-day-empty'));return;}
 const D=window.DKDailyReview,headers=D.columns('daily'),wrap=el('div',undefined,'dk-journal-table-scroll dk-day-table-scroll'),table=el('table',undefined,'dk-journal-table dk-day-table'),body=el('tbody');
 for(const x of rows){
  const {r,e,name,thesis}=x,rrInfo=D.realizedInfo(x),rr=rrInfo.result,tr=el('tr');
  function cell(text,cls='',title=''){const td=el('td',text,cls);td.dataset.journalColumn=headers[tr.children.length];if(title)td.title=title;tr.append(td);return td;}
  const notes=el('button',undefined,'dk-day-open'),replay=el('button','▷','dk-day-replay');notes.type=replay.type='button';
  notes.setAttribute('aria-label','Open trade '+name.label+' notes');notes.onclick=()=>openJournalTrade(r,e);
  const summary=el('span',undefined,'dk-day-description'),top=el('span',undefined,'dk-day-line'),bottom=el('span',undefined,'dk-day-line');
  const side=x.side.replace(/^(CALL|PUT|LONG|SHORT)(\*?)$/,(_,v,suffix)=>v[0]+v.slice(1).toLowerCase()+suffix);
  const sideTone=x.side.startsWith('PUT')||x.side==='SHORT'?'negative':x.side.startsWith('CALL')||x.side==='LONG'?'positive':'';
  const time=el('strong',journalClock(x.inAt)+(x.sourceVerified?'':'*'));
  time.title=x.sourceVerified?'Eastern time':'Decision or reported time, unverified';
  top.append(time,el('b',x.contract+' · '+name.label));
  const direction=el('b',side,'dk-side '+sideTone);direction.title=x.sideDetail;bottom.append(direction);
  if(thesis.display!=='—')bottom.append(el('span',thesis.display+(thesis.conflicted?' · conflict':thesis.reviewed?' · AI':''),'dk-day-thesis'));else if(thesis.conflicted||thesis.reviewed)bottom.append(el('small',thesis.conflicted?'Review conflict':'AI reviewed','dk-muted'));
  bottom.append(el('small',x.account),el('small','Notes','dk-day-notes'));
  summary.append(top,bottom);notes.append(summary);cell(undefined,'dk-day-trade-detail').append(notes);
  cell(undefined,'dk-reconcile-cell').append(D.statusMark(x,el));
  cell(journalMoney(x.net,x.currency,true),'dk-journal-num '+(x.net>0?'dk-good':x.net<0?'dk-bad':'dk-journal-muted'),x.closed?'Closed broker execution; net as imported':'Unknown / ineligible; not breakeven');
  cell(rr?.text||'—','dk-journal-num dk-day-rr '+(rr?.value>0?'dk-good':rr?.value<0?'dk-bad':'dk-journal-muted'),rr?'Broker net P&L ÷ risk · '+rr.basis:rrInfo.reason);
  replay.title='Open in Replay';replay.setAttribute('aria-label','Replay trade '+name.label+' at entry');replay.onclick=()=>show('replay',{day:replayDateOf(r),id:r.id});
  cell(undefined,'dk-journal-actions-cell').append(replay);body.append(tr);
 }
 table.append(D.columnHeader(el,headers),body);wrap.append(table);host.append(wrap);
}
function renderJournalTrades(){
 if(panels.dailyJournal.hidden)return;
 panels.dailyJournal.dataset.view=journalView;positionJournalClassification();
 for(const b of journalSubnav.children)b.setAttribute('aria-selected',String(b.dataset.journalView===journalView));
 studio.visible(journalView==='daily');thoughtsBox.hidden=dailyImportBox.hidden=journalExportBox.hidden=aiImportBox.hidden=journalView!=='daily';if(aiPreviewDay&&aiPreviewDay!==$('dkJournalDay').value){aiPreview=null;aiPreviewDay=null;clearAIReviewReturn();$('dkAIReviewPreview').replaceChildren();tell('dkAIReviewStatus','Journal date changed; select a matching corrections file.');}
 if(journalView!=='daily')dailyColumns.close();if(journalView!=='history')historyColumns.close();
 journalFilters.hidden=journalView==='daily';journalHistoryPanel.hidden=journalView!=='history';journalPerformancePanel.hidden=journalView!=='performance';
 if(journalView==='daily'){
  const day=$('dkJournalDay').value; renderSessionThoughts(day);tell('dkJournalExportDate',day+' ET · journal, broker executions and available market data in one JSON.'); const {rows,excluded}=journalTradeRows(day),trades=window.DKDailyReview.executedRows(rows).map(x=>journalRowInfo({...x,day})),linked=trades.filter(x=>x.status.label==='Reconciled').length,manual=trades.filter(x=>x.status.label==='Manual · unmatched').length,review=trades.filter(x=>!x.r.rawBroker&&x.status.label==='Needs review').length,raw=trades.filter(x=>x.r.rawBroker).length,verified=journalClosedRows(trades);
  trades.reverse();
  const first=trades[0];
  studio.update(trades.length,first?()=>show('replay',{day:replayDateOf(first.r),id:first.r.id}):null);
  tell('dkJournalTradeSummary',[linked&&linked+' reconciled',manual&&manual+' manual',review&&review+' links need review',raw&&raw+' broker-only / unresolved',verified.length&&verified.length+' verified closed',excluded.length&&excluded.length+' unresolved executions (reconciliation below)'].filter(Boolean).join(' · '));
  studioRows($('dkJournalTradeRows'),trades);dailyColumns.apply();refreshDailyImports(day);refreshBroker();
  return;
 }
 const isHistory=journalView==='history',custom=$('dkJournalRange').value==='custom';
 const {rows,excluded}=journalHistoryRows(),all=(isHistory?window.DKDailyReview.executedRows(rows):rows).map(journalRowInfo);
 journalOptionList('dkJournalAccount',all.map(x=>({value:x.accountKey,label:x.account})),'All accounts');
 journalOptionList('dkJournalInstrument',all.map(x=>x.instrument),'All instruments');
 journalOptionList('dkJournalThesis',all.map(x=>x.thesis.group),'All theses');
 journalOptionList('dkJournalRegime',all.map(x=>x.thesis.regime),'All regimes');
 journalOptionList('dkJournalCurrency',all.map(x=>x.currency),'All currencies');
 journalOptionList('dkJournalStatus',all.map(x=>x.status.label),'All statuses');
 $('dkJournalFromLabel').hidden=$('dkJournalToLabel').hidden=!custom;
 $('dkJournalStatusLabel').hidden=$('dkJournalSearchLabel').hidden=$('dkJournalEligibleLabel').hidden=!isHistory;
 const [from,to]=journalDateRange(),invalid=!!(from&&to&&from>to),filtered=journalFilterRows(all,{history:isHistory});
 tell('dkJournalFilterStatus',invalid?'From date must not be after To date.':(from||to?(from||'Earliest')+' – '+(to||'Latest')+' ET':'All saved entry dates (ET)')+' · '+filtered.length+' records'+(excluded.length?' · '+excluded.length+' unresolved execution records across history (Settings)':'')+' · * unverified time/state · † last exit, not confirmed closed');
 if(isHistory){
  tell('dkJournalHistoryStatus','Executed trades and imported broker executions only. Unconfirmed matches remain separate; unknown values stay blank. '+Math.min(journalLimit,filtered.length)+' of '+filtered.length+' displayed.');
  journalTable($('dkJournalHistoryRows'),filtered.slice(0,journalLimit));historyColumns.apply();$('dkJournalMore').hidden=filtered.length<=journalLimit;$('dkJournalMore').textContent='Show '+Math.min(100,Math.max(0,filtered.length-journalLimit))+' more';
 }else renderJournalPerformance(filtered);
}
function refreshRecords(){
 const day=orderDate.value,rows=recordsOn(day),sequence=daySequence(day),byRecord=new Map(sequence.entries.filter(e=>e.recordId).map(e=>[e.recordId,e])),p=$('dkRecordPick'),prev=p.value;refreshCaptureTitle();
 opt(p,[{label:'Select trade',value:''},...rows.map(r=>({label:label(r,byRecord.get(r.id)),value:r.id}))]);if(rows.some(r=>r.id===prev))p.value=prev;
 tell('dkTally',(day===C.etDate()?"Today's records":day)+' · '+rows.length+' journal records'+(sequence.entries.length?' · '+sequence.entries.length+' broker trades':''));
 $('dkRecords').replaceChildren(...rows.map(r=>{const box=el('article',undefined,'dk-record'),top=el('div',undefined,'dk-record-top'),remove=el('button','Archive','dk-archive-record'),edit=el('button','Edit journal details'),actions=el('div',undefined,'dk-journal-actions'),fields=currentDetails(r);box.dataset.sortAt=String(byRecord.get(r.id)?.trade.entryAt||r.reportedEntryAt||r.recordedAt);remove.title='Archive journal record (recoverable)';remove.setAttribute('aria-label','Archive '+label(r));remove.onclick=()=>archiveJournalRecord(r,{brokerVerified:!!byRecord.get(r.id)?.trade});edit.onclick=()=>editJournalDetails(r.id);const review=el('button','Review Notes ('+C.postTradeReviewNotes(r).length+')');review.type='button';review.dataset.reviewId=r.id;review.onclick=()=>openV258OrderReview(r.id);const clone=el('button','Clone','dk-clone-record');clone.type='button';clone.title='Load a new trade using this setup';clone.onclick=()=>openTradeClone(r.id);actions.append(edit,savedStateButton(r),review,remove,clone);riskUI?.attachRecord(box,actions,r);if(r.status==='live'){const times=el('button','Edit Entry/Exit Time');times.type='button';times.onclick=()=>openManualTimes(r.id);actions.append(times);}const toggle=el('button',v258OpenRecords.has(r.id)?'▾':'▸','dk-record-toggle');toggle.type='button';toggle.setAttribute('aria-label','Expand or collapse trade details');toggle.setAttribute('aria-expanded',String(v258OpenRecords.has(r.id)));const heading=captureRecordHeading(r,byRecord.get(r.id));const titleRow=el('div',undefined,'dk-record-title');titleRow.append(toggle,heading);top.append(titleRow,actions);const acct=r.fields.account||r.brokerMatch?.trade?.account;box.append(top,el('p',(r.retrospective?'Retrospective · reported '+C.etInput(r.reportedEntryAt).replace('T',' ')+' ET · recorded '+C.etInput(r.recordedAt).replace('T',' '):C.etInput(r.recordedAt).replace('T',' '))+' ET · '+(fields.thesis||fields.family||'Thesis not recorded')+(acct?' · '+C.accountLabel(acct):''),'dk-muted'),el('p',r.brokerMatch?'Broker linked: '+r.brokerMatch.trade.contract:'No broker link','dk-muted'));const manualEntry=C.manualEntryAt(r);if(manualEntry!==null)box.append(el('p','Manual entry · '+manualExitText(manualEntry)+' · unverified','dk-muted'));const manualExit=C.manualExitAt(r),brokerExit=r.brokerMatch?.trade?.exitAt;if(manualExit!==null)box.append(el('p','Manual exit · '+manualExitText(manualExit)+' · unverified','dk-muted'));if(Number.isFinite(brokerExit))box.append(el('p','Broker exit · '+manualExitText(brokerExit)+(manualExit!==null?' · '+Math.round(Math.abs(brokerExit-manualExit)/1000)+'s from manual time':''),'dk-muted'));if(latestDetails(r))box.append(el('p','Journal details revised '+C.etInput(latestDetails(r).at).replace('T',' ')+' ET · original retained','dk-muted'));if(lastSavedJournalEdit?.recordId===r.id){box.dataset.justEdited='true';box.append(el('p','✓ '+lastSavedJournalEdit.mark+' · '+savedTimeText(lastSavedJournalEdit.at),'dk-edit-saved-mark'));}if(fields.pattern)box.append(el('p','Pattern · '+fields.pattern,'dk-muted'));if(fields.reference)box.append(el('p',fields.reference));if(gexWallLabel(fields))box.append(el('p','GEX wall · '+gexWallLabel(fields),'dk-muted'));const range=relevantRange(fields);if(range)box.append(el('p',range.symbol+' relevant range · UB '+range.upper+' · LB '+range.lower+(fields.rangeAutoCorrection?' · bounds auto-corrected':''),'dk-muted'));else if(fields.rangeValidationWarning)box.append(el('p','Unverified range · UB '+(fields.rangeUpper||'blank')+' · LB '+(fields.rangeLower||'blank')+' · '+fields.rangeValidationWarning,'dk-muted'));if(fields.notes)box.append(el('p',fields.notes));appendTradeNarrationTimeline(box,r);for(const n of r.notes||[])if(!['journal_details_revision','manual_exit_time','manual_entry_time','broker_mapping','post_trade_review','trade_narration'].includes(n.kind))box.append(el('p',C.etInput(n.at)+' ET · '+n.text));const exitHistory=manualExitHistory(r);if(exitHistory)box.append(exitHistory);const plans=frozenPlanHistory(r);if(plans)box.append(plans);const history=journalHistory(r);if(history)box.append(history);const details=el('div',undefined,'dk-record-detail-body');for(const child of Array.from(box.children).slice(2))details.append(child);details.hidden=!v258OpenRecords.has(r.id);toggle.onclick=()=>{details.hidden=!details.hidden;toggle.textContent=details.hidden?'▸':'▾';toggle.setAttribute('aria-expanded',String(!details.hidden));if(details.hidden)v258OpenRecords.delete(r.id);else v258OpenRecords.add(r.id);};box.append(details);return box;}));
 for(const e of sequence.entries.filter(e=>!e.recordId)){const box=el('article',undefined,'dk-record');box.dataset.sortAt=String(e.trade.entryAt);box.append(renderCaptureHeading(recordHeadingParts({},'broker',e.trade,e.trade.option||C.optionFromText(e.trade.contract),e.label)),el('p',C.etInput(e.trade.entryAt).replace('T',' ')+' ET · '+(e.status==='suggested'?'Proposed link to journal '+(e.originalLabel||'Unknown'):e.status==='ambiguous'?'Ambiguous match — review in Settings':e.status==='conflict'?'Conflicting links — review in Settings':'Broker-only trade · no contemporaneous journal record'),'dk-muted'));if(e.status==='unlogged'){const add=el('button','Add journal details');add.onclick=()=>journalBrokerTrade(e.trade);box.append(add);}$('dkRecords').append(box);}
 $('dkRecords').replaceChildren(...Array.from($('dkRecords').children).sort((a,b)=>Number(b.dataset.sortAt)-Number(a.dataset.sortAt)));
 $('dkRemoved').replaceChildren(...archivedRecordsOn(day).map(({r,identity})=>{
  const box=el('div',undefined,'dk-record'),b=el('button','Restore');
  b.type='button';b.setAttribute('aria-label','Restore '+identity.title+' · '+identity.submitted);
  b.onclick=()=>{if(confirm('Restore '+identity.title+'?\n'+identity.submitted+'\n'+identity.archived+'\nOriginal observations and revisions will be retained.')&&changeRemoved(r.id,false)){showCaptureReceipt('Record restored',identity.title+' · '+identity.submitted);returnToOrderEntryTop();}};
  box.append(el('strong',identity.title),el('p',[identity.submitted,identity.archived,identity.account].filter(Boolean).join(' · '),'dk-muted'));
  if(Number.isFinite(identity.entry))box.append(el('small','Entry · '+identity.when(identity.entry)+(r.brokerMatch?.trade?.entryAt?' · broker linked':' · user reported'),'dk-muted'));
  if(identity.revision)box.append(el('small','Edited '+identity.when(identity.revision.at)+' · original label retained in history','dk-muted'));
  box.append(b);riskUI?.attachArchivedRecovery?.(box,r);return box;}));refreshReplayPick();renderJournalTrades();
}
$('dkDay').onchange=()=>{refreshBroker();};
$('dkAppend').onclick=()=>{let id=$('dkRecordPick').value,txt=$('dkAddNote').value.trim();if(!id||!txt)return tell('dkJStatus','Select a record and enter a note.');if(window.DKTradeLabDictation?.isBusy($('dkAddNote')))return tell('dkJStatus','Finish dictating before submitting.');const target=visibleRecords().find(r=>r.id===id);if(!target)return tell('dkJStatus','Trade no longer available.');const n=C.makeTradeNarration(txt,Date.now(),uid(),id,'saved_trade_followup',true);const next=store.records.map(r=>r.id===id?{...r,notes:[...(r.notes||[]),n]}:r);if(persist({...store,records:next})){$('dkAddNote').value='';refreshRecords();tell('dkJStatus','Note appended; original notes preserved.');}};
const brokerBox=el('section',undefined,'dk-card');brokerBox.innerHTML='<h2>Broker reconciliation (beta)</h2><p class="dk-muted">Select your account label, choose the daily CSV, then press Import CSV. The date is detected from the executions. All imported trades are directly replayable; linking journal notes is optional. Trade letters are assigned by actual execution time. Clear matches are preselected for your review; press Save changes to confirm. Manually entered entry and exit times are optional and take precedence. Uncertain links stay unresolved. IBKR timestamps must be Eastern. Full-day 0DTE exports assume flat starting inventory; other contracts require confirmation. Unmatched fills are retained; no automatic missed/cancelled trade conversions.</p><div class="dk-form"><label>Account<select id="dkBrokerAccount"></select></label><label id="dkBrokerTypeLabel" hidden>Broker<input id="dkBrokerType" readonly></label><label class="dk-wide">Broker CSV<input id="dkBrokerFile" type="file" accept=".csv,text/csv"></label><div id="dkIBKROptions" class="dk-wide" hidden><label><span><input id="dkBrokerEastern" type="checkbox"> Export times are Eastern (ET)</span></label><label id="dkBrokerFlatLabel" hidden><span><input id="dkBrokerFlat" type="checkbox"> Non-0DTE contracts: no open positions at start of export</span></label><small>0DTE: flat starting position is assumed for full-day exports. Incomplete or unresolved executions are retained for review.</small></div><label>Match tolerance (minutes)<input id="dkBrokerTolerance" type="number" value="3" min="1" max="15"></label></div><div class="dk-actions"><button id="dkBrokerImport">Import CSV</button><button id="dkBrokerRefresh">Refresh matches</button></div><p id="dkBrokerStatus" class="dk-status"></p><p id="dkBrokerSummary" class="dk-muted"></p><p id="dkBrokerIssues" class="dk-status"></p><div class="dk-actions"><button id="dkBrokerApply" class="dk-primary">Confirm suggested matches</button><button id="dkReplayImported">Replay imported day</button></div><details><summary>Saved broker CSV imports</summary><div id="dkSavedImports" class="dk-list"></div></details><div id="dkBrokerMatches" class="dk-list"></div>';$('dkDailyBrokerDetails').append(brokerBox);const brokerShortcut=el('button','Open daily imports & reconciliation');brokerShortcut.type='button';brokerShortcut.onclick=()=>{const day=$('dkDay').value;journalView='daily';if(show('dailyJournal')){switchJournalDay(day);dailyImportBox.open=true;$('dkDailyBrokerDetails').open=true;$('dkDailyImports').scrollIntoView({block:'start'});}};panels.settings.append(brokerShortcut);$('dkBrokerAccount').addEventListener('change',()=>{localStorage.setItem('dk-broker-account-label',$('dkBrokerAccount').value);updateBrokerAccount();});
const toleranceKey='dk-broker-match-tolerance';try{$('dkBrokerTolerance').value=String(Math.min(15,Math.max(1,Number(localStorage.getItem(toleranceKey))||3)));}catch{}
$('dkBrokerTolerance').onchange=()=>{try{const n=Math.min(15,Math.max(1,Number($('dkBrokerTolerance').value)||3));$('dkBrokerTolerance').value=String(n);localStorage.setItem(toleranceKey,String(n));}catch{}refreshBroker();};
function updateBrokerAccount(){const a=accounts().find(x=>x.key===$('dkBrokerAccount').value),old=$('dkBrokerType').value;$('dkBrokerType').value=a?.broker||'Topstep';$('dkIBKROptions').hidden=a?.broker!=='IBKR';if(old!==$('dkBrokerType').value)refreshSingleBrokerFlat();}
let brokerIssues=[];
function brokerIds(t){return t.sourceIds|| (t.fills?t.fills.map(f=>f.id):[t.id]);}
function brokerRows(){const top=new Map(),ib=new Map(),labels=new Map(),confirmedStarts=new Set(),imports=store.brokerImports||[];brokerIssues=[];for(const imp of imports){for(const conflict of imp.importAudit?.conflicts||[])brokerIssues.push((imp.filename||'Broker CSV')+' · '+conflict.reason+' · '+String(conflict.id).slice(0,120));for(const t of imp.items||[]){if(imp.broker==='Topstep'){const account=C.accountKey(t.account),key=account+'|'+(t.source?.Id||t.id.split('|').at(-1)),old=top.get(key);if(old){const signature=x=>JSON.stringify([x.contract,x.entryAt,x.exitAt,x.entryPrice,x.exitPrice,x.quantity,x.direction,x.gross,x.fees,x.commission,x.net]);if(signature(old)!==signature(t)){brokerIssues.push('Conflicting Topstep trade '+key+'. First imported version retained for review.');continue;}old.sourceIds=[...new Set([...old.sourceIds,t.id])];}else top.set(key,{...t,accountLabel:account,sourceIds:[t.id]});}else{const old=ib.get(t.id);if(old&&window.DKTradeLabBroker.brokerFingerprint(old)!==window.DKTradeLabBroker.brokerFingerprint(t)){brokerIssues.push('Conflicting IBKR fill '+t.id.slice(0,70));continue;}ib.set(t.id,t);if(imp.flatAtStart)confirmedStarts.add(t.id);if(!labels.has(t.id))labels.set(t.id,imp.accountLabel||'IBKR 0DTE');else if(labels.get(t.id)!==(imp.accountLabel||'IBKR 0DTE'))brokerIssues.push('IBKR fill imported under multiple account labels; first retained.');}}}const b=window.DKTradeLabBroker;if(!b)return [...top.values()];const result=b.ibCampaigns([...ib.values()].sort((a,b)=>a.at-b.at||a.orderAt-b.orderAt),{confirmedFlatAtStart:f=>confirmedStarts.has(f.id),overrides:imports.map(x=>x.groupingEvent).filter(Boolean)});for(const issue of result.issues)brokerIssues.push(issue.reason);return [...b.groupTopstep([...top.values()],{overrides:imports.map(x=>x.groupingEvent).filter(Boolean),links:visibleRecords().map(r=>b.activeMatch(r)?.sourceIds).filter(Boolean)}),...result.campaigns.map(t=>({...t,accountLabel:labels.get(t.fills?.[0]?.id)||'IBKR 0DTE'}))].sort((a,b)=>a.entryAt-b.entryAt);}
function brokerDay(){return $('dkJournalDay').value;}
function daySequence(day){const trades=brokerRows().filter(t=>C.etDate(t.entryAt)===day),records=visibleRecords().filter(r=>r.calendarDate===day||r.brokerMatch?.trade?.entryAt&&C.etDate(r.brokerMatch.trade.entryAt)===day),minutes=Math.min(15,Math.max(1,Number($('dkBrokerTolerance')?.value)||3));return window.DKTradeLabBroker.sequence(trades,records,minutes);}
$('dkBrokerApply').onclick=()=>{if(!mappingState||mappingState.stale)return;stageSuggestedMappings(mappingState);renderMapping();tell('dkBrokerStatus','Suggestions staged. Review and press Save changes.');};
async function shaText(text){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');}
async function saveBrokerCSV(file,broker,account,{eastern=false,flatAtStart=false,raw=null,journalDay=null,allowOtherDate=false}={}){
 const B=window.DKTradeLabBroker;
 if(!B||!file)throw Error('Select an export file');
 if(!accounts().some(a=>a.key===account&&a.broker===broker))throw Error('Confirm the correct '+broker+' account.');
 const text=raw??await file.text(),stats={duplicates:0};let items;
 if(broker==='Topstep')items=B.topstep(text,account,stats);
 else{
  if(!eastern)throw Error('Confirm IBKR timestamps are Eastern (ET).');
  items=B.ibkr(text,'America/New_York');
  if(new Set(items.map(x=>x.account)).size>1)throw Error('Multiple IBKR source accounts in one CSV. Export separately and assign each account explicitly.');
 }
 if(!items.length)throw Error('No execution rows found.');
 const days=[...new Set(items.map(x=>C.etDate(x.entryAt||x.at)))].sort();
 if(journalDay&&dateMismatch(days,journalDay)&&!allowOtherDate)throw Error(mismatchText(days,journalDay));
 const id=await shaText(JSON.stringify([broker,broker==='Topstep'?account:null,items.slice().sort((a,b)=>a.id.localeCompare(b.id))]));
 const before=store.brokerImports||[],result=B.partitionBrokerImport(before,broker,account,items);
 const audit={rows:items.length+stats.duplicates,newRows:result.added.length,duplicateRows:result.duplicates+stats.duplicates,conflictRows:result.conflicts.length,conflicts:result.conflicts};
 const newDates=[...new Set(result.added.map(x=>C.etDate(x.entryAt||x.at)))].sort();
 let bridgeExport=null;
 if(!ACCOUNT_PREVIEW_ONLY&&broker==='IBKR'&&items.every(B.is0DTEFill)&&accounts().some(a=>a.key===account&&a.accountType==='Options')&&!audit.conflictRows){
  if(text.length>900000)throw Error('Export exceeds linked reconciliation size limit. Import separately by session.');
  const exportId='risk-bridge-import-'+await shaText(JSON.stringify([account,text]));
  bridgeExport=before.find(x=>x.id===exportId)||{id:exportId,broker:'IBKR',accountLabel:account,filename:'IBKR full-day ET export for Risk Desk',recordedAt:Math.max(...items.map(x=>x.at)),flatAtStart:true,calendarDates:days,newCalendarDates:[],items:[],riskDeskExport:{etConfirmed:true,fullDay:true,rawCsv:text}};
 }
 const extras=bridgeExport&&!before.some(x=>x.id===bridgeExport.id)?[bridgeExport]:[];
 if(!result.added.length){
  if(extras.length&&!persist({...store,brokerImports:[...before,...extras]}))throw Error('Could not save linked broker export.');
  if(bridgeExport)void riskUI?.reconcile(bridgeExport,{force:true});
  return {status:audit.conflictRows?'conflict':'duplicate',days,newDates,...audit};
 }
 if(before.some(x=>x.id===id))throw Error('Import identity already exists; original imports retained. Inspect reconciliation before retrying.');
 const imp={id,broker,accountLabel:account,filename:file.name,recordedAt:Date.now(),flatAtStart:broker==='IBKR'&&(flatAtStart||items.every(B.is0DTEFill)),calendarDates:days,newCalendarDates:newDates,items:result.added,importAudit:audit};
 if(!persist({...store,brokerImports:[...before,imp,...extras]}))throw Error('Could not save broker import.');
 if(bridgeExport)void riskUI?.reconcile(bridgeExport,{force:true});
 return {status:'saved',days,newDates,...audit};
}
function importResultText(result,kind){
 const unit=kind==='Topstep'?'trade row':kind==='IBKR'?'execution row':'candle',n=result.newRows??result.newBars??0,dupes=result.duplicateRows??0,conflicts=result.conflictRows??0;
 return [n+' new '+unit+(n===1?'':'s')+' saved',dupes+' duplicate'+(dupes===1?'':'s')+' skipped',result.edgeConfirmed?result.edgeConfirmed+' previously incomplete bars confirmed':'',conflicts?conflicts+' conflict'+(conflicts===1?'':'s')+' skipped — originals retained':'',result.newDates?.length?'New data: '+result.newDates.join(', ')+' ET':'',result.days?.length?'File dates: '+result.days.join(', ')+' ET':''].filter(Boolean).join(' · ');
}
$('dkBrokerImport').onclick=async()=>{try{const f=$('dkBrokerFile').files[0],kind=$('dkBrokerType').value,result=await saveBrokerCSV(f,kind,$('dkBrokerAccount').value,{eastern:$('dkBrokerEastern').checked,flatAtStart:$('dkBrokerFlat').checked,journalDay:brokerDay()});refreshRecords();refreshBroker();tell('dkBrokerStatus',importResultText(result,kind)+(result.conflictRows?' · '+result.conflicts.map(x=>x.reason).join('; '):'')+' · Selected journal date unchanged.');}catch(e){tell('dkBrokerStatus',e.message||String(e));}};

let mappingState=null;
function mappingToken(records,trades){return JSON.stringify([records.map(r=>[r.id,r.brokerMatch?.sourceIds||null,(r.notes||[]).filter(n=>['broker_mapping','manual_entry_time','manual_exit_time','journal_details_revision'].includes(n.kind)).map(n=>n.id)]).sort((a,b)=>a[0].localeCompare(b[0])),trades.map(t=>[t.id,brokerIds(t),t.entryAt,t.exitAt,t.net]),$('dkBrokerTolerance').value]);}
function mappingContext(){
 const day=brokerDay(),records=visibleRecords().filter(r=>r.status==='live'&&r.calendarDate===day).sort((a,b)=>(C.manualEntryAt(a)??a.reportedEntryAt??a.recordedAt)-(C.manualEntryAt(b)??b.reportedEntryAt??b.recordedAt)),trades=brokerRows().filter(t=>C.etDate(t.entryAt)===day),sequence=daySequence(day);
 return {day,records,trades,sequence,token:mappingToken(records,trades)};
}
function stageSuggestedMappings(m){for(const row of m.rows)if(!row.target&&!row.touched&&!row.linked){const e=m.sequence.entries.find(x=>x.status==='suggested'&&x.suggestedRecordId===row.id);if(e&&!m.rows.some(x=>x.target===e.tradeId)){row.target=e.tradeId;row.directionOverride=false;row.suggested=true;}}return m;}
function makeMappingState(ctx,auto=true){
 const rows=ctx.records.map(r=>{const claims=ctx.trades.filter(t=>r.brokerMatch?.sourceIds?.some(id=>brokerIds(t).includes(id))),t=claims.length===1?claims[0]:null,other=t&&ctx.records.some(x=>x.id!==r.id&&x.brokerMatch?.sourceIds?.some(id=>brokerIds(t).includes(id)));
 return {id:r.id,target:t&&!other?t.id:null,linked:!!r.brokerMatch,conflict:!!r.brokerMatch&&(!t||!!other),touched:false,suggested:false,directionOverride:!!r.brokerMatch?.directionOverride,editing:!r.brokerMatch,upgrade:!!t&&!other&&(window.DKTradeLabBroker.eligible(t,r)||!!r.brokerMatch?.directionOverride&&window.DKTradeLabBroker.manualEligible(t,r))&&JSON.stringify(brokerIds(t).slice().sort())!==JSON.stringify((r.brokerMatch?.sourceIds||[]).slice().sort())};});
 const m={...ctx,rows,dirty:false,stale:false};return auto?stageSuggestedMappings(m):m;
}
function mappingTime(at){return Number.isFinite(at)?C.etInput(at).slice(11,19):'—';}
function mappingTradeLabel(t){
 const i=mappingState.trades.findIndex(x=>x.id===t.id);
 return 'Trade '+(i+1)+' · '+C.accountLabel(t.accountLabel||t.account)+' · '+t.direction+' '+(t.option?C.optionLabel(C.optionKey(t.option)):t.contract)+' · '+mappingTime(t.entryAt)+'–'+mappingTime(t.exitAt)+' · '+(t.quantity??t.entryQuantity??'?')+' qty';
}
function mappingJournalLabel(r){const f=window.DKTradeLabBroker.reconciliationDetails(r).fields;return 'Journal '+(currentDetails(r).label||'—')+' · '+C.accountLabel(f.account||'')+' · '+(f.direction||'Unknown')+' · '+mappingTime(C.manualEntryAt(r)??r.reportedEntryAt??r.recordedAt)+'–'+mappingTime(C.manualExitAt(r));}
function confirmMappingDirection(r,t,accept,reject){
 const B=window.DKTradeLabBroker,d=el('dialog',undefined,'dk-modal');d.id='dkDirectionOverride';d.style.width='min(420px,calc(100% - 24px))';
 const title=el('h3','Trade direction mismatch');title.id='dkDirectionOverrideTitle';d.setAttribute('aria-labelledby',title.id);
 const actions=el('div',undefined,'dk-actions'),cancel=el('button','Cancel'),yes=el('button','Confirm reconciliation','dk-primary');cancel.type=yes.type='button';actions.append(cancel,yes);
 d.append(title,el('p','Journal '+(currentDetails(r).label||'')+' · '+B.reconciliationDetails(r).fields.direction+' → Broker '+t.direction),el('p',mappingTradeLabel(t),'dk-muted'),el('p','Original journal and corrections remain unchanged. Verified broker direction will be used for execution and performance. Review before saving.','dk-muted'),actions);
 let confirmed=false;d.addEventListener('close',()=>{d.remove();if(!confirmed)reject();},{once:true});cancel.onclick=()=>d.close();yes.onclick=()=>{confirmed=true;d.close();accept();};document.body.append(d);d.showModal();cancel.focus();
}
function renderMapping(){
 const m=mappingState,host=$('dkBrokerMatches');if(!m||!host)return;
 host.replaceChildren();
 if(m.stale)host.append(el('p','Records changed on another screen/device. Reset before saving to avoid overwriting newer mappings.','dk-status'));
 if(!m.rows.length)host.append(el('p','No executed journal records on this date. Imported broker executions remain available.','dk-muted'));
 for(const row of m.rows){
  const r=m.records.find(x=>x.id===row.id);if(!r)continue;
  const card=el('article',undefined,'dk-record'),pair=el('div',undefined,'dk-form'),left=el('select'),right=el('select');
  const journalLabel=el('label','Journal record'),brokerLabel=el('label','Broker trade');
  opt(left,[{label:mappingJournalLabel(r),value:r.id}]);left.value=r.id;left.disabled=true;
  const assigned=new Set(m.rows.filter(x=>x!==row&&x.target).map(x=>x.target));
  const reserved=new Set(m.records.filter(x=>x.id!==r.id&&x.brokerMatch&&!m.rows.some(y=>y.id===x.id&&y.touched)).flatMap(x=>x.brokerMatch.sourceIds||[]));
  const B=window.DKTradeLabBroker,choices=m.trades.filter(t=>t.id===row.target||(!assigned.has(t.id)&&!brokerIds(t).some(x=>reserved.has(x))&&B.manualEligible(t,r)));
  opt(right,[{label:'Unmatched / choose broker trade',value:''},...choices.map(t=>({label:mappingTradeLabel(t)+(B.directionMismatch(t,r)?' · direction mismatch':''),value:t.id}))]);right.value=row.target||'';right.disabled=!row.editing||m.stale;
  right.onchange=()=>{const target=right.value||null,t=choices.find(x=>x.id===target);const apply=override=>{if(mappingState!==m||m.stale)return;row.target=target;row.directionOverride=override;row.suggested=false;row.touched=true;m.dirty=true;renderMapping();};if(t&&B.directionMismatch(t,r)){right.value=row.target||'';confirmMappingDirection(r,t,()=>apply(true),()=>{});}else apply(false);};
  journalLabel.append(left);brokerLabel.append(right);pair.append(journalLabel,brokerLabel);
  const actions=el('div',undefined,'dk-actions'),state=el('small',row.conflict&&!row.touched?'Existing link needs review':row.touched?(row.target?'Pending mapping':'Pending unlink'):row.linked?(row.upgrade?'Reconciled · grouped exits available':'✓ Reconciled'):row.suggested?'Suggested match · review and save':'Unmatched','dk-muted');
  if(row.linked&&!row.touched){
   const remap=el('button','Remap'),unlink=el('button','Unlink');
   remap.type=unlink.type='button';remap.disabled=unlink.disabled=m.stale;
   remap.onclick=()=>{row.editing=true;row.target=null;row.directionOverride=false;row.touched=true;m.dirty=true;renderMapping();const cards=Array.from($('dkBrokerMatches').children);cards.find(x=>x.dataset.mapId===r.id)?.querySelectorAll('select')[1]?.focus();};
   unlink.onclick=()=>{row.editing=false;row.target=null;row.directionOverride=false;row.touched=true;m.dirty=true;renderMapping();};
   actions.append(remap,unlink);
  }
  
  if(row.touched||row.suggested){const cancel=el('button','Undo row');cancel.type='button';cancel.onclick=()=>{const orig=makeMappingState(m,false).rows.find(x=>x.id===row.id);if(orig.target&&m.rows.some(x=>x.id!==row.id&&x.target===orig.target)){tell('dkBrokerStatus','Reset all changes to restore this assignment.');return;}Object.assign(row,orig);m.dirty=m.rows.some(x=>x.touched);renderMapping();};actions.append(cancel);}
  card.dataset.mapId=r.id;card.append(pair,state,actions);
  if(row.directionOverride&&row.target)card.append(el('p',row.linked&&!row.touched?'Direction mismatch confirmed in mapping history':'Direction mismatch explicitly confirmed · review and save','dk-status'));
  const review=window.DKTradeLabBroker.strikeReview(choices.find(t=>t.id===row.target),r);
  if(review&&!row.linked){const warning=el('p',review);warning.style.color='#fbbf24';card.append(warning);}
  if(!row.linked&&!row.touched&&!row.suggested){
   const B=window.DKTradeLabBroker,minutes=Math.min(15,Math.max(1,Number($('dkBrokerTolerance')?.value)||3)),times=B.matchingTimes(r),diagnostic=el('details'),pairs=m.sequence.pairs||[];
   diagnostic.append(el('summary','Why no automatic match?'),el('p','Using '+(times.evidence.map(e=>e.basis+': '+C.etInput(e.at).replace('T',' ')+' ET').join(' + ')||'no usable timestamp')+' · tolerance '+minutes+' min.','dk-muted'));
   const projection=B.reconciliationDetails(r);
   if(projection.revisionId)diagnostic.append(el('p','Using latest saved journal correction; original observations retained.','dk-muted'));
   const ranked=m.trades.map(t=>({t,d:B.matchDiagnostics(t,r,minutes)})).sort((a,b)=>(a.d.rankSeconds??Infinity)-(b.d.rankSeconds??Infinity));
   if(!ranked.length)diagnostic.append(el('p','No broker trades on the selected ET date. Check the next/previous journal date for overnight executions.','dk-muted'));
   for(const {t,d} of ranked.slice(0,6)){
    const item=el('div',undefined,'dk-record'),reasons=d.issues.slice(),pairInfo=pairs.find(x=>x.tradeId===t.id&&x.recordId===r.id);
    if(assigned.has(t.id)||brokerIds(t).some(id=>reserved.has(id)))reasons.push('Execution already assigned to another journal record');
    if(pairInfo){
     const alternateTrades=pairs.filter(x=>x.recordId===r.id).length,alternateRecords=pairs.filter(x=>x.tradeId===t.id).length;
     if(!pairInfo.uniqueCandidate&&(alternateTrades>1||alternateRecords>1))reasons.push('Ambiguous: competing timestamps are too close or another record is a better match ('+alternateTrades+' possible broker trade(s); '+alternateRecords+' possible journal record(s)).');
     if(pairInfo.uniqueCandidate&&!reasons.length)reasons.push('Eligible suggestion: use Suggest matches or select it manually');
    }
    if(!reasons.length)reasons.push('Eligible for manual selection; review other existing links');
    const timing=d.used.map(e=>e.basis+' difference '+(e.deltaSeconds===null?'unknown':e.deltaSeconds.toFixed(1)+'s')).join(' · ');
    item.append(el('strong',mappingTradeLabel(t)),el('small',timing,'dk-muted'),el('p',reasons.join(' · '),'dk-muted'));diagnostic.append(item);
   }
   if(ranked.length>6)diagnostic.append(el('p','Showing the six closest timestamp candidates on this date; all eligible unassigned trades remain in the dropdown.','dk-muted'));
   card.append(diagnostic);
  }
  host.append(card);
 }
 const available=m.trades.filter(t=>!m.rows.some(x=>x.target===t.id)&&!m.records.some(r=>r.brokerMatch?.sourceIds?.some(id=>brokerIds(t).includes(id))&&!m.rows.some(x=>x.id===r.id&&x.touched)));
 if(available.length){const details=el('details');details.append(el('summary',available.length+' broker trades not mapped'));for(const t of available){const item=el('div',undefined,'dk-record');item.append(el('p',mappingTradeLabel(t),'dk-muted'));if(!t.unresolved&&!t.uncertainStart){const replay=el('button','Replay'),add=el('button','Add journal details');replay.type=add.type='button';replay.onclick=()=>show('replay',{day:m.day,id:'raw-broker|'+t.id});add.onclick=()=>journalBrokerTrade(t);add.disabled=m.dirty;item.append(replay,add);}details.append(item);}host.append(details);}
 const actions=el('div',undefined,'dk-actions'),save=el('button','Save changes','dk-primary'),reset=el('button','Reset');save.type=reset.type='button';save.disabled=m.stale||!m.rows.some(x=>x.touched||x.suggested||x.upgrade)||m.rows.some(x=>x.touched&&x.editing&&x.linked&&!x.target);reset.onclick=()=>{mappingState=makeMappingState(mappingContext(),false);renderMapping();tell('dkBrokerStatus','Unsaved mapping changes reset.');};
 save.onclick=()=>{
  try{
   const ctx=mappingContext();if(ctx.day!==m.day||ctx.token!==m.token)throw Error('Records changed. Reset and review before saving.');
   const changes=m.rows.filter(x=>x.touched||x.suggested||x.upgrade).map(x=>({recordId:x.id,tradeId:x.target,directionOverride:x.directionOverride===true}));
   if(!changes.length)return;
   const B=window.DKTradeLabBroker,active=visibleRecords(),next=B.applyMappings(active,ctx.trades,changes,Date.now(),uid),updated=new Map(next.map(r=>[r.id,r]));
   if(!persist({...store,records:store.records.map(r=>updated.get(r.id)||r)}))throw Error('Could not save changes.');
   mappingState=null;refreshRecords();refreshBroker();tell('dkBrokerStatus',changes.length+' mapping correction(s) saved · '+C.etInput().replace('T',' ')+' ET. Original records retained.');
  }catch(e){tell('dkBrokerStatus',e.message||String(e));}
 };
 actions.append(save,reset);host.append(actions);
 $('dkBrokerApply').disabled=m.stale||!m.sequence.entries.some(e=>e.status==='suggested'&&m.rows.some(x=>x.id===e.suggestedRecordId&&!x.target&&!x.touched&&!x.linked));
 $('dkBrokerApply').textContent='Suggest matches';
}

// Append-only broker grouping corrections; raw imported rows and mapping history are never edited.
const groupingPanel=el('details'),groupingHost=el('div',undefined,'dk-list');
groupingPanel.append(el('summary','Merge / split broker trades'),groupingHost);
$('dkBrokerMatches').before(groupingPanel);
let groupingRenderToken=null;
function renderGrouping(ctx){
 const scopes=new Map();
 for(const t of ctx.trades.filter(t=>t.groupingScope&&t.sourceRows?.length)){
  const key=t.groupingScope;if(!scopes.has(key))scopes.set(key,[]);scopes.get(key).push(t);
 }
 const choices=[...scopes].filter(([,ts])=>ts[0].broker==='Topstep'?ts.reduce((n,t)=>n+t.sourceRows.length,0)>1:ts.length>1||ts.some(t=>t.sourceRows.length>=4));
 groupingPanel.hidden=!choices.length;
 if(!choices.length){groupingHost.replaceChildren();groupingRenderToken=null;return;}
 const token=JSON.stringify([ctx.token,ctx.day,choices.map(([scope,ts])=>[scope,ts.map(t=>t.sourceRows.map(r=>r.id))]),(store.brokerImports||[]).filter(x=>x.groupingEvent&&x.calendarDates?.includes(ctx.day)).map(x=>x.id).sort()]);
 if(groupingRenderToken===token)return;groupingRenderToken=token;
 const select=el('select'),wrap=el('div',undefined,'dk-list'),label=el('label','Account / contract');
 const oldScope=groupingHost.querySelector('select')?.value;
 opt(select,choices.map(([scope,ts])=>({label:C.accountLabel(ts[0].accountLabel||ts[0].account)+' · '+ts[0].contract+(ts[0].broker==='Topstep'?' · '+ts[0].direction:' · 0DTE'),value:scope})));
 if(choices.some(([key])=>key===oldScope))select.value=oldScope;
 label.append(select);groupingHost.replaceChildren(el('p','Move whole broker rows between trade groups. Same-position overlaps group automatically. IBKR groups must be complete closed 0DTE fill sets with one direction. Assign a separate group to split, or the same group to merge. Save explicitly. Unlink affected journal mappings before regrouping; original CSV and notes stay intact.','dk-muted'),label,wrap);
 function renderScope(){
  const scope=select.value,ts=scopes.get(scope)||[],raw=ts.flatMap((t,i)=>t.sourceRows.map(r=>({...r,group:i+1}))).sort((a,b)=>(a.at??a.entryAt)-(b.at??b.entryAt)||(a.exitAt??a.at)-(b.exitAt??b.at)||a.id.localeCompare(b.id)),picks=[],ibkr=ts[0]?.broker==='IBKR';
  wrap.replaceChildren();
  for(const row of raw){
   const box=el('div',undefined,'dk-record'),pick=el('select'),lab=el('label','Trade group');
   opt(pick,Array.from({length:raw.length},(_,i)=>({label:'Group '+(i+1)+(i>=ts.length?' (new)':''),value:String(i+1)})));pick.value=String(row.group);picks.push({row,pick});lab.append(pick);
   box.append(el('strong',ibkr?mappingTime(row.at)+' ET · '+row.side+' '+row.quantity+' @ '+row.price:mappingTime(row.entryAt)+' → '+mappingTime(row.exitAt)+' ET · '+row.quantity+' qty'),el('p',ibkr?'Net cash '+row.netCash.toFixed(2):row.entryPrice+' → '+row.exitPrice+' · Net '+row.net.toFixed(2),'dk-muted'),lab);wrap.append(box);
  }
  const actions=el('div',undefined,'dk-actions'),save=el('button','Save grouping','dk-primary'),reset=el('button','Use automatic grouping');save.type=reset.type='button';actions.append(save,reset);wrap.append(actions);
  const partition=groups=>JSON.stringify(groups.map(g=>g.slice().sort()).sort((a,b)=>a[0].localeCompare(b[0])));
  function write(groups){
   try{
    if(mappingState?.dirty)throw Error('Save or reset pending journal mappings first.');
    const fresh=mappingContext();if(fresh.token!==ctx.token||fresh.day!==ctx.day)throw Error('Broker data changed. Refresh matches before regrouping.');
    const liveLinks=visibleRecords().map(r=>window.DKTradeLabBroker.activeMatch(r)?.sourceIds).filter(Boolean);
    const before=ts.map(t=>t.sourceRows.map(r=>r.id));
    if(groups&&partition(groups)===partition(before)){tell('dkBrokerStatus','Grouping unchanged.');return;}
    const afterSets=groups?new Set(groups.map(g=>JSON.stringify(g.slice().sort()))):null;
    const changed=ts.filter(t=>!afterSets||!afterSets.has(JSON.stringify(t.sourceRows.map(r=>r.id).sort())));
    if(changed.some(t=>brokerIds(t).some(id=>liveLinks.some(link=>link.includes(id)))))throw Error('Unlink the affected journal trade(s), save mappings, then adjust groups.');
    if(ibkr&&groups)window.DKTradeLabBroker.validateIBKRGrouping(ts.flatMap(t=>t.fills||[]),groups);
    const at=Date.now(),id=uid(),event={id,scope,at,groups},imp={id:'grouping|'+id,broker:ts[0].broker,accountLabel:ts[0].accountLabel||ts[0].account,filename:ts[0].broker+' grouping correction',recordedAt:at,calendarDates:[ctx.day],newCalendarDates:[],items:[],groupingEvent:event};
    if(!persist({...store,brokerImports:[...(store.brokerImports||[]),imp]}))throw Error('Could not save grouping.');
    mappingState=null;groupingRenderToken=null;refreshRecords();refreshBroker();tell('dkBrokerStatus','Grouping saved. Review journal matches; original executions retained.');
   }catch(e){tell('dkBrokerStatus',e.message||String(e));}
  }
  save.onclick=()=>{const groups=new Map();for(const {row,pick} of picks){if(!groups.has(pick.value))groups.set(pick.value,[]);groups.get(pick.value).push(row.id);}write([...groups.values()]);};
  reset.onclick=()=>write(null);
 }
 select.onchange=renderScope;renderScope();
}

function refreshBroker(forceSuggestions=false){try{
 const ctx=mappingContext();
 if(!mappingState||mappingState.day!==ctx.day||!mappingState.dirty&&(mappingState.token!==ctx.token||forceSuggestions===true))mappingState=makeMappingState(ctx);
 else if(mappingState.token!==ctx.token)mappingState.stale=true;
 $('dkBrokerSummary').textContent=ctx.trades.length+' broker trades for '+ctx.day+' · '+(store.brokerImports||[]).filter(x=>!x.groupingEvent).length+' saved CSV imports · '+ctx.trades.filter(t=>!t.uncertainStart&&!t.unresolved&&Number.isFinite(t.exitAt)&&t.status!=='open_or_missing_exit').length+' closed / available for review'+(ctx.sequence.excluded.length?' · '+ctx.sequence.excluded.length+' excluded (review starting position or allocation)':'');
 const summary=$('dkBrokerSummary'),accountsByKey=new Map();
 for(const t of ctx.trades){const key=C.accountKey(t.accountLabel||t.account),list=accountsByKey.get(key)||[];list.push(t);accountsByKey.set(key,list);}
 for(const [key,list] of accountsByKey){const ids=new Set(list.flatMap(brokerIds)),entries=ctx.sequence.entries.filter(e=>list.some(t=>t.id===e.tradeId)),linked=entries.filter(e=>e.status==='linked').length,closed=list.filter(t=>!t.uncertainStart&&!t.unresolved&&Number.isFinite(t.exitAt)&&t.status!=='open_or_missing_exit').length;summary.append(el('span',C.accountLabel(key)+' · '+ids.size+' imported source rows · '+list.length+' grouped trades · '+linked+'/'+list.length+' reconciled'+(closed<list.length?' · '+(list.length-closed)+' not matchable':''),'dk-broker-summary-line'));summary.lastChild.style.display='block';}
 $('dkBrokerIssues').textContent=brokerIssues.join('\n');
 $('dkSavedImports').replaceChildren(...(store.brokerImports||[]).filter(x=>!x.groupingEvent&&!x.riskDeskExport).slice().sort((a,b)=>b.recordedAt-a.recordedAt).map(imp=>{const card=el('article',undefined,'dk-record'),open=el('button','Open date'),dates=(imp.calendarDates||[]).slice().sort();open.disabled=!dates.length;open.onclick=()=>{switchJournalDay(dates.at(-1));refreshBroker();};card.append(el('strong',imp.filename||'Saved CSV'),el('p',C.accountLabel(imp.accountLabel||imp.broker)+' · '+dates.join(', ')+' · '+(imp.items||[]).length+' source rows','dk-muted'),open);return card;}));
 renderMapping();renderGrouping(ctx);
 }catch(e){tell('dkBrokerStatus',e.message||String(e));}}

async function linkBroker(t,id){try{const sourceIds=brokerIds(t),already=visibleRecords().some(r=>r.brokerMatch?.sourceIds?.some(x=>sourceIds.includes(x)));if(already)throw Error('Execution already linked.');const link={sourceIds,trade:t,linkedAt:Date.now(),source:'broker CSV; user-confirmed linkage'};let rows;if(id){const old=store.records.find(r=>r.id===id);if(!old||C.isRemoved(old.id,store.visibility)||old.status!=='live'||old.brokerMatch)throw Error('Record not available for linking');rows=store.records.map(r=>r.id===id?{...r,brokerMatch:link}:r);}else{const newId='broker-'+await shaText(JSON.stringify(sourceIds.slice().sort()));if(store.records.some(r=>r.id===newId))throw Error('Already recorded. Restore the removed record from Trade Journal.');rows=[...store.records,{id:newId,recordedAt:Date.now(),calendarDate:C.etDate(t.entryAt),status:'live',fields:{direction:t.direction,instrument:t.instrument,account:t.accountLabel||C.accountKey(t.account),notes:'',label:'',confluence:[],paReferences:[]},plan:null,marketAtRecord:null,notes:[],fills:null,brokerMatch:link,provenance:'broker-imported; no contemporaneous journal observation'}];}if(persist({...store,records:rows})){refreshRecords();refreshBroker();tell('dkBrokerStatus','Execution linked; original journal fields preserved.');}}catch(e){tell('dkBrokerStatus',e.message||String(e));}}
async function refreshSingleBrokerFlat(){const file=$('dkBrokerFile').files[0];$('dkBrokerFlat').checked=false;$('dkBrokerFlatLabel').hidden=true;if(file&&$('dkBrokerType').value==='IBKR')try{const B=window.DKTradeLabBroker,rows=B.ibkr(await file.text(),'America/New_York');if($('dkBrokerFile').files[0]===file&&$('dkBrokerType').value==='IBKR')$('dkBrokerFlatLabel').hidden=!rows.some(x=>!B.is0DTEFill(x));}catch{}}
 $('dkBrokerFile').onchange=async()=>{await refreshSingleBrokerFlat();if($('dkBrokerFile').files.length)tell('dkBrokerStatus','File selected. '+($('dkBrokerType').value==='Topstep'&&!$('dkBrokerAccount').value.trim()?'Enter your stable account label (e.g. Combine), then press Import CSV.':'Press Import CSV to load the trades.'));};$('dkReplayImported').onclick=()=>show('replay',{day:brokerDay()});$('dkBrokerRefresh').onclick=()=>refreshBroker(true);
function dailyBrokerRecords(day){
 const seq=daySequence(day),entries=new Map(seq.entries.map(e=>[e.tradeId,e])),map=new Map();
 for(const t of brokerRows().filter(t=>C.etDate(t.entryAt)===day)){
  const e=entries.get(t.id);
  const r={id:'raw-broker|'+t.id,recordedAt:t.entryAt,status:'live',fields:{instrument:t.instrument,direction:t.direction},brokerMatch:{trade:t}};
  map.set(t.id,{r,label:e?.label?'Trade '+e.label:t.contract,account:t.accountLabel||t.account,broker:true});
 }
 for(const r of visibleRecords().filter(r=>r.status==='live'&&replayDateOf(r)===day)){
  const t=r.brokerMatch?.trade;
  if(t){if(!map.has(t.id))map.set(t.id,{r,label:'Trade '+(r.fields.label||'Unknown'),account:r.fields.account||t.accountLabel||t.account,broker:true});}
  else if(!seq.entries.some(e=>e.suggestedRecordId===r.id&&e.status==='suggested'))map.set('manual|'+r.id,{r,label:'Journal '+(r.fields.label||'Unknown')+' (unlinked)',account:r.fields.account,broker:false});
 }
 return [...map.values()];
}
function dailyRequirementGroups(day){
 const groups=new Map();
 for(const item of dailyBrokerRecords(day)){
  for(const req of C.tradeDataRequirements(item.r)){
   if(!groups.has(req.key))groups.set(req.key,{key:req.key,label:req.label,symbol:req.symbol,session:req.session,items:[]});
   groups.get(req.key).items.push({...item,req,coverage:C.requirementCoverage(datasets,req),window:C.tradeDataWindow(item.r)});
  }
 }
 return [...groups.values()];
}
function dailyUploadButton(label,hint){
 const b=el('button',label);b.type='button';b.onclick=()=>chooseDailyFiles(hint);return b;
}
// Row labels are presentation only: transient queue plus existing import provenance.
function dailyUploadStatus(hint,day,label,good,names=[]){
 const node=el('span',label,'dk-data-status '+(good?'dk-good':'dk-muted'));
 node.dataset.dailyUpload=JSON.stringify({hint,day,label,good,names:[...new Set(names.filter(n=>typeof n==='string'&&n))]});
 return node;
}
function dailyUploadTarget(item){
 const h=item.hint||{};
 if(h.account){
  if(item.kind===h.kind&&!item.inspecting&&!item.error)return item.account?{kind:item.kind,account:item.account}:null;
  return {kind:h.kind,account:h.account};
 }
 if(h.symbol)return {kind:'candles',symbol:h.symbol,session:h.session||null};
 if((item.kind==='Topstep'||item.kind==='IBKR')&&item.account)return {kind:item.kind,account:item.account};
 return item.candleTarget||null;
}
function updateDailyUploadLabels(){
 for(const node of document.querySelectorAll('#dkDailyImports [data-daily-upload]')){
  const {hint,day,label,good,names}=JSON.parse(node.dataset.dailyUpload);
  const staged=dailyBatch.filter(item=>{
   const t=dailyUploadTarget(item);
   if(!t||t.kind!==hint.kind)return false;
   if(['saved','duplicate','conflict'].includes(item.state)&&!item.days.includes(day))return false;
   return hint.account?t.account===hint.account:t.symbol===hint.symbol&&(t.session||null)===(hint.session||null);
  });
  const entries=staged.map(item=>{
   const status=item.inspecting?'Reading':item.state==='saved'?(item.conflictRows?'Imported with conflicts':'Imported'):item.state==='duplicate'?'Already imported':item.state==='conflict'?'Conflict':dailyItemIssue(item,day)?'Selected · blocked':'Selected · not imported';
   return {name:item.file.name,status,good:item.state==='saved'&&!item.conflictRows||item.state==='duplicate'};
  });
  const text=[...entries.map(x=>x.name+' · '+x.status),...names.filter(n=>!entries.some(x=>x.name===n)).map(n=>n+' · '+label)].join(' / ');
  node.textContent=(text||label)+(hint.symbol&&entries.length?' · Coverage: '+label:'');node.title=node.textContent;
  node.classList.toggle('dk-good',entries.length?entries.every(x=>x.good)&&(!hint.symbol||good):good);
  node.classList.toggle('dk-muted',!node.classList.contains('dk-good'));
 }
}
function dailyCandleNames(dayData,day,symbol,session){
 return dayData.filter(x=>x.d.symbol===symbol&&(!session||C.spxSourceSession(x.d)===session)).flatMap(({d})=>(d.files||[]).filter(f=>Number.isFinite(f.first)&&Number.isFinite(f.last)&&C.etDate(f.first*1000)<=day&&C.etDate(f.last*1000)>=day).map(f=>f.name));
}
function refreshDailyImports(day=brokerDay()){
 if(panels.dailyJournal.hidden||journalView!=='daily')return;
 tell('dkDailyImportDate',day+' ET · file timestamps determine saved dates.');
 const items=dailyBrokerRecords(day),imports=(store.brokerImports||[]).filter(x=>!x.groupingEvent&&x.calendarDates?.includes(day));
 const accountsHost=$('dkDailyAccounts');accountsHost.replaceChildren();
 for(const a of accounts()){
  const saved=imports.filter(x=>x.accountLabel===a.key),trades=items.filter(x=>x.broker&&C.accountKey(x.account)===a.key);
  const box=el('div',undefined,'dk-record'),head=el('div',undefined,'dk-data-row');
  head.append(el('strong',a.label,'dk-data-title'),dailyUploadStatus({account:a.key,kind:a.broker},day,saved.length?'Uploaded':trades.length?'Execution linked':'Not uploaded',!!(saved.length||trades.length),saved.filter(x=>!x.riskDeskExport).map(x=>x.filename)),dailyUploadButton('Upload CSV',{account:a.key,kind:a.broker}));
  box.append(head,el('small',saved.length?saved.length+' CSV(s) · '+trades.length+' trade/fill windows':trades.length?'Execution linked; original CSV not listed':'No export recorded; zero trades not established.','dk-muted'));accountsHost.append(box);
 }
 const host=$('dkDailyCoverage'),savedHost=$('dkDailySavedData');host.replaceChildren();savedHost.replaceChildren();updateDailyUploadLabels();
 if(dailyCandleError){tell('dkDailyCoverageStatus','Market-data storage could not be read: '+dailyCandleError);return;}
 if(!dailyCandleLoaded){tell('dkDailyCoverageStatus','Reading saved market data…');return;}
 const groups=dailyRequirementGroups(day),needed=groups.flatMap(g=>g.items),count=needed.filter(x=>x.coverage.state==='complete').length,dayData=datasets.map(d=>({d,count:sourceCoverage(d,day)})).filter(x=>x.count>0);
 tell('dkDailyCoverageStatus',groups.length?count+' / '+needed.length+' trade-data windows covered · holding minutes, not full-session coverage. Unlinked journal times are estimates.':'Upload broker CSVs to identify exact contracts and holding times.');
 for(const g of groups){
  const box=el('div',undefined,'dk-record'),head=el('div',undefined,'dk-data-row'),done=g.items.filter(x=>x.coverage.state==='complete').length,partial=g.items.some(x=>x.coverage.state==='partial');
  head.append(el('strong',g.label+(g.symbol?' · 1m':''),'dk-data-title'),g.symbol?dailyUploadStatus({kind:'candles',symbol:g.symbol,session:g.session},day,done===g.items.length?'Covered':done||partial?'Partial':'Missing',done===g.items.length,dailyCandleNames(dayData,day,g.symbol,g.session)):el('span','Identify contract','dk-data-status dk-muted'));
  if(g.symbol)head.append(dailyUploadButton('Upload',{kind:'candles',symbol:g.symbol,session:g.session}));
  box.append(head);const details=el('details');details.append(el('summary',done+' / '+g.items.length+' trade windows covered'));
  for(const x of g.items){
   const c=x.coverage,w=x.window;
   const spans=x.req.windows.map(q=>C.etInput(q.from*1000).replace('T',' ').slice(0,16)+' → '+C.etInput(q.to*1000).replace('T',' ').slice(0,16)).join(' / ');
   const desc=c.state==='unknown'?x.req.reason:c.covered+'/'+c.expected+' complete minutes'+(c.source?' · '+c.source:'');
   details.append(el('p',[x.label,C.accountLabel(x.account||''),desc,spans?spans+' ET':'',w?.exitKnown?'':'Exit not broker-verified',!x.broker?'Estimated journal time':''].filter(Boolean).join(' · '),'dk-muted'));
  }
  box.append(details);host.append(box);
 }
 
 for(const [symbol,session,name] of [['NQ',null,'NQ'],['SPX','cash','SPX cash'],['SPX','noncash','SPX500USD / CFD']]){
  if(groups.some(g=>g.symbol===symbol&&g.session===session))continue;
  const found=dayData.some(x=>x.d.symbol===symbol&&(!session||C.spxSourceSession(x.d)===session)),row=el('div',undefined,'dk-data-row');
  row.append(el('span',name,'dk-data-title'),dailyUploadStatus({kind:'candles',symbol,session},day,found?'Data exists':'No data · not yet required',found,dailyCandleNames(dayData,day,symbol,session)),dailyUploadButton('Upload',{kind:'candles',symbol,session}));host.append(row);
 }
 for(const {d,count} of dayData){
  const box=el('div',undefined,'dk-record'),frame=d.timeframe||'1m';
  const head=el('div',undefined,'dk-data-row'),replace=dailyUploadButton('Replace',{kind:'candles',symbol:d.symbol,replaceId:d.id,replaceDay:day,replaceFrame:frame,replaceSource:d.source});replace.dataset.replaceCandle=d.id;replace.title='Replace only '+day+' ET · '+d.source+' · '+frame;head.append(el('strong',C.optionLabel(d.symbol)+' · '+frame+' · '+d.source,'dk-data-title'),replace);const names=dailyCandleNames([{d}],day,d.symbol,null);box.append(head,el('small',([...new Set(names)].join(' / ')||d.source)+' · '+count+' complete source bars','dk-muted'));savedHost.append(box);
 }
 if(!dayData.length)savedHost.append(el('p','No complete candles saved for this date.','dk-muted'));
 renderDailyBatch();
}
let dailyBatch=[],dailyBatchBusy=false,dailyPickHint={};
function chooseDailyFiles(hint={}){if(dailyBatchBusy)return;dailyPickHint=hint;$('dkDailyFiles').click();}
function dateMismatch(days,day){return !days.includes(day);}
function mismatchText(days,day){return 'Wrong date: selected '+day+' ET; file contains '+(days.join(', ')||'no detected dates')+' ET.';}
function dailyItemIssue(item,day=brokerDay()){
 if(item.error)return item.error;
 if(item.state==='saved'||item.state==='duplicate')return '';
 if(item.hint.kind&&item.kind!==item.hint.kind)return 'Wrong file type: expected '+item.hint.kind+', detected '+item.kind+'.';
 if(item.kind==='candles'){
  if(item.hint.symbol&&item.detected.symbol!==item.hint.symbol)return 'Wrong instrument: expected '+C.optionLabel(item.hint.symbol)+', detected '+C.optionLabel(item.detected.symbol)+'.';
  if(item.hint.session&&C.spxSourceSession(item.detected)!==item.hint.session)return 'Wrong SPX source: expected '+(item.hint.session==='cash'?'SP:SPX cash':'SPX500USD / CFD')+'.';
  if(item.hint.replaceId){if(item.hint.replaceDay!==day)return 'Return to '+item.hint.replaceDay+' ET to replace this file.';if(item.detected.frame!==item.hint.replaceFrame)return 'Replacement must use the same '+item.hint.replaceFrame+' interval.';if(!item.days.includes(day))return mismatchText(item.days,day);}
 }
 if(dateMismatch(item.days,day)&&item.otherDateApproved!==day)return mismatchText(item.days,day);
 if(item.kind==='Topstep'||item.kind==='IBKR'){
  if(!accounts().some(a=>a.key===item.account&&a.broker===item.kind))return 'Choose the correct trading account.';
  if(item.kind==='IBKR'&&!item.eastern)return 'Confirm IBKR timestamps are Eastern.';
 }
 return '';
}
function dailyReady(item){return !['saved','duplicate','conflict'].includes(item.state)&&!dailyItemIssue(item);}
function dailyBatchCheckbox(checked,caption,onChange){
 const label=el('label'),input=el('input');input.type='checkbox';input.checked=checked;input.disabled=dailyBatchBusy;
 input.onchange=()=>{onChange(input.checked);renderDailyBatch();};label.append(input,document.createTextNode(' '+caption));return label;
}
function renderDailyBatch(){
 const host=$('dkDailyBatch');if(!host)return;updateDailyUploadLabels();host.replaceChildren();
 for(const item of dailyBatch){
  const row=el('div',undefined,'dk-record'),head=el('div',undefined,'dk-data-row'),remove=el('button','Remove');
  remove.type='button';remove.disabled=dailyBatchBusy;remove.onclick=()=>{dailyBatch=dailyBatch.filter(x=>x!==item);renderDailyBatch();};head.append(el('strong',item.file.name,'dk-data-title'),remove);
  row.append(head,el('small',[item.kind,item.sourceDescription,item.rows?item.rows+' rows':null,item.days.length?item.days.join(', ')+' ET':null].filter(Boolean).join(' · '),'dk-muted'));if(item.hint.replaceId)row.append(el('p','Replace '+item.hint.replaceDay+' ET · '+item.hint.replaceSource+' · '+item.hint.replaceFrame+' with this file. Only this date is changed; any existing data for the replacement source on this date is superseded. All original files remain recoverable.','dk-muted'));
  if(!item.error&&!['saved','duplicate','conflict'].includes(item.state)){
   const controls=el('div',undefined,'dk-batch-options');
   if(item.kind==='Topstep'||item.kind==='IBKR'){
    const label=el('label','Account'),select=el('select');opt(select,[{label:'Choose account',value:''},...accounts().filter(a=>a.broker===item.kind).map(a=>({label:a.label,value:a.key}))]);
    select.value=item.account||'';select.disabled=dailyBatchBusy;select.onchange=()=>{item.account=select.value;renderDailyBatch();};label.append(select);controls.append(label);
    if(item.kind==='IBKR'){
     controls.append(dailyBatchCheckbox(!!item.eastern,'Export timestamps are Eastern (ET)',v=>item.eastern=v));if(item.hasNon0DTE)controls.append(dailyBatchCheckbox(!!item.flatAtStart,'Non-0DTE contracts: no open starting positions',v=>item.flatAtStart=v));
    }
   }
   if(!item.hint.replaceId&&dateMismatch(item.days,brokerDay())){
    controls.append(dailyBatchCheckbox(item.otherDateApproved===brokerDay(),'I intend to import these other dates (not the selected day).',v=>item.otherDateApproved=v?brokerDay():null));
    if(item.days.length===1){const open=el('button','Open '+item.days[0]);open.type='button';open.disabled=dailyBatchBusy;open.onclick=()=>switchJournalDay(item.days[0]);controls.append(open);}
   }
   row.append(controls);
  }
  const issue=dailyItemIssue(item),status=['saved','duplicate','conflict'].includes(item.state)?item.result+(item.conflictDetails?' · '+item.conflictDetails:''):issue||'Ready to import';
  const notice=el('p',status,'dk-status');notice.style.color=issue||item.conflictRows?'#fca5a5':'#86efac';row.append(notice);host.append(row);
 }
 const ready=dailyBatch.filter(dailyReady).length,blocked=dailyBatch.filter(x=>!['saved','duplicate','conflict'].includes(x.state)&&!dailyReady(x)).length;
 $('dkDailyImportReady').disabled=dailyBatchBusy||!ready;$('dkDailyClearBatch').disabled=dailyBatchBusy;$('dkDailyChooseFiles').disabled=dailyBatchBusy;$('dkDailyFiles').disabled=dailyBatchBusy;
 const replacing=dailyBatch.filter(x=>dailyReady(x)&&x.hint.replaceId).length;$('dkDailyImportReady').textContent=replacing?(ready===replacing?'Replace '+replacing+' confirmed file'+(replacing===1?'':'s'):'Import / replace '+ready+' confirmed files'):'Import '+ready+' confirmed file'+(ready===1?'':'s');
 if(!dailyBatchBusy)tell('dkDailyBatchStatus',dailyBatch.length?ready+' ready · '+blocked+' blocked · '+dailyBatch.filter(x=>['saved','duplicate','conflict'].includes(x.state)).length+' processed':'Choose or drop CSV files to preview before importing.');
}
async function stageDailyFiles(files,hint={}){
 if(dailyBatchBusy||!files.length)return;if(hint.replaceId&&files.length!==1){tell('dkDailyBatchStatus','Choose one replacement CSV at a time.');return;}dailyBatchBusy=true;renderDailyBatch();
 try{
  for(const file of files){
   const item={file,hint:{...hint},kind:'unknown',days:[],state:'pending',account:'',eastern:false,flatAtStart:false,inspecting:true};dailyBatch.push(item);updateDailyUploadLabels();tell('dkDailyBatchStatus','Inspecting '+file.name+'…');
   try{
    item.raw=await file.text();item.kind=C.csvImportKind(item.raw);
    if(item.kind==='candles'){
     const d=detectCandleImport(item.raw,file.name,null);item.detected=d;item.candleTarget={kind:'candles',symbol:d.symbol,session:C.spxSourceSession(d)};item.sourceDescription=d.source+' · '+d.frame;
     item.days=[...new Set(d.parsed.bars.filter(b=>!b.edge).map(b=>C.etDate(b.time*1000)))].sort();item.rows=d.parsed.bars.length;
     if(!item.days.length)throw Error('No complete candle dates detected.');
    }else if(item.kind==='Topstep'||item.kind==='IBKR'){
     const B=window.DKTradeLabBroker,parsed=item.kind==='Topstep'?B.topstep(item.raw,'PREVIEW_ONLY'):B.ibkr(item.raw,'America/New_York');
     if(!parsed.length)throw Error('No execution rows detected.');
     if(item.kind==='IBKR'&&new Set(parsed.map(x=>x.account)).size>1)throw Error('Multiple IBKR source accounts; export separately.');
     item.hasNon0DTE=item.kind==='IBKR'&&parsed.some(x=>!B.is0DTEFill(x));item.rows=parsed.length;item.days=[...new Set(parsed.map(x=>C.etDate(x.entryAt||x.at)))].sort();
     if(hint.account&&hint.kind===item.kind)item.account=hint.account;
    }else throw Error('Unrecognized CSV headers. Use original broker or TradingView CSV export.');
   }catch(e){item.error=e.message||String(e);}finally{item.inspecting=false;updateDailyUploadLabels();}
  }
 }finally{dailyBatchBusy=false;renderDailyBatch();}
}
async function importDailyBatch(){
 if(dailyBatchBusy)return;const day=brokerDay(),ready=dailyBatch.filter(dailyReady);if(!ready.length)return;dailyBatchBusy=true;renderDailyBatch();
 try{
  for(const item of ready){
   if(brokerDay()!==day){tell('dkDailyBatchStatus','Journal date changed. Review remaining files before importing.');break;}
   if(dailyItemIssue(item,day))continue;tell('dkDailyBatchStatus','Importing '+item.file.name+'…');
   try{
    let result;
    if(item.kind==='candles'){
     const run=candleImportQueue.catch(()=>{}).then(()=>importCandles(item.file,null,{stayOnJournal:true,raw:item.raw,journalDay:day,allowOtherDate:item.otherDateApproved===day,replacement:item.hint.replaceId?item.hint:null}));
     candleImportQueue=run.catch(()=>{});result=await run;if(result.status==='error')throw Error(result.error);
    }else result=await saveBrokerCSV(item.file,item.kind,item.account,{raw:item.raw,eastern:item.eastern,flatAtStart:item.flatAtStart,journalDay:day,allowOtherDate:item.otherDateApproved===day});
    if(result.replaced){dailyBatch=dailyBatch.filter(x=>x===item||!(x.kind==='candles'&&['saved','duplicate','conflict'].includes(x.state)&&x.days.includes(day)&&[item.hint.replaceSource,result.source].some(src=>x.sourceDescription===src+' · '+result.frame)));}item.state=result.status==='conflict'?'conflict':result.status;item.result=result.replaced?'Replaced · '+day+' ET · '+result.rows+' bars · '+result.source:importResultText(result,item.kind);item.conflictRows=result.conflictRows||0;item.conflictDetails=(result.conflicts||[]).map(x=>x.reason||String(x)).join('; ');delete item.raw;delete item.detected;refreshRecords();
   }catch(e){item.error=e.message||String(e);}
  }
 }finally{dailyBatchBusy=false;refreshRecords();refreshBroker();renderDailyBatch();}
}
function bindDailyImports(){
 $('dkDailyChooseFiles').onclick=()=>chooseDailyFiles();
 $('dkDailyFiles').onchange=e=>{const files=[...e.target.files],hint=dailyPickHint;e.target.value='';dailyPickHint={};stageDailyFiles(files,hint);};
 const drop=$('dkDailyDrop');drop.addEventListener('dragover',e=>{e.preventDefault();drop.dataset.drag='true';});drop.addEventListener('dragleave',()=>{delete drop.dataset.drag;});drop.addEventListener('drop',e=>{e.preventDefault();delete drop.dataset.drag;stageDailyFiles([...e.dataTransfer.files]);});
 $('dkDailyClearBatch').onclick=()=>{if(!dailyBatchBusy){dailyBatch=[];renderDailyBatch();}};
 $('dkDailyReplay').onclick=()=>{$('dkReplayPick').value='';show('replay',{day:brokerDay()});};
 $('dkDailyImportReady').onclick=importDailyBatch;
}

// Read-only projection. A checkpoint time is never a submitted note time.
function sessionThoughts(archive,records,start,end){
 const cleared=new Set();
 const linked=new Set(),submitted=new Set(),seen=new Map(),latest=new Map();
 for(const r of records){
  if(r.sourceDraftId)submitted.add(r.sourceDraftId);
  for(const n of C.tradeNarrationTimeline(r))linked.add(n.id);
 }
 for(const x of archive){
  const d=x.draft,id=x.draftId||d?.handoffId;
  if(!d||d.editRecordId||d.retro?.enabled)continue;
  if(x.reason==='cleared_form'&&id)cleared.add(id);
  for(const n of C.tradeNarrationNotes(d.fields)){
   if(n.at<start||n.at>=end||n.retrospective||n.origin!=='capture'||linked.has(n.id)||seen.has(n.id))continue;
   seen.set(n.id,{id:n.id,captureId:n.captureId,kind:'timestamped_note',text:n.text,at:n.at,atET:C.etInput(n.at),atUtc:new Date(n.at).toISOString()});
  }
  if(!id||submitted.has(id)||!(x.savedAt>=start&&x.savedAt<end))continue;
  const prev=latest.get(id);
  if(!prev||prev.savedAt<x.savedAt||prev.savedAt===x.savedAt&&String(prev.id)<String(x.id))latest.set(id,x);
 }
 const thoughts=[...seen.values()];
 for(const [captureId,x] of latest){
  const text=String(x.draft.fields?.tradeNoteDraft||'').trim();
  if(!text)continue;
  const at=x.savedAt;
  thoughts.push({captureId,kind:'unfinished_text',text,checkpointAt:at,checkpointAtET:C.etInput(at),checkpointAtUtc:new Date(at).toISOString()});
 }
 for(const n of thoughts)if(cleared.has(n.captureId))n.clearedForm=true;
 return thoughts.sort((a,b)=>(a.at??a.checkpointAt)-(b.at??b.checkpointAt));
}
async function sessionPacket(day=$('dkDay').value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))throw Error('Select an export date.');
 if(!flushLocalHandoff({requireRecorder:true}))throw Error('Save the daily journal, recorder history and capture draft before exporting.');const rows=recordsOn(day),start=C.fromET(day+'T00:00:00'),nextDay=new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10),end=C.fromET(nextDay+'T00:00:00');
 const archive=captureDraftArchive();
 const observations=window.DKMarketStateRecorder.evaluationStates(store.states),states=observations.filter(s=>C.etDate(s.at)===day),carry=observations.filter(s=>s.at<start).at(-1);const marketStateHistory=window.DKMarketStateRecorder.session(store.states,start,end);
 const levelEvents=store.levels.filter(e=>e.effectiveAt<end||C.etDate(e.recordedAt)===day);
 let freshDatasets,candleStorageWarning=null;try{freshDatasets=C.effectiveCandleDatasets(await getDatasets());}catch(e){freshDatasets=datasets;candleStorageWarning='Could not read saved candle storage: '+(e.message||String(e));}const candleEvidence=R.candleEvidence(freshDatasets,day);if(candleStorageWarning)candleEvidence.storageWarning=candleStorageWarning;const brokerSequence=daySequence(day);const brokerTrades=brokerRows().filter(t=>C.etDate(t.entryAt)===day);const tradeDataCoverage=brokerTrades.map(t=>({tradeId:t.id,contract:t.contract,window:C.tradeDataWindow({brokerMatch:{trade:t}}),requirements:C.tradeDataRequirements({brokerMatch:{trade:t}}).map(req=>({...req,...C.requirementCoverage(freshDatasets,req)}))}));const optionCoverage=brokerTrades.filter(t=>t.option).map(t=>({tradeId:t.id,contract:t.contract,option:t.option,required:tradeDataCoverage.find(x=>x.tradeId===t.id).requirements.map(req=>({...req,frame:'1m',available:req.state==='complete'}))}));return {schema:'dk-trade-lab-daily-v1',exportVersion:26,sessionThoughts:sessionThoughts(archive,store.records,start,end),reviewPackageVersion:'dk-review-package-v3',aiReviewCorrections:rows.filter(r=>!r.rawBroker).map(r=>R.aiSummary(r)),tradeNarrationNotes:rows.flatMap(r=>C.tradeNarrationTimeline(r).map(n=>({...n,submittedAtET:C.etInput(n.at),submittedAtUtc:new Date(n.at).toISOString(),recordId:r.id,journalLabel:r.fields?.label||null,tradeDateET:r.calendarDate,tradeEntryAt:r.brokerMatch?.trade?.entryAt??C.manualEntryAt(r)??r.fills?.entryAt??r.reportedEntryAt??null,tradeExitAt:r.brokerMatch?.trade?.exitAt??C.manualExitAt(r)??r.fills?.exits?.at(-1)?.at??null}))),postTradeReviewNotes:rows.flatMap(r=>C.postTradeReviewNotes(r).map(n=>({...n,origin:n.origin||(String(n.source||'').includes('replay')?'replay':'unknown'),recordId:r.id,journalLabel:r.fields?.label||null,tradeDateET:r.calendarDate,tradeEntryAt:r.brokerMatch?.trade?.entryAt??C.manualEntryAt(r)??r.fills?.entryAt??r.reportedEntryAt??null,tradeExitAt:r.brokerMatch?.trade?.exitAt??C.manualExitAt(r)??r.fills?.exits?.at(-1)?.at??null}))),decisionDefinitions:R.decisionDefinitions,decisionDefinitionsCatalog:R.definitionsCatalog,independentReviewTags:rows.map(r=>({recordId:r.id,tags:R.reviewTags(r)})).filter(x=>x.tags.length),optionCoverage,tradeDataCoverage,levelTickerCatalog:availableTickers(),calendarDateET:day,exportedAtUtc:new Date().toISOString(),timeZone:'America/New_York',records:rows,currentJournalDetails:rows.filter(r=>latestDetails(r)).map(r=>({recordId:r.id,revisionId:latestDetails(r).id,recordedAt:latestDetails(r).at,fields:currentDetails(r),retrospective:true,concurrentHeads:detailHeads(r).map(n=>n.id)})),manualEntryTimes:rows.filter(r=>C.manualEntryAt(r)!==null).map(r=>({recordId:r.id,label:r.fields?.label||null,entryAt:C.manualEntryAt(r),recordedAt:C.manualEntryEvent(r)?.at,source:'user-reported entry; reconciliation only'})),manualExitTimes:rows.filter(r=>C.manualExitAt(r)!==null).map(r=>({recordId:r.id,label:r.fields?.label||null,exitAt:C.manualExitAt(r),recordedAt:C.manualExitEvent(r)?.at,source:'user-reported final exit; reconciliation only'})),reconciliation:brokerSequence,brokerTrades,brokerImportIssues:[...brokerIssues],tradeTheses:rows.map(R.thesis),captureDrafts:archive.filter(x=>C.etDate(x.savedAt)===day||x.draft?.plan?.at&&C.etDate(x.draft.plan.at)===day||String(x.draft?.retro?.time||'').slice(0,10)===day),activeCaptureDraft:meaningfulCapture(draft)?structuredClone(draft):null,activeDraftWarning:'Unsubmitted draft, not an execution. Inspect timestamps.',syncConflicts:store.syncConflicts||[],candleEvidence,reviewInstructions:{sessionThoughts:'Read sessionThoughts even on zero-trade days. Align timestamped_note with market observations and available candles at the note time. These are thoughts only. Never infer an order, missed trade, fill or performance result. Unfinished text has only a backup time and cannot establish when a thought occurred. Do not count draft snapshots as additional observations.',chronology:'Use marketStateHistory for explicit device-origin locked decisions and recording gaps, including sessions with zero trades. Legacy states are not confirmed locks. Never use paused/test data or candles closing after an observation. Freeze setup and entry at actual entry or decision. An active frozen plan retains its original context and fields; released plans remain in planHistory as earlier versions, not the final plan. Submission state is separately recorded and not necessarily actual entry-time state. Original user labels and retrospective revisions are not independent facts. RetrospectiveMarketState in fields or journal revisions is a user-recalled market state at the reported entry reference; its actual recordedAt remains after entry. Never use it as a contemporaneous snapshot or replace historical state events with it. All postTradeReviewNotes and notes of kind post_trade_review are explicitly hindsight: never use them as contemporaneous setup/entry evidence or let them anchor a blind reconstruction. The replay cursor is historical chart time, not the note creation time. Review price data before revealing outcome. '+R.decisionDefinitions.reviewStandard,master:'Review before explicit commit; reconcile both canonical masters. Preserve executed trades, daily journal, premarket evidence and meaningful thoughts. Keep missed, cancelled and unfilled opportunities separate from executed trades.',market:'Source-separated OHLCV and coverage; no imputation or silent conflict resolution. Prefer cash SPX in RTH; label CFD fallback. Attach original CSVs for missing or uncertain evidence.'},removedRecords:recordsOn(day,true).filter(r=>C.isRemoved(r.id,store.visibility)),visibility:(store.visibility||[]).filter(v=>recordsOn(day,true).some(r=>r.id===v.recordId)),dailyJournal:C.noteVersion(store.dailyNotes||[],day)?.text||'',dailyNotes:(store.dailyNotes||[]).filter(n=>n.day===day),dailyNoteConflicts:C.noteHeads(store.dailyNotes||[],day).length>1,accounts:accounts(),accountEvents:store.accounts||[],states,marketStateHistory,carryInState:carry?.state?carry:null,levels:levelEvents,styles:store.styles||[],brokerImports:(store.brokerImports||[]).filter(b=>b.calendarDates?.includes(day)),executionVerification:'Manual entry and exit times are user-reported reconciliation hints only, never inferred fills or verified exits. Original broker exports determine execution times and prices.',marketData:'Embedded raw OHLCV with source and coverage. Attach original CSVs where missing or reconciliation requires them.'};
}
function fileFor(data,name){return new File([JSON.stringify(data,null,2)],name,{type:'application/json'});}
function download(file){const u=URL.createObjectURL(file),a=el('a');a.href=u;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);}
const dailyExportDialog=el('dialog',undefined,'dk-modal');dailyExportDialog.id='dkDailyExportDialog';dailyExportDialog.setAttribute('aria-label','Daily review export coverage');document.body.append(dailyExportDialog);
let exportBusy=false;
async function openDailyExport(day,statusId){
 if(exportBusy||dailyExportDialog.open)return;
 const status=message=>tell(statusId,message);
 try{
  if(dailyBatchBusy)throw Error('Finish the current CSV import before exporting.');
  if(mappingState?.day===day&&mappingState.dirty){dailyImportBox.open=true;$('dkDailyBrokerDetails').open=true;throw Error('Save or reset the pending broker mappings before exporting.');}
  exportBusy=true;status('Preparing the saved review package for '+day+' ET…');
  const packet=await sessionPacket(day),summary=R.exportCoverage(packet);
  packet.exportCoverage=summary;
  if(day===$('dkJournalDay').value)renderSessionThoughts(day,packet.sessionThoughts);
  const file=fileFor(packet,'DK-daily-'+packet.calendarDateET+'.json'),header=el('div',undefined,'dk-head'),close=el('button','✕');
  close.type='button';close.setAttribute('aria-label','Close export summary');close.onclick=()=>dailyExportDialog.close();header.append(el('h3','Export '+packet.calendarDateET+' ET'),close);
  const size=file.size>=1048576?(file.size/1048576).toFixed(1)+' MB':Math.max(1,Math.round(file.size/1024))+' KB';
  dailyExportDialog.replaceChildren(header,el('p','One JSON · '+size+' · includes all available saved evidence for the selected date.','dk-muted'));
  function row(name,value,detail,tone='dk-muted'){const item=el('div',undefined,'dk-export-row');item.append(el('strong',name),el('span',value,tone));if(detail)item.append(el('small',detail,'dk-muted'));dailyExportDialog.append(item);}
  dailyExportDialog.append(el('h4','Journal & review'));
  row('Journal records',String(summary.journal.records),summary.journal.executed+' executed records · '+summary.journal.linked+' confirmed broker links · '+summary.journal.reviewNotes+' trade review notes');
  const timed=packet.sessionThoughts.filter(n=>n.kind==='timestamped_note').length;
  row('Session thoughts',String(packet.sessionThoughts.length),timed+' timestamped · '+(packet.sessionThoughts.length-timed)+' unfinished · separate from trades');
  row('Daily journal',summary.journal.dailyNotes?'Included':'Not recorded',summary.journal.dailyNotes+' saved journal version(s)',summary.journal.dailyNotes?'dk-good':'dk-muted');
  const observations=packet.marketStateHistory.events,confirmed=observations.filter(e=>e.type==='market_state_locked').length;
  row('Market State history',observations.length?'Included':'Not recorded',confirmed+' confirmed lock(s) · '+observations.length+' recorder events on this date',observations.length?'dk-good':'dk-muted');
  dailyExportDialog.append(el('h4','Broker executions'));
  if(!summary.brokers.length)dailyExportDialog.append(el('p','No account exports recorded.','dk-muted'));
  for(const b of summary.brokers)row(b.label,b.status==='included'?'Included':b.status==='execution_only'?'Execution only':'Not recorded',b.sourceRows+' source rows for this date · '+b.trades+' grouped trades/campaigns'+(b.uncertain?' · '+b.uncertain+' uncertain/open':'')+(b.status==='not_recorded'?' · zero trades not established':''),b.status==='included'?'dk-good':'dk-muted');
  dailyExportDialog.append(el('h4','Market data'));
  for(const s of summary.sources){
   const title=C.optionLabel(s.symbol)+' '+s.timeframe+(s.symbol==='SPX'?' · '+(s.sourceClass==='cash'?'cash':s.sourceClass==='noncash'?'CFD':'unclassified'):'');
   const detail=s.source+' · '+(s.dayBars||0)+' date bars · '+(s.contextBars||0)+' total included'+(s.rthExpectedBars!=null?' · '+s.rthCompleteBars+'/'+s.rthExpectedBars+' complete RTH bars':'')+(s.edgeBars?' · '+s.edgeBars+' flagged edge bars':'');
   row(title,s.status==='included'?'Included':'Context only',detail,s.status==='included'?'dk-good':'dk-muted');
  }
  for(const name of summary.missing)row(name,'No native source','Not recorded in this timeframe for the selected date.');
  row('Trade-data windows',summary.tradeWindows.total?summary.tradeWindows.complete+'/'+summary.tradeWindows.total:'Not established','Complete holding windows, not proof of full-session data coverage.',summary.tradeWindows.total&&summary.tradeWindows.complete===summary.tradeWindows.total?'dk-good':'dk-muted');
  if(summary.scope?.context)dailyExportDialog.append(el('p','Context: '+summary.scope.context+'.','dk-muted'));
  if(summary.warnings.length){const warning=el('section',undefined,'dk-record');warning.append(el('strong','Review coverage warnings'));for(const message of summary.warnings)warning.append(el('p',message,'dk-muted'));dailyExportDialog.append(warning);}
  if(dailyBatch.some(x=>!['saved','duplicate','conflict'].includes(x.state)))dailyExportDialog.append(el('p','Some staged CSV files have not been imported. They are not included in this snapshot.','dk-status'));
  const actions=el('div',undefined,'dk-actions'),save=el('button','Download JSON','dk-primary'),share=el('button','Share to GPT / other app'),cancel=el('button','Cancel'),feedback=el('p',undefined,'dk-status');
  save.type=share.type=cancel.type='button';feedback.setAttribute('role','status');
  const downloadSnapshot=()=>{download(file);feedback.textContent='Downloaded '+file.name+'. Attach this JSON to ChatGPT.';status(feedback.textContent);};
  save.onclick=downloadSnapshot;
  let shareSupported=false;try{shareSupported=!!navigator.share&&!!navigator.canShare?.({files:[file]});}catch{}
  if(shareSupported){share.onclick=async()=>{try{await navigator.share({files:[file],title:'DK daily review '+packet.calendarDateET});feedback.textContent='Share sheet completed.';status(feedback.textContent);}catch(e){if(e.name!=='AbortError'){feedback.textContent='Sharing unavailable. Use Download JSON instead.';}}};}else{share.textContent='Share unavailable on this browser';share.disabled=true;}
  cancel.onclick=()=>dailyExportDialog.close();actions.append(save,share,cancel);dailyExportDialog.append(actions,feedback);dailyExportDialog.showModal();status('Review export coverage for '+packet.calendarDateET+' ET.');
 }catch(e){status(e.message||String(e));}finally{exportBusy=false;}
}
$('dkExport').onclick=()=>openDailyExport($('dkDay').value,'dkExportStatus');
$('dkShare').onclick=()=>openDailyExport($('dkDay').value,'dkExportStatus');
$('dkJournalExport').onclick=()=>openDailyExport($('dkJournalDay').value,'dkJournalExportStatus');
// Versioned portable snapshots. Only explicitly named data/preferences are exported, never credentials.
const FULL_BACKUP_SCHEMA='dk-market-state-full-backup-v2';
layout.textContent+='.dk-drive-heading{display:flex;align-items:center;gap:9px;margin:18px 0 10px!important;font-size:17px}.dk-drive-icon{width:19px;height:19px;flex:none;vertical-align:middle}.dk-drive-heading .dk-drive-icon{width:27px;height:27px}#dkDriveConnect,#dkDriveNow{display:inline-flex;align-items:center;justify-content:center;gap:7px}';
const FULL_BACKUP_PREFS=['dk-market-state-v1','dk-market-state-edit-until-v1','dk-market-state-lock-until-v1','dk-capture-account','dk-broker-account-label','dk-broker-match-tolerance','dk-lab-undo-v3','dk-level-tickers-v1','dk-order-entry-recent-tickers-v1','dk-secret-sauce-display-v15',CAPTURE_ARCHIVE];
function backupPreferences(){
 const out={};for(const key of FULL_BACKUP_PREFS){const value=localStorage.getItem(key);if(value!==null)out[key]=value;}
 for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(NOTE_PENDING_PREFIX)){const value=localStorage.getItem(key);if(value!==null)out[key]=value;}}
 return out;
}
function backupCounts(payload){
 return {storeArrays:Object.fromEntries(Object.entries(payload.store).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length])),datasets:payload.datasets.length,bars:payload.datasets.reduce((n,d)=>n+d.bars.length,0),pendingDrafts:Object.keys(payload.preferences).filter(k=>k.startsWith(NOTE_PENDING_PREFIX)).length};
}
async function backupHash(payload){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)))),b=>b.toString(16).padStart(2,'0')).join('');}
function validBackupObject(v){return !!v&&typeof v==='object'&&!Array.isArray(v);}
function validateBackupPayload(p){
 if(!validBackupObject(p)||!validBackupObject(p.store)||p.store.schema!==initial.schema||!Array.isArray(p.datasets)||!validBackupObject(p.activeCaptureDraft)||!validBackupObject(p.preferences)||p.owner!=null&&typeof p.owner!=='string')throw Error('Invalid full backup payload.');
 for(const k of ['records','states','levels'])if(!Array.isArray(p.store[k]))throw Error('Missing '+k);
 for(const k of ['records','states','levels','brokerImports','dailyNotes','styles','visibility','accounts','captureDrafts']){
  const rows=p.store[k];if(rows===undefined)continue;
  if(!Array.isArray(rows)||rows.some(x=>!validBackupObject(x)||typeof x.id!=='string'||!x.id)||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error('Invalid or duplicate '+k+' record IDs.');
 }
 for(const r of p.store.records){if(!validBackupObject(r.fields)||!Array.isArray(r.notes)||!Number.isFinite(r.recordedAt)||!['live','missed','cancelled','unfilled'].includes(r.status))throw Error('Invalid trade record '+r.id);}
 for(const r of p.store.dailyNotes||[]){if(typeof r.text!=='string'||!/^\d{4}-\d\d-\d\d$/.test(r.day)||!Array.isArray(r.parents))throw Error('Invalid daily revision '+r.id);}
 const ids=new Set();
 for(const d of p.datasets){
  if(!validBackupObject(d)||typeof d.id!=='string'||!d.id||ids.has(d.id)||typeof d.symbol!=='string'||typeof d.source!=='string'||!Array.isArray(d.bars)||!Array.isArray(d.files||[]))throw Error('Invalid or duplicate candle dataset.');
  const frame=d.timeframe||'1m';if(!C.validMarketSymbol(d.symbol)||!CANDLE_FRAMES.includes(frame)||C.optionFromKey(d.symbol)&&d.source!==d.symbol)throw Error('Invalid candle source identity: '+d.id);C.candleReplacementMeta(d);
  ids.add(d.id);let prev=-Infinity;
  for(const b of d.bars){if(!validBackupObject(b)||!Number.isSafeInteger(b.time)||b.time<=prev||['open','high','low','close'].some(k=>!Number.isFinite(b[k]))||b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)||b.low>b.high||b.volume!=null&&(!Number.isFinite(b.volume)||b.volume<0))throw Error('Invalid OHLCV in '+d.id+' at '+b?.time);prev=b.time;}
 }
 for(const [key,value] of Object.entries(p.preferences)){
  if(typeof value!=='string'||!FULL_BACKUP_PREFS.includes(key)&&!key.startsWith(NOTE_PENDING_PREFIX))throw Error('Unsupported preference in backup: '+key);
  if(key.startsWith(NOTE_PENDING_PREFIX)){const v=JSON.parse(value);if(!validBackupObject(v)||typeof v.id!=='string'||typeof v.text!=='string'||!Array.isArray(v.parents)||!/^\d{4}-\d\d-\d\d$/.test(v.day))throw Error('Invalid recovery draft.');}
 }
 return p;
}
async function makeFullBackup(cloudStatus=null,{readOnly=false}={}){
 if(storageFault&&!readOnly)throw Error('Original local storage could not be read. Use the emergency read-only export.');
 await candleImportQueue;
 if(!readOnly&&!flushLocalHandoff({requireRecorder:true}))throw Error('Could not save the journal, recorder history and active draft. Use the read-only backup instead.');
 if(!readOnly)await historyStorage.flush();
 const savedCandles=await getDatasets();
 let disk=historyStorage.read();
 if(!disk||disk.schema!==initial.schema)throw Error('Saved journal store is unavailable.');
 const emergencyEvents=readOnly?[...pendingStateEvents,...(window.dkMarketRecorderRecoveryEvents?.()||[])]:[];
 const pendingCount=new Set(emergencyEvents.map(x=>x.id)).size;
 if(pendingCount){const map=new Map(disk.states.map(x=>[x.id,x]));for(const row of emergencyEvents)if(!map.has(row.id))map.set(row.id,row);disk={...disk,states:[...map.values()].sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id)))};}
 const payload=JSON.parse(JSON.stringify({store:disk,activeCaptureDraft:readOnly&&$('dkTradeNoteDraft')?.value?{...draft,fields:{...draft.fields,tradeNoteDraft:$('dkTradeNoteDraft').value}}:draft,datasets:savedCandles,preferences:backupPreferences(),owner:localStorage.getItem('dk-trade-lab-owner-v1')||null}));
 validateBackupPayload(payload);
 const counts=backupCounts(payload),sha256=await backupHash(payload);
 return {schema:FULL_BACKUP_SCHEMA,formatVersion:2,exportedAtUtc:new Date().toISOString(),scope:readOnly?'Emergency read-only local snapshot; no write or sync attempted. '+pendingCount+' in-memory Market State observation(s) included.':cloudStatus?.complete?'Local snapshot after a completed cloud sync':'Local snapshot; latest cloud coverage not confirmed',cloudStatus,counts,sha256,payload};
}
let emergencyURL;
function offerEmergencyFile(data,name){
 const file=new File([JSON.stringify(data)],name,{type:'application/json'});
 if(emergencyURL)URL.revokeObjectURL(emergencyURL);
 emergencyURL=URL.createObjectURL(file);
 const link=el('a','Save backup file');link.href=emergencyURL;link.download=name;
 link.style.cssText='color:white;display:block;padding:12px;text-decoration:underline';
 storageBanner.querySelector('a')?.remove();storageBanner.append(link);
 try{link.click();}catch{} // Keep the link available for a fresh user gesture on iPad.
}
async function exportStorageEmergency(){
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');
 const unsaved={tradeNote:$('dkTradeNoteDraft')?.value||'',journal:noteDirty?{day:noteDay,text:studio.text}:null};
 try{const backup=await makeFullBackup({complete:false,reason:'Read-only emergency export'},{readOnly:true});offerEmergencyFile({...backup,unsaved},'DK-read-only-backup-'+stamp+'.json');return 'Backup prepared. If no download starts, tap Save backup file. Verify it in Files. Unsubmitted text is also in the unsaved section.';}
 catch(e){const raw={unsaved,schema:'dk-emergency-raw-history-v1',exportedAtUtc:new Date().toISOString(),reason:e.message||String(e),legacy:localStorage.getItem(K),compact:localStorage.getItem(historyStorage.compactKey),incrementalHistory:historyStorage.queuedRaw(),marketRecorderRecovery:window.dkMarketRecorderRecovery?.()||{},activeDraftRaw:localStorage.getItem(DRAFT),pendingStateEvents,warning:'Raw recovery copy only; not a normal full backup and does not contain candle data.'};try{raw.migrationRecovery=await historyStorage.recovery();}catch{}offerEmergencyFile(raw,'DK-emergency-raw-history-'+stamp+'.json');return 'Raw history recovery file prepared; full export unavailable. Retain this and your earlier full backup.';}
}
async function readFullBackup(file){return verifyFullBackup(JSON.parse(await file.text()));}
async function verifyFullBackup(obj){
 if(obj?.schema!==FULL_BACKUP_SCHEMA||obj.formatVersion!==2||typeof obj.sha256!=='string')throw Error('Not a full v2 backup. Older history-only JSON lacks candles and requires a separate legacy recovery workflow.');
 const p=validateBackupPayload(obj.payload),counts=backupCounts(p);
 if(await backupHash(p)!==obj.sha256||JSON.stringify(counts)!==JSON.stringify(obj.counts))throw Error('Backup checksum or manifest does not match. Nothing restored.');
 return {payload:p,counts,exportedAtUtc:obj.exportedAtUtc,backup:obj};
}
function backupHasHistory(value){
 if(!validBackupObject(value))return false;
 for(const [k,v] of Object.entries(value)){if(!Array.isArray(v))continue;if(k==='states'){if(v.some(x=>x.type!=='app_open_baseline'))return true;}else if(v.length)return true;}
 return false;
}
function freshRestoreProfile(){
 // A logged-in or previously linked browser may automatically merge cloud history. Reject it.
 if(localStorage.getItem('dk-trade-lab-owner-v1'))return false;
 for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(NOTE_PENDING_PREFIX)||key?.startsWith('sb-')&&key.includes('auth-token'))return false;}
 let disk;try{disk=historyStorage.read();}catch(e){return false;}
 return !storageFault&&!noteDirty&&!meaningfulCapture(draft)&&!backupHasHistory(store)&&!backupHasHistory(disk)&&legacyCaptureArchive().length===0;
}
async function restoreDatasetSet(rows,remove=false){
 const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction('datasets','readwrite'),os=tx.objectStore('datasets'),req=os.count();let failure=null;
  req.onsuccess=()=>{try{
   if(!remove&&req.result!==0)throw Error('Existing candle history detected. Use a fresh browser profile.');
   for(const row of rows)if(remove)os.delete(row.id);else os.add(row);
  }catch(e){failure=e;tx.abort();}};
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(failure||tx.error||Error('Candle restore failed.'));tx.onabort=()=>reject(failure||tx.error||Error('Candle restore aborted.'));
 });
}
$('dkBackup').onclick=async()=>{
 if(recoveryBusy)return;setRecoveryBusy(true);
 try{
  tell('dkFullBackupStatus','Preparing full backup including all saved market candles…');
  const cloudStatus=await backupSyncCheck();const backup=await makeFullBackup(cloudStatus),stamp=backup.exportedAtUtc.replace(/[:.]/g,'-');
  download(fileFor(backup,'DK-full-backup-'+stamp+'.json'));
  tell('dkFullBackupStatus','Backup prepared · '+backup.counts.datasets+' datasets · '+backup.counts.bars.toLocaleString()+' bars · '+(backup.counts.storeArrays.records||0)+' trade records · '+(backup.counts.storeArrays.dailyNotes||0)+' journal revisions · SHA-256 included. '+(cloudStatus.complete?'Cloud sync completed before export.':'Latest cloud coverage not confirmed: '+cloudStatus.reason+'.')+' Confirm the downloaded file is retained.');
 }catch(e){tell('dkFullBackupStatus','Backup not completed: '+e.message);}finally{setRecoveryBusy(false);}
};
// Recovery is additive. No restore from a historical backup may delete working data.
let recoveryBusy=false,recoveryDbPromise;
async function backupSyncCheck(){
 try{if(!flushLocalHandoff())return {complete:false,reason:'Local text or draft save incomplete'};return await window.DKTradeLabCloud?.syncForBackup?.()||{complete:false,reason:'Cloud sync unavailable'};}
 catch(e){return {complete:false,reason:e.message||String(e)};}
}
function recoveryDb(){
 if(!recoveryDbPromise)recoveryDbPromise=new Promise((resolve,reject)=>{
  const r=indexedDB.open(K+'-recovery-vault',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('snapshots',{keyPath:'id'});r.result.createObjectStore('manifest',{keyPath:'id'});};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error||Error('Recovery vault unavailable'));
  r.onblocked=()=>reject(Error('Recovery vault blocked by another browser tab'));
 });
 return recoveryDbPromise;
}
async function recoveryRead(table,id){
 const d=await recoveryDb();return new Promise((resolve,reject)=>{
  const os=d.transaction(table).objectStore(table),r=id===undefined?os.getAll():os.get(id);
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error||Error('Recovery vault read failed'));
 });
}
async function archiveRecovery(backup,kind,filename){
 const id=backup.sha256;
 const d=await recoveryDb();
 await new Promise((resolve,reject)=>{
  const tx=d.transaction(['snapshots','manifest'],'readwrite'),os=tx.objectStore('snapshots'),meta=tx.objectStore('manifest'),r=os.getKey(id);
  r.onsuccess=()=>{if(r.result===undefined){os.add({id,backup});meta.add({id,kind,filename,archivedAt:new Date().toISOString(),exportedAtUtc:backup.exportedAtUtc,counts:backup.counts,sourceIntegrity:backup.sourceIntegrity||'SHA-256 verified',status:'Preserved'});}};
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||Error('Recovery vault write failed'));tx.onabort=()=>reject(tx.error||Error('Recovery vault transaction aborted'));
 });
 const saved=await recoveryRead('snapshots',id);
 if(!saved||await backupHash(saved.backup.payload)!==id)throw Error('Recovery vault read-back checksum failed. Import cancelled.');
 await markBackupVerified(id);return id;
}
async function recoveryReceipt(id,status){
 const d=await recoveryDb();return new Promise((resolve,reject)=>{
  const tx=d.transaction('manifest','readwrite'),os=tx.objectStore('manifest'),r=os.get(id);
  r.onsuccess=()=>{if(r.result)os.put({...r.result,status,checkedAt:new Date().toISOString()});};
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
async function renderRecoveryVault(){
 if(!$('dkRecoveryVault').open)return;
 const root=$('dkRecoveryVaultList');root.replaceChildren(el('p','Reading recovery vault…','dk-muted'));
 try{
  const rows=await recoveryRead('manifest');root.replaceChildren();
  if(!rows.length){root.append(el('p','No recovery snapshots yet. Local checkpoint creates the first verified local snapshot.','dk-muted'));return;}
  for(const m of rows.sort((a,b)=>String(b.archivedAt).localeCompare(String(a.archivedAt)))){
   const card=el('div',undefined,'dk-record dk-vault-card'),button=el('button','Download snapshot');button.type='button';
   button.onclick=async()=>{try{const x=await recoveryRead('snapshots',m.id);if(!x||await backupHash(x.backup.payload)!==m.id)throw Error('Recovery snapshot checksum failed');download(fileFor(x.backup,'DK-recovery-'+m.id.slice(0,16)+'.json'));}catch(e){tell('dkFullBackupStatus',e.message);}};
   const resume=el('button','Recover missing data');resume.type='button';resume.disabled=recoveryBusy;
   resume.onclick=async()=>{try{const x=await recoveryRead('snapshots',m.id);if(!x||await backupHash(x.backup.payload)!==m.id)throw Error('Recovery snapshot checksum failed');await smartImportBackup(fileFor(x.backup,m.filename||'Recovery vault snapshot.json'));}catch(e){tell('dkFullBackupStatus',e.message);}};
   const actions=el('div',undefined,'dk-backup-actions');actions.append(button,resume);
   card.append(el('strong',m.kind+' · '+backupDate(m.exportedAtUtc||m.archivedAt)),el('p',(m.filename||'Automatic checkpoint')+' · '+(m.counts?.storeArrays?.records||0)+' trades · '+(m.counts?.storeArrays?.dailyNotes||0)+' journal revisions · '+(m.counts?.bars||0).toLocaleString()+' bars','dk-muted'),el('p',m.sourceIntegrity+(m.verifiedAt?' · Verified '+backupDate(m.verifiedAt):''),'dk-muted'),el('p',m.status,'dk-muted'),actions);root.append(card);
  }
 }catch(e){root.replaceChildren(el('p','Recovery vault unavailable: '+e.message,'dk-muted'));}
}
$('dkRecoveryVault').addEventListener('toggle',renderRecoveryVault);$('dkVaultRefresh').onclick=renderRecoveryVault;
function backupDate(at){const n=Date.parse(at||'');return Number.isFinite(n)?new Date(n).toLocaleString('en-CA',{timeZone:'America/Toronto',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})+' ET':'Not recorded';}
async function markBackupVerified(id,error=null){
 const d=await recoveryDb();await new Promise((resolve,reject)=>{
  const tx=d.transaction('manifest','readwrite'),os=tx.objectStore('manifest'),r=os.get(id);
  r.onsuccess=()=>{if(r.result)os.put({...r.result,verifiedAt:error?r.result.verifiedAt||null:new Date().toISOString(),verificationError:error});};
  tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
const backupHealthRows=[['local','Local journal storage'],['cloud','Cloud journal'],['candles','Market candles'],['drive','Google Drive'],['auto','Last automatic off-site backup'],['checkpoint','Last local checkpoint'],['integrity','Integrity verification'],['restore','Last verified restore'],['capacity','Device storage']];
const backupHealthCells=new Map();let backupHealthEpoch=0;
for(const [key,label] of backupHealthRows){const row=el('div',undefined,'dk-backup-health-row'),v=el('strong','Checking…');v.dataset.tone='neutral';row.append(el('span',label),v);$('dkBackupHealth').append(row);backupHealthCells.set(key,v);}
function backupHealthValue(key,value,tone='neutral'){const n=backupHealthCells.get(key);n.textContent=value;n.dataset.tone=tone;}
function syncHealthFromCloud(){
 const cloud=$('dkCloudStatus')?.textContent||'Cloud sync unavailable',candles=$('dkCloudCandles')?.textContent||'Sync status unavailable';
 // Display the actual sync engine's message; do not claim remote coverage from a local count.
 backupHealthValue('cloud',cloud,cloud.startsWith('Cloud synced ')?'good':/incomplete|offline|pending|unavailable|different account/i.test(cloud)?'warn':'neutral');
 backupHealthValue('candles',candles.replace(/^Market candles:\s*/,''),/incomplete|conflict|attention/i.test(candles)?'warn':/ · synced$/.test(candles)?'good':'neutral');
}
async function refreshBackupHealth(){
 const generation=++backupHealthEpoch;
 syncHealthFromCloud();
 refreshDriveHealth(generation);
 try{
  const parsed=historyStorage.read();
  if(storageFault||!parsed||parsed.schema!==initial.schema||!Array.isArray(parsed.records))throw Error('Saved history unavailable');
  const pending=historyStorage.pendingCount();
  backupHealthValue('local',parsed.records.length+' trades · '+(parsed.dailyNotes||[]).length+' saved revisions · IndexedDB'+(pending?' · '+pending+' pending locally':''),pending||historyStorage.fault?'warn':'good');
 }catch(e){backupHealthValue('local','Storage needs attention: '+e.message,'warn');}
 try{const v=JSON.parse(localStorage.getItem(K+'-last-verified-restore')||'null');backupHealthValue('restore',v?.at?backupDate(v.at):'Not recorded on this device',v?.at?'good':'neutral');}catch(e){backupHealthValue('restore','Not recorded','neutral');}
 try{
  const list=await recoveryRead('manifest');if(generation!==backupHealthEpoch)return;
  const latest=list.slice().sort((a,b)=>String(b.archivedAt).localeCompare(String(a.archivedAt)))[0];
  backupHealthValue('checkpoint',latest?backupDate(latest.archivedAt)+' · '+list.length+' saved snapshot(s)':'No local checkpoints yet',latest?'good':'neutral');
  backupHealthValue('integrity',latest?.verificationError?'Latest checkpoint failed: '+latest.verificationError:latest?.verifiedAt?'Passed '+backupDate(latest.verifiedAt)+' · '+latest.id.slice(0,8):latest?'Use Verify latest checkpoint':'No verified snapshot yet',latest?.verificationError?'warn':latest?.verifiedAt?'good':'neutral');
 }catch(e){if(generation===backupHealthEpoch){backupHealthValue('checkpoint','Vault unavailable','warn');backupHealthValue('integrity','Cannot verify vault: '+e.message,'warn');}}
 try{
  const estimate=await navigator.storage?.estimate?.(),persistent=await navigator.storage?.persisted?.();if(generation!==backupHealthEpoch)return;
  if(estimate?.quota){const fmt=n=>(n/1048576).toFixed(1)+' MB';backupHealthValue('capacity',fmt(estimate.usage||0)+' / '+fmt(estimate.quota)+' estimated · '+(persistent?'persistent':'browser managed'),estimate.usage/estimate.quota>.85?'warn':'neutral');}
  else backupHealthValue('capacity','Estimate unavailable','neutral');
 }catch(e){if(generation===backupHealthEpoch)backupHealthValue('capacity','Estimate unavailable','neutral');}
}
let driveBusy=false;
async function driveRequest(action,method='GET'){
 const token=await window.DKTradeLabCloud.backupToken();
 const response=await fetch('/api/drive/'+action,{method,headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'same-origin'});
 let value;try{value=await response.json();}catch(e){throw Error('Drive backup service unavailable. Local backups remain available.');}
 if(!response.ok)throw Error(value.error||'Drive request failed.');
 return value;
}
async function refreshDriveHealth(generation=backupHealthEpoch){
 const root=$('dkDriveHistoryList');
 backupHealthValue('drive','Checking connection…','neutral');
 backupHealthValue('auto','Checking history…','neutral');
 try{
  const d=await driveRequest('status');if(generation!==backupHealthEpoch)return;
  $('dkDriveConnectText').textContent=d.connected?'Reconnect Google Drive':'Connect Google Drive';
  $('dkDriveNow').disabled=!d.connected||d.running||driveBusy;
  $('dkDriveConnect').disabled=!!d.running||driveBusy;
  backupHealthValue('drive',d.connected?'Connected · '+(d.googleEmail||'Authorized Google account'):'Not connected',d.connected?'good':'warn');
  let tone='neutral',label='Not connected';
  if(d.connected){
   const age=d.lastAutomatic?Date.now()-Date.parse(d.lastAutomatic):Infinity;
   const overdue=d.lastAutomatic?age>48*3600000:Date.now()-Date.parse(d.connectedAt||0)>48*3600000;
   label=d.lastAutomatic?backupDate(d.lastAutomatic):'Scheduled · awaiting first verified run';
   tone=overdue||d.lastError?'warn':d.lastAutomatic?'good':'neutral';
   if(overdue)label+=' · overdue';
   if(d.lastError)label+=' · last attempt failed';
  }
  backupHealthValue('auto',label,tone);
  tell('dkDriveStatus',d.connected?(d.running?'Backup is running.':d.lastError?'Last attempt: '+d.lastError:'Nightly backups scheduled at 04:00 UTC. '+(d.lastSuccess?'Last verified Drive backup: '+backupDate(d.lastSuccess):'No verified Drive backup yet.')):'Connect your Google account once. Nightly backups will then run without a browser.');
  root.replaceChildren();
  if(d.connected&&d.folderId&&/^[A-Za-z0-9_-]+$/.test(d.folderId)){
   const link=el('a','Open Market State Backups in Google Drive');link.href='https://drive.google.com/drive/folders/'+encodeURIComponent(d.folderId);link.target='_blank';link.rel='noopener noreferrer';root.append(link);
  }
  if(!d.history?.length)root.append(el('p','No server backup receipts yet.','dk-muted'));
  for(const run of d.history||[]){
   const card=el('div',undefined,'dk-record dk-vault-card');
   const status=run.status==='verified'?'Verified':run.status==='running'?'Started · completion not confirmed':'Failed';
   card.append(el('strong',(run.mode==='automatic'?'Nightly':'Manual')+' · '+backupDate(run.started_at)),el('p',status+(run.status==='verified'?' · '+(run.event_count||0)+' immutable events · '+(run.chunk_count||0)+' candle chunks · '+((run.bytes||0)/1048576).toFixed(2)+' MB':''),run.status==='verified'?'dk-good':'dk-muted'));
   if(run.error)card.append(el('p',run.error,'dk-muted'));
   if(run.status==='verified'&&/^[A-Za-z0-9_-]+$/.test(run.file_id||'')){const a=el('a',run.file_name||'Open backup file');a.href='https://drive.google.com/file/d/'+encodeURIComponent(run.file_id)+'/view';a.target='_blank';a.rel='noopener noreferrer';card.append(a);}
   root.append(card);
  }
 }catch(e){if(generation!==backupHealthEpoch)return;backupHealthValue('drive','Connection not verified','warn');backupHealthValue('auto','Status unavailable','warn');$('dkDriveNow').disabled=true;$('dkDriveConnect').disabled=driveBusy;tell('dkDriveStatus',e.message);root.replaceChildren(el('p','Sign in and refresh to load server backup history.','dk-muted'));}
}
$('dkDriveConnect').onclick=async()=>{
 if(driveBusy)return;driveBusy=true;$('dkDriveConnect').disabled=true;
 try{const d=await driveRequest('connect','POST'),url=new URL(d.url);if(url.protocol!=='https:'||url.hostname!=='accounts.google.com')throw Error('Unexpected authorization address.');location.assign(url.href);}catch(e){tell('dkDriveStatus',e.message);driveBusy=false;$('dkDriveConnect').disabled=false;}
};
$('dkDriveNow').onclick=async()=>{
 if(driveBusy||recoveryBusy)return;driveBusy=true;$('dkDriveNow').disabled=true;$('dkDriveConnect').disabled=true;
 try{
  tell('dkDriveStatus','Synchronizing this device before backing up…');const check=await backupSyncCheck();
  if(!check.complete)throw Error('Local changes may not have reached cloud: '+check.reason+'. Export a local backup or finish syncing first.');
  tell('dkDriveStatus','Creating and verifying the Drive snapshot…');const d=await driveRequest('backup','POST');
  if(d.status!=='verified')throw Error('Server backup completion not confirmed.');
  tell('dkDriveStatus','Verified backup saved to Google Drive: '+d.file_name);
 }catch(e){tell('dkDriveStatus',e.message);}finally{driveBusy=false;await refreshDriveHealth();}
};
$('dkBackupHealthRefresh').onclick=()=>{refreshBackupHealth();renderRecoveryVault();};
$('dkOpenVault').onclick=()=>{$('dkRecoveryVault').open=true;renderRecoveryVault();$('dkRecoveryVault').scrollIntoView({block:'start',behavior:'smooth'});};
$('dkCheckpoint').onclick=async()=>{
 if(recoveryBusy)return;setRecoveryBusy(true);
 try{
  tell('dkFullBackupStatus','Creating verified local checkpoint…');
  const cloudStatus=await backupSyncCheck(),backup=await makeFullBackup(cloudStatus),id=await archiveRecovery(backup,'Manual checkpoint','Market State full backup');
  await recoveryReceipt(id,'Local checkpoint verified. Download to Drive for independent protection.');
  tell('dkFullBackupStatus','Local checkpoint saved and checksum verified · '+backup.counts.datasets+' datasets · '+backup.counts.bars.toLocaleString()+' bars. '+(cloudStatus.complete?'Cloud sync completed.':'Cloud coverage not confirmed: '+cloudStatus.reason+'.')+' No automatic Drive upload.');
 }catch(e){tell('dkFullBackupStatus','Checkpoint not completed: '+e.message);}
 finally{setRecoveryBusy(false);await renderRecoveryVault();}
};
$('dkVerifyBackup').onclick=async()=>{
 if(recoveryBusy)return;setRecoveryBusy(true);let id;
 try{
  const rows=await recoveryRead('manifest'),latest=rows.sort((a,b)=>String(b.archivedAt).localeCompare(String(a.archivedAt)))[0];
  if(!latest)throw Error('Create a local checkpoint first.');
  id=latest.id;const saved=await recoveryRead('snapshots',id);
  if(!saved||saved.backup.sha256!==id)throw Error('Snapshot missing or identity mismatch');
  await verifyFullBackup(saved.backup);await markBackupVerified(id);
  tell('dkFullBackupStatus','Latest checkpoint passed full checksum and manifest verification.');
 }catch(e){tell('dkFullBackupStatus','Verification not completed: '+e.message);if(id)try{await markBackupVerified(id,e.message);await recoveryReceipt(id,'Verification failed: '+e.message);}catch(err){}}
 finally{setRecoveryBusy(false);await renderRecoveryVault();}
};
layout.textContent+=`
#dkBackupDashboard{min-width:0}
#dkBackupDashboard .dk-head{gap:8px;align-items:center}
#dkBackupDashboard .dk-head button{font-size:11px;min-height:32px;padding:5px 8px}
#dkBackupHealth{border:1px solid #3a2e49;border-radius:10px;padding:4px 10px;background:#15111d;margin:8px 0 12px}
.dk-backup-health-row{display:grid;grid-template-columns:minmax(104px,.8fr) minmax(0,1.6fr);gap:10px;align-items:start;padding:8px 0;border-bottom:1px solid #30283b;font-size:12px}
.dk-backup-health-row:last-child{border-bottom:0}
.dk-backup-health-row strong{font-weight:550;text-align:right;overflow-wrap:anywhere;color:#c4b5d8}
.dk-backup-health-row strong[data-tone=good]{color:#86efac}
.dk-backup-health-row strong[data-tone=warn]{color:#fbbf24}
.dk-backup-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin:8px 0}
.dk-backup-actions button{font-size:12px;padding:7px 6px;min-height:36px;white-space:normal}
#dkRecoveryVaultList{display:grid;gap:8px;margin:10px 0}
.dk-vault-card{padding:10px;border:1px solid #42334f;border-radius:9px;background:#191520}
.dk-vault-card p{font-size:12px;margin:5px 0;overflow-wrap:anywhere}
.dk-backup-example{display:grid;gap:5px;margin:9px 0;font-size:11px}
.dk-backup-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}
.dk-backup-days b,.dk-backup-days i{font-size:10px;text-align:center;font-weight:550;border-radius:4px;padding:6px 1px;background:#166534;color:#ecfdf5;font-style:normal}
.dk-backup-old b{background:#6d28d9;color:#fff}.dk-backup-days i{background:#262031;color:#a99db7}
@media(max-width:400px){.dk-backup-health-row{font-size:11px;gap:6px;grid-template-columns:minmax(90px,.8fr) minmax(0,1.6fr)}}
`;
let driveCloudAccount=null;
const cloudHealthObserver=new MutationObserver(()=>{if(!panels.settings.hidden){syncHealthFromCloud();const account=$('dkCloudSigned')&&!$('dkCloudSigned').hidden?($('dkCloudWho')?.textContent||'signed-in'):null;if(account!==driveCloudAccount){driveCloudAccount=account;refreshDriveHealth(++backupHealthEpoch);}}});
// Observe only cloud status mutations, not dashboard updates, to avoid a feedback loop.
const cloudHealthAttach=()=>{for(const id of ['dkCloudStatus','dkCloudCandles','dkCloudSigned','dkCloudWho']){const node=$(id);if(node)cloudHealthObserver.observe(node,{childList:true,subtree:true,characterData:true,attributes:id==='dkCloudSigned',...(id==='dkCloudSigned'?{attributeFilter:['hidden']}:{})});}syncHealthFromCloud();};
queueMicrotask(cloudHealthAttach);

function distinctLegacyRows(rows){
 const byId=new Map();
 for(const r of rows){if(!r?.id)throw Error('Missing legacy event ID');if(byId.has(r.id)&&JSON.stringify(byId.get(r.id))!==JSON.stringify(r))throw Error('Different legacy versions share ID '+r.id+'; preserve the source file for manual recovery.');byId.set(r.id,r);}
 return [...byId.values()];
}
async function readRecoveryJson(file){
 const signature=new Uint8Array(await file.slice(0,2).arrayBuffer());
 if(signature[0]===31&&signature[1]===139){
  if(typeof DecompressionStream!=='function')throw Error('This browser cannot decompress gzip. Unzip the backup locally and import its JSON file.');
  return JSON.parse(await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text());
 }
 return JSON.parse(await file.text());
}
async function canonicalRecoveryHash(value){const bytes=new TextEncoder().encode(recoveryCanonical(value));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');}
async function normalizeCloudArchive(obj){
 const p=obj.payload;
 if(obj.formatVersion!==1||!p||!Array.isArray(p.events)||!Array.isArray(p.candleChunks)||!(/^[0-9a-f-]{36}$/i.test(p.owner||''))||p.cutoff!==obj.exportedAtUtc||!Number.isFinite(Date.parse(p.cutoff))||obj.counts?.events!==p.events.length||obj.counts?.candleChunks!==p.candleChunks.length||await backupHash(p)!==obj.sha256)throw Error('Cloud backup checksum or manifest mismatch. Nothing imported.');
 const kinds=new Set(['record','state','level','style','broker_import','journal_note','record_visibility','account','capture_draft']),eventIds=new Set(),chunkIds=new Set();
 for(const row of p.events){if(row.user_id!==p.owner||!kinds.has(row.kind)||typeof row.payload?.id!=='string'||eventIds.has(row.event_id)||row.event_id!==row.kind+'-'+await canonicalRecoveryHash(row.payload))throw Error('Invalid or duplicate cloud journal event. Nothing imported.');eventIds.add(row.event_id);}
 const byId=new Map(),conflicts=new Set();
 for(const row of p.candleChunks){
  if(row.user_id!==p.owner||chunkIds.has(row.chunk_id)||row.chunk_id!==await canonicalRecoveryHash(row.payload))throw Error('Invalid or duplicate cloud candle chunk. Nothing imported.');
  chunkIds.add(row.chunk_id);const d=validateCloudCandleChunk(row.payload);
  let cur=byId.get(d.id);if(!cur){cur={...d,bars:new Map(),files:[]};byId.set(d.id,cur);}
  cur.files=mergeCandleFiles(cur.files,d.files);
  for(const b of d.bars){
   const key=d.id+'|'+b.time;if(conflicts.has(key))continue;
   const old=cur.bars.get(b.time);
   if(old&&!C.sameBar(old,b)){conflicts.add(key);cur.bars.delete(b.time);continue;}
   cur.bars.set(b.time,old?{...old,edge:!!old.edge&&!!b.edge}:b);
  }
 }
 const merge=window.DKTradeLabCloud?.restoreCloudEvents;if(!merge)throw Error('Cloud archive recovery engine unavailable.');
 const rows=[...p.events].sort((a,b)=>String(a.received_at||a.captured_at).localeCompare(String(b.received_at||b.captured_at))||a.event_id.localeCompare(b.event_id));
 const recovered=merge(rows);
 const datasets=[...byId.values()].map(d=>({...d,bars:[...d.bars.values()].sort((a,b)=>a.time-b.time)}));
 // Keep the raw immutable source archive in the recovery vault alongside converted data.
 // Conflicting timestamps are not selected arbitrarily; all variants remain available in the original archive.
 const payload={store:recovered,activeCaptureDraft:{},datasets,preferences:{},owner:p.owner,cloudArchive:obj};
 const sourceIntegrity='Verified cloud archive; synchronized data only, no local settings/drafts'+(conflicts.size?'; '+conflicts.size+' disputed candle timestamp(s) excluded from merge, all variants retained in source archive':'');
 validateBackupPayload(payload);
 return {schema:FULL_BACKUP_SCHEMA,formatVersion:2,exportedAtUtc:p.cutoff,scope:sourceIntegrity,sourceIntegrity,counts:backupCounts(payload),sha256:await backupHash(payload),payload};
}
async function normalizeRecoveryFile(obj){
 if(obj?.schema===FULL_BACKUP_SCHEMA)return (await verifyFullBackup(obj)).backup;
 if(obj?.schema==='dk-market-state-cloud-backup-v1')return await normalizeCloudArchive(obj);
 let payload,sourceIntegrity;
 if(obj?.schema===initial.schema){
  const {activeCaptureDraft,exportedAtUtc,...history}=obj;
  payload={store:history,activeCaptureDraft:activeCaptureDraft||{},datasets:[],preferences:{},owner:null};
  sourceIntegrity='Legacy history export; original checksum unavailable; candles not included';
 }else if(obj?.schema==='dk-trade-lab-daily-v1'){
  const history={schema:initial.schema,records:distinctLegacyRows([...(obj.records||[]),...(obj.removedRecords||[])]),states:distinctLegacyRows([...(obj.carryInState?[obj.carryInState]:[]),...(obj.states||[])]),levels:obj.levels||[],brokerImports:obj.brokerImports||[],captureDrafts:obj.captureDrafts||[],styles:obj.styles||[],dailyNotes:obj.dailyNotes||[],visibility:obj.visibility||[],accounts:obj.accountEvents||[],syncConflicts:obj.syncConflicts||[]};
  // Daily packets contain only a date/context subset of candles, never imply full coverage.
  const rows=(obj.candleEvidence?.sources||[]).map(({coverage,option,...d})=>d);
  payload={store:history,activeCaptureDraft:obj.activeCaptureDraft||{},datasets:rows,preferences:{},owner:null};
  sourceIntegrity='Daily review package; original checksum unavailable; partial date coverage';
 }else throw Error('Unrecognized backup format. Nothing imported.');
 validateBackupPayload(payload);
 return {schema:FULL_BACKUP_SCHEMA,formatVersion:2,exportedAtUtc:obj.exportedAtUtc||null,scope:sourceIntegrity,sourceIntegrity,counts:backupCounts(payload),sha256:await backupHash(payload),payload};
}
function checkRecoveryOwner(payload,currentOwner){
 if(payload.owner&&currentOwner&&payload.owner!==currentOwner)throw Error('Backup belongs to a different linked cloud account. Nothing imported.');
}
async function prepareRecoveryStore(backup){
 const p=backup.payload,incoming=structuredClone(p.store),saved=Array.isArray(incoming.captureDrafts)?incoming.captureDrafts:[];
 const legacyRaw=p.preferences[CAPTURE_ARCHIVE],legacy=legacyRaw?JSON.parse(legacyRaw):[];
 if(!Array.isArray(legacy))throw Error('Invalid legacy capture archive');
 for(const item of legacy){
  if(!item?.id||!item.draft)continue;
  if(saved.some(x=>x.id===item.id))continue;
  saved.push({...item,deviceId:item.deviceId||'backup',draftId:item.draftId||item.draft.handoffId||'legacy-'+item.id,recordedAt:item.recordedAt||item.savedAt||0,savedAt:item.savedAt||0,reason:item.reason||'legacy_archive'});
 }
 if(meaningfulCapture(p.activeCaptureDraft)&&!saved.some(x=>JSON.stringify(x.draft)===JSON.stringify(p.activeCaptureDraft))){
  const copy=structuredClone(p.activeCaptureDraft),hash=await backupHash(copy),at=Number.isFinite(Date.parse(backup.exportedAtUtc))?Date.parse(backup.exportedAtUtc):0;
  saved.push({id:'backup-draft-'+hash,draftId:copy.handoffId||'backup-'+hash,deviceId:'backup',savedAt:at,recordedAt:at,reason:'recovered_backup',draft:copy});
 }
 if(saved.length)incoming.captureDrafts=saved;
 return incoming;
}
function recoveryCanonical(v){if(Array.isArray(v))return '['+v.map(recoveryCanonical).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+recoveryCanonical(v[k])).join(',')+'}';return JSON.stringify(v)??'null';}
function mergeRecoveryStore(current,incoming,merge,recovering=false){
 if(typeof merge!=='function')throw Error('Version-preserving merge engine unavailable.');
 if(!recovering)return merge(current,incoming);
 // Prioritize current (including synced cloud) primary versions. Backup conflict
 // variants must never become competing cloud events or overwrite active history.
 const existing=new Set((current.syncConflicts||[]).map(e=>e.kind+'|'+recoveryCanonical(e.payload)));
 const source=structuredClone(incoming);
 source.syncConflicts=(source.syncConflicts||[]).map(e=>({...e,recoveryOnly:true}));
 const activeDrafts=new Set((current.captureDrafts||[]).map(x=>recoveryCanonical(x.draft)));
 if(source.captureDrafts)source.captureDrafts=source.captureDrafts.filter(x=>x.reason!=='recovered_backup'||!activeDrafts.has(recoveryCanonical(x.draft)));
 const out=merge(current,source);
 if(out.syncConflicts)out.syncConflicts=out.syncConflicts.map(e=>existing.has(e.kind+'|'+recoveryCanonical(e.payload))?e:{...e,recoveryOnly:true});
 return out;
}
function pendingIdentity(p){return {origin:p.originalPendingId||p.id,day:p.day,text:p.text,parents:p.parents};}
async function mergeRecoveryPending(p){
 let added=0;const identities=new Set();
 for(const [key,value] of Object.entries(backupPreferences())){
  if(!key.startsWith(NOTE_PENDING_PREFIX))continue;
  try{identities.add(recoveryCanonical(pendingIdentity(JSON.parse(value))));}catch(e){}
 }
 for(const [key,value] of Object.entries(p.preferences)){
  if(!key.startsWith(NOTE_PENDING_PREFIX))continue;
  const original=JSON.parse(value),identity=pendingIdentity(original),signature=recoveryCanonical(identity),hash=await backupHash(identity),id='backup-note-'+hash,recoveryKey=NOTE_PENDING_PREFIX+id;
  const saved=(store.dailyNotes||[]).some(x=>x.day===identity.day&&x.text===identity.text&&(x.id===identity.origin||x.id===id||recoveryCanonical(x.parents||[])===recoveryCanonical(identity.parents||[])));
  if(saved||identities.has(signature)||localStorage.getItem(recoveryKey)!==null)continue;
  // Deduplicate even if a previous recovered draft was exported and imported again.
  localStorage.setItem(recoveryKey,JSON.stringify({...original,id,originalPendingId:identity.origin}));identities.add(signature);added++;
 }
 return added;
}
function selectRecoveryBars(old,incoming){
 if(!old)return {accepted:incoming.bars,conflicts:0,newBars:incoming.bars.length};
 if(old.symbol!==incoming.symbol||old.source!==incoming.source||(old.timeframe||'1m')!==(incoming.timeframe||'1m'))return {accepted:[],conflicts:incoming.bars.length,newBars:0,metadataConflict:true};
 const existing=new Map(old.bars.map(b=>[b.time,b])),accepted=[];let conflicts=0,newBars=0;
 for(const b of incoming.bars){const prev=existing.get(b.time);if(!prev){newBars++;accepted.push(b);}else if(C.sameBar(prev,b))accepted.push(b);else conflicts++;}
 return {accepted,conflicts,newBars};
}
async function mergeRecoveryCandles(rows){
 // Reuse the existing serialized candle import queue. putDataset rechecks stored
 // bars inside an IndexedDB transaction, including writes made by another tab.
 const run=candleImportQueue.catch(()=>{}).then(async()=>{
  let added=0,conflicts=0;const issues=[];
  for(const d of rows){
   const old=(await getDatasets()).find(x=>x.id===d.id),choice=selectRecoveryBars(old,d);
   conflicts+=choice.conflicts;
   if(choice.conflicts)issues.push(d.id+': '+choice.conflicts+' conflicting bars/metadata; original incoming snapshot retained in recovery vault');
   if(choice.metadataConflict||!choice.accepted.length)continue;
   try{
    const value={...d,...(old||{}),bars:choice.accepted,files:d.files||[]};
    await putDataset(value);
    const stored=(await getDatasets()).find(x=>x.id===d.id),index=new Map((stored?.bars||[]).map(b=>[b.time,b]));
    if(!stored||choice.accepted.some(b=>!index.has(b.time)||!C.sameBar(index.get(b.time),b)||!b.edge&&index.get(b.time).edge))throw Error('Candle read-back verification failed');
    added+=choice.newBars;
   }catch(e){issues.push(d.id+': not merged, '+e.message+'; retry from recovery vault');}
  }
  datasets=C.effectiveCandleDatasets(await getDatasets());refreshDataPicks();return {added,conflicts,issues};
 });
 candleImportQueue=run.catch(()=>{});return run;
}
function setRecoveryBusy(b){
 recoveryBusy=b;for(const id of ['dkBackup','dkMergeBackup','dkRestoreFull','dkImport','dkCheckpoint','dkVerifyBackup'])$(id).disabled=b;
 if(!b&&!panels.settings.hidden)refreshBackupHealth();
}
async function smartImportBackup(file){
 if(recoveryBusy){tell('dkFullBackupStatus','Another backup operation is running.');return;}
 if(storageFault){tell('dkFullBackupStatus','Existing data could not be read. Use an isolated recovery profile first; original storage was not changed.');return;}
 setRecoveryBusy(true);let sourceId=null,applied=false;
 try{
  tell('dkFullBackupStatus','Validating backup before touching current data…');
  const incoming=await normalizeRecoveryFile(await readRecoveryJson(file)),p=incoming.payload;
  checkRecoveryOwner(p,localStorage.getItem('dk-trade-lab-owner-v1'));
  const merge=window.DKTradeLabCloud?.mergeLocal;if(typeof merge!=='function')throw Error('Version-preserving merge engine unavailable.');
  const prepared=await prepareRecoveryStore(incoming);
  const preview='Recover missing history from '+(incoming.exportedAtUtc||'undated backup')+'? Current history, newer notes and settings are retained. '+(incoming.sourceIntegrity||'Backup checksum verified.')+' A pre-import checkpoint is saved first.';
  if(!confirm(preview)){tell('dkFullBackupStatus','Import cancelled. No data changed.');return;}
  tell('dkFullBackupStatus','Checking cloud history and preserving a pre-import checkpoint…');
  const beforeSync=await backupSyncCheck();
  checkRecoveryOwner(p,localStorage.getItem('dk-trade-lab-owner-v1'));
  const checkpoint=await makeFullBackup(beforeSync);
  await archiveRecovery(checkpoint,'Before import','Automatic pre-import checkpoint');
  sourceId=await archiveRecovery(incoming,'Imported snapshot',file.name);
  await recoveryReceipt(sourceId,'Validated; merge pending. If interrupted, reimport this snapshot safely.');
  if(localStorage.getItem('dk-trade-lab-owner-v1')&&!beforeSync.complete)throw Error('Source and current checkpoint saved to recovery vault. Working history was not merged because latest cloud coverage is unconfirmed: '+beforeSync.reason+'. Sync successfully and retry, or inspect in an isolated profile.');
  if(!flushLocalHandoff())throw Error('Could not save current editor changes; import cancelled.');
  checkRecoveryOwner(p,localStorage.getItem('dk-trade-lab-owner-v1'));
  const disk=historyStorage.read();
  if(!disk||disk.schema!==initial.schema)throw Error('Current journal storage is unreadable; import cancelled.');
  const current=mergeRecoveryStore(store,disk,merge);
  const next=mergeRecoveryStore(current,prepared,merge,true);
  const newRecords=next.records.length-current.records.length,newNotes=(next.dailyNotes||[]).length-(current.dailyNotes||[]).length;
  await historyStorage.writeDirect(next);store=structuredClone(historyStorage.read());
  applied=true;
  const written=historyStorage.read();
  if(!written||recoveryCanonical(written)!==recoveryCanonical(store))throw Error('Journal read-back differed; another tab may have changed storage. Preserve both snapshots and retry after syncing.');
  const pending=await mergeRecoveryPending(p);
  const prices=await mergeRecoveryCandles(p.datasets);
  refreshAccounts();refreshRecords();refreshLevels();refreshBroker();renderCaptureArchive();renderSyncConflicts();if(!noteDirty)loadDailyNote();else{renderNoteConflict();renderNoteHistory();}
  window.DKTradeLabCloud?.schedule(true);
  const afterSync=await backupSyncCheck();
  const issues=prices.issues.length?'; '+prices.issues.length+' candle dataset issue(s), '+prices.conflicts+' conflicting bars quarantined in recovery vault. '+prices.issues.slice(0,3).join(' | '):'';
  const journalConflicts=(store.syncConflicts||[]).length;
  const result='Additive recovery saved: '+newRecords+' additional trade records, '+newNotes+' journal revisions, '+prices.added.toLocaleString()+' additional bars, '+pending+' recoverable pending drafts. '+journalConflicts+' preserved journal conflict version(s). '+(afterSync.complete?'Cloud sync completed.':'Latest cloud sync not confirmed: '+afterSync.reason+'. Local copies retained.')+issues;
  tell('dkFullBackupStatus',result);await recoveryReceipt(sourceId,result);await renderRecoveryVault();
 }catch(e){
  const message=(applied?'Partial additive recovery: safe data already saved; no rollback/deletion attempted. Reimport the same snapshot to resume. ':'Recovery did not complete: ')+e.message;
  tell('dkFullBackupStatus',message);if(sourceId)try{await recoveryReceipt(sourceId,message);}catch(err){}
 }finally{setRecoveryBusy(false);await renderRecoveryVault();}
}
$('dkMergeBackup').onchange=async e=>{const f=e.target.files?.[0];e.target.value='';if(f)await smartImportBackup(f);};
$('dkRestoreFull').onchange=async e=>{
 const input=e.target,file=input.files?.[0];if(!file||recoveryBusy){input.value='';return;}
 setRecoveryBusy(true);let writtenCandles=false,prior=null,rows=[];
 try{
  tell('dkFullBackupStatus','Validating full backup…');
  const result=await readFullBackup(file),p=result.payload;
  await candleImportQueue;
  if(!freshRestoreProfile()||(await getDatasets()).length)throw Error('Restore requires a fresh, signed-out browser profile with no existing journal or candle history. No data changed.');
  if(!confirm('Restore '+(result.counts.storeArrays.records||0)+' trades, '+(result.counts.storeArrays.dailyNotes||0)+' journal revisions and '+result.counts.bars.toLocaleString()+' bars from '+result.exportedAtUtc+'? '+(result.backup.sourceIntegrity?result.backup.sourceIntegrity+'. ':'')+'The recovery copy stays local until you explicitly sign in.'))return;
  if(!freshRestoreProfile())throw Error('Local history changed during validation; restore cancelled.');
  restoreInProgress=true;dailyNoteBuffer.cancel();draftTextBuffer.cancel();clearTimeout(draftBackupTimer);
  const keys=[K,historyStorage.compactKey,DRAFT,...FULL_BACKUP_PREFS,...Object.keys(p.preferences)];
  prior=new Map([...new Set(keys)].map(k=>[k,localStorage.getItem(k)]));const historyToken=historyStorage.token();rows=p.datasets;
  await restoreDatasetSet(rows);writtenCandles=true;
  if(historyStorage.token()!==historyToken||localStorage.getItem(DRAFT)!==prior.get(DRAFT)||localStorage.getItem('dk-trade-lab-owner-v1'))throw Error('Another tab changed the recovery profile. Source file remains available; use a separate fresh browser profile.');
  // Save original IDs and data verbatim, rather than reimporting derived broker/candle rows.
  await historyStorage.writeDirect(p.store,true);localStorage.setItem(DRAFT,JSON.stringify(p.activeCaptureDraft));
  for(const key of FULL_BACKUP_PREFS)if(!(key in p.preferences))localStorage.removeItem(key);
  for(const [key,value] of Object.entries(p.preferences))localStorage.setItem(key,value);
  const readback={store:historyStorage.read(),activeCaptureDraft:JSON.parse(localStorage.getItem(DRAFT)),datasets:await getDatasets(),preferences:backupPreferences()};
  // IndexedDB sorts by primary key, whereas the backup may have another order. Normalize only that order for comparison.
  const sort=d=>d.slice().sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if(!same(readback.store,p.store)||!same(readback.activeCaptureDraft,p.activeCaptureDraft)||!same(sort(readback.datasets),sort(p.datasets))||Object.keys(readback.preferences).length!==Object.keys(p.preferences).length||Object.entries(p.preferences).some(([k,v])=>readback.preferences[k]!==v))throw Error('Restored data failed read-back verification.');
  try{localStorage.setItem(K+'-last-verified-restore',JSON.stringify({at:new Date().toISOString(),sha256:result.backup.sha256}));}catch(e){}
  tell('dkFullBackupStatus','Full backup restored and verified locally. Reloading recovery profile…');location.reload();
 }catch(err){
  let rollbackError='';
  if(prior){try{
   // Never erase a concurrently created record or candle during rollback. A failed isolated
   // restore is retained for inspection and the user can retry in another clean profile.
   rollbackError=' Any partially recovered data was retained rather than deleted. Retain the source file and use a new recovery profile to retry.';
  }catch(ex){rollbackError=' Retain the source file and use a new recovery profile.';}}
  restoreInProgress=false;tell('dkFullBackupStatus','Restore not completed: '+err.message+rollbackError);
 }finally{input.value='';setRecoveryBusy(false);}
};
$('dkSyncConflicts').addEventListener('toggle',renderSyncConflicts);$('dkExportConflicts').onclick=()=>download(fileFor({schema:'dk-conflict-recovery-v1',conflicts:store.syncConflicts||[],records:store.records,exportedAtUtc:new Date().toISOString()},'DK-conflict-versions-'+C.etDate()+'.json'));
$('dkImport').onchange=async e=>{const f=e.target.files?.[0];e.target.value='';if(f)await smartImportBackup(f);};
panels.levels.innerHTML='<section class="dk-card"><h2>Levels &amp; AOIs</h2><p class="dk-muted">Saved groups. Clear or replace a group without deleting historical versions.</p><div id="dkLevelsList" class="dk-list"></div><p id="dkGroupStatus" class="dk-status"></p></section><section class="dk-card"><h2>Add one level / AOI</h2><div class="dk-form"><label>Instrument<select id="dkQuickSymbol"><option>NQ</option><option>SPX</option></select></label><label>Category<select id="dkQuickKind"></select></label><div id="dkQuickPriceFields" class="dk-wide" style="display:grid;grid-template-columns:1fr;gap:12px"><label id="dkQuickUpperLabel" hidden>Upper Bound (UB)<input id="dkQuickHigh" type="text" inputmode="decimal" autocomplete="off" placeholder="e.g. 27020.25"></label><label><span id="dkQuickLowTitle">Price</span><input id="dkQuickLow" type="text" inputmode="decimal" autocomplete="off" placeholder="e.g. 27000.00"></label></div><label class="dk-wide">Label (optional)<input id="dkQuickLabel" placeholder="AOI -7 or personal label"></label></div><button id="dkQuickSave" class="dk-primary" style="margin-top:12px">Save level</button><p id="dkQuickStatus" class="dk-status"></p></section><section class="dk-card"><h2>Bulk import / replace</h2><p class="dk-muted">Choose a ticker and category. Paste individual prices on one line (space, comma, pipe or semicolon separated) or on separate lines. For AOIs, enter one pair of bounds per line (e.g. 7237.78 - 7272.52). Headers such as TSLA levels / MY levels are supported. Existing mixed NQ/SPX DK price routing is preserved. Other levels stay assigned to their explicitly selected ticker. Effective time controls replay visibility.</p><div class="dk-form"><label>Default instrument<select id="dkLevelSymbol"><option>NQ</option><option>SPX</option></select></label><label>Category<select id="dkLevelKind"></select></label><label class="dk-wide">Effective date/time (ET)<input id="dkLevelTime" type="datetime-local" step="1"></label><label class="dk-wide">Paste level text<textarea id="dkLevelText" rows="5" placeholder="NQ DK Levels below&#10;26933 | 27000.25&#10;SPX DK Lvls below&#10;7306.18 | 7321.00"></textarea></label><label class="dk-wide">Upload text file<input id="dkLevelFile" type="file" accept=".txt,.csv,text/plain,text/csv"></label></div><div class="dk-actions"><button id="dkPreviewLevels">Preview import</button><button id="dkSaveLevels" class="dk-primary" disabled>Merge / add</button><button id="dkReplaceLevels" disabled>Replace represented groups</button><button id="dkLevelTemplate">Download template</button></div><p id="dkLevelStatus" class="dk-status"></p><div id="dkLevelPreview" class="dk-list"></div></section><section class="dk-card"><h2>Chart styles</h2><div class="dk-form"><label>Instrument<select id="dkStyleSymbol"><option>NQ</option><option>SPX</option></select></label><label>Category<select id="dkStyleKind"></select></label><label>Color<input id="dkStyleColor" type="color" value="#a78bfa"></label><label id="dkStyleOpacityLabel"><span id="dkStyleOpacityCaption">Opacity (%)</span><input id="dkStyleOpacity" type="range" min="0" max="100" step="5" value="20"><span id="dkOpacityValue"></span></label><label id="dkStyleWidthLabel">Line thickness<select id="dkStyleWidth"><option>1</option><option>2</option><option>3</option><option>4</option></select></label><label id="dkStylePatternLabel">Line style<select id="dkStylePattern"><option value="0">Solid</option><option value="2">Dashed</option><option value="1">Dotted</option></select></label><label><span><input id="dkStyleHide" type="checkbox"> Hide category</span></label><div id="dkStyleSample" style="min-height:48px;border-radius:8px;background:#0e0b15;display:flex;align-items:center;justify-content:center;overflow:hidden"></div></div><button id="dkStyleSave" class="dk-primary">Save chart style</button><p id="dkStyleStatus" class="dk-status"></p></section>';
const levelKinds=['DK','My Level','HTF AOI','OVN AOI','RTH AOI','65m','Soft pivot','Hard pivot','IH','IL','Personal S/R','Fib','Secret Sauce'];
for(const id of ['dkLevelKind','dkQuickKind'])opt($(id),levelKinds);opt($('dkStyleKind'),levelKinds.filter(k=>k!=='IL').map(k=>k==='IH'?{label:'IH / IL',value:'IH'}:k));
const isZone=k=>k.endsWith('AOI');
 const tickerPref='dk-level-tickers-v1';let customTickers=[];try{const a=JSON.parse(localStorage.getItem(tickerPref)||'[]');if(Array.isArray(a))customTickers=a.filter(x=>C.underlyingSymbol(x));}catch(e){}
 function availableTickers(){return ['NQ','SPX',...[...new Set([...customTickers,...store.levels.map(x=>x.symbol),...(store.styles||[]).map(x=>x.symbol),...datasets.map(d=>d.symbol),...(store.brokerImports||[]).flatMap(b=>(b.items||[]).map(t=>t.option?.underlying==='SPXW'?'SPX':t.option?.underlying))])].filter(x=>x&&C.underlyingSymbol(x)===x&&!['NQ','SPX'].includes(x)).sort()];}
 const tickerBar=el('div',undefined,'dk-level-tickerbar'),tickerSelect=el('select'),tickerInput=el('input'),tickerAdd=el('button','Add ticker');tickerSelect.id='dkLevelBrowseSymbol';tickerSelect.setAttribute('aria-label','Browse levels by ticker');tickerInput.placeholder='TSLA / ticker';tickerInput.setAttribute('aria-label','New underlying ticker');tickerInput.autocapitalize='characters';tickerAdd.type='button';tickerBar.append(tickerSelect,tickerInput,tickerAdd);$('dkLevelsList').before(tickerBar);
 let browseTicker='NQ';
 function refreshTickerPicks(){const tickers=availableTickers();for(const id of ['dkLevelBrowseSymbol','dkQuickSymbol','dkLevelSymbol','dkStyleSymbol']){const select=$(id),old=select.value;opt(select,tickers);select.value=tickers.includes(old)?old:tickers.includes(browseTicker)?browseTicker:'NQ';}tickerSelect.value=tickers.includes(browseTicker)?browseTicker:'NQ';for(const select of [$('dkRangeSymbol'),$('dkRefSymbol')].filter(Boolean)){const old=select.value,options=select.name==='rangeSymbol'&&C.underlyingSymbol(old)===old&&!tickers.includes(old)?[...tickers,old]:tickers;opt(select,options);select.value=options.includes(old)?old:'NQ';}}
 tickerAdd.onclick=()=>{const sym=C.underlyingSymbol(tickerInput.value);if(!sym)return tell('dkGroupStatus','Enter a valid underlying ticker, not an option contract.');if(!customTickers.includes(sym)&&!['NQ','SPX'].includes(sym))customTickers.push(sym);try{localStorage.setItem(tickerPref,JSON.stringify(customTickers));}catch(e){tell('dkGroupStatus','Ticker preference could not be saved locally.');}tickerInput.value='';selectTicker(sym);};
 function selectTicker(sym){browseTicker=sym;refreshTickerPicks();activateWorkspaceCategory(workspaceKind,true);}
 tickerSelect.onchange=()=>selectTicker(tickerSelect.value);
 const levelPanels={};for(const [i,key,title] of [[1,'quick','Add one level / AOI'],[2,'bulk','Bulk import / replace'],[3,'style','Chart styles']]){const section=panels.levels.children[i];const detail=el('details',undefined,'dk-card dk-level-editor');detail.append(el('summary',title));while(section.firstChild){const n=section.firstChild;if(n.tagName==='H2')n.remove();else detail.append(n);}section.replaceWith(detail);levelPanels[key]=detail;}
 layout.textContent+='.dk-level-tickerbar{display:grid;grid-template-columns:minmax(70px,1fr) minmax(80px,1.2fr) auto;gap:6px;align-items:center;margin:8px 0}.dk-level-tickerbar button{padding:6px 9px;font-size:12px;min-height:42px}.dk-level-tickerbar input,.dk-level-tickerbar select{font-size:14px;padding:6px}.dk-level-editor>summary{font-weight:750;padding:5px 0}.dk-level-editor[open]>summary{margin-bottom:10px}#dkLevelsList .dk-level-group{padding:8px 9px}#dkLevelsList .dk-level-group>summary{font-size:14px;font-weight:750;cursor:pointer}#dkLevelsList .dk-level-group .dk-actions{gap:5px;margin:8px 0}#dkLevelsList .dk-level-group button{min-height:36px;padding:5px 9px;font-size:12px;flex:0 1 auto}#dkLevelsList .dk-level-line{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:5px 0;border-top:1px solid #332a40;font-size:12px;overflow-wrap:anywhere}#dkLevelsList .dk-level-history{max-height:260px;overflow:auto;margin-top:8px}';


 // Level Workspace: preserve existing import controls and append-only level events.
 let workspaceKind='DK',workspaceSelected=new Set(),workspaceEdit=null,workspaceHistory=false,workspaceStyleScope='category',workspaceStyleTouched=new Set(),workspaceStyleBaseline=null,workspaceStyleRows=[],workspaceStyleSourceId=null,workspaceActionPending=false,workspaceTableScope=null;
 const levelPage=panels.levels,oldList=$('dkLevelsList'),oldStatus=$('dkGroupStatus'),oldSection=levelPage.children[0];
 const workspace=el('div',undefined,'dk-level-workspace');workspace.id='dkLevelWorkspace';
 function lwButton(id,title,fn,cls){const b=el('button',title,cls);b.type='button';if(id)b.id=id;b.onclick=fn;return b;}
 const header=el('header',undefined,'dk-lw-header'),heading=el('div');
 heading.append(el('small','LIVE DECISION STACK'),el('h2','Level Workspace'),el('p','Manage levels and AOIs by instrument and category.','dk-muted'));
 const headerActions=el('div',undefined,'dk-lw-actions');
 const addLevelBtn=lwButton('dkLWAdd','+ Add level',()=>startWorkspaceAdd(),'dk-primary'),bulkBtn=lwButton('dkLWBulk','Bulk import / replace',()=>openWorkspaceImport()),replayBtn=lwButton('dkLWReplay','Open Replay',()=>show('replay'));
 const exportInstrumentBtn=lwButton('dkLWExportInstrument','Export instrument',()=>exportInstrument(browseTicker));
 headerActions.append(addLevelBtn,bulkBtn,exportInstrumentBtn,replayBtn);header.append(heading,headerActions);
 const instrumentBar=el('div',undefined,'dk-lw-instruments'),nqButton=lwButton('dkLWNQ','NQ',()=>selectTicker('NQ')),spxButton=lwButton('dkLWSPX','SPX',()=>selectTicker('SPX'));instrumentBar.append(nqButton,spxButton,tickerBar);
 tickerSelect.setAttribute('aria-label','Browse instrument / other ticker');tickerAdd.textContent='Add ticker';
 // Ticker-wide search uses the same editable table and selection scope as the regular workspace.
 const levelSearchBox=el('div',undefined,'dk-lw-searchbox'),levelSearch=el('input'),levelSearchClear=lwButton('dkLWSearchClear','×',()=>{levelSearch.value='';handleWorkspaceSearch();levelSearch.focus();});
 levelSearch.id='dkLWSearch';levelSearch.type='text';levelSearch.inputMode='decimal';levelSearch.autocomplete='off';levelSearch.placeholder='Search';levelSearch.setAttribute('aria-label','Search prices across all categories for selected ticker');levelSearch.setAttribute('aria-controls','dkLevelsList');
 levelSearchClear.setAttribute('aria-label','Clear price search');levelSearchClear.hidden=true;
 levelSearchBox.append(levelSearch,levelSearchClear);instrumentBar.append(levelSearchBox);
 function workspaceSearchActive(){return !!levelSearch.value.trim();}
 function levelSearchMatches(rows,query){
  const prefix=String(query).trim().replace(/[,\s]/g,'');
  if(!/^\d+(?:\.\d*)?$/.test(prefix))return [];
  const matches=[];
  for(const row of rows){
   const values=isZone(row.kind)?[[row.low,'LB'],[row.high,'UB']]:[[row.low,'']];
   for(const [price,bound] of values){
    if(!Number.isFinite(price))continue;
    const shown=Number(price.toFixed(2))===price?price.toFixed(2):String(price);
    if(shown.startsWith(prefix)||String(price).startsWith(prefix))matches.push({row,price,bound,shown});
   }
  }
  return matches.sort((a,b)=>a.price-b.price||String(a.row.kind).localeCompare(String(b.row.kind))||String(a.row.label).localeCompare(String(b.row.label))||a.bound.localeCompare(b.bound));
 }
 function uniqueMatchingLevels(matches){return [...new Map(matches.map(match=>[match.row.id,match.row])).values()];}
 function handleWorkspaceSearch(){
  workspaceHistory=false;
  // No hidden selection can survive a changed query. Preserve an unrelated unsaved Add form.
  if(workspaceSelected.size||workspaceEdit)setWorkspaceSelection([]);
  else {refreshLevels();loadStyle();}
 }
 levelSearch.addEventListener('input',handleWorkspaceSearch);
 levelSearch.addEventListener('keydown',event=>{if(event.key==='Escape'&&levelSearch.value){event.preventDefault();levelSearch.value='';handleWorkspaceSearch();}});

 const grid=el('div',undefined,'dk-lw-grid'),categories=el('aside',undefined,'dk-lw-panel dk-lw-categories'),center=el('section',undefined,'dk-lw-panel dk-lw-center'),editor=el('aside',undefined,'dk-lw-panel dk-lw-editor');
 const catList=el('div',undefined,'dk-lw-catlist');catList.id='dkLWCats';categories.append(el('h3','Categories'),catList);
 const centerHead=el('div',undefined,'dk-lw-centerhead'),centerTitle=el('h3');centerTitle.id='dkLWTitle';
 const histBtn=lwButton('dkLWHistory','History',()=>{workspaceHistory=!workspaceHistory;setWorkspaceSelection([]);});histBtn.setAttribute('aria-pressed','false');centerHead.append(centerTitle,histBtn);
 const selectionBar=el('div',undefined,'dk-lw-selection'),selectedCount=el('strong');selectedCount.id='dkLWSelected';selectionBar.id='dkLWSelection';selectionBar.hidden=true;
 const bulkStyleBtn=lwButton('dkLWStyleSelected','Change style',()=>openWorkspaceStyle());
 const deleteBtn=lwButton('dkLWDelete','Delete',()=>deleteWorkspaceSelection(),'dk-lw-danger'),clearSelectionBtn=lwButton('dkLWClearSelection','Clear',()=>setWorkspaceSelection([]));
 selectionBar.append(selectedCount,bulkStyleBtn,deleteBtn,clearSelectionBtn);
 const groupTools=el('div',undefined,'dk-lw-actions'),exportBtn=lwButton('dkLWExport','Export group',()=>exportGroup(browseTicker,workspaceKind)),clearBtn=lwButton('dkLWClearGroup','Clear group',()=>clearGroup(browseTicker,workspaceKind),'dk-lw-danger');groupTools.append(exportBtn,clearBtn);
 oldList.className='dk-lw-tablewrap';oldStatus.setAttribute('role','status');center.append(centerHead,selectionBar,oldList,groupTools,oldStatus);
 const editHeading=el('h3','Add level / AOI');editHeading.id='dkLWEditTitle';editor.append(editHeading);
 levelPanels.quick.querySelector('summary').textContent='Level details';levelPanels.style.querySelector('summary').textContent='Chart style';levelPanels.quick.open=true;levelPanels.style.open=true;
 const cancelEdit=lwButton('dkLWCancelEdit','Cancel edit',()=>setWorkspaceSelection([]));cancelEdit.hidden=true;levelPanels.quick.append(cancelEdit);
 const scopeRow=el('div',undefined,'dk-lw-actions'),categoryScope=lwButton('dkLWCategoryStyle','Category',()=>{workspaceStyleScope='category';loadStyle();}),selectedScope=lwButton('dkLWSelectedStyle','Selected levels',()=>{workspaceStyleScope='selected';loadStyle();});scopeRow.append(categoryScope,selectedScope);
 const styleHelp=el('p','','dk-muted');styleHelp.id='dkLWStyleHelp';levelPanels.style.querySelector('summary').after(scopeRow,styleHelp);
 editor.append(levelPanels.quick,levelPanels.style);grid.append(categories,center,editor);
 // Keep the original inputs and parser, but replace the legacy accordion with a focused modal.
 const bulkDialog=el('dialog',undefined,'dk-modal dk-lw-import');bulkDialog.id='dkLWImportDialog';bulkDialog.setAttribute('aria-labelledby','dkLWImportTitle');
 const oldBulk=levelPanels.bulk,importSymbol=$('dkLevelSymbol'),importKind=$('dkLevelKind'),importTime=$('dkLevelTime'),importText=$('dkLevelText'),importFile=$('dkLevelFile'),importPreview=$('dkLevelPreview'),importStatus=$('dkLevelStatus'),importSave=$('dkSaveLevels'),previewBtn=$('dkPreviewLevels'),templateBtn=$('dkLevelTemplate');
 const importHead=el('div',undefined,'dk-li-head'),importHeading=el('div'),importTitle=el('h2','Bulk Import / Replace');importTitle.id='dkLWImportTitle';
 importHeading.append(importTitle,el('p','Add new levels or update matching entries. Existing details and history are retained.','dk-muted'));
 const bulkClose=lwButton('dkLWCloseImport','×',()=>bulkDialog.close());bulkClose.setAttribute('aria-label','Close import');importHead.append(importHeading,bulkClose);
 const importTarget=el('div',undefined,'dk-li-target');importTarget.id='dkLWImportTarget';
 const importFields=el('div',undefined,'dk-li-fields');const symbolLabel=importSymbol.closest('label'),kindLabel=importKind.closest('label');symbolLabel.firstChild.textContent='Instrument';importFields.append(symbolLabel,kindLabel);
 const sourceTabs=el('div',undefined,'dk-li-tabs');sourceTabs.setAttribute('role','group');sourceTabs.setAttribute('aria-label','Import source');
 const pasteTab=lwButton('dkLWPasteTab','Paste levels',()=>setImportSource('paste')),fileTab=lwButton('dkLWFileTab','Upload file',()=>setImportSource('file'));sourceTabs.append(pasteTab,fileTab);
 const pastePanel=el('div',undefined,'dk-li-source'),filePanel=el('div',undefined,'dk-li-source');pastePanel.id='dkLWPastePanel';filePanel.id='dkLWFilePanel';
 const pasteLabel=importText.closest('label');pasteLabel.firstChild.textContent='Paste level text';pastePanel.append(pasteLabel);importText.setAttribute('aria-label','Paste level text');
 const dropzone=el('label',undefined,'dk-li-drop');dropzone.id='dkLWDropzone';const uploadIcon=el('span','↑','dk-li-uploadicon');uploadIcon.setAttribute('aria-hidden','true');
 const fileName=el('strong','Drop file here or click to upload');fileName.id='dkLWFileName';dropzone.append(uploadIcon,fileName,el('small','CSV or TXT'),importFile);importFile.setAttribute('aria-label','Upload levels file');filePanel.append(dropzone);
 const importMeta=el('div',undefined,'dk-li-meta');importMeta.append(importTime.closest('label'),templateBtn);templateBtn.textContent='Download template';templateBtn.type='button';
 const importHelp=el('p','','dk-muted');importHelp.id='dkLWImportHelp';
 const previewArea=el('div',undefined,'dk-li-preview');previewArea.append(importStatus,importPreview);importStatus.setAttribute('role','status');importStatus.setAttribute('aria-live','polite');
 const importFooter=el('div',undefined,'dk-li-footer'),cancelImport=lwButton('dkLWCancelImport','Cancel',()=>bulkDialog.close());previewBtn.textContent='Preview';previewBtn.type='button';importSave.type='button';importSave.textContent='Import to DK';
 importFooter.append(cancelImport,previewBtn,importSave);
 bulkDialog.append(importHead,importTarget,importFields,sourceTabs,pastePanel,filePanel,importHelp,importMeta,previewArea,importFooter);oldBulk.remove();
 let importSource='paste',fileReadToken=0;
 function setImportSource(source){
  importSource=source;pastePanel.hidden=source!=='paste';filePanel.hidden=source!=='file';
  pasteTab.setAttribute('aria-pressed',String(source==='paste'));fileTab.setAttribute('aria-pressed',String(source==='file'));
 }
 setImportSource('paste');
 function updateImportTarget(){
  const sym=importSymbol.value,k=importKind.value;
  for(const o of importKind.options)o.textContent=o.value+' ('+uniqueActive(groupRows(sym,o.value)).length+' existing)';
  const count=uniqueActive(groupRows(sym,k)).length;
  importTarget.textContent=sym+' → '+k+' · '+count+' existing';
  importHelp.textContent=isZone(k)?'Enter one lower–upper bound pair per line. Labels are optional.':'Paste prices separated by spaces, commas, pipes or new lines. Explicit ticker/category headers and mixed DK price routing are supported.';
  const groups=new Set(levelPreview.map(levelGroup)),only=groups.size===1?[...groups][0]:null,selectedKey=sym+'|'+k;
  importSave.textContent=groups.size>1?'Import to '+groups.size+' groups':only&&only!==selectedKey?'Import to '+only.replace('|',' · '):'Import to '+k;
 }
 bulkDialog.addEventListener('click',e=>{if(e.target!==bulkDialog)return;const r=bulkDialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)bulkDialog.close();});
 bulkDialog.addEventListener('close',()=>{if(!bulkDialog.open){fileReadToken++;dropzone.classList.remove('is-dragging');}});
 dropzone.addEventListener('dragover',e=>{e.preventDefault();dropzone.classList.add('is-dragging');});
 dropzone.addEventListener('dragleave',()=>dropzone.classList.remove('is-dragging'));
 dropzone.addEventListener('drop',e=>{e.preventDefault();dropzone.classList.remove('is-dragging');const files=e.dataTransfer?.files;if(files?.length===1)readBulkFile(files[0]);else tell('dkLevelStatus','Choose one TXT or CSV file.');});
 workspace.append(header,instrumentBar,grid,bulkDialog);oldSection.remove();levelPage.append(workspace);
 function workspaceRows(all=activeNow().filter(x=>x.symbol===browseTicker)){return workspaceSearchActive()?uniqueMatchingLevels(levelSearchMatches(uniqueActive(all),levelSearch.value)):uniqueActive(all.filter(r=>r.kind===workspaceKind)).sort((a,b)=>a.low-b.low);}
 function selectedWorkspaceRows(){return workspaceRows().filter(r=>workspaceSelected.has(r.id));}
 function levelStyleKey(r){return r.kind==='DK'?r.symbol+'|DK|'+r.low:r.key;}
 function workspaceIdentity(r){return JSON.stringify([r.symbol,r.kind,levelStyleKey(r)]);}
 function workspaceTargetRows(active,selected){const identities=new Set(selected.map(workspaceIdentity));return active.filter(r=>identities.has(workspaceIdentity(r)));}
 function workspaceSelectionToken(){return JSON.stringify([browseTicker,workspaceKind,workspaceHistory,levelSearch.value.trim(),[...workspaceSelected].sort()]);}
 const overrideKind='Level override';
 function levelOverride(r,styles=store.styles||[]){
  const result={};for(const event of styles.filter(x=>x.kind===overrideKind&&x.symbol===r.symbol&&x.levelKind===r.kind&&x.levelKey===levelStyleKey(r)).sort((a,b)=>a.recordedAt-b.recordedAt||String(a.id).localeCompare(String(b.id))))Object.assign(result,event.patch||{});
  return result;
 }
 function levelStyleFor(r){const category=styleFor(r.symbol,r.kind),override=levelOverride(r);return {...category,...override,hidden:!!category.hidden||!!override.hidden};}
 function resetWorkspaceCategoryStyle(){
  $('dkStyleSymbol').value=browseTicker;$('dkStyleKind').value=workspaceKind==='IL'?'IH':workspaceKind;
 }
 function resetWorkspaceFields(){
  workspaceEdit=null;$('dkQuickSymbol').value=browseTicker;$('dkQuickKind').value=workspaceKind;
  for(const id of ['dkQuickLow','dkQuickHigh','dkQuickLabel'])$(id).value='';
  updateQuickKind();
 }
 function setWorkspaceSelection(ids){
  workspaceSelected=new Set(ids);workspaceStyleSourceId=null;const rows=selectedWorkspaceRows();
  workspaceStyleScope=rows.length&&rows.every(r=>!r.projectionDate)?'selected':'category';
  if(workspaceStyleScope==='category')resetWorkspaceCategoryStyle();
  if(rows.length===1&&!rows[0].projectionDate)startWorkspaceEdit(rows[0]);else resetWorkspaceFields();
  refreshLevels();loadStyle();
 }
 function updateWorkspaceEditor(count=0){
  editHeading.textContent=workspaceEdit?'Edit level / AOI':count>1?'Batch edit · style only':'Add level / AOI';
  const blocked=count>1||count===1&&selectedWorkspaceRows()[0]?.projectionDate;
  for(const id of ['dkQuickSymbol','dkQuickKind','dkQuickLow','dkQuickHigh','dkQuickLabel','dkQuickSave'])$(id).disabled=!!blocked||!!workspaceEdit&&['dkQuickSymbol','dkQuickKind'].includes(id)||id==='dkQuickHigh'&&!isZone($('dkQuickKind').value);
  $('dkQuickSave').textContent=workspaceEdit?'Save changes':'Save level';cancelEdit.hidden=!workspaceEdit;levelPanels.quick.hidden=count>1;
 }
 function startWorkspaceAdd(){
  workspaceSelected.clear();workspaceStyleSourceId=null;workspaceStyleScope='category';resetWorkspaceFields();resetWorkspaceCategoryStyle();
  levelPanels.quick.open=true;refreshLevels();loadStyle();
 }
 function startWorkspaceEdit(r){
  if(r.projectionDate)return tell('dkGroupStatus','Opening-range projections are generated from candles in Replay.');
  workspaceEdit={id:r.id,key:r.key,symbol:r.symbol,kind:r.kind};$('dkQuickSymbol').value=r.symbol;$('dkQuickKind').value=r.kind;updateQuickKind();$('dkQuickLow').value=String(r.low);$('dkQuickHigh').value=isZone(r.kind)?String(r.high):'';$('dkQuickLabel').value=r.label;levelPanels.quick.open=true;updateWorkspaceEditor(1);
 }
 function activateWorkspaceCategory(kind,keepSearch=false){
  if(!keepSearch)levelSearch.value='';
  workspaceKind=kind;workspaceHistory=false;workspaceSelected.clear();workspaceEdit=null;workspaceStyleSourceId=null;workspaceStyleScope='category';
  $('dkStyleSymbol').value=browseTicker;$('dkStyleKind').value=kind==='IL'?'IH':kind;
  $('dkLevelSymbol').value=browseTicker;$('dkLevelKind').value=kind;invalidateLevelPreview();startWorkspaceAdd();
 }
 function openWorkspaceStyle(source=null){
  const rows=selectedWorkspaceRows();if(!rows.length||rows.some(r=>r.projectionDate))return tell('dkGroupStatus','Select saved levels only for styling. Replay projections keep their generated style.');
  workspaceStyleScope='selected';workspaceStyleSourceId=(source&&!source.projectionDate?source:rows.find(r=>r.id===workspaceStyleSourceId)||rows[0]).id;
  if(rows.length>1)resetWorkspaceFields();updateWorkspaceEditor(rows.length);loadStyle();levelPanels.style.open=true;levelPanels.style.scrollIntoView({block:'nearest'});
 }
 function editWorkspaceRow(r){
  if(selectedWorkspaceRows().length>1){openWorkspaceStyle(r);return;}
  setWorkspaceSelection([r.id]);if(innerWidth<800)editor.scrollIntoView({block:'start'});
 }
 function openWorkspaceImport(){
  $('dkLevelSymbol').value=browseTicker;$('dkLevelKind').value=workspaceKind;$('dkLevelTime').value=C.etInput();fileReadToken++;setImportSource('paste');invalidateLevelPreview();bulkDialog.showModal();bulkClose.focus();
 }
 async function deleteWorkspaceSelection(){
  if(workspaceActionPending)return;
  const selected=selectedWorkspaceRows();if(!selected.length)return;
  const token=workspaceSelectionToken(),rows=workspaceTargetRows(activeNow(),selected),warning=selected.some(r=>r.projectionDate)?' Automatic opening-range projections may still appear in Replay.':'';
  workspaceActionPending=true;
  try{
   if(!await confirmWorkspaceAction('Delete '+selected.length+' selected level(s)?','Remove only the checked '+browseTicker+' levels / AOIs from the current map. Whole AOIs are removed even when only one bound matched. Historical versions are retained.'+warning,'Delete'))return;
   const current=workspaceTargetRows(C.activeLevels(currentLevelEvents(),Date.now()),selected);
   if(token!==workspaceSelectionToken()||!sameLevelVersions(rows,current))return tell('dkGroupStatus','Selection or active versions changed. Review and select again before deleting.');
   if(retireMany(current)){startWorkspaceAdd();tell('dkGroupStatus',selected.length+' level(s) removed prospectively. History retained.');}
  }catch(e){tell('dkGroupStatus','Delete not completed: '+e.message);}finally{workspaceActionPending=false;}
 }

layout.textContent+="\n #dk-levels{width:min(1380px,100%);min-width:0;container-type:inline-size}\n #dkLevelWorkspace{display:grid;gap:12px;min-width:0;color:#eee8f7}\n #dkLevelWorkspace [hidden]{display:none!important}\n #dkLevelWorkspace h2,#dkLevelWorkspace h3,#dkLevelWorkspace p{margin:0}\n #dkLevelWorkspace h2{font-size:clamp(23px,3vw,30px);font-weight:620;letter-spacing:-.035em}\n #dkLevelWorkspace h3{font-size:15px;font-weight:620}\n #dkLevelWorkspace .dk-lw-header{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}\n #dkLevelWorkspace .dk-lw-header small{font-size:10px;letter-spacing:.12em;color:#c7b7df}\n #dkLevelWorkspace .dk-lw-actions,#dkLevelWorkspace .dk-lw-instruments{display:flex;gap:6px;align-items:center;flex-wrap:wrap;min-width:0}\n #dkLevelWorkspace button{font-size:12px;min-height:42px;border-radius:7px;padding:7px 10px;font-weight:500;box-shadow:none}\n #dkLevelWorkspace button[aria-pressed=true],#dkLevelWorkspace button[aria-selected=true]{background:#4e2c80;border-color:#9366d1;color:#fff}\n #dkLevelWorkspace .dk-lw-instruments>.dk-level-tickerbar{flex:1 1 260px;margin:0;max-width:560px;min-width:0}\n #dkLevelWorkspace .dk-lw-instruments>button{min-width:70px}\n #dkLevelWorkspace .dk-lw-grid{display:grid;grid-template-columns:minmax(128px,.8fr) minmax(0,2.35fr) minmax(235px,1.38fr);gap:10px;align-items:start;min-width:0}\n #dkLevelWorkspace .dk-lw-panel{padding:11px;background:#15121e;border:1px solid #3a3047;border-radius:10px;min-width:0}\n #dkLevelWorkspace .dk-lw-catlist{display:grid;gap:3px;margin-top:10px}\n #dkLevelWorkspace .dk-lw-catlist button{display:flex;align-items:center;justify-content:space-between;gap:6px;white-space:normal;text-align:left;background:transparent;border-color:transparent;border-bottom-color:#2c2538;border-radius:5px;min-width:0;min-height:40px}\n #dkLevelWorkspace .dk-lw-catlist button[aria-selected=true]{background:#462a6d;border-color:#71529f}\n #dkLevelWorkspace .dk-lw-count{font-variant-numeric:tabular-nums;color:#cbbbe2;background:#272034;border:1px solid #4a3b60;padding:2px 6px;border-radius:5px;min-width:23px;text-align:center;font-size:11px}\n #dkLevelWorkspace .dk-lw-centerhead{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px}\n #dkLevelWorkspace .dk-lw-selection{background:#2c2044;border:1px solid #7450aa;border-radius:7px;display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:6px;margin-bottom:8px}\n #dkLevelWorkspace .dk-lw-selection strong{font-size:12px;margin-right:auto}\n #dkLevelWorkspace .dk-lw-danger{color:#fecaca;border-color:#884354;background:#361d2b}\n #dkLevelWorkspace .dk-lw-tablewrap{overflow-x:auto;max-width:100%;min-width:0;margin:0 0 9px}\n #dkLevelWorkspace table{width:100%;border-collapse:collapse;font-size:12px;min-width:295px;table-layout:auto}\n #dkLevelWorkspace th{font-weight:550;color:#b5a9c8;font-size:11px;text-align:left}\n #dkLevelWorkspace th,#dkLevelWorkspace td{padding:7px 5px;border-bottom:1px solid #352c44;vertical-align:middle}\n #dkLevelWorkspace th:first-child,#dkLevelWorkspace td:first-child{width:32px;text-align:center;padding-left:0;padding-right:2px}\n #dkLevelWorkspace td:nth-child(3){font-variant-numeric:tabular-nums;white-space:nowrap}\n #dkLevelWorkspace td:nth-child(4){font-size:11px;color:#afa4bf;white-space:normal}\n #dkLevelWorkspace td:nth-child(2){overflow-wrap:anywhere}\n #dkLevelWorkspace tr[data-selected=true]{background:#2a203d}\n #dkLevelWorkspace tr button{min-height:34px;padding:4px 7px;font-size:11px}\n #dkLevelWorkspace .dk-lw-sample{display:inline-block;vertical-align:middle;width:29px;margin-right:5px;min-height:2px}\n #dkLevelWorkspace input[type=checkbox]{accent-color:#a78bfa;width:21px;height:21px;margin:5px;cursor:pointer;vertical-align:middle}\n #dkLevelWorkspace .dk-lw-editor>.dk-level-editor{padding:10px 0 0;border:0;border-radius:0;background:transparent;margin-top:8px;border-top:1px solid #392f47}\n #dkLevelWorkspace .dk-lw-editor .dk-form{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}\n #dkLevelWorkspace .dk-lw-editor .dk-form label{font-size:11px;font-weight:500;gap:4px}\n #dkLevelWorkspace .dk-lw-editor input:not([type=checkbox]),#dkLevelWorkspace .dk-lw-editor select{font-size:13px;min-height:40px;padding:7px;border-radius:6px}\n #dkLevelWorkspace #dkQuickSave,#dkLevelWorkspace #dkStyleSave{width:100%;margin-top:8px}\n #dkLevelWorkspace .dk-lw-editor .dk-status,#dkLevelWorkspace #dkGroupStatus{font-size:12px;margin:6px 0;min-height:0}\n #dkLevelWorkspace .dk-lw-footer{font-size:11px;color:#aa9dbf;margin:8px 0}\n #dkLWImportDialog{width:min(680px,calc(100% - 28px));max-height:90dvh;overflow:auto;border:1px solid #594675;border-radius:12px;background:#171321;color:#eee8f7;padding:16px}\n #dkLWImportDialog::backdrop{background:#08060caa}\n #dkLWImportDialog .dk-level-editor{border:0;padding:6px 0;background:transparent}\n #dkLWImportDialog textarea{min-height:140px}\n #dkLWCloseImport{float:right}\n @container (max-width:850px){#dkLevelWorkspace .dk-lw-grid{grid-template-columns:minmax(110px,.7fr) minmax(0,2fr)}#dkLevelWorkspace .dk-lw-editor{grid-column:1/-1}}\n @container (max-width:520px){#dkLevelWorkspace .dk-lw-grid{grid-template-columns:minmax(0,1fr)}#dkLevelWorkspace .dk-lw-catlist{display:flex;overflow-x:auto;gap:5px;scrollbar-width:thin;padding-bottom:4px}#dkLevelWorkspace .dk-lw-catlist button{flex:0 0 auto;white-space:nowrap}#dkLevelWorkspace .dk-lw-panel{padding:9px}#dkLevelWorkspace .dk-lw-instruments>.dk-level-tickerbar{flex-basis:100%}#dkLevelWorkspace .dk-lw-header{gap:7px}}\n";
layout.textContent+="\n #dkLWImportDialog{box-sizing:border-box;width:min(610px,calc(100% - 24px));max-height:calc(100dvh - 28px);margin:auto;padding:20px;border:1px solid #635084;border-radius:14px;background:#1b1428;color:#f0e9fa;box-shadow:0 20px 70px #0009;overflow-y:auto}\n #dkLWImportDialog [hidden]{display:none!important}\n #dkLWImportDialog .dk-li-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px}\n #dkLWImportDialog .dk-li-head h2{margin:0 0 5px;font-size:21px;letter-spacing:-.025em;font-weight:650}\n #dkLWImportDialog .dk-li-head p{margin:0;color:#baadcb;font-size:12px;line-height:1.4}\n #dkLWImportDialog #dkLWCloseImport{float:none;flex:none;background:transparent;border-color:transparent;font-size:24px;min-width:44px;height:44px;padding:0;line-height:1}\n #dkLWImportDialog .dk-li-target{padding:10px 12px;margin-bottom:13px;background:#2b2040;border:1px solid #54416f;border-radius:8px;color:#e6d5ff;font-size:13px;font-weight:600;letter-spacing:.01em}\n #dkLWImportDialog .dk-li-fields,#dkLWImportDialog .dk-li-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:end;margin-bottom:12px}\n #dkLWImportDialog label{display:flex;flex-direction:column;gap:5px;font-size:12px;color:#c9bddb;font-weight:500;min-width:0}\n #dkLWImportDialog input:not([type=file]),#dkLWImportDialog select,#dkLWImportDialog textarea{font-size:14px;min-height:44px;border-radius:8px;background:#221a30;border-color:#493960;color:#f1ebfa}\n #dkLWImportDialog .dk-li-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#161020;border:1px solid #40334f;border-radius:9px;padding:4px;margin-bottom:12px}\n #dkLWImportDialog .dk-li-tabs button{min-height:42px;border-color:transparent;background:transparent;border-radius:6px;color:#bfb0d4}\n #dkLWImportDialog .dk-li-tabs button[aria-pressed=true]{background:#593498;border-color:#8a5aca;color:#fff}\n #dkLWImportDialog .dk-li-source{min-width:0}\n #dkLWImportDialog textarea{min-height:136px;width:100%;resize:vertical;line-height:1.5;font-size:14px}\n #dkLWImportDialog .dk-li-drop{position:relative;display:flex;align-items:center;justify-content:center;gap:6px;min-height:126px;border:1px dashed #8970ad;border-radius:10px;background:#21182f;padding:14px;text-align:center;cursor:pointer;overflow:hidden}\n #dkLWImportDialog .dk-li-drop:focus-within,#dkLWImportDialog .dk-li-drop.is-dragging{outline:2px solid #b892ff;background:#39245a}\n #dkLWImportDialog .dk-li-drop input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer;padding:0}\n #dkLWImportDialog .dk-li-drop strong{font-weight:550;color:#e1d3f3;overflow-wrap:anywhere}\n #dkLWImportDialog .dk-li-uploadicon{font-size:27px;line-height:1;color:#c4a2f6}\n #dkLWImportDialog #dkLWImportHelp{font-size:11px;line-height:1.5;color:#ae9fc3;margin:8px 0 12px}\n #dkLWImportDialog #dkLevelTemplate{font-size:12px;min-height:44px;white-space:normal}\n #dkLWImportDialog #dkLevelStatus{font-size:12px;line-height:1.5;min-height:0;margin:0;color:#c9b9e0}\n #dkLWImportDialog #dkLevelPreview{margin:5px 0 0;max-height:180px;overflow:auto;min-width:0}\n #dkLWImportDialog #dkLevelPreview:empty{display:none}\n #dkLWImportDialog #dkLevelPreview .dk-record{padding:8px 10px;border-radius:7px;background:#1e172b;font-size:12px;min-width:0}\n #dkLWImportDialog .dk-li-footer{display:grid;grid-template-columns:minmax(70px,.75fr) minmax(70px,.75fr) minmax(120px,1.5fr);gap:7px;margin-top:15px;align-items:stretch}\n #dkLWImportDialog .dk-li-footer button{border-radius:8px;min-height:46px;white-space:normal;padding:8px;font-size:13px;font-weight:550}\n #dkLWImportDialog #dkSaveLevels{background:#6535b6;border-color:#a478f2;color:#fff}\n #dkLWImportDialog #dkSaveLevels:disabled{opacity:.45;cursor:not-allowed}\n #dkLevelWorkspace .dk-lw-sample{width:36px;height:0;min-height:0;margin-right:7px;vertical-align:middle;box-sizing:content-box}\n @media(max-width:420px){#dkLWImportDialog{padding:13px;max-height:calc(100dvh - 18px)}#dkLWImportDialog .dk-li-head h2{font-size:18px}#dkLWImportDialog .dk-li-fields{gap:7px}#dkLWImportDialog .dk-li-meta{grid-template-columns:minmax(0,1fr);gap:6px}#dkLWImportDialog #dkLevelTemplate{justify-self:start;min-height:36px}#dkLWImportDialog .dk-li-footer{grid-template-columns:minmax(62px,.7fr) minmax(62px,.7fr) minmax(105px,1.3fr);gap:5px}#dkLWImportDialog .dk-li-footer button{font-size:12px;padding:6px}}\n";
layout.textContent+="\n #dkLevelWorkspace .dk-lw-searchbox{position:relative;display:flex;align-items:center;flex:0 0 120px;width:120px;max-width:100%;min-width:0}\n #dkLevelWorkspace #dkLWSearch{width:100%;min-width:0;min-height:42px;font-size:14px;padding:7px 31px 7px 8px;box-sizing:border-box;font-variant-numeric:tabular-nums}\n #dkLevelWorkspace #dkLWSearchClear{position:absolute;right:2px;min-width:32px;min-height:38px;border:0;background:transparent;padding:0;font-size:19px;color:#c7b7df}\n #dkLevelWorkspace .dk-lw-search-kind{font-size:11px;color:#c7b7df;display:block;margin-top:3px}\n #dkLevelWorkspace .dk-lw-search-bound{font-size:11px;color:#d7c9ee;margin-left:5px;white-space:nowrap}\n #dkLevelWorkspace .dk-lw-searching .dk-lw-tablewrap{max-height:440px;overflow:auto}\n #dkLevelWorkspace .dk-lw-searching th{position:sticky;top:0;background:#15121e;z-index:1}\n @container (max-width:520px){#dkLevelWorkspace .dk-lw-instruments>.dk-lw-searchbox{order:1;flex-basis:112px;width:112px}#dkLevelWorkspace .dk-lw-instruments>.dk-level-tickerbar{order:2}}\n";
function levelGroup(x){return x.symbol+'|'+x.kind;}
function version(r,at=Date.now(),retired=false){const now=Date.now();return {...r,id:uid(),key:r.key||[r.symbol,r.kind,r.label].join('|'),effectiveAt:at,recordedAt:now,timing:now-at>120000?'historical_user_report':'recorded_now',retired};}
function activeNow(){return C.activeLevels(store.levels,Date.now());}
function uniqueActive(rows){const map=new Map();for(const r of rows){const key=r.kind==='DK'?[r.symbol,r.kind,r.low].join('|'):r.key;if(!map.has(key)||r.recordedAt>map.get(key).recordedAt)map.set(key,r);}return [...map.values()];}
function groupRows(symbol,kind){return activeNow().filter(x=>x.symbol===symbol&&x.kind===kind);}
function retireMany(rows){if(!rows.length)return false;const now=Date.now();return persist({...store,levels:[...store.levels,...rows.map(r=>version(r,now,true))]});}
function clearGroup(symbol,kind){const rows=groupRows(symbol,kind);if(!rows.length)return;if(!confirm('Clear '+symbol+' '+kind+' ('+uniqueActive(rows).length+' levels)? Historical versions stay available.'))return;if(retireMany(rows)){startWorkspaceAdd();tell('dkGroupStatus',symbol+' '+kind+' cleared prospectively.');}}
function exportGroup(symbol,kind){const rows=uniqueActive(groupRows(symbol,kind)).sort((a,b)=>a.low-b.low),heading=kind==='DK'?symbol+' DK Levels below\n':symbol+' levels\n',body=rows.map(x=>x.kind==='DK'?String(x.low):x.symbol+' '+x.label+' '+x.low+(x.high!==x.low?' - '+x.high:'')).join('\n');download(new File([heading+body+'\n'],symbol+'-'+kind.replace(/[^a-z0-9]+/gi,'-')+'-levels.txt',{type:'text/plain'}));}
function exportInstrument(symbol){
 const active=uniqueActive(activeNow().filter(x=>x.symbol===symbol));
 const groups=levelKinds.map(kind=>{
  const rows=active.filter(x=>x.kind===kind).sort((a,b)=>a.low-b.low||a.high-b.high);
  if(!rows.length)return '';
  return symbol+' '+kind+' levels\n'+rows.map(r=>isZone(kind)?r.low+' - '+r.high:String(r.low)).join('\n');
 }).filter(Boolean);
 if(groups.length)download(new File([groups.join('\n\n')+'\n'],symbol+'-levels.txt',{type:'text/plain'}));
}
function sameLevelVersions(before,after){
 const ids=new Set(before.map(x=>x.id));return ids.size===after.length&&after.every(x=>ids.has(x.id));
}
function currentLevelEvents(){
 return historyStorage.read()?.levels||store.levels;
}
function updateQuickKind(){const zone=isZone($('dkQuickKind').value);$('dkQuickUpperLabel').hidden=!zone;$('dkQuickUpperLabel').style.display=zone?'flex':'none';$('dkQuickPriceFields').style.gridTemplateColumns=zone?'1fr 1fr':'1fr';$('dkQuickHigh').disabled=!zone;tell('dkQuickLowTitle',zone?'Lower Bound (LB)':'Price');if(!zone)$('dkQuickHigh').value='';}
$('dkQuickKind').onchange=updateQuickKind;
function parseQuickPrice(raw,field,symbol){
 let text=String(raw??'').trim().replace(/[\u00a0\u202f]/g,' ');
 if(!text)throw Error('Enter '+field+'.');
 // Permit regular decimal input, comma-grouped prices, pasted space-grouped
 // prices, and decimal-comma keyboards without silently dropping a bound.
 if(/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text))text=text.replaceAll(',','');
 else if(/^\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(text))text=text.replaceAll(' ','').replace(',','.');
 else if(/^\d+,\d{1,2}$/.test(text))text=text.replace(',','.');
 if(!/^\d+(?:\.\d+)?$/.test(text))throw Error(field+' must be a valid price: '+String(raw));
 const price=Number(text);
 if(!C.validMarketPrice(symbol,price))throw Error(field+' ('+String(raw)+') is not a valid '+symbol+' price.');
 return price;
}
function quickLevelValues(symbol,kind,lowerText,upperText,labelText){
 const zone=isZone(kind),a=parseQuickPrice(lowerText,zone?'Lower Bound (LB)':'Price',symbol);
 const b=zone?parseQuickPrice(upperText,'Upper Bound (UB)',symbol):a;
 if(zone&&a===b)throw Error('Upper Bound (UB) and Lower Bound (LB) must be different prices.');
 const low=Math.min(a,b),high=Math.max(a,b),swapped=zone&&b<a;
 const label=kind==='DK'?'DK '+low:(String(labelText??'').trim()||(zone?kind+' '+high+'–'+low:kind+' '+low));
 return {symbol,kind,label,low,high,key:[symbol,kind,label].join('|'),swapped};
}
$('dkQuickSave').onclick=async()=>{try{
 if(workspaceActionPending||selectedWorkspaceRows().length>1)throw Error('Batch edit changes styling only. Select one level to edit its price or bounds.');
 const {swapped,...r}=quickLevelValues($('dkQuickSymbol').value,$('dkQuickKind').value,$('dkQuickLow').value,$('dkQuickHigh').value,$('dkQuickLabel').value);
 const {symbol,kind,label,low,high}=r,original=workspaceEdit?C.activeLevels(currentLevelEvents(),Date.now()).find(x=>x.id===workspaceEdit.id):null;
 if(workspaceEdit&&(!original||original.symbol!==symbol||original.kind!==kind||original.projectionDate))throw Error('The selected version changed. Select the current level again before editing.');
 const existing=C.activeLevels(currentLevelEvents(),Date.now()).filter(x=>x.symbol===symbol&&x.kind===kind);
 const replacingAOI=!workspaceEdit&&isZone(kind)&&existing.length>0;
 const same=replacingAOI?existing:existing.filter(x=>x.id!==original?.id&&(x.low===low&&x.high===high||x.label===label));
 if(original&&same.some(x=>workspaceIdentity(x)!==workspaceIdentity(original)))throw Error('That price or label belongs to another level. Edit or delete that other level separately.');
 if(replacingAOI){
  const name=symbol+' '+kind;
  if(!await confirmWorkspaceAction('Override '+name+'?','The existing '+name+' will be removed from current levels and replaced with this AOI.','Override'))return;
  const current=C.activeLevels(currentLevelEvents(),Date.now()).filter(x=>x.symbol===symbol&&x.kind===kind);
  if(!sameLevelVersions(existing,current))throw Error(name+' changed. Review it before overriding.');
 }else if(same.length&&!confirm('A matching price or label already exists. Replace its active version?'))return;
 const now=Date.now(),oldRows=original?existing.filter(x=>levelStyleKey(x)===levelStyleKey(original)):[];
 const retired=[...new Map([...oldRows,...same].filter(x=>x.key!==r.key).map(x=>[x.key,x])).values()];
 const events=[...retired.map(x=>version(x,now,true)),version(r,now)];
 const patch=original&&levelStyleKey(original)!==levelStyleKey(r)?levelOverride(original,(historyStorage.read()||store).styles||[]):{};
 const next={...store,levels:[...store.levels,...events]};
 if(Object.keys(patch).length)next.styles=[...(store.styles||[]),{id:uid(),kind:overrideKind,symbol,levelKind:kind,levelKey:levelStyleKey(r),patch,recordedAt:now}];
 if(persist(next)){const searching=workspaceSearchActive();browseTicker=symbol;refreshTickerPicks();activateWorkspaceCategory(searching?workspaceKind:kind,searching);
  tell('dkQuickStatus','Saved '+symbol+' '+label+(isZone(kind)?' · UB '+high+' · LB '+low:' · '+low)+(swapped?' (bounds reordered automatically).':'.'));
 }
}catch(e){tell('dkQuickStatus',e.message);}};
$('dkLevelTemplate').onclick=()=>download(new File(['NQ DK Levels below\n26933.00 | 27000.25\nSPX DK Lvls below\n7306.18 | 7321.00\nTSLA My Level levels\n400.00 | 405.50\nMY My Level levels\n12.50 | 14.25\n'],'ticker-level-template.txt',{type:'text/plain'}));
$('dkLevelTime').value=C.etInput();
let previewErrors=[],levelPreviewSignature='';
function importSignature(){return JSON.stringify(['dkLevelSymbol','dkLevelKind','dkLevelTime','dkLevelText'].map(id=>$(id).value));}
function invalidateLevelPreview(){
 levelPreview=[];previewErrors=[];levelPreviewSignature='';importSave.disabled=true;importPreview.replaceChildren();updateImportTarget();
 tell('dkLevelStatus',importText.value.trim()?'Preview to check destination groups before importing.':'');
}
function previewLevels(){
 invalidateLevelPreview();
 try{
  const at=C.fromET(importTime.value);if(at>Date.now()+1000)throw Error('Future effective time is not allowed.');
  const p=C.parseLevels(importText.value,importSymbol.value,importKind.value);
  const invalid=p.rows.filter(r=>isZone(r.kind)&&r.low===r.high);p.errors.push(...invalid.map(r=>'Incorrect bounds for '+r.symbol+' '+r.kind+': '+r.label));p.rows=p.rows.filter(r=>!invalid.includes(r));
  // Multiple distinct values for the same labeled identity cannot be ordered safely.
  const byIdentity=new Map(),conflicts=new Set();
  for(const r of p.rows){const key=[r.symbol,r.kind,r.label].join('|'),old=byIdentity.get(key);if(old&&(old.low!==r.low||old.high!==r.high))conflicts.add(key);else byIdentity.set(key,r);}
  for(const key of conflicts)p.errors.push('Conflicting values for '+key.replaceAll('|',' · '));
  levelPreview=[...byIdentity].filter(([key])=>!conflicts.has(key)).map(([,row])=>row);previewErrors=p.errors;levelPreviewSignature=importSignature();
  const groups=new Map();for(const r of levelPreview){const key=levelGroup(r);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
  importPreview.replaceChildren(...[...groups].map(([key,rows])=>{const box=el('details',undefined,'dk-record');box.append(el('summary',key.replace('|',' · ')+' · '+rows.length+' level(s)'),el('p',rows.map(r=>r.label+': '+r.low+(r.high!==r.low?'–'+r.high:'')).join('\n')));return box;}));
  importSave.disabled=!levelPreview.length;updateImportTarget();
  tell('dkLevelStatus',levelPreview.length+' valid level(s) · '+groups.size+' destination group(s). '+(p.errors.length?'Review '+p.errors.length+' invalid or conflicting row(s):\n'+p.errors.slice(0,20).join('\n'):'Ready to import.')+(p.warnings?.length?'\n'+p.warnings.length+' instrument assignments inferred from prices. Check destination groups.':''));
 }catch(e){tell('dkLevelStatus',e.message);}
}
async function readBulkFile(file){
 if(!file||!bulkDialog.open)return;
 if(!/\.(?:txt|csv)$/i.test(file.name)&&!['text/plain','text/csv'].includes(file.type)){tell('dkLevelStatus','Choose a TXT or CSV file.');return;}
 const token=++fileReadToken;invalidateLevelPreview();
 fileName.textContent='Reading '+file.name+'…';
 try{const contents=await file.text();if(token!==fileReadToken||!bulkDialog.open)return;importText.value=contents;fileName.textContent=file.name;previewLevels();}
 catch(err){if(token===fileReadToken){fileName.textContent='Drop file here or click to upload';tell('dkLevelStatus',err.message);}}
}
importFile.onchange=e=>{const file=e.target.files?.[0];e.target.value='';if(file)readBulkFile(file);};
for(const input of [importText,importKind,importSymbol,importTime])input.addEventListener('input',()=>{if(input===importText){fileReadToken++;fileName.textContent='Drop file here or click to upload';}invalidateLevelPreview();});
for(const input of [importKind,importSymbol,importTime])input.addEventListener('change',()=>{if(levelPreviewSignature!==importSignature())invalidateLevelPreview();});
previewBtn.onclick=previewLevels;
async function commitLevels(){
 try{
  if(!levelPreview.length||levelPreviewSignature!==importSignature())throw Error('Preview the current target and text first.');
  const at=C.fromET(importTime.value),now=Date.now();if(at>now+1000)throw Error('Future effective time is not allowed.');
  const groups=new Set(levelPreview.map(levelGroup)),target=importSymbol.value+'|'+importKind.value;
  if([...groups].some(g=>g!==target)&&!confirm('Import into these previewed instrument/category groups: '+[...groups].map(x=>x.replace('|',' · ')).join(', ')+'?'))return;
  if(previewErrors.length&&!confirm('Import only valid rows and leave malformed or conflicting rows out?'))return;
  const signature=levelPreviewSignature;
  const active=C.activeLevels(currentLevelEvents(),at),events=[];
  const aoiGroups=new Set(levelPreview.filter(x=>isZone(x.kind)).map(levelGroup));
  const previousAOIs=active.filter(x=>aoiGroups.has(levelGroup(x)));
  if(previousAOIs.length){
   const names=[...new Set(previousAOIs.map(x=>x.symbol+' '+x.kind))].join(', ');
   if(!await confirmWorkspaceAction('Override existing AOIs?','This import replaces the existing AOIs for '+names+'.','Override'))return;
   if(!bulkDialog.open||signature!==importSignature()||!sameLevelVersions(previousAOIs,C.activeLevels(currentLevelEvents(),at).filter(x=>aoiGroups.has(levelGroup(x)))))throw Error('AOIs or import inputs changed. Preview again before overriding.');
   const incoming=new Set(levelPreview.filter(x=>isZone(x.kind)).map(x=>[x.symbol,x.kind,x.label].join('|')));
   events.push(...previousAOIs.filter(x=>!incoming.has(x.key)).map(x=>version(x,at,true)));
  }
  let added=0,updated=0,duplicates=0;
  for(const r of levelPreview){
   const key=[r.symbol,r.kind,r.label].join('|'),matches=active.filter(x=>levelGroup(x)===levelGroup(r)&&(x.key===key||r.kind==='DK'&&x.low===r.low&&x.high===r.high));
   const old=matches.sort((a,b)=>b.effectiveAt-a.effectiveAt||b.recordedAt-a.recordedAt)[0];
   if(old&&old.low===r.low&&old.high===r.high){duplicates++;continue;}
   if(old){events.push(version({...old,low:r.low,high:r.high},at));updated++;}
   else {events.push(version({...r,key},at));added++;}
  }
  if(events.length&&!persist({...store,levels:[...store.levels,...events]}))return;
  invalidateLevelPreview();refreshLevels();const msg=added+' added · '+updated+' updated · '+duplicates+' already present. Existing details and history retained.';
  tell('dkLevelStatus',msg);tell('dkGroupStatus',msg);if(bulkDialog.open)bulkDialog.close();
 }catch(e){tell('dkLevelStatus',e.message);}
}
importSave.onclick=commitLevels;
function workspaceLevelSample(r){
  const saved=levelStyleFor(r),visual=styleLevel(r)||(r.projectionDate?R.projectionStyle(r,{opacity:secretSauceOpacity(),width:1.5}):{color:saved.color||colors[r.kind]||'#94a3b8',width:Math.min(4,Math.max(1,saved.width||1)),pattern:saved.pattern??(r.kind==='Personal S/R'?1:2),opacity:levelOpacity(r.kind,saved),zone:isZone(r.kind)});
  const sample=el('span',undefined,'dk-lw-sample'),color=visual.color,pattern=visual.pattern===1?'dotted':visual.pattern===2||visual.pattern===3?'dashed':'solid';sample.style.opacity=String(visual.opacity);sample.style.borderTop=visual.width+'px '+pattern+' '+color;
  sample.title=(visual.zone?'AOI fill':pattern+' line')+' · '+color+(saved.hidden?' · hidden on chart':'');sample.setAttribute('aria-hidden','true');
  if(visual.zone){sample.style.background=color;sample.style.height='12px';}
 return sample;
}
function refreshLevels(){
 refreshTickerPicks();if(bulkDialog.open)updateImportTarget();const all=activeNow().filter(x=>x.symbol===browseTicker),searching=workspaceSearchActive();
 if(searching)workspaceHistory=false;
 const tableScope=JSON.stringify([browseTicker,workspaceKind,workspaceHistory,levelSearch.value.trim()]),sameScope=workspaceTableScope===tableScope,scrollTop=sameScope?oldList.scrollTop:0,scrollLeft=sameScope?oldList.scrollLeft:0;workspaceTableScope=tableScope;
 levelSearchClear.hidden=!searching;
 const matches=searching?levelSearchMatches(uniqueActive(all),levelSearch.value):null,items=matches?uniqueMatchingLevels(matches):workspaceRows(all),valid=new Set(items.map(r=>r.id));
 if([...workspaceSelected].some(id=>!valid.has(id))||workspaceStyleSourceId&&!valid.has(workspaceStyleSourceId)){
  workspaceSelected.clear();workspaceStyleSourceId=null;workspaceStyleScope='category';resetWorkspaceFields();resetWorkspaceCategoryStyle();loadStyle();
  tell('dkGroupStatus','Selected levels changed elsewhere. Review the current results before editing.');
 }
 nqButton.setAttribute('aria-pressed',String(browseTicker==='NQ'));spxButton.setAttribute('aria-pressed',String(browseTicker==='SPX'));
 catList.replaceChildren(...levelKinds.map(kind=>{const button=lwButton(null,kind,()=>activateWorkspaceCategory(kind));button.dataset.levelCategory=kind;button.setAttribute('aria-selected',String(kind===workspaceKind));const count=el('span',String(uniqueActive(all.filter(r=>r.kind===kind)).length),'dk-lw-count');button.append(count);return button;}));
 const history=store.levels.filter(r=>r.symbol===browseTicker&&r.kind===workspaceKind).sort((a,b)=>b.effectiveAt-a.effectiveAt||b.recordedAt-a.recordedAt);
 center.classList.toggle('dk-lw-searching',searching);
 centerTitle.textContent=searching?browseTicker+' — Search results ('+items.length+' '+(items.length===1?'level':'levels')+')':workspaceKind+' — '+(workspaceHistory?'History ('+history.length+')':'Current levels ('+items.length+')');
 centerTitle.setAttribute('aria-live','polite');histBtn.hidden=searching;histBtn.setAttribute('aria-pressed',String(workspaceHistory));histBtn.textContent=workspaceHistory?'Current levels':'History';groupTools.hidden=searching;
 const selected=items.filter(r=>workspaceSelected.has(r.id)),styleable=selected.filter(r=>!r.projectionDate);
 selectionBar.hidden=workspaceHistory||!selected.length;selectedCount.textContent=selected.length+' selected';deleteBtn.textContent='Delete ('+selected.length+')';bulkStyleBtn.disabled=!styleable.length||styleable.length!==selected.length;selectedScope.disabled=!styleable.length||styleable.length!==selected.length;
 clearBtn.disabled=!items.length||searching;exportBtn.disabled=!items.length||searching;exportInstrumentBtn.disabled=!all.length;
 const table=el('table'),head=el('thead'),hr=el('tr'),body=el('tbody'),first=el('th');
 if(!workspaceHistory){const check=el('input');check.type='checkbox';check.id='dkLWSelectAll';check.setAttribute('aria-label',searching?'Select all matching levels and AOIs':'Select all current levels');check.checked=!!items.length&&selected.length===items.length;check.indeterminate=selected.length>0&&selected.length<items.length;check.disabled=!items.length;check.onchange=()=>setWorkspaceSelection(check.checked?items.map(r=>r.id):[]);first.append(check);}
 hr.append(first,...[searching?'Category / label':'Label',searching?'Matched price':isZone(workspaceKind)?'Bounds':'Price','Date / time (ET)',''].map(v=>el('th',v)));head.append(hr);table.append(head,body);
 const list=workspaceHistory?history:searching?matches:items;
 function addRows(rows){for(const entry of rows){
  const r=searching?entry.row:entry;
  const tr=el('tr');tr.dataset.levelId=r.id;tr.dataset.selected=String(workspaceSelected.has(r.id)&&!workspaceHistory);
  if(searching)tr.dataset.bound=entry.bound||'Level';
  const selection=el('td'),label=el('td'),price=el('td',searching?entry.shown:r.low===r.high?String(r.low):String(r.low)+' – '+String(r.high)),date=el('td'),actions=el('td');
  if(!workspaceHistory){const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=workspaceSelected.has(r.id);checkbox.setAttribute('aria-label','Select '+r.label+(searching&&entry.bound?' whole AOI ('+entry.bound+')':''));checkbox.onchange=()=>{const next=new Set(workspaceSelected);if(checkbox.checked)next.add(r.id);else next.delete(r.id);setWorkspaceSelection(next);};selection.append(checkbox);}
  const sample=workspaceLevelSample(r);
  if(searching){label.append(sample,document.createTextNode(r.kind));if(r.label&&r.label!==r.kind)label.append(el('span',r.label+(r.projectionDate?' · Replay model':''),'dk-lw-search-kind'));const bound=el('span',entry.bound||'Level','dk-lw-search-bound');bound.title=entry.bound==='UB'?'Upper boundary':entry.bound==='LB'?'Lower boundary':'Individual level';price.append(bound);}
  else label.append(sample,document.createTextNode(r.label+(r.retired?' · removed':'')+(r.projectionDate?' · Replay model':'')));
  date.textContent=Number.isFinite(workspaceHistory?r.effectiveAt:r.recordedAt)?C.etInput(workspaceHistory?r.effectiveAt:r.recordedAt).replace('T',' '):'Unknown';
  if(!workspaceHistory&&!r.projectionDate)actions.append(lwButton(null,'Edit',()=>editWorkspaceRow(r)));
  tr.append(selection,label,price,date,actions);body.append(tr);
 }}
 let shown=0;const more=lwButton(null,'Load more history',()=>{addRows(list.slice(shown,shown+100));shown+=100;more.hidden=shown>=list.length;});
 if(workspaceHistory){addRows(list.slice(0,100));shown=100;more.hidden=shown>=list.length;}else{addRows(list);more.hidden=true;}
 const footer=el('p',searching?items.length+' unique levels / AOIs · '+matches.length+' price matches'+(matches.some(m=>m.bound)?' · AOI bounds share selection':''):items.length+' active · '+history.length+' historical version(s)','dk-lw-footer');oldList.replaceChildren(table,more,footer);
 if(!list.length)oldList.append(el('p',searching?'No matching prices.':workspaceHistory?'No historical versions.':'No current levels. Add one or paste a group using Bulk import.','dk-muted'));
 oldList.scrollTop=scrollTop;oldList.scrollLeft=scrollLeft;
 if(items.some(x=>!C.validMarketPrice(x.symbol,x.low)||!C.validMarketPrice(x.symbol,x.high)))tell('dkGroupStatus','Older levels contain inconsistent prices; originals retained.');
 updateWorkspaceEditor(selected.length);
}
function styleFor(symbol,kind){const styles=(store.styles||[]).filter(x=>['IH','IL'].includes(kind)?['IH','IL'].includes(x.kind):x.kind===kind).sort((a,b)=>a.recordedAt-b.recordedAt);return styles.filter(x=>x.symbol===symbol).at(-1)||styles.filter(x=>!x.symbol).at(-1)||{};}
function levelOpacity(kind,style={}){
 const zone=isZone(kind),value=zone?style.opacity:style.lineOpacity;
 if(kind==='Secret Sauce'&&style.secretSauceOpacityVersion!==19)return 0.4;
 return Number.isFinite(value)?Math.max(0,Math.min(1,value)):zone?0.2:kind==='Secret Sauce'?0.4:0.85;
}
function updateStyleSample(){
 const zone=isZone($('dkStyleKind').value),color=$('dkStyleColor').value,opacity=Number($('dkStyleOpacity').value)/100,w=Number($('dkStyleWidth').value)||1,pattern=$('dkStylePattern').value,box=$('dkStyleSample');
 $('dkStyleOpacityLabel').hidden=false;tell('dkStyleOpacityCaption',zone?'Box opacity (%)':'Line opacity (%)');$('dkStyleWidthLabel').hidden=zone;$('dkStylePatternLabel').hidden=zone;tell('dkOpacityValue',Math.round(opacity*100)+'%');
 const sample=el('div');sample.style.cssText=zone?'width:90%;height:32px;background:'+color+Math.round(opacity*255).toString(16).padStart(2,'0')+';border:1px solid '+color:'width:90%;border-top:'+w+'px '+(pattern==='1'?'dotted':pattern==='2'?'dashed':'solid')+' '+color+';opacity:'+opacity;box.replaceChildren(sample);
}
// Individual overrides are append-only. A batch copies a source's style, never level geometry.
function workspaceStyleValues(row){
 const k=row.kind,x=levelStyleFor(row);
 return {color:x.color||colors[k]||'#94a3b8',opacity:levelOpacity(k,x),width:Math.min(4,Math.max(1,x.width||1)),pattern:x.pattern??(k==='Personal S/R'?1:2),hidden:!!levelOverride(row).hidden};
}
function workspaceStylePatch(sourceKind,targetKind,values,touched,copyFull){
 const has=id=>copyFull||touched.has(id),patch={};
 if(has('dkStyleColor'))patch.color=values.color;
 if(has('dkStyleOpacity')){patch[isZone(targetKind)?'opacity':'lineOpacity']=values.opacity;if(targetKind==='Secret Sauce')patch.secretSauceOpacityVersion=19;}
 if(has('dkStyleHide'))patch.hidden=values.hidden;
 // Bounds are a property of the AOI, not its line style. Preserve line-only style
 // when copying from a box, and never put line-only settings on a box.
 if(!isZone(sourceKind)&&!isZone(targetKind)){
  if(has('dkStyleWidth'))patch.width=values.width;
  if(has('dkStylePattern'))patch.pattern=values.pattern;
 }
 return patch;
}
function workspaceStyleToken(rows,styles){
 const overrides=new Set(rows.map(workspaceIdentity)),categories=new Set();
 for(const r of rows)for(const kind of ['IH','IL'].includes(r.kind)?['IH','IL']:[r.kind]){
  categories.add(JSON.stringify([r.symbol,kind]));categories.add(JSON.stringify(['',kind]));
 }
 const relevant=styles.filter(e=>e.kind===overrideKind?overrides.has(JSON.stringify([e.symbol,e.levelKind,e.levelKey])):categories.has(JSON.stringify([e.symbol||'',e.kind])));
 return JSON.stringify(relevant.map(e=>[e.id,e.recordedAt,e.kind,e.symbol,e.levelKind,e.levelKey,e.color,e.opacity,e.lineOpacity,e.width,e.pattern,e.hidden,e.secretSauceOpacityVersion,e.patch]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
}
function workspaceStyleTargetIds(active,rows){return workspaceTargetRows(active,rows).map(r=>r.id).sort();}
function workspaceStyleCurrent(baseline,rows,source){
 if(!baseline||workspaceStyleScope!=='selected'||workspaceSelectionToken()!==baseline.selection||source?.id!==baseline.sourceId||JSON.stringify(rows.map(r=>r.id).sort())!==JSON.stringify(workspaceStyleRows))return false;
 if(rows.some(r=>r.projectionDate)||source.projectionDate)return false;
 const latest=historyStorage.read()||store,all=C.activeLevels(latest.levels||[],Date.now()),affected=[...rows,source];
 return JSON.stringify(workspaceStyleTargetIds(all,affected))===JSON.stringify(baseline.versionIds)&&workspaceStyleToken(affected,latest.styles||[])===baseline.styleToken;
}
function loadStyle(){
 const selected=selectedWorkspaceRows(),canSelect=selected.length>0&&selected.every(r=>!r.projectionDate);
 if(workspaceStyleScope==='selected'&&!canSelect)workspaceStyleScope='category';
 const individual=workspaceStyleScope==='selected',source=individual?(workspaceRows().find(r=>r.id===workspaceStyleSourceId&&!r.projectionDate)||selected[0]):null;
 workspaceStyleSourceId=source?.id||null;workspaceStyleTouched=new Set();workspaceStyleRows=individual?selected.map(r=>r.id).sort():[];
 const categoryAllowed=!selected.length&&!workspaceSearchActive();
 $('dkStyleSymbol').disabled=individual||!categoryAllowed;$('dkStyleKind').disabled=individual||!categoryAllowed;
 if(individual){$('dkStyleSymbol').value=source.symbol;$('dkStyleKind').value=source.kind==='IL'?'IH':source.kind;}
 const symbol=$('dkStyleSymbol').value,k=individual?source.kind:$('dkStyleKind').value,x=individual?workspaceStyleValues(source):styleFor(symbol,k);
 const values=individual?x:{color:x.color||colors[k]||'#94a3b8',opacity:levelOpacity(k,x),width:x.width||1,pattern:x.pattern??(k==='Personal S/R'?1:2),hidden:!!x.hidden};
 const affected=individual?[...selected,source]:[];
 workspaceStyleBaseline={symbol,kind:k,sourceId:source?.id,values,selection:workspaceSelectionToken(),versionIds:individual?workspaceStyleTargetIds(activeNow(),affected):[],styleToken:individual?workspaceStyleToken(affected,store.styles||[]):''};
 $('dkStyleColor').value=values.color;$('dkStyleOpacity').value=String(Math.round(values.opacity*100));$('dkStyleWidth').value=String(values.width);$('dkStylePattern').value=String(values.pattern===3?2:values.pattern);
 $('dkStyleHide').checked=values.hidden;
 $('dkStyleHide').parentElement.lastChild.textContent=individual?' Hide selected levels':' Hide category';
 categoryScope.setAttribute('aria-pressed',String(!individual));categoryScope.disabled=!categoryAllowed;selectedScope.setAttribute('aria-pressed',String(individual));selectedScope.disabled=!canSelect;
 const multi=individual&&selected.length>1,mixed=multi&&selected.some(r=>isZone(r.kind)!==isZone(k));
 styleHelp.textContent=multi?'Style source: '+source.label+' · '+source.kind+'. Apply this style to '+selected.length+' checked levels / AOIs.'+(selected.some(r=>r.id===source.id)?'':' Source itself is not selected.')+(mixed?' Color and opacity transfer across types; line thickness and pattern copy only between lines.':'')+' Prices, labels and category defaults stay unchanged.':individual?'Changes apply only to this level or AOI. Category visibility still applies.':categoryAllowed?'Category defaults. IH / IL retain shared category styling.':'Select saved levels to edit style, or clear the selection and search to change category defaults.';
 $('dkStyleSave').textContent=individual?'Apply to '+selected.length+' selected':'Save chart style';$('dkStyleSave').disabled=!individual&&!categoryAllowed;
 updateStyleSample();
}
$('dkStyleSymbol').onchange=loadStyle;$('dkStyleKind').onchange=loadStyle;
for(const id of ['dkStyleColor','dkStyleOpacity','dkStyleWidth','dkStylePattern','dkStyleHide'])$(id).addEventListener('input',()=>{workspaceStyleTouched.add(id);updateStyleSample();});
$('dkStyleSave').onclick=async()=>{
 if(workspaceActionPending)return;
 const individual=workspaceStyleScope==='selected',symbol=$('dkStyleSymbol').value,kind=individual?workspaceStyleBaseline?.kind:$('dkStyleKind').value,opacity=Number($('dkStyleOpacity').value)/100;
 const inputValues={color:$('dkStyleColor').value,opacity,width:Number($('dkStyleWidth').value),pattern:Number($('dkStylePattern').value),hidden:$('dkStyleHide').checked};
 if(individual){
  const rows=selectedWorkspaceRows(),source=workspaceRows().find(r=>r.id===workspaceStyleSourceId),baseline=workspaceStyleBaseline,touched=new Set(workspaceStyleTouched),multi=rows.length>1;
  if(!rows.length||!source||!workspaceStyleCurrent(baseline,rows,source))return tell('dkStyleStatus','Selection or style changed. Select current levels again before applying.');
  if(!multi&&!touched.size)return tell('dkStyleStatus','Change a style field first.');
  const values={...baseline.values};
  for(const [id,key] of [['dkStyleColor','color'],['dkStyleOpacity','opacity'],['dkStyleWidth','width'],['dkStylePattern','pattern'],['dkStyleHide','hidden']])if(touched.has(id))values[key]=inputValues[key];
  const patches=rows.map(r=>({row:r,patch:workspaceStylePatch(kind,r.kind,values,touched,multi)})).filter(x=>Object.keys(x.patch).length);
  if(!patches.length)return tell('dkStyleStatus','Change a compatible style field first.');
  workspaceActionPending=true;
  try{
   if(multi){
    const mixed=rows.some(r=>isZone(r.kind)!==isZone(kind)),summary='Copy '+source.label+' ('+kind+') style to '+rows.length+' selected '+browseTicker+' levels / AOIs: '+values.color+', '+Math.round(values.opacity*100)+'% opacity'+(isZone(kind)?'':', width '+values.width+', '+(['solid','dotted','dashed','dashed'][values.pattern]||'line pattern'))+(values.hidden?', hidden':', visible where category allows')+'.'+(mixed?' Only compatible style properties transfer between lines and AOIs.':'')+' Prices, bounds, labels and category defaults will not change.';
    if(!await confirmWorkspaceAction('Apply style to '+rows.length+' selected levels?',summary,'Apply style'))return;
   }
   const currentRows=selectedWorkspaceRows(),currentSource=workspaceRows().find(r=>r.id===workspaceStyleSourceId);
   if(baseline!==workspaceStyleBaseline||!workspaceStyleCurrent(baseline,currentRows,currentSource))return tell('dkStyleStatus','Selection or style changed while confirming. Review and try again.');
   const now=Date.now(),events=patches.map(({row:r,patch})=>({id:uid(),kind:overrideKind,symbol:r.symbol,levelKind:r.kind,levelKey:levelStyleKey(r),patch,recordedAt:now}));
   if(persist({...store,styles:[...(store.styles||[]),...events]})){
    if(!rows.some(r=>r.id===source.id))workspaceStyleSourceId=null;
    refreshLevels();loadStyle();tell('dkStyleStatus','Saved individual styles for '+patches.length+' selected level(s).');if(!panels.replay.hidden)refreshReplayOverlays();
   }
  }catch(e){tell('dkStyleStatus','Style not applied: '+e.message);}finally{workspaceActionPending=false;}
 }else{
  if(selectedWorkspaceRows().length||workspaceSearchActive())return tell('dkStyleStatus','Clear selection and search to change category defaults.');
  const previous=styleFor(symbol,kind),r={...previous,id:uid(),symbol,kind,color:inputValues.color,...(isZone(kind)?{opacity}:{lineOpacity:opacity}),...(kind==='Secret Sauce'?{secretSauceOpacityVersion:19}:{}),width:inputValues.width,pattern:inputValues.pattern,hidden:inputValues.hidden,recordedAt:Date.now()};
  if(persist({...store,styles:[...(store.styles||[]),r]})){refreshLevels();tell('dkStyleStatus','Saved category style. Replay uses these styles.');if(symbol==='NQ'&&kind==='Secret Sauce'){ssOpacityPreview=null;syncSSControls();}if(!panels.replay.hidden)refreshReplayOverlays();}
 }
};
panels.replay.innerHTML="<section id=\"dkReplayWorkspace\" class=\"dk-card\"><div id=\"dkReplaySticky\"><div class=\"dk-replay-selectors\"><label>Replay date (ET)<input id=\"dkReplayDay\" type=\"date\"></label><label>Trade to replay<select id=\"dkReplayPick\"></select></label></div><div hidden><select id=\"dkOverlayMode\"><option value=\"current\" selected>Latest saved levels</option><option value=\"historical\">Known at replay time</option></select><select id=\"dkOverlayScope\"><option value=\"all\" selected>All</option><option value=\"persistent\">Persistent</option><option value=\"trade\">Trade-specific</option><option value=\"none\">None</option></select></div><div class=\"dk-replay-info\"><span id=\"dkMarketStatus\">NQ / SPX: no data selected</span><span id=\"dkReplayStatus\" role=\"status\"></span></div><span id=\"dkOverlayStatus\" hidden></span><span id=\"dkReplayImports\" hidden></span><span id=\"dkReplayTradeInfo\" hidden></span></div><div id=\"dkChart\" class=\"dk-chart\" aria-label=\"Independent NQ and SPX replay charts\"></div><div id=\"dkReplayBottom\"><div id=\"dkReplayToolbar\" role=\"group\" aria-label=\"Replay controls\"><div class=\"dk-transport-row\"><button type=\"button\" id=\"dkPrev\" title=\"Previous candle\" aria-label=\"Previous candle\" ><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 5v14M19 5l-11 7 11 7z\"/></svg></button><button type=\"button\" id=\"dkPlay\" title=\"Play replay\" aria-label=\"Play replay\" aria-pressed=\"false\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M8 5v14l12-7z\" fill=\"currentColor\" stroke=\"none\"/></svg></button><button type=\"button\" id=\"dkPause\" title=\"Pause replay\" aria-label=\"Pause replay\" disabled><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M8 5v14M16 5v14\" stroke-width=\"4\"/></svg></button><button type=\"button\" id=\"dkNext\" title=\"Next candle\" aria-label=\"Next candle\" ><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m7 5 11 7-11 7zM20 5v14\"/></svg></button></div><div class=\"dk-transport-row dk-jump-row\"><button type=\"button\" id=\"dkAtEntry\" title=\"Restart replay at entry\" aria-label=\"Restart replay at entry\" ><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 8a9 9 0 1 1 0 8M3 3v5h5\"/><path d=\"M10 8v8l7-4z\" fill=\"currentColor\" stroke=\"none\"/></svg></button><button type=\"button\" id=\"dkAtExit\" title=\"Go to last exit\" aria-label=\"Go to last exit\" ><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M11 4H4v16h7M11 12h10m-5-5 5 5-5 5\"/></svg></button><button type=\"button\" id=\"dkReveal\" aria-label=\"Full session\" title=\"Full session\">Full session</button></div></div></div></section><details id=\"dkORPanel\" class=\"dk-card\"><summary>Secret Sauce · opening-range projections (test)</summary><p class=\"dk-muted\">Uses the selected replay date and NQ source. First 10 complete minutes, 9:30–9:40 ET. Pink dotted lines start at 9:40. Reconstructed target grid, not the original indicator.</p><div class=\"dk-actions\"><button type=\"button\" id=\"dkORRead\">Read from candles</button><button type=\"button\" id=\"dkORPreview\" disabled>Preview</button><button type=\"button\" id=\"dkORSave\" class=\"dk-primary\" disabled>Save day’s projections</button></div><p id=\"dkORStatus\" class=\"dk-status\" role=\"status\"></p></details><details class=\"dk-card\"><summary>Replay information &amp; exports</summary><p class=\"dk-chart-note\">All charts share the replay clock but their time and price viewports are independent. Replay advances one completed 1m candle at a time. Higher-timeframe candles develop from the revealed contiguous 1m candles; missing prefixes or gaps remain unknown. First/last export-edge candles are withheld until validated by overlapping data. Green entry and red exit markers; TP/Stop labels indicate favorable/adverse futures price movement, not verified order type. Latest level drawings may postdate the trade; choose Known at replay time for contemporaneous drawings. Actual premium fills are shown on the matching option chart. Underlying/index charts use timestamp-only markers on the containing candles; no exact underlying execution price is inferred. Chart engine: <a href=\"https://www.tradingview.com/\" target=\"_blank\" rel=\"noopener\">TradingView Lightweight Charts™</a>.</p><details><summary>Advanced review exports (optional)</summary><p class=\"dk-muted\">Blind evidence contains candles before the decision, without subsequent outcome or your subjective notes. Candle export saves the loaded source prices. For normal reviews use Export Daily Review in Settings.</p><div class=\"dk-actions\"><button id=\"dkBlind\">Export pre-entry evidence only</button><button id=\"dkExportCandles\">Export selected candles</button></div></details></details><details id=\"dkCandleImport\" class=\"dk-card\"><summary id=\"dkCandleImportSummary\">Market data uploads</summary><p class=\"dk-muted\">Upload original TradingView CSVs. Timeframe is inferred from candle timestamps; recognized source symbols come from the original filename or CSV symbol metadata. A 1m source builds complete higher-timeframe candles automatically.</p><div class=\"dk-form\"><label>NQ CSV<input id=\"dkNqFile\" type=\"file\" accept=\".csv,text/csv\"><span id=\"dkNqUploadStatus\" class=\"dk-import-status\">No NQ data selected.</span></label><label>SPX CSV<input id=\"dkSpxFile\" type=\"file\" accept=\".csv,text/csv\"><span id=\"dkSpxUploadStatus\" class=\"dk-import-status\">No SPX data selected.</span></label></div><div hidden><select id=\"dkNqPick\"></select><select id=\"dkSpxPick\"></select></div><p id=\"dkDataStatus\" class=\"dk-status\"></p><div hidden><details><summary>Manual correction / underlying markers (optional)</summary><div class=\"dk-form\"><label>Entry time (ET, manual)<input id=\"dkEntryTime\" type=\"datetime-local\" step=\"1\"></label><label>NQ underlying entry price (manual)<input id=\"dkEntryPx\" type=\"number\" step=\"any\" inputmode=\"decimal\"></label><label class=\"dk-wide\">Manual exits — one per line (ET time, NQ price, optional qty)<textarea id=\"dkExits\" rows=\"3\" placeholder=\"2026-12-04T11:34:10,27068.75,1\"></textarea></label></div><div class=\"dk-actions\"><button id=\"dkSaveFills\">Save manual fills</button></div></details></div></details>";

 // Outcome-free replay thesis, display preferences and independent review import.
 layout.textContent+='#dkReplaySticky .dk-replay-selectors{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:flex-start;gap:6px 10px;width:100%;min-width:0}#dkReplaySticky .dk-replay-selectors label{flex:0 1 auto;min-width:0;width:auto;max-width:100%}#dkReplaySticky .dk-replay-selectors label:first-child{width:136px;max-width:46%}#dkReplaySticky .dk-replay-selectors label:nth-child(2){width:232px;max-width:calc(54% - 10px)}#dkReplaySticky #dkReplayDay,#dkReplaySticky #dkReplayPick{width:100%;min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#dkReplaySticky #dkReplayDay{display:block;-webkit-appearance:none;appearance:none}#dkReplaySticky #dkReplayPick{padding-right:18px}#dkTradeThesis{margin-top:5px;padding:5px 7px;border:1px solid #382a4c;border-radius:9px;background:#17121f;min-width:0}#dkTradeThesis[hidden]{display:none!important}.dk-thesis-title{display:flex;gap:6px;align-items:center;justify-content:space-between;min-width:0}.dk-thesis-title strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}.dk-thesis-title button,#dkReplaySticky #dkSSQuick{flex:0 0 auto;min-height:27px!important;padding:2px 7px!important;font-size:11px!important;border-radius:7px}.dk-thesis-flow{display:flex;gap:4px;align-items:center;overflow-x:auto;scrollbar-width:none;margin:4px 0;min-width:0;overscroll-behavior-x:contain}.dk-thesis-flow::-webkit-scrollbar{display:none}.dk-thesis-chip{flex:0 0 auto;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;border:1px solid #443457;border-radius:5px;padding:3px 5px;color:#e9defc;background:#211a2e}.dk-thesis-arrow{color:#a78bfa;flex:none;font-size:11px}.dk-thesis-facts,.dk-thesis-summary{font-size:10px;color:#c4b8d4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:3px 0}.dk-thesis-details{font-size:11px;max-height:128px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}.dk-thesis-details summary{padding:2px 0!important}.dk-thesis-details p{margin:3px 0}#dkSSControls{display:flex;align-items:center;gap:5px;font-size:11px;color:#c4b8d4}#dkSSControls input{width:95px!important;min-height:24px!important;padding:0!important}@media(max-width:420px){#dkReplaySticky .dk-replay-selectors{gap:5px}#dkReplaySticky .dk-replay-selectors label:first-child{width:126px;max-width:40%}#dkReplaySticky .dk-replay-selectors label:nth-child(2){width:186px;max-width:calc(60% - 60px)}#dkReplaySticky #dkReplayDay,#dkReplaySticky #dkReplayPick{font-size:12px;padding:4px 5px;min-height:40px}.dk-thesis-chip{max-width:135px}}@media(max-width:265px){#dkReplaySticky .dk-replay-selectors label:first-child,#dkReplaySticky .dk-replay-selectors label:nth-child(2){max-width:100%}}@media(pointer:fine) and (min-width:900px){html.dk-replay-active{scroll-snap-type:y mandatory}#dkReplayWorkspace{scroll-snap-stop:always}#dkReplay .dk-card{scroll-snap-align:start}}';
 // Saved market context belongs beside the replay selector, not inside the trade-idea strip.
 const replaySelectorRow=$('dkReplaySticky').querySelector('.dk-replay-selectors');
 const aiReturnButton=el('button','← Back to AI corrections');aiReturnButton.id='dkAIReviewReturn';aiReturnButton.type='button';aiReturnButton.hidden=true;replaySelectorRow.before(aiReturnButton);
 aiReturnButton.onclick=()=>{const target=aiReviewReturn;if(!target||!aiPreview||target.day!==aiPreviewDay||target.day!==$('dkJournalDay').value){clearAIReviewReturn();return;}if(!show('dailyJournal'))return;clearAIReviewReturn();if(target.card.isConnected&&!panels.dailyJournal.hidden){target.card.scrollIntoView({block:'center'});target.replay.focus({preventScroll:true});}};
 const replayMarketState=el('div',undefined,'dk-replay-state');replayMarketState.id='dkReplayMarketState';replayMarketState.setAttribute('role','group');replayMarketState.setAttribute('aria-label','Saved market state at trade decision');
 const replayStateFields=['HTF','Regime','Leg','Lean','Pressure'];
 const replayStateCells=new Map();
 for(const name of replayStateFields){const cell=el('div',undefined,'dk-replay-state-cell'),label=el('small',name),value=el('strong','—','dk-state-neutral');cell.dataset.tone='neutral';cell.append(label,value);replayMarketState.append(cell);replayStateCells.set(name,{cell,value});}
 replaySelectorRow.append(replayMarketState);
 const replayReviewLabel=el('label','Review view','dk-ai-replay-label'),replayReviewMode=el('select'),replayReviewStatus=el('span',undefined,'dk-ai-replay-status');
 replayReviewMode.id='dkAIReplayMode';replayReviewMode.setAttribute('aria-label','Replay classification view');replayReviewStatus.id='dkAIReplayModeStatus';replayReviewMode.setAttribute('aria-describedby',replayReviewStatus.id);
 for(const [value,label] of [['mine','My assessment'],['original','Original'],['reviewed','AI reviewed'],['compare','Compare']]){const o=el('option',label);o.value=value;replayReviewMode.append(o);}
 replayReviewLabel.append(replayReviewMode,replayReviewStatus);replaySelectorRow.insertBefore(replayReviewLabel,replayMarketState);
 replayReviewMode.onchange=()=>{thesisRenderKey='';renderTradeThesis(selectedRecord());};
 layout.textContent+='#dkAIReviewImport .dk-record{margin:8px 0;overflow-wrap:anywhere}#dkAIReviewImport select{max-width:100%}#dkAIReviewImport .dk-actions{flex-wrap:wrap}#dkReplaySticky .dk-ai-replay-label{position:relative;width:100%;max-width:none;min-width:0}#dkReplaySticky #dkAIReplayMode{display:block;width:100%;min-width:0;max-width:100%;box-sizing:border-box;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;padding-right:14px}#dkReplaySticky .dk-ai-replay-status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}#dkReplayMarketState[data-compare=true] strong{white-space:normal;overflow-wrap:anywhere}#dkReplayMarketState .dk-replay-state-cell[data-ai-corrected=true] strong,#dkTradeThesis .dk-idea-node[data-ai-corrected=true] .dk-idea-val,#dkTradeThesis .dk-ai-corrected-text{color:#c4a0ff!important}#dkReplayMarketState .dk-replay-state-cell[data-ai-conflict=true] strong{color:#fde68a!important}';
 function renderReplayMarketState(thesis,r){
  const mode=replayReviewMode.value,ai=mode==='reviewed'||mode==='compare',compare=mode==='compare',review=r?R.aiSummary(r):null,corrected=mode==='mine'?correctedMarketState(r):null,states=new Map((corrected?R.retrospectiveStateRows(corrected.state):thesis?.states||[]).map(x=>[x.label,x.value]));
  const recalled=corrected||thesis?.retrospectiveMarketState;replayMarketState.dataset.retrospective=String(!ai&&!!recalled);replayMarketState.dataset.corrected=String(!!corrected);replayMarketState.dataset.ai=String(ai&&!compare);replayMarketState.dataset.compare=String(compare);replayMarketState.setAttribute('aria-label',ai?'AI reviewed trade classification — retrospective, chart timeline unchanged':corrected?'Corrected market state — retrospective, original evidence retained':recalled?'Recalled market state — retrospective, not original pre-entry evidence':'Saved market state at trade decision');
  const count=Object.keys(review?.reviewed||{}).length;replayReviewStatus.textContent=ai?(count?count+' approved fields · retrospective; unreviewed fields remain original':'No approved review · original only')+(review?.conflicts.length?' · unresolved conflict':''):'Chart and original timeline unchanged'+(corrected?' · saved user correction':'');replayReviewMode.title=replayReviewStatus.textContent+' · Chart timeline unchanged';
  for(const [name,{cell,value}] of replayStateCells){
   const original=states.get(name),field={HTF:'htf',Regime:'regime',Leg:'leg',Lean:'lean',Pressure:'pressure'}[name],has=ai&&review&&Object.hasOwn(review.reviewed,field),conflict=ai&&review?.conflicts.includes(field),v=conflict?null:has?review.reviewed[field]:original,present=v!=null&&String(v).trim()!=='',display=present?stateLabel(v):'—',base=original!=null?stateLabel(original):'—';
   value.textContent=conflict?'Conflict':compare&&has?base+' → '+display:display;value.className=present?tone(v):'dk-state-neutral';cell.dataset.tone=present?marketStateTone(v):'neutral';cell.dataset.aiCorrected=String(!!has&&!conflict);cell.dataset.aiConflict=String(!!conflict);
   cell.title=name+': '+(conflict?'Unresolved review conflict':has?'AI reviewed '+display+'; original '+base:display+' · original / user assessment')+(recalled&&!ai?' · recalled after trade':'');
  }
 }
 layout.textContent+=`
 #dkReplaySticky .dk-replay-selectors{display:grid;grid-template-columns:minmax(104px,136px) minmax(120px,232px) minmax(106px,132px) minmax(0,1fr);align-items:end;gap:6px 9px}
 #dkReplaySticky .dk-replay-selectors label:first-child,#dkReplaySticky .dk-replay-selectors label:nth-child(2){width:100%;max-width:none;min-width:0}
 #dkReplayMarketState{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;min-width:0;align-self:end}
 #dkReplayMarketState .dk-replay-state-cell{min-width:0;min-height:39px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:4px 3px;border-radius:8px;background:#1d1728;border:1px solid #443457;text-align:center}
 #dkReplayMarketState[data-retrospective=true]{border-bottom:1px solid #fbbf24;padding-bottom:2px}#dkReplayMarketState[data-retrospective=true]::before{content:'RECALLED STATE · HINDSIGHT';grid-column:1/-1;font-size:9px;font-weight:700;color:#fcd34d;line-height:1.1}
 #dkReplayMarketState[data-corrected=true]::before{content:'CORRECTED STATE · HINDSIGHT'}
 #dkReplayMarketState small{font-size:10px;font-weight:650;color:#afa0bf;line-height:1.1}
 #dkReplayMarketState strong{font-size:12px;line-height:1.2;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
 #dkReplayMarketState .dk-replay-state-cell[data-tone=good]{background:#102a23;border-color:#286c4d}
 #dkReplayMarketState .dk-replay-state-cell[data-tone=bad]{background:#301a23;border-color:#834352}
 #dkReplayMarketState .dk-replay-state-cell[data-tone=amber]{background:#2b2116;border-color:#765523}
 #dkReplayBottom .dk-jump-row #dkSSQuick{font-size:11px;white-space:nowrap;min-width:0;padding:4px 7px}
 @media(max-width:960px){
  #dkReplaySticky .dk-replay-selectors{grid-template-columns:minmax(0,.9fr) minmax(0,1.25fr) minmax(0,.85fr);gap:5px}
  #dkReplaySticky .dk-replay-selectors label{font-size:11px}
  #dkReplaySticky #dkAIReplayMode{font-size:12px;padding:4px 5px;min-height:40px}
  #dkReplaySticky #dkReplayDay,#dkReplaySticky #dkReplayPick{min-width:0}
  #dkReplayMarketState{grid-column:1/-1}
  #dkReplayMarketState .dk-replay-state-cell{min-height:34px;padding:3px 2px}
  #dkReplayMarketState small{font-size:9px}
  #dkReplayMarketState strong{font-size:11px}
 }
 @media(max-width:480px){
  #dkReplayBottom #dkReplayToolbar{flex-wrap:wrap;gap:3px}
  #dkReplayBottom .dk-jump-row{border-left:0;padding-left:0}
  #dkReplayBottom .dk-jump-row #dkSSQuick{font-size:10px;padding:3px 5px}
 }
 `;
 const thesisBox=el('div');thesisBox.id='dkTradeThesis';thesisBox.hidden=true;replaySelectorRow.after(thesisBox);
 let thesisCollapsed=false,thesisRenderKey='';
 
 layout.textContent+="#dkReplaySticky{touch-action:auto}#dkTradeThesis{width:100%;box-sizing:border-box;margin:4px 0 0;padding:4px;border:1px solid #41334f;border-radius:10px;background:#15111c;overflow:hidden}#dkTradeThesis .dk-idea-strip{display:flex;align-items:stretch;gap:5px;min-width:0;max-width:100%}#dkTradeThesis .dk-idea-lane{display:flex;align-items:stretch;flex:1 1 0;min-width:0;gap:4px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:thin;scrollbar-color:#5c4877 transparent;scroll-snap-type:x proximity;touch-action:pan-x;-webkit-overflow-scrolling:touch;padding:0 0 2px}#dkTradeThesis .dk-idea-node{display:flex;flex:1 0 auto;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;min-width:61px;padding:6px 9px;background:#20192c;border:1px solid #443654;border-radius:8px;scroll-snap-align:start;line-height:1.12;white-space:nowrap;color:#f1eafc}#dkTradeThesis .dk-idea-node .dk-idea-cap{display:flex;gap:4px;align-items:center;font-size:10px;font-weight:700;letter-spacing:.025em;color:#bcaed1}#dkTradeThesis .dk-idea-node .dk-idea-val{font-size:13px;font-weight:800;letter-spacing:-.012em;color:#f4eeff;white-space:nowrap}#dkTradeThesis .dk-idea-node .dk-choice-glyph{font-size:15px;line-height:1;display:inline-flex;align-items:center}#dkTradeThesis .dk-idea-node .dk-choice-glyph svg{height:15px;width:19px}#dkTradeThesis .dk-idea-node[data-tone=good]{background:#102a23;border-color:#286c4d}#dkTradeThesis .dk-idea-node[data-tone=good] .dk-idea-val{color:#86efac}#dkTradeThesis .dk-idea-node[data-tone=bad]{background:#301a23;border-color:#834352}#dkTradeThesis .dk-idea-node[data-tone=bad] .dk-idea-val{color:#fda4af}#dkTradeThesis .dk-idea-node[data-tone=amber]{border-color:#765523;background:#2b2116}#dkTradeThesis .dk-idea-node[data-tone=amber] .dk-idea-val{color:#fde68a}#dkTradeThesis .dk-idea-node[data-tone=blue] .dk-idea-val{color:#7dd3fc}#dkTradeThesis .dk-idea-node.dk-idea-hero{border-width:1.5px;min-width:118px;padding:6px 10px;flex:1 0 auto}#dkTradeThesis .dk-idea-hero .dk-idea-val{font-size:15px}#dkTradeThesis .dk-idea-chevron{display:flex;align-items:center;color:#9b83bc;font-size:18px;font-weight:700;flex:0 0 auto}#dkTradeThesis .dk-idea-actions{display:flex;flex:0 0 34px;flex-direction:column;gap:3px;justify-content:center;align-items:stretch}#dkTradeThesis .dk-idea-actions button{font-size:15px;min-height:25px!important;padding:2px 4px!important;border-radius:6px;line-height:1}#dkTradeThesis .dk-idea-collapsed{min-height:32px;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:1px 5px;font-size:13px;font-weight:800}#dkTradeThesis .dk-idea-collapsed button{min-height:28px!important;padding:3px 8px!important;font-size:11px}#dkIdeaDialog .dk-idea-details-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:8px 0}#dkIdeaDialog .dk-idea-details-grid div{padding:6px 8px;background:#211a2e;border-radius:7px;overflow-wrap:anywhere}#dkIdeaDialog .dk-idea-details-grid small{display:block;color:#bcaed1}#dkIdeaDialog p{white-space:pre-wrap;overflow-wrap:anywhere} @media(max-width:480px){#dkTradeThesis .dk-idea-node{padding:5px 7px;min-width:53px}#dkTradeThesis .dk-idea-hero{padding:5px 8px;min-width:104px}#dkTradeThesis .dk-idea-node .dk-idea-val{font-size:13px}#dkTradeThesis .dk-idea-hero .dk-idea-val{font-size:15px}#dkTradeThesis .dk-idea-lane{gap:3px}#dkTradeThesis .dk-idea-chevron{font-size:15px}#dkTradeThesis .dk-idea-actions{flex-basis:30px}}";
 const ideaDialog=el('dialog',undefined,'dk-modal');ideaDialog.id='dkIdeaDialog';ideaDialog.setAttribute('aria-label','Original trade idea and evidence');panels.replay.append(ideaDialog);
 function canCloseIdeaDialog(){const field=ideaDialog.querySelector('textarea[data-dk-review-record]');if(field&&window.DKTradeLabDictation?.isBusy(field)){tell('dkReplayReviewStatus','Stop recording and finish transcription before closing.');return false;}return flushReviewTextBuffers(ideaDialog);}
 ideaDialog.addEventListener('cancel',event=>{if(!canCloseIdeaDialog())event.preventDefault();});
 ideaDialog.addEventListener('close',()=>flushReviewTextBuffers(ideaDialog));
 function renderTradeThesis(r){
  const t=r?R.thesis(r):null;renderReplayMarketState(t,r);
  if(!r){thesisBox.hidden=true;thesisRenderKey='';if(ideaDialog.open)ideaDialog.close();return;}
  const originalFields=t.originalFields||{},review=R.aiSummary(r),mode=replayReviewMode.value,aiMode=['reviewed','compare'].includes(mode),compare=mode==='compare',f={...originalFields};
  if(aiMode)for(const k of Object.keys(R.aiChoices))if(!Object.hasOwn(R.retrospectiveStateChoices,k)){if(review.conflicts.includes(k))f[k]=null;else if(Object.hasOwn(review.reviewed,k))f[k]=review.reviewed[k];}
  if(aiMode&&(Object.hasOwn(review.reviewed,'spx')||review.conflicts.includes('spx')))f.spxSelections=Array.isArray(f.spx)?f.spx:[];
  const reviews=(r.notes||[]).filter(n=>n.kind==='independent_review'&&n.review),key=JSON.stringify([r.id,t,r.fields?.notes,r.notes,thesisCollapsed,mode]);
  if(key===thesisRenderKey)return;thesisRenderKey=key;thesisBox.hidden=false;
  const basis=({frozen_before_reported_entry:'Frozen before entry',frozen_plan_fill_unverified:'Frozen · fill time unknown',recorded_before_reported_entry:'Recorded before entry',at_submission_unverified:'Submission · timing unverified',at_opportunity_decision:'At opportunity decision',retrospective_or_late:'Retrospective / late · not pre-entry',no_journal:'No original journal'})[t.basis]||t.basis;
  const brief=({frozen_before_reported_entry:'Frozen',frozen_plan_fill_unverified:'Unverified fill',recorded_before_reported_entry:'Pre-entry',at_submission_unverified:'Unverified',at_opportunity_decision:'Decision',retrospective_or_late:'LATE',no_journal:'NO NOTES'})[t.basis]||'';
  const label=r.reconciledLabel||r.fields?.label||'Trade',dir=t.direction||'Direction unknown',originalStrategy=t.title||'Not recorded',reviewStrategy=review.conflicts.includes('thesis')?'Review conflict':Object.hasOwn(review.reviewed,'thesis')?(review.reviewed.thesis||'Unknown'):originalStrategy,thesisConflict=aiMode&&review.conflicts.includes('thesis'),thesisAI=aiMode&&!thesisConflict&&Object.hasOwn(review.reviewed,'thesis'),strategy=aiMode?(compare&&(thesisAI||thesisConflict)?originalStrategy+' → '+reviewStrategy:reviewStrategy):originalStrategy,heroTone=dir==='Long'?'good':dir==='Short'?'bad':'neutral';
  if(thesisCollapsed){const strip=el('div',undefined,'dk-idea-collapsed'),expand=el('button','Show idea');expand.type='button';expand.onclick=()=>{thesisCollapsed=false;renderTradeThesis(selectedRecord());};const summary=el('span',label+' · '+dir+' · '),strategyText=el('span',strategy,thesisAI?'dk-ai-corrected-text':thesisConflict?'dk-state-amber':'');if(thesisAI)strategyText.title='Approved AI review · retrospective';summary.append(strategyText);strip.append(summary,expand);thesisBox.replaceChildren(strip);return;}
  const strip=el('div',undefined,'dk-idea-strip'),lane=el('div',undefined,'dk-idea-lane'),actions=el('div',undefined,'dk-idea-actions');
  lane.setAttribute('role','group');lane.setAttribute('aria-label','Trade idea. Swipe horizontally to see every step.');lane.tabIndex=0;
  function node(caption,value,opts={}){
   const card=el('div',undefined,'dk-idea-node'+(opts.hero?' dk-idea-hero':''));card.dataset.tone=opts.tone||'neutral';if(opts.aiCorrected)card.dataset.aiCorrected='true';card.title=caption+': '+(opts.full||value||'Not recorded')+(opts.aiCorrected?' · Approved AI review (retrospective)':'');
   const cap=el('span',undefined,'dk-idea-cap');if(opts.icon||opts.glyph)cap.append(captureGlyph(opts.glyph||'',opts.icon||''));cap.append(el('span',caption));
   card.append(cap,el('strong',value||'—','dk-idea-val'));if(lane.children.length){const arrow=el('span','›','dk-idea-chevron');arrow.setAttribute('aria-hidden','true');lane.append(arrow);}lane.append(card);
  }
  const inferred=t.strategyBasis?.startsWith('inferred'),timingMark=brief==='LATE'?'LATE':brief==='NO NOTES'?'NO NOTES':brief==='Unverified'||brief==='Unverified fill'?'?':null,head=[label,dir.toUpperCase(),timingMark,inferred?'≈':null].filter(Boolean).join(' · ');
  node(head,strategy,{hero:true,tone:thesisConflict?'amber':heroTone,aiCorrected:thesisAI,icon:dir==='Long'?'↑':dir==='Short'?'↓':'◇',full:strategy+' | '+basis+(inferred?' | Inferred strategy':'')});
  if(t.basis!=='no_journal'){
   const stateSymbols={Bullish:'↑',Bearish:'↓','Trend ↑':'↑','Trend ↓':'↓',Up:'↑',Down:'↓',Long:'↑',Short:'↓',Neutral:'↔',Range:'↔',Rotational:'↔',Transition:'⇄'};
   const stateTone=marketStateTone;
   const stateNode=state=>{const name=state.label,value=state.value;node(name,value,{icon:stateSymbols[value]||(value==='NO TRADE'?'×':'·'),tone:value==='NO TRADE'?'bad':stateTone(value)});};
    const tags=R.reviewTags(r);if(tags.length){const mismatches=tags.filter(x=>x.status==='disagreement'),text=mismatches.length?[...new Set(mismatches.map(x=>x.tag==='thesis_mismatch'?'Thesis':x.tag==='market_state_mismatch'?'State':x.dimension))].join(' / ')+' mismatch':'Ambiguous / insufficient';node('Independent review',text,{icon:'!',tone:mismatches.length?'amber':'neutral',full:tags.map(x=>x.dimension+': '+x.status+' — '+x.explanation).join('\n')});}
   const options=(field,caption,value)=>{const [icon,,tone]=captureIcons[field]?.[value]||['·',value,'neutral'];const corrected=aiMode&&Object.hasOwn(review.reviewed,field),conflict=aiMode&&review.conflicts.includes(field);const shown=conflict?'Review conflict':corrected?(compare?aiValue(originalFields[field])+' → '+aiValue(value):aiValue(value)):value;node(caption,shown,{icon,glyph:field==='location'?value:undefined,tone:conflict?'amber':tone,aiCorrected:corrected&&!conflict,full:field==='location'?[shown,f.reference].filter(Boolean).join(' · '):shown});};
   if(aiMode&&(Object.hasOwn(review.reviewed,'pattern')||review.conflicts.includes('pattern')))options('pattern','Setup',f.pattern);else if(f.pattern)node('Setup',f.pattern,{glyph:f.pattern,tone:'violet'});options('expectedMove','Expected move',f.expectedMove);options('room','Room',f.room);options('entryBasis','Entry basis',f.entryBasis);options('location','Location',f.location);options('observedEffortSide','Observed side',f.observedEffortSide);options('effortAttempt','Attempt',f.effortAttempt);options('effortStatus','Status',f.effortStatus);options('approachQuality','Approach',f.approachQuality);options('effort','Effort (legacy)',f.effort);options('effortScope','Failure scope (legacy)',f.effortScope);if(aiMode&&(Object.hasOwn(review.reviewed,'spx')||review.conflicts.includes('spx')))node(f.confluenceIndex||'SPX',review.conflicts.includes('spx')?'Review conflict':(compare?aiValue(review.original.spx)+' → ':'')+aiValue(review.reviewed.spx),{tone:review.conflicts.includes('spx')?'amber':'blue',aiCorrected:!review.conflicts.includes('spx')});else for(const value of C.spxSelections(f))options('spx',f.confluenceIndex||'SPX',value);options('invalidation','Invalidation',f.invalidation);
   if(aiMode&&(Object.hasOwn(review.reviewed,'noTrade')||review.conflicts.includes('noTrade'))){
    const conflict=review.conflicts.includes('noTrade'),filterText=v=>v===true?'NO TRADE':v===false?'Not blocked':'Unknown',v=review.reviewed.noTrade;
    node('Filter',conflict?'Review conflict':(compare?filterText(review.original.noTrade)+' → ':'')+filterText(v),{tone:conflict?'amber':v===true?'bad':'neutral',aiCorrected:!conflict});
   }else for(const state of t.states.filter(x=>x.label==='Filter'&&x.value==='NO TRADE'))stateNode(state);
   if(aiMode&&(Object.hasOwn(review.reviewed,'confluence')||review.conflicts.includes('confluence')))node('Confluence',review.conflicts.includes('confluence')?'Review conflict':(compare?aiValue(review.original.confluence)+' → ':'')+aiValue(review.reviewed.confluence),{tone:review.conflicts.includes('confluence')?'amber':'blue',aiCorrected:!review.conflicts.includes('confluence')});else if(Array.isArray(f.confluence)&&f.confluence.length)node('Confluence',f.confluence.map(x=>x==='Secret Sauce'?'SS':x==='GEX'&&gexWallLabel(f)?'GEX '+gexWallLabel(f):x).join(' + '),{icon:'✦',tone:'blue',full:f.confluence.join(', ')+(gexWallLabel(f)?' · GEX wall '+gexWallLabel(f):'')});
  }
  const notes=el('button','⋯');notes.type='button';notes.title='View original notes and evidence';notes.setAttribute('aria-label','View original notes and evidence');notes.onclick=()=>{
   const header=el('div',undefined,'dk-head'),close=el('button','✕');close.type='button';close.setAttribute('aria-label','Close trade details');close.onclick=()=>{if(canCloseIdeaDialog())ideaDialog.close();};header.append(el('h3',label+' · '+dir+' · '+strategy),close);
   const f=originalFields,grid=el('div',undefined,'dk-idea-details-grid'),cells=[...t.states.map(x=>[x.label,x.value]),['Selected strategy',t.strategy],['Setup',originalFields.pattern],['Expected move',f.expectedMove],['Entry basis',f.entryBasis],['Location',f.location],['Reference',f.reference],['Observed effort',R.effortSummary(f)],['Effort attempt',f.effortAttempt],['Effort status',f.effortStatus],['Approach',f.approachQuality],['Legacy effort',R.effortDescription(f.effort)],['Failure scope (legacy)',f.effortScope],[f.confluenceIndex||'SPX',C.spxSummary(f)],['Room (legacy)',f.room],['Invalidation (legacy)',f.invalidation],['Plan underlying',f.tradePlanPriceSource?f.tradePlanSymbol:null],['Strike',f.plannedStrike],[f.instrument==='0DTE'?'Planned entry (underlying)':'Planned entry',f.plannedEntry],['Planned premium entry',f.plannedPremiumEntry],['Planned loss (%)',f.plannedLossPct],['Stress loss multiple',f.stressLossMultiple],['Stress loss (%)',f.stressedStopPct],['Max loss USD',f.maxLossUsd],['Lotto',f.lottoMode==='true'?'Yes':null],['Recommended QTY',f.recommendedQuantity],['Trade QTY',f.plannedTradeQuantity],['Planned stress loss USD',f.plannedStressLossUsd],['Stop distance',f.executionStopPoints],['Execution stop',f.executionStopPrice],['Structural invalidation',f.structuralInvalidationPrice],['Invalidation basis',f.invalidationBasis],['TP1',f.tp1],['TP2',f.tp2],['Confluence',f.confluence?.join(', ')],...(gexWallLabel(f)?[['GEX wall',gexWallLabel(f)]]:[])];
   for(const [name,value] of cells){const cell=el('div');cell.append(el('small',name),el('strong',value||'Not recorded',stateFieldTone(name,value)));grid.append(cell);}
   if(!flushReviewTextBuffers(ideaDialog,true))return;
   ideaDialog.replaceChildren(header,el('p','Original recorded evidence · '+basis+(inferred?' · Inferred strategy':''),'dk-muted'),grid,el('p',t.summary),el('h3','Original notes'),el('p',t.notes||'No original freestyle notes.'),el('p',t.warning||'Original reasoning unavailable.','dk-muted'));
   stopPlay();appendAdditionalTradeNotes(ideaDialog,r,t,{reviewEditor:true});
   for(const n of reviews){const d=el('details');d.append(el('summary','Independent review · '+C.etInput(n.at).replace('T',' ')+' ET'),el('p',n.text));if(n.review.findings?.length){for(const f of n.review.findings)d.append(el('p',f.dimension+' · '+f.status+(f.assessment?' · '+f.assessment:'')+'\n'+f.explanation));}ideaDialog.append(d);}
   ideaDialog.showModal();
  };
  const collapse=el('button','−');collapse.type='button';collapse.title='Collapse trade idea';collapse.setAttribute('aria-label','Collapse trade idea');collapse.onclick=()=>{thesisCollapsed=true;renderTradeThesis(selectedRecord());};
  if(!r.rawBroker){const stateEdit=savedStateButton(r);stateEdit.textContent='Edit state';actions.append(stateEdit);}actions.append(notes,collapse);strip.append(lane,actions);thesisBox.replaceChildren(strip);
 }
 const ssKey='dk-secret-sauce-display-v15';let ssPrefs={enabled:true},ssOpacityPreview=null;try{const saved=JSON.parse(localStorage.getItem(ssKey)||'null');if(saved&&typeof saved.enabled==='boolean')ssPrefs.enabled=saved.enabled;}catch(e){}
 function secretSauceEnabled(){return ssPrefs.enabled&&!styleFor('NQ','Secret Sauce').hidden;}
 function secretSauceOpacity(){return ssOpacityPreview??levelOpacity('Secret Sauce',styleFor('NQ','Secret Sauce'));}
 function syncSSControls(){ssToggle.textContent='SS '+(secretSauceEnabled()?'ON':'OFF');ssToggle.setAttribute('aria-pressed',String(secretSauceEnabled()));ssRange.value=String(Math.round(secretSauceOpacity()*100));ssValue.textContent=ssRange.value+'%';}
 function saveSS(){try{localStorage.setItem(ssKey,JSON.stringify(ssPrefs));}catch(e){}syncSSControls();refreshReplayOverlays();refreshProjectionControls();}
 const ssToggle=el('button','SS '+(secretSauceEnabled()?'ON':'OFF'));ssToggle.type='button';ssToggle.id='dkSSQuick';ssToggle.setAttribute('aria-pressed',String(secretSauceEnabled()));ssToggle.title='Toggle candle-derived Secret Sauce';ssToggle.onclick=()=>{ssPrefs.enabled=!ssPrefs.enabled;saveSS();};$('dkReveal').after(ssToggle);
 const ssPanel=$('dkORPanel');ssPanel.querySelector('summary').textContent='Secret Sauce · automatic opening-range model';ssPanel.querySelector('p').textContent='Automatic NQ 10-minute opening range + half-range ladder. Available only at or after 9:40 ET with complete source candles. Reconstructed model; not verified as DK’s original indicator.';
 const ssControl=el('label');ssControl.id='dkSSControls';ssControl.append(document.createTextNode('Line opacity '));const ssRange=el('input');ssRange.type='range';ssRange.min='0';ssRange.max='100';ssRange.step='5';ssRange.value=String(Math.round(secretSauceOpacity()*100));const ssValue=el('span',ssRange.value+'%');
 ssRange.oninput=()=>{ssOpacityPreview=Number(ssRange.value)/100;ssValue.textContent=ssRange.value+'%';refreshReplayOverlays();};
 ssRange.onchange=()=>{const value=Number(ssRange.value)/100,old=styleFor('NQ','Secret Sauce');const style={...old,id:uid(),symbol:'NQ',kind:'Secret Sauce',lineOpacity:value,secretSauceOpacityVersion:19,recordedAt:Date.now()};persist({...store,styles:[...(store.styles||[]),style]});ssOpacityPreview=null;syncSSControls();refreshReplayOverlays();refreshProjectionControls();};ssControl.append(ssRange,ssValue);ssPanel.querySelector('summary').after(ssControl);
 const reviewPanel=el('details',undefined,'dk-card');reviewPanel.append(el('summary','Independent market-state review (optional import)'));reviewPanel.append(el('p','Import a JSON review referencing the selected journal record ID. This app does not independently grade candles or overwrite original selections.','dk-muted'));const reviewFile=el('input');reviewFile.type='file';reviewFile.accept='.json,application/json';reviewFile.setAttribute('aria-label','Import independent review JSON');const reviewStatus=el('p',undefined,'dk-status');reviewPanel.append(reviewFile,reviewStatus);ssPanel.after(reviewPanel);
 reviewFile.onchange=async()=>{try{const file=reviewFile.files[0],r=selectedRecord();if(!file||!r||r.rawBroker)throw Error('Select a journaled trade first.');const x=JSON.parse(await file.text());if(x.schema!=='dk-trade-lab-independent-review-v1')throw Error('Invalid review schema.');const note=R.reviewNote(x,r,Date.now(),uid());if(persist({...store,records:store.records.map(a=>a.id===r.id?{...a,notes:[...(a.notes||[]),note]}:a)})){renderTradeThesis(selectedRecord());reviewStatus.textContent='Review appended. Original record and earlier reviews preserved.';}}catch(e){reviewStatus.textContent=e.message;}finally{reviewFile.value='';}};

if(typeof ResizeObserver==='function'){const sticky=$('dkReplaySticky'),bottom=$('dkReplayBottom');const measure=()=>panels.replay.style.setProperty('--dk-replay-sticky-height',Math.ceil(sticky.getBoundingClientRect().height+bottom.getBoundingClientRect().height)+12+'px');const ro=new ResizeObserver(measure);ro.observe(sticky);ro.observe(bottom);}
function db(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{if(!window.indexedDB)return reject(Error('IndexedDB unavailable.'));const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('datasets',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return dbPromise;}
async function getDatasets(){try{let d=await db();return await new Promise((resolve,reject)=>{let r=d.transaction('datasets').objectStore('datasets').getAll();r.onsuccess=()=>{dailyCandleLoaded=true;dailyCandleError='';resolve(r.result);};r.onerror=()=>reject(r.error);});}catch(e){dailyCandleError=e.message||String(e);throw e;}}
async function putDataset(value){let d=await db();return new Promise((resolve,reject)=>{
 const tx=d.transaction('datasets','readwrite'),os=tx.objectStore('datasets'),req=os.get(value.id);let failure=null;
 req.onsuccess=()=>{try{const current=req.result,merged=current?mergeCloudCandleData(current,value):value;os.put(merged);}catch(e){failure=e;tx.abort();}};
 tx.oncomplete=()=>resolve();tx.onerror=()=>reject(failure||tx.error);tx.onabort=()=>reject(failure||tx.error||Error('Storage aborted'));
});}
function refreshDataPicks(){refreshTickerPicks();if(!panels.dailyJournal.hidden&&journalView==='daily')refreshDailyImports(brokerDay());
 for(const sym of ['NQ','SPX']){let p=$(sym==='NQ'?'dkNqPick':'dkSpxPick'),old=p.value,rows=datasets.filter(d=>d.symbol===sym);opt(p,[{label:'No '+sym+' dataset',value:''},...rows.map(d=>({label:d.source+' · '+(d.timeframe||'1m')+' · '+d.bars.length+' bars',value:d.id}))]);p.value=rows.some(d=>d.id===old)?old:rows.find(d=>(d.timeframe||'1m')==='1m')?.id||rows[0]?.id||'';}
}
const CANDLE_FRAMES=['5s','1m','3m','5m','10m','15m','65m'];
function recognizedCandleSource(raw){
 const name=String(raw||'').trim().toUpperCase();const option=C.optionFromText(name);if(option){const symbol=C.optionKey(option);return {symbol,source:symbol,sourceClass:'option_premium'};}
 const nq=name.match(/(?:^|[^A-Z0-9])(?:CME_MINI[:_])?((?:M?NQ)(?:[12]!|[FGHJKMNQUVXZ]\d{1,4}))(?=$|[^A-Z0-9!])/);
 if(nq)return {symbol:'NQ',source:'CME_MINI:'+nq[1],sourceClass:'futures'};
 if(/(?:^|[^A-Z0-9])SPCFD[:_]SPX(?=$|[^A-Z0-9])/.test(name))return {symbol:'SPX',source:'SPCFD:SPX',sourceClass:'cfd'};
 if(/(?:^|[^A-Z0-9])SP[:_]SPX(?=$|[^A-Z0-9])/.test(name))return {symbol:'SPX',source:'SP:SPX',sourceClass:'cash'};
 const provider=name.match(/(?:^|[^A-Z0-9])([A-Z0-9]+)[:_](SPX500USD|SPXUSD|US500|SP500|SPX500)(?=$|[^A-Z0-9])/);
 if(provider)return {symbol:'SPX',source:provider[1]+':'+provider[2],sourceClass:provider[1]==='SPCFD'?'cfd':'noncash'};
 const stock=name.match(/^(NASDAQ|NYSE|AMEX|NYSEARCA|ARCA|CBOE|BATS|OTC|TSX|TSXV|XETR|LSE)[:_]([A-Z][A-Z0-9.-]{0,14})(?=$|[,\s_])/);if(stock)return {symbol:stock[2],source:stock[1]+':'+stock[2],sourceClass:'underlying'};
 return null;
}
function candleFrameHint(filename){
 const name=String(filename||'');
 const m=name.match(/,\s*(5S|(?:1|3|5|10|15|65)(?:M)?)(?=$|[_.\s,(])/i)||name.match(/(?:^|[_\s-])(5S|(?:1|3|5|10|15|65)M)(?=$|[_.\s,(])/i);
 if(!m)return null;const token=m[1].toLowerCase();return token==='5s'?'5s':token.endsWith('m')?token:token+'m';
}
function detectCandleImport(text,filename,expected){
 const rows=C.csvRows(String(text).replace(/^\uFEFF/,''));if(rows.length<3)throw Error('CSV needs OHLC headers and at least two rows.');
 const header=rows[0].map(x=>x.trim().toLowerCase()),timeIndex=header.findIndex(x=>['time','timestamp','datetime','date'].includes(x));
 if(timeIndex<0)throw Error('CSV has no candle timestamp column.');
 const symbolIndex=header.findIndex(x=>['symbol','ticker','tickerid','contract','instrument'].includes(x)),metadata=symbolIndex<0?[]:[...new Set(rows.slice(1).map(r=>String(r[symbolIndex]||'').trim()).filter(Boolean))];
 const recognized=metadata.map(recognizedCandleSource).filter(Boolean),fileSource=recognizedCandleSource(filename);
 if(new Set(recognized.map(x=>x.source)).size>1||metadata.length>1&&recognized.length!==metadata.length)throw Error('CSV contains multiple or ambiguous source symbols. Export one symbol per file.');
 const metaSource=recognized[0];
 if(metaSource&&fileSource&&metaSource.source!==fileSource.source)throw Error('CSV symbol and filename source disagree. Keep the original single-symbol export.');
 const found=metaSource||fileSource;if(!found&&(/^OPRA[:_]/i.test(filename)||metadata.some(x=>/^OPRA[:_]/i.test(x))))throw Error('Unrecognized option contract. Do not assign premium prices to a stock ticker.');
 if(found&&expected&&found.symbol!==expected)throw Error('This file is '+found.symbol+', not '+expected+'. Use the correct upload field.');const symbol=found?.symbol||expected;if(!symbol||!C.validMarketSymbol(symbol))throw Error('Cannot identify the ticker/contract. Use original TradingView filename; option files require exact strike, expiry and right.');
 const times=[...new Set(rows.slice(1).map(r=>C.timestamp(r[timeIndex])))].sort((a,b)=>a-b);
 if(times.length<2)throw Error('Not enough distinct candle timestamps.');
 const gaps=times.slice(1).map((t,i)=>t-times[i]),ranked=CANDLE_FRAMES.map(frame=>({frame,seconds:C.frameSeconds(frame),matches:gaps.filter(d=>d===C.frameSeconds(frame)).length})).filter(x=>x.matches>0).sort((a,b)=>b.matches-a.matches||a.seconds-b.seconds);
 const hint=candleFrameHint(filename),best=ranked[0];let frame=best?.frame,frameNote='timestamp cadence';
 if(hint){
  const hs=C.frameSeconds(hint);
  if(best&&best.seconds<hs&&best.matches>=2)throw Error('Filename interval disagrees with the observed '+best.frame+' candles. Export again using the original filename.');
  if(best?.frame===hint){frame=hint;frameNote='timestamp cadence and filename';}
  else if(gaps.every(d=>d>=hs&&d%hs===0)){frame=hint;frameNote='filename interval with compatible sparse timestamps';}
  else if(!best)throw Error('Cannot verify the filename interval against the candle timestamps.');
 }
 if(!frame)throw Error('Unable to detect a supported candle interval. Export a regular 1m, 5s, 3m, 5m, 10m, 15m or 65m CSV.');
 const parsed=C.parseCandles(text,frame);
 if(parsed.bars.some(b=>['open','high','low','close'].some(k=>!C.validMarketPrice(symbol,b[k]))))throw Error('Candle prices do not match '+symbol+'. Check the selected file.');
 const source=found?.source||symbol+':UNVERIFIED:'+String(filename||'unknown').replace(/\.csv$/i,'');
 return {symbol,source,sourceClass:found?.sourceClass||'unverified',frame,frameNote,parsed};
}
let candleImportQueue=Promise.resolve();
async function importCandles(file,symbol,options={}){
 try{
  if(!options.stayOnJournal)stopPlay();tell('dkDataStatus','Reading '+file.name+'…');
  const raw=options.raw??await file.text(),detected=detectCandleImport(raw,file.name,symbol),{source,sourceClass,frame,frameNote,parsed:p}=detected;symbol=detected.symbol;
  const completeDays=[...new Set(p.bars.filter(b=>!b.edge).map(b=>C.etDate(b.time*1000)))].sort();
  if(options.journalDay&&dateMismatch(completeDays,options.journalDay)&&!options.allowOtherDate)throw Error(mismatchText(completeDays,options.journalDay));
  const hash=await shaText(raw),id=C.candleDatasetId(symbol,source,frame),saved=await getDatasets();
   if(options.replacement){
    const hint=options.replacement,day=options.journalDay,old=C.effectiveCandleDatasets(saved).find(x=>x.id===hint.replaceId);
    if(day!==hint.replaceDay||!old||old.symbol!==symbol||(old.timeframe||'1m')!==frame||hint.replaceFrame!==frame||!sourceCoverage(old,day)||!completeDays.includes(day))throw Error('Replacement source, interval or selected date changed. Choose Replace again.');
    const bars=p.bars.filter(b=>C.etDate(b.time*1000)===day);if(bars.length<2||!bars.some(b=>!b.edge))throw Error('Replacement needs at least two candles and complete data for '+day+' ET.');
    const at=Date.now(),replacement={target:old.id,day,at},fileInfo={name:file.name,sha256:hash,importedAt:at,first:bars[0].time,last:bars.at(-1).time,rows:bars.length,gaps:p.gaps,frameNote,replacement};
    const value={id:id+'|replace:'+crypto.randomUUID(),symbol,source,sourceClass,timeframe:frame,bars,files:[fileInfo]};C.candleReplacementMeta(value);await putDataset(value);
    const readback=await getDatasets(),stored=readback.find(x=>x.id===value.id);if(!stored||stored.bars.length!==bars.length||stored.bars.some((b,i)=>!C.sameBar(b,bars[i])||!!b.edge!==!!bars[i].edge))throw Error('Replacement read-back incomplete; original data retained.');
    datasets=C.effectiveCandleDatasets(readback);refreshDataPicks();window.DKTradeLabCloud?.schedule(true);tell('dkDataStatus','Replaced '+day+' ET · '+source+' · '+frame);return {status:'saved',replaced:true,days:[day],newDates:[day],rows:bars.length,newRows:bars.length,duplicateRows:0,edgeConfirmed:0,conflictRows:0,conflicts:[],symbol,source,frame};
   }
   const old=saved.find(x=>x.id===id),merged=C.mergeImportCandles(old?.bars||[],p.bars);
  const days=[...new Set(p.bars.map(b=>C.etDate(b.time*1000)))].sort(),newDates=[...new Set(merged.newTimes.map(t=>C.etDate(t*1000)))].sort();
  const audit={rows:p.bars.length+(p.duplicates||0),newRows:merged.newRows,duplicateRows:merged.duplicateRows+(p.duplicates||0),edgeConfirmed:merged.edgeConfirmed,conflictRows:merged.conflictRows,conflicts:merged.conflicts};
  const changed=!!(merged.newRows||merged.edgeConfirmed),result={status:changed?'saved':audit.conflictRows?'conflict':'duplicate',days,newDates,...audit,symbol,source,frame};
  if(changed){
   const provenance=old?.files||[],fileInfo={name:file.name,sha256:hash,importedAt:Date.now(),first:p.bars[0].time,last:p.bars.at(-1).time,rows:p.bars.length,gaps:p.gaps,frameNote,importAudit:audit},repeat=provenance.some(f=>f.sha256===hash);
   const value={id,symbol,source,sourceClass,timeframe:frame,bars:merged.bars,files:repeat?provenance:[...provenance,fileInfo]};
   await putDataset(value);datasets=C.effectiveCandleDatasets(await getDatasets());refreshDataPicks();window.DKTradeLabCloud?.schedule(true);
  }
  if(!options.stayOnJournal){const brokerDays=[...new Set(brokerRows().map(t=>C.etDate(t.entryAt)))].filter(day=>days.includes(day)).sort();if(!days.includes(replayDay()))$('dkReplayDay').value=brokerDays.at(-1)||days.at(-1);refreshReplayPick();autoSelectDatasets();if(selectedRecord())focusTrade();else $('dkReveal').onclick();}
  tell('dkDataStatus',importResultText(result,'candles')+' · '+source+' · '+frame+(audit.conflictRows?' · '+audit.conflicts.map(x=>x.reason).join('; '):'')+(sourceClass==='unverified'?' · Provider unverified.':''));
  return result;
 }catch(err){tell('dkDataStatus','Import not saved: '+err.message);return {status:'error',error:err.message};}
}
function validateCloudCandleChunk(p){
 if(p?.schema!=='dk-candle-chunk-v1'||!C.validMarketSymbol(p.symbol)||typeof p.source!=='string'||p.source.length>300||!CANDLE_FRAMES.includes(p.timeframe)||!Number.isSafeInteger(p.start)||p.start%3600!==0||!Array.isArray(p.bars)||p.bars.length<1||p.bars.length>720||!Array.isArray(p.files))throw Error('Invalid candle chunk');
 const id=p.id;
 if(typeof id!=='string'||C.optionFromKey(p.symbol)&&p.source!==p.symbol)throw Error('Candle chunk source mismatch');
 const seen=new Set(),bars=p.bars.map(b=>{
  if(!Number.isSafeInteger(b.time)||b.time<p.start||b.time>=p.start+3600||b.time%(C.frameSeconds(p.timeframe)<60?C.frameSeconds(p.timeframe):60)||seen.has(b.time))throw Error('Invalid candle timestamp');
  seen.add(b.time);
  if(['open','high','low','close'].some(k=>!C.validMarketPrice(p.symbol,b[k]))||b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)||b.low>b.high||b.volume!==null&&b.volume!==undefined&&(!Number.isFinite(b.volume)||b.volume<0))throw Error('Invalid cloud OHLCV');
  return {time:b.time,open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume??null,edge:!!b.edge};
 }).sort((a,b)=>a.time-b.time);
 const files=p.files.filter(f=>f&&typeof f.name==='string'&&Number.isFinite(f.first)&&Number.isFinite(f.last)&&f.first<=f.last);
 if(files.length!==p.files.length)throw Error('Invalid file provenance');
 const value={id,symbol:p.symbol,source:p.source,sourceClass:p.sourceClass||recognizedCandleSource(p.source)?.sourceClass||'unverified',timeframe:p.timeframe,bars,files};C.candleReplacementMeta(value);return value;
}
function mergeCandleFiles(a,b){
 const map=new Map();for(const f of [...(a||[]),...(b||[])]){const key=f.sha256?JSON.stringify([f.name,f.sha256]):JSON.stringify([f.name,f.importedAt,f.first,f.last,f.rows]),old=map.get(key);if(!old||(f.importedAt||0)<(old.importedAt||0))map.set(key,f);}return [...map.values()].sort((x,y)=>(x.importedAt||0)-(y.importedAt||0)||x.name.localeCompare(y.name));
}
function mergeCloudCandleData(old,incoming){
 const bars=C.mergeBars(old?.bars||[],incoming.bars),files=mergeCandleFiles(old?.files,incoming.files);
 return {...(old||{}),...incoming,sourceClass:old?.sourceClass||incoming.sourceClass,bars,files};
}
function mergeCloudCandles(rows,guard){
 const run=candleImportQueue.catch(()=>{}).then(async()=>{
  guard();let current=await getDatasets(),byId=new Map(current.map(d=>[d.id,d])),applied=[],errors=[],changed=false;
  for(const row of rows){
   try{guard();const incoming=validateCloudCandleChunk(row.payload),old=byId.get(incoming.id),merged=mergeCloudCandleData(old,incoming);
    // A conflicting bar aborts only this immutable chunk, preserving the local source.
    const same=old&&old.bars.length===merged.bars.length&&old.files?.length===merged.files.length&&old.bars.every((b,i)=>C.sameBar(b,merged.bars[i])&&!!b.edge===!!merged.bars[i].edge);
    if(!same){guard();await putDataset(merged);guard();byId.set(merged.id,merged);changed=true;}
    applied.push(row.chunk_id);
   }catch(e){errors.push(row.payload?.source+': '+e.message);}
  }
  guard();if(changed){datasets=C.effectiveCandleDatasets(await getDatasets());refreshDataPicks();
   if(!panels.replay.hidden){const chosen=selectedRecord();if(!chosen&&!datasets.some(d=>sourceCoverage(d,replayDay())>0))$('dkReplayDay').value=preferredReplayDay();refreshReplayPick();autoSelectDatasets();if(cursor!==null)renderChart(false,false);else if(selectedRecord())focusTrade();else $('dkReveal').onclick();}
  }
  return {applied,errors};
 });candleImportQueue=run.catch(()=>{});return run;
}
function queueCandleImport(e,symbol){const file=e.target.files?.[0];e.target.value='';if(file)candleImportQueue=candleImportQueue.catch(()=>{}).then(()=>importCandles(file,symbol));}
$('dkNqFile').onchange=e=>queueCandleImport(e,'NQ');$('dkSpxFile').onchange=e=>queueCandleImport(e,'SPX');
 const otherUpload=el('div',undefined,'dk-form'),otherLabel=el('label','Option premium / other underlying CSVs'),otherFile=el('input'),manualLabel=el('label','Fallback underlying ticker (optional)'),manualTicker=el('input');otherFile.type='file';otherFile.accept='.csv,text/csv';otherFile.multiple=true;otherFile.id='dkOtherCandleFiles';manualTicker.placeholder='Only for unrecognized stock file';manualLabel.append(manualTicker);otherLabel.append(otherFile);otherUpload.append(otherLabel,manualLabel);$('dkDataStatus').before(otherUpload);const extraStatus=el('p','','dk-import-status');$('dkDataStatus').before(extraStatus);
 otherFile.onchange=()=>{const items=[...otherFile.files],fallback=C.underlyingSymbol(manualTicker.value);otherFile.value='';if(manualTicker.value.trim()&&!fallback)return tell('dkDataStatus','Invalid fallback ticker.');if(fallback&&items.length>1)return tell('dkDataStatus','Fallback ticker requires one file at a time.');for(const file of items)candleImportQueue=candleImportQueue.catch(()=>{}).then(()=>importCandles(file,recognizedCandleSource(file.name)?null:fallback));};

function coverageCount(d,day,frame){const source=d.timeframe||'1m';if(source!==frame&&!(source==='1m'&&C.frameSeconds(frame)>60)&&!(source==='5s'&&frame==='1m'))return 0;const start=C.fromET(day+'T00:00:00')/1000,end=C.fromET(new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10)+'T00:00:00')/1000;let count=0;for(const b of d.bars)if(!b.edge&&b.time>=start&&b.time<end)count++;return count;}
function chooseDataset(symbol,day,frame,preferred){const rows=datasets.filter(d=>d.symbol===symbol).map(d=>({d,count:coverageCount(d,day,frame)})).filter(x=>x.count>0);const chosen=datasets.find(d=>d.id===preferred);const same=rows.filter(x=>x.d.source===chosen?.source);const pool=same.length?same:rows;return pool.sort((a,b)=>Number((b.d.timeframe||'1m')===frame)-Number((a.d.timeframe||'1m')===frame)||(symbol==='SPX'?Number(b.d.source==='SP:SPX')-Number(a.d.source==='SP:SPX'):0)||b.count-a.count)[0]?.d||null;}
function sourceCanFrame(d,frame){const source=d.timeframe||'1m';return source===frame||source==='1m'&&C.frameSeconds(frame)>60||source==='5s'&&C.frameSeconds(frame)>=60;}
function paneBars(d,frame,cutoff){if(!d)return [];if((d.timeframe||'1m')==='5s'&&C.frameSeconds(frame)>60)return C.aggregate(C.replayBars(d,'1m',cutoff),C.frameSeconds(frame)/60,cutoff);return C.replayBars(d,frame,cutoff);}
const coverageCache=new WeakMap();
function sourceCoverage(d,day){
 let cached=coverageCache.get(d);if(!cached){cached=new Map();coverageCache.set(d,cached);}if(cached.has(day))return cached.get(day);
 const start=C.fromET(day+'T00:00:00')/1000,end=C.fromET(new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10)+'T00:00:00')/1000;
 const count=d.bars.filter(b=>!b.edge&&b.time>=start&&b.time<end).length;cached.set(day,count);return count;
}
function candleSourceClass(d){return d.sourceClass||recognizedCandleSource(d.source)?.sourceClass||'unverified';}
function contractFamily(raw){return String(raw||'').toUpperCase().replace(/^.*:/,'').replace(/^MNQ/,'NQ').replace(/([FGHJKMNQUVXZ])(\d{2,4})$/,'$1'+String(raw||'').slice(-1));}
function tradeSpxChoice(r,at=null){
 const w=C.tradeDataWindow(r);if(!w)return null;
 const kind=C.spxSessionAt(Number.isFinite(at)?Math.min(w.last,Math.max(w.entry,at)):w.entry),req=C.tradeDataRequirements(r).find(x=>x.symbol==='SPX'&&x.session===kind),coverage=req&&C.requirementCoverage(datasets,req);
 if(coverage?.datasetId)return datasets.find(d=>d.id===coverage.datasetId)||null;
 const eligible=datasets.filter(d=>d.symbol==='SPX'&&C.spxSourceSession(d)===kind&&sourceCanFrame(d,'1m')&&sourceCoverage(d,replayDay())>0);
 return eligible.sort((a,b)=>Number((b.timeframe||'1m')==='1m')-Number((a.timeframe||'1m')==='1m')||sourceCoverage(b,replayDay())-sourceCoverage(a,replayDay()))[0]||null;
}
function sourceChoice(symbol,preferred){
 const day=replayDay(),r=selectedRecord();if(r&&symbol==='SPX')return tradeSpxChoice(r);
 const at=r?cutoffOf(r)/1000:null,contract=r?.brokerMatch?.trade?.contract,rows=datasets.filter(d=>d.symbol===symbol).map(d=>({d,count:sourceCoverage(d,day),near:at===null?0:Number(d.bars.some(b=>!b.edge&&b.time<=at&&b.time+C.frameSeconds(d.timeframe||'1m')+600>=at))})).filter(x=>x.count>0);
 const minute=at===null?null:(()=>{const time=C.etInput(at*1000).slice(11,16).split(':').map(Number);return time[0]*60+time[1];})(),rth=minute===null||minute>=570&&minute<960;
 const spxRank=d=>{const k=candleSourceClass(d);return rth?(k==='cash'?3:k==='cfd'?2:k==='noncash'?1:0):(k==='cfd'?3:k==='noncash'?2:k==='cash'?1:0);};
 const exact=d=>symbol==='NQ'&&contract&&contractFamily(d.source)===contractFamily(contract)?1:0;
 const oneMinute=d=>(d.timeframe||'1m')==='1m'?2:(d.timeframe||'1m')==='5s'?1:0;
 return rows.sort((a,b)=>b.near-a.near||exact(b.d)-exact(a.d)||(symbol==='SPX'?spxRank(b.d)-spxRank(a.d):0)||oneMinute(b.d)-oneMinute(a.d)||b.count-a.count||Number(b.d.id===preferred)-Number(a.d.id===preferred))[0]?.d||null;
}
function sourceForPane(symbol,frame,preferred){
 const selected=datasets.find(d=>d.id===preferred&&d.symbol===symbol);if(!selected)return null;if(selectedRecord()&&sourceCanFrame(selected,frame)&&(sourceCoverage(selected,replayDay())>0||C.tradeDataRequirements(selectedRecord()).some(req=>req.symbol===symbol&&C.datasetWindowCoverage(selected,req.windows)>0)))return selected;
 return datasets.filter(d=>d.symbol===symbol&&d.source===selected.source&&sourceCanFrame(d,frame)).map(d=>({d,count:sourceCoverage(d,replayDay())})).filter(x=>x.count>0).sort((a,b)=>{const rank=x=>C.frameSeconds(frame)>60?((x.d.timeframe||'1m')==='1m'?3:x.d.timeframe==='5s'?2:1):Number((x.d.timeframe||'1m')===frame);return rank(b)-rank(a)||b.count-a.count;})[0]?.d||null;
}
const paneFrames={main:'1m',spx:'1m',context:'5m'};let paneLayoutKey='';
function paneSpecs(){const record=selectedRecord(),layout=C.tradeLayout(record),key=layout.panes.map(x=>x[1]+'|'+x[2]).join(';');if(paneLayoutKey!==key){paneLayoutKey=key;for(const [slot,,frame] of layout.panes)paneFrames[slot]=frame;}return layout.panes.map(([slot,symbol])=>{const frame=paneFrames[slot],id=symbol==='NQ'?$('dkNqPick').value:symbol==='SPX'?(record?tradeSpxChoice(record,cursor===null?null:cursor*1000)?.id:$('dkSpxPick').value):symbol?sourceChoice(symbol)?.id:null;return {slot,symbol,frame,id,mode:layout.mode,source:id?sourceForPane(symbol,frame,id):null};});}
function selectedSource(symbol){const record=selectedRecord();if(symbol==='SPX'&&record)return tradeSpxChoice(record,cursor===null?null:cursor*1000);return datasets.find(d=>d.id===$(symbol==='NQ'?'dkNqPick':'dkSpxPick').value);}
function refreshMarketStatus(){
 const day=replayDay(),{start,end}=sessionBounds(),parts=[],summary=[];
 for(const symbol of ['NQ','SPX']){
  const d=selectedSource(symbol),status=$(symbol==='NQ'?'dkNqUploadStatus':'dkSpxUploadStatus');
  if(!d){const existing=datasets.some(x=>x.symbol===symbol);const need=symbol==='SPX'&&selectedRecord()?C.spxSessionAt(C.tradeDataWindow(selectedRecord())?.entry):null;status.textContent=need?'Missing '+(need==='cash'?'SP:SPX cash':'SPX500USD / CFD')+' data for selected trade.':existing?'Saved files exist, but none cover '+day+'.':'No '+symbol+' CSV uploaded.';parts.push(symbol+' —');summary.push(symbol+' missing');continue;}
  const files=(d.files||[]).filter(x=>x.first<end&&x.last>=start),last=files.at(-1)||(d.files||[]).at(-1),sourceType=candleSourceClass(d);
  status.textContent='Uploaded: '+(last?.name||d.source)+' · '+(d.timeframe||'1m')+' · '+d.source+(sourceType==='unverified'?' (provider unverified)':'');
  parts.push(symbol+' ✓'+(symbol==='SPX'?' '+(sourceType==='cash'?'cash':sourceType==='cfd'?'CFD':sourceType==='noncash'?'non-cash':'unverified'):''));summary.push(symbol+' uploaded');
 }
 const specs=paneSpecs();if(specs.some(x=>x.mode==='option')){const extra=specs.filter(x=>!['NQ','SPX'].includes(x.symbol));for(const x of extra){const name=C.optionLabel(x.symbol);parts.push(name+(x.source?' ✓':' —'));summary.push(name+(x.source?' uploaded':' missing'));}extraStatus.textContent=extra.map(x=>C.optionLabel(x.symbol)+' · '+(x.source?.source||'no matching CSV')).join(' / ');}else extraStatus.textContent=datasets.filter(x=>!['NQ','SPX'].includes(x.symbol)).length+' additional datasets saved';tell('dkMarketStatus',parts.join(' · '));tell('dkCandleImportSummary','Market data uploads · '+summary.join(' · '));
}
function autoSelectDatasets(){lastReplayDay=replayDay();for(const sym of ['NQ','SPX']){const p=$(sym==='NQ'?'dkNqPick':'dkSpxPick'),d=sourceChoice(sym,p.value);p.value=d?.id||'';}refreshMarketStatus();refreshProjectionControls();}
function selectedDatasets(){return [...new Map([...paneSpecs().filter(p=>p.source).map(p=>p.source),...['NQ','SPX'].map(sym=>sourceForPane(sym,'1m',$(sym==='NQ'?'dkNqPick':'dkSpxPick').value)).filter(Boolean)].map(p=>[p.id,p])).values()];}
function replayDay(){return $('dkReplayDay').value;}
function replayDateOf(r){return C.etDate(cutoffOf(r));}
// Replay uses explicit record visibility, never opportunity status, as its journal exclusion filter.
function replayOptions(){const day=replayDay(),logged=visibleRecords().filter(r=>replayDateOf(r)===day),sequence=daySequence(day),byRecord=new Map(sequence.entries.filter(e=>e.recordId).map(e=>[e.recordId,e])),rows=logged.map(r=>{const e=byRecord.get(r.id);return {...r,reconciledLabel:e?.label,...(e&&r.brokerMatch?{brokerMatch:{...r.brokerMatch,trade:e.trade,sourceIds:e.sourceIds}}:{})};});for(const e of sequence.entries){if(e.recordId&&rows.some(r=>r.id===e.recordId))continue;const t=e.trade;rows.push({id:'raw-broker|'+t.id,recordedAt:t.entryAt,calendarDate:day,status:'live',fields:{direction:t.direction,instrument:t.instrument,account:t.accountLabel||C.accountKey(t.account)},reconciledLabel:e.label,brokerMatch:{trade:t,sourceIds:e.sourceIds},rawBroker:true});}return rows.sort((a,b)=>cutoffOf(a)-cutoffOf(b));}
function replayExecutionRecords(){const rows=replayOptions().filter(r=>r.brokerMatch||r.fills);const r=selectedRecord();return r?[r]:rows;}
function preferredReplayDay(){const dates=[...new Set(brokerRows().map(t=>C.etDate(t.entryAt)))].sort(),nq=datasets,coverage=new Set(nq.flatMap(d=>d.bars.map(b=>C.etDate(b.time*1000))));if(dates.includes(replayDay())&&(coverage.has(replayDay())||!nq.length))return replayDay();return dates.filter(d=>coverage.has(d)).at(-1)||dates.at(-1)||[...coverage].sort().at(-1)||replayDay();}
function selectedRecord(){return replayOptions().find(r=>r.id===$('dkReplayPick').value);}
function refreshReplayPick(){if(!$('dkReplayPick'))return;const p=$('dkReplayPick'),old=p.value,rows=replayOptions();opt(p,[{label:'All trades · session',value:''},...rows.map(r=>({label:((r.reconciledLabel||r.fields.label)?(r.reconciledLabel||r.fields.label)+' · ':'')+(r.fields.account?r.fields.account+' · ':'')+C.etInput(cutoffOf(r)).slice(11,16)+(r.rawBroker?' · CSV only':r.status==='missed'?' · missed':r.status==='cancelled'?' · cancelled':r.status==='unfilled'?' · not filled':''),value:r.id}))]);p.value=rows.some(r=>r.id===old)?old:'';loadFills();if(old&&!p.value&&!panels.replay.hidden){stopPlay();focusedReview=false;autoSelectDatasets();if(cursor!==null)renderChart();else $('dkReveal').onclick();tell('dkReplayStatus','Previous selection is no longer active. Showing session replay.');}const available=brokerRows().filter(t=>C.etDate(t.entryAt)===replayDay());tell('dkReplayImports',available.length+' imported broker trades for '+replayDay()+' · '+rows.length+' selectable records'+(available.some(t=>t.uncertainStart||t.unresolved)?' · Some IBKR campaigns have unresolved starting positions.':'')+(available.length?'':' · Import your CSV in Daily Journal or choose the correct date.')+(brokerIssues.length?' · '+brokerIssues.length+' import conflicts in Daily Journal.':''));}
function loadFills(){const r=selectedRecord(),f=r?.fills,t=r?.brokerMatch?.trade;renderTradeThesis(r);$('dkEntryTime').value=f?.entryAt?C.etInput(f.entryAt):'';$('dkEntryPx').value=f?.entryPrice??'';$('dkExits').value=f?.exits?.map(x=>C.etInput(x.at)+','+x.price+(x.qty!=null?','+x.qty:'')).join('\n')||'';$('dkSaveFills').disabled=!r||r.rawBroker||r.status!=='live';tell('dkReplayTradeInfo',t?'CSV entry '+C.etInput(t.entryAt).replace('T',' ')+' ET @ '+t.entryPrice+(t.exitAt?' · exit '+C.etInput(t.exitAt).replace('T',' ')+' ET @ '+t.exitPrice:' · exit not verified')+' · '+t.contract:r?'Journal-only decision at '+C.etInput(cutoffOf(r)).replace('T',' ')+' ET; no broker execution linked.':'All trades: imported execution markers appear on the session chart. Choose an individual trade for a focused replay.');}
$('dkReplayDay').value=$('dkDay').value;
let lastReplayDay=replayDay();
$('dkReplayDay').onchange=()=>{stopPlay();if(!/^\d{4}-\d{2}-\d{2}$/.test(replayDay())){$('dkReplayDay').value=lastReplayDay||C.etDate();}lastReplayDay=replayDay();refreshReplayPick();autoSelectDatasets();if(selectedRecord())focusTrade();else $('dkReveal').onclick();};
$('dkReplayPick').onchange=()=>{stopPlay();loadFills();autoSelectDatasets();if(selectedRecord())focusTrade();else $('dkReveal').onclick();};
$('dkSaveFills').onclick=()=>{try{const r=selectedRecord();if(!r||r.rawBroker||r.status!=='live')throw Error('Select a journaled live trade first.');const entryAt=C.fromET($('dkEntryTime').value),entryPrice=Number($('dkEntryPx').value);if(!($('dkEntryPx').value&&entryPrice>0))throw Error('Enter the underlying entry price.');const exits=$('dkExits').value.split(/\r?\n/).filter(x=>x.trim()).map(line=>{const [t,p,q]=line.split(',').map(x=>x.trim());const at=C.fromET(t),price=Number(p),qty=q?Number(q):null;if(!(price>0)||at<entryAt||(qty!==null&&!(qty>0)))throw Error('Invalid exit: '+line);return {at,price,qty};}).sort((a,b)=>a.at-b.at);
 const f={entryAt,entryPrice,exits,recordedAt:Date.now(),source:'manual underlying fill/marker; unverified'};const next=store.records.map(x=>x.id===r.id?{...x,fills:f,fillHistory:[...(x.fillHistory||[]),...(x.fills?[x.fills]:[])]}:x);if(persist({...store,records:next})){tell('dkReplayStatus','Manual fills saved. Prior manual versions retained.');focusTrade();}
 }catch(e){tell('dkReplayStatus',e.message);}};
function cutoffOf(r){return r?.brokerMatch?.trade?.entryAt||r?.fills?.entryAt||C.manualEntryAt(r)||r?.reportedEntryAt||r?.plan?.at||r?.recordedAt||Date.now();}
let focusedReview=false;
function updatePlayControls(){const active=!!playing;$('dkPlay').disabled=active;$('dkPlay').setAttribute('aria-pressed',String(active));$('dkPause').disabled=!active;}
function stopPlay(){if(playing)clearInterval(playing);playing=null;updatePlayControls();}
function sessionBounds(){const day=replayDay(),start=C.fromET(day+'T00:00:00')/1000,w=C.tradeDataWindow(selectedRecord()),lastDay=w&&C.etDate(w.last)>day?C.etDate(w.last):day,next=new Date(Date.parse(lastDay+'T12:00:00Z')+86400000).toISOString().slice(0,10),end=C.fromET(next+'T00:00:00')/1000;return {start,end};}
function completedTimes(){const {start,end}=sessionBounds(),specs=paneSpecs(),record=selectedRecord(),layout=C.tradeLayout(record);let sources=specs.filter(x=>x.source).map(x=>sourceForPane(x.symbol,'1m',x.id)||x.source);if(layout.mode==='futures'&&specs[0]?.source)sources=sources.slice(0,1);else if(record){for(const req of C.tradeDataRequirements(record).filter(x=>x.symbol==='SPX')){const id=C.requirementCoverage(datasets,req).datasetId,d=datasets.find(x=>x.id===id);if(d&&!sources.includes(d))sources.push(d);}}const times=new Set();for(const source of sources){const frame=sourceCanFrame(source,'1m')?'1m':source.timeframe||'1m';for(const b of paneBars(source,frame,Infinity)){const t=b.time+C.frameSeconds(frame);if(t>start&&t<=end)times.add(t);}}return [...times].sort((a,b)=>a-b);}
function goEntry(preserveView=false){
 stopPlay();focusedReview=false;const r=selectedRecord();cursor=null;const times=completedTimes();
 if(!times.length){cursor=null;showMissingPanes();return tell('dkReplayStatus','No replayable candles for '+replayDay()+'. Import matching market data below.');}
 if(r){
  const t=cutoffOf(r)/1000,previous=C.preEntryCursor(times,cutoffOf(r));
  if(previous===null||t-previous>300||t>times.at(-1)+300){if(C.tradeLayout(r).mode==='option'){cursor=Math.floor(t/60)*60;renderChart(false,true);return;}cursor=null;showMissingPanes();return tell('dkReplayStatus','No nearby completed candle before selected entry. Check imported coverage.');}
  cursor=previous;
 }else{const open=C.fromET(replayDay()+'T09:30:00')/1000;cursor=times.find(t=>t>=open)||times[0];}
 renderChart(false,!preserveView);
}
function focusTrade(){goEntry(false);}
$('dkAtEntry').onclick=()=>goEntry(false);
$('dkAtExit').onclick=()=>{stopPlay();focusedReview=false;const r=selectedRecord(),bt=r?.brokerMatch?.trade;const exits=bt?.exitAt?[{at:bt.exitAt}]:r?.fills?.exits;if(!exits?.length)return tell('dkReplayStatus','No recorded exit for this trade.');const times=completedTimes(),t=exits.at(-1).at/1000;const next=times.find(x=>x>t);if(next==null)return tell('dkReplayStatus','Exit is outside candle coverage.');cursor=next;renderChart(false,true);};
function step(delta){if(focusedReview){goEntry(true);if(delta<0)return;}const times=completedTimes();if(!times.length)return stopPlay();if(cursor===null){goEntry();return;}const next=C.replayStep(times,cursor,delta);if(next===null){stopPlay();return tell('dkReplayStatus',delta>0?'End of available candles for '+replayDay()+'. Use Go to entry to restart.':'Beginning of available candles for '+replayDay()+'.');}cursor=next;renderChart();}
$('dkPrev').onclick=()=>{stopPlay();step(-1);};$('dkNext').onclick=()=>{stopPlay();step(1);};
$('dkChart').tabIndex=0;
$('dkChart').addEventListener('pointerdown',e=>{if(!e.target.closest('button,select,input,textarea,a'))$('dkChart').focus({preventScroll:true});});
document.addEventListener('keydown',e=>{
 if(panels.replay.hidden||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
 const target=e.target;if(target?.closest?.('input,textarea,select,button,[contenteditable=true],[role=combobox],dialog'))return;
 e.preventDefault();e.stopPropagation();stopPlay();step(e.key==='ArrowLeft'?-1:1);
},true);
$('dkPause').onclick=stopPlay;$('dkPlay').onclick=()=>{if(playing)return;if(focusedReview)goEntry(true);if(cursor===null){goEntry();if(cursor===null)return;}if(!completedTimes().some(t=>t>cursor)){tell('dkReplayStatus','Already at the end. Go to entry to replay again.');return;}playing=setInterval(()=>step(1),900);updatePlayControls();};
$('dkReveal').onclick=()=>{stopPlay();focusedReview=false;const times=completedTimes();if(!times.length)return goEntry();cursor=times.at(-1);renderChart(true,true);};
for(const id of ['dkOverlayMode','dkOverlayScope']){const refresh=()=>{if(cursor!==null)refreshReplayOverlays();};$(id).addEventListener('change',refresh);$(id).addEventListener('input',refresh);}
async function getChartLib(){if(window.LightweightCharts)return window.LightweightCharts;if(!chartLoader)chartLoader=new Promise((resolve,reject)=>{const s=el('script');s.src='https://cdn.jsdelivr.net/npm/lightweight-charts@5.2.1/dist/lightweight-charts.standalone.production.js';s.crossOrigin='anonymous';s.onload=()=>window.LightweightCharts?resolve(window.LightweightCharts):reject(Error('Chart library missing'));s.onerror=()=>{s.remove();chartLoader=null;reject(Error('Chart library unavailable. Connect to the internet once to load replay. Journal remains available.'));};document.head.append(s);});return chartLoader;}
const colors={'DK':'#a78bfa','My Level':'#ffffff','HTF AOI':'#ef4444','OVN AOI':'#f59e0b','RTH AOI':'#3b82f6','65m':'#facc15','IH':'#c084fc','IL':'#c084fc','Secret Sauce':'#22d3ee','Personal S/R':'#94a3b8'};
let renderSeq=0;
function makeZone(series,zone,color,opacity){const view={zOrder:()=> 'bottom',renderer:()=>({draw:target=>target.useMediaCoordinateSpace(({context,mediaSize})=>{const y1=series.priceToCoordinate(zone.low),y2=series.priceToCoordinate(zone.high);if(y1==null||y2==null)return;const y=Math.min(y1,y2),h=Math.max(1,Math.abs(y1-y2));context.save();context.fillStyle=color;context.globalAlpha=Math.max(0,Math.min(1,opacity));context.fillRect(0,y,mediaSize.width,h);context.globalAlpha=0.8;context.strokeStyle=color;context.lineWidth=1;context.strokeRect(0,y,mediaSize.width,h);context.font='11px sans-serif';context.fillStyle=color;context.globalAlpha=1;context.fillText(zone.label,8,y+12);context.restore();})})};return {paneViews:()=>[view]};}
function makeFillMarks(ch,ser,marks){
 const view={zOrder:()=> 'top',renderer:()=>({draw:target=>target.useMediaCoordinateSpace(({context:ctx,mediaSize:size})=>{
  const W=size.width,H=size.height,used=[],lanes=new Map();ctx.save();ctx.font='11px sans-serif';ctx.textBaseline='middle';
  for(const m of marks){
   const x=ch.timeScale().timeToCoordinate(m.time),yh=ser.priceToCoordinate(m.high),yl=ser.priceToCoordinate(m.low);
   if(x==null||yh==null||yl==null||x<-12||x>W+12)continue;
   const key=m.time+'|'+m.up,n=lanes.get(key)||0;lanes.set(key,n+1);
   const ax=x+(n?Math.min(n,3)*5*(m.entry?1:-1):0),y=m.up?Math.min(H-13,yl+6+n*9):Math.max(13,yh-6-n*9),tail=y+(m.up?9:-9);
   ctx.fillStyle=m.color;ctx.strokeStyle=m.color;ctx.lineWidth=1.7;ctx.beginPath();ctx.moveTo(ax,tail);ctx.lineTo(ax,y+(m.up?4:-4));ctx.stroke();
   ctx.beginPath();ctx.moveTo(ax,y);ctx.lineTo(ax-4,y+(m.up?5:-5));ctx.lineTo(ax+4,y+(m.up?5:-5));ctx.closePath();ctx.fill();
   const py=m.price===null?y:ser.priceToCoordinate(m.price);if(py==null||py<0||py>H)continue;
   if(m.price!==null){ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x-8,py);ctx.lineTo(x+8,py);ctx.stroke();}
   const label=m.label,width=ctx.measureText(label).width+6;let tx=m.entry?x+11:x-11-width,ty=py;tx=Math.max(2,Math.min(W-width-2,tx));ty=Math.max(8,Math.min(H-8,ty));
   for(let k=0;k<10&&used.some(b=>tx<b.x+b.w+2&&tx+width+2>b.x&&Math.abs(ty-b.y)<13);k++){ty=py+(k%2===0?1:-1)*(Math.floor(k/2)+1)*13;ty=Math.max(8,Math.min(H-8,ty));}
   if(used.some(b=>tx<b.x+b.w+2&&tx+width+2>b.x&&Math.abs(ty-b.y)<13))continue;
   used.push({x:tx,y:ty,w:width});if(Math.abs(ty-py)>2){ctx.globalAlpha=0.65;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(m.entry?x+8:x-8,py);ctx.lineTo(m.entry?tx:tx+width,ty);ctx.stroke();ctx.globalAlpha=1;}
   ctx.fillStyle='#0e0b15';ctx.fillRect(tx,ty-7,width,14);ctx.fillStyle=m.color;ctx.fillText(label,tx+3,ty);
  }ctx.restore();
 })})};return {paneViews:()=>[view]};
}
function savedMapLevels(at,current){
 if(!current)return C.activeLevels(store.levels.filter(x=>x.recordedAt<=at),at);
 const map=new Map();
 for(const e of [...store.levels].filter(x=>!x.projectionDate).sort((a,b)=>a.effectiveAt-b.effectiveAt||a.recordedAt-b.recordedAt))if(e.effectiveAt<=at)map.set(e.key,e);
 // A corrected retrospective projection supersedes the previous saved revision, even if it has an earlier effective time.
 for(const e of [...store.levels].filter(x=>x.projectionDate).sort((a,b)=>a.recordedAt-b.recordedAt))if(e.recordedAt<=at)map.set(e.key,e);
 return [...map.values()].filter(e=>!e.retired);
}
function makeWatermark(label){
 const view={zOrder:()=> 'bottom',renderer:()=>({draw:target=>target.useMediaCoordinateSpace(({context:ctx,mediaSize:size})=>{ctx.save();ctx.fillStyle='rgba(255,255,255,0.20)';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='700 '+Math.max(18,Math.min(44,size.width/13))+'px sans-serif';ctx.fillText(label,size.width/2,size.height/2);ctx.restore();})})};
 return {paneViews:()=>[view]};
}
const replayCharts=new Map();
layout.textContent+='#dk-replay,#dkReplayWorkspace{box-sizing:border-box;width:100%;max-width:100%;min-width:0;grid-template-columns:minmax(0,1fr)}#dk-replay>*{min-width:0;max-width:100%;box-sizing:border-box}#dkReplayWorkspace>*{min-width:0;max-width:100%;box-sizing:border-box}#dkChart .dk-replay-pane,#dkChart .dk-chart-host{box-sizing:border-box;min-width:0;max-width:100%;width:100%}#dkChart .dk-chart-host{contain:inline-size;position:relative}#dkReplayBottom #dkReplayToolbar{max-width:100%;min-width:0}#dkMarketStatus{white-space:normal;min-width:0;overflow-wrap:anywhere}';
function installChartSize(chart,host){
 let frame=0,lastWidth=-1,lastHeight=-1,disposed=false;
 const measure=()=>{frame=0;if(disposed||!host.isConnected||panels.replay.hidden)return;
  const width=Math.floor(host.clientWidth),height=Math.floor(host.clientHeight);
  if(width<=0||height<=0||(width===lastWidth&&height===lastHeight))return;
  // lockVisibleTimeRangeOnResize preserves the visible logical range. Never fit
  // the entire session or reset price zoom during an ordinary viewport resize.
  chart.resize(width,height);lastWidth=width;lastHeight=height;
 };
 const schedule=()=>{if(!disposed&&!frame)frame=requestAnimationFrame(measure);};
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;observer?.observe(host);
 window.addEventListener('resize',schedule);window.addEventListener('orientationchange',schedule);window.visualViewport?.addEventListener('resize',schedule);
 schedule();
 return {schedule,dispose(){disposed=true;observer?.disconnect();cancelAnimationFrame(frame);window.removeEventListener('resize',schedule);window.removeEventListener('orientationchange',schedule);window.visualViewport?.removeEventListener('resize',schedule);}};
}
 function syncReplayHover(origin,time){for(const other of replayCharts.values())if(other!==origin)other.inspection?.setLinkedHover(time);}
 function makeLinkedCrosshair(chart){let time=null,update=()=>{};const view={zOrder:()=> 'top',renderer:()=>({draw:target=>target.useMediaCoordinateSpace(({context:ctx,mediaSize:size})=>{if(time===null)return;const x=chart.timeScale().timeToCoordinate(time);if(!Number.isFinite(x)||x<0||x>size.width)return;ctx.save();ctx.strokeStyle='#b8aec7';ctx.globalAlpha=.85;ctx.lineWidth=1;ctx.setLineDash([4,3]);ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,size.height);ctx.stroke();ctx.restore();})})};return {attached:p=>{update=()=>p.requestUpdate();},detached:()=>{update=()=>{};},paneViews:()=>[view],set:t=>{time=t;update();}};}

function clearReplayCharts(){for(const p of replayCharts.values()){p.inspection?.clear();p.sizing?.dispose();p.chart.remove();}replayCharts.clear();$('dkChart').replaceChildren();}
function showMissingPanes(){clearReplayCharts();for(const spec of paneSpecs()){const box=el('section',undefined,'dk-replay-pane dk-missing-pane');box.dataset.slot=spec.slot;box.append(el('strong',C.optionLabel(spec.symbol)+' '+spec.frame),el('p','No matching completed candle data','dk-muted'));$('dkChart').append(box);}}
layout.textContent+='#dkChart .dk-missing-pane{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:80px;text-align:center;border:1px solid #332a40}#dkChart .dk-replay-pane .dk-record-top>strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}';
function projectionStartX(times,scale,at){
 if(!times.length)return null;
 let lo=0,hi=times.length;while(lo<hi){const mid=(lo+hi)>>1;if(times[mid]<at)lo=mid+1;else hi=mid;}
 if(lo===times.length)return null;
 const right=scale.timeToCoordinate(times[lo]);if(right==null)return null;
 if(!lo||times[lo]===at)return right;
 const left=scale.timeToCoordinate(times[lo-1]);if(left==null)return right;
 return left+(right-left)*(at-times[lo-1])/(times[lo]-times[lo-1]);
}
function makeLevelLayer(ser,chart){
 let items=[],timeline=[],requestUpdate=()=>{};
 const view={zOrder:()=> 'normal',renderer:()=>({draw:target=>target.useMediaCoordinateSpace(({context:ctx,mediaSize:size})=>{
  const w=size.width,h=size.height;ctx.save();
  for(const x of items){
   const low=ser.priceToCoordinate(x.low),high=ser.priceToCoordinate(x.high);
   if(low==null||high==null||Math.min(low,high)>h||Math.max(low,high)<0)continue;
   ctx.strokeStyle=x.color;ctx.fillStyle=x.color;ctx.lineWidth=x.width;ctx.setLineDash(x.pattern===1?[2,3]:x.pattern===2?[7,5]:x.pattern===3?[12,6]:[]);
   if(x.zone&&x.low!==x.high){const top=Math.min(low,high),height=Math.max(1,Math.abs(low-high));ctx.globalAlpha=x.opacity;ctx.fillRect(0,top,w,height);ctx.globalAlpha=0.8;ctx.strokeRect(0,top,w,height);if(x.label&&top>=0&&top<h-12){ctx.globalAlpha=1;ctx.font='11px sans-serif';ctx.fillText(x.label,8,top+12);}}
   else {const scale=chart.timeScale(),start=x.projectionDate?projectionStartX(timeline,scale,x.effectiveAt/1000):0;if(start==null||start>=w)continue;let right=w;if(x.finite){const end=projectionStartX(timeline,scale,x.endAt/1000);if(end!=null)right=Math.min(w,end);else{const last=timeline.at(-1),lastX=last==null?null:scale.timeToCoordinate(last);if(lastX!=null)right=Math.min(w,lastX+6);}if(right<=Math.max(0,start))continue;}ctx.globalAlpha=Math.max(0,Math.min(1,x.opacity??0.85));if(ctx.globalAlpha===0)continue;for(const y of x.low===x.high?[low]:[high,low]){if(y<0||y>h)continue;ctx.beginPath();ctx.moveTo(Math.max(0,start),y);ctx.lineTo(right,y);ctx.stroke();if(x.finite&&x.priceLabel&&right-Math.max(0,start)>45){ctx.save();ctx.font='600 10px sans-serif';ctx.textBaseline='middle';const tw=ctx.measureText(x.priceLabel).width+6,tx=Math.max(Math.max(0,start)+2,right-tw-3);ctx.fillStyle='#0e0b15';ctx.fillRect(tx,y-7,tw,14);ctx.fillStyle=x.color;ctx.fillText(x.priceLabel,tx+3,y);ctx.restore();}}}
   if(x.trade&&x.label){ctx.globalAlpha=1;ctx.textBaseline='alphabetic';ctx.font='11px sans-serif';if(high>=12&&high<h)ctx.fillText(x.label+(x.high!==x.low?' UB':''),8,high-4);if(x.high!==x.low&&low>=12&&low<h)ctx.fillText(x.label+' LB',8,low-4);}
  }
  ctx.restore();
 })})};
 return {attached:p=>{requestUpdate=()=>p.requestUpdate();},detached:()=>{requestUpdate=()=>{};},paneViews:()=>[view],setItems:(next,times)=>{items=next;if(times)timeline=times;requestUpdate();}};
}

// Replay inspection only uses the candle objects actually published to the series.
function replayHoverCandle(revealed,time){if(!Number.isFinite(time))return null;const b=revealed.get(time);return b&&[b.open,b.high,b.low,b.close].every(Number.isFinite)?b:null;}
function measurementText(a,b,symbol){
 if(!a||!b||![a.price,b.price,a.time,b.time,a.logical,b.logical].every(Number.isFinite))return null;
 const delta=b.price-a.price,rounded=Math.round(delta*100)/100,pct=a.price===0?null:delta/a.price*100,sign=n=>n>0?'+':'',elapsed=Math.abs(b.time-a.time),h=Math.floor(elapsed/3600),m=Math.floor(elapsed%3600/60),sec=Math.floor(elapsed%60);
 const duration=[h?h+'h':null,m?m+'m':null,sec||(!h&&!m)?sec+'s':null].filter(Boolean).join(' ');
 const slots=Math.abs(Math.round(b.logical)-Math.round(a.logical)),unit=['NQ','SPX'].includes(symbol)?' pts':'';
 return {delta,lines:[sign(rounded)+rounded.toFixed(2)+unit+(pct===null?'':' ('+sign(pct)+pct.toFixed(2)+'%)'),slots+' bar slot'+(slots===1?'':'s')+' · '+duration]};
}
function makeReplayMeasureLayer(chart,series,symbol){
 let start=null,end=null,update=()=>{};
 const view={zOrder:()=> 'top',renderer:()=>({draw:target=>target.useMediaCoordinateSpace(({context:ctx,mediaSize})=>{
  const result=measurementText(start,end,symbol);if(!result)return;
  const scale=chart.timeScale(),x1=scale.logicalToCoordinate(start.logical),x2=scale.logicalToCoordinate(end.logical),y1=series.priceToCoordinate(start.price),y2=series.priceToCoordinate(end.price);
  if(![x1,x2,y1,y2].every(Number.isFinite))return;
  const w=mediaSize.width,h=mediaSize.height,c=result.delta<0?'#fb7185':'#60a5fa',left=Math.min(x1,x2),top=Math.min(y1,y2),right=Math.max(x1,x2),bottom=Math.max(y1,y2);
  ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
  ctx.fillStyle=c;ctx.globalAlpha=.14;ctx.fillRect(left,top,Math.max(1,right-left),Math.max(1,bottom-top));ctx.globalAlpha=.95;ctx.strokeStyle=c;ctx.lineWidth=1;
  ctx.strokeRect(left,top,Math.max(1,right-left),Math.max(1,bottom-top));ctx.setLineDash([4,3]);ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle=c;for(const [x,y] of [[x1,y1],[x2,y2]]){ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fill();}
  ctx.font='600 11px sans-serif';const boxW=Math.min(Math.max(1,w-6),Math.max(...result.lines.map(line=>ctx.measureText(line).width))+14),boxH=34;
  const bx=Math.max(3,Math.min(w-boxW-3,(x1+x2)/2-boxW/2)),by=Math.max(2,Math.min(h-boxH-2,top-boxH-5));
  ctx.globalAlpha=.96;ctx.fillStyle='#182238';ctx.fillRect(bx,by,boxW,boxH);ctx.strokeStyle=c;ctx.strokeRect(bx,by,boxW,boxH);ctx.fillStyle='#f4f6ff';
  ctx.textAlign='center';ctx.textBaseline='middle';result.lines.forEach((line,i)=>ctx.fillText(line,bx+boxW/2,by+10+i*14,Math.max(1,boxW-8)));ctx.restore();
 })})};
 return {attached:p=>{update=()=>p.requestUpdate();},detached:()=>{update=()=>{};},paneViews:()=>[view],set:(a,b)=>{start=a;end=b;update();}};
}
function installReplayInspection(p,spec,host,readout,measureButton){
 const {chart,series}=p,layer=makeReplayMeasureLayer(chart,series,spec.symbol);
 series.attachPrimitive(layer);const linked=makeLinkedCrosshair(chart);series.attachPrimitive(linked);
 let hoverTime=null,anchor=null,end=null,pointerId=null,armed=false,priorTouch=host.style.touchAction;
 p.revealed=new Map();
 const price=v=>Number.isFinite(v)?v.toFixed(2):'—';
 function showOHLC(){
  const b=replayHoverCandle(p.revealed,hoverTime),heading=b?C.etInput(b.time*1000).slice(11,spec.frame==='5s'?19:16)+' ET'+(b.developing?' · developing':''):hoverTime!==null?'No revealed candle':'Hover a candle';
  readout.dataset.tone=b?b.close>=b.open?'up':'down':'neutral';
  readout.querySelector('.dk-ohlc-time').textContent=heading;
  for(const [label,key] of [['O','open'],['H','high'],['L','low'],['C','close']])readout.querySelector('[data-ohlc="'+label+'"]').textContent=label+' '+price(b?.[key]);
 }
 function setLinkedHover(time){let bar=null;if(Number.isFinite(time)&&cursor!==null&&time<cursor){const seconds=C.frameSeconds(spec.frame),start=seconds<=60?Math.floor(time/seconds)*seconds:C.bucket(time,seconds/60);bar=replayHoverCandle(p.revealed,start)||window.DKTradePlan.containingBar(p.revealed,time,seconds,cursor);}hoverTime=bar?.time??null;linked.set(hoverTime);showOHLC();}
 function hover(param){const t=param?.point&&Number.isFinite(param.time)&&cursor!==null&&param.time<cursor?param.time:null;hoverTime=replayHoverCandle(p.revealed,t)?t:null;linked.set(null);showOHLC();syncReplayHover(p,hoverTime);}
 chart.subscribeCrosshairMove(hover);
 host.addEventListener('pointerleave',()=>{hoverTime=null;linked.set(null);showOHLC();syncReplayHover(p,null);});
 function buttonState(){measureButton.setAttribute('aria-pressed',String(armed||pointerId!==null));host.classList.toggle('dk-measuring',armed||pointerId!==null);host.style.touchAction=armed||pointerId!==null?'none':priorTouch;}
 function finishPointer(){
  const id=pointerId;pointerId=null;armed=false;buttonState();
  if(id!==null){try{if(host.hasPointerCapture(id))host.releasePointerCapture(id);}catch{}}
 }
 function clear(){finishPointer();anchor=end=null;layer.set(null,null);}
 function setData(revealed,{reset=false}={}){
  p.revealed=revealed;
  if(reset){clear();hoverTime=null;linked.set(null);}
  showOHLC();
 }
 function point(e,clamp=false){
  const rect=host.getBoundingClientRect(),size=chart.paneSize(0);
  if(!(size.width>0&&size.height>0)||!p.revealed.size)return null;
  let x=e.clientX-rect.left,y=e.clientY-rect.top;
  if(!clamp&&(x<0||y<0||x>=size.width||y>=size.height))return null;
  x=Math.max(0,Math.min(size.width-1,x));y=Math.max(0,Math.min(size.height-1,y));
  const ts=chart.timeScale(),logical=ts.coordinateToLogical(x),time=ts.coordinateToTime(x),value=series.coordinateToPrice(y);
  if(![logical,time,value].every(Number.isFinite))return null;
  // A ruler can measure arbitrary chart prices, but anchors must use revealed candle time slots.
  if(!p.revealed.has(time))return null;
  return {logical,time,price:value};
 }
 function block(e){if(e.cancelable)e.preventDefault();e.stopImmediatePropagation();}
 measureButton.onclick=()=>{if(armed||pointerId!==null){clear();return;}clear();armed=true;buttonState();};
 host.addEventListener('pointerdown',e=>{
  if(e.isPrimary===false||e.button!==0||pointerId!==null)return;
  if(!e.shiftKey&&!armed){if(anchor)clear();return;}
  const a=point(e);if(!a)return;
  block(e);stopPlay();anchor=end=a;pointerId=e.pointerId;armed=false;buttonState();layer.set(anchor,end);
  try{host.setPointerCapture(pointerId);}catch{}
 },{capture:true,passive:false});
 host.addEventListener('pointermove',e=>{if(pointerId!==e.pointerId)return;block(e);const b=point(e,true);if(b){end=b;layer.set(anchor,end);hoverTime=b.time;showOHLC();}},{capture:true,passive:false});
 host.addEventListener('pointerup',e=>{if(pointerId!==e.pointerId)return;block(e);const b=point(e,true);if(b){end=b;layer.set(anchor,end);}finishPointer();},{capture:true,passive:false});
 host.addEventListener('pointercancel',e=>{if(pointerId===e.pointerId)clear();});
 host.addEventListener('lostpointercapture',e=>{if(pointerId===e.pointerId)finishPointer();});
 p.inspection={setData,clear,setLinkedHover};
 showOHLC();
}

layout.textContent+='#dkChart .dk-ohlc{display:flex;flex-wrap:wrap;align-items:center;column-gap:8px;row-gap:1px;min-height:16px;padding:1px 2px 3px;font-size:11px;font-variant-numeric:tabular-nums;color:#c9bedb;line-height:1.2}#dkChart .dk-ohlc span{white-space:nowrap}#dkChart .dk-ohlc-time{color:#a99cbc}#dkChart .dk-ohlc[data-tone=up] [data-ohlc]{color:#86efac}#dkChart .dk-ohlc[data-tone=down] [data-ohlc]{color:#fda4af}#dkChart .dk-measure-button[aria-pressed=true]{background:#364c78;border-color:#93c5fd;color:white}#dkChart .dk-chart-host.dk-measuring{cursor:crosshair;touch-action:none}@media(max-width:480px){#dkChart .dk-ohlc{font-size:9px;column-gap:4px}#dkChart .dk-pane-tools button.dk-measure-button::after{content:"↔";font-size:13px}}';
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||panels.replay.hidden||e.target?.closest?.('input,textarea,select,dialog,[contenteditable=true]')||document.querySelector('dialog[open]'))return;for(const p of replayCharts.values())p.inspection?.clear();});
function chartPane(L,spec){
 const key=spec.slot+'|'+spec.symbol+'|'+spec.frame,existing=replayCharts.get(key);if(existing)return existing;
 const wrap=el('section',undefined,'dk-replay-pane');wrap.dataset.slot=spec.slot;
 const head=el('div',undefined,'dk-record-top'),title=el('strong',C.optionLabel(spec.symbol)+' '+spec.frame),tools=el('div',undefined,'dk-pane-tools'),framePick=el('select'),fit=el('button','Fit price'),measure=el('button','Measure','dk-measure-button');framePick.setAttribute('aria-label',C.optionLabel(spec.symbol)+' chart timeframe');fit.type=measure.type='button';measure.title='Shift + drag to measure, or tap Measure. Escape clears.';measure.setAttribute('aria-label','Measure price and time (Shift + drag)');measure.setAttribute('aria-pressed','false');tools.append(framePick,fit,measure);head.append(title,tools);
 const ohlc=el('div',undefined,'dk-ohlc');ohlc.append(el('span','Hover a candle','dk-ohlc-time'));for(const name of ['O','H','L','C']){const value=el('span',name+' —');value.dataset.ohlc=name;ohlc.append(value);}const host=el('div',undefined,'dk-chart-host');wrap.append(head,ohlc,host);$('dkChart').append(wrap);
 const chart=L.createChart(host,{autoSize:false,width:Math.max(1,host.clientWidth),height:Math.max(1,host.clientHeight),crosshair:{mode:L.CrosshairMode.Normal},layout:{background:{type:'solid',color:'#0e0b15'},textColor:'#c9bedb',attributionLogo:true},grid:{vertLines:{color:'#211a2b'},horzLines:{color:'#211a2b'}},timeScale:{timeVisible:true,secondsVisible:spec.frame==='5s',rightOffset:5,shiftVisibleRangeOnNewBar:false,allowShiftVisibleRangeOnWhitespaceReplacement:false,lockVisibleTimeRangeOnResize:true,tickMarkFormatter:(t,type)=>C.tickET(t,type,spec.frame)},localization:{timeFormatter:t=>typeof t==='number'?C.etInput(t*1000).replace('T',' ')+' ET':String(t)}});
 const series=chart.addSeries(L.CandlestickSeries,{upColor:'#22c55e',downColor:'#ef4444',wickUpColor:'#22c55e',wickDownColor:'#ef4444',borderVisible:false,priceFormat:{type:'price',precision:2,minMove:spec.symbol==='NQ'?0.25:0.01}});
 const layer=makeLevelLayer(series,chart);series.attachPrimitive(makeWatermark(C.optionLabel(spec.symbol)+' '+spec.frame));series.attachPrimitive(layer);
 const state={chart,series,layer,wrap,title,framePick,frameChoiceKey:null,full:[],minutes:[],timeline:[],source:null,minuteSource:null,day:null,lastRenderKey:null,markKey:null,fillPrimitive:null,executionLines:[],initialized:false};
 framePick.onchange=()=>{const next=framePick.value;if(next===paneFrames[spec.slot])return;stopPlay();paneFrames[spec.slot]=next;renderChart(false,false);};
 fit.onclick=()=>chart.priceScale('right').setAutoScale(true);
 installReplayInspection(state,spec,host,ohlc,measure);
 state.sizing=installChartSize(chart,host);replayCharts.set(key,state);return state;
}
function refreshPaneFrameChoices(p,spec){
 const id=spec.id;
 const frames=CANDLE_FRAMES.filter(frame=>sourceForPane(spec.symbol,frame,id));
 if(!frames.includes(spec.frame))frames.push(spec.frame);
 const signature=spec.frame+'|'+frames.join(',');
 if(p.frameChoiceKey===signature)return;p.frameChoiceKey=signature;
 opt(p.framePick,frames.map(v=>({label:v,value:v})));p.framePick.value=spec.frame;
}
function styleLevel(x,trade=false){
 if(x.projectionDate){if(!secretSauceEnabled())return null;return R.projectionStyle(x,{opacity:secretSauceOpacity(),width:1.5});}
 const style=levelStyleFor(x);if(style.hidden)return null;
 return {...x,trade,zone:isZone(x.kind),color:style.color||colors[x.kind]||'#94a3b8',width:Math.min(4,Math.max(1,style.width||1)),pattern:style.pattern??(x.kind==='Personal S/R'?1:2),opacity:levelOpacity(x.kind,style)};
}
function tradeRangeReference(r,source){
 const t=r.brokerMatch?.trade;
 if(source.symbol==='NQ'&&t?.instrument==='Futures'&&/^(MNQ|NQ)/i.test(t.contract||'')&&Number.isFinite(t.entryPrice)&&C.priceSymbol(t.entryPrice)==='NQ')return t.entryPrice;
 if(source.symbol==='NQ'&&Number.isFinite(r.fills?.entryPrice)&&C.priceSymbol(r.fills.entryPrice)==='NQ')return r.fills.entryPrice;
 const cut=cutoffOf(r)/1000,minute=datasets.find(x=>x.symbol===source.symbol&&x.source===source.source&&(x.timeframe||'1m')==='1m')||datasets.find(x=>x.symbol===source.symbol&&x.source===source.source&&x.timeframe==='5s');
 if(!minute)return null;
 const last=paneBars({...minute,bars:minute.bars.filter(b=>b.time>=cut-420&&b.time<=cut)},'1m',cut).at(-1);
 return last&&last.time+60<=cut&&cut-last.time-60<=300?last.close:null;
}
function rangeDrawings(range,reference){
 const known=Number.isFinite(reference),below=known&&range.upper<reference;
 const ub=known?(below?'#22c55e':'#ef4444'):'#9ca3af',lb=known?(below?'#ef4444':'#22c55e'):'#9ca3af';
 return [[range.upper,ub,'Range UB'],[range.lower,lb,'Range LB']].map(([price,color,label])=>({symbol:range.symbol,kind:'Relevant range',label,low:price,high:price,trade:true,zone:false,color,width:2,pattern:2,opacity:0.85}));
}
function selectedTradeLevels(r,source,levelCut,currentMap,cutoff){
 if(!r||!source)return [];
 const list=[],historicalFields=r.plan?.at<=levelCut?r.plan.fields:(!r.retrospective&&r.recordedAt<=levelCut?r.fields:null);
 const fields=currentMap?currentDetails(r):historicalFields;
 const range=relevantRange(fields);
 if(range&&range.symbol===source.symbol)list.push(...rangeDrawings(range,tradeRangeReference(r,source)));
 const refs=currentMap?(latestDetails(r)?fields.paReferences||[]:[...(r.plan?.fields?.paReferences||[]),...(fields.paReferences||[])]):historicalFields?.paReferences||[];
 for(const ref of [...new Map(refs.map(x=>[[x.symbol,x.at,x.significance].join('|'),x])).values()]){
  if(ref.symbol!==source.symbol||ref.at+60000>cutoff*1000||(!currentMap&&ref.recordedAt>levelCut))continue;
  const raw1=datasets.find(x=>x.symbol===source.symbol&&x.source===source.source&&(x.timeframe||'1m')==='1m'),raw5=datasets.find(x=>x.symbol===source.symbol&&x.source===source.source&&x.timeframe==='5s');
  const b=raw1?.bars.find(x=>x.time===ref.at/1000&&!x.edge)|| (raw5?paneBars(raw5,'1m',ref.at/1000+60).find(x=>x.time===ref.at/1000):null);if(!b)continue;
  const kind=ref.significance.endsWith('High')?'IH':'IL',price=kind==='IH'?b.high:b.low;
  // Trade references are dedicated neutral dotted lines, independent of persistent IH/IL styling.
  list.push({symbol:source.symbol,kind,low:price,high:price,label:ref.significance+' '+ref.date+' '+ref.time,trade:true,zone:false,color:'#9ca3af',width:1,pattern:1,opacity:0.85});
 }
 return list;
}
let preparedProjection=null,previewProjection=null,projectionNotice='',projectionSelectionKey='';
const OR_MINUTES=10,OR_OFFSETS=[-6,-5,-3,-2,-1,0,1,2,3,5,6],OR_MODEL='half-range-v2-10m';
function openingRange(dataset,day){
 if(!dataset||!/^(\d{4})-\d\d-\d\d$/.test(day)||day>C.etDate())return null;
 const start=C.fromET(day+'T09:30:00')/1000,end=start+OR_MINUTES*60;
 if(Date.now()<end*1000)return null;
 const slice={...dataset,bars:dataset.bars.filter(b=>b.time>=start&&b.time<end)};
 const bars=paneBars(slice,'1m',end);
 if(bars.length!==OR_MINUTES||!bars.every((b,i)=>b.time===start+i*60&&!b.edge&&Number.isFinite(b.high)&&Number.isFinite(b.low)&&b.high>=b.low))return null;
 return {high:Math.max(...bars.map(b=>b.high)),low:Math.min(...bars.map(b=>b.low)),effectiveAt:end*1000};
}
function projectionRows(day,high,low,source){
 if(!/^\d{4}-\d\d-\d\d$/.test(day)||day>C.etDate()||C.priceSymbol(high)!=='NQ'||C.priceSymbol(low)!=='NQ'||high<=low||!source)throw Error('Invalid opening-range data.');
 const mid=(high+low)/2,increment=(high-low)/2,effectiveAt=C.fromET(day+'T09:40:00');
 return OR_OFFSETS.map(k=>{
  const price=Math.round((mid+k*increment)*4)/4,tag=k===0?'mid':k===1?'ORH':k===-1?'ORL':(k>0?'+':'')+k;
  return {symbol:'NQ',kind:'Secret Sauce',label:'OR model '+tag+' '+day,low:price,high:price,key:['NQ','OR projection',day,tag].join('|'),projectionDate:day,projectionTag:tag,projectionModel:OR_MODEL,projectionWindow:OR_MINUTES,projectionSource:source,projectionHigh:high,projectionLow:low,projectionVerifiedRange:true,effectiveAt};
 });
}
function projectionDataset(day){
 const selected=selectedSource('NQ');if(!selected)return null;
 const choices=datasets.filter(x=>x.symbol==='NQ'&&x.source===selected.source&&sourceCanFrame(x,'1m')&&sourceCoverage(x,day)>0).sort((a,b)=>Number(b.timeframe==='1m')-Number(a.timeframe==='1m'));
 // Do not mix different contracts or providers to reconstruct the opening range.
 for(const dataset of choices){const range=openingRange(dataset,day);if(range)return {dataset,range};}
 return null;
}
function readProjection(){
 const day=replayDay();if(!/^\d{4}-\d\d-\d\d$/.test(day)||day>C.etDate())throw Error('Select a valid replay date.');
 const effectiveAt=C.fromET(day+'T09:40:00');if(Date.now()<effectiveAt)throw Error('The opening range is not complete until 9:40 ET.');
 const match=projectionDataset(day);
 if(!match)throw Error('Need all ten complete NQ 1m candles from 9:30 to 9:39 ET for '+day+' (or complete 5s data). Missing/edge bars cannot be guessed.');
 const {dataset,range}=match,high=range.high,low=range.low,source=dataset.source;
 return {day,high,low,source,effectiveAt,rows:projectionRows(day,high,low,source)};
}
function currentProjectionRows(day){return savedMapLevels(Date.now(),true).filter(x=>x.projectionDate===day);}
function projectionSignature(p){return p?[p.day,p.source,p.high,p.low,p.effectiveAt].join('|'):'';}
function sameProjectionSelection(p){return !!p&&p.day===replayDay()&&p.source===selectedSource('NQ')?.source;}
function projectionIsVisible(x,source,cutoff,day){
 return x.projectionDate===day&&x.projectionWindow===OR_MINUTES&&(!x.projectionSource||x.projectionSource===source.source)&&x.effectiveAt<=cutoff*1000;
}
function projectionDescription(p){
 const ready=cursor!==null&&cursor*1000>=p.effectiveAt;
 return ready?'ORH '+p.high.toFixed(2)+' · ORL '+p.low.toFixed(2)+' · half-range '+((p.high-p.low)/2).toFixed(2)+' pts · '+p.rows.length+' candle-derived levels.':'Opening range prepared for '+p.day+'. Prices and lines are hidden until replay reaches 9:40 ET.';
}
function refreshProjectionControls(){
 syncSSControls();
 const day=replayDay(),selected=selectedSource('NQ'),selectionKey=day+'|'+(selected?.source||'');
 if(projectionSelectionKey&&selectionKey!==projectionSelectionKey)projectionNotice='';projectionSelectionKey=selectionKey;
 if(preparedProjection&&!sameProjectionSelection(preparedProjection)){preparedProjection=null;previewProjection=null;projectionNotice='';}
 if(previewProjection&&!sameProjectionSelection(previewProjection))previewProjection=null;
 $('dkORPreview').disabled=!preparedProjection;$('dkORSave').disabled=!previewProjection;
 const saved=currentProjectionRows(day),matching=saved.filter(x=>x.projectionWindow===OR_MINUTES&&(!x.projectionSource||x.projectionSource===selected?.source));
 const auto=automaticProjection();const status=!secretSauceEnabled()?'Secret Sauce hidden.':auto?projectionDescription(auto):'Need ten complete NQ opening-range minutes; no projection guessed.';
 tell('dkORStatus',projectionNotice?projectionNotice+' '+status:status);
}
$('dkORRead').onclick=()=>{
 try{preparedProjection=readProjection();previewProjection=null;projectionNotice='';refreshReplayOverlays();refreshProjectionControls();}
 catch(e){preparedProjection=null;previewProjection=null;projectionNotice=e.message;refreshReplayOverlays();refreshProjectionControls();}
};
$('dkORPreview').onclick=()=>{
 if(!preparedProjection||!sameProjectionSelection(preparedProjection))return;
 try{
  const fresh=readProjection();if(projectionSignature(fresh)!==projectionSignature(preparedProjection))throw Error('Opening-range data changed. Read from candles again.');
  previewProjection=preparedProjection;projectionNotice='';refreshReplayOverlays();refreshProjectionControls();
  
 }catch(e){preparedProjection=null;previewProjection=null;projectionNotice=e.message;refreshReplayOverlays();refreshProjectionControls();}
};
$('dkORSave').onclick=()=>{
 if(!previewProjection||!sameProjectionSelection(previewProjection))return;
 try{
  const p=readProjection();if(projectionSignature(p)!==projectionSignature(previewProjection))throw Error('Opening-range data changed. Read and preview again.');
  const old=currentProjectionRows(p.day),keys=new Set(p.rows.map(x=>x.key));
  const already=old.length===p.rows.length&&p.rows.every(x=>old.some(y=>y.key===x.key&&y.low===x.low&&y.high===x.high&&y.effectiveAt===x.effectiveAt&&y.projectionSource===x.projectionSource&&y.projectionModel===OR_MODEL&&y.projectionVerifiedRange));
  if(!already){
   const now=Date.now(),events=[...old.filter(x=>!keys.has(x.key)).map(x=>version(x,now,true)),...p.rows.map(x=>({...version(x,x.effectiveAt),timing:'reconstructed_from_complete_opening_candles'}))];
   if(!persist({...store,levels:[...store.levels,...events]}))return;
  }
  preparedProjection=null;previewProjection=null;projectionNotice='Saved. Earlier versions retained; sync automatic.';
  if(location.hash.startsWith('#or='))history.replaceState(null,'',location.pathname+location.search);
  refreshLevels();refreshReplayOverlays();refreshProjectionControls();
 }catch(e){projectionNotice=e.message;refreshProjectionControls();}
};
// Preserve old projection links, but never treat URL-provided prices as verified candles.
function loadProjectionLink(){
 const raw=location.hash.slice(1);if(!raw.startsWith('or='))return;
 const [day]=decodeURIComponent(raw.slice(3)).split(',');if(!/^\d{4}-\d\d-\d\d$/.test(day))return;
 show('replay');$('dkReplayDay').value=day;$('dkReplayDay').onchange();$('dkORPanel').open=true;$('dkORRead').onclick();$('dkORPanel').scrollIntoView({block:'start'});
}
function replayOverlayContext(r,cutoff){
 const levelCut=focusedReview&&r?cutoffOf(r):cutoff*1000,currentMap=$('dkOverlayMode').value!=='historical';
 const scope=['all','persistent','trade','none'].includes($('dkOverlayScope').value)?$('dkOverlayScope').value:'all';
 return {r,cutoff,levelCut,currentMap,scope,levels:scope==='all'||scope==='persistent'?savedMapLevels(currentMap?Date.now():levelCut,currentMap):[]};
}
let autoProjectionCache=null;
function automaticProjection(){const d=selectedSource('NQ'),day=replayDay();if(!d||!day)return null;const refs=datasets.filter(x=>x.symbol==='NQ'&&x.source===d.source);if(autoProjectionCache?.day===day&&autoProjectionCache.source===d.source&&autoProjectionCache.refs.length===refs.length&&refs.every((x,i)=>x===autoProjectionCache.refs[i]))return autoProjectionCache.value;let value=null;try{value=readProjection();}catch(e){}autoProjectionCache={day,source:d.source,refs,value};return value;}
function replayDrawings(source,ctx){
 if(!source||C.optionFromKey(source.symbol)||ctx.scope==='none')return [];
 const drawings=[];
 if(ctx.scope==='all'||ctx.scope==='persistent'){
  const candidates=ctx.levels.filter(x=>x.symbol===source.symbol&&C.validMarketPrice(source.symbol,x.low)&&C.validMarketPrice(source.symbol,x.high)&&!x.projectionDate);
  if(source.symbol==='NQ'&&secretSauceEnabled()){const auto=automaticProjection();if(auto&&auto.source===source.source&&ctx.cutoff*1000>=auto.effectiveAt)candidates.push(...auto.rows);}
  for(const x of uniqueActive(candidates)){const item=styleLevel(x);if(item)drawings.push(item);}
 }
 if(ctx.scope==='all'||ctx.scope==='trade')drawings.push(...selectedTradeLevels(ctx.r,source,ctx.levelCut,ctx.currentMap,ctx.cutoff));
 return drawings;
}
function overlaySummary(ctx,count){const el=$('dkOverlayStatus');if(el)el.textContent='';refreshProjectionControls();}
function refreshReplayOverlays(){
 if(cursor===null)return;
 const ctx=replayOverlayContext(selectedRecord(),cursor);let count=0;
 for(const p of replayCharts.values()){const drawings=replayDrawings(p.source,ctx);p.layer.setItems(drawings,p.timeline);count+=drawings.length;}
 overlaySummary(ctx,count);
}
function setReplayMarks(p,marks,selected){
 const key=JSON.stringify([selected,marks]);if(p.markKey===key)return;
 if(p.fillPrimitive)p.series.detachPrimitive(p.fillPrimitive);
 for(const line of p.executionLines)p.series.removePriceLine(line);
 p.executionLines=[];p.fillPrimitive=null;p.markKey=key;
 if(marks.length){p.fillPrimitive=makeFillMarks(p.chart,p.series,marks);p.series.attachPrimitive(p.fillPrimitive);if(selected)for(const m of marks)if(m.price!==null)p.executionLines.push(p.series.createPriceLine({price:m.price,color:m.color,lineWidth:1,lineStyle:0,axisLabelVisible:true,title:m.label}));}
}
function positionReplayPane(p,bars,r,cutoff,frame,bounds,fullSession){
 if(!bars.length)return;
 const ts=p.chart.timeScale();p.chart.priceScale('right').setAutoScale(true);
 if(focusedReview&&r){const entry=cutoffOf(r)/1000,last=(r.brokerMatch?.trade?.exitAt||r.fills?.exits?.at(-1)?.at||cutoffOf(r))/1000,pad=25*C.frameSeconds(frame),from=entry-pad,to=Math.min(cutoff,Math.max(entry+18*C.frameSeconds(frame),last+12*C.frameSeconds(frame)));if(to>from){ts.setVisibleRange({from,to});return;}}
 if(fullSession){const from=bounds.start,to=Math.min(bounds.end,cutoff);if(to>from){ts.setVisibleRange({from,to});return;}}
 const lastIndex=bars.length-1;ts.setVisibleLogicalRange({from:Math.max(0,lastIndex-85),to:lastIndex+12});
}
async function renderChart(fullSession=false,resetView=false){
 const run=++renderSeq,specs=paneSpecs(),r=selectedRecord();
 if(!specs.some(x=>x.source)){showMissingPanes();return tell('dkReplayStatus','No matching candle data. Use Market data uploads below.');}
 if(cursor===null)return;
 try{
  const L=await getChartLib();if(run!==renderSeq||panels.replay.hidden)return;
  const root=$('dkChart');for(const n of root.querySelectorAll('.dk-missing-pane'))n.remove();
  const keys=new Set(specs.map(x=>x.slot+'|'+x.symbol+'|'+x.frame));for(const [key,p] of replayCharts)if(!keys.has(key)){p.inspection?.clear();p.sizing?.dispose();p.chart.remove();p.wrap.remove();replayCharts.delete(key);}
  const cutoff=cursor,overlayCtx=replayOverlayContext(r,cutoff),executionRecords=replayExecutionRecords(),bounds=sessionBounds();
  let count=0,markerCount=0,overlayCount=0,missingMarks=0,priceMismatch=0;
  for(const spec of specs){
   const p=chartPane(L,spec),chart=p.chart,s=p.series,frame=spec.frame,seconds=C.frameSeconds(frame),source=spec.source; // separate chart + axes for each pane
   const minuteSource=seconds>60&&source?datasets.find(d=>d.symbol===source.symbol&&d.source===source.source&&(d.timeframe||'1m')==='1m')||datasets.find(d=>d.symbol===source.symbol&&d.source===source.source&&d.timeframe==='5s'):null;
   const changed=p.source!==source||p.minuteSource!==minuteSource||p.day!==replayDay(),reset=resetView||p.source?.id!==source?.id||p.day!==replayDay()||!p.initialized;
   const ts=chart.timeScale(),ps=chart.priceScale('right'),logical=!reset?ts.getVisibleLogicalRange():null,visibleTime=!reset&&changed?ts.getVisibleRange():null,price=!reset?ps.getVisibleRange():null;
   if(changed){
    p.source=source;p.minuteSource=minuteSource;p.day=replayDay();p.full=source?paneBars(source,frame,bounds.end):[];
    p.minutes=minuteSource?paneBars(minuteSource,'1m',bounds.end):[];
    p.timeline=[...new Set([...p.full.map(b=>b.time),...p.minutes.map(b=>C.bucket(b.time,seconds/60))])].sort((a,b)=>a-b);
    p.lastRenderKey=null;
   }
   const bars=p.full.filter(b=>b.time+seconds<=cutoff),partial=seconds>60?C.developingBar(p.minutes,seconds/60,cutoff):null;
   if(partial&&!bars.some(b=>b.time===partial.time))bars.push(partial);
   bars.sort((a,b)=>a.time-b.time);count+=bars.length;
   p.title.textContent=C.optionLabel(spec.symbol)+' '+frame+(spec.symbol==='SPX'?(source?' · '+(C.spxSourceSession(source)==='cash'?'cash':C.spxSourceSession(source)==='noncash'?'CFD / non-cash':'unverified'):' · '+(r&&C.spxSessionAt(Math.min(C.tradeDataWindow(r)?.last??Infinity,Math.max(C.tradeDataWindow(r)?.entry??0,cutoff*1000)))==='noncash'?'CFD required':'cash required')):'')+(source&&bars.length?(partial?' · developing':''):' · no data');p.title.title=source?.source||'No matching data';refreshPaneFrameChoices(p,spec);
   const key=bars.length+'|'+(bars.at(-1)?.time||0)+'|'+(partial?cutoff:'closed');
   if(p.lastRenderKey!==key||changed){
    // All future slots contain time only. The current higher-TF candle contains
    // only the revealed minute prefix, never OHLC from its eventual close.
    const known=new Map(bars.map(b=>[b.time,b]));
    p.inspection.setData(known,{reset:changed||reset||p.lastRenderKey!==key});
    if(price&&!reset)ps.setAutoScale(false);
    s.setData(p.timeline.map(time=>known.get(time)||{time}));
    p.lastRenderKey=key;
    if(visibleTime&&!reset)ts.setVisibleRange(visibleTime);else if(logical&&!reset)ts.setVisibleLogicalRange(logical);
    if(price&&!reset)ps.setVisibleRange(price);
   }
   if(reset&&p.lastRenderKey===key)p.inspection.clear();
   const drawings=replayDrawings(source,overlayCtx);
   p.layer.setItems(drawings,p.timeline);overlayCount+=drawings.length;
   const marks=[];
   if(source)for(const record of executionRecords){
    const points=C.executionPoints(record,spec.symbol);
 for(const point of points){const {at,price:px,entry,label,up}=point;if(!Number.isFinite(at)||at>=cutoff*1000)continue;const bar=C.markerBar(bars,at,seconds);if(!bar){if(at+seconds*1000<=cutoff*1000)missingMarks++;continue;}if(bar.developing&&Math.floor(at/60000)*60+60>cutoff)continue;if(Number.isFinite(px)&&(px<bar.low-0.01||px>bar.high+0.01))priceMismatch++;marks.push({time:bar.time,at,price:Number.isFinite(px)?px:null,high:bar.high,low:bar.low,up,entry,label:label+(point.uncertain?' ?':''),color:entry?'#34d399':'#fb7185'});markerCount++;}
 }
 setReplayMarks(p,marks,!!r);
   if(reset&&bars.length){positionReplayPane(p,bars,r,cutoff,frame,bounds,fullSession);p.initialized=true;}
   else if(!reset&&logical){const after=ts.getVisibleLogicalRange();if(!visibleTime&&(!after||Math.abs(after.from-logical.from)>0.001||Math.abs(after.to-logical.to)>0.001))ts.setVisibleLogicalRange(logical);if(price){const afterPrice=ps.getVisibleRange();if(!afterPrice||Math.abs(afterPrice.from-price.from)>0.0001||Math.abs(afterPrice.to-price.to)>0.0001)ps.setVisibleRange(price);}}
   // Never reparent a mounted chart during playback or overlay changes.
   if(root.children[specs.indexOf(spec)]!==p.wrap)root.insertBefore(p.wrap,root.children[specs.indexOf(spec)]||null);
  }
  overlaySummary(overlayCtx,overlayCount);
  tell('dkReplayStatus',(focusedReview?'Review · entry '+C.etInput(cutoffOf(r)).slice(11,19):'Replay · '+C.etInput(cutoff*1000).slice(11,19))+' ET'+(missingMarks?' · '+missingMarks+' unmatched fills':'')+(priceMismatch?' · '+priceMismatch+' fills outside candle range':''));
 }catch(e){tell('dkReplayStatus','Replay: '+e.message);}
}
$('dkBlind').onclick=()=>{const r=selectedRecord(),d=selectedDatasets();if(!r||!d.length)return tell('dkReplayStatus','Select a record and import candles first.');const packet=C.blindPacket(r,d,store.levels);download(fileFor(packet,'DK-blind-'+r.id+'.json'));tell('dkReplayStatus','Blind packet exported; no original subjective market-state labels or outcome.');};
$('dkExportCandles').onclick=()=>{const d=selectedDatasets();if(!d.length)return tell('dkReplayStatus','No selected datasets.');download(fileFor({schema:'dk-trade-lab-candles-v1',sources:d},'DK-candle-sources.json'));};
function show(id,target=null){if(!saveDailyNote()||!draftTextBuffer.flush()||!flushReviewTextBuffers())return false;if(id!=='journal')v258Ideas?.closeList();if(id==='dailyJournal'&&!checkJournalDate())return false;document.documentElement.classList.toggle('dk-replay-active',id==='replay');for(const [key,p] of Object.entries(panels))p.hidden=key!==id;for(const b of nav.children)b.setAttribute('aria-selected',String(b.dataset.dkTab===id));if(id!=='replay'){stopPlay();for(const p of replayCharts.values())p.inspection?.clear();}if(id==='journal'){refreshAccounts();void riskUI?.refresh(true);refreshIdleRange();refreshSnapshot();refreshRecords();renderCaptureArchive();}if(id==='dailyJournal'){if(!noteDirty)loadDailyNote();renderJournalTrades();}if(id==='settings'){refreshMarketStateHistory();refreshAccounts();refreshBroker();renderSyncConflicts();refreshBackupHealth();renderRecoveryVault();}if(id==='levels'){refreshLevels();updateQuickKind();updateWorkspaceEditor(workspaceSelected.size);loadStyle();}if(id==='replay'){for(const p of replayCharts.values())p.sizing?.schedule();cursor=null;refreshDataPicks();$('dkReplayDay').value=target?.day||preferredReplayDay();if(target?.day&&!target.id)$('dkReplayPick').value='';refreshReplayPick();if(target?.id){if(!Array.from($('dkReplayPick').options).some(o=>o.value===target.id)){tell('dkReplayStatus','Selected trade no longer available. Check record or reconciliation history.');window.scrollTo(0,0);return false;}$('dkReplayPick').value=target.id;loadFills();}autoSelectDatasets();if(selectedRecord())focusTrade();else $('dkReveal').onclick();}window.scrollTo(0,0);return true;}

function openV258OrderReview(id){
 const r=visibleRecords().find(x=>x.id===id);if(!r)return;
 if(!v258ReviewDialog){
  v258ReviewDialog=el('dialog',undefined,'dk-modal');v258ReviewDialog.id='dkOrderReviewDialog';document.body.append(v258ReviewDialog);
  v258ReviewDialog.addEventListener('cancel',e=>{const field=v258ReviewDialog.querySelector('textarea[data-dk-review-record]');if(field&&window.DKTradeLabDictation?.isBusy(field)){e.preventDefault();tell('dkOrderReviewStatus','Finish dictating before closing.');}else if(!flushReviewTextBuffers(v258ReviewDialog))e.preventDefault();});
  v258ReviewDialog.addEventListener('close',()=>flushReviewTextBuffers(v258ReviewDialog));
 }
 const close=el('button','×');close.type='button';close.setAttribute('aria-label','Close review notes');close.onclick=()=>{const field=v258ReviewDialog.querySelector('textarea[data-dk-review-record]');if(field&&window.DKTradeLabDictation?.isBusy(field))return tell('dkOrderReviewStatus','Finish dictating before closing.');if(flushReviewTextBuffers(v258ReviewDialog))v258ReviewDialog.close();};
 const header=el('div',undefined,'dk-head');header.append(el('h3',label(r)+' · Review Notes'),close);
 if(!flushReviewTextBuffers(v258ReviewDialog,true))return;
 v258ReviewDialog.replaceChildren(header,el('p','Order Entry · Actual submission time is recorded automatically.','dk-muted'));
 appendPostTradeReviewNotes(v258ReviewDialog,r,{editable:true,origin:'order_entry'});v258ReviewDialog.showModal();v258ReviewDialog.querySelector('textarea')?.focus();
}


// Restore the original V12/V25.8 native mobile replay proximity anchors. V26.2's desktop fix had disabled these globally.
 // Keep the full-height touch workspace (top selectors + charts + bottom controls) and allow scrolling to tabs/data.
 layout.textContent+='@media(pointer:coarse){html.dk-replay-active{scroll-snap-type:y proximity;scroll-padding-top:env(safe-area-inset-top,0px)}html.dk-replay-active .dk-nav{scroll-snap-align:start}html.dk-replay-active #dkReplayWorkspace{scroll-snap-align:start;scroll-snap-stop:normal}html.dk-replay-active #dkReplayWorkspace+details{scroll-snap-align:start;scroll-margin-top:6px}}';
 // Desktop replay uses a gentle native proximity snap below the sticky navigation, never a timed scroll trap.
layout.textContent+='@media(min-width:768px) and (pointer:fine){html.dk-replay-active,html.dk-replay-active body{scroll-behavior:auto!important;overflow-anchor:none}html.dk-replay-active body{scroll-snap-type:none!important}html.dk-replay-active{scroll-snap-type:y proximity!important;scroll-padding-top:calc(var(--dk-replay-nav-height,64px) + env(safe-area-inset-top,0px))}html.dk-replay-active .dk-nav{position:sticky;top:env(safe-area-inset-top,0px);z-index:50;box-sizing:border-box;background:#121019;padding:5px 5px 6px;border:1px solid #3b3048;border-radius:12px;box-shadow:0 4px 12px #0008;scroll-snap-align:none;margin-bottom:5px}html.dk-replay-active #dkReplayWorkspace{height:calc(100dvh - var(--dk-replay-nav-height,64px) - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px) - 30px);scroll-snap-align:start!important;scroll-snap-stop:normal!important;scroll-margin-top:0}html.dk-replay-active #dkReplayWorkspace+details{scroll-snap-align:none;scroll-margin-top:8px}}';
function measureReplayNav(){document.documentElement.style.setProperty('--dk-replay-nav-height',Math.ceil(nav.getBoundingClientRect().height+5)+'px');}
if(typeof ResizeObserver==='function'){const navObserver=new ResizeObserver(measureReplayNav);navObserver.observe(nav);}else window.addEventListener('resize',measureReplayNav);
measureReplayNav();
/* V25.8: isolated, day-scoped capture templates. This is separate from Replay's ideaDialog. */
function initV258SavedIdeas(){
 const prefix=K+'-saved-ideas-v1',clear=$('dkClear'),header=clear.closest('.dk-capture-header');
 const indicator=el('div',undefined,'dk-idea-indicator'),popover=el('div',undefined,'dk-ideas-popover'),savedIdeasDialog=el('dialog',undefined,'dk-modal');
 indicator.hidden=true;popover.hidden=true;header.prepend(indicator);header.after(popover);savedIdeasDialog.id='dkSavedIdeasDialog';document.body.append(savedIdeasDialog);
 function button(text,fn,cls){const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;}
 const saveButton=button('Save Idea',()=>saveClick()),listButton=button('Saved Ideas',()=>{if(popover.hidden){renderList();popover.hidden=false;listButton.setAttribute('aria-expanded','true');}else closeList();});
 saveButton.id='dkSaveIdea';listButton.id='dkSavedIdeas';listButton.setAttribute('aria-expanded','false');clear.after(saveButton,listButton);
 function storageKey(){return prefix+'|'+(localStorage.getItem('dk-trade-lab-owner-v1')||'local');}
 function read(){
  const today=C.etDate(),key=storageKey(),data=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(data))throw Error('Saved Ideas data is invalid.');
  const rows=data.filter(x=>x.day===today);if(rows.length!==data.length)localStorage.setItem(key,JSON.stringify(rows));return rows.sort((a,b)=>b.modifiedAt-a.modifiedAt||b.createdAt-a.createdAt);
 }
 function write(rows){localStorage.setItem(storageKey(),JSON.stringify(rows));}
 function active(){try{return read().find(x=>x.id===draft.savedIdeaId)||null;}catch{return null;}}
 function current(){return {...draft,fields:readFields()};}
 function normalizedFields(fields){const f=structuredClone(fields||{});delete f.label;return f;}
 function signature(value){const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;return JSON.stringify(canonical({fields:normalizedFields(value.fields)}));}
 function dirty(idea){return signature(current())!==signature(idea.capture);}
 function refresh(){
  const a=active(),blocked=!!(draft.cloneSession||draft.retro?.enabled||draft.editRecordId||draft.restoreSession),changed=!!a&&!blocked&&dirty(a);indicator.hidden=!a||blocked;indicator.replaceChildren();
  if(a&&!blocked){indicator.append(el('span',a.trigger,'dk-loaded-idea-name'),el('small',changed?'Unsaved changes':'✓ Saved',changed?'dk-idea-unsaved':'dk-good'));}
  try{listButton.textContent='Saved Ideas ('+read().length+')';}catch{listButton.textContent='Saved Ideas';}
  saveButton.disabled=blocked||!!a&&!changed;listButton.disabled=blocked;
 }
 function closeList(){popover.hidden=true;listButton.setAttribute('aria-expanded','false');}
 function ideaVoiceBusy(){return [...savedIdeasDialog.querySelectorAll('[data-dk-idea-voice]')].some(f=>window.DKTradeLabDictation?.isBusy(f));}
 let ideaPopupDraft=null;
 function retainIdeaPopup(){if(!ideaPopupDraft)return true;const {scope,trigger,condition,initialTrigger,initialCondition}=ideaPopupDraft;const value={trigger:trigger.value,condition:condition.value};
  const ok=value.trigger===initialTrigger&&value.condition===initialCondition?popupDraftClear(scope):popupDraftWrite(scope,value);
  if(!ok)error(Error('Could not retain the idea text locally. Keep this window open.'));return ok;
 }
 function closeIdeaDialog(){if(ideaVoiceBusy()){error(Error('Finish recording/transcription before closing.'));return;}if(retainIdeaPopup())savedIdeasDialog.close();}
 savedIdeasDialog.addEventListener('cancel',e=>{e.preventDefault();closeIdeaDialog();});
 function openDialog(title){ideaPopupDraft=null;savedIdeasDialog.replaceChildren();const head=el('div',undefined,'dk-head');head.append(el('h2',title),button('×',closeIdeaDialog));savedIdeasDialog.append(head);if(!savedIdeasDialog.open)savedIdeasDialog.showModal();}
 function error(e){const status=savedIdeasDialog.querySelector('[role=status]');if(status&&savedIdeasDialog.open)status.textContent=e.message||String(e);else tell('dkJStatus',e.message||String(e));}
 function save(existing,trigger,condition,metadataOnly=false,after=null){
  const now=Date.now(),rows=read(),old=existing&&rows.find(x=>x.id===existing.id);
  if(existing&&!old)throw Error('Idea expired or was removed.');
  if(!trigger.trim())throw Error('Enter a trade trigger.');
  if(metadataOnly){const updated={...old,trigger:trigger.trim(),condition:condition.trim(),modifiedAt:now};write(rows.map(x=>x.id===old.id?updated:x));}
  else{
   if(draft.retro?.enabled||draft.editRecordId||draft.restoreSession)throw Error('Finish the current edit or draft restore before saving an idea.');
   // Ideas reuse form inputs only. A manual freeze belongs to the active draft.
   const previous=structuredClone(draft),value=current();
   const id=old?.id||uid(),capture={fields:structuredClone(value.fields),plan:null,planHistory:[],rangeExplicit:true,rangeInherited:false,rangeDay:C.etDate(),labelManual:false};
   const saved={id,day:C.etDate(),trigger:trigger.trim(),condition:condition.trim(),createdAt:old?.createdAt||now,modifiedAt:now,submittedCount:old?.submittedCount||0,lastSubmittedAt:old?.lastSubmittedAt||null,capture};
   write([...rows.filter(x=>x.id!==id),saved]);
   draft={...value,savedIdeaId:id,rangeExplicit:true,rangeInherited:false,rangeDay:capture.rangeDay};
   if(!saveDraft()){draft=previous;loadDraft();refreshSnapshot();throw Error('Idea saved, but active draft could not be updated. Reload from Saved Ideas.');}
   loadDraft();refreshSnapshot();
  }
  if(ideaPopupDraft)popupDraftClear(ideaPopupDraft.scope);ideaPopupDraft=null;if(savedIdeasDialog.open)savedIdeasDialog.close();
  refresh();if(!popover.hidden)renderList();showCaptureReceipt(metadataOnly?'Idea updated':'Idea saved',trigger.trim());if(after)after();
 }
 function editDialog(existing=null,metadataOnly=false,prefill=null,after=null){
  openDialog(metadataOnly?'Edit Idea':'Save Idea');
  const trigger=el('input'),condition=el('textarea'),status=el('p','','dk-status');trigger.type='text';trigger.dataset.dkIdeaVoice='trigger';condition.dataset.dkIdeaVoice='condition';trigger.placeholder='e.g. AOI reclaim long';trigger.value=existing?.trigger||prefill?.trigger||'';condition.rows=2;condition.placeholder='Optional: what needs to happen first?';condition.value=existing?.condition||prefill?.condition||'';status.setAttribute('role','status');
  const initialTrigger=trigger.value,initialCondition=condition.value,scope='idea|'+C.etDate()+'|'+(metadataOnly?'edit|'+existing.id:'new|'+(draft.handoffId||'empty')+'|'+(prefill?.id||''));
  const pending=popupDraftRead(scope);if(typeof pending?.trigger==='string')trigger.value=pending.trigger;if(typeof pending?.condition==='string')condition.value=pending.condition;
  ideaPopupDraft={scope,trigger,condition,initialTrigger,initialCondition};
  const a=el('label','Trade trigger'),b=el('label','Activation condition (optional)');a.append(trigger);b.append(condition);savedIdeasDialog.append(a,b);
  if(!metadataOnly)savedIdeasDialog.append(el('p',draft.plan?'Your current plan stays frozen. Loading this idea will use live Market State.':'Saves the form and notes. Market State stays live.','dk-muted'));
  const actions=el('div',undefined,'dk-actions');actions.append(button('Cancel',closeIdeaDialog),button(metadataOnly?'Save Changes':'Save Idea',()=>{try{if(ideaVoiceBusy())throw Error('Finish recording/transcription before saving.');save(existing,trigger.value,condition.value,metadataOnly,after);}catch(e){error(e);}},'dk-primary'));savedIdeasDialog.append(actions,status);trigger.focus();
 }
 function saveClick(after=null){
  try{
   if(draft.cloneSession||draft.retro?.enabled||draft.editRecordId||draft.restoreSession)return;
   const a=active();if(!a)return editDialog(null,false,null,after);
   if(!dirty(a)){showCaptureReceipt('Idea already saved',a.trigger);if(after)after();return;}
   openDialog('Save changes to existing idea?');savedIdeasDialog.append(el('p','You modified '+a.trigger+'.'));
   const status=el('p','','dk-status');status.setAttribute('role','status');const actions=el('div',undefined,'dk-actions');
   actions.append(button('Overwrite Existing Idea',()=>{try{const latest=read().find(x=>x.id===a.id);if(!latest)throw Error('Idea expired or was removed.');save(latest,latest.trigger,latest.condition||'',false,after);}catch(e){error(e);}},'dk-primary'),button('Save as New Idea',()=>editDialog(null,false,a,after)),button('Cancel',()=>savedIdeasDialog.close()));savedIdeasDialog.append(actions,status);
  }catch(e){error(e);}
 }
 function load(idea,approved=false){
  try{
   if(draft.cloneSession||draft.retro?.enabled||draft.editRecordId||draft.restoreSession)throw Error('Finish the existing clone, edit or draft restore first.');
   const latest=read().find(x=>x.id===idea.id);if(!latest)throw Error('Idea expired or was removed.');
   const a=active();if(!approved&&(a&&dirty(a)||!a&&meaningfulCapture(current()))){
    openDialog('Switch saved idea?');savedIdeasDialog.append(el('p','Your current form has unsaved idea changes. The recoverable draft will also be retained.'));
    const actions=el('div',undefined,'dk-actions');actions.append(button('Save First',()=>saveClick(()=>load(latest,true)),'dk-primary'),button('Discard and Load',()=>{savedIdeasDialog.close();load(latest,true);}),button('Cancel',()=>savedIdeasDialog.close()));savedIdeasDialog.append(actions);return;
   }
   const previous=structuredClone(draft);draft.fields=readFields();if(!saveDraft()||!archiveCaptureDraft())return;
   draft={...structuredClone(latest.capture),plan:null,planHistory:[],savedIdeaId:latest.id,handoffId:uid(),labelManual:false};draft.fields.label=suggestLabel();
   if(!saveDraft()){draft=previous;loadDraft();refreshSnapshot();return;}
   loadDraft();refreshSnapshot();closeList();showCaptureReceipt('Idea loaded',latest.trigger+' · Form only');
  }catch(e){error(e);}
 }
 function renderList(){
  popover.replaceChildren();const head=el('div',undefined,'dk-head');head.append(el('h3','Saved Ideas'),button('×',closeList));popover.append(head,el('p','Most recently modified · Clears at ET date rollover','dk-muted'));
  try{
   const rows=read();if(!rows.length)popover.append(el('p','No saved ideas today.','dk-muted'));
   for(const idea of rows){
    const card=el('div',undefined,'dk-record'),f=idea.capture.fields||{},loaded=idea.id===draft.savedIdeaId;if(loaded)card.dataset.ideaLoaded='true';
    card.append(el('strong',idea.trigger+(loaded?' · Loaded':''),loaded?'dk-loaded-idea-name':''),el('p',[f.direction,f.instrument,f.thesis].filter(Boolean).join(' · '),'dk-muted'),el('small','Modified '+C.etInput(idea.modifiedAt).replace('T',' ')+' ET · Created '+C.etInput(idea.createdAt).slice(11,19)+' ET','dk-muted'));
    if(idea.condition)card.append(el('p','Activation: '+idea.condition));
    card.append(el('small',idea.submittedCount?'Submitted '+idea.submittedCount+'× · Last '+C.etInput(idea.lastSubmittedAt).slice(11,19)+' ET':'Not submitted','dk-muted'));
    const actions=el('div',undefined,'dk-actions');actions.append(button('Load',()=>load(idea),'dk-primary'),button('Edit Idea',()=>editDialog(idea,true)),button('Delete',()=>{try{if(!confirm('Remove '+idea.trigger+' from Saved Ideas? This removes the idea template only, not submitted journal records.'))return;write(read().filter(x=>x.id!==idea.id));if(draft.savedIdeaId===idea.id){delete draft.savedIdeaId;saveDraft();}renderList();refresh();showCaptureReceipt('Idea removed',idea.trigger);}catch(e){error(e);}}));card.append(actions);popover.append(card);
   }
  }catch(e){popover.append(el('p',e.message,'dk-status'));}
  popover.append(el('small','Loading fills the form only; it never submits a trade.','dk-muted'));
 }
 function recordUse(id){try{write(read().map(x=>x.id===id?{...x,submittedCount:(x.submittedCount||0)+1,lastSubmittedAt:Date.now()}:x));}catch(e){console.warn('Idea usage counter not saved',e);}}
 v258Ideas={refresh,recordUse,closeList};
 document.addEventListener('pointerdown',e=>{if(!popover.hidden&&!popover.contains(e.target)&&!listButton.contains(e.target)&&!savedIdeasDialog.open)closeList();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!savedIdeasDialog.open)closeList();});
 window.addEventListener('storage',e=>{if(e.key?.startsWith(prefix)){refresh();if(!popover.hidden)renderList();}});
 layout.textContent+=`
 #dkCaptureCard .dk-capture-header{flex-wrap:wrap}#dkCaptureCard .dk-idea-indicator{margin-right:auto;display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;font-size:12px;font-weight:700;color:#d8c8ff}#dkCaptureCard .dk-idea-indicator[hidden],.dk-ideas-popover[hidden]{display:none!important}.dk-idea-unsaved{color:#fbbf24}.dk-ideas-popover{position:absolute;right:12px;z-index:30;max-height:65vh;overflow:auto;width:min(470px,calc(100% - 24px));box-sizing:border-box;border:1px solid #8060b4;background:#17131f;padding:12px;border-radius:12px;box-shadow:0 12px 36px #000b}#dkCaptureCard{position:relative}.dk-ideas-popover .dk-record{margin:6px 0}.dk-ideas-popover p{margin:5px 0}.dk-ideas-popover small{display:block;margin:4px 0}#dkCaptureCard #dkSaveIdea,#dkCaptureCard #dkSavedIdeas{font-size:12px;padding:5px 10px;min-height:34px;min-width:0;color:#e4dae9}#dkCaptureCard #dkSaveIdea:disabled{opacity:.45}.dk-loaded-idea-name{color:#86efac!important}.dk-ideas-popover .dk-record[data-idea-loaded=true]{border-color:#4ade80;box-shadow:inset 0 0 0 1px #4ade80;background:#14271e}#dkSavedIdeasDialog label{display:block;margin:10px 0}#dkSavedIdeasDialog input,#dkSavedIdeasDialog textarea{display:block;width:100%;box-sizing:border-box;margin-top:4px}
 `;
 // Retain the original canonical effort select and its data; suppress an accidental duplicate UI group only.
 // Duplicate selector names are prevented at construction time.
 setInterval(()=>{try{refresh();if(!popover.hidden)renderList();}catch{}},60000);
}

initV258SavedIdeas();bindDailyImports();recoverOwnPending();migrateCaptureArchive();refreshAccounts();loadDraft();loadDailyNote();renderCaptureArchive();renderSyncConflicts();refreshRecords();refreshLevels();updateQuickKind();loadStyle();refreshSnapshot();refreshBroker();
if(!ACCOUNT_PREVIEW_ONLY&&window.DKTradeLabCloud)window.DKTradeLabCloud.init({mount:panels.settings,get:()=>store,getCandles:getDatasets,mergeCandles:mergeCloudCandles,flushLocal:()=>flushLocalHandoff({background:!document.hidden,requireRecorder:true}),hasLocalDraft:()=>meaningfulCapture(draft),replace:async next=>{
 if(restoreInProgress||storageFault)return false;
 await historyStorage.writeDirect(next);
 store=structuredClone(historyStorage.read());refreshMarketStateHistory();refreshAccounts();refreshIdleRange();refreshRecords();refreshLevels();refreshBroker();syncSSControls();renderCaptureArchive();renderSyncConflicts();if(!noteDirty&&!studio.editing)loadDailyNote();else renderNoteConflict();if(!panels.replay.hidden&&!playing){refreshReplayPick();autoSelectDatasets();if(cursor!==null)renderChart();else if(selectedRecord())focusTrade();else $('dkReveal').onclick();}return true;}}).catch(e=>console.warn('Cloud initialization failed',e));
if(storageFault){tell('dkJStatus','Existing journal storage could not be read. Export or inspect storage before recording.');showStorageIssue(storageIssue||Error('Existing journal storage could not be read.'));}
else {if(meaningfulCapture(draft))checkpointDraft(draft,'app_open');if(storageMigrationWarning)showStorageIssue(Error('Compact storage migration not completed: '+storageMigrationWarning));}
const versionFooter=el('footer','Market State · V31.13 · IndexedDB','dk-muted');
versionFooter.id='dkAppVersion';versionFooter.style.cssText='display:block;text-align:center;font-size:12px;padding:12px 8px calc(16px + env(safe-area-inset-bottom));overflow-wrap:anywhere';
panels.settings.append(versionFooter);
window.dkRecordMarketObservation=recordMarketObservation;
window.addEventListener('dk:statechange',()=>{try{if(!panels.journal.hidden)refreshSnapshot();}catch(e){console.warn('Trade Lab state display refresh failed',e);}});
getDatasets().then(x=>{datasets=C.effectiveCandleDatasets(x);refreshDataPicks();if(!panels.replay.hidden){$('dkReplayDay').value=preferredReplayDay();refreshReplayPick();autoSelectDatasets();if(selectedRecord())focusTrade();else $('dkReveal').onclick();}}).catch(e=>{tell('dkDataStatus','Candle storage unavailable: '+e.message);refreshDailyImports();});
window.addEventListener('pagehide',()=>{flushLocalHandoff();});document.addEventListener('visibilitychange',()=>{if(document.hidden)flushLocalHandoff();});
window.addEventListener('hashchange',()=>{try{loadProjectionLink();}catch(e){tell('dkORStatus',e.message);}});
const driveReturn=new URL(location.href).searchParams.get('drive');if(driveReturn==='connected'||driveReturn==='error'){const clean=new URL(location.href);clean.searchParams.delete('drive');history.replaceState(null,'',clean.href);show('settings');tell('dkDriveStatus',driveReturn==='connected'?'Google authorization completed. Refresh status after Cloud sync signs in.':'Google authorization was not completed. Check the configured redirect URI and try connecting again.');}
if(location.hash.startsWith('#or='))getDatasets().then(x=>{datasets=C.effectiveCandleDatasets(x);refreshDataPicks();loadProjectionLink();}).catch(e=>tell('dkORStatus',e.message));

riskUI?.start();
 window.__marketStateLayoutReady=true;window.dispatchEvent(new Event('marketstate:layout-ready'));
 refreshMarketStateHistory=mountMarketStateHistory()||refreshMarketStateHistory;

})().catch(e=>{console.error('Trade Lab initialization failed',e);const p=document.createElement('p');p.setAttribute('role','alert');p.style.cssText='color:#fecaca;background:#451a1a;padding:12px';p.textContent='Trade Lab could not initialize. Existing data was not deliberately reset. Reopen the app or export from the previous working device. '+(e?.message||String(e));document.body.prepend(p);window.__marketStateLayoutReady=true;window.dispatchEvent(new Event('marketstate:layout-ready'));});