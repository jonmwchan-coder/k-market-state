const test=require('node:test'),assert=require('node:assert/strict'),R=require('../trade-lab-review.js'),C=require('../trade-lab-core.js');
const day='2026-12-14',entry=Date.parse(day+'T19:12:07Z'),now=entry+3600000,reviewedAt=new Date(now-1000).toISOString();
function fixture(){
 const f={instrument:'Futures',direction:'Long',label:'C',thesis:'Trend continuation',expectedMove:'Directional expansion',tradeNotes:[C.makeTradeNarration('Need proof the leg will reverse.',entry-60000,'live-note','capture')]};
 return {id:'trade',sourceDraftId:'capture',calendarDate:day,status:'live',recordedAt:entry+1000,fields:f,marketAtRecord:{state:{htf:'Bearish',regime:'Transition',leg:'Down',lean:'Short'}},brokerMatch:{trade:{entryAt:entry,entryPrice:26478,exitAt:entry+60000,net:-63.44},sourceIds:['broker']},notes:[]};
}
function packet(r,overrides={},id='package-1'){
 return {schema:R.aiSchema,calendarDateET:day,packageId:id,reviewedAt,corrections:[{recordId:r.id,field:'thesis',original:'Trend continuation',reviewed:'Leg reversal',classification:'administrative_error',confidence:'high',reason:'Live narration establishes intent.',cutoffAt:entry,evidence:[{kind:'live_note',at:entry-60000,noteId:'live-note',reference:'Narration'}],baseHeads:[],...overrides}]};
}
function stage(r,p=packet(r)){return R.aiPacket(p,[r],day)[0].proposal;}
function append(r,n){return {...r,notes:[...r.notes,n]};}
test('original remains immutable; approval is a separate effective field, undo is append-only',()=>{
 const r=fixture(),before=JSON.stringify(r),original=R.thesis(r),p=stage(r),n=R.aiDecision(r,p,'approve',now,'approval'),after=append(r,n);
 assert.equal(JSON.stringify(r),before);assert.deepEqual(R.thesis(after),original);assert.deepEqual(after.brokerMatch,r.brokerMatch);assert.deepEqual(after.fields,r.fields);
 const a=R.aiSummary(after);assert.equal(a.original.thesis,'Trend continuation');assert.equal(a.reviewed.thesis,'Leg reversal');assert.equal(a.active.thesis.classification,'administrative_error');
 assert.equal(R.aiPacket(packet(r),[after],day)[0].duplicate,true);
 const undo=append(after,R.aiUndo(after,'thesis',['approval'],now+1,'undo'));
 assert.equal(Object.hasOwn(R.aiSummary(undo).reviewed,'thesis'),false);assert.equal(R.aiHistory(undo).length,2);assert.equal(R.aiPacket(packet(r),[undo],day)[0].duplicate,true);
});
test('reject, unknown, agreement and stale-base are different states',()=>{
 const r=fixture(),p=stage(r),rejected=append(r,R.aiDecision(r,p,'reject',now,'reject'));
 assert.deepEqual(R.aiSummary(rejected).reviewed,{});assert.equal(R.aiPacket(packet(r),[rejected],day)[0].duplicate,true);
 const unknown=packet(r,{field:'leg',original:'Down',reviewed:null,classification:'insufficient_evidence',evidence:[{kind:'closed_candle',at:entry-7000,reference:'Continuous contract only'}]},'unknown');
 const after=append(r,R.aiDecision(r,stage(r,unknown),'approve',now,'unknown'));assert.equal(R.aiSummary(after).reviewed.leg,null);
 assert.throws(()=>R.aiPacket(packet(r,{field:'leg',original:'Down',reviewed:'Up',classification:'interpretation_difference'},'stale'),[after],day),/history changed/);
 const agree=packet(r,{reviewed:'Trend continuation',classification:'agreement'},'agreement');assert.equal(stage(r,agree).reviewed,'Trend continuation');
});
test('no hindsight, unknown IDs, disallowed execution and risk fields, and false intent evidence are rejected',()=>{
 const r=fixture();
 for(const change of [{recordId:'different'},{cutoffAt:entry+1},{field:'quantity',original:2,reviewed:5},{field:'executionStopPrice'},{original:'Range rotation'},{reviewed:'Invalid thesis'},{evidence:[{kind:'closed_candle',at:entry+1,reference:'future'}]},{evidence:[{kind:'closed_candle',at:entry-1,reference:'not intent'}]},{evidence:[{kind:'live_note',at:entry-60000,noteId:'fake',reference:'fake'}]}])assert.throws(()=>stage(r,packet(r,change)));
 const duplicated=packet(r);duplicated.corrections.push(duplicated.corrections[0]);assert.throws(()=>stage(r,duplicated));
 for(const record of [{...r,status:'cancelled'},{...r,fields:{...r.fields,instrument:'0DTE'}},{...r,brokerMatch:null}])assert.throws(()=>stage(record,packet(r)));
 const copied={...r,sourceDraftId:'different'};assert.throws(()=>stage(copied,packet(r)),/Live-note evidence/);
 const post={...r,fields:{...r.fields,tradeNotes:[{...r.fields.tradeNotes[0],retrospective:true}]}};assert.throws(()=>stage(post,packet(r)),/Live-note evidence/);
});
test('concurrent approvals stay unresolved until explicit revert; changed fill invalidates active review',()=>{
 const r=fixture(),p=stage(r),a=R.aiDecision(r,p,'approve',now,'a'),b=R.aiDecision(r,p,'approve',now,'b'),merged={...r,notes:[a,b]};
 assert.deepEqual(R.aiSummary(merged).conflicts,['thesis']);assert.deepEqual(R.aiSummary(merged).reviewed,{});
 assert.throws(()=>R.aiUndo(merged,'thesis',['a'],now+1,'wrong'));
 const fixed=append(merged,R.aiUndo(merged,'thesis',['a','b'],now+1,'revert'));assert.deepEqual(R.aiSummary(fixed).conflicts,[]);
 const relink={...append(r,a),brokerMatch:{trade:{entryAt:entry+5000}}};assert.deepEqual(R.aiSummary(relink).conflicts,['thesis']);
});
test('multi-value fields have constrained enumerations and package content reuse is blocked',()=>{
 const r=fixture(),p=packet(r,{field:'spx',original:[],reviewed:['Aligned','Analogous S/R - responding'],classification:'interpretation_difference',evidence:[{kind:'closed_candle',at:entry-1,reference:'NQ and cash SPX'}]},'spx');
 const after=append(r,R.aiDecision(r,stage(r,p),'approve',now,'spx'));assert.deepEqual(R.aiSummary(after).reviewed.spx,p.corrections[0].reviewed);
 assert.throws(()=>stage(r,packet(r,{field:'spx',original:[],reviewed:['fake'],classification:'interpretation_difference'})));
 const changed=structuredClone(p);changed.corrections[0].reason='different';assert.throws(()=>R.aiPacket(changed,[after],day),/Conflicting contents/);
});
