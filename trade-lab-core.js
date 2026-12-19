/* Trade Lab: pure parsing, temporal and replay utilities. No brokerage or network calls. */
(function(root){
'use strict';
const TZ='America/New_York';
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function etParts(ms){return Object.fromEntries(fmt.formatToParts(new Date(ms)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));}
function etDate(ms=Date.now()){let p=etParts(ms);return p.year+'-'+p.month+'-'+p.day;}
function etInput(ms=Date.now()){let p=etParts(ms);return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second;}
function fromET(s){
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(s||''))throw Error('Enter a valid Eastern time.');
 const wanted=s.length===16?s+':00':s;
 const base=Date.parse(wanted+'Z');
 if(!Number.isFinite(base))throw Error('Invalid Eastern time.');
 const found=[4,5].map(h=>base+h*3600000).filter(t=>etInput(t)===wanted);
 if(found.length!==1)throw Error('Eastern time is ambiguous or nonexistent at the DST change. Use a UTC/offset timestamp.');
 return found[0];
}
function timestamp(s){
 s=String(s||'').trim();
 if(/^\d{10}(?:\.\d+)?$/.test(s))return Math.floor(Number(s));
 if(/^\d{13}$/.test(s))return Math.floor(Number(s)/1000);
 if(!/(?:Z|[+-]\d\d:?\d\d)$/i.test(s))throw Error('CSV times require Unix epoch or ISO timestamps with UTC offset.');
 const t=Date.parse(s);
 if(!Number.isFinite(t))throw Error('Invalid timestamp: '+s);
 return Math.floor(t/1000);
}
function csvRows(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(c===','&&!quoted){row.push(cell);cell='';}
  else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}
  else cell+=c;
 }
 if(quoted)throw Error('Unclosed CSV quote.');
 row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows;
}
function frameSeconds(frame){const m=String(frame).match(/^(5s|(?:1|3|5|10|15|65)m)$/);if(!m)throw Error('Unsupported timeframe: '+frame);return frame==='5s'?5:parseInt(frame,10)*60;}
function replayBars(dataset,frame,cutoff){const source=dataset.timeframe||'1m',seconds=frameSeconds(frame);if(source===frame)return dataset.bars.filter(b=>!b.edge&&b.time+seconds<=cutoff);if(source==='1m'&&seconds>60)return aggregate(dataset.bars,seconds/60,cutoff);if(source==='5s'&&frame==='1m'){const groups=new Map();for(const b of dataset.bars){if(b.edge||b.time+5>cutoff)continue;const k=Math.floor(b.time/60)*60;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b);}return [...groups].filter(([k,a])=>a.length===12&&a.every((b,i)=>b.time===k+i*5)&&k+60<=cutoff).map(([k,a])=>({time:k,open:a[0].open,high:Math.max(...a.map(b=>b.high)),low:Math.min(...a.map(b=>b.low)),close:a.at(-1).close}));}return [];}
// A provisional higher-timeframe candle is constructed only from complete
// one-minute candles already visible at the replay cursor. Missing prefixes
// or gaps are not filled with native higher-timeframe OHLC.
function developingBar(minutes,n,cutoff){
 if(!Number.isInteger(n)||n<=1||!Number.isFinite(cutoff)||!minutes.length)return null;
 let lo=0,hi=minutes.length;
 while(lo<hi){const mid=(lo+hi)>>1;if(minutes[mid].time+60<=cutoff)lo=mid+1;else hi=mid;}
 if(!lo)return null;
 const last=minutes[lo-1],k=bucket(last.time,n);
 if(k+n*60<=cutoff)return null;
 const count=Math.floor((cutoff-k)/60);
 if(count<1||count>=n||lo<count)return null;
 const a=minutes.slice(lo-count,lo);
 if(!a.every((b,i)=>!b.edge&&b.time===k+i*60))return null;
 return {time:k,open:a[0].open,high:Math.max(...a.map(b=>b.high)),low:Math.min(...a.map(b=>b.low)),close:a.at(-1).close,developing:true};
}
function preEntryCursor(times,entryMs){
 if(!Number.isFinite(entryMs))return null;
 const t=entryMs/1000;let lo=0,hi=times.length;
 while(lo<hi){const mid=(lo+hi)>>1;if(times[mid]<=t)lo=mid+1;else hi=mid;}
 return lo?times[lo-1]:null;
}
function replayStep(times,cursor,direction){if(direction>0)return times.find(t=>t>cursor)??null;return times.filter(t=>t<cursor).at(-1)??null;}
function sameBar(a,b){return ['open','high','low','close','volume'].every(k=>a[k]===b[k]);}
function parseCandles(text,frame='1m'){
 const seconds=frameSeconds(frame);
 const rows=csvRows(text.replace(/^\uFEFF/,''));if(rows.length<3)throw Error('CSV needs OHLC headers and at least two rows.');
 const header=rows.shift().map(x=>x.trim().toLowerCase());
 const time=header.findIndex(x=>['time','timestamp','datetime','date'].includes(x));
 const cols=['open','high','low','close','volume'].map(k=>header.indexOf(k));
 if(time<0||cols.slice(0,4).some(i=>i<0))throw Error('Expected TradingView time,open,high,low,close headers.');
 const map=new Map();let duplicates=0;
 rows.forEach((r,i)=>{
  const t=timestamp(r[time]);if(t%(seconds<60?seconds:60))throw Error('Timestamp does not align with selected timeframe (row '+(i+2)+').');
  const vals=cols.map(j=>j<0||!r[j]?.trim()?null:Number(r[j]));
  if(vals.slice(0,4).some(v=>!Number.isFinite(v)))throw Error('Invalid OHLC row '+(i+2));
  const [open,high,low,close,volume]=vals;
  if(low>Math.min(open,close)||high<Math.max(open,close)||low>high||(volume!==null&&(!Number.isFinite(volume)||volume<0)))throw Error('Invalid OHLCV row '+(i+2));
  const b={time:t,open,high,low,close,volume};
  if(map.has(t)){if(!sameBar(map.get(t),b))throw Error('Conflicting duplicate timestamp '+t);duplicates++;}else map.set(t,b);
 });
 const bars=[...map.values()].sort((a,b)=>a.time-b.time);
 if(bars.length<2)throw Error('Not enough unique candles.');
 bars[0].edge=true;bars[bars.length-1].edge=true;
 const gaps=bars.slice(1).filter((b,i)=>b.time-bars[i].time>seconds).length;
 const intervals=bars.slice(1).map((b,i)=>b.time-bars[i].time);const counts=new Map();for(const v of intervals)counts.set(v,(counts.get(v)||0)+1);const common=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];if(intervals.length>=4&&common<seconds&&(counts.get(common)/intervals.length)>0.5)throw Error('Most candle timestamps are '+common+' seconds apart, inconsistent with '+frame+'. Choose the correct timeframe.');
 return {bars,duplicates,gaps};
}
function mergeBars(old,added){
 const map=new Map(old.map(b=>[b.time,{...b}]));
 for(const b of added){const a=map.get(b.time);if(a&&!sameBar(a,b))throw Error('Conflicting OHLCV at '+new Date(b.time*1000).toISOString()+'. Existing source preserved.');if(!a)map.set(b.time,{...b});else a.edge=!!a.edge&&!!b.edge;}
 return [...map.values()].sort((a,b)=>a.time-b.time);
}
function bucket(t,n){
 if(n===1)return t;
 const p=etParts(t*1000),d=p.year+'-'+p.month+'-'+p.day,minutes=+p.hour*60+ +p.minute;
 let anchor;
 if(minutes>=570&&minutes<1080)anchor=fromET(d+'T09:30:00')/1000;
 else if(minutes>=1080)anchor=fromET(d+'T18:00:00')/1000;
 else {const previous=new Date(Date.parse(d+'T12:00:00Z')-86400000).toISOString().slice(0,10);anchor=fromET(previous+'T18:00:00')/1000;}
 return anchor+Math.floor((t-anchor)/(60*n))*60*n;
}
function aggregate(bars,n,cutoff){
 const groups=new Map();
 for(const b of bars){if(b.edge||b.time+60>cutoff)continue;const k=bucket(b.time,n);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b);}
 const out=[];
 for(const [k,a] of groups){if(a.length!==n||k+60*n>cutoff||!a.every((b,i)=>b.time===k+i*60))continue;
  out.push({time:k,open:a[0].open,high:Math.max(...a.map(b=>b.high)),low:Math.min(...a.map(b=>b.low)),close:a[a.length-1].close});
 }
 return out.sort((a,b)=>a.time-b.time);
}
function activeLevels(events,cutoffMs){
 const latest=new Map();
 for(const e of [...events].sort((a,b)=>a.effectiveAt-b.effectiveAt||a.recordedAt-b.recordedAt)){
  if(e.effectiveAt<=cutoffMs)latest.set(e.key,e);
 }
 return [...latest.values()].filter(x=>!x.retired&&(x.kind!=='Secret Sauce'||etDate(x.effectiveAt)===etDate(cutoffMs)));
}
function priceSymbol(price){return price>=10000&&price<100000?'NQ':price>=1000&&price<10000?'SPX':null;}

function underlyingSymbol(raw){const s=String(raw||'').trim().toUpperCase();return /^[A-Z][A-Z0-9.-]{0,14}$/.test(s)?s:null;}
function optionKey(o){if(!o)return null;const root=underlyingSymbol(o.underlying||o.root),expiry=String(o.expiry||''),right=String(o.right||'').toUpperCase(),strike=Number(o.strike);if(!root||!['C','P'].includes(right)||!Number.isFinite(strike)||strike<=0||!/^\d{4}-\d{2}-\d{2}$/.test(expiry))return null;const t=Date.parse(expiry+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===expiry?'OPT:'+root+':'+expiry+':'+right+':'+strike:null;}
function optionFromKey(key){const m=String(key||'').match(/^OPT:([A-Z][A-Z0-9.-]{0,14}):(\d{4}-\d{2}-\d{2}):([CP]):(\d+(?:\.\d+)?)$/);if(!m)return null;const o={underlying:m[1],expiry:m[2],right:m[3],strike:Number(m[4])};return optionKey(o)===key?o:null;}
function optionFromText(raw){const name=String(raw||'').trim().toUpperCase(),canonical=optionFromKey(name);if(canonical)return canonical;const occ=name.match(/^([A-Z][A-Z0-9.-]{0,14})\s+(\d{6})([CP])(\d{8})$/),tv=name.match(/^OPRA[:_]([A-Z][A-Z0-9.-]*?)(\d{6})([CP])(\d+(?:\.\d+)?)(?=$|[,\s_])/),m=occ||tv;if(!m)return null;const o={underlying:m[1],expiry:'20'+m[2].slice(0,2)+'-'+m[2].slice(2,4)+'-'+m[2].slice(4,6),right:m[3],strike:occ?Number(m[4])/1000:Number(m[4])};return optionKey(o)?o:null;}
function optionLabel(symbol){const o=optionFromKey(symbol);return o?o.underlying+' '+o.expiry+' '+o.strike+o.right:symbol==='OPT:UNKNOWN'?'Option premium (contract unknown)':symbol||'Underlying unavailable';}
function validMarketSymbol(symbol){return !!optionFromKey(symbol)||underlyingSymbol(symbol)===symbol&&!!symbol;}
function validMarketPrice(symbol,price){return Number.isFinite(price)&&(['NQ','SPX'].includes(symbol)?priceSymbol(price)===symbol:optionFromKey(symbol)?price>=0:underlyingSymbol(symbol)===symbol&&price>0);}
function optionForRecord(r){const t=r?.brokerMatch?.trade,f=r?.plan?.fields||r?.fields||{};return t?.option&&optionKey(t.option)?t.option:optionFromText(t?.contract||f.contract);}
function tradeLayout(r){const t=r?.brokerMatch?.trade,f=r?.plan?.fields||r?.fields||{};if(!['0DTE','Options'].includes(t?.instrument||f.instrument))return {mode:'futures',panes:[['main','NQ','1m'],['spx','SPX','1m'],['context','NQ','5m']]};const option=optionForRecord(r),premium=optionKey(option)||'OPT:UNKNOWN',root=option?.underlying||underlyingSymbol(f.tradePlanSymbol||r?.fields?.tradePlanSymbol)||null;return {mode:'option',option,panes:[['main',premium,'1m'],['spx',root==='QQQ'?'NQ':['SPXW','SPX'].includes(root)?'SPX':root,'1m'],['context',root==='QQQ'?'SPX':['SPXW','SPX'].includes(root)?'NQ':root,['QQQ','SPX','SPXW'].includes(root)?'1m':'5m']]};}
function executionPoints(r,symbol){const t=r?.brokerMatch?.trade,f=r?.fills,dir=t?.direction||r?.fields?.direction,o=optionForRecord(r),isOption=['0DTE','Options'].includes(t?.instrument||r?.fields?.instrument);if(isOption){if(!o||!t||t.unresolved||!t.fills?.length)return [];const key=optionKey(o),context=['QQQ','SPX','SPXW'].includes(o.underlying)?['NQ','SPX']:[o.underlying];if(symbol!==key&&!context.includes(symbol))return [];const open=t.fills[0].side;return t.fills.map(x=>{const entry=x.side===open;return {at:x.at,price:symbol===key?x.price:null,entry,qty:Math.abs(x.quantity),up:symbol===key?x.side==='BUY':entry?dir==='Long':dir!=='Long',label:(entry?'Entry':'Exit')+' '+Math.abs(x.quantity)+(symbol===key?'':' · time'),uncertain:!!t.uncertainStart};});}if(symbol!=='NQ'||t&&!/^(MNQ|NQ)/i.test(t.contract||'')||!t&&!f)return [];const long=dir==='Long',at=t?.entryAt??f?.entryAt,price=t?.entryPrice??f?.entryPrice,exits=t?(t.partialExits||(t.exitAt?[{at:t.exitAt,price:t.exitPrice,qty:t.quantity}]:[])):f.exits||[];return [...(t?.entryFills?.length?t.entryFills.map((e,i)=>({at:e.at,price:e.price,entry:true,up:long,qty:e.qty,label:(i?'Add':'Entry')+' '+e.qty})):[{at,price,entry:true,up:long,label:'Entry'}]),...exits.map(x=>{const result=(x.price-(x.entryPrice??price))*(long?1:-1);return {at:x.at,price:x.price,entry:false,up:!long,qty:x.qty,label:!Number.isFinite(result)||result===0?'Exit':result>0?'TP':'Stop'};})];}
function parseLevels(text,symbol,kind){
 const rows=[],errors=[],warnings=[];let sym=underlyingSymbol(symbol),mode=kind;if(!sym)return {rows,errors:['Choose a valid ticker.'],warnings};
 function add(label,a,b,market,k){if(!Number.isFinite(a)||!Number.isFinite(b)||a<=0||b<=0){errors.push('Invalid price: '+label);return;}
  const routeDK=k==='DK'&&['NQ','SPX'].includes(market),sa=routeDK?priceSymbol(a):underlyingSymbol(market),sb=routeDK?priceSymbol(b):sa;if(!sa||!sb||sa!==sb||!validMarketPrice(sa,a)||!validMarketPrice(sb,b)){errors.push('Invalid or mixed instrument price for '+market+' '+k+': '+label+' '+a+(a!==b?'–'+b:''));return;}
  if(market!==sa)warnings.push('Price-based instrument: '+label+' → '+sa+' (rather than '+market+')');
  rows.push({symbol:sa,kind:k,label:k==='DK'?'DK '+Number(a):label,low:Math.min(a,b),high:Math.max(a,b)});
 }
 for(const raw of String(text).replace(/^\uFEFF/,'').split(/\r?\n/)){
  const line=raw.trim();if(!line)continue;
  const heading=line.match(/^([A-Z][A-Z0-9.-]{0,14})\s+(?:(DK|My Level|Secret Sauce|Personal S\/R|HTF AOI|OVN AOI|RTH AOI|65m|Soft pivot|Hard pivot|IH|IL|Fib)\s*)?(?:levels?|lvls?)\s*(?:below)?\s*:?\s*$/i)||line.match(/^([A-Z][A-Z0-9.-]{0,14})\s*:\s*$/)||line.match(/^\[([A-Z][A-Z0-9.-]{0,14})\]$/)||line.match(/^(NQ|SPX)\s+(?:(DK|My Level|Secret Sauce|Personal S\/R)\s*)?(?:levels?|lvls?)?\s*(?:below)?\s*:?\s*$/i);
  if(heading){sym=heading[1].toUpperCase();if(heading[2])mode=['DK','My Level','Secret Sauce','Personal S/R','HTF AOI','OVN AOI','RTH AOI','65m','Soft pivot','Hard pivot','IH','IL','Fib'].find(k=>k.toLowerCase()===heading[2].toLowerCase())||mode;continue;}
  if(/^Below are DK|^you can use them/i.test(line))continue;
  const zone=/AOI$/i.test(mode);
  // Preserve unambiguous thousands-grouped decimals. Whole-line index prices
  // such as 27,000 can also be recognized without treating them as two levels.
  let numbers=line.replace(/(^|[\s|;,])(\d{1,3}(?:,\d{3})+\.\d+)(?=$|[\s|;,])/g,(_,lead,value)=>lead+value.replace(/,/g,''));
  if(['NQ','SPX'].includes(sym)&&/^\d{1,3}(?:,\d{3})+$/.test(numbers)&&((mode==='DK'&&priceSymbol(Number(numbers.replace(/,/g,''))))||validMarketPrice(sym,Number(numbers.replace(/,/g,'')))))numbers=numbers.replace(/,/g,'');
  if(/^[\d.,\s|;]+$/.test(numbers)){
   if(zone){errors.push('AOI needs two distinct bounds, e.g. 7237.78 - 7272.52: '+line);continue;}
   for(const token of numbers.split(/[,;\s|]+/).filter(Boolean)){
    if(!/^\d+(?:\.\d{1,8})?$/.test(token)){errors.push('Malformed level: '+token);continue;}
    const a=Number(token);add(mode+' '+a,a,a,sym,mode);
   }continue;
  }
  const bareRange=numbers.match(/^(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)$/);
  if(bareRange){
   const a=Number(bareRange[1]),b=Number(bareRange[2]);
   if(!zone){errors.push('Use separate prices for '+mode+' levels, not a range: '+line);continue;}
   if(a===b){errors.push('AOI bounds must be different: '+line);continue;}
   add(mode+' '+Math.max(a,b)+'–'+Math.min(a,b),a,b,sym,mode);continue;
  }
  const range=line.match(/^(.*?)\s+(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)$/),single=line.match(/^(.*?)\s+(\d+(?:\.\d+)?)$/),m=range||single;
  if(!m){errors.push('Unparsed line: '+line);continue;}
  let label=m[1].trim(),k=mode,market=sym;
  const prefix=label.match(/^([A-Z][A-Z0-9.-]{0,14})\s+/);if(prefix&&(prefix[1]===sym||['NQ','SPX'].includes(prefix[1]))){market=prefix[1];label=label.slice(prefix[0].length);}
  if(/^RTH\s+AOI/i.test(label))k='RTH AOI';else if(/^OVN\s+AOI/i.test(label))k='OVN AOI';else if(/^HTF\s+AOI/i.test(label))k='HTF AOI';else if(/^65m/i.test(label))k='65m';else if(/^DK\b/i.test(label))k='DK';else if(/^IH\b/i.test(label))k='IH';else if(/^IL\b/i.test(label))k='IL';
  const a=+m[2],b=range?+m[3]:a;if(label===sym||!label)label=mode+' '+a+(a!==b?'–'+b:'');if(k==='DK'&&a!==b){errors.push('DK levels must be individual prices: '+line);continue;}add(label,a,b,market,k);
 }
 const unique=new Map();for(const r of rows)unique.set([r.symbol,r.kind,r.kind==='DK'?r.low:r.label,r.low,r.high].join('|'),r);
 return {rows:[...unique.values()],errors,warnings:[...new Set(warnings)]};
}
// Trade narration is an append-only, independently timestamped observation.
// Legacy fields.notes and existing note events are never migrated or retimed.
function makeTradeNarration(text,now,id,captureId,origin='capture',retrospective=false){
 const value=String(text??'').trim();
 if(!value)throw Error('Enter a trade note.');
 if(!Number.isFinite(now)||!id||!captureId)throw Error('Trade note timestamp or identity unavailable.');
 return {id,kind:'trade_narration',text:value,at:now,captureId,origin,retrospective:!!retrospective,source:'User-submitted note; device clock at submission, not verified market data'};
}
function tradeNarrationNotes(fields){
 return (Array.isArray(fields?.tradeNotes)?fields.tradeNotes:[]).filter(n=>n?.kind==='trade_narration'&&typeof n.id==='string'&&Number.isFinite(n.at)&&typeof n.text==='string'&&n.text.trim()).slice().sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
}
function tradeNarrationTimeline(record){
 const groups=[...(record?.planHistory||[]).map(p=>p.fields),record?.plan?.fields,record?.fields,...(record?.notes||[]).filter(n=>n.kind==='journal_details_revision').map(n=>n.fields)];
 const unique=new Map();
 for(const n of [...groups.flatMap(tradeNarrationNotes),...tradeNarrationNotes({tradeNotes:record?.notes})]){
  const key=JSON.stringify([n.id,n.at,n.text,n.captureId,n.origin,n.retrospective,n.recordIdAtNote??null]);if(unique.has(key))continue;
  const copied=n.origin==='capture'?(!record?.sourceDraftId||n.captureId!==record.sourceDraftId):n.origin==='journal_revision'?n.recordIdAtNote!==record?.id:n.origin==='saved_trade_followup'?n.captureId!==record?.id:true;
  unique.set(key,{...n,copiedFromAnotherCapture:copied});
 }
 return [...unique.values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
}
function postTradeReviewNotes(record){
 return (record?.notes||[]).filter(n=>n.kind==='post_trade_review'&&typeof n.text==='string'&&n.text.trim()&&Number.isFinite(n.at)).slice().sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id)));
}
function makePostTradeReviewNote(record,text,now,id,replayCursorAt=null,origin='replay'){
 if(!record||record.rawBroker||!record.id)throw Error('Select an existing journal record first.');
 const value=String(text??'').trim();if(!value)throw Error('Enter a review note.');
 if(!Number.isFinite(now)||!id)throw Error('Review timestamp unavailable.');
 const order=origin==='order_entry';
 const broker=record.brokerMatch?.trade,entryAt=broker?.entryAt??manualEntryAt(record)??record.fills?.entryAt??record.reportedEntryAt??null,exitAt=broker?.exitAt??manualExitAt(record)??record.fills?.exits?.at(-1)?.at??null;
 return {id,kind:'post_trade_review',text:value,at:now,reviewedAt:now,origin:order?'order_entry':'replay',replayCursorAt:!order&&Number.isFinite(replayCursorAt)?replayCursorAt:null,retrospective:true,evidencePhase:order?'follow-up observation; not original entry evidence':'post-trade hindsight',source:order?'user-authored Order Entry observation; not original entry evidence':'user-authored replay observation; not original entry evidence',tradeEntryAtAtNote:Number.isFinite(entryAt)?entryAt:null,tradeExitAtAtNote:Number.isFinite(exitAt)?exitAt:null,entryTimeBasis:broker?.entryAt!=null?'broker-linked':manualEntryAt(record)!=null?'manual unverified':entryAt!=null?'reported/unverified':'unknown',exitTimeBasis:broker?.exitAt!=null?'broker-linked':manualExitAt(record)!=null?'manual unverified':exitAt!=null?'reported/unverified':'unknown'};
}
function blindPacket(record,datasets,levels){
 const cut=record.plan?.at||record.recordedAt;
 // Manual fill timestamps are useful for replay, but never used to shift a later capture earlier.
 const entry=record.brokerMatch?.trade?.entryAt||record.fills?.entryAt||record.reportedEntryAt;const verifiedCut=entry?Math.min(cut,entry):cut;
 const candleSources=datasets.map(d=>({symbol:d.symbol,source:d.source,timeframe:d.timeframe||'1m',files:d.files,bars:d.bars.filter(b=>!b.edge&&b.time+frameSeconds(d.timeframe||'1m')<=verifiedCut/1000)}));
 return {schema:'dk-trade-lab-blind-v1',id:record.id,cutoffUtc:new Date(verifiedCut).toISOString(),cutoffBasis:record.retrospective?'historical broker or reported entry; observation recorded retrospectively':record.plan?'explicit plan snapshot (or earlier reported fill)':'journal-recorded time (or earlier reported fill)',direction:record.fields.direction,instrument:record.fields.instrument,candleSources,levels:activeLevels(levels.filter(x=>Number.isFinite(x.recordedAt)&&x.recordedAt<=verifiedCut),verifiedCut),warning:'No journal labels, subjective notes, future candles, fills, exits or P/L. Level provenance and capture-time limitations remain visible.'};
}
function relation(state,direction){
 const sign=direction==='Long'?1:direction==='Short'?-1:0;
 const compare=(value,up,down)=>!sign||![up,down].includes(value)?'unclassified':(value===up?1:-1)===sign?'aligned':'opposed';
 const regime=compare(state?.regime,'TrendBull','TrendBear'),leg=compare(state?.leg,'Up','Down');
 const type=regime==='aligned'?(leg==='aligned'?'A':leg==='opposed'?'B':null):regime==='opposed'?(leg==='aligned'?'C':leg==='opposed'?'D':null):null;
 return {regime,leg,type,source:'derived from user market-state labels; not independently verified'};
}

function labelNumber(label){if(!/^[A-Z]+$/.test(label||''))return 0;let n=0;for(const c of label)n=n*26+c.charCodeAt(0)-64;return n;}
function letterLabel(n){let out='';while(n>0){n--;out=String.fromCharCode(65+n%26)+out;n=Math.floor(n/26);}return out;}
// Only active, executed journal records advance the normal A–Z preset.
// Existing recorded labels are immutable aliases, not a high-water mark.
function dailyTradeLabel(records,day){const count=(records||[]).filter(r=>r.calendarDate===day&&r.status==='live').length;return count<26?letterLabel(count+1):'Unknown';}
function nextLabel(records,day,status){const rows=records.filter(r=>r.calendarDate===day&&r.status===status);if(status==='live'){const max=Math.max(0,...rows.map(r=>labelNumber(r.fields?.label)),rows.length);return letterLabel(max+1);}const prefix=status==='missed'?'M':status==='unfilled'?'U':'C';const max=Math.max(0,rows.length,...rows.map(r=>{const v=r.fields?.label||'';return v.startsWith(prefix)&&/^\d+$/.test(v.slice(1))?Number(v.slice(1)):0;}));return prefix+(max+1);}
function newest(events){return [...events].sort((a,b)=>a.recordedAt-b.recordedAt||a.id.localeCompare(b.id)).at(-1)||null;}
function isRemoved(recordId,events){return newest((events||[]).filter(e=>e.recordId===recordId))?.removed===true;}
function noteHeads(events,day){const rows=(events||[]).filter(e=>e.day===day),parents=new Set(rows.flatMap(e=>e.parents||[]));return rows.filter(e=>!parents.has(e.id)).sort((a,b)=>a.recordedAt-b.recordedAt||a.id.localeCompare(b.id));}
function noteVersion(events,day){return newest(noteHeads(events,day));}
function accountKey(label){const l=String(label||'').trim();if(/^topstep\s+main$/i.test(l)||/^main$/i.test(l))return 'Main';if(/^topstep\s+combine$/i.test(l)||/^combine$/i.test(l))return 'Combine';if(/^ibkr\s+0dte$/i.test(l))return 'IBKR 0DTE';return l;}
function accountLabel(key){return key==='Main'?'Topstep Main':key==='Combine'?'Topstep Combine':key;}
const builtInTradingAccounts=[{key:'Main',label:'Topstep Main',broker:'Topstep',accountType:'Futures'},{key:'Combine',label:'Topstep Combine',broker:'Topstep',accountType:'Futures'},{key:'IBKR 0DTE',label:'IBKR 0DTE',broker:'IBKR',accountType:'Options'}];
function typedTradingAccounts(events=[],imports=[]){
 const map=new Map(builtInTradingAccounts.map(a=>[a.key,{...a}]));
 for(const imp of imports){if(imp.broker!=='Topstep')continue;for(const t of imp.items||[]){const key=accountKey(t.account);if(key&&!map.has(key))map.set(key,{key,label:accountLabel(key),broker:'Topstep',accountType:'Futures'});}}
 const ordered=[...events].filter(x=>x&&typeof x.key==='string'&&x.key.trim()&&typeof x.id==='string').sort((a,b)=>(Number(a.recordedAt)||0)-(Number(b.recordedAt)||0)||a.id.localeCompare(b.id));
 for(const x of ordered){
  const key=accountKey(x.key),old=map.get(key),type=['Futures','Options'].includes(x.accountType)?x.accountType:null;
  if(!old){map.set(key,{key,label:x.label||accountLabel(key),broker:x.broker||'',accountType:type});continue;}
  // Account type changes are append-only metadata, not mutations of account identity.
  if(type)map.set(key,{...old,accountType:type});
 }
 return [...map.values()];
}
function compatibleTradingAccount(account,instrument){return !!account&&(instrument==='0DTE'?account.accountType==='Options':instrument==='Futures'?account.accountType==='Futures':false);}
function chooseTypedAccount(accounts,instrument,selected='',remembered=''){
 const eligible=accounts.filter(x=>compatibleTradingAccount(x,instrument));
 if(eligible.some(x=>x.key===selected))return selected;
 if(eligible.some(x=>x.key===remembered))return remembered;
 if(eligible.length===1)return eligible[0].key;
 return '';
}


function markerBar(bars,atMs,seconds){if(!Number.isFinite(atMs))return null;const time=atMs/1000;let l=0,h=bars.length;while(l<h){const m=(l+h)>>1;if(bars[m].time<=time)l=m+1;else h=m;}const b=bars[l-1];return b&&time<b.time+seconds?b:null;}
function tickET(t,type,frame){if(typeof t!=='number')return null;const s=etInput(t*1000);return type===0?s.slice(0,4):type===1?s.slice(0,7):type===2?s.slice(5,10):frame==='5s'?s.slice(11,19):s.slice(11,16);}
// Append-only user-reported final exit time; never an execution or price marker.
function manualEntryEvent(record){return (record?.notes||[]).filter(n=>n.kind==='manual_entry_time'&&Number.isFinite(n.at)&&(n.entryAt===null||Number.isFinite(n.entryAt))).slice().sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id))).at(-1)||null;}
function manualEntryAt(record){return manualEntryEvent(record)?.entryAt??null;}
function validateManualEntry(record,entryAt,now=Date.now()){if(record?.status!=='live')return 'Entry time is for executed trades only.';if(!Number.isFinite(entryAt)||entryAt>now)return 'Choose a valid entry time that is not in the future.';if(etDate(entryAt)!==record.calendarDate)return 'Choose an entry on the journal date (ET).';const exit=record.brokerMatch?.trade?.exitAt??manualExitAt(record)??record.fills?.exits?.at(-1)?.at;if(Number.isFinite(exit)&&entryAt>exit)return 'Entry cannot follow the recorded exit.';return null;}
function manualExitEvent(record){return (record?.notes||[]).filter(n=>n.kind==='manual_exit_time'&&Number.isFinite(n.at)&&(n.exitAt===null||Number.isFinite(n.exitAt))).slice().sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id))).at(-1)||null;}
function manualExitAt(record){return manualExitEvent(record)?.exitAt??null;}
function validateManualExit(record,exitAt,now=Date.now()){if(record?.status!=='live')return 'Exit time is for executed trades only.';if(!Number.isFinite(exitAt)||exitAt>now)return 'Choose a valid exit time that is not in the future.';const entry=record.brokerMatch?.trade?.entryAt??manualEntryAt(record)??record.fills?.entryAt??record.reportedEntryAt;if(Number.isFinite(entry)&&exitAt<entry)return 'Exit cannot precede the recorded entry.';return null;}
// SPX observations are multi-select; accept historical scalar records unchanged.
function spxSelections(fields){const raw=Array.isArray(fields?.spxSelections)?fields.spxSelections:Array.isArray(fields?.spx)?fields.spx:typeof fields?.spx==='string'?fields.spx.split(' · '):[];return [...new Set(raw.filter(v=>typeof v==='string').map(v=>v.trim()).filter(Boolean))];}
function toggleSpxSelection(values,value){const selected=spxSelections({spxSelections:values});if(selected.includes(value))return selected.filter(v=>v!==value);if(value==='Unavailable')return [value];const other=value==='Analogous S/R - anticipated'?'Analogous S/R - responding':value==='Analogous S/R - responding'?'Analogous S/R - anticipated':null;return [...selected.filter(v=>v!=='Unavailable'&&v!==other),value];}
function spxSummary(fields){return spxSelections(fields).join(' · ');}
// Manually selected range instruments are authoritative; do not infer ticker from price.
function parseRangePrice(value){
 const raw=String(value??'').trim().replace(/[\u00a0\u202f]/g,' ');
 if(!raw)return null;
 let normalized=raw;
 if(/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw))normalized=raw.replace(/,/g,'');
 else if(/^\d{1,3}(?: \d{3})+(?:\.\d+)?$/.test(raw))normalized=raw.replace(/ /g,'');
 else if(/^\d+,\d{1,2}$/.test(raw))normalized=raw.replace(',','.');
 else if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))return NaN;
 const price=Number(normalized);return Number.isFinite(price)&&price>0?price:NaN;
}
function validateRelevantRange(fields){
 const upper=parseRangePrice(fields?.rangeUpper),lower=parseRangePrice(fields?.rangeLower);
 if(upper===null&&lower===null)return {ok:true,range:null};
 if(upper===null)return {ok:false,field:'rangeUpper',message:'Upper Bound (UB) is missing.'};
 if(lower===null)return {ok:false,field:'rangeLower',message:'Lower Bound (LB) is missing.'};
 if(!Number.isFinite(upper))return {ok:false,field:'rangeUpper',message:'Upper Bound (UB) must be a positive price (e.g. 28,500.25).'};
 if(!Number.isFinite(lower))return {ok:false,field:'rangeLower',message:'Lower Bound (LB) must be a positive price (e.g. 28,450.00).'};
 if(upper===lower)return {ok:false,field:'rangeUpper',message:'Upper Bound (UB) and Lower Bound (LB) cannot be equal.'};
 const symbol=underlyingSymbol(fields?.rangeSymbol||'NQ');
 if(!symbol)return {ok:false,field:'rangeSymbol',message:'Select a valid instrument for the range.'};
 return {ok:true,swapped:upper<lower,range:{symbol,upper:Math.max(upper,lower),lower:Math.min(upper,lower)}};
}
function normalizeRelevantRange(fields){const result=validateRelevantRange(fields);if(!result.ok||!result.range)return {...fields};const {symbol,upper,lower}=result.range;return {...fields,rangeSymbol:symbol,rangeUpper:String(upper),rangeLower:String(lower)};}
// Latest same-day user-entered range; never use retrospective edits to set live defaults.
function dailyRangePreference(day,stored,records=[]){
 const candidates=[];
 if(stored?.day===day&&Number.isFinite(stored.at)&&validateRelevantRange(stored.fields).ok)candidates.push(stored);
 for(const r of records){if(r.calendarDate!==day||r.retrospective||!Number.isFinite(r.recordedAt)||!r.fields||!Object.hasOwn(r.fields,'rangeUpper')||!Object.hasOwn(r.fields,'rangeLower'))continue;const v=validateRelevantRange(r.fields);if(v.ok)candidates.push({day,at:r.recordedAt,fields:r.fields});}
 const latest=candidates.sort((a,b)=>b.at-a.at)[0];if(!latest)return {rangeSymbol:'NQ',rangeUpper:'',rangeLower:''};
 const range=validateRelevantRange(latest.fields).range;return range?{rangeSymbol:range.symbol,rangeUpper:String(range.upper),rangeLower:String(range.lower)}:{rangeSymbol:underlyingSymbol(latest.fields.rangeSymbol)||'NQ',rangeUpper:'',rangeLower:''};
}
// User-selected pattern presets are editable shortcuts, not verified chart signals.
const tradePatterns=['C. Shoulder','Bull Flag','Bear Flag','Anticipatory 2B','Confirmed 2B','Xenith Structure','Anomaly Doji'];
function patternAllowedForDirection(pattern,direction){
 return !(direction==='Long'&&pattern==='Bear Flag'||direction==='Short'&&pattern==='Bull Flag');
}
function patternPreset(pattern,direction){
 if(pattern==='C. Shoulder')return {thesis:'Leg reversal',...(direction==='Short'?{location:'IH'}:direction==='Long'?{location:'IL'}:{})};
 if(pattern==='Bull Flag')return {thesis:'Range rotation'};
 if(pattern==='Bear Flag')return {thesis:'Range rotation'};
 if(pattern==='Anticipatory 2B')return {entryBasis:'Anticipatory entry'};
 if(pattern==='Confirmed 2B')return {thesis:'Leg reversal',entryBasis:'Qualified retest'};
 if(pattern==='2B')return {thesis:'Leg reversal'};
 return {};
}
const patternManagedFields=['entryBasis','thesis','effort','effortScope','location','invalidation'];
function patternAutoValues(fields){
 const values=fields?.patternAutoFields;
 if(!values||typeof values!=='object'||Array.isArray(values))return {};
 return Object.fromEntries(patternManagedFields.filter(k=>Object.hasOwn(values,k)&&fields[k]===values[k]).map(k=>[k,values[k]]));
}
function patternSelectionChange(fields,nextPattern){
 const defaults=patternPreset(nextPattern,fields?.direction),previous=patternAutoValues(fields),values={};
 for(const name of Object.keys(previous))if(!Object.hasOwn(defaults,name))values[name]='';
 return {values:{...values,...defaults},autoFields:defaults};
}
function patternDirectionChange(fields,nextDirection){
 if(fields?.direction===nextDirection)return {values:{},autoFields:patternAutoValues(fields)};
 if(!patternAllowedForDirection(fields?.pattern,nextDirection)){
  const change=patternSelectionChange(fields,'');
  return {values:{...change.values,pattern:''},autoFields:change.autoFields};
 }
 const patch=patternDirectionPatch(fields,nextDirection);
 return {values:patch,autoFields:{...patternAutoValues(fields),...patch}};
}
function patternDirectionPatch(fields,nextDirection){
 if(fields?.pattern!=='C. Shoulder'||fields.direction===nextDirection)return {};
 const before=patternPreset(fields.pattern,fields.direction),after=patternPreset(fields.pattern,nextDirection),patch={},auto=patternAutoValues(fields);
 for(const name of ['effort','location'])if(Object.hasOwn(after,name)&&(Object.hasOwn(before,name)?Object.hasOwn(auto,name):!fields[name]))patch[name]=after[name];
 return patch;
}
// Trade-aware data requirements. Cash and non-cash index series are never interchangeable.
function spxSessionAt(ms){if(!Number.isFinite(ms))return null;const day=etDate(ms),weekday=new Date(day+'T12:00:00Z').getUTCDay(),p=etParts(ms),minute=Number(p.hour)*60+Number(p.minute);return weekday>0&&weekday<6&&minute>=570&&minute<960?'cash':'noncash';}
function spxSourceSession(d){if(d?.symbol!=='SPX')return null;const source=String(d.source||'').toUpperCase();if(source==='SP:SPX'||d.sourceClass==='cash')return 'cash';if(d.sourceClass==='cfd'||d.sourceClass==='noncash'||source==='SPCFD:SPX'||/^[A-Z0-9]+:(?:SPX500USD|SPXUSD|US500|SP500|SPX500)$/.test(source))return 'noncash';return null;}
function tradeDataWindow(r){const t=r?.brokerMatch?.trade,entry=t?.entryAt??manualEntryAt(r)??r?.fills?.entryAt??r?.reportedEntryAt??r?.recordedAt;if(!Number.isFinite(entry))return null;const verifiedExit=t?.exitAt??r?.fills?.exits?.at(-1)?.at,reportedExit=manualExitAt(r),last=[verifiedExit,reportedExit].find(x=>Number.isFinite(x)&&x>=entry)??entry,from=Math.floor(entry/60000)*60,to=Math.max(from+60,Math.floor(last/60000)*60+60);return {entry,last,from,to,entryBasis:t?(t.uncertainStart||t.unresolved?'broker fill window; start unverified':'broker execution'):r?.fills||r?.reportedEntryAt?'user-reported entry':'journal time; entry unverified',exitKnown:Number.isFinite(t?.exitAt)&&!t?.uncertainStart&&!t?.unresolved,exitBasis:Number.isFinite(verifiedExit)?'recorded exit':Number.isFinite(reportedExit)?'manual exit hint':'exit unavailable'};}
function spxWindows(from,to){const groups={cash:[],noncash:[]};for(let at=from;at<to;){const day=etDate(at*1000),next=new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10),dayEnd=fromET(next+'T00:00:00')/1000,start=fromET(day+'T09:30:00')/1000,end=fromET(day+'T16:00:00')/1000,kind=spxSessionAt(at*1000),weekday=new Date(day+'T12:00:00Z').getUTCDay(),boundary=kind==='cash'?end:weekday>0&&weekday<6&&at<start?start:dayEnd,stop=Math.min(to,boundary);if(stop<=at)throw Error('Invalid session boundary');const list=groups[kind],prev=list.at(-1);if(prev?.to===at)prev.to=stop;else list.push({from:at,to:stop});at=stop;}return groups;}
function tradeDataRequirements(r){const w=tradeDataWindow(r);if(!w)return [];const layout=tradeLayout(r),t=r?.brokerMatch?.trade;if(layout.mode==='futures'&&t?.contract&&!/^(?:MNQ|NQ)(?:[FGHJKMNQUVXZ]|[12]!|$)/i.test(t.contract))return [{key:'UNKNOWN_FUTURES',symbol:null,label:'Unsupported futures contract: '+t.contract,windows:[],reason:'Contract is outside the NQ replay layout'}];const symbols=[...new Set(layout.panes.map(p=>p[1]))],out=[];
 for(const symbol of symbols){if(!symbol||symbol==='OPT:UNKNOWN'){if(!out.some(x=>x.key==='OPT:UNKNOWN'))out.push({key:'OPT:UNKNOWN',symbol:null,label:'Exact option contract needed',windows:[],reason:'Link broker execution or record strike, expiry and call/put'});continue;}
 if(symbol==='SPX'){const groups=spxWindows(w.from,w.to);for(const kind of ['cash','noncash'])if(groups[kind].length)out.push({key:'SPX:'+kind,symbol,session:kind,label:kind==='cash'?'SPX cash (SP:SPX)':'SPX500USD / SPX CFD',windows:groups[kind]});}
 else out.push({key:symbol,symbol,session:null,label:optionLabel(symbol),windows:[{from:w.from,to:w.to}]});
 }return out;}
function lowerCandleIndex(bars,time){let lo=0,hi=bars.length;while(lo<hi){const mid=(lo+hi)>>1;if(bars[mid].time<time)lo=mid+1;else hi=mid;}return lo;}
function datasetWindowCoverage(d,windows){const frame=d.timeframe||'1m',bars=d.bars||[];if(frame!=='1m'&&frame!=='5s')return 0;let count=0;for(const w of windows){const slice=bars.slice(lowerCandleIndex(bars,w.from),lowerCandleIndex(bars,w.to));count+=replayBars({...d,bars:slice},'1m',w.to).filter(b=>b.time>=w.from&&b.time+60<=w.to).length;}return count;}
function requirementCoverage(datasets,req){const expected=(req.windows||[]).reduce((n,w)=>n+(w.to-w.from)/60,0);if(!req.symbol||!expected)return {state:'unknown',covered:0,expected,source:null,datasetId:null};const candidates=(datasets||[]).filter(d=>d.symbol===req.symbol&&(!req.session||spxSourceSession(d)===req.session)&&['1m','5s'].includes(d.timeframe||'1m')).map(d=>({d,covered:datasetWindowCoverage(d,req.windows)})).sort((a,b)=>b.covered-a.covered||Number((b.d.timeframe||'1m')==='1m')-Number((a.d.timeframe||'1m')==='1m'));const best=candidates[0],covered=best?.covered||0;return {state:covered===expected?'complete':covered?'partial':'missing',covered,expected,source:covered?best.d.source:null,datasetId:covered?best.d.id:null,timeframe:covered?best.d.timeframe||'1m':null};}
function csvImportKind(raw){const header=(csvRows(String(raw||'').replace(/^\uFEFF/,''))[0]||[]).map(x=>x.trim().toLowerCase());const has=(...names)=>names.every(n=>header.includes(n));if(has('id','contractname','enteredat','exitedat','entryprice','exitprice'))return 'Topstep';if(has('clientaccountid','symbol','buy/sell','date/time','price','quantity'))return 'IBKR';if(has('open','high','low','close')&&header.some(k=>['time','timestamp','datetime','date'].includes(k)))return 'candles';return 'unknown';}
function mergeImportCandles(old,added){
 const map=new Map(old.map(b=>[b.time,b]));let newRows=0,duplicateRows=0,edgeConfirmed=0,conflictRows=0;const conflicts=[],newTimes=[];
 for(const b of added){
  const a=map.get(b.time);
  if(!a){map.set(b.time,b);newRows++;newTimes.push(b.time);continue;}
  if(!sameBar(a,b)){conflictRows++;if(conflicts.length<20)conflicts.push({time:b.time,reason:'OHLCV conflict at '+new Date(b.time*1000).toISOString()+'; original retained'});continue;}
  if(a.edge&&!b.edge){map.set(b.time,{...a,edge:false});edgeConfirmed++;newTimes.push(b.time);}else duplicateRows++;
 }
 return {bars:[...map.values()].sort((a,b)=>a.time-b.time),newRows,duplicateRows,edgeConfirmed,conflictRows,conflicts,newTimes};
}
// Non-resetting five-second checkpoint: continuous typing cannot postpone the save.
function createTextSaveBuffer(save,{delay=5000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 let dirty=false,timer=null;
 function stop(){if(timer!==null){clearTimer(timer);timer=null;}}
 function arm(){if(dirty&&timer===null)timer=setTimer(()=>{timer=null;flush();},delay);}
 function mark(){dirty=true;arm();}
 function cancel(){stop();dirty=false;}
 function flush(){stop();if(!dirty)return true;let ok=false;try{ok=save()!==false;}catch(e){console.warn('Buffered text save failed',e);}if(ok)cancel();else{dirty=true;arm();}return ok;}
 return {mark,flush,cancel,pending:()=>dirty};
}
// A draft checkpoint's market observation is not a verified entry observation.
function draftSavedMarket(value,live=null){
 const v=value||{},choice=v.restoredDraftContext?.selected;
 if(choice&&typeof choice.source==='string')return structuredClone(choice);
 if(v.retro?.enabled){
  const r=v.fields?.retrospectiveMarketState;
  if(r?.retrospective===true&&r.state&&Object.keys(r.state).length)return {source:r.captureMethod==='current_state_at_open'?'past_open_state':r.captureMethod==='custom_state_from_current'?'past_custom_state':r.captureMethod==='current_state_copied_unconfirmed'?'past_unconfirmed_copy':'retrospective_recollection',market:{at:Number.isFinite(r.recordedAt)?r.recordedAt:null,state:structuredClone(r.state)}};
  if(live?.state&&Number.isFinite(live.at))return {source:'saved_live_state',market:structuredClone(live)};
  return structuredClone(v.lastSavedMarket||{source:'unknown',market:null});
 }
 if(v.plan?.market?.state&&Number.isFinite(v.plan.market.at))return {source:'frozen_plan',market:structuredClone(v.plan.market)};
 if(live?.state&&Number.isFinite(live.at))return {source:'saved_live_state',market:structuredClone(live)};
 return structuredClone(v.lastSavedMarket||{source:'unknown',market:null});
}
function savedMarketSignature(value){
 const v=value||{};return JSON.stringify({source:v.source||'unknown',state:v.market?.state||null,...(v.source==='saved_live_state'?{}:{at:v.market?.at??null})});
}
function restoredDraftMarket(checkpoint,states=[],restoredAt=Date.now()){
 const x=checkpoint||{},v=x.draft||{};
 let original=x.savedMarket||v.lastSavedMarket||v.restoredDraftContext?.selected||null;
 if(!original){
  const known=draftSavedMarket(v);
  if(known.market?.state)original=known;
  else if(Number.isFinite(x.savedAt)){
   const dayStates=states.filter(s=>Number.isFinite(s.at)&&s.at<=x.savedAt&&etDate(s.at)===etDate(x.savedAt));
   // New merged recorder data is device-specific, not proof of this draft's state.
   const eligible=dayStates.some(s=>s.recordingVersion===1)?[]:dayStates.filter(s=>s.state&&typeof s.state==='object');
   const at=eligible.reduce((max,s)=>Math.max(max,s.at),-Infinity),latest=eligible.filter(s=>s.at===at);
   if(latest.length&&latest.every(s=>JSON.stringify(s.state)===JSON.stringify(latest[0].state)))original={source:'reconstructed_state_log',market:{at,state:structuredClone(latest[0].state)},stateEventId:latest[0].id||null};
  }
 }
 original=structuredClone(original||{source:'unknown',market:null});
 if(!original.market?.state)original={...original,market:null};
 return {schema:'dk-restored-draft-context-v1',checkpointId:x.id||null,checkpointAt:Number.isFinite(x.savedAt)?x.savedAt:null,restoredAt,original,selected:structuredClone(original),selection:'saved'};
}
// Loading a saved capture is template copying, not a journal-record operation.
// Clone the editable setup, not the historical observation or its outcome.
// Keep legacy setup selections where supported; never inherit journal text.
function nextCloneLabel(records,day,status='live'){
 const rows=(records||[]).filter(r=>r.calendarDate===day&&r.status===status);
 const labelFor=r=>{
  const labels=[r.fields?.label,...(r.notes||[]).filter(n=>n.kind==='journal_details_revision').map(n=>n.fields?.label)];
  if(status==='live')return labels.reduce((best,v)=>labelNumber(v)>labelNumber(best)?v:best,'');
  const prefix=status==='missed'?'M':status==='unfilled'?'U':'C';
  const rank=v=>typeof v==='string'&&v.startsWith(prefix)&&/^\d+$/.test(v.slice(1))?Number(v.slice(1)):0;
  return labels.reduce((best,v)=>rank(v)>rank(best)?v:best,'');
 };
 return nextLabel(rows.map(r=>({...r,fields:{label:labelFor(r)}})),day,status);
}
function cloneTradeDraft(record,fields,{handoffId,returnCheckpointId=null,label,now=Date.now(),revisionId=null}={}){
 if(!record?.id||record.rawBroker||!handoffId||!label||!Number.isFinite(now))throw Error('Cannot clone this trade.');
 const keys=['direction','instrument','account','thesis','expectedMove','location','observedEffortSide','observedEffortSideSource','effortAttempt','effortStatus','approachQuality','entryBasis','spx','spxSelections','pattern','patternAutoFields','confluence','gexWallSymbol','gexWallPrice','paReferences','rangeSymbol','rangeUpper','rangeLower','tradePlanSymbol','plannedStrike','plannedEntry','plannedPremiumEntry','plannedLossPct','stressLossMultiple','stressedStopPct','maxLossUsd','tradeQuantity','lottoMode','lottoPreviousStressPct','confluenceIndex','recommendedQuantity','plannedTradeQuantity','plannedStressLossUsd','extraRiskForNextQuantityUsd','structuralInvalidationPrice','executionStopPoints','invalidationBasis','tp1','tp2','reference','effort','effortScope','room','invalidation','family','regimeIntent5m','legIntent1m','environment','control','decisionDefinitionsVersion','legacyDecisionDefinitionsVersion'];
 const input=fields||record.fields||{},copy={};
 for(const key of keys)if(Object.hasOwn(input,key))copy[key]=structuredClone(input[key]);
 copy.label=label;
 return {handoffId,fields:copy,labelManual:false,rangeExplicit:true,rangeInherited:false,rangeDay:etDate(now),cloneSession:{id:handoffId,sourceRecordId:record.id,sourceRevisionId:revisionId,sourceLabel:input.label||record.fields?.label||'Unknown',startedAt:now,returnCheckpointId}};
}
function restoreDraftTemplate(checkpoint,context,handoffId,returnCheckpointId,now=Date.now()){
 const source=checkpoint?.draft||{},fields=structuredClone(source.fields||{}),retro=source.retro;
 // No record IDs, revision parents, broker links, frozen order, or pending save
 // identifiers can be inherited. User-entered times remain editable and unverified.
 const value={fields,handoffId,restoredFrom:checkpoint.id,restoredDraftContext:structuredClone(context),restoreSession:{sourceLabel:fields.label||'Unnamed draft',savedAt:checkpoint.savedAt,returnCheckpointId:returnCheckpointId||null},rangeExplicit:true,rangeInherited:false,rangeDay:etDate(now),labelManual:!!fields.label};
 if(retro?.enabled&&typeof retro.time==='string'&&retro.time)value.retro={enabled:true,time:retro.time,tradeId:'',...(typeof retro.exitTime==='string'&&retro.exitTime?{exitTime:retro.exitTime}:{})};
 return value;
}
function draftMarketSourceText(source){
 return ({saved_live_state:'Market State saved with draft',frozen_plan:'Original frozen Market State',reconstructed_state_log:'Reconstructed from last same-day state log',retrospective_recollection:'Previously recalled entry state',past_open_state:'Current state copied when past trade was opened (historical applicability unverified)',past_custom_state:'Customized current-state copy for past trade',past_unconfirmed_copy:'Retrospective current-state copy (revised entry time unconfirmed)',user_edited:'User-edited historical state',current_copy:'Current state copied after restoration',unknown:'Historical Market State unavailable'})[source]||'Saved draft context';
}
function pastTradeTimes(entryText,exitText,now=Date.now()){
 const parse=(value,label)=>{try{const at=fromET(value);if(!Number.isFinite(at)||etInput(at).slice(0,value.length)!==value||at>now)throw Error();return at;}catch{throw Error('Enter a valid '+label+' date/time (ET), not in the future.');}};
 if(!entryText)throw Error('Enter the past trade entry time.');
 const entryAt=parse(entryText,'entry'),exitAt=exitText?parse(exitText,'exit'):null;
 if(exitAt!==null&&exitAt<entryAt)throw Error('Exit cannot precede entry.');
 return {entryAt,exitAt};
}
// Replacement datasets remain immutable raw sources. Only their complete
// selected-day revision is projected onto canonical source IDs for consumers.
function candleDatasetId(symbol,source,frame='1m'){return symbol+'|'+source+(frame==='1m'?'':'|'+frame);}
function candleReplacementMeta(d){
 const frame=d.timeframe||'1m',base=candleDatasetId(d.symbol,d.source,frame);
 if(d.id===base)return null;
 if(!d.id.startsWith(base+'|replace:')||!/^[a-zA-Z0-9-]{8,100}$/.test(d.id.slice(base.length+9)))throw Error('Invalid candle replacement identity');
 const f=d.files?.[0],m=f?.replacement,suffix=frame==='1m'?'':'|'+frame;
 if(d.files?.length!==1||!m||typeof m.target!=='string'||!m.target.startsWith(d.symbol+'|')||m.target.includes('|replace:')||!m.target.endsWith(suffix)||m.target.length<=d.symbol.length+1+suffix.length||!/^\d{4}-\d{2}-\d{2}$/.test(m.day)||!Number.isSafeInteger(m.at)||m.at<=0||!Number.isSafeInteger(f.rows)||f.rows<2||f.rows>20000||!Number.isSafeInteger(f.first)||!Number.isSafeInteger(f.last)||f.last<f.first||etDate(f.first*1000)!==m.day||etDate(f.last*1000)!==m.day||!Array.isArray(d.bars)||d.bars.length>f.rows||d.bars.some(b=>b.time<f.first||b.time>f.last||etDate(b.time*1000)!==m.day))throw Error('Invalid candle replacement manifest');
 return {...m,base,file:f};
}
function effectiveCandleDatasets(raw){
 const active=new Map(),revisions=[];
 for(const d of raw||[]){
  const m=candleReplacementMeta(d);
  if(!m){active.set(d.id,d);continue;}
  if(d.bars.length===m.file.rows&&d.bars[0]?.time===m.file.first&&d.bars.at(-1)?.time===m.file.last&&d.bars.some(b=>!b.edge))revisions.push({d,m});
 }
 // A partial cloud transfer never suppresses the previous complete source.
 if(!revisions.length)return [...active.values()];
 const aliases=new Map(),bounds=new Map();
 const dayBounds=day=>{if(!bounds.has(day)){const next=new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);bounds.set(day,[fromET(day+'T00:00:00')/1000,fromET(next+'T00:00:00')/1000]);}return bounds.get(day);};
 function withoutDay(d,day){
  const [start,end]=dayBounds(day);
  const bars=d.bars.filter(b=>b.time<start||b.time>=end),files=[];
  for(const f of d.files||[]){
   if(f.last<start||f.first>=end){files.push(f);continue;}
   if(f.first<start)files.push({...f,last:start-1});
   if(f.last>=end)files.push({...f,first:end});
  }
  return {...d,bars,files};
 }
 revisions.sort((a,b)=>a.m.at-b.m.at||a.d.id.localeCompare(b.d.id));
 for(const {d,m} of revisions){
  if(!aliases.has(m.day))aliases.set(m.day,new Map());const links=aliases.get(m.day);
  const affected=new Set([m.target,m.base,links.get(m.target),links.get(m.base)].filter(Boolean));
  // Competing replacements and chains converge deterministically across devices.
  for(const [k,v] of links)if(affected.has(v)||affected.has(k)){affected.add(k);affected.add(v);}
  for(const id of affected){if(active.has(id))active.set(id,withoutDay(active.get(id),m.day));links.set(id,m.base);}
  const previous=active.get(m.base),bars=[...(previous?.bars||[]),...d.bars].sort((a,b)=>a.time-b.time);
  active.set(m.base,{...d,id:m.base,bars,files:[...(previous?.files||[]),m.file]});
 }
 return [...active.values()].filter(d=>d.bars.length);
}

const api={candleDatasetId,candleReplacementMeta,effectiveCandleDatasets,restoreDraftTemplate,cloneTradeDraft,nextCloneLabel,draftSavedMarket,savedMarketSignature,restoredDraftMarket,draftMarketSourceText,pastTradeTimes,createTextSaveBuffer,mergeImportCandles,spxSessionAt,spxSourceSession,tradeDataWindow,tradeDataRequirements,datasetWindowCoverage,requirementCoverage,csvImportKind,lowerCandleIndex,tradePatterns,patternAllowedForDirection,patternPreset,patternManagedFields,patternAutoValues,patternSelectionChange,patternDirectionChange,patternDirectionPatch,dailyRangePreference,parseRangePrice,validateRelevantRange,normalizeRelevantRange,spxSelections,toggleSpxSelection,spxSummary,manualEntryEvent,manualEntryAt,validateManualEntry,manualExitEvent,manualExitAt,validateManualExit,markerBar,tickET,priceSymbol,underlyingSymbol,optionKey,optionFromKey,optionFromText,optionLabel,validMarketSymbol,validMarketPrice,optionForRecord,tradeLayout,executionPoints,letterLabel,dailyTradeLabel,nextLabel,isRemoved,noteHeads,noteVersion,accountKey,accountLabel,typedTradingAccounts,compatibleTradingAccount,chooseTypedAccount,frameSeconds,replayBars,replayStep,developingBar,preEntryCursor,relation,etDate,etInput,fromET,timestamp,csvRows,parseCandles,sameBar,mergeBars,bucket,aggregate,activeLevels,parseLevels,postTradeReviewNotes,makePostTradeReviewNote,makeTradeNarration,tradeNarrationNotes,tradeNarrationTimeline,blindPacket};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKTradeLabCore=api;
})(typeof globalThis!=='undefined'?globalThis:this);
