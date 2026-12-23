import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const B=require('../trade-lab-risk-bridge.js'),{create}=require('../trade-lab-risk-ui.js');
const broker=require('../trade-lab-broker.js');
const day='2026-12-11',clock=Date.parse(day+'T15:00:00-05:00'),now=()=>clock;
const marketId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',deskId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',accountKey='IBKR 0DTE';
const deskPath=process.env.DESK_CANDIDATE;
if(!deskPath)throw Error('An exact checked-out Desk release candidate is required');
const load=name=>import(pathToFileURL(resolve(deskPath,'lib',name+'.mjs')).href);
const [{createRiskBridgeHandler},{applyIntradayHistory},{calculateAccount},{normalizeLinkedEntry}]=await Promise.all(['risk-bridge-handler','intraday','risk','linked-entry'].map(load));
const fields={instrument:'0DTE',account:accountKey,direction:'Short',tradePlanSymbol:'SPX',plannedStrike:'7050.25',plannedEntry:'7051.25',plannedPremiumEntry:'1.40',tradeQuantity:'1',stressedStopPct:'40',maxLossUsd:'70',lottoMode:'false'};
const account={id:'cash',name:'Fixture',portfolioType:'0dte',brokerAccountId:'fixture',fx:1.4,mode:'stress',roundStep:0,stressPct:40,riskPct:4,perTradeRiskPct:2,equityCad:10000,buyFeePerContractUsd:1,sellFeePerContractUsd:1,intradaySessions:[]};
const topCsv='Id,ContractName,EnteredAt,ExitedAt,EntryPrice,ExitPrice,Fees,PnL,Size,Type,TradeDay,Commissions\n'+
 'T1,NQZ6,12/11/2026 10:00:00 -05:00,12/11/2026 10:10:00 -05:00,100,110,1,200,1,Long,12/11/2026,2\n'+
 'T2,NQZ6,12/11/2026 10:00:00 -05:00,12/11/2026 10:15:00 -05:00,100,120,1,400,1,Long,12/11/2026,2';
const ibHeader='ClientAccountID,Symbol,Buy/Sell,Quantity,Price,Amount,Commission,NetCash,TradeDate,CurrencyPrimary,AssetClass,OrderTime,Date/Time,ExecID';
const ibRow=(id,side,qty,px,amount,net,time)=>['fixture','SPXW 261211P07050000',side,qty,px,amount,-1,net,'20261211','USD','OPT','20261211;'+time,'20261211;'+time,id].join(',');
const ibCsv=ibHeader+'\n'+[ibRow('B1','BUY',1,1.4,-140,-141,'100000'),ibRow('S1','SELL',-1,.4,40,39,'101000'),ibRow('B2','BUY',1,1.2,-120,-121,'102000'),ibRow('S2','SELL',-1,1.8,180,179,'103000')].join('\n');
const rawIB=()=>broker.ibkr(ibCsv,'America/New_York');
const importFixture=(name,items,accountLabel)=>({id:name+'-original',broker:name,accountLabel,recordedAt:clock,items});
test('broker imports, duplicate/conflicting source IDs, grouping and backup merge preserve original source data',()=>{
 const top=broker.topstep(topCsv,'Topstep Fixture'),ib=rawIB(),originals=structuredClone([top,ib]);
 for(const [name,items,label,changed] of [
  ['Topstep',top,'Topstep Fixture',broker.topstep(topCsv.replace(',100,110,1,200,',',100,111,1,220,'),'Topstep Fixture')],
  ['IBKR',ib,accountKey,broker.ibkr(ibCsv.replace(',1.4,-140,-1,-141,',',1.5,-150,-1,-151,'),'America/New_York')]
 ]){
  const saved=importFixture(name,items,label),prior=[saved];
  assert.equal(broker.partitionBrokerImport(prior,name,label,items).duplicates,items.length);
  const conflict=broker.partitionBrokerImport(prior,name,label,changed);
  assert.equal(conflict.conflicts.length,1);assert.equal(conflict.added.length,0);
  if(name==='IBKR')assert.equal(broker.partitionBrokerImport(prior,name,'Other account',items).conflicts.length,items.length);
 }
 const topGrouped=broker.groupTopstep(top);
 assert.equal(topGrouped.length,1);assert.equal(topGrouped[0].net,top.reduce((n,t)=>n+t.net,0));
 const topSplit=broker.groupTopstep(top,{overrides:[{id:'split',at:clock,scope:broker.topstepScope(top[0]),groups:top.map(t=>[t.id])}]});
 assert.equal(topSplit.length,2);assert.deepEqual(topSplit.flatMap(t=>broker.sourceIds(t)).sort(),top.map(t=>t.id).sort());
 const groups=broker.ibCampaigns(ib).campaigns;assert.equal(groups.length,2);
 const merged=broker.validateIBKRGrouping(ib,[ib.map(f=>f.id)]);
 assert.equal(merged.length,1);assert.equal(merged[0].net,ib.reduce((n,f)=>n+f.netCash,0));
 assert.deepEqual(merged[0].fills,ib);
 assert.throws(()=>broker.validateIBKRGrouping(ib,[[ib[0].id],[...ib.map(f=>f.id)]]));
 assert.deepEqual([top,ib],originals);
 // Real cloud merge engine: same-ID source mutation is quarantined, not applied.
 const oldWindow=globalThis.window;globalThis.window={};try{
  require('../trade-lab-cloud.js');
  const cloud=window.DKTradeLabCloud;
  const base={schema:'fixture-v1',records:[],states:[],levels:[],brokerImports:[importFixture('Topstep',top,'Topstep Fixture'),importFixture('IBKR',ib,accountKey)]};
  const incoming=structuredClone(base);incoming.brokerImports[0].items[0].entryPrice=999;incoming.brokerImports[1].items[0].at+=5000;
  const combined=cloud.mergeLocal(base,incoming);
  assert.deepEqual(combined.brokerImports,base.brokerImports);assert.equal(combined.syncConflicts.length,2);
 }finally{globalThis.window=oldWindow;}
});
for(const scenario of ['live','delayed','over-budget','planned-stop'])test('actual Market client/UI and exact Desk handler interoperate: '+scenario,async()=>{
 const delayed=scenario==='delayed',overBudget=scenario==='over-budget',plannedStop=scenario==='planned-stop';
 const oldNow=Date.now,oldBridge=globalThis.DKRiskBridge,oldCloud=globalThis.DKTradeLabCloud;Date.now=now;
 const entryTime=delayed?'14:55:00':'14:59:00';
 const qty=overBudget?5:1,planFields=overBudget?{...fields,tradeQuantity:'',plannedTradeQuantity:5,maxLossUsd:'350'}:plannedStop?{...fields,plannedLossPct:'20',stressLossMultiple:'2',stressedStopPct:'99'}:fields;
 const raw=B.makeConfirmedEntry({recordId:'paired-release-fixture',accountKey,fields:planFields,actual:{confirmed:true,ticker:'SPXW',optionType:'Put',strike:'7050.25',price:'1.40',qty:String(qty),time:entryTime},now:clock,sessionDate:day});
 const rec={id:raw.recordId,status:'live',calendarDate:day,fields:planFields,riskDeskEntry:raw,notes:[],...(delayed?{retrospective:true,reportedEntryAt:Date.parse(day+'T'+entryTime+'-05:00'),recordedAt:clock,marketAtRecord:null}:{})};
 const link={enabled:true,marketOwnerId:marketId,deskOwnerId:deskId,marketAccountKey:accountKey,portfolioId:'cash'};
 let state={revision:7,accounts:[structuredClone(overBudget?{...account,riskPct:.5,perTradeRiskPct:.25}:account)],positions:[],adjustments:[],archive:[],customClosed:[],conflicts:[]},revision=7,receipt=null,writes=0,archived=false,wasArchived=false,rawEvidence=false,online=true,lossAfterCommit=false;
 const desk='https://desk.test',market='https://market.test',origin='https://k-market-state.vercel.app',token='a.b.c',actions=[];
 const context=()=>({link,state:structuredClone(state),receipt:structuredClone(receipt),revision,mappingVersion:1,unresolvedReceipts:0,sourceReceipts:receipt?[structuredClone(receipt)]:[],importReceipts:[]});
 const reply=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
 const fetcher=async(url,opts)=>{
  if(url===market+'/auth/v1/user'){assert.equal(opts.headers.Authorization,'Bearer '+token);return reply({id:marketId,role:'authenticated',is_anonymous:false});}
  if(url.startsWith(market+'/rest/v1/trade_lab_events?')){
   const q=new URL(url).searchParams;assert.equal(q.get('user_id'),'eq.'+marketId);assert.equal(opts.headers.Authorization,'Bearer '+token);
   if(q.get('select')?.includes('items:payload->items'))return reply(rawEvidence?[{source_id:'raw-upload',account_label:'Renamed',items:broker.ibkr(ibCsv.replaceAll('07050000','07050250'),'America/New_York')}]:[]);
   if(q.get('select')?.startsWith('source_id:'))return reply(q.get('kind')==='eq.record'?[{source_id:rec.id,entry:rec.riskDeskEntry,notes:rec.notes}]:[]);
   return reply([{payload:rec}]);
  }
  assert.equal(opts.headers.apikey,'desk-service-fixture');
  if(url.endsWith('/risk_bridge_enabled'))return reply(true);
  if(url.endsWith('/risk_bridge_allow_read_weighted'))return reply(true);
  if(url.endsWith('/risk_bridge_context')||url.endsWith('/risk_bridge_risk_context'))return reply(context());
  if(url.endsWith('/risk_bridge_receipts_context'))return reply({...context(),receipts:JSON.parse(opts.body).p_record_ids.map(recordId=>({recordId,receipt:recordId===rec.id?structuredClone(receipt):null}))});
  const p=JSON.parse(opts.body);
  assert.equal(p.p_market_owner,marketId);assert.equal(p.p_portfolio_id,'cash');assert.equal(p.p_expected_revision,revision);
  if(url.endsWith('/risk_bridge_commit')){
   assert.equal(state.positions.length,0);state.positions.push(structuredClone(p.p_position));if(p.p_session)state.accounts[0].intradaySessions.push(p.p_session);receipt=p.p_receipt;revision++;writes++;return reply({status:'committed',receipt});
  }
  if(url.endsWith('/risk_bridge_return')){
   assert.equal(p.p_position_id,receipt.positionId);assert.equal(p.p_signature,receipt.signature);assert.equal(p.p_entry_revision_id,receipt.entryRevisionId??null);
   const old=state.positions.find(x=>x.id===p.p_position_id);assert.ok(old);
   state.positions=state.positions.filter(x=>x.id!==old.id);state.archive.push({id:'return-'+revision,kind:'position',positionId:old.id,record:structuredClone(old),intradayUndo:true,marketStateReturn:true,marketStateReturnExpectedRevision:revision});revision++;writes++;
   return reply({status:'committed',returnId:state.archive.at(-1).id,ledgerRevision:revision});
  }
  if(url.endsWith('/risk_bridge_restore')){
   const ar=state.archive.find(x=>x.id===p.p_return_id);assert.ok(ar);state=applyIntradayHistory(state,'cash',ar.positionId,'redo').next;revision++;writes++;return reply({status:'committed'});
  }
  throw Error('Unexpected synthetic RPC '+url);
 };
 const handle=createRiskBridgeHandler({deskUrl:desk,marketUrl:market,deskPublicKey:'desk-public-fixture',deskServiceKey:'desk-service-fixture',marketPublicKey:'market-public-fixture',enabled:true,compactRiskContext:true,compactReceiptContext:true,readBudget:true},{fetcher,now});
 const transport=async(url,opts)=>{
  const action=JSON.parse(opts.body).action;actions.push(action);
  if(!online)throw Error('Synthetic offline');
  const response=await handle(new Request(url,{...opts,headers:{...opts.headers,origin}}));
  if(action==='return'&&lossAfterCommit&&response.ok){lossAfterCommit=false;throw Error('Synthetic lost acknowledgement');}
  return response;
 };
 const client=B.createClient(async()=>token,{fetcher:transport,endpoint:desk});
 globalThis.DKRiskBridge={...B,createClient:()=>client};
 globalThis.DKTradeLabCloud={backupToken:async()=>token,syncRiskDeskRecord:async id=>assert.equal(id,rec.id)};
 const ui=create({enabled:()=>true,owner:()=>marketId,account:()=>accountKey,instrument:()=>'0DTE',records:()=>[rec],imports:()=>[],archived:()=>archived,wasArchived:()=>wasArchived});
 try{
  const before=await client.call('risk',{accountKey});assert.ok(B.isFreshRisk(before,clock));assert.equal(before.spendableCad,0); // saved source awaits its receipt
  await ui.submit(rec);assert.equal(writes,1);assert.equal(state.positions.length,1);assert.equal(state.positions[0].fills[0].date,day);assert.equal(state.positions[0].fills[0].time,entryTime);assert.equal(state.positions[0].fills[0].qty,qty);assert.equal(state.positions[0].plannedLossPct,plannedStop?20:50);assert.equal(state.positions[0].stressPct,40);
  const accepted=await ui.readReceipt(rec);assert.equal(accepted.status,'accepted');assert.equal(accepted.returnEligible,true);assert.equal(accepted.ledgerRevision,revision);
  const liveView=await client.call('risk',{accountKey,planningPreview:true});assert.equal(liveView.planningPreview,false);assert.equal(liveView.riskDateET,day);
  const open=await client.call('risk',{accountKey});assert.ok(B.isFreshRisk(open,clock));assert.ok(open.reservedRiskCad>0);assert.equal(open.unresolvedReceipts,0);
  assert.ok(Math.abs(open.reservedRiskCad-calculateAccount(state,'cash',day).reserveCad)<.005);
  if(overBudget){assert.equal(open.spendableCad,0);assert.ok(open.exceededCad>0);assert.equal(state.positions[0].fills[0].qty,5);}
  const noPlan=structuredClone(state);noPlan.positions[0].plannedLossPct=null;assert.ok(Math.abs(calculateAccount(noPlan,'cash',day).reserveCad-open.reservedRiskCad)<.005);
  await ui.submit(rec,{force:true});assert.equal(writes,1);
  archived=wasArchived=true;await ui.scan();assert.equal(writes,1);archived=false;await ui.scan();assert.equal(writes,1);
  const expected=await ui.readReceipt(rec);
  await assert.rejects(()=>client.call('return',{accountKey,entry:raw,revisionId:null,positionId:expected.positionId,ledgerRevision:expected.ledgerRevision-1,confirmedErroneous:true}));
  rawEvidence=true;await assert.rejects(()=>ui.returnEntry(rec,expected));rawEvidence=false;assert.equal(writes,1);
  online=false;await assert.rejects(()=>ui.returnEntry(rec,expected));online=true;assert.equal(writes,1);
  const current=await ui.readReceipt(rec);lossAfterCommit=true;
  await assert.rejects(()=>ui.returnEntry(rec,current));assert.equal(writes,2);
  assert.equal(state.positions.length,0);assert.equal(state.archive.length,1);
  const returned=await ui.readReceipt(rec);assert.equal(returned.status,'returned');
  const after=await client.call('risk',{accountKey});assert.equal(after.reservedRiskCad,0);assert.equal(after.allocationCad,open.allocationCad);assert.equal(after.realizedLossCad,open.realizedLossCad);
  assert.ok(Math.abs(after.remainingCad-Math.max(0,after.allocationCad-after.realizedLossCad))<.005);
  if(!overBudget)assert.ok(Math.abs(after.remainingCad-open.remainingCad-open.reservedRiskCad)<.005);
  await ui.scan();assert.equal(writes,2);
  await ui.resubmit(rec,returned);assert.equal(writes,3);assert.equal(state.positions.length,1);
  assert.deepEqual(state.positions[0],state.archive[0].record);
  const active=await ui.readReceipt(rec);
  await assert.rejects(()=>client.call('return',{accountKey,entry:raw,revisionId:null,positionId:current.positionId,ledgerRevision:current.ledgerRevision,confirmedErroneous:true}));
  // Authoritative fill arrives. Same receipt may be accepted for the active
  // position, but it is no longer eligible for a financial return.
  state.positions[0].fills[0].broker={sourceKey:'fixture-verified',raw:{ExecID:'fixture-verified'}};revision++;
  const protectedReceipt=await ui.readReceipt(rec);assert.equal(protectedReceipt.returnEligible,false);
  await assert.rejects(()=>ui.returnEntry(rec,protectedReceipt));
  await assert.rejects(()=>client.call('return',{accountKey,entry:raw,revisionId:null,positionId:active.positionId,ledgerRevision:revision,confirmedErroneous:true}));
  assert.equal(writes,3);assert.ok(state.positions[0].fills[0].broker);
  // Explicit opt-in preview on the same authenticated handler, preserving legacy clients and open reserves.
  const nextClock=Date.parse('2026-12-12T12:00:00-05:00');state.accounts[0].riskPct=5;state.accounts[0].intradaySessions.push({date:'2026-12-12',equityCad:10000,riskPct:4,perTradeRiskPct:2});revision++;
  const closedHandler=createRiskBridgeHandler({deskUrl:desk,marketUrl:market,deskPublicKey:'desk-public-fixture',deskServiceKey:'desk-service-fixture',marketPublicKey:'market-public-fixture',enabled:true,compactRiskContext:true,compactReceiptContext:true,readBudget:true},{fetcher,now:()=>nextClock});
  const closedClient=B.createClient(async()=>token,{fetcher:(url,opts)=>closedHandler(new Request(url,{...opts,headers:{...opts.headers,origin}})),endpoint:desk});
  const future=await closedClient.call('risk',{accountKey,planningPreview:true});assert.ok(B.isFreshRisk(future,nextClock));assert.equal(future.riskDateET,'2026-12-14');assert.equal(future.allocationCad,500);assert.equal(future.planningPreview,true);assert.equal(future.spendableCad,0);assert.ok(future.reservedRiskCad>0);assert.equal(writes,3);
 }finally{Date.now=oldNow;globalThis.DKRiskBridge=oldBridge;globalThis.DKTradeLabCloud=oldCloud;}
});

