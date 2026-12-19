// Run with node tests/session-thoughts.cjs from the repository root.
const assert=require('node:assert/strict'), fs=require('node:fs');
const C=require('../trade-lab-core.js'), R=require('../trade-lab-review.js');
const src=fs.readFileSync('trade-lab.js','utf8');
const store={states:[],records:[],levels:[]}, archive=[];
const empty=()=>[];
const env={C,R,store,window:{DKMarketStateRecorder:require('../market-state-recorder.js')},
 flushLocalHandoff:()=>true,recordsOn:empty,captureDraftArchive:()=>archive,
 getDatasets:empty,daySequence:empty,brokerRows:empty,availableTickers:empty,
 meaningfulCapture:()=>false,draft:{},accounts:empty,brokerIssues:[]};
const packet=Function(...Object.keys(env),src.slice(src.indexOf('function sessionThoughts('),src.indexOf('function fileFor('))+'\nreturn sessionPacket;')(...Object.values(env));
(async()=>{
 const day='2026-12-16',at=C.fromET(day+'T09:35:17');
 const n=C.makeTradeNarration('watch reclaim',at,'n','a');
 const snapshot=(draftId,savedAt,fields)=>({id:draftId+savedAt,draftId,savedAt,draft:{fields}});
 archive.push(snapshot('a',at-100,{tradeNoteDraft:'watch'}),
  snapshot('a',at+100,{tradeNotes:[n]}),snapshot('b',at+500,{tradeNoteDraft:'unfinished'}),
  snapshot('restored',at+700,{tradeNotes:[n,{...n,id:'old',at:C.fromET(day+'T00:00:00')-1},
    {...n,id:'retro',retrospective:true},{...n,id:'next',at:C.fromET('2026-12-17T00:00:00')}]}));
 const prior=C.fromET('2026-12-15T15:40:00');
 const capture=(id,at)=>({id,at,deviceId:'d',recordingVersion:1,type:'market_state_locked',state:{htf:'Bullish'}});
 store.states.push(capture('retained-prior',prior-1000),capture('removed-prior',prior),capture('removed-today',at),capture('retained-today',at+1000),
  {id:'remove-prior',at:at+2000,type:'market_state_capture_removed',captureId:'removed-prior'},
  {id:'remove-today',at:at+3000,type:'market_state_capture_removed',captureId:'removed-today'});
 const before=JSON.stringify(archive);
 const j=JSON.parse(JSON.stringify(await packet(day)));
 assert.deepEqual(j.states.map(x=>x.id),['retained-today']);
 assert.equal(j.carryInState.id,'retained-prior');
 assert.deepEqual(j.marketStateHistory.events.map(x=>x.id),['retained-today']);
 assert.deepEqual(j.marketStateHistory.priorEventByDevice.map(x=>x.id),['retained-prior']);
 assert.equal(store.states.length,6);
 assert.deepEqual(j.records,[]);assert.deepEqual(j.tradeNarrationNotes,[]);
 assert.deepEqual(j.sessionThoughts.map(t=>t.text),['watch reclaim','unfinished']);
 assert.equal(j.sessionThoughts[0].atET,day+'T09:35:17');
 assert.equal(j.sessionThoughts[1].checkpointAt,at+500);
 assert.equal(j.sessionThoughts[1].at,undefined);
 assert.equal(JSON.stringify(archive),before);
 assert.equal((await packet('2026-12-17')).sessionThoughts[0].id,'next');
 store.records.push({sourceDraftId:'a',fields:{tradeNotes:[n]}});
 assert.deepEqual((await packet(day)).sessionThoughts.map(t=>t.text),['unfinished']);
 assert.equal((await packet('2026-12-12')).sessionThoughts.length,0);
 console.log('Daily session thought checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
