/* Daily Review Studio. The existing daily revision store remains authoritative. */
(function(root){
'use strict';
const headings=['What I did right','What I learned','What to improve','Earlier notes'];
const template="What i did Right\n\n-\n\n\n\n\n\nWhat i Learned\n\n-\n\n\n\n\n\nWhat to Improve\n\n-";
const empty=()=>['','','',''];
// Store readable plain text. Escape literal headings in responses so a paste,
// or a combined revision, can never silently move text to another response.
const reserved=/^(?:\\|What I did right$|What I learned$|What to improve$|Earlier notes$)/;
const escape=s=>s.split('\n').map(line=>reserved.test(line)?'\\'+line:line).join('\n');
const unescape=s=>s.split('\n').map(line=>line.startsWith('\\')&&reserved.test(line.slice(1))?line.slice(1):line).join('\n');
function encode(parts){
 if(!parts.some(Boolean))return '';
 return parts.slice(0,parts[3]?4:3).map((value,i)=>headings[i]+'\n'+escape(value)).join('\n\n');
}
function decode(text){
 if(!text||text===template)return empty();
 const matches=[...text.matchAll(/^(What I did right|What I learned|What to improve|Earlier notes)\n/gm)];
 if(matches.length>=3&&matches.length<=4&&matches[0].index===0&&matches.every((m,i)=>m[1]===headings[i])){
  const parts=empty();
  matches.forEach((m,i)=>{parts[i]=unescape(text.slice(m.index+m[0].length,matches[i+1]?matches[i+1].index-2:undefined));});
  if(encode(parts)===text)return parts;
 }
 // Only split the old template when all section boundaries are unambiguous.
 const old=/^What i did Right\n\n([\s\S]*?)\n{6}What i Learned\n\n([\s\S]*?)\n{6}What to Improve\n\n([\s\S]*)$/.exec(text);
 if(old&&(text.match(/^What (?:i did Right|i Learned|to Improve)$/gm)||[]).length===3)
  return [...old.slice(1).map(s=>s==='-'?'':s),''];
 return ['','','',text];
}
function positive(value){
 if(typeof value!=='number'&&!(typeof value==='string'&&/^\s*(?:\d+(?:\.\d*)?|\.\d+)\s*$/.test(value)))return null;
 const n=Number(value);return Number.isFinite(n)&&n>0?n:null;
}
// Journal RR is read-only: broker net and filled quantity/premium are
// authoritative. Risk is taken from the saved trade, not today's preferences,
// max-loss budget, recommended quantity, target, or market-state timing.
function planModule(){if(!root.DKTradePlan&&typeof module!=='undefined'&&module.exports)require('./trade-lab-plan.js');return root.DKTradePlan;}
const optionRoot=s=>String(s||'').trim().toUpperCase().replace(/^SPXW$/,'SPX');
function compatibleRiskFields(f,t){
 return !!f&&f.instrument===t.instrument&&(!f.direction||!t.direction||f.direction===t.direction);
}
function savedStress(f){
 if(f.lottoMode===true||f.lottoMode==='true')return 100;
 // Use the same capped, rounded multiplier calculation as Order Entry.
 // Historical records without a planned percentage retain their saved stress.
 const raw=String(f.plannedLossPct??'').trim();
 const pct=positive(raw?planModule()?.optionStressPercent(f):f.stressedStopPct);
 return pct&&pct<=100?pct:null;
}
function savedRiskFields(r,t,read){
 const sources=[{fields:r.fields,source:Number.isFinite(r.recordedAt)&&r.recordedAt<=t.entryAt&&!r.retrospective&&!r.restoredDraftContext?'original recorded plan (before entry)':'original saved plan (entry timing not independently verified)'}];
 if(Number.isFinite(r.plan?.at)&&r.plan.at<=t.entryAt)sources.push({fields:r.plan.fields,source:'frozen plan before entry'});
 // Only use a uniquely saved revision if no original risk was available.
 // Edits never silently replace an already recorded initial risk.
 const revisions=(r.notes||[]).filter(n=>n.kind==='journal_details_revision'&&n.fields&&n.id);
 const parents=new Set(revisions.flatMap(n=>n.parents||[])),heads=revisions.filter(n=>!parents.has(n.id));
 if(heads.length===1)sources.push({fields:heads[0].fields,source:'later saved trade details (retrospective risk)'});
 for(const {fields,source} of sources){
  if(!compatibleRiskFields(fields,t))continue;
  if(t.option&&fields.tradePlanSymbol&&optionRoot(fields.tradePlanSymbol)!==optionRoot(t.option.underlying))continue;
  const value=read(fields);if(value!==null)return {value,source};
 }
 return null;
}
function realizedInfo(row){
 const {r,e}=row,t=e?.trade;
 const missing=reason=>({result:null,reason});
 if(!row.closed||!t||!Number.isFinite(t.net)||!Number.isFinite(t.entryAt)||!Number.isFinite(t.exitAt)||t.exitAt<t.entryAt)return missing('Closed broker net P&L is unavailable.');
 if(row.currency!=='USD')return missing('USD broker P&L is required for this risk calculation.');
 if(r.status!=='live'||r.rawBroker||e?.status!=='linked'||e.recordId!==r.id||t.unresolved||t.uncertainStart)return missing('A unique, confirmed broker link to the saved trade is required.');
 let risk,basis;
 if(t.broker==='Topstep'&&t.instrument==='Futures'){
  const symbol=/^(MNQ|NQ)(?:[FGHJKMNQUVXZ]\d{1,4})?$/.exec(String(t.contract||'').trim().toUpperCase())?.[1];
  const qty=t.quantity;
  if(!symbol||!Number.isSafeInteger(qty)||qty<1)return missing('Supported NQ/MNQ contract and actual filled quantity are required.');
  const saved=savedRiskFields(r,t,f=>positive(f.executionStopPoints));
  if(!saved)return missing('Saved execution stop (pts) is missing. Check the trade planning details.');
  risk=saved.value*qty*(symbol==='MNQ'?2:20);
  basis=saved.value+' pt stop × '+qty+' '+symbol+' × $'+(symbol==='MNQ'?2:20)+'/pt · '+saved.source;
 }else if(t.broker==='IBKR'&&['0DTE','Options'].includes(t.instrument)){
  const qty=t.entryQuantity,price=positive(t.entryPrice);
  if(!price||!t.option||t.status!=='closed'||t.fills?.[0]?.side!=='BUY'||!Number.isSafeInteger(qty)||qty<1||t.exitQuantity!==qty)return missing('A closed long option with actual opening premium and whole filled quantity is required.');
  // Confirmation stores the exact stress assumption used at execution, even
  // when the market-state snapshot predates the completed trade plan.
  const confirmation=r.riskDeskEntry,c=confirmation?.entry;
  let saved=null;
  if(confirmation?.confirmedActualFill===true&&confirmation.recordId===r.id&&confirmation.instrument===t.instrument&&c){
   const right=c.optionType==='Call'?'C':c.optionType==='Put'?'P':'';
   if(optionRoot(c.ticker)!==optionRoot(t.option.underlying)||right!==t.option.right||Number(c.strike)!==Number(t.option.strike)||c.expiry!==t.option.expiry)return missing('Confirmed option contract differs from the linked broker contract. Review the reconciliation.');
   const pct=c.lotto===true?100:positive(c.stressPct);
   if(pct&&pct<=100)saved={value:pct,source:'confirmed execution stress assumption'};
  }
  saved=saved||savedRiskFields(r,t,savedStress);
  if(!saved)return missing('Saved stress risk is missing. Check Planned Loss % and Stress Loss Multiple.');
  const buys=t.fills.filter(fill=>fill.side==='BUY');
  if(buys.some(fill=>{const amount=fill.source?.Amount;return amount!=null&&String(amount).trim()!==''&&
    !(Math.abs(Math.abs(Number(amount))-fill.price*fill.quantity*100)<.011);}))return missing('Imported premium amounts do not establish a standard 100-share option multiplier.');
  risk=price*qty*100*(saved.value/100);
  basis=saved.value+'% stress × '+qty+' contract'+(qty===1?'':'s')+' at '+price.toFixed(2)+' · '+saved.source;
 }else return missing('Unsupported broker or instrument for realized R.');
 if(!(risk>0&&Number.isFinite(risk)&&Number.isFinite(t.net/risk)))return missing('Saved risk must be positive and finite.');
 const value=Math.round((Math.abs(t.net)/risk+Number.EPSILON)*100)/100*Math.sign(t.net);
 return {result:{value,risk,basis,text:(value>0?'+':value<0?'−':'')+Math.abs(value).toFixed(2)+'R'},reason:''};
}
function realized(row){return realizedInfo(row).result;}
// Only a current, unique broker execution receives a green check.
const statusKinds={
 reconciled:{symbol:'✓',label:'Reconciled',tone:'good'},
 manual:{symbol:'○',label:'Manual · unmatched',tone:'warn'},
 possible:{symbol:'↔',label:'Possible match',tone:'warn'},
 ambiguous:{symbol:'?',label:'Ambiguous match',tone:'warn'},
 conflict:{symbol:'!',label:'Needs review',tone:'warn'},
 broker:{symbol:'≋',label:'Broker only',tone:'neutral'},
 missed:{symbol:'↷',label:'Missed',tone:'neutral'},
 unfilled:{symbol:'–',label:'Not filled',tone:'neutral'},
 cancelled:{symbol:'×',label:'Cancelled',tone:'neutral'},
 unknown:{symbol:'–',label:'Unknown status',tone:'neutral'}
};
// Filter journal presentation only; Replay, exports and storage keep all records.
function executedRows(rows){return rows.filter(row=>row.r.status==='live');}
function reconciliation(r,e){
 if(r.status!=='live')return statusKinds[r.status]||statusKinds.unknown;
 if(r.rawBroker)return statusKinds[e?.status==='suggested'?'possible':e?.status==='ambiguous'?'ambiguous':e?.status==='conflict'?'conflict':'broker'];
 if(e?.status==='linked'&&e.recordId===r.id&&e.trade&&!e.trade.uncertainStart&&!e.trade.unresolved)return statusKinds.reconciled;
 return statusKinds[r.brokerMatch||e?.status==='conflict'?'conflict':'manual'];
}
function statusMark(row,el){
 const info=reconciliation(row.r,row.e),label=info.label+(row.open?' · open / exit missing':'');
 const mark=el('span',info.symbol,'dk-reconcile-mark dk-reconcile-'+info.tone);
 mark.setAttribute('role','img');mark.setAttribute('aria-label',label);mark.title=label;
 if(row.open){const open=el('small','◷','dk-reconcile-open');open.setAttribute('aria-hidden','true');mark.append(open);}
 return mark;
}
const columnNames={
 daily:['Trade','Reconciled','Net P&L','RR','Actions'],
 history:['Date','Trade','Reconciled','Side','Thesis','Market state','In (ET)','Out (ET)','Account','Instrument','Qty','Entry','Exit price','Net P&L','RR','Actions']
};
function columns(view){return (columnNames[view]||columnNames.history).slice();}
function hiddenColumns(view,value){return Array.isArray(value)?columns(view).filter(k=>k!=='Trade'&&value.includes(k)):[];}
function mountColumns({header,view,hosts,el}){
 const names=columns(view),key='dk-journal-visible-columns-v1:'+view;
 let hidden=[];
 try{hidden=hiddenColumns(view,JSON.parse(localStorage.getItem(key)||'[]'));}catch{}
 const root=el('div',undefined,'dk-columns-control'),button=el('button','⚙','dk-columns-gear'),panel=el('div',undefined,'dk-columns-menu');
 button.type='button';button.title='Show or hide columns';button.setAttribute('aria-label','Show or hide '+(view==='daily'?'Daily':'All Trades')+' columns');
 panel.id='dkJournalColumns-'+view;panel.hidden=true;button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls',panel.id);
 const heading=el('strong','Visible columns'),options=el('div',undefined,'dk-columns-options'),inputs=new Map();
 panel.append(heading,options);
 function apply(){for(const host of hosts)for(const cell of host.querySelectorAll('[data-journal-column]'))cell.hidden=hidden.includes(cell.dataset.journalColumn);}
 function save(){try{localStorage.setItem(key,JSON.stringify(hidden));}catch{}apply();}
 for(const name of names){
  const label=el('label'),input=el('input');input.type='checkbox';input.checked=!hidden.includes(name);input.disabled=name==='Trade';
  input.dataset.column=name;inputs.set(name,input);
  input.onchange=()=>{hidden=hiddenColumns(view,names.filter(n=>!inputs.get(n).checked));save();};
  label.append(input,el('span',name));options.append(label);
 }
 const reset=el('button','Show all columns','dk-columns-reset');reset.type='button';reset.onclick=()=>{hidden=[];for(const input of inputs.values())input.checked=true;save();};
 const legend=el('div',undefined,'dk-columns-legend');legend.append(el('strong','Reconciliation'));
 for(const info of ['reconciled','manual','possible','ambiguous','conflict','broker'].map(k=>statusKinds[k])){const line=el('div'),mark=el('span',info.symbol,'dk-reconcile-mark dk-reconcile-'+info.tone);line.append(mark,el('span',info.label));legend.append(line);}
 const openLine=el('div');openLine.append(el('span','◷','dk-reconcile-mark dk-reconcile-neutral'),el('span','Open / exit missing'));legend.append(openLine);
 panel.append(reset,legend);root.append(button,panel);header.append(root);
 function close(focus=false){if(panel.hidden)return;panel.hidden=true;button.setAttribute('aria-expanded','false');if(focus)button.focus();}
 button.onclick=()=>{if(!panel.hidden){close();return;}panel.hidden=false;button.setAttribute('aria-expanded','true');
  const rect=button.getBoundingClientRect();panel.style.position='fixed';panel.style.left=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,rect.right-panel.offsetWidth))+'px';panel.style.right='auto';panel.style.top=Math.max(8,Math.min(rect.bottom+6,innerHeight-panel.offsetHeight-8))+'px';};
 document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))close();},true);
 document.addEventListener('focusin',e=>{if(!root.contains(e.target))close();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();e.stopPropagation();close(true);}},true);
 document.addEventListener('scroll',e=>{if(!(e.target instanceof Node)||!panel.contains(e.target))close();},true);
 window.addEventListener('resize',()=>close());
 return {apply,close};
}
function columnHeader(el,names){
 const head=el('thead'),row=el('tr');
 for(const name of names){const th=el('th',name);th.scope='col';th.dataset.journalColumn=name;
  if(['Qty','Entry','Exit price','Net P&L','RR'].includes(name))th.className='dk-journal-num';
  if(name==='Reconciled')th.className='dk-reconcile-cell';
  row.append(th);}
 head.append(row);return head;
}
function resizeHandle(handle,input){
 let drag=null;
 const height=()=>Math.round(input.getBoundingClientRect().height);
 const set=n=>{
  const value=Math.max(52,Math.min(2400,Math.round(n)));
  input.style.height=value+'px';handle.setAttribute('aria-valuenow',value);
 };
 handle.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  e.preventDefault();handle.setPointerCapture(e.pointerId);
  drag={pointer:e.pointerId,y:e.pageY,height:height()};
 });
 handle.addEventListener('pointermove',e=>{if(drag?.pointer===e.pointerId)set(drag.height+e.pageY-drag.y);});
 handle.addEventListener('lostpointercapture',()=>{drag=null;});
 handle.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp','Home'].includes(e.key))return;
  e.preventDefault();set(e.key==='Home'?72:height()+(e.key==='ArrowDown'?24:-24));
 });
 handle.addEventListener('dblclick',()=>set(72));
}
function mount({panel,editor,subnav,dateRow,trades,el}){
 const header=el('section',undefined,'dk-card dk-studio-header');
 const top=el('div',undefined,'dk-studio-top');
 const intro=el('header',undefined,'dk-studio-heading');
 intro.append(el('small','JOURNAL'),el('h1','Daily Review Studio'),el('p','Trade reflection, lessons and daily review','dk-studio-subtitle'));
 panel.prepend(header);top.append(intro,subnav);header.append(top);
 const date=el('section',undefined,'dk-card dk-studio-date');
 const actions=editor.querySelector('.dk-icon-actions');
 const controls=el('div',undefined,'dk-studio-date-controls');
 const label=el('label','Review date (ET)','dk-studio-date-label');
 const input=dateRow.querySelector('#dkJournalDay');
 label.htmlFor=input.id;input.closest('label').replaceWith(input);
 controls.append(label,dateRow);
 date.append(controls,document.getElementById('dkNoteDateStatus'),actions);
 header.append(date);
 const columns=el('div',undefined,'dk-studio-columns');
 header.after(columns);columns.append(editor,trades);
 editor.classList.add('dk-reflections');trades.classList.add('dk-day-trades');
 editor.querySelector('.dk-head').remove();
 const base=document.getElementById('dkDailyNote'),group=el('div',undefined,'dk-reflection-list');
 const voice=el('div');voice.id='dkDailyVoice';
 base.before(group,voice);
 const inputs=headings.map((heading,i)=>{
  const card=el('div',undefined,'dk-reflection'),label=el('label',heading);
  const input=i?el('textarea'):base;input.id=['dkDailyNote','dkDailyLearned','dkDailyImprove','dkDailyEarlier'][i];
  input.dataset.dkReflection=heading;input.rows=3;input.removeAttribute('style');input.removeAttribute('placeholder');
  label.htmlFor=input.id;
  const handle=el('div',undefined,'dk-resize');
  handle.tabIndex=0;
  for(const [k,v] of Object.entries({role:'separator','aria-orientation':'horizontal','aria-label':'Resize '+heading,'aria-controls':input.id,'aria-valuemin':52,'aria-valuemax':2400,'aria-valuenow':72}))handle.setAttribute(k,v);
  handle.title='Drag to resize · Double-click to reset';
  resizeHandle(handle,input);
  card.append(label,input,handle);group.append(card);if(i===3)card.hidden=true;
  input.addEventListener('focus',()=>select(input));
  return input;
 });
 function select(field){
  for(const input of inputs)input.toggleAttribute('data-voice-target',input===field);
  voice.dataset.target=field.dataset.dkReflection;
 }
 select(base);
 const footer=el('div',undefined,'dk-review-footer');
 const history=document.getElementById('dkNoteHistory'),status=document.getElementById('dkNoteStatus');
 history.querySelector('summary').textContent='Revision history';
 footer.append(history,status);editor.append(footer);
 const title=trades.querySelector('h2');
 title.append(el('small','','dk-day-count'));
 const replay=el('button','▷  Open First Trade in Replay','dk-replay-first');replay.type='button';trades.append(replay);
 let original='',loaded=empty();
 return {
  inputs,
  get editing(){return inputs.includes(document.activeElement);},
  get text(){const values=inputs.map(i=>i.value);return values.every((v,i)=>v===loaded[i])?original:encode(values);},
  load(text,reset=false){
   if(!reset&&this.text===text){original=text;loaded=inputs.map(i=>i.value);return;}
   original=text;loaded=decode(text);
   inputs.forEach((field,i)=>{if(field.value!==loaded[i])field.value=loaded[i];});
   inputs[3].parentElement.hidden=!loaded[3];
   if(reset||inputs[3].parentElement.hidden&&inputs[3].hasAttribute('data-voice-target'))select(base);
  },
  visible(daily){date.hidden=columns.hidden=!daily;},
  update(count,first){
   title.querySelector('.dk-day-count').textContent=count+' trade'+(count===1?'':'s');
   replay.disabled=!first;replay.onclick=first||null;
  }
 };
}
const api={template,encode,decode,realized,realizedInfo,executedRows,reconciliation,statusMark,columns,hiddenColumns,mountColumns,columnHeader,mount};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKDailyReview=api;
})(typeof window==='undefined'?globalThis:window);
