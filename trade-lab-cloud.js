/* Cloud journal beta. Only the public project key is exposed. All records are owner-scoped by RLS. */
(function(){
'use strict';
const endpoint="https://lcmyjxalriloybgbiwpx.supabase.co",publicKey="sb_publishable_yAtIkTPfisKRLPx0Tpd6jA_ybsdWUMm";
const ownerKey='dk-trade-lab-owner-v1';
let client=null,api=null,busy=false,rerun=false,scheduled=null,syncedAt=null;
let ui,sessionUser=null;
const receivedCandleChunks=new Set();
let candleOwner=null;
function setStatus(s){if(ui)ui.status.textContent=s;const mini=document.getElementById('dkSyncMini');if(mini){mini.textContent=s;mini.title=s;}}
function sdk(){if(window.supabase?.createClient)return Promise.resolve(window.supabase);return new Promise((resolve,reject)=>{let s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0';s.onload=()=>window.supabase?.createClient?resolve(window.supabase):reject(Error('Cloud library unavailable'));s.onerror=()=>{s.remove();reject(Error('Cloud library unavailable; your journal remains local'));};document.head.append(s);});}
function canonical(v){if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v)??'null';}
async function digest(x){const a=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(x)));return Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');}
function unionById(a,b){const map=new Map();for(const v of [...a,...b]){const prev=map.get(v.id);if(prev&&canonical(prev)!==canonical(v))throw Error('Conflicting immutable item '+v.id+'; export both devices before resolving');map.set(v.id,v);}return [...map.values()];}
function mergeRecord(a,b){
 if(!a)return b;
 const {notes:an,fills:af,fillHistory:ah,brokerMatch:ab,...abase}=a,{notes:bn,fills:bf,fillHistory:bh,brokerMatch:bb,...bbase}=b;
 if(canonical(abase)!==canonical(bbase))throw Error('Conflicting trade record '+a.id+'; original observations were not overwritten');
 const notes=unionById(an||[],bn||[]).sort((x,y)=>x.at-y.at||String(x.id).localeCompare(String(y.id))),fills=[...(ah||[]),...(bh||[]),...(af?[af]:[]),...(bf?[bf]:[])],unique=[...new Map(fills.map(f=>[canonical(f),f])).values()].sort((x,y)=>(x.recordedAt||0)-(y.recordedAt||0));
 const events=notes.filter(n=>n.kind==='broker_mapping'&&Number.isFinite(n.at)&&(n.match===null||n.match?.sourceIds?.length));
 if(!events.length&&ab&&bb&&canonical(ab)!==canonical(bb))throw Error('Conflicting broker links on '+a.id);
 const active=events.length?events.at(-1).match:ab||bb;
 return {...abase,notes,fills:unique.at(-1)||null,...(unique.length>1?{fillHistory:unique.slice(0,-1)}:{}),...(active?{brokerMatch:active}:{})};
}
const eventFields={record:'records',state:'states',level:'levels',broker_import:'brokerImports',style:'styles',journal_note:'dailyNotes',record_visibility:'visibility',account:'accounts',capture_draft:'captureDrafts'};
function localRows(store){
 const rows=[];for(const [kind,field] of Object.entries(eventFields))for(const payload of store[field]||[])rows.push({kind,payload});
 for(const e of store.syncConflicts||[])if(eventFields[e.kind]&&e.payload)rows.push({kind:e.kind,payload:e.payload,...(e.recoveryOnly?{recoveryOnly:true,reason:e.reason}:{} )});
 return rows;
}
function mergeEvents(local,rows){
 const out=structuredClone(local),maps=new Map(Object.entries(eventFields).map(([kind,field])=>[kind,new Map((out[field]||[]).map(x=>[x.id,x]))]));
 const conflicts=new Map((out.syncConflicts||[]).map(e=>[e.kind+'|'+canonical(e.payload),e]));
 for(const e of rows){
  const map=maps.get(e.kind),x=e.payload;if(!map||!x||typeof x.id!=='string')continue;
  if(e.recoveryOnly){const key=e.kind+'|'+canonical(x);if(!conflicts.has(key))conflicts.set(key,{kind:e.kind,payload:x,reason:e.reason||'Conflicting backup version retained for recovery',recoveryOnly:true});continue;}
  try{
   const previous=map.get(x.id);
   if(e.kind==='record'){if(!previous||canonical(previous)!==canonical(x))map.set(x.id,mergeRecord(previous,x));}
   else if(!previous)map.set(x.id,x);
   else if(canonical(previous)!==canonical(x))throw Error('Different immutable versions for '+x.id);
  }catch(err){
   const key=e.kind+'|'+canonical(x);
   if(!conflicts.has(key))conflicts.set(key,{kind:e.kind,payload:x,reason:err.message||String(err)});
  }
 }
 for(const [kind,field] of Object.entries(eventFields)){const vals=[...maps.get(kind).values()];if(vals.length||field in out||['records','states','levels'].includes(field))out[field]=vals;}
 out.records.sort((a,b)=>a.recordedAt-b.recordedAt||a.id.localeCompare(b.id));out.states.sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
 if(conflicts.size||out.syncConflicts)out.syncConflicts=[...conflicts.values()];
 return out;
}
function mergeLocal(next,disk){return disk?.schema===next.schema?mergeEvents(next,localRows(disk)):next;}
async function asEvents(store,user){
 const result=new Map();for(const {kind,payload} of localRows(store).filter(x=>!x.recoveryOnly)){const hash=await digest(payload),time=payload.recordedAt||payload.at||payload.savedAt||Date.now(),event_id=kind+'-'+hash;result.set(event_id,{user_id:user,event_id,kind,captured_at:new Date(time).toISOString(),payload});}return [...result.values()];
}
const remoteIndices=new Map();
async function readIndex(user,table,idKey,clockKey){
 requireOwner(user);let state=remoteIndices.get(table);
 if(!state||state.user!==user){state={user,ids:new Set(),watermark:0,lastAudit:0};remoteIndices.set(table,state);}
 const now=Date.now(),full=!state.lastAudit||now-state.lastAudit>=15*60000,lower=!full&&state.watermark?new Date(state.watermark-5*60000).toISOString():null;
 const found=new Set();let after=null,watermark=state.watermark;
 for(;;){
  requireOwner(user);let q=client.from(table).select(idKey+','+clockKey).eq('user_id',user).order(idKey,{ascending:true}).limit(500);
  if(lower)q=q.gte(clockKey,lower);if(after)q=q.gt(idKey,after);
  const {data,error}=await q;if(error)throw error;requireOwner(user);
  for(const row of data){found.add(row[idKey]);const stamp=Date.parse(row[clockKey]);if(Number.isFinite(stamp))watermark=Math.max(watermark,stamp);}
  if(data.length<500)break;after=data.at(-1)[idKey];
 }
 if(full){state.ids=found;state.lastAudit=now;}else for(const id of found)state.ids.add(id);
 state.watermark=watermark;return state.ids;
}
async function readEvents(user,localEvents){
 const known=await readIndex(user,'trade_lab_events','event_id','received_at'),localIds=new Set(localEvents.map(x=>x.event_id)),missing=[...known].filter(id=>!localIds.has(id)),rows=[];
 for(let i=0;i<missing.length;i+=75){requireOwner(user);const {data,error}=await client.from('trade_lab_events').select('event_id,kind,payload').eq('user_id',user).in('event_id',missing.slice(i,i+75));if(error)throw error;requireOwner(user);rows.push(...data);}
 return {known,rows};
}
function requireOwner(user){if(sessionUser!==user||localStorage.getItem(ownerKey)!==user)throw Error('Account changed during sync');}
function normalizedCandle(b){return {time:b.time,open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume??null,edge:!!b.edge};}
function candlePayloads(d){
 const groups=new Map();for(const bar of d.bars||[]){const start=Math.floor(bar.time/3600)*3600;if(!groups.has(start))groups.set(start,[]);groups.get(start).push(normalizedCandle(bar));}
 return [...groups].sort((a,b)=>a[0]-b[0]).map(([start,bars])=>({
  schema:'dk-candle-chunk-v1',id:d.id,symbol:d.symbol,source:d.source,timeframe:d.timeframe||'1m',sourceClass:d.sourceClass||null,start,
  bars:bars.sort((a,b)=>a.time-b.time),
  files:(d.files||[]).filter(f=>Number.isFinite(f.first)&&Number.isFinite(f.last)&&f.first<start+3600&&f.last>=start).sort((a,b)=>canonical(a).localeCompare(canonical(b)))
 }));
}
async function readCandleIndex(user){return readIndex(user,'trade_lab_candle_chunks','chunk_id','created_at');}
async function syncCandles(user){
 if(!api.getCandles||!api.mergeCandles)return '';
 requireOwner(user);if(candleOwner!==user){receivedCandleChunks.clear();candleOwner=user;}
 ui.candles.textContent='Market candles: syncing…';
 const known=await readCandleIndex(user),missing=[...known].filter(id=>!receivedCandleChunks.has(id)),failures=[];
 let pulled=0,pushed=0;
 for(let i=0;i<missing.length;i+=12){
  requireOwner(user);const {data,error}=await client.from('trade_lab_candle_chunks').select('chunk_id,payload').eq('user_id',user).in('chunk_id',missing.slice(i,i+12));if(error)throw error;requireOwner(user);
  const valid=[];for(const row of data){if(await digest(row.payload)!==row.chunk_id){failures.push('Cloud chunk checksum mismatch '+row.chunk_id.slice(0,8));continue;}valid.push(row);}
  requireOwner(user);const result=await api.mergeCandles(valid,()=>requireOwner(user));requireOwner(user);
  for(const id of result.applied||[]){receivedCandleChunks.add(id);pulled++;}
  failures.push(...(result.errors||[]));
 }
 const local=await api.getCandles();requireOwner(user);
 let batch=[];
 async function flush(){
  if(!batch.length)return;requireOwner(user);const pending=batch;batch=[];const {error}=await client.from('trade_lab_candle_chunks').upsert(pending,{onConflict:'user_id,chunk_id',ignoreDuplicates:true});if(error)throw error;requireOwner(user);
  for(const row of pending){known.add(row.chunk_id);receivedCandleChunks.add(row.chunk_id);pushed++;}
 }
 for(const dataset of local){for(const payload of candlePayloads(dataset)){
  const chunk_id=await digest(payload);requireOwner(user);if(known.has(chunk_id)){receivedCandleChunks.add(chunk_id);continue;}
  // Immutable UTC-hour chunks; never update or delete a conflicting remote version.
  if(new TextEncoder().encode(JSON.stringify(payload)).length>650000){failures.push('Large candle chunk needs a smaller source export: '+payload.source);continue;}
  batch.push({user_id:user,chunk_id,payload});if(batch.length>=8)await flush();
 }}
 await flush();
 const bars=local.reduce((n,d)=>n+(d.bars?.length||0),0);
 ui.candles.textContent='Market candles: '+local.length+' datasets · '+bars.toLocaleString()+' bars on this device · '+pushed+' chunks uploaded · '+pulled+' received'+(failures.length?' · '+failures.length+' conflict(s) / incomplete: '+failures.slice(0,3).join('; '):' · synced');
 return failures.length?' • Candle sync needs attention':' • Candles synced';
}
let lastCandleSync=0,candleRequested=true,changeCounter=0,savedCounter=0,lastCandleStatus='';
async function sync(){
 clearTimeout(scheduled);
 if(busy){rerun=true;return {complete:false,reason:'Sync already running'};}
 if(!api||!client||!sessionUser){setStatus('Local only • sign in to sync');return {complete:false,reason:'Not signed in'};}
 if(!navigator.onLine){setStatus('Offline • saved on this device');return {complete:false,reason:'Offline'};}
 busy=true;const user=sessionUser;
 try{
  requireOwner(user);const localOk=api.flushLocal?.()!==false,saving=changeCounter;setStatus('Syncing • local copies retained');let journalError=null;
  try{
   const localEvents=await asEvents(api.get(),user),{known,rows:remote}=await readEvents(user,localEvents);requireOwner(user);
   // Upload this device's immutable variants before merging. Even a conflict
   // must not prevent an unrelated note, record or draft from reaching cloud.
   const events=localEvents.filter(x=>!known.has(x.event_id));
   for(let i=0;i<events.length;i+=100){requireOwner(user);const batch=events.slice(i,i+100),{error}=await client.from('trade_lab_events').upsert(batch,{onConflict:'user_id,event_id',ignoreDuplicates:true});if(error)throw error;requireOwner(user);for(const row of batch)known.add(row.event_id);}
   requireOwner(user);const merged=remote.length?mergeEvents(api.get(),remote):api.get();
   if(remote.length&&canonical(merged)!==canonical(api.get())&&!api.replace(merged))throw Error('Local storage full — export before continuing');
   syncedAt=new Date();savedCounter=saving;
  }catch(e){journalError=e.message||String(e);}
  requireOwner(user);let candleStatus=lastCandleStatus;
  if(candleRequested||Date.now()-lastCandleSync>=45000){
   candleRequested=false;
   try{candleStatus=await syncCandles(user);lastCandleSync=Date.now();lastCandleStatus=candleStatus;}
   catch(e){if(sessionUser===user)ui.candles.textContent='Market candles: sync incomplete; local copies retained · '+(e.message||String(e));candleStatus=' • Candle sync incomplete';lastCandleStatus=candleStatus;}
  }
  requireOwner(user);const conflicts=api.get().syncConflicts?.length||0;
  if(changeCounter!==saving){setStatus('Saved locally • more changes pending');rerun=true;}
  else if(!localOk)setStatus('Local draft checkpoint incomplete • existing copies retained'+candleStatus);
  else if(journalError)setStatus('Journal sync incomplete • local copy retained • '+journalError+candleStatus);
  else setStatus('Cloud synced '+syncedAt.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+' • '+api.get().records.length+' records'+(conflicts?' • '+conflicts+' preserved conflict version(s) in Settings':'')+candleStatus);
  const complete=localOk&&!journalError&&changeCounter===saving&&(!api.getCandles||candleStatus===' • Candles synced');
  return {complete,reason:complete?'Journal and candles synchronized':journalError||(!localOk?'Local draft checkpoint incomplete':changeCounter!==saving?'More local changes pending':candleStatus||'Candle synchronization not confirmed'),at:complete?new Date().toISOString():null};
 }catch(e){if(sessionUser===user)setStatus('Sync incomplete • local copy retained • '+(e.message||String(e)));return {complete:false,reason:e.message||String(e)};}
 finally{busy=false;if(rerun){rerun=false;queueSync(450);}}
}
function queueSync(delay=650){clearTimeout(scheduled);scheduled=setTimeout(sync,delay);}
function schedule(candles=false){changeCounter++;if(candles===true)candleRequested=true;if(sessionUser)setStatus(navigator.onLine?'Saved locally • sync pending':'Offline • saved locally');queueSync();}
function handoff(){candleRequested=true;queueSync(50);}
let signaledRiskOwner=null;
function riskSessionReady(){return !!client&&!!sessionUser&&localStorage.getItem(ownerKey)===sessionUser;}
function signalRiskSession(){const next=riskSessionReady()?sessionUser:null;if(next===signaledRiskOwner)return;signaledRiskOwner=next;window.dispatchEvent(new Event('dk:cloud-session'));}
async function acceptSession(session){const user=session?.user?.id;if(!user){sessionUser=null;signalRiskSession();receivedCandleChunks.clear();remoteIndices.clear();candleOwner=null;if(ui?.candles)ui.candles.textContent='Market candles: local copy retained; sign in to sync';setStatus('Local only • sign in to sync');ui.signed.hidden=true;ui.login.hidden=false;return;}const old=localStorage.getItem(ownerKey);if(old&&old!==user){sessionUser=null;signalRiskSession();remoteIndices.clear();setStatus('Different account: local history is protected. Sign in with the original account.');await client.auth.signOut();return;}if(!old&&(localRows(api.get()).length||api.hasLocalDraft?.()||(api.getCandles&&(await api.getCandles().catch(()=>[])).length))&&!confirm('Link existing local journal and candle data on this device to this account?')){await client.auth.signOut();return;}localStorage.setItem(ownerKey,user);sessionUser=user;signalRiskSession();ui.login.hidden=true;ui.signed.hidden=false;ui.who.textContent=session.user.email||'Signed in';handoff();}
async function init(a){api=a;const section=document.createElement('section');section.className='dk-card';section.innerHTML='<h2>Cloud sync (beta)</h2><p id="dkCloudStatus" class="dk-status">Local only • sign in to sync</p><p id="dkCloudCandles" class="dk-muted">Market candles: saved on this device until signed in and synced.</p><div id="dkCloudLogin" class="dk-form"><label>Email<input id="dkCloudEmail" type="email" autocomplete="email"></label><label>Password<input id="dkCloudPassword" type="password" autocomplete="current-password"></label><div class="dk-actions dk-wide"><button id="dkCloudSignIn">Sign in</button><button id="dkCloudRegister">Create account</button><button id="dkCloudResend">Resend confirmation</button></div></div><div id="dkCloudSigned" hidden><p id="dkCloudWho"></p><div class="dk-actions"><button id="dkCloudSync">Sync now</button><button id="dkCloudOut">Sign out</button></div></div><p class="dk-muted">Same account on iPad and computer. Journal revisions, plans, capture-draft backups, levels and state history sync automatically. Incoming versions never replace your active editor. Imported NQ and SPX candles sync separately as immutable, owner-protected chunks. Existing local copies are retained. Signing out does not erase your local history; use only your own devices.</p>';a.mount.prepend(section);const $=id=>document.getElementById(id);ui={status:$('dkCloudStatus'),login:$('dkCloudLogin'),signed:$('dkCloudSigned'),who:$('dkCloudWho'),candles:$('dkCloudCandles')};
 async function connect(){if(!client){const lib=await sdk();client=lib.createClient(endpoint,publicKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});client.auth.onAuthStateChange((event,session)=>{setTimeout(()=>acceptSession(session).catch(e=>setStatus(e.message)),0);});}return client;}
 async function auth(create){try{await connect();const email=$('dkCloudEmail').value.trim(),password=$('dkCloudPassword').value;if(!email||password.length<8)throw Error('Enter email and a password of at least 8 characters.');const res=create?await client.auth.signUp({email,password,options:{emailRedirectTo:'https://k-market-state.vercel.app/'}}):await client.auth.signInWithPassword({email,password});$('dkCloudPassword').value='';if(res.error)throw res.error;if(res.data.session)await acceptSession(res.data.session);else setStatus('Check your email to confirm your account, then sign in.');}catch(e){setStatus(e.message||String(e));}}
 $('dkCloudResend').onclick=async()=>{try{await connect();const email=$('dkCloudEmail').value.trim();if(!email)throw Error('Enter your account email first.');const {error}=await client.auth.resend({type:'signup',email,options:{emailRedirectTo:'https://k-market-state.vercel.app/'}});if(error)throw error;setStatus('If confirmation is still required, a new email has been requested. Already confirmed? Sign in directly.');}catch(e){setStatus(e.message||String(e));}};
 $('dkCloudSignIn').onclick=()=>auth(false);$('dkCloudRegister').onclick=()=>auth(true);$('dkCloudSync').onclick=()=>{candleRequested=true;return sync();};$('dkCloudOut').onclick=async()=>{try{await sync();await client.auth.signOut();sessionUser=null;signalRiskSession();ui.login.hidden=false;ui.signed.hidden=true;setStatus('Signed out • local history retained');}catch(e){setStatus(e.message);}};
 window.addEventListener('online',handoff);window.addEventListener('focus',handoff);window.addEventListener('pageshow',handoff);navigator.serviceWorker?.addEventListener('controllerchange',()=>{if(!client)connect().then(async()=>{const {data}=await client.auth.getSession();await acceptSession(data.session);}).catch(e=>setStatus(e.message));});document.addEventListener('visibilitychange',()=>{if(!document.hidden)handoff();else{api.flushLocal?.();if(sessionUser&&navigator.onLine)sync();}});window.addEventListener('pagehide',()=>{api.flushLocal?.();if(sessionUser&&navigator.onLine&&changeCounter!==savedCounter)sync();});setInterval(()=>{if(sessionUser&&!document.hidden&&!busy)sync();},15000);
 try{await connect();const {data,error}=await client.auth.getSession();if(error)throw error;await acceptSession(data.session);}catch(e){setStatus('Cloud unavailable • local records retained • '+e.message);}
}
async function dictationToken(){if(!client||!sessionUser)throw Error('Sign in to Cloud sync to use AI dictation.');const {data,error}=await client.auth.getSession();if(error||!data.session?.access_token||data.session.user?.id!==sessionUser)throw Error('Your cloud session has expired. Sign in again.');return data.session.access_token;}
async function syncForBackup(){
 // A backup should not mistake an already-running sync or pending changes for completion.
 // Wait briefly for that sync, then request a complete cloud index audit.
 for(let attempt=0;attempt<2;attempt++){
  const start=Date.now();while(busy&&Date.now()-start<20000)await new Promise(resolve=>setTimeout(resolve,200));
  if(busy)return {complete:false,reason:'Cloud sync still running; retry after it completes'};
  for(const index of remoteIndices.values())index.lastAudit=0;
  candleRequested=true;const result=await sync();
  if(result?.complete||result?.reason!=='More local changes pending')return result;
 }
 return {complete:false,reason:'More local changes pending; finish cloud sync and retry'};
}
async function backupToken(){
 if(!client||!sessionUser)throw Error('Sign in to Market State Cloud sync first.');
 const {data,error}=await client.auth.getSession();
 if(error||!data.session?.access_token||data.session.user?.id!==sessionUser)throw Error('Cloud session expired. Sign in again.');
 return data.session.access_token;
}
function restoreCloudEvents(rows){return mergeEvents({schema:'dk-trade-lab-v1',records:[],states:[],levels:[]},rows);}
// Upload an already-saved immutable entry independently of candle sync.
async function syncRiskDeskRecord(recordId){
 const user=sessionUser;if(!client||!user||!api)throw Error('Sign in to sync the confirmed trade.');
 requireOwner(user);
 const rec=api.get().records.find(x=>x.id===recordId);
 if(!rec?.riskDeskEntry||rec.riskDeskEntry.recordId!==recordId)throw Error('Saved confirmed execution unavailable.');
 const event_id='record-'+await digest(rec);
 requireOwner(user);
 const row={user_id:user,event_id,kind:'record',captured_at:new Date(rec.recordedAt).toISOString(),payload:rec};
 const {error}=await client.from('trade_lab_events').upsert([row],{onConflict:'user_id,event_id',ignoreDuplicates:true});
 if(error)throw error;requireOwner(user);
 const index=remoteIndices.get('trade_lab_events');if(index?.user===user)index.ids.add(event_id);
 return true;
}
async function syncRiskDeskImport(importId){
 const user=sessionUser;if(!client||!user||!api)throw Error('Sign in to sync the broker export.');
 requireOwner(user);
 const imp=(api.get().brokerImports||[]).find(x=>x.id===importId);
 if(!imp?.riskDeskExport)throw Error('Saved broker export unavailable.');
 const event_id='broker_import-'+await digest(imp);requireOwner(user);
 const row={user_id:user,event_id,kind:'broker_import',captured_at:new Date(imp.recordedAt).toISOString(),payload:imp};
 const {error}=await client.from('trade_lab_events').upsert([row],{onConflict:'user_id,event_id',ignoreDuplicates:true});
 if(error)throw error;requireOwner(user);
 const index=remoteIndices.get('trade_lab_events');if(index?.user===user)index.ids.add(event_id);
 return true;
}
window.DKTradeLabCloud={init,schedule,mergeLocal,dictationToken,syncForBackup,backupToken,restoreCloudEvents,syncRiskDeskRecord,syncRiskDeskImport,riskSessionReady};
})();