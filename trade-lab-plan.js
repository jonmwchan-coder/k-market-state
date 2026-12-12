/* V26: manual trade plan. Never submits orders. */
(function(root){
'use strict';
const prices=['plannedEntry','structuralInvalidationPrice','tp1','tp2'];
const optionFields=['plannedPremiumEntry','stressedStopPct','maxLossUsd','tradeQuantity','lottoMode','lottoPreviousStressPct'];
const optionPriceFields=['plannedPremiumEntry','stressedStopPct','maxLossUsd'];
const recentTickerKey='dk-order-entry-recent-tickers-v1';
const normalizedTicker=v=>{const s=String(v||'').trim().toUpperCase();return /^[A-Z][A-Z0-9.-]{0,14}$/.test(s)?s:'';};
function recentTickerList(v){return Array.isArray(v)?[...new Set(v.map(normalizedTicker).filter(Boolean))].slice(0,50):['SPX','QQQ','NQ'];}
function chooseRecentTicker(list,v){const t=normalizedTicker(v);return t?[t,...recentTickerList(list).filter(x=>x!==t)].slice(0,50):recentTickerList(list);}
function validPlanNumber(raw,spec={}){
 const v=String(raw??'').trim();if(!v)return true;
 if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)||num(v)===null)return false;
 if(spec.maxInteger&&v.split('.')[0].length>spec.maxInteger)return false;
 if(spec.decimals!==undefined&&(v.split('.')[1]||'').length>spec.decimals)return false;
 return spec.max===undefined||Number(v)<=spec.max;
}
const planNumberSpecs={plannedPremiumEntry:{width:2,maxInteger:2,decimals:2,max:99.99,noReference:true},stressedStopPct:{width:3,maxInteger:3,decimals:2,max:100,noReference:true},executionStopPoints:{width:3,noReference:true},maxLossUsd:{width:4,maxInteger:6,decimals:2,max:999999.99},tradeQuantity:{width:3,maxInteger:9,decimals:0,precision:0,max:999999999,noReference:true}};
function planNumberSpec(name){return planNumberSpecs[name]||{};}
const num=v=>typeof v==='string'&&!v.trim()||v===null||v===undefined?null:Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
const fmt=v=>Number(v).toFixed(2);
// Use integer ten-thousandths of a dollar to prevent rounding errors at sizing boundaries.
function optionRisk(f={}){
 const premium=String(f.plannedPremiumEntry??'').trim(),stress=f.lottoMode==='true'||f.lottoMode===true?'100':String(f.stressedStopPct??'').trim(),budget=String(f.maxLossUsd??'').trim(),override=String(f.tradeQuantity??'').trim();
 if(!premium||!stress||!budget||!validPlanNumber(premium,planNumberSpec('plannedPremiumEntry'))||!validPlanNumber(stress,planNumberSpec('stressedStopPct'))||!validPlanNumber(budget,planNumberSpec('maxLossUsd')))return null;
 const units=Math.round(Number(premium)*100)*Math.round(Number(stress)*100),limit=Math.round(Number(budget)*100)*100;
 if(!units||!limit)return null;
 const recommended=Math.floor(limit/units),validOverride=!override||/^\d{1,9}$/.test(override)&&Number(override)>0&&Number.isSafeInteger(Number(override)*units);
 const quantity=validOverride?(override?Number(override):recommended):null;
 return {recommended,quantity,validOverride,perContract:units/10000,extraForNext:Math.ceil(((recommended+1)*units-limit)/100)/100,plannedLoss:quantity===null?null:quantity*units/10000,overBudget:quantity!==null&&quantity*units>limit};
}
function supportIndex(instrument,symbol){return instrument==='0DTE'&&['SPX','SPXW'].includes(normalizedTicker(symbol))?'NQ':'SPX';}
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

/* Mobile price editor. Draft values are written only through the existing form
   change event; the daily reference is a local, per-underlying UI preference. */
const priceLabels={plannedEntry:'Planned entry',structuralInvalidationPrice:'Structural invalidation',tp1:'TP1',tp2:'TP2'};
const digitChoices=Array.from({length:10},(_,i)=>String(i));
const wrapDigit=(n,length)=>((n%length)+length)%length;
function priceWheelParts(value,symbol,spec={}){
 const n=Math.max(0,Number(value)||0),fixed=n.toFixed(spec.precision??2),[whole,fraction='']=fixed.split('.');
 const width=Math.max(spec.width??(symbol==='NQ'?5:symbol==='SPX'?4:3),whole.length);
 const integer=whole.padStart(width,'0').split('');
 const cents=Number(fraction);
 const quarterChoices=[...new Set([0,25,50,75,cents])].sort((a,b)=>a-b).map(x=>String(x).padStart(2,'0'));
 return {integer,fraction,quarterChoices};
}
function priceWheelValue(integer,fraction,precision=2){const n=Number(integer.join('')+(fraction?'.'+fraction:''));return n>0?n.toFixed(precision):'';}
function dailyPriceReference(saved,day){return saved?.day===day&&num(saved.price)!==null?String(saved.price):'';}
// Separate owner/account-scoped USD planning preference, never a Desk capacity override.
function maxLossMemoryKey(owner,account){const a=String(account??'').trim();return a?'dk-0dte-max-loss-wheel-v1-'+JSON.stringify([String(owner||'local'),a]):null;}
function maxLossMemoryReference(saved){const v=String(saved?.price??'').trim();return num(v)!==null&&validPlanNumber(v,planNumberSpec('maxLossUsd'))?v:'';}
function wheelSeed(value,entry,reference){return num(value)!==null?String(value):num(entry)!==null?String(entry):num(reference)!==null?String(reference):'0';}
const mobileDevice=()=>{const nav=root.navigator||{};return nav.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(nav.userAgent||'')||(/Mac/i.test(nav.platform||'')&&(nav.maxTouchPoints||0)>1)||!!root.matchMedia?.('(pointer: coarse) and (hover: none)').matches;};
function makeWheel(doc,choices,start,label,change,quarter=false){
  const wheel=doc.createElement('div'),strip=doc.createElement('div');wheel.className='dk-price-digit';strip.className='dk-price-digit-strip';wheel.append(strip);
  if(quarter)wheel.dataset.fraction='quarter';wheel.tabIndex=0;wheel.setAttribute('role','spinbutton');wheel.setAttribute('aria-label',label);wheel.setAttribute('aria-valuemin',String(Number(choices[0])));wheel.setAttribute('aria-valuemax',String(Number(choices.at(-1))));
  const rows=Array.from({length:5},(_,i)=>{const r=doc.createElement('div');r.className='dk-price-digit-row';r.dataset.offset=String(i-2);r.setAttribute('aria-hidden','true');strip.append(r);return r;});
  let index=Math.max(0,choices.indexOf(start)),gesture=null;
  function render(offset=0){rows.forEach((r,i)=>r.textContent=choices[wrapDigit(index+i-2,choices.length)]);strip.style.transform='translateY('+offset+'px)';wheel.setAttribute('aria-valuenow',String(Number(choices[index])));wheel.setAttribute('aria-valuetext',quarter?'.'+choices[index]:choices[index]);}
  function select(next,offset=0){const i=wrapDigit(next,choices.length);if(i!==index){index=i;change(choices[index]);}render(offset);}
  function move(e){if(!gesture||gesture.id!==e.pointerId)return;const dy=gesture.y-e.clientY,steps=Math.round(dy/40);gesture.moved=Math.max(gesture.moved,Math.abs(dy));gesture.samples.push({y:e.clientY,t:performance.now()});gesture.samples=gesture.samples.filter(s=>performance.now()-s.t<=110);select(gesture.index+steps,(steps-dy/40)*40);}
  wheel.addEventListener('pointerdown',e=>{if(gesture||e.button!==0)return;e.preventDefault();gesture={id:e.pointerId,y:e.clientY,index,moved:0,samples:[{y:e.clientY,t:performance.now()}]};wheel.setPointerCapture(e.pointerId);});
  wheel.addEventListener('pointermove',move);
  wheel.addEventListener('pointerup',e=>{if(!gesture||gesture.id!==e.pointerId)return;const g=gesture;move(e);if(g.moved<8){const rect=wheel.getBoundingClientRect(),step=Math.max(-2,Math.min(2,Math.round((e.clientY-rect.top-rect.height/2)/40)));if(step)select(g.index+step);else select(g.index);}else{const first=g.samples[0],last=g.samples.at(-1),velocity=first&&last?(first.y-last.y)/Math.max(1,last.t-first.t):0;const extra=Math.abs(velocity)>.65&&g.moved>=18?Math.max(-2,Math.min(2,Math.round(velocity*60/40))):0;select(index+extra);}gesture=null;render();});
  wheel.addEventListener('pointercancel',()=>{gesture=null;render();});wheel.addEventListener('lostpointercapture',()=>{gesture=null;render();});
  wheel.addEventListener('keydown',e=>{let next;if(e.key==='ArrowUp')next=index+1;else if(e.key==='ArrowDown')next=index-1;else if(e.key==='Home')next=0;else if(e.key==='End')next=choices.length-1;else if(/^[0-9]$/.test(e.key)&&!quarter)next=choices.indexOf(e.key);else return;e.preventDefault();select(next);});
  wheel.addEventListener('wheel',e=>{e.preventDefault();if(e.deltaY)select(index+Math.sign(e.deltaY));},{passive:false});
  render();return wheel;
 }

function mobilePriceEditor({host,field,getSymbol,allowReference,names=prices,labels=priceLabels,memoryField=()=> 'plannedEntry',rememberNames=['plannedEntry'],memoryNamespace='dk-trade-plan-price-wheel-v1-',seedField=name=>name==='plannedEntry'?null:'plannedEntry',referenceFirst=false,normalizeSeed=v=>v,dialogId='dkPriceWheelTitle',forceWheels=()=>false,specFor=()=>({}),displaySymbol=(name,s)=>s,memoryKeyFor=()=>undefined,memoryRead=()=>undefined}){
 const seedValue=v=>normalizeSeed(String(v??'').trim());
 const mobile=mobileDevice, enabledFor=name=>mobile()||forceWheels(name);
 const day=()=>root.DKTradeLabCore?.etDate()||new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const key=(name,s)=>{const custom=memoryKeyFor(name,s);return custom===undefined?memoryNamespace+s+(referenceFirst?'-'+memoryField(name):''):custom;};
 function reference(name,s){if(specFor(name).noReference||!allowReference(name))return '';try{const k=key(name,s);if(!k)return '';const saved=JSON.parse(root.localStorage.getItem(k)||'null'),custom=memoryRead(name,saved);return custom===undefined?dailyPriceReference(saved,day()):custom;}catch{return '';}}
 function remember(name){
  if(!allowReference(name)||!rememberNames.includes(name))return;
  const v=seedValue(field(name).value);
  try{
   const k=key(name,getSymbol());if(!k)return;
   // Explicitly clearing Max Loss clears only its own remembered setting.
   if(name==='maxLossUsd'&&!v){root.localStorage.removeItem(k);return;}
   if(num(v)===null||name==='maxLossUsd'&&!validPlanNumber(v,planNumberSpec(name)))return;
   root.localStorage.setItem(k,JSON.stringify({day:day(),price:v}));
  }catch{}
 }
 const doc=host.ownerDocument,style=doc.createElement('style');
 style.textContent=[
 '.dk-price-wheel-sheet{position:fixed;inset:auto 0 0;margin:0 auto;width:min(100%,480px);max-width:100%;max-height:90dvh;padding:0;border:1px solid #59466d;border-radius:20px 20px 0 0;background:#1b1525;color:#eee5f9;box-sizing:border-box;overflow:auto;box-shadow:0 -14px 45px #0008;font:inherit}',
 '.dk-price-wheel-sheet::backdrop{background:#0009}',
 '.dk-price-wheel-body{padding:14px 10px max(18px,env(safe-area-inset-bottom));box-sizing:border-box}',
 '.dk-price-wheel-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 5px}',
 '.dk-price-wheel-head strong{font-size:16px;line-height:1.25}',
 '.dk-price-wheel-sheet button{font:inherit;min-height:44px;padding:7px 12px;border-radius:10px;border:1px solid #69517f;background:#2a2037;color:#eee5f9;cursor:pointer;touch-action:manipulation}',
 '.dk-price-wheel-sheet .dk-price-wheel-done{min-width:48px;background:#6442a3;color:white;font-size:24px;font-weight:700;line-height:1}',
 '.dk-price-wheel-preview{font-size:29px;font-weight:700;text-align:center;font-variant-numeric:tabular-nums;margin:6px 0 0;line-height:1.2;color:#f2eaff}',
 '.dk-price-wheel-hint{text-align:center;color:#c1b2d4;font-size:12px;line-height:1.4;margin:5px 0 8px}',
 '.dk-price-wheels{display:flex;align-items:stretch;justify-content:center;gap:3px;margin:0 auto;max-width:430px}',
 '.dk-price-digit{position:relative;flex:1 1 0;min-width:0;height:148px;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;border-radius:9px;background:#15101e;cursor:ns-resize;outline:none;isolation:isolate}',
 '.dk-price-digit:focus-visible{outline:2px solid #c4b5fd;outline-offset:1px}',
 '.dk-price-digit::before{content:"";position:absolute;z-index:0;inset:calc(50% - 20px) 0 auto;height:40px;border-block:1px solid #9570c8;background:#392651;border-radius:5px;pointer-events:none}',
 '.dk-price-digit-strip{position:absolute;z-index:1;top:50%;margin-top:-100px;left:0;right:0;pointer-events:none}',
 '.dk-price-digit-row{height:40px;display:flex;align-items:center;justify-content:center;font-size:clamp(18px,5vw,28px);font-weight:600;font-variant-numeric:tabular-nums;line-height:1;color:#9d8cb5}',
 '.dk-price-digit-row[data-offset="0"]{color:#fff;font-weight:750}',
 '.dk-price-digit-row[data-offset="-2"],.dk-price-digit-row[data-offset="2"]{opacity:.42}',
 '.dk-price-wheel-dot{align-self:center;color:#c9b6e8;font-size:25px;font-weight:700;flex:0 0 auto}',
 '.dk-price-digit[data-fraction="quarter"]{flex:1.4 1 0}',
 '.dk-price-wheel-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px}',
 '.dk-price-wheel-manual{width:100%;min-height:48px;font-size:20px;box-sizing:border-box;border:1px solid #69517f;border-radius:9px;padding:8px;background:#15101e;color:#fff;text-align:center;font-variant-numeric:tabular-nums}',
 '.dk-price-wheel-error{font-size:12px;color:#fecdd3;margin:6px 0;text-align:center}',
 '.dk-price-wheel-sheet [hidden]{display:none!important}',
 'input[data-price-wheel="true"]{cursor:pointer;caret-color:transparent}'
 ].join('\n');
 if(!doc.getElementById('dkPriceWheelStyle')){style.id='dkPriceWheelStyle';doc.head.append(style);}
 const dialog=doc.createElement('dialog');dialog.className='dk-price-wheel-sheet';dialog.setAttribute('aria-labelledby',dialogId);
 dialog.innerHTML='<div class="dk-price-wheel-body"><div class="dk-price-wheel-head"><strong id="dkPriceWheelTitle">Price</strong><button type="button" class="dk-price-wheel-done" aria-label="Save price">✓</button></div><p class="dk-price-wheel-preview" aria-live="polite"></p><p class="dk-price-wheel-hint">Swipe each digit up or down. Tap ✓ or outside to save.</p><div class="dk-price-wheels"></div><input class="dk-price-wheel-manual" type="text" inputmode="decimal" autocomplete="off" aria-label="Type price" hidden><p class="dk-price-wheel-error" role="alert" hidden></p><div class="dk-price-wheel-footer"><button type="button" data-wheel-clear>Clear price</button><button type="button" data-wheel-keyboard>Keyboard</button></div></div>';
 dialog.querySelector('#dkPriceWheelTitle').id=dialogId;doc.body.append(dialog);
 const q=s=>dialog.querySelector(s),title=q('#'+dialogId),preview=q('.dk-price-wheel-preview'),hint=q('.dk-price-wheel-hint'),wheels=q('.dk-price-wheels'),manual=q('.dk-price-wheel-manual'),error=q('.dk-price-wheel-error'),keyboard=q('[data-wheel-keyboard]');
 let session=null;
 function clearError(){error.hidden=true;error.textContent='';}
 function value(){return priceWheelValue(session.integer,session.fraction,specFor(session.name).precision??2);}
 function paintPreview(){preview.textContent=(session?.typed?manual.value.trim():value())||'0.00';}
 function changed(){session.dirty=true;clearError();paintPreview();}
 function build(seed){const p=priceWheelParts(seed,session.symbol,specFor(session.name));session.integer=p.integer;session.fraction=p.fraction;wheels.replaceChildren();
  p.integer.forEach((d,i)=>wheels.append(makeWheel(doc,digitChoices,d,'Integer digit '+(i+1),v=>{session.integer[i]=v;changed();})));
  const dot=doc.createElement('span');dot.className='dk-price-wheel-dot';dot.textContent='.';dot.setAttribute('aria-hidden','true');if(session.fraction.length)wheels.append(dot);
  if(session.symbol==='NQ'&&!specFor(session.name).width)wheels.append(makeWheel(doc,p.quarterChoices,p.fraction,'Decimal tick',v=>{session.fraction=v;changed();},true));
  else p.fraction.split('').forEach((d,i)=>wheels.append(makeWheel(doc,digitChoices,d,'Decimal digit '+(i+1),v=>{const a=session.fraction.split('');a[i]=v;session.fraction=a.join('');changed();})));
  paintPreview();
 }
 function validateValue(raw){const spec=specFor(session.name);if(validPlanNumber(raw,spec))return true;error.hidden=false;error.textContent=spec.max!==undefined?'Enter a positive value up to '+spec.max+' with at most '+spec.decimals+' decimal places, or clear it.':'Enter a valid positive number, or clear the field.';return false;}
 function typedValue(){const raw=manual.value.trim();if(!raw||/^0+(?:\.0*)?$/.test(raw))return '';if(!validateValue(raw))return null;return raw;}
 function setMode(typed){session.typed=typed;manual.hidden=!typed;wheels.hidden=typed;keyboard.textContent=typed?'Wheels':'Keyboard';hint.textContent=typed?'Type a price. Tap ✓ or outside to save.':'Swipe each digit up or down. Tap ✓ or outside to save.';paintPreview();}
 function save(explicit=false,clear=false){
  if(!session)return;const s=session;let next=s.original;
  if(s.name==='maxLossUsd'&&s.memoryKey!==key(s.name,getSymbol())){session=null;dialog.close();return;}
  if(clear)next='';else if(s.dirty||explicit&&!s.original){next=s.typed?typedValue():value();if(next===null||!validateValue(next))return;}
  if(next!==s.original){s.input.value=next;s.input.dispatchEvent(new Event('change',{bubbles:true}));}
  else if(explicit&&(next||clear&&s.name==='maxLossUsd'))remember(s.name);
  session=null;dialog.close();
 }
 function open(name){
  if(!enabledFor(name)||session)return;const input=field(name),symbol=getSymbol(),original=input.value.trim(),other=specFor(name).noReference?null:seedField(name),fallback=other?seedValue(field(other).value):'',ref=reference(name,symbol);
  const seed=wheelSeed(seedValue(original),referenceFirst?ref:fallback,referenceFirst?fallback:ref);session={name,input,symbol,original,dirty:false,typed:false,memoryKey:name==='maxLossUsd'?key(name,symbol):null};
  title.textContent=labels[name]+' · '+displaySymbol(name,symbol);clearError();build(seed);manual.value=num(seedValue(original))!==null?seedValue(original):(value()||'');setMode(false);
  input.blur();
  try{dialog.showModal();}catch(e){session=null;input.readOnly=false;input.inputMode='decimal';input.focus();}
 }
 q('.dk-price-wheel-done').addEventListener('click',()=>save(true));
 q('[data-wheel-clear]').addEventListener('click',()=>save(true,true));
 keyboard.addEventListener('click',()=>{if(!session)return;clearError();if(!session.typed){manual.value=!session.dirty&&session.original?seedValue(session.original):(value()||'');setMode(true);manual.focus();manual.select();}else{const v=typedValue();if(v===null)return;setMode(false);build(v||0);}});
 manual.addEventListener('input',()=>{if(session)changed();});manual.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();save(true);}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();save(session?.name==='maxLossUsd');});
 // A cancelled pointer still leaves the selected digits intact. The dialog
 // uses the same change/autosave path as a normal typed edit on dismissal.
 function refresh(){for(const name of names){const enabled=enabledFor(name),input=field(name);input.readOnly=enabled;input.inputMode=enabled?'none':'decimal';if(enabled){input.dataset.priceWheel='true';input.setAttribute('aria-haspopup','dialog');}else{delete input.dataset.priceWheel;input.removeAttribute('aria-haspopup');}}}
 for(const name of names){const input=field(name);input.addEventListener('click',()=>open(name));input.addEventListener('keydown',e=>{if(enabledFor(name)&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open(name);}});}
 for(const name of rememberNames)field(name).addEventListener('change',()=>remember(name));
 const media=root.matchMedia?.('(pointer: coarse) and (hover: none)');media?.addEventListener?.('change',refresh);
 refresh();return {refresh,destroy(){media?.removeEventListener?.('change',refresh);session=null;dialog.remove();}};
}

function install(host,{direction,instrument,tickerHost,account=()=>'',linkedRisk=()=>null,localPending=()=>false,useLinkedRisk=()=>false,allowMaxLossPreference=()=>false,autoOnSizingEdit=()=>true}){
 host.className='dk-wide dk-trade-plan';host.innerHTML='<div class="dk-plan-head"><strong>Trade plan</strong></div><div class="dk-plan-grid"><label>Planned entry<input name="plannedEntry" type="text" inputmode="decimal" autocomplete="off" placeholder="Price"></label><label data-futures-plan><span class="dk-plan-stop-label">Execution stop (pts)</span><input name="executionStopPoints" type="text" inputmode="decimal" autocomplete="off" placeholder="Points"></label><label data-option-plan hidden>Planned Premium Entry<input name="plannedPremiumEntry" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00"></label><div class="dk-option-risk-row" data-option-plan hidden><label>Stress Loss %<input name="stressedStopPct" type="text" inputmode="decimal" autocomplete="off" placeholder="%"></label><div class="dk-option-stress-readout"><span>Planned stress loss</span><output data-option-exposure aria-live="polite"></output></div><label>Max Loss USD<input name="maxLossUsd" type="text" inputmode="decimal" autocomplete="off" placeholder="$"></label><div class="dk-lotto-cell"><span aria-hidden="true">&nbsp;</span><button type="button" data-lotto-toggle aria-pressed="false">Lotto</button></div></div><div class="dk-option-qty-row" data-option-plan hidden><div class="dk-option-recommend"><label>QTY <small data-qty-mode>Auto</small></label><div class="dk-qty-edit"><button type="button" data-qty-auto hidden aria-label="Restore calculated quantity">Auto</button><input name="tradeQuantity" type="text" inputmode="none" autocomplete="off" placeholder="—" aria-label="Contract quantity"><small data-extra-qty></small></div></div><small data-desk-quantity aria-live="polite" hidden></small></div><input type="hidden" name="lottoMode"><input type="hidden" name="lottoPreviousStressPct"><label>Structural invalidation<input name="structuralInvalidationPrice" type="text" inputmode="decimal" autocomplete="off" placeholder="Price"></label><label>Invalidation basis<select name="invalidationBasis"><option value="">Not recorded</option><option>Local trigger wick</option><option>Prior structural swing</option><option>Sweep extreme</option><option>AOI / DK level failure</option><option>Range failure</option><option>Other</option><option>Undefined</option></select></label><label>TP1<input name="tp1" type="text" inputmode="decimal" autocomplete="off" placeholder="Price"><small data-plan-summary="tp1"></small></label><label>TP2<input name="tp2" type="text" inputmode="decimal" autocomplete="off" placeholder="Price"><small data-plan-summary="tp2"></small></label></div><p class="dk-plan-summary" aria-live="polite"></p>';
 const doc=host.ownerDocument,ticker=doc.createElement('div');ticker.className='dk-plan-ticker';ticker.hidden=true;
 ticker.innerHTML='<span class="dk-capture-caption">Ticker</span><select name="tradePlanSymbol" hidden aria-hidden="true" tabindex="-1"></select><button type="button" class="dk-plan-ticker-toggle" aria-haspopup="true" aria-expanded="false" aria-label="Select underlying ticker">SPX ▾</button><div class="dk-plan-ticker-menu" hidden><div class="dk-plan-ticker-list"></div><div class="dk-plan-ticker-add"><input type="text" autocomplete="off" autocapitalize="characters" maxlength="15" placeholder="New ticker" aria-label="New ticker"><button type="button">Add</button></div><small class="dk-plan-ticker-error" role="status"></small></div>';
 (tickerHost||host.querySelector('.dk-plan-head')).append(ticker);
 const field=n=>n==='tradePlanSymbol'?ticker.querySelector('select'):host.querySelector('[name="'+n+'"]'),symbol=field('tradePlanSymbol'),stop=field('executionStopPoints'),toggle=ticker.querySelector('.dk-plan-ticker-toggle'),menu=ticker.querySelector('.dk-plan-ticker-menu'),list=ticker.querySelector('.dk-plan-ticker-list'),addInput=ticker.querySelector('.dk-plan-ticker-add input'),addButton=ticker.querySelector('.dk-plan-ticker-add button'),tickerError=ticker.querySelector('.dk-plan-ticker-error');
 let recent=['SPX','QQQ','NQ'];try{recent=recentTickerList(JSON.parse(root.localStorage.getItem(recentTickerKey)||'null'));}catch{}
 let activeInstrument=null,activeSymbol=null,activeMaxLossScope=null,allowDailyReference=true,qtyOverride='',qtyEditing=false,sizingSnapshot=null;
 const currentInstrument=()=>instrument()||'Futures';
 const maxLossScope=()=>{try{return currentInstrument()==='0DTE'?maxLossMemoryKey(root.localStorage.getItem('dk-trade-lab-owner-v1'),account()):null;}catch{return null;}};
 function rememberedMaxLoss(scope=maxLossScope()){try{return scope?maxLossMemoryReference(JSON.parse(root.localStorage.getItem(scope)||'null')):'';}catch{return '';}}
 function setSymbol(v){const sym=normalizedTicker(v)||'SPX';if(!Array.from(symbol.options).some(o=>o.value===sym)){const o=doc.createElement('option');o.value=sym;o.textContent=sym;symbol.append(o);}symbol.value=sym;toggle.textContent=sym+' ▾';toggle.setAttribute('aria-label','Select underlying ticker, current '+sym);}
 function closeTicker(){menu.hidden=true;toggle.setAttribute('aria-expanded','false');tickerError.textContent='';}
 function persistRecent(){try{root.localStorage.setItem(recentTickerKey,JSON.stringify(recent));}catch{tickerError.textContent='Could not save ticker preference on this device.';}}
 function selectTicker(v){const sym=normalizedTicker(v);if(!sym){tickerError.textContent='Enter a valid ticker (letters, numbers, dot or hyphen).';return;}recent=chooseRecentTicker(recent,sym);persistRecent();setSymbol(sym);addInput.value='';closeTicker();symbol.dispatchEvent(new Event('change',{bubbles:true}));}
 function renderRecent(){list.replaceChildren();for(const sym of recent){const row=doc.createElement('div'),pick=doc.createElement('button'),remove=doc.createElement('button');row.className='dk-plan-ticker-item';pick.type='button';pick.textContent=sym;pick.setAttribute('aria-pressed',String(sym===symbol.value));pick.onclick=()=>selectTicker(sym);remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','Remove '+sym+' from recent tickers');remove.onclick=()=>{recent=recent.filter(x=>x!==sym);persistRecent();renderRecent();};row.append(pick,remove);list.append(row);}}
 toggle.onclick=()=>{if(!menu.hidden){closeTicker();return;}renderRecent();menu.hidden=false;toggle.setAttribute('aria-expanded','true');tickerError.textContent='';};
 addButton.onclick=()=>selectTicker(addInput.value);
 addInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();selectTicker(addInput.value);}});
 ticker.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){e.preventDefault();closeTicker();toggle.focus();}});
 doc.addEventListener('pointerdown',e=>{if(!menu.hidden&&!ticker.contains(e.target))closeTicker();});
 setSymbol('SPX');
 const priceEditor=mobilePriceEditor({host,field,getSymbol:()=>currentInstrument()==='Futures'?'NQ':symbol.value||'SPX',
  names:[...prices,'executionStopPoints',...optionPriceFields,'tradeQuantity'],
  labels:{...priceLabels,executionStopPoints:'Invalidation / stop distance',plannedPremiumEntry:'Planned Premium Entry',stressedStopPct:'Stressed Stop',maxLossUsd:'Max Loss',tradeQuantity:'Quantity'},
  forceWheels:name=>['plannedEntry','executionStopPoints','structuralInvalidationPrice',...optionPriceFields,'tradeQuantity'].includes(name),
  specFor:planNumberSpec,displaySymbol:(name,s)=>name==='tradeQuantity'?'contracts':name==='maxLossUsd'?'USD':name==='stressedStopPct'?'%':name==='plannedPremiumEntry'?'premium':name==='executionStopPoints'?'points':s,
  rememberNames:['plannedEntry','maxLossUsd'],seedField:name=>['plannedEntry','maxLossUsd'].includes(name)?null:'plannedEntry',
  memoryKeyFor:name=>name==='maxLossUsd'?maxLossScope():undefined,
  memoryRead:(name,saved)=>name==='maxLossUsd'?maxLossMemoryReference(saved):undefined,
  allowReference:name=>name==='maxLossUsd'?allowMaxLossPreference()&&!!maxLossScope():allowDailyReference&&host.closest('#dkCaptureCard')?.dataset.captureMode==='normal'&&doc.getElementById('dkEntryTimeRow')?.dataset.mode==='live'});
 const prefKey=(i,s)=>'dk-trade-plan-stop-v1-'+i+'-'+s;
 const pref=(i,s)=>{try{return root.localStorage.getItem(prefKey(i,s))||'';}catch{return '';}};
 const hasPrice=()=>prices.some(k=>field(k).value.trim());
 function sizeWithRisk(f){const base=optionRisk(f);return useLinkedRisk()&&root.DKRiskBridge?root.DKRiskBridge.linkedQuantity(base,f,linkedRisk(),Date.now(),localPending()):base;}
 function read(){const options=currentInstrument()==='0DTE',f={direction:direction(),tradePlanSymbol:options?symbol.value||'SPX':'NQ'};for(const k of [...prices,'executionStopPoints','invalidationBasis'])f[k]=field(k).value.trim();for(const k of optionFields)f[k]=options?(k==='tradeQuantity'?qtyOverride:field(k).value.trim()):'';if(options&&f.lottoMode==='true')f.stressedStopPct='100';const plan=options?optionRisk(f):null,g=geometry(options?{...f,executionStopPoints:''}:f);return {...f,...g,confluenceIndex:supportIndex(currentInstrument(),f.tradePlanSymbol),...(plan?{recommendedQuantity:plan.recommended,plannedTradeQuantity:plan.quantity,plannedStressLossUsd:plan.plannedLoss,extraRiskForNextQuantityUsd:plan.extraForNext}:{recommendedQuantity:null,plannedTradeQuantity:null,plannedStressLossUsd:null,extraRiskForNextQuantityUsd:null})};}
 // Track only the local sizing inputs, not asynchronous Desk projections.
 // A deliberate sizing edit starts a new calculation; historical explicit
 // quantities stay intact when editing an existing recorded trade.
 function sizingKey(){return JSON.stringify([...optionPriceFields.map(k=>{const v=field(k).value.trim();return v&&validPlanNumber(v,planNumberSpec(k))?String(Number(v)):v;}),field('lottoMode').value==='true']);}
 function sizingEdited(){if(currentInstrument()!=='0DTE')return;if(autoOnSizingEdit()&&sizingKey()!==sizingSnapshot){qtyOverride='';qtyEditing=false;}paint();}
 function paint(){const f=read(),g=f,parts=[];const options=currentInstrument()==='0DTE';
  ticker.hidden=!options;if(!options)closeTicker();if(tickerHost)tickerHost.dataset.optionTicker=String(options);for(const l of host.querySelectorAll('[data-option-plan]'))l.hidden=!options;
  for(const l of host.querySelectorAll('[data-futures-plan]'))l.hidden=options;
  const lotto=options&&field('lottoMode').value==='true',lottoBtn=host.querySelector('[data-lotto-toggle]');lottoBtn.setAttribute('aria-pressed',String(lotto));field('stressedStopPct').disabled=lotto;if(lotto)field('stressedStopPct').value='100';
  // One editable quantity. Empty stored override means auto; the input shows
  // the calculated quantity, but that displayed value is not a saved override.
  // Preserve partial typing until blur. Desk projections never change either.
  const plan=options?optionRisk(f):null,risk=options?sizeWithRisk(f):null,extra=host.querySelector('[data-extra-qty]'),exposure=host.querySelector('[data-option-exposure]'),desk=host.querySelector('[data-desk-quantity]'),qty=field('tradeQuantity'),auto=host.querySelector('[data-qty-auto]');
  if(!qtyEditing)qty.value=qtyOverride||(plan?String(plan.recommended):'');
  qty.placeholder=plan?String(plan.recommended):'—';
  host.querySelector('[data-qty-mode]').textContent=qtyOverride?'Manual':'Calculated';
  auto.hidden=!qtyOverride;
  extra.textContent=plan?'+
  qty.setAttribute('aria-invalid',String(!!qtyOverride&&(!/^\d{1,9}$/.test(qtyOverride)||Number(qtyOverride)<=0||plan&&!plan.validOverride)));
  exposure.textContent=plan?(!plan.validOverride?'Invalid QTY':'
  exposure.dataset.over=String(!!plan&&(plan.overBudget||!plan.validOverride||plan.quantity===0));
  // No second quantity, no "allowed QTY", and no extra confirmation.
  // Daily budget and risk overrun remain visible; stale/locked data is labelled.
  desk.hidden=!options||!risk?.deskStatus||risk.deskStatus==='confirmed'&&!risk.deskOver;
  desk.style.cssText='grid-column:1/-1;display:'+(desk.hidden?'none':'block')+';text-align:center;line-height:1.4;font-size:13px;font-weight:600;color:#fcd34d';
  desk.textContent=risk?.deskStatus==='unverified'?'Desk budget unverified':risk?.deskStatus==='locked'?'Desk budget locked / under review':risk?.deskOver?'Exceeds Swing Desk risk budget'+(risk.deskLimitKind==='per-trade'?' (per-trade cap)':''):'';
  if(risk?.deskStatus==='confirmed'&&risk.deskOver&&Number.isFinite(risk.deskExceededCad)){const amount=doc.createElement('strong');amount.style.color='#fca5a5';amount.textContent=' · CAD 

  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying invalidation':'Execution stop')+' '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints',...optionPriceFields]){const input=field(k),bad=!validPlanNumber(input.value,planNumberSpec(k));input.setAttribute('aria-invalid',String(bad));if(options&&optionPriceFields.includes(k)&&bad)parts.push(k==='stressedStopPct'?'Stress loss must be >0 and ≤100%':k==='maxLossUsd'?'Enter valid positive max loss USD':'Premium entry must be >0 and ≤99.99');}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
  sizingSnapshot=sizingKey();
 }
 function sync(){priceEditor.refresh();const i=currentInstrument(),s=i==='Futures'?'NQ':normalizedTicker(symbol.value)||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?(recent[0]||'SPX'):s;setSymbol(next);if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;setSymbol(s);}
  // A normal account/instrument switch loads only that scope's preference.
  const scope=maxLossScope();if(scope!==activeMaxLossScope){if(allowMaxLossPreference())field('maxLossUsd').value=rememberedMaxLoss(scope);activeMaxLossScope=scope;}
  paint();
 }
 function load(f,{usePreference=true}={}){allowDailyReference=usePreference;activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':normalizedTicker(f.tradePlanSymbol)||recent[0]||'SPX';setSymbol(activeSymbol);
  for(const k of [...prices,...optionFields,'invalidationBasis'])field(k).value=k==='lottoMode'?(f[k]===true||f[k]==='true'?'true':''):(f[k]??'');
  qtyOverride=String(f.tradeQuantity??'').trim();qtyEditing=false;
  activeMaxLossScope=maxLossScope();
  // New forms inherit the last explicit USD plan for this account. A saved
  // draft's explicit value (including a blank) wins; historical edits are isolated.
  if(allowMaxLossPreference()&&activeMaxLossScope&&(!Object.hasOwn(f,'maxLossUsd')||f.account&&f.account!==account()))field('maxLossUsd').value=rememberedMaxLoss(activeMaxLossScope);
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');closeTicker();priceEditor.refresh();paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),currentInstrument()==='Futures'?'NQ':symbol.value||'SPX');try{if(v!==null)root.localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())root.localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if([...prices,...optionFields].some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 host.querySelector('[data-lotto-toggle]').onclick=()=>{const mode=field('lottoMode'),stress=field('stressedStopPct'),previous=field('lottoPreviousStressPct');if(mode.value==='true'){mode.value='';stress.value=previous.value;previous.value='';}else{previous.value=stress.value;mode.value='true';stress.value='100';}mode.dispatchEvent(new Event('change',{bubbles:true}));};
 // Target listeners must reset the override before the form captures/autosaves.
 for(const k of optionPriceFields){field(k).addEventListener('input',sizingEdited);field(k).addEventListener('change',sizingEdited);}
 field('lottoMode').addEventListener('change',sizingEdited);
 const qtyInput=field('tradeQuantity');
 // Target listeners run before the parent form captures its draft.
 qtyInput.addEventListener('focus',()=>{qtyEditing=true;});
 qtyInput.addEventListener('input',()=>{qtyEditing=true;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('change',()=>{qtyEditing=false;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('blur',()=>{qtyEditing=false;paint();});
 host.querySelector('[data-qty-auto]').onclick=()=>{qtyEditing=false;qtyInput.value='';qtyInput.dispatchEvent(new Event('change',{bubbles:true}));};
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
function installRangePriceWheels(host,{getSymbol,allowReference}){
 const names=['rangeUpper','rangeLower'];
 return mobilePriceEditor({host,field:n=>host.querySelector('[name="'+n+'"]'),getSymbol,allowReference,names,
  labels:{rangeUpper:'Relevant range · UB',rangeLower:'Relevant range · LB'},
  rememberNames:names,memoryField:n=>n,memoryNamespace:'dk-relevant-range-price-wheel-v1-',
  seedField:n=>n==='rangeUpper'?'rangeLower':'rangeUpper',referenceFirst:true,normalizeSeed:v=>v.replace(/,/g,''),dialogId:'dkRangePriceWheelTitle'});
}

/* Inline 12-hour reference editor; stored candle times remain HH:MM Eastern. */
const padTime=n=>String(n).padStart(2,'0');
function splitReferenceTime(t){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))return ['12','0','0','AM'];
 const h=Number(t.slice(0,2));return [padTime(h%12||12),t[3],t[4],h>=12?'PM':'AM'];
}
function referenceTime24(values){const [h,t,u,period]=values;return padTime(Number(h)%12+(period==='PM'?12:0))+':'+t+u;}
function installReferenceTime({host,date,time,getDay,getTime,onNow=null}){
 const doc=host.ownerDocument,inline=host.querySelector('[data-ref-inline-time]'),wheels=host.querySelector('[data-ref-time-wheels]'),preview=host.querySelector('[data-ref-time-preview]'),dateNav=host.querySelector('[data-ref-date-nav]'),periodButtons=Array.from(host.querySelectorAll('[data-ref-period]'));
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(Date.parse(d+'T12:00:00Z')).toISOString().slice(0,10)===d;
 let values=['12','0','0','AM'];
 function write(){time.value=referenceTime24(values);preview.textContent=Number(values[0])+':'+values[1]+values[2]+' '+values[3]+' ET';periodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.refPeriod===values[3])));}
 function render(seed){
  values=splitReferenceTime(seed);wheels.replaceChildren();
  const cols=[{choices:Array.from({length:12},(_,i)=>padTime(i+1)),name:'Hour'},{choices:['0','1','2','3','4','5'],name:'Minute tens'},{choices:digitChoices,name:'Minute units'}];
  cols.forEach((c,i)=>{if(i===1){const colon=doc.createElement('span');colon.className='dk-price-wheel-dot';colon.textContent=':';colon.setAttribute('aria-hidden','true');wheels.append(colon);}
   wheels.append(makeWheel(doc,c.choices,values[i],c.name,v=>{values[i]=v;write();}));});
  write();
 }
 function configure(){const enabled=mobileDevice(),currentDate=date.value;date.type=enabled?'text':'date';date.value=currentDate;date.inputMode=enabled?'text':'';date.placeholder=enabled?'YYYY-MM-DD':'';date.autocomplete='off';dateNav.hidden=!enabled;inline.hidden=false;time.hidden=true;}
 function reset(seed=null){configure();date.value=seed?.date||getDay();render(seed?.time||getTime());}
 function shift(n){const d=validDate(date.value)?date.value:getDay();date.value=new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
 dateNav.querySelector('[data-ref-date-prev]').addEventListener('click',()=>shift(-1));
 dateNav.querySelector('[data-ref-date-next]').addEventListener('click',()=>shift(1));
 dateNav.querySelector('[data-ref-date-trade]').addEventListener('click',()=>{date.value=getDay();});
 periodButtons.forEach(b=>b.addEventListener('click',()=>{values[3]=b.dataset.refPeriod;write();}));
 inline.querySelector('[data-ref-time-now]').addEventListener('click',()=>{onNow?.();render(getTime());});
 return {reset};
}

/* All custom modal backdrops use the same cancellation path as Escape.
   Existing cancel guards and save-on-dismiss price pickers stay authoritative.
   Require a full outside click, never a swipe that started inside a wheel. */
function isOutsideDialog(dialog,x,y){const r=dialog.getBoundingClientRect();return x<r.left||x>r.right||y<r.top||y>r.bottom;}
function installBackdropDismiss(doc){
 if(!doc||doc.__dkBackdropDismiss)return;doc.__dkBackdropDismiss=true;let start=null,release=null;
 const backdrop=e=>{const d=e.target;return d?.tagName==='DIALOG'&&d.open&&isOutsideDialog(d,e.clientX,e.clientY)?d:null;};
 doc.addEventListener('pointerdown',e=>{start=e.isPrimary!==false&&e.button===0?backdrop(e):null;release=null;},true);
 doc.addEventListener('pointerup',e=>{release=start&&backdrop(e)===start?start:null;},true);
 doc.addEventListener('pointercancel',()=>{start=null;release=null;},true);
 doc.addEventListener('click',e=>{const dialog=release;start=null;release=null;if(!dialog||backdrop(e)!==dialog)return;e.preventDefault();e.stopPropagation();
  const cancel=new Event('cancel',{cancelable:true});if(dialog.dispatchEvent(cancel)&&dialog.open)dialog.close();
 },true);
}
installBackdropDismiss(root.document);

root.DKTradePlan={isMobileDevice:mobileDevice,mobilePriceEditor,optionRisk,supportIndex,geometry,containingBar,install,installRangePriceWheels,installReferenceTime,splitReferenceTime,referenceTime24,isOutsideDialog,installBackdropDismiss,priceWheelParts,priceWheelValue,dailyPriceReference,maxLossMemoryKey,maxLossMemoryReference,wheelSeed,validPlanNumber,planNumberSpec,recentTickerList,chooseRecentTicker};
})(typeof window==='undefined'?globalThis:window);
+plan.extraForNext.toFixed(2)+' for '+(plan.recommended+1):'';
  qty.setAttribute('aria-invalid',String(!!qtyOverride&&(!/^\d{1,9}$/.test(qtyOverride)||Number(qtyOverride)<=0||plan&&!plan.validOverride)));
  exposure.textContent=plan?(!plan.validOverride?'Enter a positive whole contract quantity.':'Planned stress loss $'+(Math.ceil(plan.plannedLoss*100-1e-8)/100).toFixed(2)+(plan.overBudget?' · OVER MAX LOSS':plan.quantity===0?' · USD max loss below one contract':'')):'Enter premium, stress % and max loss to size.';
  exposure.dataset.over=String(!!plan&&(plan.overBudget||!plan.validOverride||plan.quantity===0));
  // No second quantity, no "allowed QTY", and no extra confirmation.
  // Daily budget and risk overrun remain visible; stale/locked data is labelled.
  desk.hidden=!options||!risk?.deskStatus||risk.deskStatus==='confirmed'&&!risk.deskOver;
  desk.style.cssText='grid-column:1/-1;display:'+(desk.hidden?'none':'block')+';line-height:1.4;font-size:12px;color:#fcd34d';
  desk.textContent=risk?.deskStatus==='unverified'?'Desk budget unverified · quantity unchanged':risk?.deskStatus==='locked'?'Desk budget locked / under review · quantity unchanged':risk?.deskOver?'Exceeds Swing Desk risk budget · quantity unchanged':'';

  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying invalidation':'Execution stop')+' '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints',...optionPriceFields]){const input=field(k),bad=!validPlanNumber(input.value,planNumberSpec(k));input.setAttribute('aria-invalid',String(bad));if(options&&optionPriceFields.includes(k)&&bad)parts.push(k==='stressedStopPct'?'Stress loss must be >0 and ≤100%':k==='maxLossUsd'?'Enter valid positive max loss USD':'Premium entry must be >0 and ≤99.99');}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
  sizingSnapshot=sizingKey();
 }
 function sync(){priceEditor.refresh();const i=currentInstrument(),s=i==='Futures'?'NQ':normalizedTicker(symbol.value)||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?(recent[0]||'SPX'):s;setSymbol(next);if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;setSymbol(s);}
  // A normal account/instrument switch loads only that scope's preference.
  const scope=maxLossScope();if(scope!==activeMaxLossScope){if(allowMaxLossPreference())field('maxLossUsd').value=rememberedMaxLoss(scope);activeMaxLossScope=scope;}
  paint();
 }
 function load(f,{usePreference=true}={}){allowDailyReference=usePreference;activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':normalizedTicker(f.tradePlanSymbol)||recent[0]||'SPX';setSymbol(activeSymbol);
  for(const k of [...prices,...optionFields,'invalidationBasis'])field(k).value=k==='lottoMode'?(f[k]===true||f[k]==='true'?'true':''):(f[k]??'');
  qtyOverride=String(f.tradeQuantity??'').trim();qtyEditing=false;
  activeMaxLossScope=maxLossScope();
  // New forms inherit the last explicit USD plan for this account. A saved
  // draft's explicit value (including a blank) wins; historical edits are isolated.
  if(allowMaxLossPreference()&&activeMaxLossScope&&(!Object.hasOwn(f,'maxLossUsd')||f.account&&f.account!==account()))field('maxLossUsd').value=rememberedMaxLoss(activeMaxLossScope);
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');closeTicker();priceEditor.refresh();paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),currentInstrument()==='Futures'?'NQ':symbol.value||'SPX');try{if(v!==null)root.localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())root.localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if([...prices,...optionFields].some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 host.querySelector('[data-lotto-toggle]').onclick=()=>{const mode=field('lottoMode'),stress=field('stressedStopPct'),previous=field('lottoPreviousStressPct');if(mode.value==='true'){mode.value='';stress.value=previous.value;previous.value='';}else{previous.value=stress.value;mode.value='true';stress.value='100';}mode.dispatchEvent(new Event('change',{bubbles:true}));};
 // Target listeners must reset the override before the form captures/autosaves.
 for(const k of optionPriceFields){field(k).addEventListener('input',sizingEdited);field(k).addEventListener('change',sizingEdited);}
 field('lottoMode').addEventListener('change',sizingEdited);
 const qtyInput=field('tradeQuantity');
 // Target listeners run before the parent form captures its draft.
 qtyInput.addEventListener('focus',()=>{qtyEditing=true;qtyInput.select();});
 qtyInput.addEventListener('input',()=>{qtyEditing=true;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('change',()=>{qtyEditing=false;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('blur',()=>{qtyEditing=false;paint();});
 host.querySelector('[data-qty-auto]').onclick=()=>{qtyEditing=false;qtyInput.value='';qtyInput.dispatchEvent(new Event('change',{bubbles:true}));};
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
function installRangePriceWheels(host,{getSymbol,allowReference}){
 const names=['rangeUpper','rangeLower'];
 return mobilePriceEditor({host,field:n=>host.querySelector('[name="'+n+'"]'),getSymbol,allowReference,names,
  labels:{rangeUpper:'Relevant range · UB',rangeLower:'Relevant range · LB'},
  rememberNames:names,memoryField:n=>n,memoryNamespace:'dk-relevant-range-price-wheel-v1-',
  seedField:n=>n==='rangeUpper'?'rangeLower':'rangeUpper',referenceFirst:true,normalizeSeed:v=>v.replace(/,/g,''),dialogId:'dkRangePriceWheelTitle'});
}

/* Inline 12-hour reference editor; stored candle times remain HH:MM Eastern. */
const padTime=n=>String(n).padStart(2,'0');
function splitReferenceTime(t){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))return ['12','0','0','AM'];
 const h=Number(t.slice(0,2));return [padTime(h%12||12),t[3],t[4],h>=12?'PM':'AM'];
}
function referenceTime24(values){const [h,t,u,period]=values;return padTime(Number(h)%12+(period==='PM'?12:0))+':'+t+u;}
function installReferenceTime({host,date,time,getDay,getTime,onNow=null}){
 const doc=host.ownerDocument,inline=host.querySelector('[data-ref-inline-time]'),wheels=host.querySelector('[data-ref-time-wheels]'),preview=host.querySelector('[data-ref-time-preview]'),dateNav=host.querySelector('[data-ref-date-nav]'),periodButtons=Array.from(host.querySelectorAll('[data-ref-period]'));
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(Date.parse(d+'T12:00:00Z')).toISOString().slice(0,10)===d;
 let values=['12','0','0','AM'];
 function write(){time.value=referenceTime24(values);preview.textContent=Number(values[0])+':'+values[1]+values[2]+' '+values[3]+' ET';periodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.refPeriod===values[3])));}
 function render(seed){
  values=splitReferenceTime(seed);wheels.replaceChildren();
  const cols=[{choices:Array.from({length:12},(_,i)=>padTime(i+1)),name:'Hour'},{choices:['0','1','2','3','4','5'],name:'Minute tens'},{choices:digitChoices,name:'Minute units'}];
  cols.forEach((c,i)=>{if(i===1){const colon=doc.createElement('span');colon.className='dk-price-wheel-dot';colon.textContent=':';colon.setAttribute('aria-hidden','true');wheels.append(colon);}
   wheels.append(makeWheel(doc,c.choices,values[i],c.name,v=>{values[i]=v;write();}));});
  write();
 }
 function configure(){const enabled=mobileDevice(),currentDate=date.value;date.type=enabled?'text':'date';date.value=currentDate;date.inputMode=enabled?'text':'';date.placeholder=enabled?'YYYY-MM-DD':'';date.autocomplete='off';dateNav.hidden=!enabled;inline.hidden=false;time.hidden=true;}
 function reset(seed=null){configure();date.value=seed?.date||getDay();render(seed?.time||getTime());}
 function shift(n){const d=validDate(date.value)?date.value:getDay();date.value=new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
 dateNav.querySelector('[data-ref-date-prev]').addEventListener('click',()=>shift(-1));
 dateNav.querySelector('[data-ref-date-next]').addEventListener('click',()=>shift(1));
 dateNav.querySelector('[data-ref-date-trade]').addEventListener('click',()=>{date.value=getDay();});
 periodButtons.forEach(b=>b.addEventListener('click',()=>{values[3]=b.dataset.refPeriod;write();}));
 inline.querySelector('[data-ref-time-now]').addEventListener('click',()=>{onNow?.();render(getTime());});
 return {reset};
}

/* All custom modal backdrops use the same cancellation path as Escape.
   Existing cancel guards and save-on-dismiss price pickers stay authoritative.
   Require a full outside click, never a swipe that started inside a wheel. */
function isOutsideDialog(dialog,x,y){const r=dialog.getBoundingClientRect();return x<r.left||x>r.right||y<r.top||y>r.bottom;}
function installBackdropDismiss(doc){
 if(!doc||doc.__dkBackdropDismiss)return;doc.__dkBackdropDismiss=true;let start=null,release=null;
 const backdrop=e=>{const d=e.target;return d?.tagName==='DIALOG'&&d.open&&isOutsideDialog(d,e.clientX,e.clientY)?d:null;};
 doc.addEventListener('pointerdown',e=>{start=e.isPrimary!==false&&e.button===0?backdrop(e):null;release=null;},true);
 doc.addEventListener('pointerup',e=>{release=start&&backdrop(e)===start?start:null;},true);
 doc.addEventListener('pointercancel',()=>{start=null;release=null;},true);
 doc.addEventListener('click',e=>{const dialog=release;start=null;release=null;if(!dialog||backdrop(e)!==dialog)return;e.preventDefault();e.stopPropagation();
  const cancel=new Event('cancel',{cancelable:true});if(dialog.dispatchEvent(cancel)&&dialog.open)dialog.close();
 },true);
}
installBackdropDismiss(root.document);

root.DKTradePlan={mobilePriceEditor,optionRisk,supportIndex,geometry,containingBar,install,installRangePriceWheels,installReferenceTime,splitReferenceTime,referenceTime24,isOutsideDialog,installBackdropDismiss,priceWheelParts,priceWheelValue,dailyPriceReference,maxLossMemoryKey,maxLossMemoryReference,wheelSeed,validPlanNumber,planNumberSpec,recentTickerList,chooseRecentTicker};
})(typeof window==='undefined'?globalThis:window);
+(Math.ceil(plan.plannedLoss*100-1e-8)/100).toFixed(2)+' USD'+(plan.overBudget?' · OVER MAX':plan.quantity===0?' · below 1 contract':'')):'—';
  exposure.dataset.over=String(!!plan&&(plan.overBudget||!plan.validOverride||plan.quantity===0));
  // No second quantity, no "allowed QTY", and no extra confirmation.
  // Daily budget and risk overrun remain visible; stale/locked data is labelled.
  desk.hidden=!options||!risk?.deskStatus||risk.deskStatus==='confirmed'&&!risk.deskOver;
  desk.style.cssText='grid-column:1/-1;display:'+(desk.hidden?'none':'block')+';line-height:1.4;font-size:12px;color:#fcd34d';
  desk.textContent=risk?.deskStatus==='unverified'?'Desk budget unverified · quantity unchanged':risk?.deskStatus==='locked'?'Desk budget locked / under review · quantity unchanged':risk?.deskOver?'Exceeds Swing Desk risk budget · quantity unchanged':'';

  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying invalidation':'Execution stop')+' '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints',...optionPriceFields]){const input=field(k),bad=!validPlanNumber(input.value,planNumberSpec(k));input.setAttribute('aria-invalid',String(bad));if(options&&optionPriceFields.includes(k)&&bad)parts.push(k==='stressedStopPct'?'Stress loss must be >0 and ≤100%':k==='maxLossUsd'?'Enter valid positive max loss USD':'Premium entry must be >0 and ≤99.99');}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
  sizingSnapshot=sizingKey();
 }
 function sync(){priceEditor.refresh();const i=currentInstrument(),s=i==='Futures'?'NQ':normalizedTicker(symbol.value)||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?(recent[0]||'SPX'):s;setSymbol(next);if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;setSymbol(s);}
  // A normal account/instrument switch loads only that scope's preference.
  const scope=maxLossScope();if(scope!==activeMaxLossScope){if(allowMaxLossPreference())field('maxLossUsd').value=rememberedMaxLoss(scope);activeMaxLossScope=scope;}
  paint();
 }
 function load(f,{usePreference=true}={}){allowDailyReference=usePreference;activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':normalizedTicker(f.tradePlanSymbol)||recent[0]||'SPX';setSymbol(activeSymbol);
  for(const k of [...prices,...optionFields,'invalidationBasis'])field(k).value=k==='lottoMode'?(f[k]===true||f[k]==='true'?'true':''):(f[k]??'');
  qtyOverride=String(f.tradeQuantity??'').trim();qtyEditing=false;
  activeMaxLossScope=maxLossScope();
  // New forms inherit the last explicit USD plan for this account. A saved
  // draft's explicit value (including a blank) wins; historical edits are isolated.
  if(allowMaxLossPreference()&&activeMaxLossScope&&(!Object.hasOwn(f,'maxLossUsd')||f.account&&f.account!==account()))field('maxLossUsd').value=rememberedMaxLoss(activeMaxLossScope);
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');closeTicker();priceEditor.refresh();paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),currentInstrument()==='Futures'?'NQ':symbol.value||'SPX');try{if(v!==null)root.localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())root.localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if([...prices,...optionFields].some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 host.querySelector('[data-lotto-toggle]').onclick=()=>{const mode=field('lottoMode'),stress=field('stressedStopPct'),previous=field('lottoPreviousStressPct');if(mode.value==='true'){mode.value='';stress.value=previous.value;previous.value='';}else{previous.value=stress.value;mode.value='true';stress.value='100';}mode.dispatchEvent(new Event('change',{bubbles:true}));};
 // Target listeners must reset the override before the form captures/autosaves.
 for(const k of optionPriceFields){field(k).addEventListener('input',sizingEdited);field(k).addEventListener('change',sizingEdited);}
 field('lottoMode').addEventListener('change',sizingEdited);
 const qtyInput=field('tradeQuantity');
 // Target listeners run before the parent form captures its draft.
 qtyInput.addEventListener('focus',()=>{qtyEditing=true;qtyInput.select();});
 qtyInput.addEventListener('input',()=>{qtyEditing=true;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('change',()=>{qtyEditing=false;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('blur',()=>{qtyEditing=false;paint();});
 host.querySelector('[data-qty-auto]').onclick=()=>{qtyEditing=false;qtyInput.value='';qtyInput.dispatchEvent(new Event('change',{bubbles:true}));};
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
function installRangePriceWheels(host,{getSymbol,allowReference}){
 const names=['rangeUpper','rangeLower'];
 return mobilePriceEditor({host,field:n=>host.querySelector('[name="'+n+'"]'),getSymbol,allowReference,names,
  labels:{rangeUpper:'Relevant range · UB',rangeLower:'Relevant range · LB'},
  rememberNames:names,memoryField:n=>n,memoryNamespace:'dk-relevant-range-price-wheel-v1-',
  seedField:n=>n==='rangeUpper'?'rangeLower':'rangeUpper',referenceFirst:true,normalizeSeed:v=>v.replace(/,/g,''),dialogId:'dkRangePriceWheelTitle'});
}

/* Inline 12-hour reference editor; stored candle times remain HH:MM Eastern. */
const padTime=n=>String(n).padStart(2,'0');
function splitReferenceTime(t){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))return ['12','0','0','AM'];
 const h=Number(t.slice(0,2));return [padTime(h%12||12),t[3],t[4],h>=12?'PM':'AM'];
}
function referenceTime24(values){const [h,t,u,period]=values;return padTime(Number(h)%12+(period==='PM'?12:0))+':'+t+u;}
function installReferenceTime({host,date,time,getDay,getTime,onNow=null}){
 const doc=host.ownerDocument,inline=host.querySelector('[data-ref-inline-time]'),wheels=host.querySelector('[data-ref-time-wheels]'),preview=host.querySelector('[data-ref-time-preview]'),dateNav=host.querySelector('[data-ref-date-nav]'),periodButtons=Array.from(host.querySelectorAll('[data-ref-period]'));
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(Date.parse(d+'T12:00:00Z')).toISOString().slice(0,10)===d;
 let values=['12','0','0','AM'];
 function write(){time.value=referenceTime24(values);preview.textContent=Number(values[0])+':'+values[1]+values[2]+' '+values[3]+' ET';periodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.refPeriod===values[3])));}
 function render(seed){
  values=splitReferenceTime(seed);wheels.replaceChildren();
  const cols=[{choices:Array.from({length:12},(_,i)=>padTime(i+1)),name:'Hour'},{choices:['0','1','2','3','4','5'],name:'Minute tens'},{choices:digitChoices,name:'Minute units'}];
  cols.forEach((c,i)=>{if(i===1){const colon=doc.createElement('span');colon.className='dk-price-wheel-dot';colon.textContent=':';colon.setAttribute('aria-hidden','true');wheels.append(colon);}
   wheels.append(makeWheel(doc,c.choices,values[i],c.name,v=>{values[i]=v;write();}));});
  write();
 }
 function configure(){const enabled=mobileDevice(),currentDate=date.value;date.type=enabled?'text':'date';date.value=currentDate;date.inputMode=enabled?'text':'';date.placeholder=enabled?'YYYY-MM-DD':'';date.autocomplete='off';dateNav.hidden=!enabled;inline.hidden=false;time.hidden=true;}
 function reset(seed=null){configure();date.value=seed?.date||getDay();render(seed?.time||getTime());}
 function shift(n){const d=validDate(date.value)?date.value:getDay();date.value=new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
 dateNav.querySelector('[data-ref-date-prev]').addEventListener('click',()=>shift(-1));
 dateNav.querySelector('[data-ref-date-next]').addEventListener('click',()=>shift(1));
 dateNav.querySelector('[data-ref-date-trade]').addEventListener('click',()=>{date.value=getDay();});
 periodButtons.forEach(b=>b.addEventListener('click',()=>{values[3]=b.dataset.refPeriod;write();}));
 inline.querySelector('[data-ref-time-now]').addEventListener('click',()=>{onNow?.();render(getTime());});
 return {reset};
}

/* All custom modal backdrops use the same cancellation path as Escape.
   Existing cancel guards and save-on-dismiss price pickers stay authoritative.
   Require a full outside click, never a swipe that started inside a wheel. */
function isOutsideDialog(dialog,x,y){const r=dialog.getBoundingClientRect();return x<r.left||x>r.right||y<r.top||y>r.bottom;}
function installBackdropDismiss(doc){
 if(!doc||doc.__dkBackdropDismiss)return;doc.__dkBackdropDismiss=true;let start=null,release=null;
 const backdrop=e=>{const d=e.target;return d?.tagName==='DIALOG'&&d.open&&isOutsideDialog(d,e.clientX,e.clientY)?d:null;};
 doc.addEventListener('pointerdown',e=>{start=e.isPrimary!==false&&e.button===0?backdrop(e):null;release=null;},true);
 doc.addEventListener('pointerup',e=>{release=start&&backdrop(e)===start?start:null;},true);
 doc.addEventListener('pointercancel',()=>{start=null;release=null;},true);
 doc.addEventListener('click',e=>{const dialog=release;start=null;release=null;if(!dialog||backdrop(e)!==dialog)return;e.preventDefault();e.stopPropagation();
  const cancel=new Event('cancel',{cancelable:true});if(dialog.dispatchEvent(cancel)&&dialog.open)dialog.close();
 },true);
}
installBackdropDismiss(root.document);

root.DKTradePlan={mobilePriceEditor,optionRisk,supportIndex,geometry,containingBar,install,installRangePriceWheels,installReferenceTime,splitReferenceTime,referenceTime24,isOutsideDialog,installBackdropDismiss,priceWheelParts,priceWheelValue,dailyPriceReference,maxLossMemoryKey,maxLossMemoryReference,wheelSeed,validPlanNumber,planNumberSpec,recentTickerList,chooseRecentTicker};
})(typeof window==='undefined'?globalThis:window);
+plan.extraForNext.toFixed(2)+' for '+(plan.recommended+1):'';
  qty.setAttribute('aria-invalid',String(!!qtyOverride&&(!/^\d{1,9}$/.test(qtyOverride)||Number(qtyOverride)<=0||plan&&!plan.validOverride)));
  exposure.textContent=plan?(!plan.validOverride?'Enter a positive whole contract quantity.':'Planned stress loss $'+(Math.ceil(plan.plannedLoss*100-1e-8)/100).toFixed(2)+(plan.overBudget?' · OVER MAX LOSS':plan.quantity===0?' · USD max loss below one contract':'')):'Enter premium, stress % and max loss to size.';
  exposure.dataset.over=String(!!plan&&(plan.overBudget||!plan.validOverride||plan.quantity===0));
  // No second quantity, no "allowed QTY", and no extra confirmation.
  // Daily budget and risk overrun remain visible; stale/locked data is labelled.
  desk.hidden=!options||!risk?.deskStatus||risk.deskStatus==='confirmed'&&!risk.deskOver;
  desk.style.cssText='grid-column:1/-1;display:'+(desk.hidden?'none':'block')+';line-height:1.4;font-size:12px;color:#fcd34d';
  desk.textContent=risk?.deskStatus==='unverified'?'Desk budget unverified · quantity unchanged':risk?.deskStatus==='locked'?'Desk budget locked / under review · quantity unchanged':risk?.deskOver?'Exceeds Swing Desk risk budget · quantity unchanged':'';

  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying invalidation':'Execution stop')+' '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints',...optionPriceFields]){const input=field(k),bad=!validPlanNumber(input.value,planNumberSpec(k));input.setAttribute('aria-invalid',String(bad));if(options&&optionPriceFields.includes(k)&&bad)parts.push(k==='stressedStopPct'?'Stress loss must be >0 and ≤100%':k==='maxLossUsd'?'Enter valid positive max loss USD':'Premium entry must be >0 and ≤99.99');}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
  sizingSnapshot=sizingKey();
 }
 function sync(){priceEditor.refresh();const i=currentInstrument(),s=i==='Futures'?'NQ':normalizedTicker(symbol.value)||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?(recent[0]||'SPX'):s;setSymbol(next);if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;setSymbol(s);}
  // A normal account/instrument switch loads only that scope's preference.
  const scope=maxLossScope();if(scope!==activeMaxLossScope){if(allowMaxLossPreference())field('maxLossUsd').value=rememberedMaxLoss(scope);activeMaxLossScope=scope;}
  paint();
 }
 function load(f,{usePreference=true}={}){allowDailyReference=usePreference;activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':normalizedTicker(f.tradePlanSymbol)||recent[0]||'SPX';setSymbol(activeSymbol);
  for(const k of [...prices,...optionFields,'invalidationBasis'])field(k).value=k==='lottoMode'?(f[k]===true||f[k]==='true'?'true':''):(f[k]??'');
  qtyOverride=String(f.tradeQuantity??'').trim();qtyEditing=false;
  activeMaxLossScope=maxLossScope();
  // New forms inherit the last explicit USD plan for this account. A saved
  // draft's explicit value (including a blank) wins; historical edits are isolated.
  if(allowMaxLossPreference()&&activeMaxLossScope&&(!Object.hasOwn(f,'maxLossUsd')||f.account&&f.account!==account()))field('maxLossUsd').value=rememberedMaxLoss(activeMaxLossScope);
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');closeTicker();priceEditor.refresh();paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),currentInstrument()==='Futures'?'NQ':symbol.value||'SPX');try{if(v!==null)root.localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())root.localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if([...prices,...optionFields].some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 host.querySelector('[data-lotto-toggle]').onclick=()=>{const mode=field('lottoMode'),stress=field('stressedStopPct'),previous=field('lottoPreviousStressPct');if(mode.value==='true'){mode.value='';stress.value=previous.value;previous.value='';}else{previous.value=stress.value;mode.value='true';stress.value='100';}mode.dispatchEvent(new Event('change',{bubbles:true}));};
 // Target listeners must reset the override before the form captures/autosaves.
 for(const k of optionPriceFields){field(k).addEventListener('input',sizingEdited);field(k).addEventListener('change',sizingEdited);}
 field('lottoMode').addEventListener('change',sizingEdited);
 const qtyInput=field('tradeQuantity');
 // Target listeners run before the parent form captures its draft.
 qtyInput.addEventListener('focus',()=>{qtyEditing=true;qtyInput.select();});
 qtyInput.addEventListener('input',()=>{qtyEditing=true;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('change',()=>{qtyEditing=false;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('blur',()=>{qtyEditing=false;paint();});
 host.querySelector('[data-qty-auto]').onclick=()=>{qtyEditing=false;qtyInput.value='';qtyInput.dispatchEvent(new Event('change',{bubbles:true}));};
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
function installRangePriceWheels(host,{getSymbol,allowReference}){
 const names=['rangeUpper','rangeLower'];
 return mobilePriceEditor({host,field:n=>host.querySelector('[name="'+n+'"]'),getSymbol,allowReference,names,
  labels:{rangeUpper:'Relevant range · UB',rangeLower:'Relevant range · LB'},
  rememberNames:names,memoryField:n=>n,memoryNamespace:'dk-relevant-range-price-wheel-v1-',
  seedField:n=>n==='rangeUpper'?'rangeLower':'rangeUpper',referenceFirst:true,normalizeSeed:v=>v.replace(/,/g,''),dialogId:'dkRangePriceWheelTitle'});
}

/* Inline 12-hour reference editor; stored candle times remain HH:MM Eastern. */
const padTime=n=>String(n).padStart(2,'0');
function splitReferenceTime(t){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))return ['12','0','0','AM'];
 const h=Number(t.slice(0,2));return [padTime(h%12||12),t[3],t[4],h>=12?'PM':'AM'];
}
function referenceTime24(values){const [h,t,u,period]=values;return padTime(Number(h)%12+(period==='PM'?12:0))+':'+t+u;}
function installReferenceTime({host,date,time,getDay,getTime,onNow=null}){
 const doc=host.ownerDocument,inline=host.querySelector('[data-ref-inline-time]'),wheels=host.querySelector('[data-ref-time-wheels]'),preview=host.querySelector('[data-ref-time-preview]'),dateNav=host.querySelector('[data-ref-date-nav]'),periodButtons=Array.from(host.querySelectorAll('[data-ref-period]'));
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(Date.parse(d+'T12:00:00Z')).toISOString().slice(0,10)===d;
 let values=['12','0','0','AM'];
 function write(){time.value=referenceTime24(values);preview.textContent=Number(values[0])+':'+values[1]+values[2]+' '+values[3]+' ET';periodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.refPeriod===values[3])));}
 function render(seed){
  values=splitReferenceTime(seed);wheels.replaceChildren();
  const cols=[{choices:Array.from({length:12},(_,i)=>padTime(i+1)),name:'Hour'},{choices:['0','1','2','3','4','5'],name:'Minute tens'},{choices:digitChoices,name:'Minute units'}];
  cols.forEach((c,i)=>{if(i===1){const colon=doc.createElement('span');colon.className='dk-price-wheel-dot';colon.textContent=':';colon.setAttribute('aria-hidden','true');wheels.append(colon);}
   wheels.append(makeWheel(doc,c.choices,values[i],c.name,v=>{values[i]=v;write();}));});
  write();
 }
 function configure(){const enabled=mobileDevice(),currentDate=date.value;date.type=enabled?'text':'date';date.value=currentDate;date.inputMode=enabled?'text':'';date.placeholder=enabled?'YYYY-MM-DD':'';date.autocomplete='off';dateNav.hidden=!enabled;inline.hidden=false;time.hidden=true;}
 function reset(seed=null){configure();date.value=seed?.date||getDay();render(seed?.time||getTime());}
 function shift(n){const d=validDate(date.value)?date.value:getDay();date.value=new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
 dateNav.querySelector('[data-ref-date-prev]').addEventListener('click',()=>shift(-1));
 dateNav.querySelector('[data-ref-date-next]').addEventListener('click',()=>shift(1));
 dateNav.querySelector('[data-ref-date-trade]').addEventListener('click',()=>{date.value=getDay();});
 periodButtons.forEach(b=>b.addEventListener('click',()=>{values[3]=b.dataset.refPeriod;write();}));
 inline.querySelector('[data-ref-time-now]').addEventListener('click',()=>{onNow?.();render(getTime());});
 return {reset};
}

/* All custom modal backdrops use the same cancellation path as Escape.
   Existing cancel guards and save-on-dismiss price pickers stay authoritative.
   Require a full outside click, never a swipe that started inside a wheel. */
function isOutsideDialog(dialog,x,y){const r=dialog.getBoundingClientRect();return x<r.left||x>r.right||y<r.top||y>r.bottom;}
function installBackdropDismiss(doc){
 if(!doc||doc.__dkBackdropDismiss)return;doc.__dkBackdropDismiss=true;let start=null,release=null;
 const backdrop=e=>{const d=e.target;return d?.tagName==='DIALOG'&&d.open&&isOutsideDialog(d,e.clientX,e.clientY)?d:null;};
 doc.addEventListener('pointerdown',e=>{start=e.isPrimary!==false&&e.button===0?backdrop(e):null;release=null;},true);
 doc.addEventListener('pointerup',e=>{release=start&&backdrop(e)===start?start:null;},true);
 doc.addEventListener('pointercancel',()=>{start=null;release=null;},true);
 doc.addEventListener('click',e=>{const dialog=release;start=null;release=null;if(!dialog||backdrop(e)!==dialog)return;e.preventDefault();e.stopPropagation();
  const cancel=new Event('cancel',{cancelable:true});if(dialog.dispatchEvent(cancel)&&dialog.open)dialog.close();
 },true);
}
installBackdropDismiss(root.document);

root.DKTradePlan={mobilePriceEditor,optionRisk,supportIndex,geometry,containingBar,install,installRangePriceWheels,installReferenceTime,splitReferenceTime,referenceTime24,isOutsideDialog,installBackdropDismiss,priceWheelParts,priceWheelValue,dailyPriceReference,maxLossMemoryKey,maxLossMemoryReference,wheelSeed,validPlanNumber,planNumberSpec,recentTickerList,chooseRecentTicker};
})(typeof window==='undefined'?globalThis:window);
+risk.deskExceededCad.toFixed(2)+' over';desk.append(amount);}

  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying invalidation':'Execution stop')+' '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints',...optionPriceFields]){const input=field(k),bad=!validPlanNumber(input.value,planNumberSpec(k));input.setAttribute('aria-invalid',String(bad));if(options&&optionPriceFields.includes(k)&&bad)parts.push(k==='stressedStopPct'?'Stress loss must be >0 and ≤100%':k==='maxLossUsd'?'Enter valid positive max loss USD':'Premium entry must be >0 and ≤99.99');}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
  sizingSnapshot=sizingKey();
 }
 function sync(){priceEditor.refresh();const i=currentInstrument(),s=i==='Futures'?'NQ':normalizedTicker(symbol.value)||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?(recent[0]||'SPX'):s;setSymbol(next);if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;setSymbol(s);}
  // A normal account/instrument switch loads only that scope's preference.
  const scope=maxLossScope();if(scope!==activeMaxLossScope){if(allowMaxLossPreference())field('maxLossUsd').value=rememberedMaxLoss(scope);activeMaxLossScope=scope;}
  paint();
 }
 function load(f,{usePreference=true}={}){allowDailyReference=usePreference;activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':normalizedTicker(f.tradePlanSymbol)||recent[0]||'SPX';setSymbol(activeSymbol);
  for(const k of [...prices,...optionFields,'invalidationBasis'])field(k).value=k==='lottoMode'?(f[k]===true||f[k]==='true'?'true':''):(f[k]??'');
  qtyOverride=String(f.tradeQuantity??'').trim();qtyEditing=false;
  activeMaxLossScope=maxLossScope();
  // New forms inherit the last explicit USD plan for this account. A saved
  // draft's explicit value (including a blank) wins; historical edits are isolated.
  if(allowMaxLossPreference()&&activeMaxLossScope&&(!Object.hasOwn(f,'maxLossUsd')||f.account&&f.account!==account()))field('maxLossUsd').value=rememberedMaxLoss(activeMaxLossScope);
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');closeTicker();priceEditor.refresh();paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),currentInstrument()==='Futures'?'NQ':symbol.value||'SPX');try{if(v!==null)root.localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())root.localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if([...prices,...optionFields].some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 host.querySelector('[data-lotto-toggle]').onclick=()=>{const mode=field('lottoMode'),stress=field('stressedStopPct'),previous=field('lottoPreviousStressPct');if(mode.value==='true'){mode.value='';stress.value=previous.value;previous.value='';}else{previous.value=stress.value;mode.value='true';stress.value='100';}mode.dispatchEvent(new Event('change',{bubbles:true}));};
 // Target listeners must reset the override before the form captures/autosaves.
 for(const k of optionPriceFields){field(k).addEventListener('input',sizingEdited);field(k).addEventListener('change',sizingEdited);}
 field('lottoMode').addEventListener('change',sizingEdited);
 const qtyInput=field('tradeQuantity');
 // Target listeners run before the parent form captures its draft.
 qtyInput.addEventListener('focus',()=>{qtyEditing=true;qtyInput.select();});
 qtyInput.addEventListener('input',()=>{qtyEditing=true;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('change',()=>{qtyEditing=false;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('blur',()=>{qtyEditing=false;paint();});
 host.querySelector('[data-qty-auto]').onclick=()=>{qtyEditing=false;qtyInput.value='';qtyInput.dispatchEvent(new Event('change',{bubbles:true}));};
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
function installRangePriceWheels(host,{getSymbol,allowReference}){
 const names=['rangeUpper','rangeLower'];
 return mobilePriceEditor({host,field:n=>host.querySelector('[name="'+n+'"]'),getSymbol,allowReference,names,
  labels:{rangeUpper:'Relevant range · UB',rangeLower:'Relevant range · LB'},
  rememberNames:names,memoryField:n=>n,memoryNamespace:'dk-relevant-range-price-wheel-v1-',
  seedField:n=>n==='rangeUpper'?'rangeLower':'rangeUpper',referenceFirst:true,normalizeSeed:v=>v.replace(/,/g,''),dialogId:'dkRangePriceWheelTitle'});
}

/* Inline 12-hour reference editor; stored candle times remain HH:MM Eastern. */
const padTime=n=>String(n).padStart(2,'0');
function splitReferenceTime(t){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))return ['12','0','0','AM'];
 const h=Number(t.slice(0,2));return [padTime(h%12||12),t[3],t[4],h>=12?'PM':'AM'];
}
function referenceTime24(values){const [h,t,u,period]=values;return padTime(Number(h)%12+(period==='PM'?12:0))+':'+t+u;}
function installReferenceTime({host,date,time,getDay,getTime,onNow=null}){
 const doc=host.ownerDocument,inline=host.querySelector('[data-ref-inline-time]'),wheels=host.querySelector('[data-ref-time-wheels]'),preview=host.querySelector('[data-ref-time-preview]'),dateNav=host.querySelector('[data-ref-date-nav]'),periodButtons=Array.from(host.querySelectorAll('[data-ref-period]'));
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(Date.parse(d+'T12:00:00Z')).toISOString().slice(0,10)===d;
 let values=['12','0','0','AM'];
 function write(){time.value=referenceTime24(values);preview.textContent=Number(values[0])+':'+values[1]+values[2]+' '+values[3]+' ET';periodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.refPeriod===values[3])));}
 function render(seed){
  values=splitReferenceTime(seed);wheels.replaceChildren();
  const cols=[{choices:Array.from({length:12},(_,i)=>padTime(i+1)),name:'Hour'},{choices:['0','1','2','3','4','5'],name:'Minute tens'},{choices:digitChoices,name:'Minute units'}];
  cols.forEach((c,i)=>{if(i===1){const colon=doc.createElement('span');colon.className='dk-price-wheel-dot';colon.textContent=':';colon.setAttribute('aria-hidden','true');wheels.append(colon);}
   wheels.append(makeWheel(doc,c.choices,values[i],c.name,v=>{values[i]=v;write();}));});
  write();
 }
 function configure(){const enabled=mobileDevice(),currentDate=date.value;date.type=enabled?'text':'date';date.value=currentDate;date.inputMode=enabled?'text':'';date.placeholder=enabled?'YYYY-MM-DD':'';date.autocomplete='off';dateNav.hidden=!enabled;inline.hidden=false;time.hidden=true;}
 function reset(seed=null){configure();date.value=seed?.date||getDay();render(seed?.time||getTime());}
 function shift(n){const d=validDate(date.value)?date.value:getDay();date.value=new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
 dateNav.querySelector('[data-ref-date-prev]').addEventListener('click',()=>shift(-1));
 dateNav.querySelector('[data-ref-date-next]').addEventListener('click',()=>shift(1));
 dateNav.querySelector('[data-ref-date-trade]').addEventListener('click',()=>{date.value=getDay();});
 periodButtons.forEach(b=>b.addEventListener('click',()=>{values[3]=b.dataset.refPeriod;write();}));
 inline.querySelector('[data-ref-time-now]').addEventListener('click',()=>{onNow?.();render(getTime());});
 return {reset};
}

/* All custom modal backdrops use the same cancellation path as Escape.
   Existing cancel guards and save-on-dismiss price pickers stay authoritative.
   Require a full outside click, never a swipe that started inside a wheel. */
function isOutsideDialog(dialog,x,y){const r=dialog.getBoundingClientRect();return x<r.left||x>r.right||y<r.top||y>r.bottom;}
function installBackdropDismiss(doc){
 if(!doc||doc.__dkBackdropDismiss)return;doc.__dkBackdropDismiss=true;let start=null,release=null;
 const backdrop=e=>{const d=e.target;return d?.tagName==='DIALOG'&&d.open&&isOutsideDialog(d,e.clientX,e.clientY)?d:null;};
 doc.addEventListener('pointerdown',e=>{start=e.isPrimary!==false&&e.button===0?backdrop(e):null;release=null;},true);
 doc.addEventListener('pointerup',e=>{release=start&&backdrop(e)===start?start:null;},true);
 doc.addEventListener('pointercancel',()=>{start=null;release=null;},true);
 doc.addEventListener('click',e=>{const dialog=release;start=null;release=null;if(!dialog||backdrop(e)!==dialog)return;e.preventDefault();e.stopPropagation();
  const cancel=new Event('cancel',{cancelable:true});if(dialog.dispatchEvent(cancel)&&dialog.open)dialog.close();
 },true);
}
installBackdropDismiss(root.document);

root.DKTradePlan={mobilePriceEditor,optionRisk,supportIndex,geometry,containingBar,install,installRangePriceWheels,installReferenceTime,splitReferenceTime,referenceTime24,isOutsideDialog,installBackdropDismiss,priceWheelParts,priceWheelValue,dailyPriceReference,maxLossMemoryKey,maxLossMemoryReference,wheelSeed,validPlanNumber,planNumberSpec,recentTickerList,chooseRecentTicker};
})(typeof window==='undefined'?globalThis:window);
+plan.extraForNext.toFixed(2)+' for '+(plan.recommended+1):'';
  qty.setAttribute('aria-invalid',String(!!qtyOverride&&(!/^\d{1,9}$/.test(qtyOverride)||Number(qtyOverride)<=0||plan&&!plan.validOverride)));
  exposure.textContent=plan?(!plan.validOverride?'Enter a positive whole contract quantity.':'Planned stress loss $'+(Math.ceil(plan.plannedLoss*100-1e-8)/100).toFixed(2)+(plan.overBudget?' · OVER MAX LOSS':plan.quantity===0?' · USD max loss below one contract':'')):'Enter premium, stress % and max loss to size.';
  exposure.dataset.over=String(!!plan&&(plan.overBudget||!plan.validOverride||plan.quantity===0));
  // No second quantity, no "allowed QTY", and no extra confirmation.
  // Daily budget and risk overrun remain visible; stale/locked data is labelled.
  desk.hidden=!options||!risk?.deskStatus||risk.deskStatus==='confirmed'&&!risk.deskOver;
  desk.style.cssText='grid-column:1/-1;display:'+(desk.hidden?'none':'block')+';line-height:1.4;font-size:12px;color:#fcd34d';
  desk.textContent=risk?.deskStatus==='unverified'?'Desk budget unverified · quantity unchanged':risk?.deskStatus==='locked'?'Desk budget locked / under review · quantity unchanged':risk?.deskOver?'Exceeds Swing Desk risk budget · quantity unchanged':'';

  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying invalidation':'Execution stop')+' '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints',...optionPriceFields]){const input=field(k),bad=!validPlanNumber(input.value,planNumberSpec(k));input.setAttribute('aria-invalid',String(bad));if(options&&optionPriceFields.includes(k)&&bad)parts.push(k==='stressedStopPct'?'Stress loss must be >0 and ≤100%':k==='maxLossUsd'?'Enter valid positive max loss USD':'Premium entry must be >0 and ≤99.99');}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
  sizingSnapshot=sizingKey();
 }
 function sync(){priceEditor.refresh();const i=currentInstrument(),s=i==='Futures'?'NQ':normalizedTicker(symbol.value)||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?(recent[0]||'SPX'):s;setSymbol(next);if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;setSymbol(s);}
  // A normal account/instrument switch loads only that scope's preference.
  const scope=maxLossScope();if(scope!==activeMaxLossScope){if(allowMaxLossPreference())field('maxLossUsd').value=rememberedMaxLoss(scope);activeMaxLossScope=scope;}
  paint();
 }
 function load(f,{usePreference=true}={}){allowDailyReference=usePreference;activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':normalizedTicker(f.tradePlanSymbol)||recent[0]||'SPX';setSymbol(activeSymbol);
  for(const k of [...prices,...optionFields,'invalidationBasis'])field(k).value=k==='lottoMode'?(f[k]===true||f[k]==='true'?'true':''):(f[k]??'');
  qtyOverride=String(f.tradeQuantity??'').trim();qtyEditing=false;
  activeMaxLossScope=maxLossScope();
  // New forms inherit the last explicit USD plan for this account. A saved
  // draft's explicit value (including a blank) wins; historical edits are isolated.
  if(allowMaxLossPreference()&&activeMaxLossScope&&(!Object.hasOwn(f,'maxLossUsd')||f.account&&f.account!==account()))field('maxLossUsd').value=rememberedMaxLoss(activeMaxLossScope);
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');closeTicker();priceEditor.refresh();paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),currentInstrument()==='Futures'?'NQ':symbol.value||'SPX');try{if(v!==null)root.localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())root.localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if([...prices,...optionFields].some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 host.querySelector('[data-lotto-toggle]').onclick=()=>{const mode=field('lottoMode'),stress=field('stressedStopPct'),previous=field('lottoPreviousStressPct');if(mode.value==='true'){mode.value='';stress.value=previous.value;previous.value='';}else{previous.value=stress.value;mode.value='true';stress.value='100';}mode.dispatchEvent(new Event('change',{bubbles:true}));};
 // Target listeners must reset the override before the form captures/autosaves.
 for(const k of optionPriceFields){field(k).addEventListener('input',sizingEdited);field(k).addEventListener('change',sizingEdited);}
 field('lottoMode').addEventListener('change',sizingEdited);
 const qtyInput=field('tradeQuantity');
 // Target listeners run before the parent form captures its draft.
 qtyInput.addEventListener('focus',()=>{qtyEditing=true;qtyInput.select();});
 qtyInput.addEventListener('input',()=>{qtyEditing=true;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('change',()=>{qtyEditing=false;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('blur',()=>{qtyEditing=false;paint();});
 host.querySelector('[data-qty-auto]').onclick=()=>{qtyEditing=false;qtyInput.value='';qtyInput.dispatchEvent(new Event('change',{bubbles:true}));};
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
function installRangePriceWheels(host,{getSymbol,allowReference}){
 const names=['rangeUpper','rangeLower'];
 return mobilePriceEditor({host,field:n=>host.querySelector('[name="'+n+'"]'),getSymbol,allowReference,names,
  labels:{rangeUpper:'Relevant range · UB',rangeLower:'Relevant range · LB'},
  rememberNames:names,memoryField:n=>n,memoryNamespace:'dk-relevant-range-price-wheel-v1-',
  seedField:n=>n==='rangeUpper'?'rangeLower':'rangeUpper',referenceFirst:true,normalizeSeed:v=>v.replace(/,/g,''),dialogId:'dkRangePriceWheelTitle'});
}

/* Inline 12-hour reference editor; stored candle times remain HH:MM Eastern. */
const padTime=n=>String(n).padStart(2,'0');
function splitReferenceTime(t){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))return ['12','0','0','AM'];
 const h=Number(t.slice(0,2));return [padTime(h%12||12),t[3],t[4],h>=12?'PM':'AM'];
}
function referenceTime24(values){const [h,t,u,period]=values;return padTime(Number(h)%12+(period==='PM'?12:0))+':'+t+u;}
function installReferenceTime({host,date,time,getDay,getTime,onNow=null}){
 const doc=host.ownerDocument,inline=host.querySelector('[data-ref-inline-time]'),wheels=host.querySelector('[data-ref-time-wheels]'),preview=host.querySelector('[data-ref-time-preview]'),dateNav=host.querySelector('[data-ref-date-nav]'),periodButtons=Array.from(host.querySelectorAll('[data-ref-period]'));
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(Date.parse(d+'T12:00:00Z')).toISOString().slice(0,10)===d;
 let values=['12','0','0','AM'];
 function write(){time.value=referenceTime24(values);preview.textContent=Number(values[0])+':'+values[1]+values[2]+' '+values[3]+' ET';periodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.refPeriod===values[3])));}
 function render(seed){
  values=splitReferenceTime(seed);wheels.replaceChildren();
  const cols=[{choices:Array.from({length:12},(_,i)=>padTime(i+1)),name:'Hour'},{choices:['0','1','2','3','4','5'],name:'Minute tens'},{choices:digitChoices,name:'Minute units'}];
  cols.forEach((c,i)=>{if(i===1){const colon=doc.createElement('span');colon.className='dk-price-wheel-dot';colon.textContent=':';colon.setAttribute('aria-hidden','true');wheels.append(colon);}
   wheels.append(makeWheel(doc,c.choices,values[i],c.name,v=>{values[i]=v;write();}));});
  write();
 }
 function configure(){const enabled=mobileDevice(),currentDate=date.value;date.type=enabled?'text':'date';date.value=currentDate;date.inputMode=enabled?'text':'';date.placeholder=enabled?'YYYY-MM-DD':'';date.autocomplete='off';dateNav.hidden=!enabled;inline.hidden=false;time.hidden=true;}
 function reset(seed=null){configure();date.value=seed?.date||getDay();render(seed?.time||getTime());}
 function shift(n){const d=validDate(date.value)?date.value:getDay();date.value=new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
 dateNav.querySelector('[data-ref-date-prev]').addEventListener('click',()=>shift(-1));
 dateNav.querySelector('[data-ref-date-next]').addEventListener('click',()=>shift(1));
 dateNav.querySelector('[data-ref-date-trade]').addEventListener('click',()=>{date.value=getDay();});
 periodButtons.forEach(b=>b.addEventListener('click',()=>{values[3]=b.dataset.refPeriod;write();}));
 inline.querySelector('[data-ref-time-now]').addEventListener('click',()=>{onNow?.();render(getTime());});
 return {reset};
}

/* All custom modal backdrops use the same cancellation path as Escape.
   Existing cancel guards and save-on-dismiss price pickers stay authoritative.
   Require a full outside click, never a swipe that started inside a wheel. */
function isOutsideDialog(dialog,x,y){const r=dialog.getBoundingClientRect();return x<r.left||x>r.right||y<r.top||y>r.bottom;}
function installBackdropDismiss(doc){
 if(!doc||doc.__dkBackdropDismiss)return;doc.__dkBackdropDismiss=true;let start=null,release=null;
 const backdrop=e=>{const d=e.target;return d?.tagName==='DIALOG'&&d.open&&isOutsideDialog(d,e.clientX,e.clientY)?d:null;};
 doc.addEventListener('pointerdown',e=>{start=e.isPrimary!==false&&e.button===0?backdrop(e):null;release=null;},true);
 doc.addEventListener('pointerup',e=>{release=start&&backdrop(e)===start?start:null;},true);
 doc.addEventListener('pointercancel',()=>{start=null;release=null;},true);
 doc.addEventListener('click',e=>{const dialog=release;start=null;release=null;if(!dialog||backdrop(e)!==dialog)return;e.preventDefault();e.stopPropagation();
  const cancel=new Event('cancel',{cancelable:true});if(dialog.dispatchEvent(cancel)&&dialog.open)dialog.close();
 },true);
}
installBackdropDismiss(root.document);

root.DKTradePlan={mobilePriceEditor,optionRisk,supportIndex,geometry,containingBar,install,installRangePriceWheels,installReferenceTime,splitReferenceTime,referenceTime24,isOutsideDialog,installBackdropDismiss,priceWheelParts,priceWheelValue,dailyPriceReference,maxLossMemoryKey,maxLossMemoryReference,wheelSeed,validPlanNumber,planNumberSpec,recentTickerList,chooseRecentTicker};
})(typeof window==='undefined'?globalThis:window);
+(Math.ceil(plan.plannedLoss*100-1e-8)/100).toFixed(2)+' USD'+(plan.overBudget?' · OVER MAX':plan.quantity===0?' · below 1 contract':'')):'—';
  exposure.dataset.over=String(!!plan&&(plan.overBudget||!plan.validOverride||plan.quantity===0));
  // No second quantity, no "allowed QTY", and no extra confirmation.
  // Daily budget and risk overrun remain visible; stale/locked data is labelled.
  desk.hidden=!options||!risk?.deskStatus||risk.deskStatus==='confirmed'&&!risk.deskOver;
  desk.style.cssText='grid-column:1/-1;display:'+(desk.hidden?'none':'block')+';line-height:1.4;font-size:12px;color:#fcd34d';
  desk.textContent=risk?.deskStatus==='unverified'?'Desk budget unverified · quantity unchanged':risk?.deskStatus==='locked'?'Desk budget locked / under review · quantity unchanged':risk?.deskOver?'Exceeds Swing Desk risk budget · quantity unchanged':'';

  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying invalidation':'Execution stop')+' '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints',...optionPriceFields]){const input=field(k),bad=!validPlanNumber(input.value,planNumberSpec(k));input.setAttribute('aria-invalid',String(bad));if(options&&optionPriceFields.includes(k)&&bad)parts.push(k==='stressedStopPct'?'Stress loss must be >0 and ≤100%':k==='maxLossUsd'?'Enter valid positive max loss USD':'Premium entry must be >0 and ≤99.99');}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
  sizingSnapshot=sizingKey();
 }
 function sync(){priceEditor.refresh();const i=currentInstrument(),s=i==='Futures'?'NQ':normalizedTicker(symbol.value)||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?(recent[0]||'SPX'):s;setSymbol(next);if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;setSymbol(s);}
  // A normal account/instrument switch loads only that scope's preference.
  const scope=maxLossScope();if(scope!==activeMaxLossScope){if(allowMaxLossPreference())field('maxLossUsd').value=rememberedMaxLoss(scope);activeMaxLossScope=scope;}
  paint();
 }
 function load(f,{usePreference=true}={}){allowDailyReference=usePreference;activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':normalizedTicker(f.tradePlanSymbol)||recent[0]||'SPX';setSymbol(activeSymbol);
  for(const k of [...prices,...optionFields,'invalidationBasis'])field(k).value=k==='lottoMode'?(f[k]===true||f[k]==='true'?'true':''):(f[k]??'');
  qtyOverride=String(f.tradeQuantity??'').trim();qtyEditing=false;
  activeMaxLossScope=maxLossScope();
  // New forms inherit the last explicit USD plan for this account. A saved
  // draft's explicit value (including a blank) wins; historical edits are isolated.
  if(allowMaxLossPreference()&&activeMaxLossScope&&(!Object.hasOwn(f,'maxLossUsd')||f.account&&f.account!==account()))field('maxLossUsd').value=rememberedMaxLoss(activeMaxLossScope);
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');closeTicker();priceEditor.refresh();paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),currentInstrument()==='Futures'?'NQ':symbol.value||'SPX');try{if(v!==null)root.localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())root.localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if([...prices,...optionFields].some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 host.querySelector('[data-lotto-toggle]').onclick=()=>{const mode=field('lottoMode'),stress=field('stressedStopPct'),previous=field('lottoPreviousStressPct');if(mode.value==='true'){mode.value='';stress.value=previous.value;previous.value='';}else{previous.value=stress.value;mode.value='true';stress.value='100';}mode.dispatchEvent(new Event('change',{bubbles:true}));};
 // Target listeners must reset the override before the form captures/autosaves.
 for(const k of optionPriceFields){field(k).addEventListener('input',sizingEdited);field(k).addEventListener('change',sizingEdited);}
 field('lottoMode').addEventListener('change',sizingEdited);
 const qtyInput=field('tradeQuantity');
 // Target listeners run before the parent form captures its draft.
 qtyInput.addEventListener('focus',()=>{qtyEditing=true;qtyInput.select();});
 qtyInput.addEventListener('input',()=>{qtyEditing=true;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('change',()=>{qtyEditing=false;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('blur',()=>{qtyEditing=false;paint();});
 host.querySelector('[data-qty-auto]').onclick=()=>{qtyEditing=false;qtyInput.value='';qtyInput.dispatchEvent(new Event('change',{bubbles:true}));};
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
function installRangePriceWheels(host,{getSymbol,allowReference}){
 const names=['rangeUpper','rangeLower'];
 return mobilePriceEditor({host,field:n=>host.querySelector('[name="'+n+'"]'),getSymbol,allowReference,names,
  labels:{rangeUpper:'Relevant range · UB',rangeLower:'Relevant range · LB'},
  rememberNames:names,memoryField:n=>n,memoryNamespace:'dk-relevant-range-price-wheel-v1-',
  seedField:n=>n==='rangeUpper'?'rangeLower':'rangeUpper',referenceFirst:true,normalizeSeed:v=>v.replace(/,/g,''),dialogId:'dkRangePriceWheelTitle'});
}

/* Inline 12-hour reference editor; stored candle times remain HH:MM Eastern. */
const padTime=n=>String(n).padStart(2,'0');
function splitReferenceTime(t){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))return ['12','0','0','AM'];
 const h=Number(t.slice(0,2));return [padTime(h%12||12),t[3],t[4],h>=12?'PM':'AM'];
}
function referenceTime24(values){const [h,t,u,period]=values;return padTime(Number(h)%12+(period==='PM'?12:0))+':'+t+u;}
function installReferenceTime({host,date,time,getDay,getTime,onNow=null}){
 const doc=host.ownerDocument,inline=host.querySelector('[data-ref-inline-time]'),wheels=host.querySelector('[data-ref-time-wheels]'),preview=host.querySelector('[data-ref-time-preview]'),dateNav=host.querySelector('[data-ref-date-nav]'),periodButtons=Array.from(host.querySelectorAll('[data-ref-period]'));
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(Date.parse(d+'T12:00:00Z')).toISOString().slice(0,10)===d;
 let values=['12','0','0','AM'];
 function write(){time.value=referenceTime24(values);preview.textContent=Number(values[0])+':'+values[1]+values[2]+' '+values[3]+' ET';periodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.refPeriod===values[3])));}
 function render(seed){
  values=splitReferenceTime(seed);wheels.replaceChildren();
  const cols=[{choices:Array.from({length:12},(_,i)=>padTime(i+1)),name:'Hour'},{choices:['0','1','2','3','4','5'],name:'Minute tens'},{choices:digitChoices,name:'Minute units'}];
  cols.forEach((c,i)=>{if(i===1){const colon=doc.createElement('span');colon.className='dk-price-wheel-dot';colon.textContent=':';colon.setAttribute('aria-hidden','true');wheels.append(colon);}
   wheels.append(makeWheel(doc,c.choices,values[i],c.name,v=>{values[i]=v;write();}));});
  write();
 }
 function configure(){const enabled=mobileDevice(),currentDate=date.value;date.type=enabled?'text':'date';date.value=currentDate;date.inputMode=enabled?'text':'';date.placeholder=enabled?'YYYY-MM-DD':'';date.autocomplete='off';dateNav.hidden=!enabled;inline.hidden=false;time.hidden=true;}
 function reset(seed=null){configure();date.value=seed?.date||getDay();render(seed?.time||getTime());}
 function shift(n){const d=validDate(date.value)?date.value:getDay();date.value=new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
 dateNav.querySelector('[data-ref-date-prev]').addEventListener('click',()=>shift(-1));
 dateNav.querySelector('[data-ref-date-next]').addEventListener('click',()=>shift(1));
 dateNav.querySelector('[data-ref-date-trade]').addEventListener('click',()=>{date.value=getDay();});
 periodButtons.forEach(b=>b.addEventListener('click',()=>{values[3]=b.dataset.refPeriod;write();}));
 inline.querySelector('[data-ref-time-now]').addEventListener('click',()=>{onNow?.();render(getTime());});
 return {reset};
}

/* All custom modal backdrops use the same cancellation path as Escape.
   Existing cancel guards and save-on-dismiss price pickers stay authoritative.
   Require a full outside click, never a swipe that started inside a wheel. */
function isOutsideDialog(dialog,x,y){const r=dialog.getBoundingClientRect();return x<r.left||x>r.right||y<r.top||y>r.bottom;}
function installBackdropDismiss(doc){
 if(!doc||doc.__dkBackdropDismiss)return;doc.__dkBackdropDismiss=true;let start=null,release=null;
 const backdrop=e=>{const d=e.target;return d?.tagName==='DIALOG'&&d.open&&isOutsideDialog(d,e.clientX,e.clientY)?d:null;};
 doc.addEventListener('pointerdown',e=>{start=e.isPrimary!==false&&e.button===0?backdrop(e):null;release=null;},true);
 doc.addEventListener('pointerup',e=>{release=start&&backdrop(e)===start?start:null;},true);
 doc.addEventListener('pointercancel',()=>{start=null;release=null;},true);
 doc.addEventListener('click',e=>{const dialog=release;start=null;release=null;if(!dialog||backdrop(e)!==dialog)return;e.preventDefault();e.stopPropagation();
  const cancel=new Event('cancel',{cancelable:true});if(dialog.dispatchEvent(cancel)&&dialog.open)dialog.close();
 },true);
}
installBackdropDismiss(root.document);

root.DKTradePlan={mobilePriceEditor,optionRisk,supportIndex,geometry,containingBar,install,installRangePriceWheels,installReferenceTime,splitReferenceTime,referenceTime24,isOutsideDialog,installBackdropDismiss,priceWheelParts,priceWheelValue,dailyPriceReference,maxLossMemoryKey,maxLossMemoryReference,wheelSeed,validPlanNumber,planNumberSpec,recentTickerList,chooseRecentTicker};
})(typeof window==='undefined'?globalThis:window);
+plan.extraForNext.toFixed(2)+' for '+(plan.recommended+1):'';
  qty.setAttribute('aria-invalid',String(!!qtyOverride&&(!/^\d{1,9}$/.test(qtyOverride)||Number(qtyOverride)<=0||plan&&!plan.validOverride)));
  exposure.textContent=plan?(!plan.validOverride?'Enter a positive whole contract quantity.':'Planned stress loss $'+(Math.ceil(plan.plannedLoss*100-1e-8)/100).toFixed(2)+(plan.overBudget?' · OVER MAX LOSS':plan.quantity===0?' · USD max loss below one contract':'')):'Enter premium, stress % and max loss to size.';
  exposure.dataset.over=String(!!plan&&(plan.overBudget||!plan.validOverride||plan.quantity===0));
  // No second quantity, no "allowed QTY", and no extra confirmation.
  // Daily budget and risk overrun remain visible; stale/locked data is labelled.
  desk.hidden=!options||!risk?.deskStatus||risk.deskStatus==='confirmed'&&!risk.deskOver;
  desk.style.cssText='grid-column:1/-1;display:'+(desk.hidden?'none':'block')+';line-height:1.4;font-size:12px;color:#fcd34d';
  desk.textContent=risk?.deskStatus==='unverified'?'Desk budget unverified · quantity unchanged':risk?.deskStatus==='locked'?'Desk budget locked / under review · quantity unchanged':risk?.deskOver?'Exceeds Swing Desk risk budget · quantity unchanged':'';

  if(g.executionStopPrice!==undefined)parts.push((options?'Underlying invalidation':'Execution stop')+' '+fmt(g.executionStopPrice));
  if(g.structuralInvalidationDistance!==undefined&&g.structuralInvalidationDistance<=0)parts.push('Invalidation must be beyond entry');
  if(g.stopInsideStructure)parts.push('Execution stop inside structural invalidation');
  for(const k of [...prices,'executionStopPoints',...optionPriceFields]){const input=field(k),bad=!validPlanNumber(input.value,planNumberSpec(k));input.setAttribute('aria-invalid',String(bad));if(options&&optionPriceFields.includes(k)&&bad)parts.push(k==='stressedStopPct'?'Stress loss must be >0 and ≤100%':k==='maxLossUsd'?'Enter valid positive max loss USD':'Premium entry must be >0 and ≤99.99');}
  for(const k of ['tp1','tp2']){const d=g[k+'Distance'],r=g[k+'R'];host.querySelector('[data-plan-summary="'+k+'"]').textContent=d===undefined?'':d<=0?'Target is not in trade direction':fmt(d)+' pts'+(r===undefined?'':' · '+r.toFixed(2)+(options?' underlying R':'R'));}
  host.querySelector('.dk-plan-summary').textContent=parts.join(' · ');
  sizingSnapshot=sizingKey();
 }
 function sync(){priceEditor.refresh();const i=currentInstrument(),s=i==='Futures'?'NQ':normalizedTicker(symbol.value)||'SPX';
  if(activeInstrument!==i){const next=i==='Futures'?'NQ':activeInstrument==='Futures'?(recent[0]||'SPX'):s;setSymbol(next);if(!hasPrice())stop.value=pref(i,next);activeInstrument=i;activeSymbol=next;}
  else if(activeSymbol!==s){if(!hasPrice())stop.value=pref(i,s);activeSymbol=s;setSymbol(s);}
  // A normal account/instrument switch loads only that scope's preference.
  const scope=maxLossScope();if(scope!==activeMaxLossScope){if(allowMaxLossPreference())field('maxLossUsd').value=rememberedMaxLoss(scope);activeMaxLossScope=scope;}
  paint();
 }
 function load(f,{usePreference=true}={}){allowDailyReference=usePreference;activeInstrument=currentInstrument();activeSymbol=activeInstrument==='Futures'?'NQ':normalizedTicker(f.tradePlanSymbol)||recent[0]||'SPX';setSymbol(activeSymbol);
  for(const k of [...prices,...optionFields,'invalidationBasis'])field(k).value=k==='lottoMode'?(f[k]===true||f[k]==='true'?'true':''):(f[k]??'');
  qtyOverride=String(f.tradeQuantity??'').trim();qtyEditing=false;
  activeMaxLossScope=maxLossScope();
  // New forms inherit the last explicit USD plan for this account. A saved
  // draft's explicit value (including a blank) wins; historical edits are isolated.
  if(allowMaxLossPreference()&&activeMaxLossScope&&(!Object.hasOwn(f,'maxLossUsd')||f.account&&f.account!==account()))field('maxLossUsd').value=rememberedMaxLoss(activeMaxLossScope);
  stop.value=f.executionStopPoints??(usePreference?pref(activeInstrument,activeSymbol):'');closeTicker();priceEditor.refresh();paint();
 }
 function remember(){const v=num(stop.value),key=prefKey(currentInstrument(),currentInstrument()==='Futures'?'NQ':symbol.value||'SPX');try{if(v!==null)root.localStorage.setItem(key,stop.value.trim());else if(!stop.value.trim())root.localStorage.removeItem(key);}catch{}}
 function capture(){const f=read();delete f.direction;if([...prices,...optionFields].some(k=>f[k])||f.invalidationBasis)f.tradePlanPriceSource='manual';return f;}
 host.querySelector('[data-lotto-toggle]').onclick=()=>{const mode=field('lottoMode'),stress=field('stressedStopPct'),previous=field('lottoPreviousStressPct');if(mode.value==='true'){mode.value='';stress.value=previous.value;previous.value='';}else{previous.value=stress.value;mode.value='true';stress.value='100';}mode.dispatchEvent(new Event('change',{bubbles:true}));};
 // Target listeners must reset the override before the form captures/autosaves.
 for(const k of optionPriceFields){field(k).addEventListener('input',sizingEdited);field(k).addEventListener('change',sizingEdited);}
 field('lottoMode').addEventListener('change',sizingEdited);
 const qtyInput=field('tradeQuantity');
 // Target listeners run before the parent form captures its draft.
 qtyInput.addEventListener('focus',()=>{qtyEditing=true;qtyInput.select();});
 qtyInput.addEventListener('input',()=>{qtyEditing=true;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('change',()=>{qtyEditing=false;qtyOverride=qtyInput.value.trim();paint();});
 qtyInput.addEventListener('blur',()=>{qtyEditing=false;paint();});
 host.querySelector('[data-qty-auto]').onclick=()=>{qtyEditing=false;qtyInput.value='';qtyInput.dispatchEvent(new Event('change',{bubbles:true}));};
 stop.addEventListener('change',remember);
 return {sync,load,capture,paint};
}
function installRangePriceWheels(host,{getSymbol,allowReference}){
 const names=['rangeUpper','rangeLower'];
 return mobilePriceEditor({host,field:n=>host.querySelector('[name="'+n+'"]'),getSymbol,allowReference,names,
  labels:{rangeUpper:'Relevant range · UB',rangeLower:'Relevant range · LB'},
  rememberNames:names,memoryField:n=>n,memoryNamespace:'dk-relevant-range-price-wheel-v1-',
  seedField:n=>n==='rangeUpper'?'rangeLower':'rangeUpper',referenceFirst:true,normalizeSeed:v=>v.replace(/,/g,''),dialogId:'dkRangePriceWheelTitle'});
}

/* Inline 12-hour reference editor; stored candle times remain HH:MM Eastern. */
const padTime=n=>String(n).padStart(2,'0');
function splitReferenceTime(t){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))return ['12','0','0','AM'];
 const h=Number(t.slice(0,2));return [padTime(h%12||12),t[3],t[4],h>=12?'PM':'AM'];
}
function referenceTime24(values){const [h,t,u,period]=values;return padTime(Number(h)%12+(period==='PM'?12:0))+':'+t+u;}
function installReferenceTime({host,date,time,getDay,getTime,onNow=null}){
 const doc=host.ownerDocument,inline=host.querySelector('[data-ref-inline-time]'),wheels=host.querySelector('[data-ref-time-wheels]'),preview=host.querySelector('[data-ref-time-preview]'),dateNav=host.querySelector('[data-ref-date-nav]'),periodButtons=Array.from(host.querySelectorAll('[data-ref-period]'));
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(Date.parse(d+'T12:00:00Z')).toISOString().slice(0,10)===d;
 let values=['12','0','0','AM'];
 function write(){time.value=referenceTime24(values);preview.textContent=Number(values[0])+':'+values[1]+values[2]+' '+values[3]+' ET';periodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.refPeriod===values[3])));}
 function render(seed){
  values=splitReferenceTime(seed);wheels.replaceChildren();
  const cols=[{choices:Array.from({length:12},(_,i)=>padTime(i+1)),name:'Hour'},{choices:['0','1','2','3','4','5'],name:'Minute tens'},{choices:digitChoices,name:'Minute units'}];
  cols.forEach((c,i)=>{if(i===1){const colon=doc.createElement('span');colon.className='dk-price-wheel-dot';colon.textContent=':';colon.setAttribute('aria-hidden','true');wheels.append(colon);}
   wheels.append(makeWheel(doc,c.choices,values[i],c.name,v=>{values[i]=v;write();}));});
  write();
 }
 function configure(){const enabled=mobileDevice(),currentDate=date.value;date.type=enabled?'text':'date';date.value=currentDate;date.inputMode=enabled?'text':'';date.placeholder=enabled?'YYYY-MM-DD':'';date.autocomplete='off';dateNav.hidden=!enabled;inline.hidden=false;time.hidden=true;}
 function reset(seed=null){configure();date.value=seed?.date||getDay();render(seed?.time||getTime());}
 function shift(n){const d=validDate(date.value)?date.value:getDay();date.value=new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
 dateNav.querySelector('[data-ref-date-prev]').addEventListener('click',()=>shift(-1));
 dateNav.querySelector('[data-ref-date-next]').addEventListener('click',()=>shift(1));
 dateNav.querySelector('[data-ref-date-trade]').addEventListener('click',()=>{date.value=getDay();});
 periodButtons.forEach(b=>b.addEventListener('click',()=>{values[3]=b.dataset.refPeriod;write();}));
 inline.querySelector('[data-ref-time-now]').addEventListener('click',()=>{onNow?.();render(getTime());});
 return {reset};
}

/* All custom modal backdrops use the same cancellation path as Escape.
   Existing cancel guards and save-on-dismiss price pickers stay authoritative.
   Require a full outside click, never a swipe that started inside a wheel. */
function isOutsideDialog(dialog,x,y){const r=dialog.getBoundingClientRect();return x<r.left||x>r.right||y<r.top||y>r.bottom;}
function installBackdropDismiss(doc){
 if(!doc||doc.__dkBackdropDismiss)return;doc.__dkBackdropDismiss=true;let start=null,release=null;
 const backdrop=e=>{const d=e.target;return d?.tagName==='DIALOG'&&d.open&&isOutsideDialog(d,e.clientX,e.clientY)?d:null;};
 doc.addEventListener('pointerdown',e=>{start=e.isPrimary!==false&&e.button===0?backdrop(e):null;release=null;},true);
 doc.addEventListener('pointerup',e=>{release=start&&backdrop(e)===start?start:null;},true);
 doc.addEventListener('pointercancel',()=>{start=null;release=null;},true);
 doc.addEventListener('click',e=>{const dialog=release;start=null;release=null;if(!dialog||backdrop(e)!==dialog)return;e.preventDefault();e.stopPropagation();
  const cancel=new Event('cancel',{cancelable:true});if(dialog.dispatchEvent(cancel)&&dialog.open)dialog.close();
 },true);
}
installBackdropDismiss(root.document);

root.DKTradePlan={mobilePriceEditor,optionRisk,supportIndex,geometry,containingBar,install,installRangePriceWheels,installReferenceTime,splitReferenceTime,referenceTime24,isOutsideDialog,installBackdropDismiss,priceWheelParts,priceWheelValue,dailyPriceReference,maxLossMemoryKey,maxLossMemoryReference,wheelSeed,validPlanNumber,planNumberSpec,recentTickerList,chooseRecentTicker};
})(typeof window==='undefined'?globalThis:window);
