/* Broker adapter prototype. CSV-only; no account connections. IBKR timezone and starting inventory must be confirmed. No private sample records committed. */
(function(root){
function makeBroker(C){
'use strict';
function finite(v,name){if(v==null||String(v).trim()===''||!Number.isFinite(Number(v)))throw Error('Invalid '+name);return Number(v);}
function getRows(text,required){const rows=C.csvRows(text.replace(/^\uFEFF/,''));const head=rows.shift()?.map(x=>x.trim());if(!head||required.some(k=>!head.includes(k)))throw Error('Unexpected CSV headers. Missing: '+required.filter(k=>!head?.includes(k)).join(', '));return rows.map((r,i)=>{if(r.length!==head.length)throw Error('Column mismatch, row '+(i+2));return Object.fromEntries(head.map((k,j)=>[k,r[j].trim()]));});}
function topTime(s){const m=s.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2})(?:\.(\d+))? ([+-]\d{2}:\d{2})$/);if(!m)throw Error('Invalid Topstep timestamp: '+s);const n=Date.parse(m[3]+'-'+m[1]+'-'+m[2]+'T'+m[4]+(m[5]?'.'+m[5].slice(0,3):'')+m[6]);if(!Number.isFinite(n))throw Error('Invalid Topstep timestamp');return n;}
function ibTime(s,zone){if(zone!=='America/New_York')throw Error('Confirm IBKR export timestamps are Eastern before using this parser. Other zones require a separate adapter.');const m=s.match(/^(\d{4})(\d{2})(\d{2});(\d{2})(\d{2})(\d{2})$/);if(!m)throw Error('Invalid IBKR timestamp: '+s);return C.fromET(m[1]+'-'+m[2]+'-'+m[3]+'T'+m[4]+':'+m[5]+':'+m[6]);}
function topstep(text,account,stats=null){if(!account?.trim())throw Error('Choose a stable Topstep account label before import.');account=account.trim();const required=['Id','ContractName','EnteredAt','ExitedAt','EntryPrice','ExitPrice','Fees','PnL','Size','Type','TradeDay','Commissions'];const rows=getRows(text,required);const map=new Map();for(const r of rows){const at=topTime(r.EnteredAt),exitAt=topTime(r.ExitedAt),size=finite(r.Size,'size'),gross=finite(r.PnL,'PnL'),fees=finite(r.Fees,'fees'),commission=finite(r.Commissions,'commission');if(!r.Id||!r.ContractName||!['Long','Short'].includes(r.Type)||exitAt<at||size<=0||fees<0||commission<0)throw Error('Invalid Topstep trade '+r.Id);const item={id:'topstep|'+account+'|'+r.Id,broker:'Topstep',account,contract:r.ContractName,instrument:'Futures',direction:r.Type,entryAt:at,exitAt,entryPrice:finite(r.EntryPrice,'entry price'),exitPrice:finite(r.ExitPrice,'exit price'),quantity:size,gross,fees,commission,net:gross-fees-commission,tradeDay:r.TradeDay,source:r};if(map.has(item.id)){if(brokerFingerprint(map.get(item.id))!==brokerFingerprint(item))throw Error('Conflicting Topstep ID '+r.Id);if(stats)stats.duplicates=(stats.duplicates||0)+1;continue;}map.set(item.id,item);}return [...map.values()].sort((a,b)=>a.entryAt-b.entryAt||a.id.localeCompare(b.id));}
function optionInfo(s){const m=s.match(/^([A-Z0-9.]+)\s+(\d{6})([CP])(\d{8})$/);return m?{underlying:m[1],expiry:'20'+m[2].slice(0,2)+'-'+m[2].slice(2,4)+'-'+m[2].slice(4,6),right:m[3],strike:Number(m[4])/1000}:null;}
function ibkr(text,zone){const required=['ClientAccountID','Symbol','Buy/Sell','Quantity','Price','Amount','Commission','NetCash','TradeDate','CurrencyPrimary','AssetClass','OrderTime','Date/Time'];const rows=getRows(text,required),count=new Map();return rows.map(r=>{const at=ibTime(r['Date/Time'],zone),orderAt=ibTime(r.OrderTime,zone),qty=finite(r.Quantity,'quantity'),price=finite(r.Price,'price'),commission=finite(r.Commission,'commission'),netCash=finite(r.NetCash,'net cash'),side=r['Buy/Sell'];if(!r.ClientAccountID||!r.Symbol||!qty||!['BUY','SELL'].includes(side)||((qty>0)!==(side==='BUY')))throw Error('Invalid IBKR fill');const symbol=r.Symbol.replace(/\s+/g,' ');const signature=JSON.stringify([r.ClientAccountID,symbol,side,qty,price,at,orderAt,commission,netCash,r.Amount,r.CurrencyPrimary,r.AssetClass,r.Exchange||'',r.OrderType||'']);const occurrence=(count.get(signature)||0)+1;count.set(signature,occurrence);return {id:'ibkr|'+signature+'|'+occurrence,broker:'IBKR',account:r.ClientAccountID,contract:symbol,option:optionInfo(symbol),side,quantity:qty,price,at,orderAt,commission,netCash,currency:r.CurrencyPrimary,asset:r.AssetClass,source:r,occurrence};}).sort((a,b)=>a.at-b.at||a.orderAt-b.orderAt);}
function ibCampaigns(fills,{confirmedFlatAtStart=false}={}){const result=[],issues=[],groups=new Map();for(const f of fills){const key=JSON.stringify([f.account,f.contract,f.currency]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f);}for(const list of groups.values()){let pos=0,active=null,uncertain=!confirmedFlatAtStart;for(const f of list){if(!active){active={id:'campaign|'+f.id,broker:'IBKR',account:f.account,contract:f.contract,option:f.option,instrument:f.option?(f.option.expiry===C.etDate(f.at)?'0DTE':'Options'):f.asset,entryAt:f.at,exitAt:null,entryPrice:null,exitPrice:null,direction:f.option?(f.quantity>0?(f.option.right==='C'?'Long':'Short'):(f.option.right==='C'?'Short':'Long')):(f.quantity>0?'Long':'Short'),fills:[],entryQuantity:0,exitQuantity:0,entryValue:0,exitValue:0,netCash:0,commission:0,uncertainStart:uncertain,currency:f.currency};}if(pos!==0&&Math.sign(pos)!==Math.sign(f.quantity)&&Math.abs(f.quantity)>Math.abs(pos)){issues.push({contract:f.contract,fillId:f.id,reason:'Cross-zero reversal requires explicit allocation; not inferred'});active.unresolved=true;active.fills.push(f);result.push(active);active=null;pos=0;uncertain=true;continue;}const opening=pos===0||Math.sign(pos)===Math.sign(f.quantity);const n=Math.abs(f.quantity);active.fills.push(f);active.netCash+=f.netCash;active.commission+=f.commission;if(opening){active.entryQuantity+=n;active.entryValue+=n*f.price;}else{active.exitQuantity+=n;active.exitValue+=n*f.price;active.exitAt=f.at;}pos+=f.quantity;active.entryPrice=active.entryValue/active.entryQuantity;active.exitPrice=active.exitQuantity?active.exitValue/active.exitQuantity:null;if(!pos){active.status=active.uncertainStart?'closed_candidate_start_unverified':'closed';active.net=active.uncertainStart?null:active.netCash;result.push(active);active=null;uncertain=false;}}if(active){active.status='open_or_missing_exit';active.remaining=pos;active.net=null;result.push(active);}}return {campaigns:result.sort((a,b)=>a.entryAt-b.entryAt),issues};}
function candidates(trades,records,minutes=3){const limit=minutes*60000;const pairs=[];for(const t of trades){if(t.unresolved||t.uncertainStart)continue;for(const r of records){if(r.status!=='live'||r.brokerMatch||r.fields?.direction!==t.direction)continue;const f=r.plan?.fields||r.fields||{};if(f.instrument!==t.instrument)continue;if(f.account&&C.accountKey(f.account)!==C.accountKey(t.accountLabel||t.account))continue;if(f.contract&&f.contract!==t.contract)continue;const entry=r.fills?.entryAt||r.reportedEntryAt||r.recordedAt;if(!Number.isFinite(entry))continue;const diff=Math.abs(entry-t.entryAt);if(diff>limit)continue;const exit=r.fills?.exits?.at(-1)?.at;const exitDiff=Number.isFinite(exit)&&Number.isFinite(t.exitAt)?Math.abs(exit-t.exitAt):null;if(exitDiff!==null&&exitDiff>limit)continue;const manualExit=C.manualExitAt(r),manualDiff=Number.isFinite(manualExit)&&Number.isFinite(t.exitAt)?Math.abs(manualExit-t.exitAt):null;pairs.push({tradeId:t.id,recordId:r.id,entryDeltaSeconds:diff/1000,exitDeltaSeconds:exitDiff===null?null:exitDiff/1000,manualExitAt:manualExit,manualExitDeltaSeconds:manualDiff===null?null:manualDiff/1000,manualExitConflict:manualDiff!==null&&manualDiff>limit,score:diff+(exitDiff??manualDiff??0),entryBasis:r.fills?.entryAt?'manual entry marker':r.reportedEntryAt?'retrospective reported entry':'journal submission timestamp'});}}return pairs.sort((a,b)=>a.score-b.score).map(p=>({...p,uniqueCandidate:!p.manualExitConflict&&pairs.filter(x=>x.tradeId===p.tradeId).length===1&&pairs.filter(x=>x.recordId===p.recordId).length===1,requiresConfirmation:true}));}
function sequence(trades,records,minutes=3){
 const rows=[...trades].filter(t=>!t.uncertainStart&&!t.unresolved&&Number.isFinite(t.entryAt)).sort((a,b)=>a.entryAt-b.entryAt||(a.exitAt??Infinity)-(b.exitAt??Infinity)||a.id.localeCompare(b.id));
 const active=records.filter(r=>r.status==='live'),usedRecords=new Set(),usedTrades=new Set(),entries=[];
 const ids=t=>t.sourceIds||(t.fills?t.fills.map(f=>f.id):[t.id]);
 for(let i=0;i<rows.length;i++){
  const t=rows[i],links=active.filter(r=>r.brokerMatch?.sourceIds?.some(id=>ids(t).includes(id)));
  const r=links.length===1&&!usedRecords.has(links[0].id)?links[0]:null;
  if(r){usedRecords.add(r.id);usedTrades.add(t.id);}
  entries.push({label:C.letterLabel(i+1),tradeId:t.id,sourceIds:ids(t),trade:t,recordId:r?.id||null,originalLabel:r?.fields?.label||null,status:r?'linked':links.length?'conflict':'unlogged',ambiguousTime:rows.some((x,j)=>j!==i&&x.entryAt===t.entryAt)});
 }
 const openTrades=rows.filter(t=>!usedTrades.has(t.id)&&!entries.find(e=>e.tradeId===t.id&&e.status==='conflict'));
 const openRecords=active.filter(r=>!usedRecords.has(r.id)&&!r.brokerMatch);
 const pairs=candidates(openTrades,openRecords,minutes);
 // Only unambiguous, one-to-one timestamp matches are eligible for bulk approval.
 // Multiple plausible matches are never forced simply to fill a missing letter.
 for(const e of entries){if(e.status!=='unlogged')continue;const options=pairs.filter(p=>p.tradeId===e.tradeId);const p=options.find(p=>p.uniqueCandidate);
  if(p){e.suggestedRecordId=p.recordId;e.originalLabel=openRecords.find(r=>r.id===p.recordId)?.fields?.label||null;e.entryDeltaSeconds=p.entryDeltaSeconds;e.manualExitDeltaSeconds=p.manualExitDeltaSeconds;e.status='suggested';}
  else if(options.length){e.status='ambiguous';e.candidateIds=options.map(p=>p.recordId);}
 }
 return {entries,pairs,unmatchedJournal:active.filter(r=>!usedRecords.has(r.id)&&!entries.some(e=>e.suggestedRecordId===r.id)).map(r=>({recordId:r.id,originalLabel:r.fields?.label||null,recordedAt:r.recordedAt,status:'not linked'})),excluded:trades.filter(t=>t.uncertainStart||t.unresolved).map(t=>({tradeId:t.id,reason:t.uncertainStart?'starting position unverified':'fill allocation unresolved'}))};
}
function brokerFingerprint(t){
 const num=v=>v==null||v===''?null:Number.isFinite(Number(v))?Number(v):String(v);
 if(t.broker==='Topstep')return JSON.stringify([t.contract,t.direction,t.entryAt,t.exitAt,t.entryPrice,t.exitPrice,t.quantity,t.gross,t.fees,t.commission,t.net]);
 return JSON.stringify([t.account,t.contract,t.side,t.quantity,t.price,t.at,t.orderAt,t.commission,t.netCash,num(t.source?.Amount),t.currency,t.asset,t.source?.Exchange||'',t.source?.OrderType||'']);
}
function nativeIBExecutionId(t){
 for(const key of ['IBExecID','ExecID','ExecutionID','ExecutionId','ExecId','IBExecutionID']){
  const value=String(t.source?.[key]??'').trim();if(value)return value;
 }
 return '';
}
function brokerIdentity(t){
 if(t.broker==='Topstep')return JSON.stringify(['Topstep',C.accountKey(t.account),t.source?.Id||String(t.id).split('|').at(-1)]);
 const native=nativeIBExecutionId(t);
 return native?JSON.stringify(['IBKR',t.account,native]):brokerFallbackIdentity(t);
}
function brokerFallbackIdentity(t){return JSON.stringify(['IBKR-fingerprint',brokerFingerprint(t),Number(t.occurrence)||1]);}
function partitionBrokerImport(imports,broker,account,items){
 const ids=new Map(),keys=new Map(),fallbacks=new Map(),added=[],conflicts=[];let duplicates=0;
 function index(t,assignedAccount){
  const x={t,account:assignedAccount},key=brokerIdentity(t);if(!keys.has(key))keys.set(key,x);
  if(!ids.has(t.id))ids.set(t.id,x);
  if(t.broker==='IBKR'){const k=brokerFallbackIdentity(t);if(!fallbacks.has(k))fallbacks.set(k,[]);if(!fallbacks.get(k).some(v=>v.t.id===t.id))fallbacks.get(k).push(x);}
 }
 for(const imp of imports||[])if(imp.broker===broker)for(const t of imp.items||[])index(t,imp.accountLabel||(broker==='Topstep'?C.accountKey(t.account):'IBKR 0DTE'));
 for(const item of items){
  const key=brokerIdentity(item),native=broker==='IBKR'?nativeIBExecutionId(item):'',byId=ids.get(item.id),fingerprint=brokerFingerprint(item);
  let old=keys.get(key);
  if(!old&&broker==='IBKR'){
   const fallback=(fallbacks.get(brokerFallbackIdentity(item))||[]).filter(x=>!native||!nativeIBExecutionId(x.t)||nativeIBExecutionId(x.t)===native);
   if(fallback.length>1){conflicts.push({id:item.id,reason:'Ambiguous identical IBKR fills; original executions retained'});continue;}
   old=fallback[0];
   if(!old&&byId&&(!native||!nativeIBExecutionId(byId.t)||native===nativeIBExecutionId(byId.t)))old=byId;
  }
  if(old){
   if(C.accountKey(old.account)!==C.accountKey(account)){conflicts.push({id:item.id,reason:'Execution already assigned to another account: '+old.account});continue;}
   if(brokerFingerprint(old.t)!==fingerprint){conflicts.push({id:item.id,reason:'Conflicting execution values; original retained'});continue;}
   duplicates++;continue;
  }
  let t=item;
  if(byId){
   if(broker!=='IBKR'||!native){conflicts.push({id:item.id,reason:'Execution ID collision; original retained'});continue;}
   t={...item,id:item.id+'|exec|'+encodeURIComponent(native)};
   if(ids.has(t.id)){conflicts.push({id:item.id,reason:'Native execution ID collision; original retained'});continue;}
  }
  added.push(t);index(t,account);
 }
 return {added,duplicates,conflicts,scanned:items.length};
}
return {topstep,ibkr,ibCampaigns,candidates,sequence,brokerFingerprint,nativeIBExecutionId,brokerIdentity,partitionBrokerImport};
}
const core=typeof module!=='undefined'&&module.exports?require('./trade-lab-core.js'):root.DKTradeLabCore;
const api=makeBroker(core);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKTradeLabBroker=api;
})(typeof globalThis!=='undefined'?globalThis:this);
