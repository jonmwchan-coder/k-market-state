/* Inline Groq dictation for journal and trade notes. Existing input handlers own persistence. */
(function(){
'use strict';
const SELECTOR='textarea[name="notes"],textarea[name="tradeNoteDraft"],textarea#dkDailyNote,textarea#dkAddNote,textarea[data-dk-review-record],input[data-dk-idea-voice],textarea[data-dk-idea-voice]';
const MAX_MS=30000, MAX_BYTES=1024*1024;
const MODELS={'whisper-large-v3-turbo':'Fast','whisper-large-v3':'Accuracy'};
const icons={mic:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></svg>',stop:'<svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor"/></svg>'};
const mounted=new WeakSet(),jobs=new WeakMap();
let active=null;
const style=document.createElement('style');
style.textContent='.dk-voice-row{display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin:6px 0 9px;font-size:13px;min-height:44px}.dk-voice-row .dk-voice-button{display:inline-flex;align-items:center;justify-content:center;gap:0;min-height:44px;min-width:44px;width:44px;padding:7px;border-radius:11px;background:#261d36;color:#e9dcff;border:1px solid #624d83;touch-action:manipulation}.dk-voice-row .dk-voice-button[data-state="recording"]{background:#76233d;border-color:#ef718b;color:white}.dk-voice-row .dk-voice-model{font-size:13px;min-height:38px;max-width:110px}.dk-voice-status{font-size:12px;color:#c5b8d8;flex:1;min-width:90px}.dk-voice-copy{min-height:44px}.dk-voice-recovery{width:100%;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}';
style.textContent+='.dk-note-composer .dk-note-submit,.dk-note-submit{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;min-width:112px;border-radius:10px;padding:9px 14px!important;font-size:14px;font-weight:750;letter-spacing:.01em;background:linear-gradient(135deg,#8153df,#6132bb)!important;border:1px solid #b09aee!important;color:#fff!important;box-shadow:0 2px 8px #643cb34d;touch-action:manipulation}.dk-note-submit:active{filter:brightness(1.12)}.dk-voice-row.dk-note-action-row{gap:5px;justify-content:flex-start}.dk-note-action-row .dk-note-submit{margin-left:auto;flex:none}.dk-note-action-row .dk-voice-model{min-width:0;max-width:92px;flex:0 1 85px}.dk-note-action-row .dk-note-clear{flex:0 0 auto;min-height:44px;min-width:49px;padding:6px 9px;border-radius:10px;border:1px solid #624d83;background:#261d36;color:#e9dcff;font-size:13px;touch-action:manipulation}.dk-note-action-row .dk-voice-status{flex:1 0 100%;min-width:0}.dk-note-action-row .dk-voice-status:empty{display:none}.dk-note-composer{min-width:0}.dk-note-composer textarea{width:100%;box-sizing:border-box}.dk-note-composer .dk-voice-recovery[hidden],.dk-note-composer [hidden]{display:none!important}';
style.textContent+='#dkTradeNoteEditor .dk-trade-note-submit-pair{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-left:auto;min-width:0;max-width:100%}#dkTradeNoteEditor .dk-trade-note-submit-pair .dk-note-submit{margin-left:0}#dkTradeNoteEditor #dkTradeNoteStatus{margin:0;min-width:0;font-size:12px;text-align:right;overflow-wrap:anywhere}#dkTradeNoteEditor #dkTradeNoteStatus:empty{display:none}';
style.textContent+='.dk-note-action-row .dk-trade-note-submit-pair{display:flex;align-items:center;gap:8px;margin-left:auto;min-width:0}.dk-note-action-row .dk-trade-note-submit-pair .dk-note-submit{margin-left:0}.dk-note-action-row .dk-trade-note-submit-pair .dk-status{margin:0;min-width:0;font-size:12px;text-align:right;overflow-wrap:anywhere}.dk-note-action-row .dk-trade-note-submit-pair .dk-status:empty{display:none}';
document.head.append(style);
function readModel(){try{const m=localStorage.getItem('dk-voice-model-v1');return MODELS[m]?m:'whisper-large-v3-turbo';}catch(e){return 'whisper-large-v3-turbo';}}
function context(field){if(field.dataset?.dkIdeaVoice)return 'saved-idea:'+field.dataset.dkIdeaVoice;if(field.dataset?.dkReviewRecord)return 'review:'+field.dataset.dkReviewRecord;if(field.dataset?.dkTradeNoteCapture){const f=field.form;return 'capture-note:'+field.dataset.dkTradeNoteCapture+':'+JSON.stringify(['account','label','instrument','direction'].map(n=>f?.elements.namedItem(n)?.value||''));}const value=id=>document.getElementById(id)?.value||'';if(field.dataset?.dkReflection)return 'daily:'+value('dkJournalDay')+':'+field.id;if(field.id==='dkAddNote')return 'trade:'+value('dkRecordPick');const f=field.form;return 'capture:'+JSON.stringify(['account','label','instrument','direction','status'].map(n=>f?.elements.namedItem(n)?.value||''));}
function state(job,s,label){job.button.dataset.state=s;job.button.innerHTML=s==='recording'?icons.stop:icons.mic;job.button.setAttribute('aria-label',label);job.button.title=label;job.button.setAttribute('aria-pressed',s==='recording'?'true':'false');job.button.disabled=s==='starting'||s==='sending';job.select.disabled=s!=='idle';}
function cleanup(job){clearTimeout(job.timer);clearInterval(job.clock);if(job.stream)job.stream.getTracks().forEach(t=>t.stop());}
function finish(job,message){cleanup(job);if(active===job)active=null;state(job,'idle','Dictate note');job.status.textContent=message;}
function recoveryKey(field){return field.dataset?.dkReviewRecord?'dk-review-voice-recovery|'+field.dataset.dkReviewRecord:field.dataset?.dkTradeNoteCapture?'dk-capture-voice-recovery|'+field.dataset.dkTradeNoteCapture:null;}
function loadReviewRecovery(field){const key=recoveryKey(field);if(!key)return '';try{return localStorage.getItem(key)||'';}catch{return '';}}
function showRecovery(job,text,key=recoveryKey(job.field)){job.displayedRecoveryKey=key;job.recovery.textContent=text;job.recovery.hidden=!text;job.copy.hidden=!text;if(job.dismiss)job.dismiss.hidden=!text;}
function recover(job,text){
 const key=job.recoveryKey||recoveryKey(job.field);let retained=text,saved=false;
 if(key){try{const before=localStorage.getItem(key);retained=before?before+'\n\n'+text:text;localStorage.setItem(key,retained);saved=true;}catch{}}
 showRecovery(job,retained,key);job.status.textContent=saved?'Note changed; transcript retained for this trade. Copy it into the intended review note.':'Note changed; transcript retained below. Copy it to the intended note.';
}
function reviewDialogClosed(field){return !!(field.dataset?.dkReviewRecord||field.dataset?.dkIdeaVoice)&&!field.closest('dialog')?.open;}
// Bookmark the textarea's selection synchronously, before a mic tap, focus change or await.
function selectionBookmark(field){
 const value=field.value;
 const clamp=n=>Number.isInteger(n)?Math.max(0,Math.min(value.length,n)):value.length;
 let start,end;try{start=clamp(field.selectionStart);end=clamp(field.selectionEnd);}catch{start=end=value.length;}
 return {value,context:context(field),start:Math.min(start,end),end:Math.max(start,end)};
}
function insertionFor(value,start,end,text){
 // Preserve every character outside the selection; add word-boundary spaces only when needed.
 const left=value.slice(0,start),right=value.slice(end),spoken=String(text).trim();
 const leading=left&&!/[\s([{“‘]$/.test(left)&&!/^[\s.,!?;:%)\]}”’]/.test(spoken)?' ':'';
 const trailing=right&&!/^[\s.,!?;:%)\]}”’]/.test(right)&&!/[\s([{“‘]$/.test(spoken)?' ':'';
 const inserted=leading+spoken+trailing;
 return {inserted,value:left+inserted+right,caret:left.length+inserted.length};
}
function canInsert(job){
 const f=job.field;
 return f.isConnected&&!f.disabled&&!f.readOnly&&!reviewDialogClosed(f)&&context(f)===job.context&&f.value===job.original;
}
function append(job,text){
 const f=job.field;
 if(!canInsert(job)){recover(job,text);return false;}
 const sel=job.selection||{start:job.original.length,end:job.original.length};
 const change=insertionFor(job.original,sel.start,sel.end,text);
 let event;try{event=new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:change.inserted});}catch(e){event=new Event('beforeinput',{bubbles:true,cancelable:true});}
 if(!f.dispatchEvent(event)||!canInsert(job)){recover(job,text);return false;}
 // Use the original bookmarked range, never a later selection or a different note.
 // Do not force focus or reopen the iPad keyboard.
 try{f.setRangeText(change.inserted,sel.start,sel.end,'end');}catch{f.value=change.value;}
 try{f.setSelectionRange(change.caret,change.caret);}catch{}
 let input;try{input=new InputEvent('input',{bubbles:true,inputType:'insertText',data:change.inserted});}catch{input=new Event('input',{bubbles:true});}
 f.dispatchEvent(input);
 return true;
}
function encode(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(blob);});}
async function send(job){
 if(active!==job)return;
 cleanup(job);state(job,'sending','Transcribing…');job.status.textContent='Transcribing with Groq…';
 try{
  const blob=new Blob(job.chunks,{type:job.recorder.mimeType||job.chunks[0]?.type||''});
  if(!blob.size||blob.size>MAX_BYTES)throw Error('Empty or oversized recording. Try a shorter note.');
  const token=await window.DKTradeLabCloud.dictationToken();
  const audio=await encode(blob);
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
  let res;try{res=await fetch('/api/transcribe',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({audio,mime:blob.type,model:job.model}),signal:controller.signal});}finally{clearTimeout(timeout);}
  const json=await res.json().catch(()=>({}));if(!res.ok)throw Error(json.error||'Transcription failed. Try again.');
  const text=String(json.text||'').trim();if(!text)throw Error('No speech detected.');
  finish(job,'');if(append(job,text)){
   job.status.textContent='Added to note';
   if(job.field.id==='dkTradeNoteDraft'||job.field.dataset.dkReviewRecord)job.field.dispatchEvent(new Event('dk-voice-added'));
  }
 }catch(e){finish(job,e.message||'Transcription failed.');}
}
function stop(job){if(job.recorder?.state==='recording'){clearTimeout(job.timer);clearInterval(job.clock);state(job,'sending','Transcribing…');job.status.textContent='Finishing recording…';job.recorder.stop();}}
async function start(job,bookmark){
 if(active){if(active===job&&job.recorder?.state==='recording')stop(job);else job.status.textContent='Finish the other voice note first.';return;}
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){job.status.textContent='This browser does not support microphone recording.';return;}
 if(!window.DKTradeLabCloud?.dictationToken){job.status.textContent='Cloud sync unavailable. Reload the app.';return;}
 if(job.field.id==='dkTradeNoteDraft'||job.field.dataset.dkReviewRecord)job.field.dispatchEvent(new Event('dk-voice-start'));
 active=job;job.recoveryKey=recoveryKey(job.field);job.original=job.field.value;job.context=context(job.field);job.selection=bookmark?.value===job.original&&bookmark.context===job.context?bookmark:selectionBookmark(job.field);job.model=job.select.value;job.chunks=[];if(!recoveryKey(job.field)){job.recovery.hidden=true;job.copy.hidden=true;}state(job,'starting','Starting…');job.status.textContent='Opening microphone…';
 try{
  await window.DKTradeLabCloud.dictationToken();
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});job.stream=stream;
  if(!job.field.isConnected||reviewDialogClosed(job.field)||context(job.field)!==job.context)throw Error('Note changed before recording started.');
  const supported=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported?.(t));
  job.recorder=supported?new MediaRecorder(stream,{mimeType:supported}):new MediaRecorder(stream);
  job.recorder.ondataavailable=e=>{if(e.data.size)job.chunks.push(e.data);};
  job.recorder.onstop=()=>send(job);
  job.recorder.onerror=()=>{if(active===job)finish(job,'Microphone recording failed.');};
  job.recorder.start();job.started=Date.now();state(job,'recording','Stop');job.status.textContent='Listening · 0s';
  job.clock=setInterval(()=>{job.status.textContent='Listening · '+Math.floor((Date.now()-job.started)/1000)+'s';},250);
  job.timer=setTimeout(()=>stop(job),MAX_MS);
 }catch(e){finish(job,e.name==='NotAllowedError'?'Allow microphone access in Chrome or iPad Settings.':e.message||'Microphone unavailable.');}
}
function attach(field){
 if(mounted.has(field))return;mounted.add(field);
 const row=document.createElement('div');row.className='dk-voice-row';
 const button=document.createElement('button');button.type='button';button.className='dk-voice-button';button.setAttribute('aria-label','AI voice dictation');
 const select=document.createElement('select');select.className='dk-voice-model';select.setAttribute('aria-label','Transcription model');
 for(const [value,label] of Object.entries(MODELS)){const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);}select.value=readModel();select.addEventListener('change',()=>{try{localStorage.setItem('dk-voice-model-v1',select.value);}catch(e){}});
 const status=document.createElement('span');status.className='dk-voice-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const copy=document.createElement('button');copy.type='button';copy.className='dk-voice-copy';copy.textContent='Copy transcript';copy.hidden=true;
 const recovery=document.createElement('div');recovery.className='dk-voice-recovery';recovery.hidden=true;
 const job={field,button,select,status,copy,recovery};jobs.set(field,job);state(job,'idle','Dictate note');
 if(recoveryKey(field)){
  const dismiss=document.createElement('button');dismiss.type='button';dismiss.textContent='Dismiss recovered transcript';dismiss.hidden=true;job.dismiss=dismiss;
  dismiss.addEventListener('click',()=>{try{if(job.displayedRecoveryKey)localStorage.removeItem(job.displayedRecoveryKey);showRecovery(job,'');}catch{status.textContent='Could not clear saved transcript.';}});
  const retained=loadReviewRecovery(field);if(retained){showRecovery(job,retained);status.textContent='Recovered transcript for this trade. Copy into the note or dismiss.';}
 }
 let pressedSelection=null;
 // A single mic follows the selected reflection until recording starts.
 const daily=field.id==='dkDailyNote'?document.getElementById('dkDailyVoice'):null;
 const target=()=>daily?document.querySelector('#dk-dailyJournal textarea[data-voice-target]')||field:field;
 const bookmarkPress=()=>{if(!active){job.field=target();pressedSelection=selectionBookmark(job.field);}};
 button.addEventListener('pointerdown',e=>{bookmarkPress();e.preventDefault();});
 // Older touch/mouse implementations without PointerEvent still snapshot before focus changes.
 if(!window.PointerEvent){
  button.addEventListener('touchstart',bookmarkPress,{passive:true});
  button.addEventListener('mousedown',e=>{if(!pressedSelection)bookmarkPress();e.preventDefault();});
 }
 button.addEventListener('pointercancel',()=>{pressedSelection=null;});
 button.addEventListener('touchcancel',()=>{pressedSelection=null;});
 button.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const bookmark=pressedSelection;if(!active&&!bookmark)job.field=target();pressedSelection=null;start(job,bookmark);});
 copy.addEventListener('click',async e=>{e.preventDefault();e.stopPropagation();try{await navigator.clipboard.writeText(recovery.textContent);status.textContent='Copied transcript';}catch(e){status.textContent='Select and copy the transcript below.';}});
 const composer=field.closest('.dk-note-composer'),submit=composer?.querySelector('[data-note-submit]'),clear=field.id==='dkTradeNoteDraft'?composer?.querySelector('[data-note-clear]'):null;
 row.append(button,select);if(clear)row.append(clear);
 if(submit){row.classList.add('dk-note-action-row');if(field.id==='dkTradeNoteDraft'||composer.querySelector('#dkOrderReviewStatus')){
  const actions=document.createElement('div');actions.className='dk-trade-note-submit-pair';const receipt=composer.querySelector('#dkTradeNoteStatus,#dkOrderReviewStatus');if(receipt)actions.append(receipt);actions.append(submit);row.append(actions);
 }else row.append(submit);}
 row.append(status,copy,recovery);if(job.dismiss)row.append(job.dismiss);if(daily)daily.append(row);else field.insertAdjacentElement('afterend',row);
}
function scan(){document.querySelectorAll(SELECTOR).forEach(attach);}
window.DKTradeLabDictation={isBusy:field=>active?.field===field,refreshRecovery:field=>{const job=jobs.get(field);if(job&&active!==job){showRecovery(job,loadReviewRecovery(field));job.status.textContent=job.recovery.hidden?'':'Recovered transcript for this trade. Copy into the intended note or dismiss.';}}};
scan();const observer=new MutationObserver(records=>{if(records.some(r=>r.addedNodes.length))scan();});observer.observe(document.body,{childList:true,subtree:true});
window.addEventListener('pagehide',()=>{if(active){const job=active;active=null;cleanup(job);}});
})();
