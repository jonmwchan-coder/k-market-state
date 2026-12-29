/* V25.8.1: lossless compact journal storage; IndexedDB protects quota-bound migration.
   No records, revisions, or source IDs are pruned. Portable backups remain ordinary JSON. */
(function(root){
'use strict';
const MAGIC='DKH1|',MAX=0xd7ff-32,RESET=256,FIRST=257,MAX_BYTES=128*1024*1024;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
function hash(bytes){let h=2166136261;for(const b of bytes)h=Math.imul(h^b,16777619);return (h>>>0).toString(16).padStart(8,'0');}
function pack(raw){
 if(typeof raw!=='string')throw Error('Journal encoding requires text.');
 if(raw.length<16384)return raw;
 const bytes=encoder.encode(raw);if(bytes.length>MAX_BYTES)throw Error('Journal exceeds compact storage safety limit.');
 const chunks=[],buf=[];const push=c=>{buf.push(c+32);if(buf.length>=8192){chunks.push(String.fromCharCode(...buf));buf.length=0;}};
 let dict=new Map(),next=FIRST,p=bytes[0];
 for(let i=1;i<bytes.length;i++){
  const b=bytes[i],k=p*256+b,n=dict.get(k);
  if(n!==undefined){p=n;continue;}
  push(p);
  if(next<MAX)dict.set(k,next++);else{push(RESET);dict=new Map();next=FIRST;}
  p=b;
 }
 push(p);if(buf.length)chunks.push(String.fromCharCode(...buf));
 const packed=MAGIC+bytes.length+'|'+hash(bytes)+'|'+chunks.join('');
 return packed.length<raw.length&&encoder.encode(packed).length<bytes.length?packed:raw;
}
// High-pressure journals contain many long repeated capture snapshots.
// Literal bytes 0..255, then match length + 256 and two base-32768 offset digits.
// No surrogate code units. Only replace the same key after a full round trip.
const DENSE='DKH2|';
function densePack(raw){
 const bytes=encoder.encode(raw),size=bytes.length;
 if(!size||size>MAX_BYTES)throw Error('Invalid journal size.');
 const table=new Uint32Array(1<<18),chunks=[],buf=[];
 for(let i=0;i<size;){
  const slot=Math.imul((bytes[i]<<24)|(bytes[i+1]<<16)|(bytes[i+2]<<8)|bytes[i+3],0x9e3779b1)>>>14;
  const prev=table[slot]-1;table[slot]=i+1;
  let n=0;
  if(prev>=0)while(n<54000&&i+n<size&&bytes[prev+n]===bytes[i+n])n++;
  if(n>=5){const distance=i-prev;buf.push(256+n,distance>>>15,distance&32767);i+=n;}
  else buf.push(bytes[i++]);
  if(buf.length>=8192){chunks.push(String.fromCharCode(...buf));buf.length=0;}
 }
 return DENSE+size+'|'+hash(bytes)+'|'+chunks.join('')+String.fromCharCode(...buf);
}
function denseUnpack(raw){
 const a=raw.indexOf('|',DENSE.length),b=raw.indexOf('|',a+1),size=Number(raw.slice(DENSE.length,a));
 if(a<0||b<0||!Number.isSafeInteger(size)||size<=0||size>MAX_BYTES)throw Error('Invalid dense journal header.');
 const out=new Uint8Array(size);let at=0;
 for(let i=b+1;i<raw.length;i++){
  const code=raw.charCodeAt(i);
  if(at>=size)throw Error('Dense journal exceeds declared length.');
  if(code<256){out[at++]=code;continue;}
  const n=code-256,hi=raw.charCodeAt(++i),lo=raw.charCodeAt(++i),distance=hi*32768+lo;
  if(i>=raw.length||hi>=32768||lo>=32768||distance<1||distance>at||n<5||n>54000||at+n>size)throw Error('Invalid dense journal reference.');
  for(let j=0;j<n;j++){out[at]=out[at-distance];at++;}
 }
 if(at!==size||hash(out)!==raw.slice(a+1,b))throw Error('Dense journal verification failed.');
 return decoder.decode(out);
}
function unpack(raw){
 if(typeof raw==='string'&&raw.startsWith(DENSE))return denseUnpack(raw);
 if(raw===null)return null;
 if(typeof raw!=='string')throw Error('Invalid journal storage value.');
 if(!raw.startsWith(MAGIC))return raw;
 const a=raw.indexOf('|',MAGIC.length),b=raw.indexOf('|',a+1);
 if(a<0||b<0)throw Error('Invalid compact journal header.');
 const size=Number(raw.slice(MAGIC.length,a)),expected=raw.slice(a+1,b);
 if(!Number.isSafeInteger(size)||size<=0||size>MAX_BYTES||!/^[0-9a-f]{8}$/.test(expected))throw Error('Invalid compact journal length or checksum.');
 const bytes=new Uint8Array(size),prefix=new Uint16Array(MAX),suffix=new Uint8Array(MAX),stack=new Uint8Array(MAX+1);
 let next=FIRST,prev=-1,at=0;
 function emit(c){if(at>=size)throw Error('Compact journal exceeds declared size.');bytes[at++]=c;}
 function expand(c){
  let n=0;
  while(c>=FIRST){if(c>=next||n>=MAX)throw Error('Invalid compact journal dictionary.');stack[n++]=suffix[c];c=prefix[c];}
  if(c<0||c>255)throw Error('Invalid compact journal symbol.');
  stack[n++]=c;const first=c;while(n)emit(stack[--n]);return first;
 }
 for(let i=b+1;i<raw.length;i++){
  const code=raw.charCodeAt(i)-32;
  if(code===RESET){next=FIRST;prev=-1;continue;}
  if(code<0||code>=MAX||code>next||code===next&&prev<0)throw Error('Invalid compact journal code.');
  let first;
  if(code===next){first=expand(prev);emit(first);}else first=expand(code);
  if(prev>=0&&next<MAX){prefix[next]=prev;suffix[next]=first;next++;}
  prev=code;
 }
 if(at!==size||hash(bytes)!==expected)throw Error('Compact journal checksum mismatch. Original storage retained.');
 return decoder.decode(bytes);
}
function parse(raw){if(raw===null)return null;const obj=JSON.parse(unpack(raw));if(!obj||obj.schema!=='dk-trade-lab-v1'||!['records','states','levels'].every(k=>Array.isArray(obj[k])))throw Error('Unrecognized journal history format. Original storage retained.');return obj;}
function createVault(idb,name){
 let dbPromise;
 function db(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
  if(!idb)return reject(Error('IndexedDB recovery storage unavailable.'));
  const r=idb.open(name,1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('migration'))r.result.createObjectStore('migration',{keyPath:'id'});};
  r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();dbPromise=null;};resolve(r.result);};r.onerror=()=>reject(r.error||Error('Could not open recovery storage.'));r.onblocked=()=>reject(Error('Recovery storage is blocked by another window.'));
 });return dbPromise;}
 async function get(){const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction('migration','readonly'),r=tx.objectStore('migration').get('legacy');r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error);tx.onabort=()=>reject(tx.error);});}
 async function put(value){
  const d=await db();await new Promise((resolve,reject)=>{const tx=d.transaction('migration','readwrite');tx.objectStore('migration').put(value);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Recovery write aborted.'));});
  const saved=await get();if(JSON.stringify(saved)!==JSON.stringify(value))throw Error('Recovery copy failed read-back verification.');
 }
 return {get,put};
}
function create(storage,vault,key,merge,owner=()=>null){
 const compactKey=key+'-compact-v1',appendPrefix=key+'-append-v1|';
 // V25.9: independently durable small writes; remove only after verified compaction.
 const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v)??'null';
 function queuedRaw(){const rows=[];for(let n=0;n<storage.length;n++){const k=storage.key(n);if(k?.startsWith(appendPrefix)){const raw=storage.getItem(k);if(raw!==null)rows.push({key:k,raw});}}return rows;}
 function queued(){return queuedRaw().map(x=>{const v=JSON.parse(x.raw);if(!['states','captureDrafts'].includes(v.field)||typeof v.event?.id!=='string'||x.key!==appendPrefix+v.field+'|'+v.event.id)throw Error('Invalid incremental journal entry; preserved for recovery.');if(v.owner&&v.owner!==owner())throw Error('Incremental history belongs to another local account; original data retained.');return {...x,...v};});}
 function append(field,event){if(!['states','captureDrafts'].includes(field)||typeof event?.id!=='string')throw Error('Invalid incremental journal event.');const k=appendPrefix+field+'|'+event.id,raw=JSON.stringify({owner:owner(),field,event}),prior=storage.getItem(k);if(prior!==null){const v=JSON.parse(prior);if(canonical(v.event)!==canonical(event)||v.owner&&v.owner!==owner())throw Error('Conflicting incremental journal event; original retained.');return;}storage.setItem(k,raw);if(storage.getItem(k)!==raw)throw Error('Incremental journal read-back failed.');}
 function overlay(base,rows=queued()){if(!rows.length)return base;let out=base||{schema:'dk-trade-lab-v1',records:[],states:[],levels:[]};for(const field of ['states','captureDrafts']){const subset=rows.filter(x=>x.field===field);if(!subset.length)continue;const map=new Map((out[field]||[]).map(x=>[x.id,x]));for(const x of subset){const old=map.get(x.event.id);if(old&&canonical(old)!==canonical(x.event)){if(typeof merge!=='function')throw Error('Conflicting incremental journal event; both copies retained.');out=merge(out,{schema:out.schema,records:[],states:[],levels:[],[field]:[x.event]});}else if(!old)map.set(x.event.id,x.event);}const values=[...map.values()];if(field==='states')values.sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id)));out={...out,[field]:values};}return out;}
 function pendingCount(){return queuedRaw().length;}
 function token(){return JSON.stringify([storage.getItem(key),storage.getItem(compactKey),queuedRaw().sort((a,b)=>a.key.localeCompare(b.key))]);}
 function read(){
  const legacy=parse(storage.getItem(key)),compact=parse(storage.getItem(compactKey));
  if(legacy&&compact){if(typeof merge!=='function')throw Error('Cannot safely merge old and new journal copies.');return overlay(merge(compact,legacy));}
  return overlay(compact||legacy);
 }
 let lastAttempt=-Infinity;
 function recoverSpace(){
  const old=storage.getItem(compactKey);
  if(!old||old.startsWith(DENSE)||storage.getItem(key)!==null)return false;
  if(Date.now()-lastAttempt<15000)return false;
  const raw=unpack(old);parse(raw);
  const packed=densePack(raw);
  if(packed.length>=old.length){lastAttempt=Date.now();return false;}
  if(unpack(packed)!==raw||storage.getItem(compactKey)!==old)return false;
  storage.setItem(compactKey,packed);
  if(storage.getItem(compactKey)!==packed)throw Error('Journal read-back failed.');
  return true;
 }
 function withSpace(write){
  try{return write();}catch(e){
   if(e.name!=='QuotaExceededError'||!recoverSpace())throw e;
   return write();
  }
 }
 function checkedSet(k,raw){
  const dense=storage.getItem(k)?.startsWith(DENSE);
  let packed=dense?densePack(raw):pack(raw);
  if(unpack(packed)!==raw)throw Error('Lossless journal encoding verification failed.');
  try{storage.setItem(k,packed);}catch(e){
   if(dense||e.name!=='QuotaExceededError')throw e;
   const smaller=densePack(raw);
   if(smaller.length>=packed.length||unpack(smaller)!==raw)throw e;
   packed=smaller;storage.setItem(k,packed);
  }
  if(storage.getItem(k)!==packed)throw Error('Journal storage read-back failed; preserve both copies.');
 }
 function write(value){
  const pending=queued(),raw=JSON.stringify(value);parse(raw);
  if(storage.getItem(compactKey)===null&&storage.getItem(key)!==null){
   storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('Journal storage read-back failed.');
  }else checkedSet(compactKey,raw);
  for(const row of pending){const v=(value[row.field]||[]).find(x=>x.id===row.event.id);if(v&&canonical(v)===canonical(row.event)&&storage.getItem(row.key)===row.raw)storage.removeItem(row.key);}
 }
 function warning(e){return {migrated:false,warning:(e?.name||'Error')+': '+(e?.message||String(e))};}
 async function init(){
  const legacy=storage.getItem(key),compact=storage.getItem(compactKey),originalOwner=owner();
  if(legacy!==null)parse(legacy);if(compact!==null)parse(compact);
  // Never merge/delete a second copy without a verified recovery snapshot.
  if(legacy!==null&&compact!==null&&unpack(legacy)!==unpack(compact)){
   try{await vault.put({id:'legacy',owner:originalOwner,legacy,previousCompact:compact,target:compact,pending:false,at:Date.now()});}catch(e){return warning(e);}
   if(storage.getItem(key)!==legacy||storage.getItem(compactKey)!==compact||owner()!==originalOwner)return warning(Error('Another window changed the journal; original copies retained.'));
  }
  if(legacy===null){
   if(compact!==null)return {migrated:false};
   let saved;try{saved=await vault.get();}catch{return {migrated:false};}
   if(saved?.pending){
    if(saved.owner!==originalOwner)throw Error('An interrupted migration belongs to a different local account; no data was changed.');
    if(storage.getItem(key)!==null||storage.getItem(compactKey)!==null)return {migrated:false};
    parse(saved.target);checkedSet(compactKey,unpack(saved.target));
    try{await vault.put({...saved,pending:false});}catch{}
    return {migrated:true,recovered:true};
   }
   return {migrated:false};
  }
  const same=()=>storage.getItem(key)===legacy&&storage.getItem(compactKey)===compact&&owner()===originalOwner;
  const raw=compact===null?unpack(legacy):JSON.stringify(read()),target=pack(raw);
  if(unpack(target)!==raw)throw Error('Journal migration encoding verification failed.');
  if(!same())return warning(Error('Another window changed the journal; refresh after closing it.'));
  try{
   storage.setItem(compactKey,target);
   if(storage.getItem(compactKey)!==target)throw Error('Compact journal read-back failed.');
   if(storage.getItem(key)===legacy&&owner()===originalOwner)storage.removeItem(key);
   return {migrated:true};
  }catch(first){
   if(!same())return warning(first);
   const saved={id:'legacy',owner:originalOwner,legacy,previousCompact:compact,target,pending:true,at:Date.now()};
   try{await vault.put(saved);}catch(e){return warning(e);}
   if(!same())return warning(Error('Another window changed the journal during migration; original data retained.'));
   storage.removeItem(key);
   try{
    storage.setItem(compactKey,target);
    if(storage.getItem(compactKey)!==target)throw Error('Compact journal read-back failed.');
    try{await vault.put({...saved,pending:false});}catch{}
    return {migrated:true,recoveryCopy:true};
   }catch(e){
    try{if(storage.getItem(key)===null&&owner()===originalOwner)storage.setItem(key,legacy);}catch{}
    if(storage.getItem(key)===null&&storage.getItem(compactKey)===null)throw Error('Migration stopped; verified recovery copy retained in IndexedDB. Reopen to retry.');
    return warning(e);
   }
  }
 }
 function stats(){const legacy=storage.getItem(key),compact=storage.getItem(compactKey),raw=read();return {storedChars:(legacy?.length||0)+(compact?.length||0)+queuedRaw().reduce((n,x)=>n+x.key.length+x.raw.length,0),jsonChars:raw?JSON.stringify(raw).length:0,compacted:!!compact?.startsWith(MAGIC)||!!compact?.startsWith(DENSE)};}
 async function recovery(){const saved=await vault.get();return saved?.owner===owner()?saved:null;}
 return {init,read,write,withSpace,append,pendingCount,queuedRaw,token,stats,recovery,compactKey,matchesKey:k=>k===key||k===compactKey||!!k?.startsWith(appendPrefix)};
}
const api={pack,unpack,parse,create,createVault};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKTradeLabHistoryStorage=api;
})(typeof globalThis!=='undefined'?globalThis:this);
