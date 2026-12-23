/* Planning-only estimator, ported from Swing Desk 3.71 / IBKR Helper 1.11.14.
   Never treats indicative option quotes as executable prices. */
(function(root){
'use strict';
const closed={
 2026:'01-01 01-19 02-16 04-03 05-25 06-19 07-03 09-07 11-26 12-25',
 2027:'01-01 01-18 02-15 03-26 05-31 06-18 07-05 09-06 11-25 12-24',
 2028:'01-17 02-21 04-14 05-29 06-19 07-04 09-04 11-23 12-25'
};
const early=new Set(['2026-11-27','2026-12-24','2027-11-26','2028-07-03','2028-11-24']);
const indexRoots=new Set(['SPX','SPXW','XSP','NANOS','NDX','NDXP','XND','RUT','RUTW','MRUT','VIX','VIXW','DJX','OEX','XEO','NQX','MXEA','MXEF','RUI','RUA','SML','MID']);
const positive=(v,max=1e9)=>String(v??'').trim()!==''&&Number.isFinite(Number(v))&&Number(v)>0&&Number(v)<=max;
const day=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(t)).filter(p=>p.type!=='literal').reduce((a,p)=>(a[p.type]=p.value,a),{});
function date(t){const d=day(t);return d.year+'-'+d.month+'-'+d.day;}
function validDate(s){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
function session(s){if(!validDate(s)||!closed[s.slice(0,4)])return false;const w=new Date(s+'T00:00:00Z').getUTCDay();return w!==0&&w!==6&&!closed[s.slice(0,4)].split(' ').includes(s.slice(5));}
function offset(s,n){return new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);}
function clock(s,h,m=0){const stamp=Date.parse(s+'T'+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':00Z');const z=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'shortOffset'}).formatToParts(new Date(stamp)).find(p=>p.type==='timeZoneName')?.value.match(/GMT([+-])(\d+)(?::(\d+))?/);return z?stamp-(z[1]==='-'?-1:1)*(Number(z[2])*60+Number(z[3]||0))*60000:NaN;}
const close=s=>clock(s,early.has(s)?13:16);
function opening(now){const d=date(now);if(session(d)&&now<close(d))return Math.max(now,clock(d,9,30));for(let i=1;i<=10;i++){const n=offset(d,i);if(session(n))return clock(n,9,30);}return NaN;}
function contract(ticker,expiry,strike,direction){const symbol=String(ticker||'').toUpperCase(),right=direction==='Long'?'C':direction==='Short'?'P':null,root=symbol==='SPX'?'SPXW':symbol;
 if(!/^[A-Z][A-Z0-9.-]{0,10}$/.test(root)||['NQ','ES','MNQ','MES'].includes(root)||!session(expiry)||!right||!positive(strike,99999.99)||Math.abs(Math.round(Number(strike)*1000)-Number(strike)*1000)>1e-5)return null;
 if(indexRoots.has(root)&&root!=='SPXW')return null;
 return {ticker:symbol,root,expiry,strike:Number(strike),right,index:root==='SPXW',key:root+expiry.slice(2).replaceAll('-','')+right+String(Math.round(Number(strike)*1000)).padStart(8,'0')};
}
function cdf(x){const t=1/(1+0.2316419*Math.abs(x)),p=1-Math.exp(-x*x/2)/Math.sqrt(2*Math.PI)*t*(0.319381530+t*(-0.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return x>=0?p:1-p;}
function model(c,ivPct,now,ratePct=4,dividendPct=0,anchorAt=null){if(!c||!positive(ivPct,1000)||![ratePct,dividendPct].every(v=>String(v??'').trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=50))return null;
 const at=anchorAt===null?opening(now):anchorAt,years=(close(c.expiry)-at)/(365.2425*86400000),iv=Number(ivPct)/100,r=Number(ratePct)/100,q=Number(dividendPct)/100;
 if(!(years>0))return null;
 const price=(spot,v=iv)=>{if(!positive(spot))return null;const s=Number(spot),k=c.strike,vol=v*Math.sqrt(years),d1=(Math.log(s/k)+(r-q+v*v/2)*years)/vol,d2=d1-vol,ds=s*Math.exp(-q*years),dk=k*Math.exp(-r*years),call=c.right==='C';
  const raw=call?ds*cdf(d1)-dk*cdf(d2):dk*cdf(-d2)-ds*cdf(-d1);return Math.max(0,raw,c.index?0:call?s-k:k-s);};
 return {at,years,price,range:s=>[price(s,iv*.8),price(s),price(s,iv*1.2)]};
}
function implied(m,c,target){if(!m||!positive(target))return null;const n=Number(target),before=v=>c.right==='P'?v>n:v<n;let lo=.000001,hi=Math.max(c.strike,n,1)*2;if(!before(m.price(lo)))return null;while(hi<1e9&&before(m.price(hi)))hi=Math.min(1e9,hi*2);if(before(m.price(hi)))return null;for(let i=0;i<64;i++){const mid=(lo+hi)/2;if(before(m.price(mid)))lo=mid;else hi=mid;}return (lo+hi)/2;}
function validIv(q,c,now){const t=Date.parse(q?.quoteAt);if(!c||q?.symbol!==c.key||!positive(q.ivPct,1000)||!Number.isFinite(t)||t>now)return false;let prior=date(now);for(let i=0;i<10;i++){prior=offset(prior,-1);if(session(prior))break;}
 const d=date(t);return d>=prior&&session(d)&&t>=clock(d,9,30)&&t<=close(d);}
// Recover IV from a genuine two-sided indicative quote, using the stock
// observation at the quote time (not today's premarket spot for yesterday).
function recoverIv(q,c,now,rate=4,yieldPct=0,underlying=null){
 if(validIv(q,c,now))return {...q,ivSource:'provider'};
 if(!q||!c||q.symbol!==c.key||!validIv({...q,ivPct:1},c,now))return null;
 const bid=Number(q.optionBidUsd),ask=Number(q.optionAskUsd),mid=(bid+ask)/2,qt=Date.parse(q.quoteAt);
 if(!positive(bid)||!positive(ask)||ask<bid||(ask-bid)/mid>.75)return null;
 const anchors=[{price:q.anchorSpotUsd,at:q.anchorSpotAt},{price:q.spotUsd,at:q.underlyingAt},underlying?.ticker===c.root?underlying:null].filter(a=>a&&positive(a.price)&&Number.isFinite(Date.parse(a.at))&&Date.parse(a.at)<=now&&date(Date.parse(a.at))===date(qt)&&Math.abs(Date.parse(a.at)-qt)<=120000).sort((a,b)=>Math.abs(Date.parse(a.at)-qt)-Math.abs(Date.parse(b.at)-qt));
 if(!anchors.length)return null;
 const spot=Number(anchors[0].price),lowModel=model(c,.001,qt,rate,yieldPct,qt),highModel=model(c,1000,qt,rate,yieldPct,qt);
 if(!lowModel||!highModel||mid<=lowModel.price(spot)+.0001||mid>highModel.price(spot))return null;
 let lo=.001,hi=1000;for(let i=0;i<64;i++){const v=(lo+hi)/2;if(model(c,v,qt,rate,yieldPct,qt).price(spot)<mid)lo=v;else hi=v;}
 const ivPct=(lo+hi)/2;if(!positive(ivPct,1000))return null;
 return {...q,ivPct,ivSource:'derived midpoint',anchorSpotUsd:spot,anchorSpotAt:anchors[0].at};
}
function validSpot(q,c,now){const t=Date.parse(q?.at),d=date(now);return !!c&&q?.ticker===c.root&&positive(q.price)&&Number.isFinite(t)&&t<=now&&now-t<=20*60000&&date(t)===d&&session(d)&&t>=clock(d,4)&&t<=close(d);}
// The only price inputs are the existing trade-plan fields. Model data stays
// outside FormData, and the NQ context used by QQQ is never treated as QQQ spot.
// TSLA normally has M/W/F expiries. Before a holiday, do not jump over a
// closure and assume a later listed contract; suggest the present session.
function suggestedExpiry(ticker,now){const at=opening(now);if(!Number.isFinite(at))return '';const d=date(at),next=offset(d,1);return ticker==='TSLA'&&[2,4].includes(new Date(d+'T00:00:00Z').getUTCDay())&&session(next)?next:d;}
function install({host,field,direction,instrument,symbol,canApply=()=>true}){
 const doc=host.ownerDocument,head=host.querySelector('.dk-plan-head'),entry=field('plannedEntry'),premium=field('plannedPremiumEntry');
 const controls=doc.createElement('div');controls.className='dk-price-model-controls';controls.hidden=true;
 controls.innerHTML='<button type="button" data-pm="settings" aria-label="Option pricing settings" aria-expanded="false" title="Expiry and implied volatility"><span data-pm="dte">0DTE</span> <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><button type="button" data-pm="refresh" aria-label="Refresh option pricing" title="Refresh option pricing"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5.5 10a7 7 0 0 1 11.8-4L20 9M4 15l2.7 3A7 7 0 0 0 18.5 14"/></svg></button><div class="dk-price-model-popover" hidden><div class="dk-price-model-inputs"><label>Expiry (ET)<input data-pm="expiry" type="date"></label><label>IV %<input data-pm="iv" inputmode="decimal" placeholder="IV"></label><label data-pm="spot-label" hidden>QQQ spot (not NQ)<input data-pm="spot" inputmode="decimal" placeholder="QQQ price"></label></div><small data-pm="status" role="status"></small><small data-pm="range"></small><details><summary>Model settings</summary><div class="dk-price-model-inputs"><label>Rate %<input data-pm="rate" inputmode="decimal" value="4"></label><label>Yield %<input data-pm="yield" inputmode="decimal" value="0"></label></div></details></div>';
 head.append(controls);
 const style=doc.createElement('style');style.textContent='.dk-price-model-controls{position:relative;display:flex;align-items:center;gap:5px;flex-shrink:0}.dk-price-model-controls[hidden],.dk-price-model-controls [hidden]{display:none!important}.dk-price-model-controls>button{padding:3px 7px;min-height:31px;display:flex;align-items:center;justify-content:center;gap:3px;font-size:12px;line-height:1}.dk-price-model-controls>button svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.dk-price-model-controls>button[data-state=missing]{color:#fcd34d}.dk-price-model-controls>button[data-state=auto]{color:#c4b5fd}.dk-price-model-popover{position:absolute;right:0;top:calc(100% + 5px);z-index:20;width:min(320px,calc(100vw - 42px));max-width:calc(100vw - 42px);box-sizing:border-box;padding:10px;border:1px solid #57545f;border-radius:9px;background:#201c29;box-shadow:0 12px 28px #0009;display:grid;gap:7px}.dk-price-model-inputs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.dk-price-model-inputs label{min-width:0}.dk-price-model-inputs input{width:100%;min-width:0;box-sizing:border-box}.dk-price-model-inputs [data-pm=spot-label]{grid-column:1/-1}.dk-price-model-popover small{overflow-wrap:anywhere;line-height:1.35}.dk-price-model-popover summary{cursor:pointer;font-size:12px}';
 host.append(style);
 const get=n=>controls.querySelector('[data-pm="'+n+'"]'),button=get('settings'),refresh=get('refresh'),panel=controls.querySelector('.dk-price-model-popover'),expiry=get('expiry'),iv=get('iv'),spot=get('spot'),rate=get('rate'),yieldInput=get('yield'),status=get('status'),range=get('range');
 let identity='',ticker='',generation=0,timer=null,quote=null,spotQuote=null,busy=false,notice='',attempted='',retries=0,mode='auto',ownedPremium='',ownedEntry='',writing=false,queued=false,lastEntry='',lastPremium='',lastExpiryDay='',expiryManual=false;
 const current=()=>contract(symbol(),expiry.value,field('plannedStrike').value,direction());
 function defaultExpiry(){return suggestedExpiry(symbol(),Date.now());}
 function cancel(){generation++;clearTimeout(timer);timer=null;busy=false;}
 function closePanel(){panel.hidden=true;button.setAttribute('aria-expanded','false');}
 function reset(){cancel();identity='';ticker='';quote=null;spotQuote=null;attempted='';retries=0;notice='';ownedPremium='';ownedEntry='';mode=premium.value.trim()?'manual':'auto';lastEntry=entry.value;lastPremium=premium.value;expiryManual=false;lastExpiryDay=defaultExpiry();expiry.value=lastExpiryDay;iv.value='';spot.value='';rate.value='4';yieldInput.value='0';closePanel();}
 function write(input,value){if(input.value===value)return;writing=true;try{input.value=value;if(input===premium)lastPremium=value;else lastEntry=value;input.dispatchEvent(new Event('change',{bubbles:true}));}finally{writing=false;}}
 function queue(){if(queued)return;queued=true;root.queueMicrotask(()=>{queued=false;if(!controls.hidden&&!writing&&canApply()&&instrument()==='0DTE')render();});}
 function render(){
  const c=current(),now=Date.now(),m=model(c,iv.value,now,rate.value,yieldInput.value),ivOK=!quote||validIv(quote,c,now),qqq=c?.ticker==='QQQ',spotOK=!qqq||!spotQuote||validSpot(spotQuote,c,now);
  const usable=m&&ivOK&&spotOK;let result=null;range.textContent='';
  if(usable&&mode==='reverse'&&positive(premium.value)&&!qqq&&(!entry.value.trim()||entry.value===ownedEntry)){
   const value=implied(m,c,premium.value);if(value!==null&&positive(value)){ownedEntry=value.toFixed(2);write(entry,ownedEntry);}
  }
  const pricedSpot=qqq?spot.value:entry.value;
  if(usable&&positive(pricedSpot)){result=m.price(pricedSpot);const [lo,base,hi]=m.range(pricedSpot);range.textContent='IV ±20%: $'+lo.toFixed(2)+' / $'+base.toFixed(2)+' / $'+hi.toFixed(2);}
  if(mode==='auto'){
   const rounded=result===null?'':result.toFixed(2),value=positive(rounded,99.99)&&Number(rounded)>=.01?rounded:'';
   // Never clear an existing manual/saved premium if data becomes unavailable.
   if(value){ownedPremium=value;write(premium,value);}else if(ownedPremium&&premium.value===ownedPremium){ownedPremium='';write(premium,'');}
  }
  const missing=!c?'Select strike, direction and expiry.':!ivOK?'IV expired; refresh or enter IV.':!positive(iv.value,1000)?(c.index?'Enter SPXW IV manually.':'IV unavailable; refresh or enter IV.'):!positive(pricedSpot)?(qqq?'QQQ spot unavailable; refresh or enter QQQ price.':'Enter planned underlying price.'):!spotOK?'QQQ spot expired; refresh or enter price.':!m?'Contract expired at valuation time.':result!==null&&(!positive(result,99.99)||result<.01)?'Premium outside supported range.':'';
  const timing=m&&m.at>now?'Valued at regular open':'Theoretical valuation';
  const description=busy?'Refreshing option data…':missing||((mode==='auto'?timing+' · not a live quote.':'Manual premium retained.')+(qqq?' QQQ spot '+spot.value+'; NQ plan unchanged.':''));
  status.textContent=description+(notice?' '+notice:'')+(quote?' IV '+(quote.ivSource==='derived midpoint'?'derived from indicative midpoint · ':'')+new Date(quote.quoteAt).toLocaleString('en-US',{timeZone:'America/New_York'})+' ET.':'');
  button.dataset.state=busy?'busy':mode==='manual'?'manual':missing?'missing':mode==='auto'?'auto':'manual';
  button.title=status.textContent;refresh.title=mode==='manual'||mode==='reverse'?'Refresh inputs and resume automatic premium':'Refresh option pricing';
  premium.title=mode==='auto'&&ownedPremium&&premium.value===ownedPremium?timing+'; theoretical premium, not executable'+(qqq?' (QQQ spot '+spot.value+', not NQ)':''):'Manual premium';
  refresh.disabled=busy||!c;get('spot-label').hidden=!qqq;
 }
 async function fetchInputs({force=false,retry=false}={}){
  const c=current();if(!c||c.index||controls.hidden||busy||(!force&&!retry&&attempted===c.key))return;
  attempted=c.key;const token=++generation;busy=true;notice='';queue();
  try{const r=await root.fetch('/api/premium-inputs?symbol='+encodeURIComponent(c.key),{cache:'no-store'});if(!r.ok)throw Error('Unavailable');const q=await r.json();if(token!==generation||current()?.key!==c.key||controls.hidden)return;
   const now=Date.now();const recovered=recoverIv(q.option,c,now,rate.value,yieldInput.value,q.underlying);if(recovered){if(!iv.value||quote||force){quote=recovered;iv.value=String(Number(recovered.ivPct.toFixed(4)));}}else notice='No usable exact-contract IV or synchronized quote/spot.';
   if(validSpot(q.underlying,c,now)&&c.ticker==='QQQ'&&(!spot.value||spotQuote||force)){spotQuote=q.underlying;spot.value=String(q.underlying.price);}
  }catch{if(token===generation)notice='Data unavailable; manual inputs accepted.';}
  finally{if(token===generation){busy=false;queue();const needs=!positive(iv.value,1000)||(c.ticker==='QQQ'&&(!positive(spot.value)||spotQuote&&!validSpot(spotQuote,c,Date.now())));if(needs&&mode!=='manual'&&retries<2){const delay=++retries===1?20000:45000;timer=root.setTimeout(()=>{timer=null;fetchInputs({retry:true});},delay);}}}
 }
 function sync(){
  if(writing)return;
  if(instrument()!=='0DTE'||!canApply()){if(!controls.hidden)reset();controls.hidden=true;return;}
  controls.hidden=false;const sym=symbol(),day=defaultExpiry();
  if(sym!==ticker){ticker=sym;expiry.value=day;lastExpiryDay=day;expiryManual=false;spot.value='';spotQuote=null;}
  else if(!expiryManual&&day!==lastExpiryDay){expiry.value=day;lastExpiryDay=day;}
  const c=current(),next=[sym,direction(),field('plannedStrike').value,expiry.value].join('|');
  if(identity!==next){cancel();identity=next;quote=null;iv.value='';attempted='';retries=0;notice='';if(ownedPremium&&premium.value===ownedPremium){ownedPremium='';write(premium,'');}if(ownedEntry&&entry.value===ownedEntry){ownedEntry='';write(entry,'');}
   if(c&&!c.index&&mode!=='manual'){timer=root.setTimeout(()=>{timer=null;fetchInputs();},450);}
  }
  if(c&&mode!=='manual'&&!c.index&&!busy&&!timer&&attempted!==c.key){timer=root.setTimeout(()=>{timer=null;fetchInputs();},450);}
  const at=opening(Date.now()),base=Number.isFinite(at)?date(at):'',days=validDate(expiry.value)&&validDate(base)?Math.round((Date.parse(expiry.value)-Date.parse(base))/86400000):NaN;
  get('dte').textContent=Number.isFinite(days)&&days>=0?days+'DTE':'Expiry';queue();
 }
 function editPrice(e){
  if(writing||controls.hidden||!canApply())return;
  if(e.target===entry){if(entry.value===lastEntry)return;lastEntry=entry.value;ownedEntry='';mode='auto';}
  else{if(premium.value===lastPremium)return;lastPremium=premium.value;ownedPremium='';mode=premium.value.trim()?((!entry.value.trim()||entry.value===ownedEntry)&&symbol()!=='QQQ'?'reverse':'manual'):'auto';}
  sync();
 }
 for(const input of [entry,premium])for(const event of ['input','change'])input.addEventListener(event,editPrice);
 expiry.addEventListener('change',()=>{expiryManual=true;sync();});
 for(const input of [iv,spot,rate,yieldInput])input.addEventListener('input',()=>{cancel();notice='';if(input===iv)quote=null;if(input===spot)spotQuote=null;mode='auto';queue();});
 button.onclick=()=>{if(!panel.hidden){closePanel();return;}panel.hidden=false;button.setAttribute('aria-expanded','true');queue();};
 refresh.onclick=()=>{sync();if(refresh.disabled)return;mode='auto';const c=current();if(!c)return;if(c.index){panel.hidden=false;button.setAttribute('aria-expanded','true');queue();return;}cancel();retries=0;fetchInputs({force:true});};
 doc.addEventListener('pointerdown',e=>{if(!panel.hidden&&!controls.contains(e.target))closePanel();},true);
 doc.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){closePanel();button.focus();}});
 root.addEventListener('resize',closePanel);doc.addEventListener('scroll',e=>{if(!panel.hidden&&!controls.contains(e.target))closePanel();},true);
 reset();return {sync,reset};
}
root.DKPremarket={contract,model,implied,validIv,validSpot,opening,session,close,suggestedExpiry,recoverIv,install};
if(typeof module!=='undefined')module.exports=root.DKPremarket;
})(typeof window==='undefined'?globalThis:window);
