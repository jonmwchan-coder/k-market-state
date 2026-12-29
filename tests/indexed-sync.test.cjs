const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('trade-lab-cloud.js','utf8');
test('local journal has no cloud dependency, scheduler or periodic compactor',()=>{
 const local=fs.readFileSync('trade-lab-indexed.js','utf8');
 assert.doesNotMatch(local,/fetch\(|supabase|DKTradeLabCloud|schedule\(|setInterval|setTimeout|\.sync\(/i);
 assert.doesNotMatch(fs.readFileSync('trade-lab.js','utf8'),/queueHistoryCompaction/);
});
test('merged remote versions download once, cold audit once, no sync echo or busy recursion',async()=>{
 const calls=[],timers=new Set();let overlap,mode='normal',count=0,now=Date.now();
 const user='test',record={id:'a',recordedAt:now,notes:[],fills:null},other={...record,notes:[{id:'one',at:now}]};
 let store={schema:'dk-trade-lab-v1',records:[record],states:[],levels:[]};
 class Clock extends Date{static now(){return now;}}
 const env={window:{},navigator:{onLine:true},crypto:require('node:crypto').webcrypto,TextEncoder,Date:Clock,
  document:{getElementById:()=>null,hidden:false},localStorage:{getItem:()=>user},structuredClone,
  setTimeout(fn){timers.add(fn);return fn;},clearTimeout(fn){timers.delete(fn);}};
 vm.runInNewContext(source.replace('window.DKTradeLabCloud={','window.DKTradeLabCloud={setup:(c,a)=>{client=c;api=a;sessionUser="test";ui={status:{}};},sync,asEvents,backgroundSync,'),env);
 const cloud=env.window.DKTradeLabCloud;
 const rows=await cloud.asEvents({...store,records:[record,other]},user);
 const client={from(table){
  assert.equal(table,'trade_lab_events');
  return {select(fields){this.fields=fields;return this;},eq(){return this;},order(){return this;},limit(n){assert.equal(n,500);return this;},
   gt(){return this;},gte(){this.delta=true;return this;},in(field,ids){this.ids=ids;return this;},
   async upsert(events){
    if(mode!=='edit')throw Error('unexpected upload');
    calls.push('write');assert.equal(events.length,1);rows.push(...events);return {error:null};
   },
   then(ok){calls.push(this.ids?'payload':this.delta?'delta':'audit');
    if(mode==='repeat'){ok({data:Array(500).fill({event_id:'zzz',received_at:new Date(now).toISOString()})});return;}
    ok({data:this.ids?rows.filter(r=>this.ids.includes(r.event_id)):rows.map(r=>({event_id:r.event_id,received_at:new Date(now).toISOString()}))});}
  };
 }};
 cloud.setup(client,{get:()=>store,flushLocal:()=>true,replace:async next=>{count++;overlap=await cloud.sync();store=next;return true;}});
 for(let i=0;i<5;i++){now+=3601000;const res=await cloud.sync();assert.equal(res.complete,true,res.reason);}
 assert.equal(count,1);assert.equal(overlap.complete,false);assert.equal(timers.size,0);
 assert.deepEqual(calls,['audit','payload','delta','delta','delta','delta']);
 env.document.hidden=true;await cloud.backgroundSync();assert.equal(calls.length,6);
 env.document.hidden=false;mode='edit';
 store={...store,dailyNotes:[{id:'day1',text:'test',recordedAt:now}]};
 cloud.schedule();cloud.schedule();assert.equal(timers.size,1);
 await Array.from(timers)[0]();assert.equal(timers.size,0);
 await cloud.sync();assert.deepEqual(calls.slice(6),['delta','write','delta']);
 mode='repeat';const result=await cloud.sync();assert.equal(result.complete,false);assert.match(result.reason,/did not advance/);assert.equal(calls.length,11);assert.equal(timers.size,0);
});
