(function(root){
'use strict';
function mount(h){
 const B=root.DKRiskBridge,make=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
 let c;
 function render(){
  if(!h.enabled()||!c)return;
  const box=h.statusBox,mode=h.instrument();
  box.hidden=mode!=='0DTE';
  if(mode==='0DTE'){
   const r=c.lastKnown(),pending=c.pending(h.account()),fresh=B.isFreshRisk(c.current()),unverified=!fresh||pending||!!c.error;
   box.replaceChildren();box.style.cssText='padding:8px 10px;min-width:0';
   if(!h.account()||!r){
    box.append(make('strong','DAILY RISK LEFT · CAD —'),make('small',pending?'Entry or broker acknowledgement pending · capacity unverified':c.loading?'Checking linked daily risk...':c.error||'Risk Desk not connected.'));
    box.style.color='#facc15';
   }else{
    const preview=r.planningPreview===true,blocked=unverified||r.locked||r.unresolvedReceipts||r.syncStatus!=='confirmed';
    // The Desk reports remaining financial allocation separately from spendable
    // capacity. A receipt review or lock must not masquerade as exhausted risk.
    const unknown=unverified,reportedOnly=fresh&&pending,remaining=unknown?0:r.remainingCad,exhausted=!unknown&&remaining===0;
    const percent=r.allocationCad>0?Math.round(Math.min(1,Math.max(0,remaining/r.allocationCad))*100):0;
    const row=make('div');row.style.cssText='display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-variant-numeric:tabular-nums';
    const ring=make('div');ring.style.cssText='width:58px;height:58px;flex:0 0 58px;border-radius:50%;display:grid;place-items:center;background:'+(exhausted?'#ef4444':unknown?'#3b3047':'conic-gradient('+(blocked?'#fbbf24':'#bd9af9')+' '+percent+'%,#3b3047 0)');
    const inner=make('strong',unknown?'—':percent+'%');inner.style.cssText='width:46px;height:46px;display:grid;place-items:center;border-radius:50%;background:#17121f;color:#e9defb;font-size:13px';ring.append(inner);
    const primary=make('div'),caption=make('small',preview?'NEXT SESSION RISK PREVIEW · CAD':reportedOnly||blocked&&!unknown&&!exhausted?'DESK REPORTED RISK LEFT · CAD':'DAILY RISK LEFT · CAD'),amount=make('strong',reportedOnly?'$'+r.remainingCad.toFixed(2):unknown?'—':'$'+remaining.toFixed(2));caption.style.cssText='font-size:9px;letter-spacing:.08em;color:#baacc9';amount.style.cssText='display:block;font-size:22px;line-height:1.15;color:'+(exhausted?'#fca5a5':blocked?'#fcd34d':'#d6baff');primary.append(caption,amount);
    const mini=make('div');mini.style.cssText='display:flex;flex:1;flex-wrap:wrap;gap:4px 12px;justify-content:space-between;min-width:0';
    for(const [label,v] of [['Used',r.realizedLossCad+r.reservedRiskCad],['Losses',r.realizedLossCad],['Reserved',r.reservedRiskCad],['Cap',r.allocationCad]]){const cell=make('div'),l=make('small',label),value=make('strong','$'+v.toFixed(2));l.style.cssText='display:block;color:#b8aec7;font-size:10px';value.style.cssText='display:block;color:#e4dcef;font-size:12px';cell.append(l,value);mini.append(cell);}
    row.append(ring,primary,mini);box.append(row);const footer=make('small',r.accountName+' · '+(reportedOnly?'Unverified · local acknowledgement pending':unknown?'Unverified · last known remaining $'+r.remainingCad.toFixed(2):r.locked?'Locked':blocked?'Review required':preview?'Preview · market closed · not spendable':remaining<=0?'Exhausted':'Synced')+' · '+(r.riskDateET||r.sessionDateET)+' ET'+(r.riskDateET===undefined?' · legacy calendar-date view':''));footer.style.cssText='display:block;font-size:10px;color:#baacc9;margin-top:4px';box.append(footer);
    if(r.locked&&fresh){const t=Math.max(0,Math.ceil((Number(r.lockoutUntilMs)-Date.now())/1000));box.append(make('strong','DESK LOCKOUT (ADVISORY) - '+[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(x=>String(x).padStart(2,'0')).join(':')));}
    if(c.error)box.append(make('small',c.error));
    else if(unknown&&!pending&&!c.loading)box.append(make('small','Risk unavailable — refresh required'));
    if(!unknown&&blocked&&!exhausted){const warning=make('strong','RISK BLOCKED · DESK ONLY · $'+r.spendableCad.toFixed(2)+' CAD spendable');warning.dataset.riskBlocked='true';warning.style.cssText='display:block;text-align:center;font-size:14px;color:#fcd34d;margin:7px 0 2px';box.append(warning);}
    if(reportedOnly){const warning=make('strong','UNVERIFIED · local acknowledgement pending');warning.dataset.riskAwaitingReceipt='true';warning.style.cssText='display:block;text-align:center;color:#fcd34d;font-size:12px;margin-top:5px';box.append(warning);}
    if(preview){const note=make('small','Market closed · projected allocation, not live spendable capacity.');note.dataset.riskPlanningPreview='true';box.append(note);}
    if(r.unresolvedReceipts)box.append(make('small','Unresolved entry receipt · review required.'));
    if(fresh&&r.exceededCad>0){const warning=make('strong','RISK EXCEEDED · CAD $'+r.exceededCad.toFixed(2));warning.dataset.riskExceeded='true';warning.setAttribute('role','status');warning.style.cssText='display:block;width:100%;box-sizing:border-box;margin-top:8px;padding:8px 4px;text-align:center;font-size:17px;font-weight:800;color:#fca5a5;border-top:1px solid #78343e;letter-spacing:.025em';box.append(warning);}
    box.style.color=exhausted?'#fca5a5':blocked?'#fcd34d':'#86efac';
   }
   h.paint?.();
  }
  for(const button of document.querySelectorAll('[data-risk-retry]')){const r=h.records().find(x=>x.id===button.dataset.riskRetry);if(r)paintRetry(button,r);}
  for(const node of document.querySelectorAll('[data-risk-record]')){
   const r=h.records().find(x=>x.id===node.dataset.riskRecord);if(!r)continue;
   const v=c.status(r);let info='';try{const e=B.resolveLinkedSource([r]).entry.entry;info=' · '+e.ticker+' '+e.strike+(e.optionType==='Call'?'C':'P')+' · '+e.qty+' @ '+e.price.toFixed(2)+' USD';}catch{}node.textContent='Risk Desk: '+v.status+info+(v.reason?' / '+v.reason:'');node.style.color=['accepted','closed'].includes(v.status)?'#86efac':'#facc15';
  }
 }
 c=root.DKRiskBridgeUI.create({...h,onChange:render});
 function paintRetry(button,r){
  const v=c.status(r),active=['accepted','closed'].includes(v.status),protectedFill=!!h.executionProtected?.(r);
  button.hidden=false;button.textContent=active?'Submitted to Swing Desk':v.status==='returned'?'Resubmit to Swing Desk':v.status==='review'&&v.legacyReturnId?'Resolve Desk undo':'Submit to Swing Desk';
  button.disabled=active||protectedFill||['conflict','return_pending'].includes(v.status)||v.status==='review'&&!v.legacyReturnId||c.inFlight(r)||!!h.archived?.(r.id)||button.dataset.checking==='true';
  button.title=active?'Already submitted. No duplicate submission.':protectedFill?'Broker-linked execution is preserved.':'';
  button.style.opacity=button.disabled?'.48':'';
 }
 function linkControl(card,a){
  if(!h.enabled()||a.accountType!=='Options')return;
  const note=make('small','Risk Desk: enter the pairing code from your selected 0DTE portfolio.'),input=make('input'),button=make('button','Connect Risk Desk');
  input.type='password';input.autocomplete='off';input.placeholder='Pairing code';input.setAttribute('aria-label','Pairing code for '+a.label);button.type='button';
  button.onclick=async()=>{button.disabled=true;try{await c.pair(a.key,input.value.trim().toLowerCase());input.value='';input.hidden=true;button.hidden=true;note.textContent='Connected';void c.refresh(true);void c.scan();}catch(e){note.textContent=e.message;}finally{button.disabled=false;}};
  card.append(note,input,button);
  void c.check(a.key).then(r=>{note.textContent='Connected - '+r.accountName;input.hidden=true;button.hidden=true;}).catch(e=>{if(e.code!=='NOT_LINKED')note.textContent=e.message;});
 }
 let dialog,actualWheels,successAnimation,successTimer;
 function resetConfirmationFade(){clearTimeout(successTimer);successTimer=null;successAnimation?.cancel();successAnimation=null;}
 function confirm(fields,submit,existing=null,preferPlan=true,pastEntry=null,{afterSave=false}={}){
  const defaults=B.confirmationDefaults(fields,existing,preferPlan);if(pastEntry)defaults.time=pastEntry.slice(11);
  if(dialog?.open)return false;
  if(!dialog){dialog=make('dialog');dialog.id='dkActualFillDialog';dialog.style.cssText='color:#e9e2f2;background:#191421;border:1px solid #665082;border-radius:14px;width:min(460px,calc(100% - 24px));max-height:88dvh;overflow:auto;padding:14px;box-sizing:border-box';document.body.append(dialog);dialog.addEventListener('close',()=>{if(dialog.open)return;resetConfirmationFade();actualWheels?.destroy();actualWheels=null;});}
  resetConfirmationFade();actualWheels?.destroy();actualWheels=null;
  const f=make('form');f.method='dialog';f.className='dk-actual-fill-form';f.style.cssText='display:flex;flex-direction:column;align-items:stretch;gap:9px;min-width:0;width:100%;margin:0';
  const fieldsGrid=make('div');fieldsGrid.dataset.actualFillFields='true';fieldsGrid.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 12px;align-items:start;min-width:0;width:100%';
  const fieldStyle='display:flex;flex-direction:column;gap:4px;min-width:0;font-size:12px;color:#cfc4df';
  const inputStyle='display:block;width:100%;box-sizing:border-box;background:#15111e;color:#eee5f9;border:1px solid #65507b;border-radius:8px;min-height:38px;padding:6px 9px;font-size:14px';
  const title=make('h2',afterSave?'Changes saved · Resubmit to Swing Desk?':existing?'Submit to Swing Desk':'Confirm actual 0DTE entry'),description=make('p',afterSave?'This trade was returned by Desk. Confirm the updated actual execution to resubmit it, or close this window to keep only the saved journal changes.':existing?'Correct an erroneous provisional execution only. Original account, session and journal retained.':'Confirm actual execution before reserving risk.');title.style.cssText='margin:0;font-size:17px';title.tabIndex=-1;title.setAttribute('autofocus','');description.style.cssText='margin:0;color:#b9aecb;font-size:12px;line-height:1.4';const header=make('div'),close=make('button','×');header.style.cssText='display:flex;align-items:center;gap:8px;min-width:0';title.style.flex='1';close.type='button';close.dataset.confirmClose='true';close.setAttribute('aria-label','Close confirmation');close.title='Close';close.style.cssText='flex:0 0 36px;min-height:36px;border:0;border-radius:8px;background:#30243f;color:#e9e2f2;font-size:24px;line-height:1;cursor:pointer';close.onclick=()=>dialog.close();header.append(title,close);f.append(header,description,fieldsGrid);
  function input(name,label,value,type='text',min,step){
   const l=make('label',label),i=make('input');l.style.cssText=fieldStyle;i.name=name;i.type=type;i.required=true;i.value=value??'';i.style.cssText=inputStyle;
   if(min!=null)i.min=min;if(step!=null)i.step=step;l.append(i);fieldsGrid.append(l);return i;
  }
  input('ticker','Option root',defaults.ticker);
  const side=make('label','Call / Put'),sel=make('select');side.style.cssText=fieldStyle;sel.name='optionType';sel.required=true;
  for(const v of ['Call','Put']){const o=make('option',v);o.value=v;sel.append(o);}sel.value=defaults.optionType;sel.style.cssText=inputStyle;side.append(sel);fieldsGrid.append(side);
  input('strike','Strike',defaults.strike,'text');input('price','Actual premium USD',defaults.price,'text');input('qty','Contracts',defaults.qty,'text');const executionTime=input('time','Actual time ET',defaults.time,'time',null,'1');if(pastEntry){executionTime.readOnly=true;executionTime.title='Adjust the entry time in the calendar';}
  const stressSummary=make('small','Stress Loss '+(defaults.stressPct===''?'—':defaults.stressPct+'%'));stressSummary.dataset.actualFillStress='true';stressSummary.style.cssText='color:#e1dfe7;font-size:13px;font-weight:700;line-height:1.4;min-width:0;overflow-wrap:anywhere';
  const planSummary=make('small');planSummary.dataset.plannedRiskSummary='true';planSummary.style.cssText='color:#b9aecb;font-size:12px;font-weight:400;line-height:1.4;min-width:0;overflow-wrap:anywhere';f.append(planSummary,stressSummary);
  function paintPlannedRisk(){
   const premium=Number(f.elements.namedItem('price').value),quantity=Number(f.elements.namedItem('qty').value),stress=Number(defaults.stressPct);
   const validFill=Number.isFinite(premium)&&premium>0&&premium<=100000&&Number.isInteger(quantity)&&quantity>0&&quantity<=99999;
   const validStress=defaults.stressPct!==''&&Number.isFinite(stress)&&stress>0&&stress<=100;
   stressSummary.textContent='Stress Loss '+(validStress?stress+'%'+(validFill?' · 
    const p=Number(f.elements.namedItem('price').value),q=Number(f.elements.namedItem('qty').value),explicit=Object.hasOwn(fields,'plannedLossPct'),has=Object.hasOwn(fields,'maxLossUsd'),pct=B.plannedEntryLossPercent(fields,p,q,existing);
    if(explicit){
     if(pct===null){planSummary.textContent='Planned Loss —';return;}
     const valid=Number.isFinite(p)&&p>0&&p<=100000&&Number.isInteger(q)&&q>0&&q<=99999;
     planSummary.textContent='Planned Loss '+pct+'%'+(valid?' · $'+(p*q*pct).toFixed(2)+' USD (before fees)':' · Confirm actual premium and whole contract quantity to calculate planned loss.');
     return;
    }
    if(pct===null){planSummary.textContent='Planned risk: not set';return;}
    const total=p*q*100,amount=has?Number(fields.maxLossUsd):total*pct/100;
    planSummary.textContent='Planned risk: '+Number(pct.toFixed(2))+'% · $'+amount.toFixed(2)+' USD / $'+total.toFixed(2)+' position premium'+(amount>total?' · capped at 100%':'')+' (before fees)';
   }catch(e){planSummary.textContent='Planned risk: '+e.message;}
  }
  f.addEventListener('input',paintPlannedRisk);f.addEventListener('change',paintPlannedRisk);paintPlannedRisk();
  if(pastEntry)f.append(make('small','Execution session: '+pastEntry.slice(0,10)+' ET · actual entry time from calendar. Exit fills are reconciled separately.'));
  else if(existing)f.append(make('small','Execution session: '+existing.date+' ET · original account retained'));
  const check=make('label'),i=make('input');i.type='checkbox';i.required=true;i.name='confirmed';i.style.cssText='appearance:auto;width:18px;height:18px;min-width:18px;margin:0;accent-color:#a78bfa';check.style.cssText='display:flex;align-items:center;gap:9px;padding:9px 10px;border:1px solid #514264;border-radius:9px;font-size:13px;line-height:1.3;cursor:pointer';check.append(i,make('span','These are the actual executed details.'));f.append(check);
  const err=make('p');err.dataset.actualFillError='true';err.setAttribute('role','alert');err.style.cssText='color:#fca5a5;margin:0;font-size:12px;line-height:1.4;min-width:0;overflow-wrap:anywhere';err.hidden=true;f.append(err);
  const actions=make('div');actions.dataset.actualFillActions='true';actions.style.cssText='display:flex;flex-direction:column;align-items:stretch;flex:0 0 auto;width:100%;min-width:0;position:sticky;bottom:0;padding:7px 0 2px;background:#191421';f.append(actions);
  let submitting=false,completed=false,resetSwipe=()=>{},showSwipeSuccess=null;
  const currentForm=()=>dialog.open&&dialog.contains(f)&&!completed&&!submitting;
  if(root.DKTradePlan?.isMobileDevice?.()){
   i.hidden=true;i.required=false;check.hidden=true;check.style.display='none';
   const slide=make('div'),fill=make('div'),label=make('span','Slide to Send to Swing Desk'),thumb=make('button','→');slide.dataset.swipeConfirm='true';slide.setAttribute('role','group');slide.setAttribute('aria-label','These are the actual executed details. Slide to Send to Swing Desk.');slide.style.cssText='position:relative;display:flex;flex:1;width:100%;min-width:0;align-items:center;justify-content:center;min-height:52px;border:1px solid #6d449b;border-radius:12px;background:#251c35;overflow:hidden;touch-action:none;padding:4px 52px;text-align:center;box-sizing:border-box;color:#eee5f9;font-size:12px;font-weight:600';fill.dataset.swipeFill='true';fill.style.cssText='position:absolute;inset:0 auto 0 0;width:0;background:#6d449b;pointer-events:none;border-radius:0';label.dataset.swipeLabel='true';label.setAttribute('aria-live','polite');label.style.cssText='position:relative;z-index:1;pointer-events:none';thumb.type='button';thumb.dataset.swipeThumb='true';thumb.setAttribute('aria-label','Slide to Send to Swing Desk; keyboard: End or Enter');thumb.style.cssText='position:absolute;left:0;top:0;bottom:0;width:48px;min-width:0;padding:0;margin:0;border:0;border-radius:0;background:#6d449b;color:white;font-size:24px;display:grid;place-items:center;box-sizing:border-box;touch-action:none;cursor:grab';thumb.style.zIndex='2';slide.append(fill,label,thumb);actions.append(slide);
   let drag=null;const travel=()=>Math.max(1,slide.clientWidth-thumb.offsetWidth);
   const paint=(fraction=0,animate=false)=>{const offset=Math.round(travel()*fraction);thumb.style.transition=animate?'transform 180ms ease-out':'none';fill.style.transition=animate?'width 180ms ease-out':'none';thumb.style.transform='translateX('+offset+'px)';fill.style.width=fraction>=1?'100%':fraction>0?(offset+thumb.offsetWidth)+'px':'0px';};
   resetSwipe=()=>{if(completed)return;drag=null;i.checked=false;paint(0,true);};
   showSwipeSuccess=()=>{drag=null;fill.style.transition='none';fill.style.width='100%';fill.style.background='#15803d';slide.style.background='#15803d';slide.style.borderColor='#15803d';slide.style.color='#fff';slide.style.padding='4px 12px';label.textContent='Actual Execution confirmed';label.style.display='inline-flex';label.style.alignItems='center';label.style.justifyContent='center';label.style.gap='7px';label.style.fontSize='14px';const mark=make('span','✓');mark.dataset.swipeSuccessCheck='true';mark.setAttribute('aria-hidden','true');mark.style.cssText='font-size:18px;font-weight:700;line-height:1';label.append(mark);slide.dataset.swipeComplete='true';slide.setAttribute('aria-label','Actual Execution confirmed');thumb.hidden=true;thumb.style.display='none';for(const control of f.elements)if(control!==close)control.disabled=true;};
   const finishSwipe=()=>{if(!currentForm())return;if(!f.reportValidity()){resetSwipe();return;}i.checked=true;f.requestSubmit();if(!completed)resetSwipe();};
   thumb.addEventListener('pointerdown',e=>{if(e.button!==0||!currentForm()||drag)return;drag={id:e.pointerId,x:e.clientX};try{thumb.setPointerCapture(e.pointerId);}catch{}paint(0);e.preventDefault();});
   thumb.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId&&currentForm())paint(Math.max(0,Math.min(1,(e.clientX-drag.x)/travel())));});
   thumb.addEventListener('pointerup',e=>{if(drag?.id!==e.pointerId)return;const ok=e.clientX-drag.x>=travel()*.9;drag=null;if(ok)finishSwipe();else resetSwipe();});
   for(const event of ['pointercancel','lostpointercapture'])thumb.addEventListener(event,()=>{if(drag)resetSwipe();});
   thumb.addEventListener('keydown',e=>{if(['End','Enter',' '].includes(e.key)){e.preventDefault();if(!e.repeat)finishSwipe();}else if(e.key==='ArrowLeft'){e.preventDefault();resetSwipe();}});
   f.addEventListener('input',e=>{if(e.target!==i)resetSwipe();});f.addEventListener('change',e=>{if(e.target!==i)resetSwipe();});
  }else{
   const save=make('button',afterSave?'Confirm & resubmit':'Confirm & submit');save.type='submit';save.className='dk-primary';save.style.cssText='flex:1;min-height:40px;border:0;background:#7654c5;color:white;border-radius:9px;font-weight:600;font-size:13px';actions.append(save);
  }
  f.onsubmit=e=>{e.preventDefault();if(!currentForm()||!i.checked)return;submitting=true;err.hidden=true;try{const values=Object.fromEntries(new FormData(f));if(submit({...values,confirmed:true,stressPct:defaults.stressPct,lotto:defaults.lotto})){completed=true;if(showSwipeSuccess){showSwipeSuccess();if(!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches&&typeof dialog.animate==='function')successAnimation=dialog.animate([{opacity:1,offset:0},{opacity:1,offset:.7},{opacity:0,offset:1}],{duration:1000,fill:'forwards'});successTimer=setTimeout(()=>{if(dialog.open&&dialog.contains(f))dialog.close();},1000);}else dialog.close();}}catch(ex){err.hidden=false;err.textContent=ex.message||String(ex);}finally{submitting=false;if(!completed)resetSwipe();}};
  dialog.replaceChildren(f);dialog.showModal();title.focus({preventScroll:true});
  if(root.DKTradePlan?.mobilePriceEditor)actualWheels=root.DKTradePlan.mobilePriceEditor({host:f,field:name=>f.elements.namedItem(name),getSymbol:()=>fields.tradePlanSymbol||'SPX',allowReference:()=>false,names:['strike','price','qty'],labels:{strike:'Strike',price:'Actual premium USD',qty:'Contracts',stressPct:'Stressed loss %'},rememberNames:[],seedField:()=>null,forceWheels:()=>true,dialogId:'dkActualFillWheelTitle',specFor:name=>({strike:{width:4,maxInteger:5,decimals:2,precision:2,max:99999.99,noReference:true},price:{width:3,maxInteger:6,decimals:4,precision:4,max:100000,noReference:true},qty:{width:2,maxInteger:5,decimals:0,precision:0,max:99999,noReference:true},stressPct:{width:3,maxInteger:3,decimals:2,precision:2,max:100,noReference:true}}[name])});
  return true;
 }
 async function recoverLegacy(record,receipt){
  if(!receipt?.legacyReturnId)return null;
  if(!root.confirm('Confirm this incomplete Undo only if the original entry was erroneous and no actual execution remains unaccounted for. The original journal and Desk history are retained. Continue?'))return null;
  return c.confirmLegacyReturn(record,receipt);
 }
 function attachArchivedRecovery(box,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('small',''),button=make('button','Review / undo Desk submission');button.type='button';button.dataset.legacyArchived=r.id;
  button.onclick=async()=>{button.disabled=true;try{
   const v=await c.readReceipt(r);if(v.status==='returned'){note.textContent='Desk return already confirmed.';return;}
   let out;if(v.legacyReturnId)out=await recoverLegacy(r,v);
   else if(v.status==='accepted'&&v.returnEligible===true){
    if(root.confirm('Undo this archived test or erroneous provisional entry in Swing Desk? Confirm only if no actual fill occurred. Original history is retained.'))out=await c.returnEntry(r,v,{fromArchive:true});
   }else{note.textContent=v.status==='accepted'?'Desk entry remains active. Resolve outstanding receipt/import review first, or reconcile actual executions.':'Ledger review required; no risk released.';return;}
   if(out){note.textContent='Desk return confirmed · journal stays archived';h.onReceipt?.(r,{status:'returned',receipt:out});}
  }catch(e){note.textContent=e.message;}finally{button.disabled=false;}};

  box.append(button,note);
 }
 // Shared manual and post-save confirmation. Only an explicitly acknowledged
 // returned receipt can open the automatic post-save prompt. No mutation occurs
 // on Save changes, Cancel, or a failed/stale receipt read.
 function openExecutionConfirmation(record,v,{afterSave=false,stillCurrent=()=>true}={}){
  const source=B.resolveLinkedSource([record]),fields=h.currentDetails?.(record)||record.fields,savedOwner=h.owner();
  if(!stillCurrent()||h.archived?.(record.id)||c.inFlight(record)||h.executionProtected?.(record))return false;
  if(fields.account!==source.entry.accountKey||fields.instrument!=='0DTE'||h.detailConflict?.(record))throw Error('Resolve account or concurrent journal changes before confirming execution.');
  if((v.entryRevisionId??null)!==source.revisionId||!v.positionId||v.status==='returned'&&!v.returnId)throw Error('Refresh the current execution receipt before submitting.');
  const fingerprint=B.canonicalEntry(fields);
  return confirm(fields,actual=>{
   const latest=h.records().find(x=>x.id===record.id);
   if(!latest||h.owner()!==savedOwner||h.archived?.(record.id)||c.inFlight(record)||h.executionProtected?.(latest)||h.detailConflict?.(latest)||B.resolveLinkedSource([latest]).revisionId!==source.revisionId||B.canonicalEntry(h.currentDetails?.(latest)||latest.fields)!==fingerprint)throw Error('Trade or account changed. Reopen its current record.');
   const cached=c.status(latest);
   if(cached.status!==v.status||cached.positionId!==v.positionId||(cached.entryRevisionId??null)!==source.revisionId||v.status==='returned'&&cached.returnId!==v.returnId)throw Error('Desk receipt changed. Reopen confirmation.');
   const entry=B.makeCorrectedEntry(source,actual,Date.now(),fields);
   if(B.canonicalEntry(entry)===B.canonicalEntry(source.entry)){
    if(v.status==='returned')void c.resubmit(latest,v);
    return true;
   }
   const amendment={id:h.newRevisionId(),kind:B.amendmentKind,at:Date.now(),parentRevisionId:source.revisionId,basePositionId:v.positionId,returnId:v.status==='returned'?v.returnId:null,entry,text:'Confirmed correction of provisional linked execution; prior submissions retained.'};
   const saved=h.saveCorrection(latest.id,amendment);
   if(!saved)throw Error('Correction was not saved; no submission sent.');
   void c.submit(saved,{force:true});return true;
  },source.entry.entry,v.status==='returned',null,{afterSave});
 }
 async function promptReturnedAfterSave(id,stillCurrent=()=>true){
  if(!h.enabled()||!h.owner()||!stillCurrent())return false;
  const record=h.records().find(x=>x.id===id);
  if(!record?.riskDeskEntry||record.status!=='live'||h.archived?.(id)||h.executionProtected?.(record)||h.detailConflict?.(record)||c.inFlight(record))return false;
  const owner=h.owner();
  try{
   const v=await c.readReceipt(record),latest=h.records().find(x=>x.id===id);
   if(!latest||owner!==h.owner()||!stillCurrent()||v.status!=='returned'||!v.returnId||document.querySelector('dialog[open]'))return false;
   return openExecutionConfirmation(latest,v,{afterSave:true,stillCurrent});
  }catch(e){if(owner===h.owner()&&stillCurrent())h.onError?.(record,e);return false;}
 }
 function attachRecord(box,actions,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('p','Risk Desk: '+c.status(r).status);note.className='dk-muted';note.dataset.riskRecord=r.id;box.append(note);
  const retry=make('button','Submit to Swing Desk');retry.type='button';retry.dataset.riskRetry=r.id;retry.onclick=async()=>{
   const record=h.records().find(x=>x.id===r.id);if(!record||retry.disabled||retry.dataset.checking==='true')return;
   retry.dataset.checking='true';paintRetry(retry,record);
   try{
    let v=await c.readReceipt(record);
    if(h.archived?.(record.id)||c.inFlight(record))return;
    if(h.executionProtected?.(record)){h.onError?.(record,Error('Broker-linked execution must be reconciled, not resubmitted.'));return;}
    if(v.status==='review'&&v.legacyReturnId){const recovered=await recoverLegacy(record,v);if(!recovered)return;v=recovered;}
    if(['accepted','closed'].includes(v.status))return;
    if(v.status==='review'){h.onError?.(record,Error(v.reason||'Ledger review required; no risk released'));return;}
    if(!['accepted','returned'].includes(v.status)){void c.submit(record,{force:true});return;}
    const latest=h.records().find(x=>x.id===r.id);
    if(latest)openExecutionConfirmation(latest,v);
   }catch(e){h.onError?.(record,e);}finally{delete retry.dataset.checking;paintRetry(retry,record);}
  };actions.append(retry);paintRetry(retry,r);
 }
 async function archiveRecord(record){
  if(!h.enabled()||!record.riskDeskEntry)return false;
  if(c.inFlight(record)||h.archived?.(record.id))return true;
  if(document.getElementById('dkRiskArchiveDialog'))return true;
  const owner=h.owner(),d=make('dialog');d.id='dkRiskArchiveDialog';d.style.cssText='width:min(420px,calc(100% - 24px));box-sizing:border-box;background:#191421;color:#e9e2f2;border:1px solid #665082;border-radius:14px;padding:14px';
  const title=make('h3','Archive linked trade?'),note=make('p','Checking the current Desk reservation.'),status=make('small','Checking current Risk Desk receipt…'),actions=make('div'),archive=make('button','Archive & undo Desk submission'),cancel=make('button','Cancel');
  status.setAttribute('role','status');actions.style.cssText='display:flex;flex-direction:column;gap:8px;margin-top:12px';for(const b of [archive,cancel]){b.type='button';b.style.minHeight='40px';actions.append(b);}archive.disabled=true;d.append(title,note,status,actions);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});
  let busy=false,expected=null,returnedReceipt=null;d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  const currentOwner=()=>!!owner&&h.owner()===owner;
  const setBusy=value=>{busy=value;cancel.disabled=value;archive.disabled=value||!currentOwner()||!(expected||returnedReceipt);archive.classList.toggle('dk-primary',!archive.disabled);};
  function paintReceipt(v){
   const current=c.status(record),revision=B.resolveLinkedSource([record]).revisionId;
   const exact=currentOwner()&&(v.entryRevisionId??null)===revision&&current.status===v.status&&!!v.positionId;
   returnedReceipt=exact&&v.status==='returned'&&v.returnId?v:null;
   expected=exact&&!h.executionProtected?.(record)&&Number.isSafeInteger(v.ledgerRevision)&&(v.status==='accepted'&&v.returnEligible===true||v.status==='review'&&v.legacyReturnId)?v:null;
   archive.textContent=returnedReceipt?'Archive returned journal':'Archive & undo Desk submission';
   title.textContent=returnedReceipt?'Archive returned trade?':'Archive linked trade?';
   note.textContent=returnedReceipt?'Desk Undo is already confirmed. Archive the journal; no additional risk is released.':expected?'Archive this erroneous or test entry and release its Desk reservation. History is retained. Only confirm if no actual execution occurred.':'Desk Undo is not available. The linked journal cannot be archived through this action until the reservation is safely resolved.';
   status.textContent=returnedReceipt?'✓ Desk undo confirmed · no additional risk to release':expected?(expected.legacyReturnId?'Finish the incomplete Desk Undo.':''):'Desk return unavailable: '+v.status+'. Reconcile actual executions or try again once the receipt is confirmed.';
   status.style.color=returnedReceipt?'#86efac':expected?'':'#facc15';
   setBusy(false);
  }
  function unavailable(e){expected=returnedReceipt=null;archive.textContent='Archive & undo Desk submission';title.textContent='Archive linked trade?';note.textContent='Cannot confirm Desk Undo. The journal and Desk risk remain protected.';status.textContent='Risk Desk unavailable — '+(e?.message||'try again later');status.style.color='#facc15';setBusy(false);}
  cancel.onclick=()=>{if(!busy)d.close();};
  archive.onclick=async()=>{
   if(busy||archive.disabled||!currentOwner()||c.inFlight(record)||h.archived?.(record.id))return;
   if(returnedReceipt){
    const previous=returnedReceipt;setBusy(true);
    try{const latest=await c.readReceipt(record);if(!d.open)return;paintReceipt(latest);if(!returnedReceipt||returnedReceipt.returnId!==previous.returnId||returnedReceipt.positionId!==previous.positionId||!currentOwner()||c.inFlight(record)){status.textContent='Desk receipt changed. Review the current status before archiving.';return;}
     if(h.archive?.(record.id)){d.close();render();void c.refresh(true);}else status.textContent='Journal archive was not saved. Try again.';
    }catch(e){if(d.open)unavailable(e);}return;
   }
   if(!expected)return;
   if(h.executionProtected?.(record)){paintReceipt(c.status(record));return;}
   const receipt=expected;setBusy(true);status.textContent='Waiting for Risk Desk acknowledgement…';
   try{
    const out=receipt.legacyReturnId?await c.confirmLegacyReturn(record,receipt):await c.returnEntry(record,receipt);
    if(!currentOwner())throw Error('Cloud account changed');
    if(!h.archive?.(record.id)){paintReceipt(out);status.textContent='Desk undo confirmed; journal archive was not saved. Archive returned journal to finish.';return;}
    d.close();
   }catch(e){if(d.open){unavailable(e);try{const latest=await c.readReceipt(record);if(d.open){paintReceipt(latest);if(!returnedReceipt)status.textContent='Desk Undo not confirmed — '+(e?.message||'try again later')+'. Journal not archived.';}}catch{}}}finally{busy=false;}
  };
  d.showModal();try{const v=await c.readReceipt(record);if(d.open)paintReceipt(v);}catch(e){if(d.open)unavailable(e);}
  return true;
 }
 return Object.assign(c,{render,linkControl,confirm,promptReturnedAfterSave,attachRecord,attachArchivedRecovery,archiveRecord});
}
root.DKRiskBridgeView={mount};
})(typeof globalThis!=='undefined'?globalThis:this);
+(premium*quantity*stress).toFixed(2)+' USD':' · — USD'):'—');
   try{
    const p=Number(f.elements.namedItem('price').value),q=Number(f.elements.namedItem('qty').value),explicit=Object.hasOwn(fields,'plannedLossPct'),has=Object.hasOwn(fields,'maxLossUsd'),pct=B.plannedEntryLossPercent(fields,p,q,existing);
    if(explicit){
     if(pct===null){planSummary.textContent='Planned Loss —';return;}
     const valid=Number.isFinite(p)&&p>0&&p<=100000&&Number.isInteger(q)&&q>0&&q<=99999;
     planSummary.textContent='Planned Loss '+pct+'%'+(valid?' · $'+(p*q*pct).toFixed(2)+' USD (before fees)':' · Confirm actual premium and whole contract quantity to calculate planned loss.');
     return;
    }
    if(pct===null){planSummary.textContent='Planned risk: not set';return;}
    const total=p*q*100,amount=has?Number(fields.maxLossUsd):total*pct/100;
    planSummary.textContent='Planned risk: '+Number(pct.toFixed(2))+'% · $'+amount.toFixed(2)+' USD / $'+total.toFixed(2)+' position premium'+(amount>total?' · capped at 100%':'')+' (before fees)';
   }catch(e){planSummary.textContent='Planned risk: '+e.message;}
  }
  f.addEventListener('input',paintPlannedRisk);f.addEventListener('change',paintPlannedRisk);paintPlannedRisk();
  if(pastEntry)f.append(make('small','Execution session: '+pastEntry.slice(0,10)+' ET · actual entry time from calendar. Exit fills are reconciled separately.'));
  else if(existing)f.append(make('small','Execution session: '+existing.date+' ET · original account retained'));
  const check=make('label'),i=make('input');i.type='checkbox';i.required=true;i.name='confirmed';i.style.cssText='appearance:auto;width:18px;height:18px;min-width:18px;margin:0;accent-color:#a78bfa';check.style.cssText='display:flex;align-items:center;gap:9px;padding:9px 10px;border:1px solid #514264;border-radius:9px;font-size:13px;line-height:1.3;cursor:pointer';check.append(i,make('span','These are the actual executed details.'));f.append(check);
  const err=make('p');err.dataset.actualFillError='true';err.setAttribute('role','alert');err.style.cssText='color:#fca5a5;margin:0;font-size:12px;line-height:1.4;min-width:0;overflow-wrap:anywhere';err.hidden=true;f.append(err);
  const actions=make('div');actions.dataset.actualFillActions='true';actions.style.cssText='display:flex;flex-direction:column;align-items:stretch;flex:0 0 auto;width:100%;min-width:0;position:sticky;bottom:0;padding:7px 0 2px;background:#191421';f.append(actions);
  let submitting=false,completed=false,resetSwipe=()=>{},showSwipeSuccess=null;
  const currentForm=()=>dialog.open&&dialog.contains(f)&&!completed&&!submitting;
  if(root.DKTradePlan?.isMobileDevice?.()){
   i.hidden=true;i.required=false;check.hidden=true;check.style.display='none';
   const slide=make('div'),fill=make('div'),label=make('span','Slide to Send to Swing Desk'),thumb=make('button','→');slide.dataset.swipeConfirm='true';slide.setAttribute('role','group');slide.setAttribute('aria-label','These are the actual executed details. Slide to Send to Swing Desk.');slide.style.cssText='position:relative;display:flex;flex:1;width:100%;min-width:0;align-items:center;justify-content:center;min-height:52px;border:1px solid #6d449b;border-radius:12px;background:#251c35;overflow:hidden;touch-action:none;padding:4px 52px;text-align:center;box-sizing:border-box;color:#eee5f9;font-size:12px;font-weight:600';fill.dataset.swipeFill='true';fill.style.cssText='position:absolute;inset:0 auto 0 0;width:0;background:#6d449b;pointer-events:none;border-radius:0';label.dataset.swipeLabel='true';label.setAttribute('aria-live','polite');label.style.cssText='position:relative;z-index:1;pointer-events:none';thumb.type='button';thumb.dataset.swipeThumb='true';thumb.setAttribute('aria-label','Slide to Send to Swing Desk; keyboard: End or Enter');thumb.style.cssText='position:absolute;left:0;top:0;bottom:0;width:48px;min-width:0;padding:0;margin:0;border:0;border-radius:0;background:#6d449b;color:white;font-size:24px;display:grid;place-items:center;box-sizing:border-box;touch-action:none;cursor:grab';thumb.style.zIndex='2';slide.append(fill,label,thumb);actions.append(slide);
   let drag=null;const travel=()=>Math.max(1,slide.clientWidth-thumb.offsetWidth);
   const paint=(fraction=0,animate=false)=>{const offset=Math.round(travel()*fraction);thumb.style.transition=animate?'transform 180ms ease-out':'none';fill.style.transition=animate?'width 180ms ease-out':'none';thumb.style.transform='translateX('+offset+'px)';fill.style.width=fraction>=1?'100%':fraction>0?(offset+thumb.offsetWidth)+'px':'0px';};
   resetSwipe=()=>{if(completed)return;drag=null;i.checked=false;paint(0,true);};
   showSwipeSuccess=()=>{drag=null;fill.style.transition='none';fill.style.width='100%';fill.style.background='#15803d';slide.style.background='#15803d';slide.style.borderColor='#15803d';slide.style.color='#fff';slide.style.padding='4px 12px';label.textContent='Actual Execution confirmed';label.style.display='inline-flex';label.style.alignItems='center';label.style.justifyContent='center';label.style.gap='7px';label.style.fontSize='14px';const mark=make('span','✓');mark.dataset.swipeSuccessCheck='true';mark.setAttribute('aria-hidden','true');mark.style.cssText='font-size:18px;font-weight:700;line-height:1';label.append(mark);slide.dataset.swipeComplete='true';slide.setAttribute('aria-label','Actual Execution confirmed');thumb.hidden=true;thumb.style.display='none';for(const control of f.elements)if(control!==close)control.disabled=true;};
   const finishSwipe=()=>{if(!currentForm())return;if(!f.reportValidity()){resetSwipe();return;}i.checked=true;f.requestSubmit();if(!completed)resetSwipe();};
   thumb.addEventListener('pointerdown',e=>{if(e.button!==0||!currentForm()||drag)return;drag={id:e.pointerId,x:e.clientX};try{thumb.setPointerCapture(e.pointerId);}catch{}paint(0);e.preventDefault();});
   thumb.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId&&currentForm())paint(Math.max(0,Math.min(1,(e.clientX-drag.x)/travel())));});
   thumb.addEventListener('pointerup',e=>{if(drag?.id!==e.pointerId)return;const ok=e.clientX-drag.x>=travel()*.9;drag=null;if(ok)finishSwipe();else resetSwipe();});
   for(const event of ['pointercancel','lostpointercapture'])thumb.addEventListener(event,()=>{if(drag)resetSwipe();});
   thumb.addEventListener('keydown',e=>{if(['End','Enter',' '].includes(e.key)){e.preventDefault();if(!e.repeat)finishSwipe();}else if(e.key==='ArrowLeft'){e.preventDefault();resetSwipe();}});
   f.addEventListener('input',e=>{if(e.target!==i)resetSwipe();});f.addEventListener('change',e=>{if(e.target!==i)resetSwipe();});
  }else{
   const save=make('button',afterSave?'Confirm & resubmit':'Confirm & submit');save.type='submit';save.className='dk-primary';save.style.cssText='flex:1;min-height:40px;border:0;background:#7654c5;color:white;border-radius:9px;font-weight:600;font-size:13px';actions.append(save);
  }
  f.onsubmit=e=>{e.preventDefault();if(!currentForm()||!i.checked)return;submitting=true;err.hidden=true;try{const values=Object.fromEntries(new FormData(f));if(submit({...values,confirmed:true,stressPct:defaults.stressPct,lotto:defaults.lotto})){completed=true;if(showSwipeSuccess){showSwipeSuccess();if(!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches&&typeof dialog.animate==='function')successAnimation=dialog.animate([{opacity:1,offset:0},{opacity:1,offset:.7},{opacity:0,offset:1}],{duration:1000,fill:'forwards'});successTimer=setTimeout(()=>{if(dialog.open&&dialog.contains(f))dialog.close();},1000);}else dialog.close();}}catch(ex){err.hidden=false;err.textContent=ex.message||String(ex);}finally{submitting=false;if(!completed)resetSwipe();}};
  dialog.replaceChildren(f);dialog.showModal();title.focus({preventScroll:true});
  if(root.DKTradePlan?.mobilePriceEditor)actualWheels=root.DKTradePlan.mobilePriceEditor({host:f,field:name=>f.elements.namedItem(name),getSymbol:()=>fields.tradePlanSymbol||'SPX',allowReference:()=>false,names:['strike','price','qty'],labels:{strike:'Strike',price:'Actual premium USD',qty:'Contracts',stressPct:'Stressed loss %'},rememberNames:[],seedField:()=>null,forceWheels:()=>true,dialogId:'dkActualFillWheelTitle',specFor:name=>({strike:{width:4,maxInteger:5,decimals:2,precision:2,max:99999.99,noReference:true},price:{width:3,maxInteger:6,decimals:4,precision:4,max:100000,noReference:true},qty:{width:2,maxInteger:5,decimals:0,precision:0,max:99999,noReference:true},stressPct:{width:3,maxInteger:3,decimals:2,precision:2,max:100,noReference:true}}[name])});
  return true;
 }
 async function recoverLegacy(record,receipt){
  if(!receipt?.legacyReturnId)return null;
  if(!root.confirm('Confirm this incomplete Undo only if the original entry was erroneous and no actual execution remains unaccounted for. The original journal and Desk history are retained. Continue?'))return null;
  return c.confirmLegacyReturn(record,receipt);
 }
 function attachArchivedRecovery(box,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('small',''),button=make('button','Review / undo Desk submission');button.type='button';button.dataset.legacyArchived=r.id;
  button.onclick=async()=>{button.disabled=true;try{
   const v=await c.readReceipt(r);if(v.status==='returned'){note.textContent='Desk return already confirmed.';return;}
   let out;if(v.legacyReturnId)out=await recoverLegacy(r,v);
   else if(v.status==='accepted'&&v.returnEligible===true){
    if(root.confirm('Undo this archived test or erroneous provisional entry in Swing Desk? Confirm only if no actual fill occurred. Original history is retained.'))out=await c.returnEntry(r,v,{fromArchive:true});
   }else{note.textContent=v.status==='accepted'?'Desk entry remains active. Resolve outstanding receipt/import review first, or reconcile actual executions.':'Ledger review required; no risk released.';return;}
   if(out){note.textContent='Desk return confirmed · journal stays archived';h.onReceipt?.(r,{status:'returned',receipt:out});}
  }catch(e){note.textContent=e.message;}finally{button.disabled=false;}};

  box.append(button,note);
 }
 // Shared manual and post-save confirmation. Only an explicitly acknowledged
 // returned receipt can open the automatic post-save prompt. No mutation occurs
 // on Save changes, Cancel, or a failed/stale receipt read.
 function openExecutionConfirmation(record,v,{afterSave=false,stillCurrent=()=>true}={}){
  const source=B.resolveLinkedSource([record]),fields=h.currentDetails?.(record)||record.fields,savedOwner=h.owner();
  if(!stillCurrent()||h.archived?.(record.id)||c.inFlight(record)||h.executionProtected?.(record))return false;
  if(fields.account!==source.entry.accountKey||fields.instrument!=='0DTE'||h.detailConflict?.(record))throw Error('Resolve account or concurrent journal changes before confirming execution.');
  if((v.entryRevisionId??null)!==source.revisionId||!v.positionId||v.status==='returned'&&!v.returnId)throw Error('Refresh the current execution receipt before submitting.');
  const fingerprint=B.canonicalEntry(fields);
  return confirm(fields,actual=>{
   const latest=h.records().find(x=>x.id===record.id);
   if(!latest||h.owner()!==savedOwner||h.archived?.(record.id)||c.inFlight(record)||h.executionProtected?.(latest)||h.detailConflict?.(latest)||B.resolveLinkedSource([latest]).revisionId!==source.revisionId||B.canonicalEntry(h.currentDetails?.(latest)||latest.fields)!==fingerprint)throw Error('Trade or account changed. Reopen its current record.');
   const cached=c.status(latest);
   if(cached.status!==v.status||cached.positionId!==v.positionId||(cached.entryRevisionId??null)!==source.revisionId||v.status==='returned'&&cached.returnId!==v.returnId)throw Error('Desk receipt changed. Reopen confirmation.');
   const entry=B.makeCorrectedEntry(source,actual,Date.now(),fields);
   if(B.canonicalEntry(entry)===B.canonicalEntry(source.entry)){
    if(v.status==='returned')void c.resubmit(latest,v);
    return true;
   }
   const amendment={id:h.newRevisionId(),kind:B.amendmentKind,at:Date.now(),parentRevisionId:source.revisionId,basePositionId:v.positionId,returnId:v.status==='returned'?v.returnId:null,entry,text:'Confirmed correction of provisional linked execution; prior submissions retained.'};
   const saved=h.saveCorrection(latest.id,amendment);
   if(!saved)throw Error('Correction was not saved; no submission sent.');
   void c.submit(saved,{force:true});return true;
  },source.entry.entry,v.status==='returned',null,{afterSave});
 }
 async function promptReturnedAfterSave(id,stillCurrent=()=>true){
  if(!h.enabled()||!h.owner()||!stillCurrent())return false;
  const record=h.records().find(x=>x.id===id);
  if(!record?.riskDeskEntry||record.status!=='live'||h.archived?.(id)||h.executionProtected?.(record)||h.detailConflict?.(record)||c.inFlight(record))return false;
  const owner=h.owner();
  try{
   const v=await c.readReceipt(record),latest=h.records().find(x=>x.id===id);
   if(!latest||owner!==h.owner()||!stillCurrent()||v.status!=='returned'||!v.returnId||document.querySelector('dialog[open]'))return false;
   return openExecutionConfirmation(latest,v,{afterSave:true,stillCurrent});
  }catch(e){if(owner===h.owner()&&stillCurrent())h.onError?.(record,e);return false;}
 }
 function attachRecord(box,actions,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('p','Risk Desk: '+c.status(r).status);note.className='dk-muted';note.dataset.riskRecord=r.id;box.append(note);
  const retry=make('button','Submit to Swing Desk');retry.type='button';retry.dataset.riskRetry=r.id;retry.onclick=async()=>{
   const record=h.records().find(x=>x.id===r.id);if(!record||retry.disabled||retry.dataset.checking==='true')return;
   retry.dataset.checking='true';paintRetry(retry,record);
   try{
    let v=await c.readReceipt(record);
    if(h.archived?.(record.id)||c.inFlight(record))return;
    if(h.executionProtected?.(record)){h.onError?.(record,Error('Broker-linked execution must be reconciled, not resubmitted.'));return;}
    if(v.status==='review'&&v.legacyReturnId){const recovered=await recoverLegacy(record,v);if(!recovered)return;v=recovered;}
    if(['accepted','closed'].includes(v.status))return;
    if(v.status==='review'){h.onError?.(record,Error(v.reason||'Ledger review required; no risk released'));return;}
    if(!['accepted','returned'].includes(v.status)){void c.submit(record,{force:true});return;}
    const latest=h.records().find(x=>x.id===r.id);
    if(latest)openExecutionConfirmation(latest,v);
   }catch(e){h.onError?.(record,e);}finally{delete retry.dataset.checking;paintRetry(retry,record);}
  };actions.append(retry);paintRetry(retry,r);
 }
 async function archiveRecord(record){
  if(!h.enabled()||!record.riskDeskEntry)return false;
  if(c.inFlight(record)||h.archived?.(record.id))return true;
  if(document.getElementById('dkRiskArchiveDialog'))return true;
  const owner=h.owner(),d=make('dialog');d.id='dkRiskArchiveDialog';d.style.cssText='width:min(420px,calc(100% - 24px));box-sizing:border-box;background:#191421;color:#e9e2f2;border:1px solid #665082;border-radius:14px;padding:14px';
  const title=make('h3','Archive linked trade?'),note=make('p','Checking the current Desk reservation.'),status=make('small','Checking current Risk Desk receipt…'),actions=make('div'),archive=make('button','Archive & undo Desk submission'),cancel=make('button','Cancel');
  status.setAttribute('role','status');actions.style.cssText='display:flex;flex-direction:column;gap:8px;margin-top:12px';for(const b of [archive,cancel]){b.type='button';b.style.minHeight='40px';actions.append(b);}archive.disabled=true;d.append(title,note,status,actions);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});
  let busy=false,expected=null,returnedReceipt=null;d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  const currentOwner=()=>!!owner&&h.owner()===owner;
  const setBusy=value=>{busy=value;cancel.disabled=value;archive.disabled=value||!currentOwner()||!(expected||returnedReceipt);archive.classList.toggle('dk-primary',!archive.disabled);};
  function paintReceipt(v){
   const current=c.status(record),revision=B.resolveLinkedSource([record]).revisionId;
   const exact=currentOwner()&&(v.entryRevisionId??null)===revision&&current.status===v.status&&!!v.positionId;
   returnedReceipt=exact&&v.status==='returned'&&v.returnId?v:null;
   expected=exact&&!h.executionProtected?.(record)&&Number.isSafeInteger(v.ledgerRevision)&&(v.status==='accepted'&&v.returnEligible===true||v.status==='review'&&v.legacyReturnId)?v:null;
   archive.textContent=returnedReceipt?'Archive returned journal':'Archive & undo Desk submission';
   title.textContent=returnedReceipt?'Archive returned trade?':'Archive linked trade?';
   note.textContent=returnedReceipt?'Desk Undo is already confirmed. Archive the journal; no additional risk is released.':expected?'Archive this erroneous or test entry and release its Desk reservation. History is retained. Only confirm if no actual execution occurred.':'Desk Undo is not available. The linked journal cannot be archived through this action until the reservation is safely resolved.';
   status.textContent=returnedReceipt?'✓ Desk undo confirmed · no additional risk to release':expected?(expected.legacyReturnId?'Finish the incomplete Desk Undo.':''):'Desk return unavailable: '+v.status+'. Reconcile actual executions or try again once the receipt is confirmed.';
   status.style.color=returnedReceipt?'#86efac':expected?'':'#facc15';
   setBusy(false);
  }
  function unavailable(e){expected=returnedReceipt=null;archive.textContent='Archive & undo Desk submission';title.textContent='Archive linked trade?';note.textContent='Cannot confirm Desk Undo. The journal and Desk risk remain protected.';status.textContent='Risk Desk unavailable — '+(e?.message||'try again later');status.style.color='#facc15';setBusy(false);}
  cancel.onclick=()=>{if(!busy)d.close();};
  archive.onclick=async()=>{
   if(busy||archive.disabled||!currentOwner()||c.inFlight(record)||h.archived?.(record.id))return;
   if(returnedReceipt){
    const previous=returnedReceipt;setBusy(true);
    try{const latest=await c.readReceipt(record);if(!d.open)return;paintReceipt(latest);if(!returnedReceipt||returnedReceipt.returnId!==previous.returnId||returnedReceipt.positionId!==previous.positionId||!currentOwner()||c.inFlight(record)){status.textContent='Desk receipt changed. Review the current status before archiving.';return;}
     if(h.archive?.(record.id)){d.close();render();void c.refresh(true);}else status.textContent='Journal archive was not saved. Try again.';
    }catch(e){if(d.open)unavailable(e);}return;
   }
   if(!expected)return;
   if(h.executionProtected?.(record)){paintReceipt(c.status(record));return;}
   const receipt=expected;setBusy(true);status.textContent='Waiting for Risk Desk acknowledgement…';
   try{
    const out=receipt.legacyReturnId?await c.confirmLegacyReturn(record,receipt):await c.returnEntry(record,receipt);
    if(!currentOwner())throw Error('Cloud account changed');
    if(!h.archive?.(record.id)){paintReceipt(out);status.textContent='Desk undo confirmed; journal archive was not saved. Archive returned journal to finish.';return;}
    d.close();
   }catch(e){if(d.open){unavailable(e);try{const latest=await c.readReceipt(record);if(d.open){paintReceipt(latest);if(!returnedReceipt)status.textContent='Desk Undo not confirmed — '+(e?.message||'try again later')+'. Journal not archived.';}}catch{}}}finally{busy=false;}
  };
  d.showModal();try{const v=await c.readReceipt(record);if(d.open)paintReceipt(v);}catch(e){if(d.open)unavailable(e);}
  return true;
 }
 return Object.assign(c,{render,linkControl,confirm,promptReturnedAfterSave,attachRecord,attachArchivedRecovery,archiveRecord});
}
root.DKRiskBridgeView={mount};
})(typeof globalThis!=='undefined'?globalThis:this);
