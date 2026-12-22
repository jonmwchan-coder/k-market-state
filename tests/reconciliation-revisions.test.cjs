const {test}=require('node:test'),assert=require('node:assert/strict'),B=require('../trade-lab-broker.js'),C=require('../trade-lab-core.js');
const day='2026-01-05',T=C.fromET(day+'T10:00:00'),fields={label:'A',direction:'Short',account:'Combine',instrument:'0DTE',contract:'ESZ5'};
const record={id:'a',status:'live',calendarDate:day,recordedAt:T,fields,plan:{fields:{...fields}},notes:[]};
const trade={id:'x',broker:'Topstep',account:'Main',direction:'Long',instrument:'Futures',contract:'MNQH6',entryAt:T+30000,exitAt:T+90000,quantity:2,net:20};
const revised={direction:'Long',account:'Main',instrument:'Futures',contract:'MNQH6'};
const note=(id,at,fields,parents=[])=>({id,at,kind:'journal_details_revision',fields,parents});
const r={...record,notes:[note('old',T+1,{...fields,direction:'Long'}),note('latest',T+2,{...fields,...revised},['old'])]};
test('all matching identity fields respect saved revision without mutating frozen plan',()=>{
 assert.equal(B.eligible(trade,record),false);
 assert.equal(B.eligible(trade,r),true);assert.equal(B.manualEligible(trade,r),true);
 assert.equal(B.sequence([trade],[r]).entries[0].suggestedRecordId,'a');
 assert.equal(r.fields.direction,'Short');assert.equal(r.plan.fields.account,'Combine');
 const [linked]=B.applyMappings([r],[trade],[{recordId:'a',tradeId:'x'}],T+100,()=> 'map');
 assert.deepEqual(linked.fields,fields);assert.deepEqual(linked.plan,record.plan);assert.deepEqual(linked.notes.slice(0,2),r.notes);assert.equal(linked.brokerMatch.trade.direction,'Long');
});
test('strict automatic direction and explicit manual override; account date and contract never bypassed',()=>{
 const short={...r,notes:[note('s',T+1,{...revised,direction:'Short'})]};
 assert.equal(B.eligible(trade,short),false);assert.equal(B.sequence([trade],[short]).entries[0].status,'unlogged');assert.equal(B.manualEligible(trade,short),true);
 assert.throws(()=>B.applyMappings([short],[trade],[{recordId:'a',tradeId:'x'}],T,()=> 'm'));
 const [linked]=B.applyMappings([short],[trade],[{recordId:'a',tradeId:'x',directionOverride:true}],T,()=> 'm');
 assert.deepEqual(linked.brokerMatch.directionOverride,{journal:'Short',broker:'Long',revisionId:'s'});
 assert.equal(linked.fields.direction,'Short');assert.equal(linked.brokerMatch.trade.direction,'Long');
 for(const patch of [{account:'Combine'},{contract:'ESX6'},{instrument:'0DTE'},{entryAt:T+86400000},{unresolved:true},{uncertainStart:true},{exitAt:null}]){
 const bad={...trade,...patch};assert.equal(B.manualEligible(bad,short),false);assert.throws(()=>B.applyMappings([short],[bad],[{recordId:'a',tradeId:'x',directionOverride:true}],T,()=> 'm'));
 }
 assert.throws(()=>B.applyMappings([linked,{...short,id:'b'}],[trade],[{recordId:'b',tradeId:'x',directionOverride:true}],T,()=> 'm2'),/more than once/);
 assert.equal(B.sequence([trade],[linked]).entries[0].status,'linked');
});
test('conflicting cross-device revisions block both matching paths until explicitly resolved',()=>{
 const conflict={...r,notes:[note('x',T+1,revised),note('y',T+2,{...revised,direction:'Short'})]};
 assert.deepEqual(B.reconciliationDetails(conflict).conflicts,['direction']);assert.equal(B.manualEligible(trade,conflict),false);
 const resolved={...conflict,notes:[...conflict.notes,note('z',T+3,revised,['x','y'])]};assert.equal(B.eligible(trade,resolved),true);
});
test('manual timestamps use final pair and ambiguous nearby trade stays unresolved',()=>{
 const timed={...r,notes:[...r.notes,{id:'e',kind:'manual_entry_time',at:T+3,entryAt:T+30000},{id:'f',kind:'manual_exit_time',at:T+4,exitAt:T+90000}]};
 assert.equal(B.matchDiagnostics(trade,timed,1).rankSeconds,0);
 const other={...trade,id:'other',entryAt:trade.entryAt+5000,exitAt:trade.exitAt+5000};assert.equal(B.sequence([trade,other],[timed]).entries[0].status,'ambiguous');
});
test('reimport and grouped partial exits preserve source IDs and totals',()=>{
 const row1={...trade,id:'topstep|Main|1',source:{Id:'1'},quantity:1,entryPrice:100,exitPrice:110,gross:20,fees:1,commission:1,net:18};
 const row2={...row1,id:'topstep|Main|2',source:{Id:'2'},exitAt:row1.exitAt+20000,exitPrice:112,gross:24,net:22};
 const original=[row1,row2],group=B.groupTopstep(original);
 assert.equal(group.length,1);assert.equal(group[0].quantity,2);assert.equal(group[0].net,40);assert.equal(B.sourceIds(group[0]).length,2);
 const result=B.partitionBrokerImport([{broker:'Topstep',accountLabel:'Main',items:original}],'Topstep','Main',original);
 assert.equal(result.added.length,0);assert.equal(result.duplicates,2);
});
