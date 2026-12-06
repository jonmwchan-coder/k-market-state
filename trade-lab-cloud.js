/* Cloud journal beta. Only the public project key is exposed. All records are owner-scoped by RLS. */
(function(){
'use strict';
const endpoint="https://lcmyjxalriloybgbiwpx.supabase.co",publicKey="sb_publishable_yAtIkTPfisKRLPx0Tpd6jA_ybsdWUMm";
const ownerKey='dk-trade-lab-owner-v1';
let client=null,api=null,busy=false,rerun=false,scheduled=null,syncedAt=null;
let ui,sessionUser=null;
const receivedCandleChunks=new Set();
let candleOwner=null;
function setStatus(s){if(ui)ui.status.textContent=s;}
function sdk(){if(window.supabase?.createClient)return Promise.resolve(window.supabase);return new Promise((resolve,reject)=>{let s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0';s.onload=()=>window.supabase?.createClient?resolve(window.supabase):reject(Error('Cloud library unavailable'));s.onerror=()=>{s.remove();reject(Error('Cloud library unavailable; your journal remains local'));};document.head.append(s);});}
function canonical(v){if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v)??'null';}
async function digest(x){const a=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(x)));return Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');}
function unionById(a,b){const map=new Map();for(const v of [...a,...b]){const prev=map.get(v.id);if(prev&&canonical(prev)!==canonical(v))throw Error('Conflicting immutable item '+v.id+'; export both devices before resolving');map.set(v.id,v);}return [...map.values()];}
function mergeRecord(a,b){if(!a)return b;const {notes:an, fills:af,fillHistory:ah,brokerMatch:ab,...abase}=a;const {notes:bn,fills:bf,fillHistory:bh,brokerMatch:bb,...bbase}=b;if(canonical(abase)!==canonical(bbase))throw Error('Conflicting trade record '+a.id+'; original observations were not overwritten');const notes=unionById(an||[],bn||[]).sort((x,y)=>x.at-y.at);const fills=[...(ah||[]),...(bh||[]),...(af?[af]:[]),...(bf?[bf]:[])];const unique=[...new Map(fills.map(f=>[canonical(f),f])).values()].sort((x,y)=>(x.recordedAt||0)-(y.recordedAt||0));if(ab&&bb&&canonical(ab)!==canonical(bb))throw Error('Conflicting broker links on '+a.id);return {...abase,notes,fills:unique.at(-1)||null,...(unique.length>1?{fillHistory:unique.slice(0,-1)}:{}),...(ab||bb?{brokerMatch:ab||bb}:{})};}
function mergeEvents(local,rows){const out=structuredClone(local),records=new Map(out.records.map(x=>[x.id,x]));for(const e of rows){if(e.kind==='record'){const x=e.payload;records.set(x.id,mergeRecord(records.get(x.id),x));}else if(e.kind==='state')out.states=unionById(out.states,[e.payload]);else if(e.kind==='level')out.levels=unionById(out.levels,[e.payload]);else if(e.kind==='broker_import')out.brokerImports=unionById(out.brokerImports||[],[e.payload]);else if(e.kind==='style')out.styles=unionById(out.styles||[],[e.payload]);else if(e.kind==='journal_note')out.dailyNotes=unionById(out.dailyNotes||[],[e.payload]);else if(e.kind==='record_visibility')out.visibility=unionById(out.visibility||[],[e.payload]);else if(e.kind==='account')out.accounts=unionById(out.accounts||[],[e.payload]);}out.records=[...records.values()].sort((a,b)=>a.recordedAt-b.recordedAt);out.states.sort((a,b)=>a.at-b.at);return out;}
async function asEvents(store,user){const result=[];for(const [kind,items] of [['record',store.records],['state',store.states],['level',store.levels],['broker_import',store.brokerImports||[]],['style',store.styles||[]],['journal_note',store.dailyNotes||[]],['record_visibility',store.visibility||[]],['account',store.accounts||[]]])for(const payload of items){const hash=await digest(payload),time=payload.recordedAt||payload.at||Date.now();result.push({user_id:user,event_id:kind+'-'+hash,kind,captured_at:new Date(time).toISOString(),payload});}return result;}
async function readEvents(user){let rows=[];for(let start=0;;start+=500){const {data,error}=await client.from('trade_lab_events').select('event_id,kind,payload').eq('user_id',user).order('event_id',{ascending:true}).range(start,start+499);if(error)throw error;rows.push(...data);if(data.length<500)return rows;}}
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
async function readCandleIndex(user){
 const ids=[];for(let start=0;;start+=500){requireOwner(user);const {data,error}=await client.from('trade_lab_candle_chunks').select('chunk_id').eq('user_id',user).order('chunk_id',{ascending:true}).range(start,start+499);if(error)throw error;requireOwner(user);ids.push(...data.map(x=>x.chunk_id));if(data.length<500)return ids;}
}
async function syncCandles(user){
 if(!api.getCandles||!api.mergeCandles)return '';
 requireOwner(user);if(candleOwner!==user){receivedCandleChunks.clear();candleOwner=user;}
 ui.candles.textContent='Market candles: syncing…';
 const known=new Set(await readCandleIndex(user)),missing=[...known].filter(id=>!receivedCandleChunks.has(id)),failures=[];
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
async function sync(){if(busy){rerun=true;return;}if(!api||!client||!sessionUser){setStatus('Local only • sign in to sync');return;}if(!navigator.onLine){setStatus('Offline • saved on this device');return;}busy=true;const user=sessionUser;try{
 if(localStorage.getItem(ownerKey)!==user)throw Error('This device is linked to a different cloud account.');
 setStatus('Synchronizing…');const remote=await readEvents(user);if(sessionUser!==user)throw Error('Account changed during sync');const merged=mergeEvents(api.get(),remote);if(!api.replace(merged))throw Error('Local storage full — export before continuing');
 const known=new Set(remote.map(x=>x.event_id));const events=(await asEvents(api.get(),user)).filter(x=>!known.has(x.event_id));
 for(let i=0;i<events.length;i+=100){if(sessionUser!==user)throw Error('Account changed during sync');const {error}=await client.from('trade_lab_events').upsert(events.slice(i,i+100),{onConflict:'user_id,event_id',ignoreDuplicates:true});if(error)throw error;}
 syncedAt=new Date();setStatus('Cloud synced '+syncedAt.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+' • '+api.get().records.length+' journal records');
 try{const message=await syncCandles(user);requireOwner(user);setStatus('Cloud synced '+syncedAt.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+' • '+api.get().records.length+' journal records'+message);}catch(e){if(sessionUser===user)ui.candles.textContent='Market candles: sync incomplete; local copies retained · '+(e.message||String(e));}
 }catch(e){setStatus('Sync not complete • local copy retained • '+(e.message||String(e)));}finally{busy=false;if(rerun){rerun=false;schedule();}}}
function schedule(){clearTimeout(scheduled);scheduled=setTimeout(sync,900);}
async function acceptSession(session){const user=session?.user?.id;if(!user){sessionUser=null;receivedCandleChunks.clear();candleOwner=null;if(ui?.candles)ui.candles.textContent='Market candles: local copy retained; sign in to sync';setStatus('Local only • sign in to sync');ui.signed.hidden=true;ui.login.hidden=false;return;}const old=localStorage.getItem(ownerKey);if(old&&old!==user){sessionUser=null;setStatus('Different account: local history is protected. Sign in with the original account.');await client.auth.signOut();return;}if(!old&&(api.get().records.length||(api.getCandles&&(await api.getCandles()).length))&&!confirm('Link existing local journal and candle data on this device to this account?')){await client.auth.signOut();return;}localStorage.setItem(ownerKey,user);sessionUser=user;ui.login.hidden=true;ui.signed.hidden=false;ui.who.textContent=session.user.email||'Signed in';schedule();}
async function init(a){api=a;const section=document.createElement('section');section.className='dk-card';section.innerHTML='<h2>Cloud sync (beta)</h2><p id="dkCloudStatus" class="dk-status">Local only • sign in to sync</p><p id="dkCloudCandles" class="dk-muted">Market candles: saved on this device until signed in and synced.</p><div id="dkCloudLogin" class="dk-form"><label>Email<input id="dkCloudEmail" type="email" autocomplete="email"></label><label>Password<input id="dkCloudPassword" type="password" autocomplete="current-password"></label><div class="dk-actions dk-wide"><button id="dkCloudSignIn">Sign in</button><button id="dkCloudRegister">Create account</button><button id="dkCloudResend">Resend confirmation</button></div></div><div id="dkCloudSigned" hidden><p id="dkCloudWho"></p><div class="dk-actions"><button id="dkCloudSync">Sync now</button><button id="dkCloudOut">Sign out</button></div></div><p class="dk-muted">Same account on iPad and computer. Journal, plans, levels and state history sync. Imported NQ and SPX candles sync separately as immutable, owner-protected chunks. Existing local copies are retained. Signing out does not erase your local history; use only your own devices.</p>';a.mount.prepend(section);const $=id=>document.getElementById(id);ui={status:$('dkCloudStatus'),login:$('dkCloudLogin'),signed:$('dkCloudSigned'),who:$('dkCloudWho'),candles:$('dkCloudCandles')};
 async function connect(){if(!client){const lib=await sdk();client=lib.createClient(endpoint,publicKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});client.auth.onAuthStateChange((event,session)=>{setTimeout(()=>acceptSession(session).catch(e=>setStatus(e.message)),0);});}return client;}
 async function auth(create){try{await connect();const email=$('dkCloudEmail').value.trim(),password=$('dkCloudPassword').value;if(!email||password.length<8)throw Error('Enter email and a password of at least 8 characters.');const res=create?await client.auth.signUp({email,password,options:{emailRedirectTo:'https://k-market-state.vercel.app/'}}):await client.auth.signInWithPassword({email,password});$('dkCloudPassword').value='';if(res.error)throw res.error;if(res.data.session)await acceptSession(res.data.session);else setStatus('Check your email to confirm your account, then sign in.');}catch(e){setStatus(e.message||String(e));}}
 $('dkCloudResend').onclick=async()=>{try{await connect();const email=$('dkCloudEmail').value.trim();if(!email)throw Error('Enter your account email first.');const {error}=await client.auth.resend({type:'signup',email,options:{emailRedirectTo:'https://k-market-state.vercel.app/'}});if(error)throw error;setStatus('If confirmation is still required, a new email has been requested. Already confirmed? Sign in directly.');}catch(e){setStatus(e.message||String(e));}};
 $('dkCloudSignIn').onclick=()=>auth(false);$('dkCloudRegister').onclick=()=>auth(true);$('dkCloudSync').onclick=sync;$('dkCloudOut').onclick=async()=>{try{await sync();await client.auth.signOut();sessionUser=null;ui.login.hidden=false;ui.signed.hidden=true;setStatus('Signed out • local history retained');}catch(e){setStatus(e.message);}};
 window.addEventListener('online',schedule);window.addEventListener('focus',schedule);navigator.serviceWorker?.addEventListener('controllerchange',()=>{if(!client)connect().then(async()=>{const {data}=await client.auth.getSession();await acceptSession(data.session);}).catch(e=>setStatus(e.message));});document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});setInterval(()=>{if(sessionUser&&!document.hidden)schedule();},60000);
 try{await connect();const {data,error}=await client.auth.getSession();if(error)throw error;await acceptSession(data.session);}catch(e){setStatus('Cloud unavailable • local records retained • '+e.message);}
}
window.DKTradeLabCloud={init,schedule};
})();