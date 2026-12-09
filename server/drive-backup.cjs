'use strict';
// Server only. No credentials or OAuth refresh tokens may leave this module.
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const SUPABASE='https://lcmyjxalriloybgbiwpx.supabase.co';
const PUBLIC='sb_publishable_yAtIkTPfisKRLPx0Tpd6jA_ybsdWUMm';
const ORIGIN='https://k-market-state.vercel.app';
const REDIRECT=ORIGIN+'/api/drive/callback';
const SCOPE='https://www.googleapis.com/auth/drive.file';
const FOLDER='Market State Backups';
const CONN='market_state_drive_connections',RUNS='market_state_drive_runs';
const KINDS=new Set(['record','state','level','style','broker_import','journal_note','record_visibility','account','capture_draft']);
const hex=(b)=>b.toString('hex'),hash=(s)=>crypto.createHash('sha256').update(s).digest('hex');
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v)??'null';
function fail(message,status=400){const e=Error(message);e.status=status;return e;}
function config(){
 const {GOOGLE_DRIVE_CLIENT_ID:id,GOOGLE_DRIVE_CLIENT_SECRET:secret,GOOGLE_DRIVE_REDIRECT_URI:redirect,SUPABASE_SECRET_KEY:db,GOOGLE_DRIVE_TOKEN_KEY:key,CRON_SECRET:cron,GROQ_ALLOWED_EMAIL:allowed}=process.env;
 if(!id||!secret||redirect!==REDIRECT||!db?.startsWith('sb_secret_')||!/^[a-f0-9]{64}$/i.test(key||'')||typeof cron!=='string'||cron.length<32||!allowed?.trim())throw fail('Drive backup server credentials are not fully configured.',503);
 if(process.env.VERCEL_ENV&&process.env.VERCEL_ENV!=='production')throw fail('Drive authorization is restricted to production.',503);
 return {id,secret,redirect,db,key:Buffer.from(key,'hex'),cron,allowed:allowed.trim().toLowerCase()};
}
function same(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y);}
function subkey(c,purpose){return Buffer.from(crypto.hkdfSync('sha256',c.key,Buffer.from('market-state-drive-v1'),Buffer.from(purpose),32));}
function seal(c,value,purpose,context){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',subkey(c,purpose),iv);cipher.setAAD(Buffer.from(context));const data=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);
 return [iv,cipher.getAuthTag(),data].map(x=>x.toString('base64url')).join('.');
}
function unseal(c,value,purpose,context){
 try{const parts=String(value).split('.').map(x=>Buffer.from(x,'base64url'));if(parts.length!==3||parts[0].length!==12||parts[1].length!==16)throw Error('Invalid envelope');const dec=crypto.createDecipheriv('aes-256-gcm',subkey(c,purpose),parts[0]);dec.setAAD(Buffer.from(context));dec.setAuthTag(parts[1]);return JSON.parse(Buffer.concat([dec.update(parts[2]),dec.final()]).toString());}catch(e){throw fail('Encrypted authorization could not be verified. Reconnect Google Drive.',401);}
}
const qs=o=>new URLSearchParams(Object.entries(o).filter(([,v])=>v!==undefined)).toString();
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const iso=()=>new Date().toISOString();
async function request(url,options={},label='Request'){
 let r;try{r=await fetch(url,{...options,signal:AbortSignal.timeout(options.timeout||20000),redirect:'error'});}catch(e){throw fail(label+' failed or timed out.',502);}
 if(!r.ok)throw fail(label+' failed (HTTP '+r.status+').',r.status===401||r.status===403?401:502);
 return r;
}
async function owner(c,req){
 const auth=req.headers.authorization||'';
 if(typeof auth!=='string'||auth.length>8192||!/^Bearer [A-Za-z0-9._-]+$/.test(auth))throw fail('Sign in to Market State Cloud sync first.',401);
 const r=await request(SUPABASE+'/auth/v1/user',{headers:{apikey:PUBLIC,Authorization:auth}},'Market State account verification'),u=await r.json();
 if(!uuid(u.id)||u.email?.trim().toLowerCase()!==c.allowed||!u.email_confirmed_at)throw fail('This Market State account is not authorized for Drive backups.',403);
 return {id:u.id,email:c.allowed};
}
async function db(c,table,params={},opts={}){
 const h={apikey:c.db,'Content-Type':'application/json',...(opts.headers||{})};if(opts.prefer)h.Prefer=opts.prefer;
 const r=await request(SUPABASE+'/rest/v1/'+table+'?'+qs(params),{method:opts.method||'GET',headers:h,body:opts.body===undefined?undefined:JSON.stringify(opts.body),timeout:opts.timeout||20000},'Backup database');
 const body=await r.text();return body?JSON.parse(body):[];
}
async function connection(c,id){
 const rows=await db(c,CONN,{select:'*',user_id:'eq.'+id,limit:1});return rows[0]||null;
}
function begin(c,u){
 const state=crypto.randomBytes(32).toString('base64url'),verifier=crypto.randomBytes(48).toString('base64url');
 const cookie=seal(c,{id:u.id,email:u.email,state,verifier,exp:Date.now()+600000},'oauth-state',ORIGIN);
 const url='https://accounts.google.com/o/oauth2/v2/auth?'+qs({client_id:c.id,redirect_uri:c.redirect,response_type:'code',scope:SCOPE,access_type:'offline',prompt:'consent',state,code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
 return {cookie,url};
}
function stateCookie(req){return String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-ms-drive='))?.slice('__Host-ms-drive='.length)||'';}
function verifiedState(c,cookie,state){
 const s=unseal(c,cookie,'oauth-state',ORIGIN);
 if(!uuid(s.id)||s.email!==c.allowed||!Number.isFinite(s.exp)||s.exp<Date.now()||!same(s.state,state)||!s.verifier)throw fail('Google authorization expired or did not match this browser. Try connecting again.',400);
 return s;
}
async function tokenRequest(c,params){
 const r=await request('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:qs({client_id:c.id,client_secret:c.secret,...params})},'Google authorization');
 const t=await r.json();if(!t.access_token)throw fail('Google did not return an access token.',502);return t;
}
const driveHeaders=t=>({Authorization:'Bearer '+t,'Content-Type':'application/json'});
async function google(t,path,params={},opts={}){
 const r=await request('https://www.googleapis.com/drive/v3/'+path+'?'+qs(params),{method:opts.method||'GET',headers:driveHeaders(t),body:opts.body===undefined?undefined:JSON.stringify(opts.body)},'Google Drive');return r.json();
}
async function folderFor(token,previous){
 if(previous){try{const f=await google(token,'files/'+encodeURIComponent(previous),{fields:'id,mimeType,trashed'});if(!f.trashed&&f.mimeType==='application/vnd.google-apps.folder')return f.id;}catch(e){if(e.status!==401&&e.status!==502)throw e;}}
 // Only find folders created by this application; drive.file limits the accessible set.
 const q="trashed = false and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='marketState' and value='backup-folder-v1' }";
 const found=await google(token,'files',{q,fields:'nextPageToken,files(id,name)',pageSize:100});
 if(found.files?.length===1&&!found.nextPageToken)return found.files[0].id;
 if(found.files?.length||found.nextPageToken)throw fail('More than one app backup folder exists. Resolve the folder selection before reconnecting.',409);
 const f=await google(token,'files',{fields:'id'},{method:'POST',body:{name:FOLDER,mimeType:'application/vnd.google-apps.folder',appProperties:{marketState:'backup-folder-v1'}}});
 if(!f.id)throw fail('Google Drive folder could not be created.',502);return f.id;
}
async function finishConnection(c,s,code){
 if(typeof code!=='string'||!code||code.length>4096)throw fail('Google authorization code missing.');
 // Revalidate the owner's identity at callback time, not just at authorization start.
 const admin=await request(SUPABASE+'/auth/v1/admin/users/'+encodeURIComponent(s.id),{headers:{apikey:c.db}},'Backup owner verification');
 const current=await admin.json();if(current.id!==s.id||current.email?.trim().toLowerCase()!==c.allowed||!current.email_confirmed_at)throw fail('Backup account is no longer authorized.',403);
 const t=await tokenRequest(c,{code,code_verifier:s.verifier,redirect_uri:c.redirect,grant_type:'authorization_code'});
 if(!t.refresh_token||!String(t.scope||'').split(' ').includes(SCOPE))throw fail('Google did not grant persistent drive.file access. Reconnect and approve access.',400);
 const info=await google(t.access_token,'about',{fields:'user(permissionId,emailAddress)'}),g=info.user;
 if(!g?.permissionId)throw fail('Unable to verify the Google Drive account.',502);
 const old=await connection(c,s.id);
 if(old?.lease_until&&Date.parse(old.lease_until)>Date.now())throw fail('A backup is currently running. Reconnect after it finishes.',409);
 if(old&&old.google_permission_id!==g.permissionId)throw fail('A different Google Drive account is already linked. Existing connection and backups preserved.',409);
 const folder=await folderFor(t.access_token,old?.folder_id);
 const body={user_id:s.id,cloud_email:s.email,google_email:g.emailAddress||null,google_permission_id:g.permissionId,folder_id:folder,encrypted_refresh:seal(c,t.refresh_token,'refresh-token',s.id),connected_at:iso()};
 // Only the authorized owner can reach this callback. Reconnecting never deletes backup files.
 if(old){const rows=await db(c,CONN,{user_id:'eq.'+s.id,or:'(lease_until.is.null,lease_until.lt.'+iso()+')'},{method:'PATCH',prefer:'return=representation',body});if(rows.length!==1)throw fail('A backup started while authorizing. Reconnect when finished.',409);}
 else await db(c,CONN,{}, {method:'POST',prefer:'return=minimal',body});
}
function verifyRow(kind,row,id,ownerId){
 if(row.user_id!==ownerId||!row.payload||typeof row.payload!=='object'||Array.isArray(row.payload))throw fail('Backup source contains an invalid or foreign record.',500);
 if(kind==='events'){
  if(!KINDS.has(row.kind)||typeof row.payload.id!=='string'||row.event_id!==row.kind+'-'+hash(canonical(row.payload)))throw fail('Journal event checksum mismatch. No verified backup written.',500);
 }else if(row.chunk_id!==hash(canonical(row.payload))||row.payload.schema!=='dk-candle-chunk-v1'||!Array.isArray(row.payload.bars))throw fail('Market candle chunk checksum mismatch. No verified backup written.',500);
 if(typeof row[id]!=='string')throw fail('Backup source identifier is missing.',500);
}
async function collect(c,id,table,key,clock,cutoff,kind,pageSize){
 const filters={user_id:'eq.'+id,[clock]:'lte.'+cutoff};
 const CAP=200000;
 const ids=await db(c,table,{...filters,select:key,order:key+'.asc',limit:1});
 const validId=v=>typeof v==='string'&&v.length>0;
 if(!Array.isArray(ids)||ids.length>1||ids.some(row=>!validId(row?.[key])))throw fail('Backup source returned an invalid first record.',502);
 // Postgres uses its column collation for both ORDER BY and gt. JavaScript
 // code-unit comparison is not that collation. Trust the DB cursor order,
 // but reject duplicates/non-progress and audit against an independent scan.
 const rows=[],seen=new Set();let last=null;
 for(;;){
  const data=await db(c,table,{...filters,select:'*',order:key+'.asc',limit:pageSize,...(last===null?{}:{[key]:'gt.'+last})});
  if(!Array.isArray(data)||data.length>pageSize)throw fail('Backup source returned an invalid page.',502);
  if(!data.length)break;
  for(const row of data){
   verifyRow(kind,row,key,id);
   const value=row[key];
   if(!validId(value)||seen.has(value))throw fail('Backup source paging repeated an identifier. No verified backup written.',502);
   seen.add(value);rows.push(row);last=value;
   if(rows.length>CAP)throw fail('Snapshot is too large for the current full-backup worker. No data discarded; use the manual export and upgrade the backup worker.',503);
  }
 }
 // Independently audit every ID by offset in the same database order.
 // This catches omitted rows, bad cursors, and unexpected short REST pages.
 const expected=[],audited=new Set();
 for(;;){
  const data=await db(c,table,{...filters,select:key,order:key+'.asc',limit:500,offset:expected.length});
  if(!Array.isArray(data)||data.length>500)throw fail('Backup source audit returned an invalid page.',502);
  if(!data.length)break;
  for(const row of data){
   const value=row?.[key];
   if(!validId(value)||audited.has(value))throw fail('Backup source audit repeated an identifier. No verified backup written.',502);
   audited.add(value);expected.push(value);
   if(expected.length>CAP)throw fail('Snapshot exceeds current worker capacity.',503);
  }
 }
 if(ids.length!==Math.min(1,rows.length)||(ids.length&&ids[0][key]!==rows[0][key])||expected.length!==rows.length||expected.some((v,i)=>v!==rows[i][key]))throw fail('Cloud history changed during snapshot or was incomplete. Retry backup.',409);
 return rows;
}
function buildArchive(ownerId,cutoff,events,candleChunks){
 if(!uuid(ownerId))throw fail('Invalid snapshot owner.');
 for(const row of events)verifyRow('events',row,'event_id',ownerId);
 for(const row of candleChunks)verifyRow('candles',row,'chunk_id',ownerId);
 if(new Set(events.map(r=>r.event_id)).size!==events.length||new Set(candleChunks.map(r=>r.chunk_id)).size!==candleChunks.length)throw fail('Duplicate source row IDs.');
 const payload={owner:ownerId,cutoff,events,candleChunks};
 return {schema:'dk-market-state-cloud-backup-v1',formatVersion:1,exportedAtUtc:cutoff,scope:'All journal events and market candle chunks synchronized to the cloud through this cutoff; excludes unsynced device data and local preferences.',counts:{events:events.length,candleChunks:candleChunks.length},sha256:hash(JSON.stringify(payload)),payload};
}
async function upload(t,archive,folder){
 const bytes=zlib.gzipSync(Buffer.from(JSON.stringify(archive)),{level:6}),md5=crypto.createHash('md5').update(bytes).digest('hex');
 const name='Market-State-cloud-'+archive.exportedAtUtc.replace(/[:.]/g,'-')+'.json.gz';
 const metadata={name,parents:[folder],mimeType:'application/gzip',appProperties:{marketState:'cloud-backup-v1',sha256:archive.sha256}};
 const r=await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,md5Checksum,sha256Checksum,parents',{method:'POST',headers:{...driveHeaders(t),'X-Upload-Content-Type':'application/gzip','X-Upload-Content-Length':String(bytes.length)},body:JSON.stringify(metadata)},'Drive upload initialization');
 const location=r.headers.get('location');let url;try{url=new URL(location);}catch(e){throw fail('Drive upload session missing.',502);}
 if(url.protocol!=='https:'||url.hostname!=='www.googleapis.com'||!url.pathname.startsWith('/upload/drive/'))throw fail('Invalid Google upload session.',502);
 const result=await request(url.href,{method:'PUT',headers:{Authorization:'Bearer '+t,'Content-Type':'application/gzip','Content-Length':String(bytes.length)},body:bytes,timeout:90000},'Drive backup upload');
 const file=await result.json();if(!file.id)throw fail('Google did not return a stored file ID.',502);
 const stored=await google(t,'files/'+encodeURIComponent(file.id),{fields:'id,name,size,md5Checksum,sha256Checksum,parents,trashed,appProperties'});
 if(stored.trashed||!stored.parents?.includes(folder)||Number(stored.size)!==bytes.length||stored.md5Checksum!==md5||stored.appProperties?.sha256!==archive.sha256||stored.sha256Checksum&&stored.sha256Checksum!==hash(bytes))throw fail('Stored backup verification failed. Existing backup files were retained.',502);
 return {file_id:file.id,file_name:name,bytes:bytes.length,event_count:archive.counts.events,chunk_count:archive.counts.candleChunks,sha256:archive.sha256};
}
async function runBackup(c,conn,mode){
 if(!conn||conn.cloud_email!==c.allowed)throw fail('Connect your Google Drive account first.',409);
 const id=crypto.randomUUID(),started=iso(),day=started.slice(0,10);
 if(mode==='automatic'&&conn.last_auto_day===day)return {skipped:true,reason:'A verified automatic backup already exists for this UTC day.'};
 const leased=await db(c,CONN,{user_id:'eq.'+conn.user_id,or:'(lease_until.is.null,lease_until.lt.'+started+')',...(mode==='automatic'?{and:'(or(last_auto_day.is.null,last_auto_day.neq.'+day+'))'}:{})},{method:'PATCH',prefer:'return=representation',body:{lease_id:id,lease_until:new Date(Date.now()+360000).toISOString(),last_attempt_at:started}});
 if(leased.length!==1)throw fail('A backup is already running or the daily backup has completed.',409);
 conn=leased[0];let inserted=false;
 const ownLease={user_id:'eq.'+conn.user_id,lease_id:'eq.'+id};
 try{
  await db(c,RUNS,{}, {method:'POST',prefer:'return=minimal',body:{id,user_id:conn.user_id,folder_id:conn.folder_id,started_at:started,mode,status:'running'}});inserted=true;
  const admin=await request(SUPABASE+'/auth/v1/admin/users/'+encodeURIComponent(conn.user_id),{headers:{apikey:c.db}},'Backup owner verification');
  const current=await admin.json();if(current.id!==conn.user_id||current.email?.trim().toLowerCase()!==c.allowed||!current.email_confirmed_at)throw fail('Backup account is no longer authorized.',403);
  const refresh=unseal(c,conn.encrypted_refresh,'refresh-token',conn.user_id),t=await tokenRequest(c,{refresh_token:refresh,grant_type:'refresh_token'});
  const [events,chunks]=await Promise.all([collect(c,conn.user_id,'trade_lab_events','event_id','received_at',started,'events',100),collect(c,conn.user_id,'trade_lab_candle_chunks','chunk_id','created_at',started,'candles',8)]);
  const archive=buildArchive(conn.user_id,started,events,chunks),uploaded=await upload(t.access_token,archive,conn.folder_id);
  const finished=iso();
  await db(c,RUNS,{id:'eq.'+id,user_id:'eq.'+conn.user_id},{method:'PATCH',prefer:'return=minimal',body:{status:'verified',finished_at:finished,...uploaded}});
  await db(c,CONN,ownLease,{method:'PATCH',prefer:'return=minimal',body:{last_success_at:finished,last_error:null,...(mode==='automatic'?{last_auto_day:day}:{}),lease_id:null,lease_until:null}});
  return {status:'verified',finished_at:finished,...uploaded};
 }catch(e){
  const error=e.status?e.message:'Backup worker failed; existing backups retained.';
  try{if(inserted)await db(c,RUNS,{id:'eq.'+id,user_id:'eq.'+conn.user_id,status:'eq.running'},{method:'PATCH',prefer:'return=minimal',body:{status:'failed',finished_at:iso(),error}});}catch(ignore){}
  try{await db(c,CONN,ownLease,{method:'PATCH',prefer:'return=minimal',body:{last_error:error,lease_id:null,lease_until:null}});}catch(ignore){}
  throw fail(error,e.status||500);
 }
}
async function publicStatus(c,u){
 const x=await connection(c,u.id);
 if(!x)return {configured:true,connected:false,schedule:'Nightly, 04:00 UTC'};
 const fields='id,folder_id,started_at,finished_at,mode,status,file_id,file_name,bytes,event_count,chunk_count,sha256,error';
 const common={user_id:'eq.'+u.id,folder_id:'eq.'+x.folder_id,select:fields};
 const [history,automatic,verified]=await Promise.all([db(c,RUNS,{...common,order:'started_at.desc',limit:50}),db(c,RUNS,{...common,mode:'eq.automatic',status:'eq.verified',order:'finished_at.desc',limit:1}),db(c,RUNS,{...common,status:'eq.verified',order:'finished_at.desc',limit:1})]);
 const lastAuto=automatic[0],latest=verified[0];
 return {configured:true,connected:true,googleEmail:x.google_email,folderId:x.folder_id,connectedAt:x.connected_at,lastSuccess:latest?.finished_at||null,lastAutomatic:lastAuto?.finished_at||null,lastAttempt:x.last_attempt_at,lastError:x.last_error,running:!!x.lease_until&&Date.parse(x.lease_until)>Date.now(),schedule:'Nightly, 04:00 UTC',history};
}
async function handle(action,req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
 const json=(status,value)=>res.status(status).json(value);
 const isCallback=action==='callback';
 const clear='__Host-ms-drive=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
 try{
  if(action!=='cron'&&req.headers.host!=='k-market-state.vercel.app')throw fail('Use the normal Market State production address.',403);
  const c=config();
  if(action==='cron'){
   if(req.method!=='GET'||!same(req.headers.authorization,'Bearer '+c.cron))throw fail('Unauthorized scheduled backup.',401);
   const rows=await db(c,CONN,{select:'*',cloud_email:'eq.'+c.allowed,limit:2});
   if(rows.length===0)return json(200,{skipped:true,reason:'Drive not connected'});
   if(rows.length!==1)throw fail('Ambiguous backup account; no backup attempted.',409);
   return json(200,await runBackup(c,rows[0],'automatic'));
  }
  if(isCallback){
   if(req.method!=='GET')throw fail('GET required.',405);
   res.setHeader('Set-Cookie',clear);
   const q=req.query||{},s=verifiedState(c,stateCookie(req),q.state);
   if(q.error)throw fail('Google authorization cancelled or declined.');
   await finishConnection(c,s,q.code);
   res.statusCode=303;res.setHeader('Location',ORIGIN+'/?drive=connected');return res.end();
  }
  if(action==='status'){
   if(req.method!=='GET')throw fail('GET required.',405);return json(200,await publicStatus(c,await owner(c,req)));
  }
  if(req.method!=='POST'||req.headers.origin!==ORIGIN)throw fail('Same-origin POST required.',403);
  const u=await owner(c,req);
  if(action==='connect'){
   const a=begin(c,u);
   res.setHeader('Set-Cookie','__Host-ms-drive='+a.cookie+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600');
   return json(200,{url:a.url});
  }
  if(action==='backup')return json(200,await runBackup(c,await connection(c,u.id),'manual'));
  return json(404,{error:'Unknown backup endpoint'});
 }catch(e){
  // Never echo provider responses, request URLs, OAuth tokens, secret keys, or raw journal contents.
  const message=e.status?e.message:'Backup service encountered an unexpected error.';
  if(isCallback){res.setHeader('Set-Cookie',clear);res.statusCode=303;res.setHeader('Location',ORIGIN+'/?drive=error');return res.end();}
  return json(e.status||500,{error:message});
 }
}
module.exports={handle,buildArchive,verifyRow,canonical,seal,unseal,begin,verifiedState,same,hash};
