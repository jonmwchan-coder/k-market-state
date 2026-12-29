// Local journal. No network or timers. A small synchronous write-ahead entry
// protects the interval between a user action and the IndexedDB commit.
(function(root){
'use strict';
const fields=['records','states','levels','brokerImports','styles','dailyNotes','visibility','accounts','captureDrafts','syncConflicts'];
const empty=()=>({schema:'dk-trade-lab-v1',records:[],states:[],levels:[]});
const json=JSON.stringify;
function openDatabase(idb,name){
 return new Promise((resolve,reject)=>{
  const req=idb.open(name,1);
  req.onupgradeneeded=()=>{
   req.result.createObjectStore('meta');
   req.result.createObjectStore('changes',{autoIncrement:true}).createIndex('uid','uid',{unique:true});
  };
  req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();resolve(req.result);};
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(Error('Close other Market State tabs after exporting unsaved text.'));
 });
}
function transaction(db,names,mode,fn){
 return new Promise((resolve,reject)=>{
  let tx,result,error;
  try{tx=db.transaction(names,mode,{durability:'strict'});}catch{tx=db.transaction(names,mode);}
  tx.oncomplete=()=>resolve(result);
  tx.onabort=()=>reject(error||tx.error||Error('Journal transaction aborted. Recovery entries retained.'));
  const abort=e=>{error=e;tx.abort();};
  try{fn(tx,v=>{result=v;},abort);}catch(e){abort(e);}
 });
}
function get(db,store,key){
 return transaction(db,[store],'readonly',(tx,done)=>{
  const req=tx.objectStore(store).get(key);req.onsuccess=()=>done(req.result);
 });
}
function create({idb,storage,key,legacy,owner,merge,parse,onError,onChange}){
 const marker=key+'-indexed-v1',prefix=marker+'-pending|',signal=marker+'-changed';
 let db,profile,bound,cache,initialized=false,ready=false,revision=0,cursor=0,tail=Promise.resolve(),fault=null;
 let indexes=new Map(),applied=new Set();
 const uid=()=>root.crypto.randomUUID();
 const guard=()=>{
  if(!ready||storage.getItem(marker)!==profile||bound&&owner()!==bound)throw Error('Journal profile changed or unavailable. Existing copies retained.');
 };
 function checkOwner(value){
  if(value&&value!==owner())throw Error('Journal belongs to another local account. No history replaced.');
 }
 function originalRows(){
  const rows=[key,legacy.compactKey].map(k=>({key:k,raw:storage.getItem(k)})).filter(x=>x.raw!==null);
  return rows.concat(legacy.queuedRaw()).sort((a,b)=>a.key.localeCompare(b.key));
 }
 function pending(){
  const rows=[];
  for(let i=0;i<storage.length;i++){
   const k=storage.key(i);if(!k?.startsWith(prefix))continue;
   const raw=storage.getItem(k);if(raw===null)continue;
   const entry=JSON.parse(raw);
   if(k!==prefix+entry.uid||entry.profile!==profile)throw Error('Unexpected pending journal entry. Export before continuing.');
   checkOwner(entry.owner);rows.push({k,entry,raw});
  }
  return rows.sort((a,b)=>a.entry.time-b.entry.time||a.entry.order-b.entry.order);
 }
 function identity(field,row){
  if(field==='syncConflicts')return json([row.kind,row.payload]);
  return row.id??json(row);
 }
 function reset(value){
  cache=value;indexes=new Map();
  for(const f of fields){
   const idx=new Map();
   (cache[f]||[]).forEach((r,i)=>idx.set(identity(f,r),i));
   indexes.set(f,idx);
  }
 }
 function apply(entry){
  if(applied.has(entry.uid))return;
  if(entry.profile!==profile)throw Error('Journal generation mismatch.');
  checkOwner(entry.owner);
  const patch=JSON.parse(entry.body);
  if(entry.replace){reset(parse(entry.body));}
  else{
   for(const f of fields){
    if(!patch[f])continue;
    const arr=cache[f]??=[],idx=indexes.get(f);
    for(const row of patch[f]){
     const id=identity(f,row),i=idx.get(id);
     if(i===undefined){idx.set(id,arr.length);arr.push(row);continue;}
     if(json(arr[i])===json(row))continue;
     if(f==='syncConflicts')continue;
     // Use the application's existing revision/conflict rules for competing tabs.
     const combined=merge({...empty(),[f]:[row]},{...empty(),[f]:[arr[i]]});
     arr[i]=combined[f][0];
     for(const conflict of combined.syncConflicts||[]){
      const ci=indexes.get('syncConflicts'),ck=identity('syncConflicts',conflict),list=cache.syncConflicts??=[];
      if(!ci.has(ck)){ci.set(ck,list.length);list.push(conflict);}
     }
    }
   }
  }
  applied.add(entry.uid);revision++;
 }
 function difference(next,previous){
  if(next.schema!==cache.schema)throw Error('Invalid journal format.');
  const patch={};
  for(const f of fields){
   if(!next[f]||next[f]===cache[f]||next[f]===previous?.[f])continue;
   const idx=indexes.get(f);
   for(const row of next[f]){
    const i=idx.get(identity(f,row));
    if(i===undefined||row!==cache[f][i]&&json(row)!==json(cache[f][i]))(patch[f]??=[]).push(row);
   }
   if(!cache[f]&&!next[f].length)patch[f]=[];
  }
  return patch;
 }
 async function catchUp(){
  guard();
  // Bound hydration memory. Stop at the high-water mark captured for this read.
  const upper=await transaction(db,['changes'],'readonly',(tx,done)=>{
   const req=tx.objectStore('changes').openKeyCursor(null,'prev');
   req.onsuccess=()=>done(req.result?.key||0);
  });
  while(cursor<upper){
   const changes=await transaction(db,['changes'],'readonly',(tx,done)=>{
    const log=tx.objectStore('changes'),range=IDBKeyRange.bound(cursor,upper,true,false);
    const keys=log.getAllKeys(range,128),rows=log.getAll(range,128);
    rows.onsuccess=()=>done([keys.result,rows.result]);
   });
   guard();
   const [keys,rows]=changes;
   if(!keys.length||keys.length!==rows.length)throw Error('Incomplete journal page.');
   for(let i=0;i<rows.length;i++){apply(rows[i]);cursor=keys[i];}
  }
 }
 function serialize(job){
  const next=tail.then(job);
  tail=next.catch(e=>{fault=e;if(initialized)onError(e);});
  return next;
 }
 function entryFor(patch,replace=false){
  return {uid:uid(),profile,owner:owner(),time:Date.now(),order:revision,body:json(patch),replace};
 }
 async function commit(entry,expectedCursor){
  guard();checkOwner(entry.owner);
  const seq=await transaction(db,['changes','meta'],'readwrite',(tx,done,abort)=>{
   const log=tx.objectStore('changes'),meta=tx.objectStore('meta'),head=meta.get('head');
   head.onsuccess=()=>{
    const h=head.result;
    if(!h||h.profile!==profile||h.owner&&h.owner!==owner())return abort(Error('Journal owner or generation changed.'));
    if(!h.owner&&owner())meta.put({...h,owner:owner()},'head');
    const existing=log.index('uid').getKey(entry.uid);
    existing.onsuccess=()=>{
     if(existing.result!==undefined){done(existing.result);return;}
     if(expectedCursor!==undefined){
      const last=log.openKeyCursor(null,'prev');
      last.onsuccess=()=>{
       if((last.result?.key||0)!==expectedCursor)return abort(Error('Another tab changed the recovery profile.'));
       add();
      };
     }else add();
     function add(){
      try{const req=log.add(entry);req.onsuccess=()=>done(req.result);}
      catch(e){abort(e);}
     }
    };
   };
  });
  const saved=await get(db,'changes',seq);
  if(json(saved)!==json(entry))throw Error('Journal read-back failed. Pending copy retained.');
  guard();if(!bound&&owner())bound=owner();
  return seq;
 }
 async function drain({k,raw,entry}){
  await commit(entry);
  if(storage.getItem(k)===raw)storage.removeItem(k);
  notify(entry.uid);
 }
 function notify(id){
  try{storage.setItem(signal,id);}catch{} // foreground reconciliation also reads new local entries
 }
 function stage(patch){
  guard();
  if(!Object.keys(patch).length)return;
  const entry=entryFor(patch),raw=json(entry),k=prefix+entry.uid;
  storage.setItem(k,raw);
  if(storage.getItem(k)!==raw)throw Error('Pending journal read-back failed.');
  apply(entry);
  void serialize(()=>drain({entry,k,raw}));
 }
 async function flush(){
  return serialize(async()=>{
   guard();
   const before=revision;
   for(const row of pending()){apply(row.entry);await drain(row);}
   await catchUp();fault=null;if(initialized&&before!==revision)onChange();
  });
 }
 async function writeDirect(next,replace=false){
  const expectedRevision=revision;
  return serialize(async()=>{
   guard();
   if(replace&&(revision!==expectedRevision||pending().length||storage.getItem('dk-trade-lab-owner-v1')))throw Error('Recovery profile changed.');
   const patch=replace?next:difference(next);
   if(!Object.keys(patch).length)return;
   const entry=entryFor(patch,replace);
   await commit(entry,replace?cursor:undefined);
   apply(entry);notify(entry.uid);
  });
 }
 async function migrate(rows,first){
  const originalOwner=owner();
  const value=legacy.read()||empty();
  const source={rows,body:json(value),owner:originalOwner};
  const id=uid();
  if(first){
   const head={profile:id,owner:originalOwner};
   await transaction(db,['meta'],'readwrite',tx=>{
    const m=tx.objectStore('meta');m.add(head,'head');m.add(source,'origin');
   });
   profile=id;bound=originalOwner;
  }else{
   // A pre-upgrade tab may have written again. Archive its exact bytes first.
   await transaction(db,['meta'],'readwrite',tx=>tx.objectStore('meta').add(source,id));
  }
  const copy=await get(db,'meta',first?'origin':id);
  // Compare the archived strings directly to avoid allocating another large
  // escaped copy of the complete journal on memory-constrained devices.
  if(copy?.body!==source.body||copy.owner!==originalOwner||copy.rows.length!==rows.length||
     rows.some((row,i)=>row.key!==copy.rows[i].key||row.raw!==copy.rows[i].raw))
   throw Error('Migration verification failed. Original journal retained.');
  const verified=parse(copy.body);
  if(json(verified)!==source.body)throw Error('Journal round-trip failed. Original journal retained.');
  if(owner()!==originalOwner||json(originalRows())!==json(rows))throw Error('Another tab changed history during migration. Reopen after preserving drafts.');
  if(first)reset(verified);
  else await writeDirect(merge(cache,value));
  // Only release keys whose exact contents were archived and verified.
  for(const row of rows)if(storage.getItem(row.key)===row.raw)storage.removeItem(row.key);
 }
 async function init(){
  db=await openDatabase(idb,marker);
  const head=await get(db,'meta','head'),tag=storage.getItem(marker);
  if(!head){
   if(tag)throw Error('Indexed journal is missing. Restore a verified backup before recording.');
   if(!originalRows().length)await legacy.init(); // recover an interrupted pre-upgrade migration
   await migrate(originalRows(),true);
  }else{
   checkOwner(head.owner);profile=head.profile;bound=head.owner;
   if(tag&&tag!==profile)throw Error('Unexpected local journal generation.');
   const source=await get(db,'meta','origin');
   checkOwner(source.owner);reset(parse(source.body));
  }
  if(!tag){
   // Crash after the original transaction but before the marker was written.
   if(head){
    const source=await get(db,'meta','origin');
    if(json(source.rows)===json(originalRows())&&json(parse(source.body))===source.body)
     for(const row of source.rows)if(storage.getItem(row.key)===row.raw)storage.removeItem(row.key);
   }
   storage.setItem(marker,profile);
  }
  ready=true;
  await catchUp();
  if(head&&originalRows().length)await migrate(originalRows(),false);
  await flush();
  let refreshing=false,again=false;
  function refresh(){
   if(refreshing){again=true;return;}
   refreshing=true;
   void serialize(async()=>{
    try{const before=revision;await catchUp();if(before!==revision)onChange();}
    finally{refreshing=false;if(again){again=false;refresh();}}
   });
  }
  root.addEventListener('storage',e=>{
   if(e.key===signal&&e.newValue)refresh();
   if(legacy.matchesKey(e.key)&&e.newValue)onError(Error('An older app window wrote history. Preserve drafts and reopen to merge both copies.'));
  });
  root.addEventListener('pageshow',refresh);
  root.document.addEventListener('visibilitychange',()=>{if(!root.document.hidden)refresh();});
  initialized=true;return {indexed:true};
 }
 async function recovery(){
  if(!db)return legacy.recovery();
  const head=await get(db,'meta','head');checkOwner(head?.owner);
  const origin=await get(db,'meta','origin');checkOwner(origin?.owner);
  return {origin,changes:await transaction(db,['changes'],'readonly',(tx,done)=>{
   const req=tx.objectStore('changes').getAll();req.onsuccess=()=>done(req.result);
  }),pending:pending()};
 }
 return {init,flush,writeDirect,recovery,compactKey:legacy.compactKey,queuedRaw:legacy.queuedRaw,
  get fault(){return fault;},get active(){return ready;},
  read(){guard();return cache;},token(){guard();return json([profile,revision,storage.getItem(signal),pending().map(r=>r.k)]);},
  write(next,previous){const patch=difference(next,previous);stage(patch);return !!Object.keys(patch).length;},append(field,event){stage({[field]:[event]});},
  withSpace(write){guard();return write();},pendingCount:()=>pending().length};
}
root.DKIndexedJournal={create};
})(globalThis);
