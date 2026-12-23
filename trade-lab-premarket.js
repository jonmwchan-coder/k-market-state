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
function model(c,ivPct,now,ratePct=4,dividendPct=0){if(!c||!positive(ivPct,1000)||![ratePct,dividendPct].every(v=>String(v??'').trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=50))return null;
 const at=opening(now),years=(close(c.expiry)-at)/(365.2425*86400000),iv=Number(ivPct)/100,r=Number(ratePct)/100,q=Number(dividendPct)/100;
 if(!(years>0))return null;
 const price=(spot,v=iv)=>{if(!positive(spot))return null;const s=Number(spot),k=c.strike,vol=v*Math.sqrt(years),d1=(Math.log(s/k)+(r-q+v*v/2)*years)/vol,d2=d1-vol,ds=s*Math.exp(-q*years),dk=k*Math.exp(-r*years),call=c.right==='C';
  const raw=call?ds*cdf(d1)-dk*cdf(d2):dk*cdf(-d2)-ds*cdf(-d1);return Math.max(0,raw,c.index?0:call?s-k:k-s);};
 return {at,years,price,range:s=>[price(s,iv*.8),price(s),price(s,iv*1.2)]};
}
function implied(m,c,target){if(!m||!positive(target))return null;const n=Number(target),before=v=>c.right==='P'?v>n:v<n;let lo=.000001,hi=Math.max(c.strike,n,1)*2;if(!before(m.price(lo)))return null;while(hi<1e9&&before(m.price(hi)))hi=Math.min(1e9,hi*2);if(before(m.price(hi)))return null;for(let i=0;i<64;i++){const mid=(lo+hi)/2;if(before(m.price(mid)))lo=mid;else hi=mid;}return (lo+hi)/2;}
function validIv(q,c,now){const t=Date.parse(q?.quoteAt);if(!c||q?.symbol!==c.key||!positive(q.ivPct,1000)||!Number.isFinite(t)||t>now)return false;let prior=date(now);for(let i=0;i<10;i++){prior=offset(prior,-1);if(session(prior))break;}
 const d=date(t);return d>=prior&&session(d)&&t>=clock(d,9,30)&&t<=close(d);}
function validSpot(q,c,now){const t=Date.parse(q?.at),d=date(now);return !!c&&q?.ticker===c.root&&positive(q.price)&&Number.isFinite(t)&&t<=now&&now-t<=20*60000&&date(t)===d&&session(d)&&t>=clock(d,4)&&t<=close(d);}
function install({host,field,direction,instrument,symbol,canApply=()=>true}){
 const doc=host.ownerDocument,box=doc.createElement('details');box.className='dk-premarket';box.hidden=true;
 box.style.cssText='grid-column:1/-1;min-width:0;border:1px solid #57545f;border-radius:8px;padding:8px;';
 box.innerHTML='<summary style="cursor:pointer;font-weight:600">Premium prediction</summary><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:8px"><label>Expiry (ET)<input data-pm="expiry" type="date"></label><label>IV %<input data-pm="iv" inputmode="decimal" placeholder="IV"></label><label><span data-pm-spot-label>Option underlying</span><input data-pm="spot" inputmode="decimal" placeholder="Spot"></label><label>Est. premium<input data-pm="premium" inputmode="decimal" placeholder="USD"></label><button type="button" data-pm="refresh">↻ Refresh inputs</button><button type="button" data-pm="apply" disabled>Use premium</button><button type="button" data-pm="plan" style="grid-column:1/-1" hidden>Use planned underlying price</button><small data-pm="status" role="status" style="grid-column:1/-1;overflow-wrap:anywhere"></small><details style="grid-column:1/-1"><summary>Model details</summary><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px"><label>Rate %<input data-pm="rate" inputmode="decimal" value="4"></label><label>Yield %<input data-pm="yield" inputmode="decimal" value="0"></label></div><small data-pm="range"></small></details></div>';
 host.querySelector('.dk-plan-prices').after(box);
 const get=n=>box.querySelector('[data-pm="'+n+'"]'),expiry=get('expiry'),spot=get('spot'),iv=get('iv'),premium=get('premium'),rate=get('rate'),yieldInput=get('yield'),status=get('status'),range=get('range'),apply=get('apply'),refresh=get('refresh');
 let identity='',generation=0,driver='spot',quote=null,spotQuote=null,busy=false,notice='',result=null;
 const current=()=>contract(symbol(),expiry.value,field('plannedStrike').value,direction());
 function clear(clearSpot=true){generation++;busy=false;quote=null;notice='';result=null;driver='spot';iv.value='';premium.value='';if(clearSpot){spot.value='';spotQuote=null;}}
 function reset(){clear();identity='';rate.value='4';yieldInput.value='0';const at=opening(Date.now());expiry.value=Number.isFinite(at)?date(at):'';box.open=false;}
 function render(){
  const c=current(),now=Date.now(),m=model(c,iv.value,now,rate.value,yieldInput.value);
  const ivUsable=!quote||validIv(quote,c,now),spotUsable=!spotQuote||validSpot(spotQuote,c,now),active=m&&ivUsable&&spotUsable;
  result=null;range.textContent='';
  if(active&&driver==='premium'){const s=implied(m,c,premium.value);spot.value=s===null?'':s.toFixed(2);if(s!==null)result=m.price(s);}
  else if(active&&positive(spot.value)){result=m.price(spot.value);premium.value=result===null?'':result.toFixed(4);}
  else if(driver==='spot')premium.value='';
  if(active&&positive(spot.value)){const [lo,base,hi]=m.range(spot.value);range.textContent='IV ±20% sensitivity: $'+lo.toFixed(2)+' / $'+base.toFixed(2)+' / $'+hi.toFixed(2)+'. Regular expiry '+(early.has(c.expiry)?'13:00':'16:00')+' ET (verify contract).';}
  const timing=m&&m.at>now?'Estimate at regular open':'Theoretical estimate';
  status.textContent=!c?'Select strike, Call/Put and valid expiry. SPX uses PM-settled SPXW.':busy?'Refreshing exact-contract IV and underlying…':(result!==null?timing+' · not a live quote. ':(!ivUsable||!spotUsable?'Market inputs expired; refresh or enter manually. ':'Enter underlying and IV. '))+(quote?'IV '+new Date(quote.quoteAt).toLocaleString('en-US',{timeZone:'America/New_York'})+' ET. ':iv.value?'Manual IV. ':'')+(spotQuote?'Spot '+new Date(spotQuote.at).toLocaleTimeString('en-US',{timeZone:'America/New_York'})+' ET ('+spotQuote.feed+'). ':'')+notice;
  get('plan').hidden=!c||c.ticker==='QQQ'||!positive(field('plannedEntry').value);
  refresh.disabled=busy||!c||c.index;apply.disabled=!canApply()||busy||result===null||result<.01||result>99.99;
 }
 function sync(){
  const hide=instrument()!=='0DTE'||!canApply();
  if(hide){if(!box.hidden){reset();}box.hidden=true;return;}box.hidden=false;
  const c=current(),next=[symbol(),direction(),field('plannedStrike').value,expiry.value].join('|');
  if(identity!==next){const old=identity.split('|')[0];clear(old!==symbol());identity=next;}
  box.querySelector('[data-pm-spot-label]').textContent=symbol()==='QQQ'?'QQQ spot (not NQ)':symbol()==='SPX'||symbol()==='SPXW'?'SPX cash spot':symbol()+' spot';
  if(c?.index)notice='Manual SPX cash spot/IV required; no Alpaca index quote.';
  if(box.open)render();
 }
 async function fetchInputs(){
  sync();const c=current();if(!c||c.index||busy||box.hidden||!box.open)return;const token=++generation;busy=true;notice='';render();
  try{const r=await root.fetch('/api/premium-inputs?symbol='+encodeURIComponent(c.key),{cache:'no-store'});if(!r.ok)throw Error('Quote inputs unavailable.');const q=await r.json();if(token!==generation||current()?.key!==c.key)return;
   const now=Date.now();if(validIv(q.option,c,now)){quote=q.option;iv.value=String(q.option.ivPct);}else notice='No recent regular-session IV; enter IV manually. ';
   if(validSpot(q.underlying,c,now)){spotQuote=q.underlying;spot.value=String(q.underlying.price);driver='spot';}else notice+='No fresh underlying; enter spot manually.';
  }catch{if(token===generation)notice='Quote inputs unavailable; use manual spot and IV.';}
  finally{if(token===generation){busy=false;render();}}
 }
 expiry.addEventListener('change',sync);
 for(const input of [spot,iv,premium,rate,yieldInput])input.addEventListener('input',()=>{generation++;busy=false;notice='';if(input===iv)quote=null;if(input===spot){spotQuote=null;driver='spot';}if(input===premium){spotQuote=null;driver='premium';}render();});
 get('plan').onclick=()=>{sync();if(get('plan').hidden)return;generation++;busy=false;spotQuote=null;driver='spot';spot.value=field('plannedEntry').value;render();};
 refresh.onclick=fetchInputs;apply.onclick=()=>{sync();if(box.hidden||!box.open||apply.disabled)return;const value=result.toFixed(2);if(Number(value)<.01||Number(value)>99.99)return;field('plannedPremiumEntry').value=value;field('plannedPremiumEntry').dispatchEvent(new Event('change',{bubbles:true}));};
 box.addEventListener('toggle',()=>{if(box.open){sync();if(!iv.value&&!spot.value&&!refresh.disabled)fetchInputs();}});
 reset();return {sync,reset};
}
root.DKPremarket={contract,model,implied,validIv,validSpot,opening,session,close,install};
if(typeof module!=='undefined')module.exports=root.DKPremarket;
})(typeof window==='undefined'?globalThis:window);
