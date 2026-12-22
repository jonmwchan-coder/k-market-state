/* CSV-only broker adapter. Full-day 0DTE imports use the user's flat-start convention; other instruments require confirmation. No private sample records committed. */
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
function is0DTEFill(f){return !!f?.option&&f.option.expiry===C.etDate(f.at);}
function buildIBCampaigns(fills,{confirmedFlatAtStart=false}={}){const result=[],issues=[],groups=new Map();for(const f of fills){const key=JSON.stringify([f.account,f.contract,f.currency]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f);}for(const list of groups.values()){list.sort((a,b)=>a.at-b.at||a.orderAt-b.orderAt);const flat=list.every(is0DTEFill)||(typeof confirmedFlatAtStart==='function'?confirmedFlatAtStart(list[0]):confirmedFlatAtStart);let pos=0,active=null,uncertain=!flat;for(const f of list){if(!active){active={id:'campaign|'+f.id,broker:'IBKR',account:f.account,contract:f.contract,option:f.option,instrument:f.option?(f.option.expiry===C.etDate(f.at)?'0DTE':'Options'):f.asset,entryAt:f.at,exitAt:null,entryPrice:null,exitPrice:null,direction:f.option?(f.quantity>0?(f.option.right==='C'?'Long':'Short'):(f.option.right==='C'?'Short':'Long')):(f.quantity>0?'Long':'Short'),fills:[],entryQuantity:0,exitQuantity:0,entryValue:0,exitValue:0,netCash:0,commission:0,uncertainStart:uncertain,currency:f.currency};}if(pos!==0&&Math.sign(pos)!==Math.sign(f.quantity)&&Math.abs(f.quantity)>Math.abs(pos)){issues.push({contract:f.contract,fillId:f.id,reason:'Cross-zero reversal requires explicit allocation; not inferred'});active.unresolved=true;active.fills.push(f);result.push(active);active=null;pos=0;uncertain=true;continue;}const opening=pos===0||Math.sign(pos)===Math.sign(f.quantity);const n=Math.abs(f.quantity);active.fills.push(f);active.netCash+=f.netCash;active.commission+=f.commission;if(opening){active.entryQuantity+=n;active.entryValue+=n*f.price;}else{active.exitQuantity+=n;active.exitValue+=n*f.price;active.exitAt=f.at;}pos+=f.quantity;active.entryPrice=active.entryValue/active.entryQuantity;active.exitPrice=active.exitQuantity?active.exitValue/active.exitQuantity:null;if(!pos){active.status=active.uncertainStart?'closed_candidate_start_unverified':'closed';active.net=active.uncertainStart?null:active.netCash;result.push(active);active=null;uncertain=false;}}if(active){active.status='open_or_missing_exit';active.remaining=pos;active.net=null;result.push(active);}}return {campaigns:result.sort((a,b)=>a.entryAt-b.entryAt),issues};}

// Manual 0DTE grouping operates on complete, whole source fills only. Never invent a
// fractional allocation, mix accounts/contracts/directions within a group, or hide cash flows.
function ibkrScope(f){return JSON.stringify(['IBKR',f.account,f.contract,f.currency,C.etDate(f.at)]);}
function fillOrder(a,b){return a.at-b.at||a.orderAt-b.orderAt;}
function validateIBKRGrouping(fills,groups){
 if(!fills.length||!fills.every(f=>is0DTEFill(f)&&ibkrScope(f)===ibkrScope(fills[0])))throw Error('Manual IBKR grouping requires one full-day 0DTE contract and source account.');
 const byId=new Map(fills.map(f=>[f.id,f]));
 if(!Array.isArray(groups)||!groups.every(g=>Array.isArray(g)&&g.length))throw Error('Choose non-empty groups.');
 const flat=groups.flat();
 if(flat.length!==fills.length||new Set(flat).size!==fills.length||!flat.every(id=>byId.has(id)))throw Error('Every source fill must appear in exactly one group.');
 return groups.map(group=>{
  const list=group.map(id=>byId.get(id)).sort(fillOrder),built=buildIBCampaigns(list,{confirmedFlatAtStart:true}),parts=built.campaigns;
  if(built.issues.length||!parts.length||parts.some(t=>t.status!=='closed'||t.uncertainStart||t.unresolved))throw Error('Each IBKR group must start and finish flat without crossing through zero on a fill. Choose complete entry/exit fills.');
  if(parts.some(t=>t.direction!==parts[0].direction))throw Error('An IBKR group cannot combine opposite trade directions.');
  const first=parts[0],sum=k=>parts.reduce((n,t)=>n+t[k],0),entryQuantity=sum('entryQuantity'),exitQuantity=sum('exitQuantity'),entryValue=sum('entryValue'),exitValue=sum('exitValue'),netCash=sum('netCash');
  return {...first,entryQuantity,exitQuantity,entryValue,exitValue,entryPrice:entryValue/entryQuantity,exitPrice:exitValue/exitQuantity,exitAt:Math.max(...parts.map(t=>t.exitAt)),fills:list,netCash,net:netCash,commission:sum('commission')};
 }).sort((a,b)=>a.entryAt-b.entryAt||a.id.localeCompare(b.id));
}
function ibCampaigns(fills,options={}){
 const base=buildIBCampaigns(fills,options),overrides=options.overrides||[],contracts=new Map(),replaced=new Set(),result=[],issues=base.issues.slice();
 for(const f of fills){const key=JSON.stringify([f.account,f.contract,f.currency]);if(!contracts.has(key))contracts.set(key,[]);contracts.get(key).push(f);}
 for(const list of contracts.values()){
  if(!list.length||!list.every(is0DTEFill))continue;
  const scope=ibkrScope(list[0]),ids=new Set(list.map(f=>f.id)),original=base.campaigns.filter(t=>t.fills?.some(f=>ids.has(f.id)));
  const last=overrides.filter(e=>e?.scope===scope).slice().sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id))).at(-1);
  if(!original.length||original.some(t=>t.status!=='closed'||t.uncertainStart||t.unresolved)){
   if(Array.isArray(last?.groups))issues.push({contract:list[0].contract,reason:'Saved grouping is inactive until all source fills form resolved closed 0DTE campaigns.'});
   continue;
  }
  let selected=original;
  if(Array.isArray(last?.groups)){
   try{
    const prior=last.groups.flat(),remaining=list.filter(f=>!prior.includes(f.id)),extra=buildIBCampaigns(remaining,{confirmedFlatAtStart:true});
    if(extra.issues.length||extra.campaigns.some(t=>t.status!=='closed'||t.unresolved))throw Error('Additional fills are not yet a complete closed group.');
    selected=validateIBKRGrouping(list,[...last.groups,...extra.campaigns.map(t=>t.fills.map(f=>f.id))]);
   }catch(e){issues.push({contract:list[0].contract,reason:'Saved IBKR grouping not applied: '+e.message});}
  }
  original.forEach(t=>replaced.add(t.id));
  for(const t of selected)result.push({...t,groupingScope:scope,sourceRows:t.fills.map(f=>({id:f.id,sourceIds:[f.id],at:f.at,side:f.side,quantity:Math.abs(f.quantity),price:f.price,netCash:f.netCash}))});
 }
 return {campaigns:[...base.campaigns.filter(t=>!replaced.has(t.id)),...result].sort((a,b)=>a.entryAt-b.entryAt||a.id.localeCompare(b.id)),issues};
}

// Campaign grouping uses broker-paired entry/exit rows, not an invented fill allocation.
// Touching intervals are separate (flat/re-entry at the same second is ambiguous).
function topstepScope(t){return JSON.stringify([C.accountKey(t.accountLabel||t.account),t.contract,t.direction,C.etDate(t.entryAt)]);}
function groupTopstep(rows,{overrides=[],links=[]}={}){
 const scopes=new Map(),out=[];
 for(const t of rows){const key=topstepScope(t);if(!scopes.has(key))scopes.set(key,[]);scopes.get(key).push(t);}
 const ids=t=>t.sourceIds||[t.id];
 const claims=list=>new Set(links.map((link,i)=>list.some(t=>ids(t).some(id=>link.includes(id)))?i:-1).filter(i=>i>=0));
 const sortRows=(a,b)=>a.entryAt-b.entryAt||a.exitAt-b.exitAt||a.id.localeCompare(b.id);
 for(const [scope,items] of scopes){
  const list=items.slice().sort(sortRows),byId=new Map(list.map(t=>[t.id,t])),used=new Set(),partitions=[];
  const last=overrides.filter(e=>e?.scope===scope).slice().sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id))).at(-1);
  if(Array.isArray(last?.groups)){
   const flat=last.groups.flat(),valid=last.groups.every(g=>Array.isArray(g)&&g.length)&&flat.length===new Set(flat).size&&flat.every(id=>byId.has(id));
   if(valid)for(const g of last.groups){partitions.push({rows:g.map(id=>byId.get(id)).sort(sortRows),manual:true});g.forEach(id=>used.add(id));}
  }
  const automatic=[];
  for(const t of list.filter(t=>!used.has(t.id))){
   const p=automatic.at(-1),same=p&&p.rows[0].entryAt===t.entryAt,overlap=p&&t.entryAt<p.end;
   if(p&&(same||overlap)&&claims([...p.rows,t]).size<=1){p.rows.push(t);p.end=Math.max(p.end,t.exitAt);}
   else automatic.push({rows:[t],end:t.exitAt,manual:false});
  }
  partitions.push(...automatic);
  const startCounts=new Map();for(const p of partitions){const at=p.rows[0].entryAt;startCounts.set(at,(startCounts.get(at)||0)+1);}
  for(const p of partitions){
   const list=p.rows.slice().sort(sortRows),first=list[0],sourceRows=list.map(t=>({id:t.id,sourceIds:ids(t),entryAt:t.entryAt,exitAt:t.exitAt,entryPrice:t.entryPrice,exitPrice:t.exitPrice,quantity:t.quantity,gross:t.gross,fees:t.fees,commission:t.commission,net:t.net}));
   if(list.length===1){out.push({...first,sourceRows,groupingScope:scope});continue;}
   const quantity=list.reduce((n,t)=>n+t.quantity,0),sum=k=>list.reduce((n,t)=>n+t[k],0),weighted=k=>list.reduce((n,t)=>n+t[k]*t.quantity,0)/quantity;
   const entryFills=[];for(const t of list){const prev=entryFills.find(e=>e.at===t.entryAt&&e.price===t.entryPrice);if(prev)prev.qty+=t.quantity;else entryFills.push({at:t.entryAt,price:t.entryPrice,qty:t.quantity});}
   const sourceIds=[...new Set(list.flatMap(ids))].sort(),id=startCounts.get(first.entryAt)>1?'topstep-group-partition|'+JSON.stringify(sourceIds):'topstep-group|'+JSON.stringify([C.accountKey(first.accountLabel||first.account),first.contract,first.direction,first.entryAt]);
   out.push({...first,id,sourceIds,quantity,initialQuantity:list.filter(t=>t.entryAt===first.entryAt).reduce((n,t)=>n+t.quantity,0),entryPrice:weighted('entryPrice'),exitPrice:weighted('exitPrice'),exitAt:Math.max(...list.map(t=>t.exitAt)),gross:sum('gross'),fees:sum('fees'),commission:sum('commission'),net:sum('net'),entryFills,partialExits:list.slice().sort((a,b)=>a.exitAt-b.exitAt||a.id.localeCompare(b.id)).map(t=>({id:t.id,sourceIds:ids(t),at:t.exitAt,price:t.exitPrice,qty:t.quantity,entryAt:t.entryAt,entryPrice:t.entryPrice,gross:t.gross,fees:t.fees,commission:t.commission,net:t.net})),groupedRows:list.length,sourceRows,groupingScope:scope});
  }
 }
 return out.sort((a,b)=>a.entryAt-b.entryAt||a.id.localeCompare(b.id));
}
function sourceIds(t){return t?.sourceIds||(t?.fills?t.fills.map(f=>f.id):t?[t.id]:[]);}
function overlaps(a,b){return a.some(x=>b.includes(x));}
// Reconciliation is an execution projection, not a rewrite of original observations.
const matchKeys=['direction','account','instrument','contract','tradePlanSymbol','plannedStrike'];
function reconciliationDetails(r){
 const f=r?.fields||{},p=r?.plan?.fields||f;
 const original=Object.fromEntries(matchKeys.map(k=>[k,k==='direction'?f[k]:p[k]||f[k]]));
 const revisions=(r?.notes||[]).filter(n=>n.kind==='journal_details_revision'&&n.fields&&typeof n.fields==='object').slice().sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id)));
 const parents=new Set(revisions.flatMap(n=>n.parents||[])),heads=revisions.filter(n=>!parents.has(n.id)),latest=revisions.at(-1);
 const project=n=>Object.fromEntries(matchKeys.map(k=>[k,n&&Object.hasOwn(n.fields,k)?n.fields[k]:original[k]]));
 const fields=project(latest),conflicts=matchKeys.filter(k=>heads.length>1&&new Set(heads.map(n=>JSON.stringify(project(n)[k]??null))).size>1);
 return {fields,original,revisionId:latest?.id||null,conflicts};
}
function directionMismatch(t,r){
 const direction=reconciliationDetails(r).fields.direction;
 return ['Long','Short'].includes(direction)&&['Long','Short'].includes(t?.direction)&&direction!==t.direction;
}
// A next-calendar-day contract can be traded in the intraday journal.
// Keep its native instrument and expiry. Never infer a flat start from this rule.
function intradayOneDay(t,r,allowDirectionMismatch=false){
 const f=reconciliationDetails(r).fields,o=t?.option;
 if(t?.broker!=='IBKR'||t.instrument!=='Options'||!o||t.status!=='closed'||t.uncertainStart||t.unresolved||
    f.instrument!=='0DTE'||!Number.isFinite(t.entryAt)||!Number.isFinite(t.exitAt)||t.exitAt<t.entryAt)return false;
 const day=C.etDate(t.entryAt),root=s=>String(s||'').trim().toUpperCase().replace(/^SPXW$/,'SPX');
 const ticker=root(f.tradePlanSymbol||r.riskDeskEntry?.entry?.ticker);
 return !!ticker&&ticker===root(o.underlying)&&o.right===((allowDirectionMismatch?t.direction:f.direction)==='Long'?'C':'P')&&
   C.etDate(t.exitAt)===day&&Date.parse(o.expiry)-Date.parse(day)===86400000;
}
function strikeReview(t,r){
 if(!intradayOneDay(t,r,true))return '';
 const strike=reconciliationDetails(r).fields.plannedStrike||r.riskDeskEntry?.entry?.strike;
 return strike&&Number(strike)!==t.option.strike?'Review strike before saving · Journal '+strike+' vs IBKR '+t.option.strike+' · expires '+t.option.expiry:'';
}
function eligibilityIssues(t,r,{allowDirectionMismatch=false}={}){
 const issues=[];
 if(!t||!r)return ['Missing broker trade or journal record'];
 if(r.status!=='live')issues.push('Journal is not marked executed');
 if(t.uncertainStart)issues.push('Broker starting position unverified');
 if(t.unresolved)issues.push('Broker fill allocation unresolved');
 if(t.status==='open_or_missing_exit'||!Number.isFinite(t.exitAt))issues.push('Broker final exit unavailable');
 const {fields:f,conflicts}=reconciliationDetails(r);
 if(conflicts.length)issues.push('Concurrent journal corrections conflict: '+conflicts.join(', ')+'; resolve the journal revision first');
 if(f.direction!==t.direction&&!(allowDirectionMismatch&&directionMismatch(t,r)))issues.push('Direction: current journal '+(f.direction||'unknown')+' vs broker '+(t.direction||'unknown'));
 if(f.instrument!==t.instrument&&!intradayOneDay(t,r,allowDirectionMismatch))issues.push('Instrument: current journal '+(f.instrument||'unknown')+' vs broker '+(t.instrument||'unknown'));
 const day=Number.isFinite(t.entryAt)?C.etDate(t.entryAt):null;
 if(r.calendarDate!==day)issues.push('ET date: journal '+(r.calendarDate||'unknown')+' vs broker '+(day||'unknown'));
 const account=C.accountKey(f.account),other=C.accountKey(t.accountLabel||t.account);
 if(!account||!other||account!==other)issues.push('Account: current journal '+(account||'unknown')+' vs broker '+(other||'unknown'));
 if(f.contract&&f.contract!==t.contract)issues.push('Contract: current journal '+f.contract+' vs broker '+(t.contract||'unknown'));
 return issues;
}
function eligible(t,r){return eligibilityIssues(t,r).length===0;}
function manualEligible(t,r){return eligibilityIssues(t,r,{allowDirectionMismatch:true}).length===0;}
// User-reported corrections are authoritative matching hints, never verified fills.
function matchingTimes(r){
 const manualEntry=C.manualEntryAt(r),manualExit=C.manualExitAt(r),fillEntry=r.fills?.entryAt??null,fillExit=r.fills?.exits?.at(-1)?.at??null;
 const entry=manualEntry??fillEntry??r.reportedEntryAt??r.recordedAt;
 const entryBasis=manualEntry!==null?'manual entry time':Number.isFinite(fillEntry)?'manual entry marker':Number.isFinite(r.reportedEntryAt)?'retrospective reported entry':'journal submission timestamp';
 const evidence=[],add=(side,at,basis,reported=false)=>{if(Number.isFinite(at))evidence.push({side,at,basis,minutePrecision:reported&&at%60000===0});};
 if(Number.isFinite(manualEntry)||Number.isFinite(manualExit)){
  add('entry',manualEntry,'manual entry time',true);add('exit',manualExit,'manual exit time',true);
 }else{
  // A submission timestamp is an approximate fallback, not a second veto against a recorded exit.
  if(Number.isFinite(fillEntry)||Number.isFinite(r.reportedEntryAt)||!Number.isFinite(fillExit))add('entry',entry,entryBasis,entryBasis==='retrospective reported entry');
  add('exit',fillExit,'manual fill exit marker');
 }
 return {entry,entryBasis,exit:fillExit,manualEntry,manualExit,evidence};
}
function matchDiagnostics(t,r,minutes=3){
 const times=matchingTimes(r),limit=minutes*60,diff=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?Math.abs(a-b)/1000:null;
 const entryDeltaSeconds=diff(times.entry,t.entryAt),exitDeltaSeconds=diff(times.exit,t.exitAt),manualExitDeltaSeconds=diff(times.manualExit,t.exitAt);
 const issues=eligibilityIssues(t,r).slice();
 const review=strikeReview(t,r);if(review)issues.push(review);
 if(activeMatch(r))issues.push('Journal already has a broker link');
 if(suppressed(t,r))issues.push('This pairing was explicitly unlinked or remapped');
 const used=times.evidence.map(e=>{
  const actual=e.side==='entry'?t.entryAt:t.exitAt,delta=diff(e.at,actual),sameMinute=Number.isFinite(actual)&&Math.floor(e.at/60000)===Math.floor(actual/60000);
  // A manually entered :00 may mean the entire minute. Rank within that minute equally,
  // but keep the configured tolerance as a hard limit on actual timestamp discrepancy.
  const distance=delta===null?Infinity:e.minutePrecision?(sameMinute?0:Math.max(0,actual<e.at?(e.at-actual)/1000:(actual-e.at-60000)/1000)):delta;
  if(delta===null)issues.push(e.basis+' unavailable');else if(delta>limit)issues.push(e.basis+' outside '+minutes+' minute tolerance');
  return {...e,deltaSeconds:delta,distance,sameMinute};
 });
 if(!used.length)issues.push('No usable journal timestamp');
 const rankSeconds=used.length?used.reduce((sum,e)=>sum+e.distance,0)/used.length:Infinity;
 return {...times,entryDeltaSeconds,exitDeltaSeconds,manualExitDeltaSeconds,used,rankSeconds,issues};
}
function mappingEvents(r){return (r?.notes||[]).filter(n=>n.kind==='broker_mapping'&&Number.isFinite(n.at)&&(n.match===null||n.match?.sourceIds?.length)).slice().sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id)));}
function activeMatch(r){const events=mappingEvents(r);return events.length?events.at(-1).match:r?.brokerMatch||null;}
function suppressed(t,r){const history=mappingEvents(r),ids=sourceIds(t);for(let i=history.length-1;i>=0;i--){const e=history[i];if(e.match&&overlaps(ids,e.match.sourceIds))return false;if(e.previousMatch&&overlaps(ids,e.previousMatch.sourceIds||[])&&(!e.match||!overlaps(ids,e.match.sourceIds)))return true;}return false;}
function applyMappings(records,trades,changes,now,uid){
 const byId=new Map(records.map(r=>[r.id,r])),byTrade=new Map(trades.map(t=>[t.id,t])),updates=new Map();
 for(const x of changes){
  if(updates.has(x.recordId))throw Error('Journal record selected twice.');
  const r=byId.get(x.recordId);if(!r||r.status!=='live')throw Error('Journal record no longer available.');
  const t=x.tradeId===null?null:byTrade.get(x.tradeId);
  const old=activeMatch(r),mismatch=directionMismatch(t,r),override=x.directionOverride===true&&mismatch;
  if(x.tradeId!==null&&(!manualEligible(t,r)||(mismatch&&!override)))throw Error('Account, date, direction, instrument or execution does not match; direction mismatch requires explicit confirmation.');
  const match=t?{sourceIds:sourceIds(t),trade:t,linkedAt:now,source:'broker CSV; user-confirmed mapping',...(override?{directionOverride:{journal:reconciliationDetails(r).fields.direction,broker:t.direction,revisionId:reconciliationDetails(r).revisionId}}:{})}:null;
  if(!match&&!old)continue;
  if(match&&old&&JSON.stringify(old.sourceIds.slice().sort())===JSON.stringify(match.sourceIds.slice().sort())&&JSON.stringify(old.trade)===JSON.stringify(t))continue;
  const event={id:uid(),kind:'broker_mapping',at:Math.max(now,(mappingEvents(r).at(-1)?.at||0)+1),match,previousMatch:old,text:match?(override?'Broker mapping confirmed with explicit direction mismatch.':old?'Broker mapping corrected.':'Broker mapping confirmed.'):'Broker mapping explicitly unlinked; prior execution retained.'};
  const updated={...r,notes:[...(r.notes||[]),event]};
  if(match)updated.brokerMatch=match;else delete updated.brokerMatch;
  updates.set(r.id,updated);
 }
 const next=records.map(r=>updates.get(r.id)||r),used=new Map();
 for(const r of next){const m=activeMatch(r);if(!m)continue;const ids=new Set(m.sourceIds||[]);
  for(const t of trades)if(overlaps([...ids],sourceIds(t)))for(const id of sourceIds(t))ids.add(id);
  for(const id of ids){const old=used.get(id);if(old&&old!==r.id&&(updates.has(old)||updates.has(r.id)))throw Error('Broker execution selected more than once.');used.set(id,r.id);}
 }
 return next;
}
function candidates(trades,records,minutes=3){
 const pairs=[];
 for(const t of trades)for(const r of records){
  const d=matchDiagnostics(t,r,minutes);
  if(d.issues.length)continue;
  pairs.push({tradeId:t.id,recordId:r.id,entryDeltaSeconds:d.entryDeltaSeconds,exitDeltaSeconds:d.exitDeltaSeconds,manualExitAt:d.manualExit,manualExitDeltaSeconds:d.manualExitDeltaSeconds,manualExitConflict:false,score:d.rankSeconds*1000,entryBasis:d.entryBasis,evidence:d.used,allSameMinute:d.used.every(e=>e.sameMinute)});
 }
 // Prefer a mutually best pair only if the closest alternative is clearly worse.
 // Never force a tie, a near tie, or a one-to-many association based on ordering.
 const margin=30000;
 const better=(p,others)=>others.every(x=>x===p||x.score-p.score>=margin);
 return pairs.sort((a,b)=>a.score-b.score).map(p=>({...p,uniqueCandidate:better(p,pairs.filter(x=>x.tradeId===p.tradeId))&&better(p,pairs.filter(x=>x.recordId===p.recordId)),requiresConfirmation:true}));
}
function sequence(trades,records,minutes=3){
 const rows=[...trades].filter(t=>!t.uncertainStart&&!t.unresolved&&Number.isFinite(t.entryAt)).sort((a,b)=>a.entryAt-b.entryAt||(a.exitAt??Infinity)-(b.exitAt??Infinity)||a.id.localeCompare(b.id));
 const active=records.filter(r=>r.status==='live'),usedRecords=new Set(),usedTrades=new Set(),entries=[];
 const ids=t=>t.sourceIds||(t.fills?t.fills.map(f=>f.id):[t.id]);
 for(let i=0;i<rows.length;i++){
  const t=rows[i],links=active.filter(r=>activeMatch(r)?.sourceIds?.some(id=>ids(t).includes(id)));
  const r=links.length===1&&!usedRecords.has(links[0].id)&&rows.filter(x=>activeMatch(links[0])?.sourceIds?.some(id=>ids(x).includes(id))).length===1?links[0]:null;
  if(r){usedRecords.add(r.id);usedTrades.add(t.id);}
  entries.push({label:C.letterLabel(i+1),tradeId:t.id,sourceIds:ids(t),trade:t,recordId:r?.id||null,originalLabel:r?.fields?.label||null,status:r?'linked':links.length?'conflict':'unlogged',ambiguousTime:rows.some((x,j)=>j!==i&&x.entryAt===t.entryAt)});
 }
 const openTrades=rows.filter(t=>!usedTrades.has(t.id)&&!entries.find(e=>e.tradeId===t.id&&e.status==='conflict'));
 const openRecords=active.filter(r=>!usedRecords.has(r.id)&&!activeMatch(r));
 const pairs=candidates(openTrades,openRecords,minutes);
 // Only clear, mutually best one-to-one matches are eligible for bulk approval.
 // Close competitors remain unresolved; journal letters never force an association.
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
return {reconciliationDetails,directionMismatch,manualEligible,strikeReview,topstep,ibkr,is0DTEFill,ibCampaigns,ibkrScope,validateIBKRGrouping,topstepScope,groupTopstep,sourceIds,eligible,eligibilityIssues,matchingTimes,matchDiagnostics,mappingEvents,activeMatch,suppressed,applyMappings,candidates,sequence,brokerFingerprint,nativeIBExecutionId,brokerIdentity,partitionBrokerImport};
}
const core=typeof module!=='undefined'&&module.exports?require('./trade-lab-core.js'):root.DKTradeLabCore;
const api=makeBroker(core);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKTradeLabBroker=api;
})(typeof globalThis!=='undefined'?globalThis:this);
