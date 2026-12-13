const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../trade-lab-daily.js');
function linked(fields,trade){
 const t={broker:'Topstep',instrument:'Futures',entryAt:100,exitAt:300,quantity:2,contract:'NQZ6',net:310,...trade};
 const f={instrument:t.instrument,executionStopPoints:'10',...fields};
 return {currency:'USD',closed:true,r:{id:'linked',recordedAt:95,fields:f,brokerMatch:{trade:t},status:'live'},e:{status:'linked',recordId:'linked',trade:t}};
}
function option(fields={},trade={}){
 return linked({plannedLossPct:'25',stressLossMultiple:'2',stressedStopPct:'50',plannedPremiumEntry:'5',maxLossUsd:'900',tradeQuantity:'7',tradePlanSymbol:'QQQ',...fields},
 {broker:'IBKR',instrument:'0DTE',option:{right:'C',underlying:'QQQ'},entryPrice:2,entryQuantity:2,exitQuantity:2,status:'closed',net:300,fills:[{side:'BUY',quantity:1,price:1.90,source:{Amount:'-190'}},{side:'BUY',quantity:1,price:2.10,source:{Amount:'-210'}},{side:'SELL',quantity:-2}],...trade});
}
test('Daily review text round-trips including pasted prompts, blank lines, slashes and old notes',()=>{
 for(const a of [['','','',''],['a','','b',''],['\n\n','-','\n',''],['What I learned','What to improve\n\nEarlier notes','\\path\n\n','舊內容 🟣'],['\nWhat I did right\n',' • A\n\nB','  spaces  ','original\n\ntext']])assert.deepEqual(D.decode(D.encode(a)),a);
 assert.deepEqual(D.decode(D.template),['','','','']);
 assert.deepEqual(D.decode(D.template.replace('-','- First')),['- First','','','']);
 const legacy='Freeform.\n\nWhat I learned\nnot a template\n';
 assert.deepEqual(D.decode(legacy),['','','',legacy]);
 const combined=D.encode(['x','y','z',''])+'\n\n'+D.encode(['a','b','c','']);
 assert.equal(D.decode(combined)[3],combined);
});
test('Futures RR uses net and actual quantity with the original submitted execution stop',()=>{
 const a=linked({},{});assert.equal(D.realized(a).text,'+0.78R');
 a.r.plan={at:75,fields:{instrument:'Futures',executionStopPoints:'5'}};
 assert.equal(D.realized(a).text,'+0.78R','freezing market state does not replace later saved stop');
 a.r.fields.executionStopPoints='';assert.equal(D.realized(a).text,'+1.55R','pre-entry frozen stop fallback');
 a.r.fields.executionStopPoints='10';
 assert.equal(D.realized(linked({},{contract:'MNQH27',net:-36})).text,'−0.90R');
 assert.equal(D.realized(linked({},{net:0})).text,'0.00R');
 a.r.plan.at=101;a.r.recordedAt=101;assert.equal(D.realized(a).text,'+0.78R');assert.match(D.realized(a).basis,/timing not independently verified/);
 a.r.fields.executionStopPoints='';assert.equal(D.realized(a),null,'late frozen snapshot alone is not entry risk');
 for(const a of [linked({executionStopPoints:''},{}),linked({},{quantity:0}),linked({},{contract:'ESZ6'}),linked({},{exitAt:null})])assert.equal(D.realized(a),null);
});
test('Option RR uses only the stress percentage on filled premium, including lotto and multi-fill',()=>{
 const a=option(),copy=structuredClone(a);
 assert.equal(D.realized(a).risk,200);assert.equal(D.realized(a).text,'+1.50R');
 assert.deepEqual(a,copy);
 assert.equal(D.realized(option({lottoMode:'true'},{net:-400})).text,'−1.00R');
 assert.equal(D.realized(option({plannedLossPct:'20',stressedStopPct:'40'},{net:-160})).text,'−1.00R');
 assert.equal(D.realized(option({plannedLossPct:'75',stressedStopPct:'100'},{net:500})).text,'+1.25R');
 for(const a of [option({plannedLossPct:'',stressedStopPct:''}),option({plannedLossPct:'',stressedStopPct:'101'}),option({tradePlanSymbol:'SPX'}),option({},{fills:[{side:'SELL'}]}),option({},{exitQuantity:1}),option({},{status:'open_or_missing_exit'}),option({},{fills:[{side:'BUY',source:{Amount:1},quantity:1,price:2}]})])assert.equal(D.realized(a),null);
});
test('Unknown, disputed or unlinked is never reported as breakeven',()=>{
 for(const change of [x=>x.r.rawBroker=true,x=>x.e.recordId='other',x=>x.e.status='suggested',x=>x.e.status='conflict',x=>x.r.status='missed',x=>x.e.trade.unresolved=true,x=>x.e.trade.uncertainStart=true,x=>x.closed=false,x=>x.currency='CAD',x=>x.e.trade.net=NaN]){
  const x=option();change(x);assert.equal(D.realized(x),null);
 }
});

test('Service worker refreshes the offline HTML cache with the actual cloned navigation response',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const handlers={},pending=[],cached=new Map(),cloned={body:'fresh navigation'},response={ok:true,clone:()=>cloned};
 let online=true;
 const cache={put:(...args)=>{assert.equal(args.length,2,'Cache.put accepts only a request and Response');assert.equal(args[0],'./index.html');assert.equal(args[1],cloned);cached.set(...args);return Promise.resolve();}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8'),{
  self:{location:{origin:'https://example.test'},registration:{scope:'https://example.test/'},addEventListener:(name,fn)=>{handlers[name]=fn;}},
  URL,fetch:()=>online?Promise.resolve(response):Promise.reject(Error('offline')),
  caches:{open:()=>({then:fn=>{const p=Promise.resolve().then(()=>fn(cache));pending.push(p);return p;}}),match:key=>Promise.resolve(cached.get(key))}
 });
 const navigate=()=>{let result;handlers.fetch({request:{method:'GET',mode:'navigate',url:'https://example.test/'},respondWith:p=>{result=p;}});return result;};
 assert.equal(await navigate(),response);await Promise.all(pending);assert.equal(cached.get('./index.html'),cloned);
 online=false;assert.equal(await navigate(),cloned);
});

test('Reconciliation symbols require a current unique broker link; all other statuses stay distinct',()=>{
 const x=linked({},{});assert.equal(D.reconciliation(x.r,x.e).symbol,'✓');
 assert.equal(D.reconciliation(x.r,undefined).symbol,'!');
 assert.equal(D.reconciliation({...x.r,brokerMatch:null},undefined).symbol,'○');
 for(const [status,symbol] of [['suggested','↔'],['ambiguous','?'],['conflict','!'],['unlogged','≋']])
  assert.equal(D.reconciliation({...x.r,rawBroker:true},{status}).symbol,symbol);
 for(const [status,symbol] of [['missed','↷'],['unfilled','–'],['cancelled','×']])
  assert.equal(D.reconciliation({...x.r,status},x.e).symbol,symbol);
 for(const e of [{...x.e,recordId:'different'},{...x.e,trade:{...x.e.trade,unresolved:true}}])
  assert.notEqual(D.reconciliation(x.r,e).symbol,'✓');
});
test('Column choices are independent, validated and keep trade identity and RR next to P&L',()=>{
 for(const view of ['daily','history']){
  const names=D.columns(view);assert.equal(names[names.indexOf('Net P&L')+1],'RR');
  assert.ok(names.includes('Reconciled'));
  assert.deepEqual(D.hiddenColumns(view,['RR','Trade','RR','bogus']),['RR']);
  assert.deepEqual(D.hiddenColumns(view,{RR:true}),[]);
  names.length=0;assert.ok(D.columns(view).length>0);
 }
 assert.deepEqual(D.hiddenColumns('daily',['Market state','RR']),['RR']);
 assert.deepEqual(D.hiddenColumns('history',['Market state','RR']),['Market state','RR']);
});

test('Journal execution view excludes opportunities without removing or mutating the source records',()=>{
 const records=['live','missed','unfilled','cancelled','live'].map((status,i)=>({r:{id:String(i),status,notes:[{text:'original '+i}],...(i===4?{rawBroker:true}:{})}}));
 const original=structuredClone(records);
 const visible=D.executedRows(records);
 assert.deepEqual(visible.map(x=>x.r.id),['0','4']);
 assert.equal(visible[1],records[4]);
 assert.deepEqual(D.executedRows(records.slice(1,4)),[]);
 assert.deepEqual(records,original);
});

test('Late or retrospective submitted plans still calculate R, with accurate source disclosure',()=>{
 const a=linked({executionStopPoints:'12.5'},{quantity:1,contract:'MNQZ26',net:50});
 a.r.recordedAt=200;a.r.retrospective=true;
 assert.equal(D.realized(a).risk,25);assert.equal(D.realized(a).text,'+2.00R');assert.match(D.realized(a).basis,/timing not independently verified/);
 a.r.restoredDraftContext={selected:{}};assert.equal(D.realized(a).text,'+2.00R');
 a.r.fields.executionStopPoints='';a.r.notes=[{id:'saved',kind:'journal_details_revision',fields:{...a.r.fields,executionStopPoints:'12.5'}}];
 assert.equal(D.realized(a).text,'+2.00R');assert.match(D.realized(a).basis,/retrospective risk/);
 a.r.notes.push({id:'conflict',kind:'journal_details_revision',fields:{...a.r.fields,executionStopPoints:'5'}});
 assert.equal(D.realized(a),null,'concurrent edits not guessed');
 a.r.fields.executionStopPoints='12.5';assert.equal(D.realized(a).risk,25,'later edits cannot override original risk');
});
test('Options resolve saved multiplier, legacy percentage and confirmed execution stress without using budget or planned quantity',()=>{
 const a=option({plannedLossPct:'25',stressLossMultiple:'2',stressedStopPct:''});
 a.r.recordedAt=200;assert.equal(D.realized(a).text,'+1.50R');
 assert.equal(D.realized(option({plannedLossPct:'25',stressLossMultiple:'3',stressedStopPct:'25'})).risk,300);
 assert.equal(D.realized(option({plannedLossPct:'',stressedStopPct:'35'})).risk,140);
 assert.equal(D.realized(option({plannedLossPct:'90',stressLossMultiple:'2'})).risk,400);
 assert.equal(D.realized(option({plannedLossPct:'25',stressLossMultiple:'invalid'})),null);
 a.e.trade.option={underlying:'QQQ',right:'C',strike:600,expiry:'2026-12-10'};
 a.r.riskDeskEntry={recordId:a.r.id,instrument:'0DTE',confirmedActualFill:true,entry:{ticker:'QQQ',optionType:'Call',strike:600,expiry:'2026-12-10',stressPct:40,qty:7,price:5}};
 assert.equal(D.realized(a).risk,160);assert.equal(D.realized(a).text,'+1.88R');assert.match(D.realized(a).basis,/confirmed execution/);
 a.r.riskDeskEntry.entry.strike=601;assert.equal(D.realized(a),null);assert.match(D.realizedInfo(a).reason,/contract differs/);
 const missing=linked({executionStopPoints:''},{});assert.equal(D.realized(missing),null);assert.match(D.realizedInfo(missing).reason,/stop \(pts\) is missing/);
});
