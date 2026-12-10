/* V26: manual trade plan. Never submits orders. */
(function(root){
'use strict';
const prices=['plannedEntry','structuralInvalidationPrice','tp1','tp2'];
const num=v=>typeof v==='string'&&!v.trim()||v===null||v===undefined?null:Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
const fmt=v=>Number(v).toFixed(2);
function geometry(f){
 const e=num(f.plannedEntry),s=num(f.executionStopPoints),w=num(f.structuralInvalidationPrice),dir=f.direction==='Long'?1:f.direction==='Short'?-1:0,out={};
 if(e===null||!dir)return out;
 if(s!==null)out.executionStopPrice=Number(fmt(e-dir*s));
 if(w!==null){out.structuralInvalidationDistance=Number(fmt((e-w)*dir));if(s!==null)out.stopInsideStructure=out.structuralInvalidationDistance>s;}
 for(const k of ['tp1','tp2']){const t=num(f[k]);if(t===null)continue;const d=Number(fmt((t-e)*dir));out[k+'Distance']=d;if(d>0&&s!==null)out[k+'R']=Number((d/s).toFixed(3));}
 return out;
}
function containingBar(revealed,time,seconds,cutoff){
 if(!Number.isFinite(time)||!Number.isFinite(cutoff)||time>=cutoff)return null;
 let match=null;for(const [t,b] of revealed){if(t<=time&&time<t+seconds&&(!match||t>match.time)&&[b.open,b.high,b.low,b.close].every(Number.isFinite))match=b;}
 return match;
}
function install(host,{direction,instrument}){
 host.className='dk-wide dk-trade-plan';host.innerHTML='<div class="dk-plan-head"><strong>Trade plan</strong><label class="dk-plan-symbol">Underlying <select name="tradePlanSymbol"><option>NQ</option><option>SPX</option><option>QQQ</option></select></label></div><div class="dk-plan-grid"><label>Planned entry<input name="plannedEntry" type="text" inputmode="decimal" autocomplete="off" placeholder="Price"></label><label><span class="dk-plan-stop-label">Execution stop (pts)</span><input name="executionStopPoints" type="text" inputmode="decimal" autocomplete="off" placeholder="Points"></label><label>Structural invalidation<input name="structuralInvalidationPrice" type="text" inputmode="decimal" autocomplete="off" placeholder="Price"></label><label>Invalidation basis<select name="invalidationBasis"><option value="">Not recorded</option><option>Local trigger wick</option><option>Prior structural swing</option><option>Sweep extreme</option><option>AOI / DK level failure</option><option>Range failure</option><option>Other</option><option>Undefined</option></select></label><label>TP1<input name="tp1" type="text" inputmode="decimal" autocomplete="off" placeholder="Price"><small data-plan-summary="tp1"></small></label><label>TP2<input name="tp2" type="text" inputmode="decimal" autocomplete="off" placeholder="Price"><small data-plan-summary="tp2"></small></label></div><p class="dk-plan-summary" aria-live="polite"></p>';
 const field=n=>host.querySelector('[name="'+n+'"]'),symbol=field('tradePlanSymbol'),stop=field('executionStopPoints'),symbolLabel=host.querySelector('.dk-plan-symbol');
 let activeInstrument=null,activeSymbol=null;
 const currentInstrument=()=>instrument()||'Futures';
 const prefKey=(i,s)=>'dk-trade-plan-stop-v1-'+i+'-'+s;
 const pref=(i,s)=>{try{return localStorage.getItem(prefKey(i,s))||'';}catch{return '';}};
 const hasPrice=()=>prices.some(k=>field(k).value.trim());
 function read(){const f={direction:direction(),tradePlanSymbol:symbol.value||'NQ'};for(const k of [...prices,'executionStopPoints','invalidationBasis'])f[k]=field(k).value.trim();return {...f,...geometry(f)};}
 function paint(){const f=read(),g=geometry(f),parts=[];const options=currentInstrument()==='0DTE';
  symbolLabel.hidden=!options;host.querySelector('.dk-plan-stop-label').textContent=options?'Underlying stop (pts)':'Execution stop (pts)';
  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying':'Execution')+' stop '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints']){const input=field(k),bad=input.value.trim()!==''&&num(input.value)===null;input.setAttribute('aria-invalid',String(bad));}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
 }
 function sync(){const i=currentInstrument(),s=i==='Futures'?'NQ':symbol.value||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?'SPX':s;symbol.value=next;if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;}
  paint();
 }
 function load(f,{usePreference=true}={}){activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':(['NQ','SPX','QQQ'].includes(f.tradePlanSymbol)?f.tradePlanSymbol:'SPX');symbol.value=activeSymbol;
  for(const k of [...prices,'invalidationBasis'])field(k).value=f[k]??'';
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),symbol.value||'NQ');try{if(v!==null)localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if(prices.some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
root.DKTradePlan={geometry,containingBar,install};
})(typeof window==='undefined'?globalThis:window);
