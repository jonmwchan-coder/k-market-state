// Isolated localhost fixtures. No authentication or external requests.
// Serve repo root on port 8436 and run with Playwright Chromium.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox'],...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
 const url='http://127.0.0.1:8436/',external=[];
 await ctx.route('**/*',r=>{
  if(r.request().url().startsWith(url))return r.continue();
  if(r.request().url().includes('supabase.co/'))external.push(r.request().url().split('?')[0]);
  return r.abort();
 });
 const page=await ctx.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(url+'manifest.webmanifest');
 for(const f of ['trade-lab-history-storage.js','trade-lab-cloud.js','trade-lab-indexed.js'])await page.addScriptTag({url:url+f});
 const result=await page.evaluate(async()=>{
  const H=DKTradeLabHistoryStorage,merge=DKTradeLabCloud.mergeLocal,S=localStorage;
  function check(ok,m){if(!ok)throw Error(m);}
  const base={schema:'dk-trade-lab-v1',records:[{id:'r',recordedAt:12,notes:[{id:'n',at:2,text:'original'}]}],states:[],levels:[],dailyNotes:[{id:'j',text:'🎙️ 試験'}]};
  let account='one',changes=0,issues=[];
  const make=k=>{
   const owner=()=>account,legacy=H.create(S,H.createVault(indexedDB,k+'-storage-migration'),k,merge,owner);
   const journal=DKIndexedJournal.create({storage:S,key:k,idb:indexedDB,owner,legacy,merge,parse:H.parse,onError:e=>issues.push(e.message),onChange:()=>changes++});
   return {legacy,journal};
  };
  const k='sample',a=make(k),j=a.journal;
  S.setItem(k,JSON.stringify(base));a.legacy.append('states',{id:'a',at:2});
  const original=JSON.stringify(a.legacy.read());
  const proto=IDBObjectStore.prototype,add=proto.add;
  proto.add=function(...args){if(this.name==='meta')throw Error('forced migration failure');return add.apply(this,args);};
  let failed=false;try{await make(k).journal.init();}catch{failed=true;}finally{proto.add=add;}
  check(failed&&JSON.stringify(a.legacy.read())===original,'failed migration retained original');
  await j.init();check(!S.getItem(k)&&j.read().states.length===1,'verified migration');
  check((await j.recovery()).origin.body===original,'original snapshot');
  const old=j.read().records[0];
  j.write({...j.read(),records:[{...old,notes:[...old.notes,{id:'n2',at:3,text:'second'}]}]});
  await j.flush();check(j.pendingCount()===0,'drained');
  proto.add=function(...args){if(this.name==='changes')throw Error('forced write failure');return add.apply(this,args);};
  j.append('captureDrafts',{id:'d',draft:{fields:{tradeNoteDraft:'unsent'}}});
  try{await j.flush();}catch{}finally{proto.add=add;}
  check(j.pendingCount()===1&&issues.length>0,'failed write retained');
  const b=make(k).journal;await b.init();
  check(b.pendingCount()===0&&b.read().records[0].notes.length===2&&b.read().captureDrafts[0].draft.fields.tradeNoteDraft==='unsent','interrupted reopen');
  const pendingKey=k+'-indexed-v1-pending|',remove=Storage.prototype.removeItem;
  Storage.prototype.removeItem=function(key){if(!key.startsWith(pendingKey))return remove.call(this,key);};
  b.append('states',{id:'b',at:3});await b.flush();Storage.prototype.removeItem=remove;
  const c=make(k).journal;await c.init();check(c.read().states.length===2&&c.pendingCount()===0,'post-commit replay exactly once');
  const other=make(k).journal;await other.init();
  c.append('states',{id:'c',at:4});other.append('states',{id:'d',at:5});
  await Promise.all([c.flush(),other.flush()]);
  const reopened=make(k).journal;await reopened.init();check(reopened.read().states.length===4,'concurrent writers');
  account='two';failed=false;try{await make(k).journal.init();}catch{failed=true;}
  check(failed,'reject other owner');account='one';
  S.setItem('corrupt-compact-v1','DKH2|20|bad|invalid');failed=false;
  try{await make('corrupt').journal.init();}catch{failed=true;}
  check(failed&&S.getItem('corrupt-compact-v1')==='DKH2|20|bad|invalid','preserve invalid input');
  const paged=make('pages').journal;await paged.init();
  for(let n=0;n<135;n++)paged.append('states',{id:'s'+n,at:n});
  await paged.flush();
  const pagedAgain=make('pages').journal;await pagedAgain.init();check(pagedAgain.read().states.length===135,'paged reload');
  const big=make('big').journal;await big.init();
  const large={...base,dailyNotes:[{id:'large',text:'x'.repeat(6*1024*1024)}]};
  await big.writeDirect(large,true);const test=make('big').journal;await test.init();
  check(JSON.stringify(test.read())===JSON.stringify(large),'restore larger than localStorage');
  const device='dk-trade-lab-v1',d=make(device),fields=Object.fromEntries(Array.from({length:60},(_,i)=>['field'+i,'Synthetic · '+i]));
  const data={...base,records:[],dailyNotes:[],captureDrafts:Array.from({length:650},(_,i)=>({id:'item'+i,draftId:'draft'+i,savedAt:i,draft:{fields}}))};
  d.legacy.write(data);
  const oldCompact=S.getItem(d.legacy.compactKey);
  check(oldCompact.startsWith('DKH1|'),'compact fixture');
  for(let n=8388608;n>=1;n>>=1){try{S.setItem('pad',(S.pad||'')+'x'.repeat(n));}catch{}}
  d.legacy.withSpace(()=>S.setItem('proof','test'));
  check(S.getItem(d.legacy.compactKey).startsWith('DKH2|'),'real quota recovery fixture');
  S.removeItem('pad');
  return 'failure, queue replay, concurrent writes, owner, corruption, large restore and quota fixtures passed';
 });
 console.log(result);
 await page.goto(url);
 async function ready(p){
  await p.waitForFunction(()=>window.__marketStateLayoutReady&&window.DKTradeLabHistoryStorage?.current);
  await p.evaluate(()=>document.querySelector('#marketStateStartup')?.remove());
 }
 await ready(page);
 await page.evaluate(()=>document.querySelector('[data-dk-tab=settings]').click());
 const footer=page.locator('#dkAppVersion');
 await footer.scrollIntoViewIfNeeded();
 assert(await footer.isVisible());assert.match(await footer.innerText(),/V31\.13.*IndexedDB/);
 assert(await footer.evaluate(e=>e.scrollWidth<=e.clientWidth));
 const count=()=>page.evaluate(()=>DKTradeLabHistoryStorage.current().captureDrafts.length);
 assert.equal(await count(),650);
 await page.evaluate(()=>document.querySelector('[data-dk-tab=journal]').click());
 await page.locator('#dkTradeNoteDraft').fill('local note 🎙️');
 await page.locator('#dkTradeNoteSubmit').tap();
 assert.equal(await page.locator('#dkTradeNoteDraft').inputValue(),'');
 await page.reload();await ready(page);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dk-trade-lab-v1-draft')).fields.tradeNotes.length),1);
 assert((await count())>=650);
 assert.equal(await page.evaluate(()=>localStorage.getItem('dk-trade-lab-v1-compact-v1')),null);
 const second=await ctx.newPage();await second.goto(url);await ready(second);
 const start=await second.evaluate(()=>DKTradeLabHistoryStorage.current().states.length);
 await page.evaluate(()=>window.dkRecordMarketObservation({id:'cross-tab',recordingVersion:1,deviceId:'test',at:Date.now(),type:'test'}));
 await second.waitForFunction(n=>DKTradeLabHistoryStorage.current().states.length>n,start,{timeout:5000});
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Mobile Settings, DKH2 migration, note, reopen and second tab passed without Supabase requests');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
