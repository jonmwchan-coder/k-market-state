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
function tradeLayout(r){const t=r?.brokerMatch?.trade,f=r?.plan?.fields||r?.fields||{};if(!['0DTE','Options'].includes(t?.instrument||f.instrument))return {mode:'futures',panes:[['main','NQ','1m'],['spx','SPX','1m'],['context','NQ','5m']]};const option=optionForRecord(r),premium=optionKey(option)||'OPT:UNKNOWN',root=option?.underlying||null;return {mode:'option',option,panes:[['main',premium,'1m'],['spx',root==='QQQ'?'NQ':['SPXW','SPX'].includes(root)?'SPX':root,'1m'],['context',root==='QQQ'?'SPX':['SPXW','SPX'].includes(root)?'NQ':root,['QQQ','SPX','SPXW'].includes(root)?'1m':'5m']]};}
function executionPoints(r,symbol){const t=r?.brokerMatch?.trade,f=r?.fills,dir=t?.direction||r?.fields?.direction,o=optionForRecord(r),isOption=['0DTE','Options'].includes(t?.instrument||r?.fields?.instrument);if(isOption){if(!o||!t||t.unresolved||!t.fills?.length)return [];const key=optionKey(o),context=['QQQ','SPX','SPXW'].includes(o.underlying)?['NQ','SPX']:[o.underlying];if(symbol!==key&&!context.includes(symbol))return [];const open=t.fills[0].side;return t.fills.map(x=>{const entry=x.side===open;return {at:x.at,price:symbol===key?x.price:null,entry,qty:Math.abs(x.quantity),up:symbol===key?x.side==='BUY':entry?dir==='Long':dir!=='Long',label:(entry?'Entry':'Exit')+' '+Math.abs(x.quantity)+(symbol===key?'':' · time'),uncertain:!!t.uncertainStart};});}if(symbol!=='NQ'||t&&!/^(MNQ|NQ)/i.test(t.contract||'')||!t&&!f)return [];const long=dir==='Long',at=t?.entryAt??f?.entryAt,price=t?.entryPrice??f?.entryPrice,exits=t?(t.exitAt?[{at:t.exitAt,price:t.exitPrice,qty:t.quantity}]:[]):f.exits||[];return [{at,price,entry:true,up:long,label:'Entry'},...exits.map(x=>{const result=(x.price-price)*(long?1:-1);return {at:x.at,price:x.price,entry:false,up:!long,qty:x.qty,label:!Number.isFinite(result)||result===0?'Exit':result>0?'TP':'Stop'};})];}
function parseLevels(text,symbol,kind){
 const rows=[],errors=[],warnings=[];let sym=underlyingSymbol(symbol),mode=kind;if(!sym)return {rows,errors:['Choose a valid ticker.'],warnings};
 function add(label,a,b,market,k){if(!Number.isFinite(a)||!Number.isFinite(b)||a<=0||b<=0){errors.push('Invalid price: '+label);return;}
  const indices=['NQ','SPX'].includes(market),sa=indices?priceSymbol(a):underlyingSymbol(market),sb=indices?priceSymbol(b):sa;if(!sa||!sb||sa!==sb){errors.push('Unrecognized or mixed instrument price: '+label+' '+a+'-'+b);return;}
  if(market!==sa)warnings.push('Price-based instrument: '+label+' → '+sa+' (rather than '+market+')');
  rows.push({symbol:sa,kind:k,label:k==='DK'?'DK '+Number(a):label,low:Math.min(a,b),high:Math.max(a,b)});
 }
 for(const raw of String(text).replace(/^\uFEFF/,'').split(/\r?\n/)){
  const line=raw.trim();if(!line)continue;
  const heading=line.match(/^([A-Z][A-Z0-9.-]{0,14})\s+(?:(DK|My Level|Secret Sauce|Personal S\/R)\s*)?(?:levels?|lvls?)\s*(?:below)?\s*:?\s*$/i)||line.match(/^([A-Z][A-Z0-9.-]{0,14})\s*:\s*$/)||line.match(/^\[([A-Z][A-Z0-9.-]{0,14})\]$/)||line.match(/^(NQ|SPX)\s+(?:(DK|My Level|Secret Sauce|Personal S\/R)\s*)?(?:levels?|lvls?)?\s*(?:below)?\s*:?\s*$/i);
  if(heading){sym=heading[1].toUpperCase();if(heading[2])mode=['DK','My Level','Secret Sauce','Personal S/R'].find(k=>k.toLowerCase()===heading[2].toLowerCase())||mode;continue;}
  if(/^Below are DK|^you can use them/i.test(line))continue;
  if(['DK','My Level','Secret Sauce','Personal S/R'].includes(mode)&&/^[\d.,\s|]+$/.test(line)){
   for(const token of line.split(/[,\s|]+/).filter(Boolean)){
    if(!/^\d+(?:\.\d{1,8})?$/.test(token)){errors.push('Malformed level: '+token);continue;}
    const a=Number(token);add(mode+' '+a,a,a,sym,mode);
   }continue;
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
function nextLabel(records,day,status){const rows=records.filter(r=>r.calendarDate===day&&r.status===status);if(status==='live'){const max=Math.max(0,...rows.map(r=>labelNumber(r.fields?.label)),rows.length);return letterLabel(max+1);}const prefix=status==='missed'?'M':status==='unfilled'?'U':'C';const max=Math.max(0,rows.length,...rows.map(r=>{const v=r.fields?.label||'';return v.startsWith(prefix)&&/^\d+$/.test(v.slice(1))?Number(v.slice(1)):0;}));return prefix+(max+1);}
function newest(events){return [...events].sort((a,b)=>a.recordedAt-b.recordedAt||a.id.localeCompare(b.id)).at(-1)||null;}
function isRemoved(recordId,events){return newest((events||[]).filter(e=>e.recordId===recordId))?.removed===true;}
function noteHeads(events,day){const rows=(events||[]).filter(e=>e.day===day),parents=new Set(rows.flatMap(e=>e.parents||[]));return rows.filter(e=>!parents.has(e.id)).sort((a,b)=>a.recordedAt-b.recordedAt||a.id.localeCompare(b.id));}
function noteVersion(events,day){return newest(noteHeads(events,day));}
function accountKey(label){const l=String(label||'').trim();if(/^topstep\s+main$/i.test(l)||/^main$/i.test(l))return 'Main';if(/^topstep\s+combine$/i.test(l)||/^combine$/i.test(l))return 'Combine';if(/^ibkr\s+0dte$/i.test(l))return 'IBKR 0DTE';return l;}
function accountLabel(key){return key==='Main'?'Topstep Main':key==='Combine'?'Topstep Combine':key;}

function markerBar(bars,atMs,seconds){if(!Number.isFinite(atMs))return null;const time=atMs/1000;let l=0,h=bars.length;while(l<h){const m=(l+h)>>1;if(bars[m].time<=time)l=m+1;else h=m;}const b=bars[l-1];return b&&time<b.time+seconds?b:null;}
function tickET(t,type,frame){if(typeof t!=='number')return null;const s=etInput(t*1000);return type===0?s.slice(0,4):type===1?s.slice(0,7):type===2?s.slice(5,10):frame==='5s'?s.slice(11,19):s.slice(11,16);}
// Append-only user-reported final exit time; never an execution or price marker.
function manualExitEvent(record){return (record?.notes||[]).filter(n=>n.kind==='manual_exit_time'&&Number.isFinite(n.at)&&(n.exitAt===null||Number.isFinite(n.exitAt))).slice().sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id))).at(-1)||null;}
function manualExitAt(record){return manualExitEvent(record)?.exitAt??null;}
function validateManualExit(record,exitAt,now=Date.now()){if(record?.status!=='live')return 'Exit time is for executed trades only.';if(!Number.isFinite(exitAt)||exitAt>now)return 'Choose a valid exit time that is not in the future.';const entry=record.brokerMatch?.trade?.entryAt??record.fills?.entryAt??record.reportedEntryAt;if(Number.isFinite(entry)&&exitAt<entry)return 'Exit cannot precede the recorded entry.';return null;}
// SPX observations are multi-select; accept historical scalar records unchanged.
function spxSelections(fields){const raw=Array.isArray(fields?.spxSelections)?fields.spxSelections:Array.isArray(fields?.spx)?fields.spx:typeof fields?.spx==='string'?fields.spx.split(' · '):[];return [...new Set(raw.filter(v=>typeof v==='string').map(v=>v.trim()).filter(Boolean))];}
function toggleSpxSelection(values,value){const selected=spxSelections({spxSelections:values});if(selected.includes(value))return selected.filter(v=>v!==value);if(value==='Unavailable')return [value];return [...selected.filter(v=>v!=='Unavailable'),value];}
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
const tradePatterns=['C. Shoulder','Bull Flag','Bear Flag','2B'];
function patternPreset(pattern,direction){
 if(pattern==='C. Shoulder')return {entryBasis:'Planned retest',thesis:'Leg reversal',effortScope:'Structural battle',invalidation:'Defined',...(direction==='Short'?{effort:'Buyers',location:'IH'}:direction==='Long'?{effort:'Sellers',location:'IL'}:{})};
 if(pattern==='Bull Flag')return {thesis:'Range rotation',effort:'Sellers',effortScope:'Structural battle'};
 if(pattern==='Bear Flag')return {thesis:'Range rotation',effort:'Buyers',effortScope:'Structural battle'};
 if(pattern==='2B')return {entryBasis:'Anticipatory entry',thesis:'Leg reversal'};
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
function patternDirectionPatch(fields,nextDirection){
 if(fields?.pattern!=='C. Shoulder'||fields.direction===nextDirection)return {};
 const before=patternPreset(fields.pattern,fields.direction),after=patternPreset(fields.pattern,nextDirection),patch={},auto=patternAutoValues(fields);
 for(const name of ['effort','location'])if(Object.hasOwn(after,name)&&(Object.hasOwn(before,name)?Object.hasOwn(auto,name):!fields[name]))patch[name]=after[name];
 return patch;
}
const api={tradePatterns,patternPreset,patternManagedFields,patternAutoValues,patternSelectionChange,patternDirectionPatch,dailyRangePreference,parseRangePrice,validateRelevantRange,normalizeRelevantRange,spxSelections,toggleSpxSelection,spxSummary,manualExitEvent,manualExitAt,validateManualExit,markerBar,tickET,priceSymbol,underlyingSymbol,optionKey,optionFromKey,optionFromText,optionLabel,validMarketSymbol,validMarketPrice,optionForRecord,tradeLayout,executionPoints,letterLabel,nextLabel,isRemoved,noteHeads,noteVersion,accountKey,accountLabel,frameSeconds,replayBars,replayStep,developingBar,preEntryCursor,relation,etDate,etInput,fromET,timestamp,csvRows,parseCandles,sameBar,mergeBars,bucket,aggregate,activeLevels,parseLevels,blindPacket};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKTradeLabCore=api;
})(typeof globalThis!=='undefined'?globalThis:this);
