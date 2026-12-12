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
    const blocked=unverified||r.locked||r.unresolvedReceipts||r.syncStatus!=='confirmed';
    const remaining=blocked?0:r.spendableCad,percent=unverified?0:r.allocationCad>0?Math.round(Math.min(1,Math.max(0,remaining/r.allocationCad))*100):0;
    const row=make('div');row.style.cssText='display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-variant-numeric:tabular-nums';
    const ring=make('div');ring.style.cssText='width:58px;height:58px;flex:0 0 58px;border-radius:50%;display:grid;place-items:center;background:conic-gradient('+(blocked||remaining<=0?'#fca5a5':'#bd9af9')+' '+percent+'%,#3b3047 0)';
    const inner=make('strong',unverified?'—':percent+'%');inner.style.cssText='width:46px;height:46px;display:grid;place-items:center;border-radius:50%;background:#17121f;color:#e9defb;font-size:13px';ring.append(inner);
    const primary=make('div'),caption=make('small','DAILY RISK LEFT · CAD'),amount=make('strong',unverified?'—':';caption.style.cssText='font-size:9px;letter-spacing:.08em;color:#baacc9';amount.style.cssText='display:block;font-size:22px;line-height:1.15;color:'+(blocked||remaining<=0?'#fca5a5':'#d6baff');primary.append(caption,amount);
    const mini=make('div');mini.style.cssText='display:flex;flex:1;flex-wrap:wrap;gap:4px 12px;justify-content:space-between;min-width:0';
    for(const [label,v] of [['Used',r.realizedLossCad+r.reservedRiskCad],['Losses',r.realizedLossCad],['Reserved',r.reservedRiskCad],['Cap',r.allocationCad]]){const cell=make('div'),l=make('small',label),value=make('strong','$'+v.toFixed(2));l.style.cssText='display:block;color:#b8aec7;font-size:10px';value.style.cssText='display:block;color:#e4dcef;font-size:12px';cell.append(l,value);mini.append(cell);}
    row.append(ring,primary,mini);box.append(row);const footer=make('small',r.accountName+' · '+(unverified?(pending||c.loading?'Synchronizing — last known values':'Unavailable — last known values'):blocked?(r.locked?'Locked':'Review required'):remaining<=0?'Exhausted':'Synced')+' · '+r.sessionDateET+' ET'+(unverified?' · Last known remaining );footer.style.cssText='display:block;font-size:10px;color:#baacc9;margin-top:4px';box.append(footer);
    if(r.locked&&fresh){const t=Math.max(0,Math.ceil((Number(r.lockoutUntilMs)-Date.now())/1000));box.append(make('strong','TRADING LOCKED - '+[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(x=>String(x).padStart(2,'0')).join(':')));}
    if(unverified)box.append(make('small',c.error||'No additional linked capacity is confirmed.'));
    if(r.unresolvedReceipts)box.append(make('small','Unresolved entry receipt - review required.'));
    if(r.exceededCad>0)box.append(make('strong','Risk exceeded by CAD $'+r.exceededCad.toFixed(2)));
    box.style.color=blocked||r.spendableCad<=0?'#fca5a5':'#86efac';
   }
   h.paint?.();
  }
  for(const button of document.querySelectorAll('[data-risk-retry]')){const r=h.records().find(x=>x.id===button.dataset.riskRetry);if(!r)continue;const v=c.status(r);button.textContent='Submit to Swing Desk';button.hidden=['closed','verified'].includes(v.status)||v.returnEligible===false&&v.status==='accepted';button.disabled=['conflict','return_pending'].includes(v.status)||!!h.archived?.(r.id);}
  for(const node of document.querySelectorAll('[data-risk-record]')){
   const r=h.records().find(x=>x.id===node.dataset.riskRecord);if(!r)continue;
   const v=c.status(r);let info='';try{const e=B.resolveLinkedSource([r]).entry.entry;info=' · '+e.ticker+' '+e.strike+(e.optionType==='Call'?'C':'P')+' · '+e.qty+' @ '+e.price.toFixed(2)+' USD';}catch{}node.textContent='Risk Desk: '+v.status+info+(v.reason?' / '+v.reason:'');node.style.color=['accepted','closed'].includes(v.status)?'#86efac':'#facc15';
  }
 }
 c=root.DKRiskBridgeUI.create({...h,onChange:render});
 function linkControl(card,a){
  if(!h.enabled()||a.accountType!=='Options')return;
  const note=make('small','Risk Desk: enter the pairing code from your selected 0DTE portfolio.'),input=make('input'),button=make('button','Connect Risk Desk');
  input.type='password';input.autocomplete='off';input.placeholder='Pairing code';input.setAttribute('aria-label','Pairing code for '+a.label);button.type='button';
  button.onclick=async()=>{button.disabled=true;try{await c.pair(a.key,input.value.trim().toLowerCase());input.value='';input.hidden=true;button.hidden=true;note.textContent='Connected';void c.refresh(true);void c.scan();}catch(e){note.textContent=e.message;}finally{button.disabled=false;}};
  card.append(note,input,button);
  void c.check(a.key).then(r=>{note.textContent='Connected - '+r.accountName;input.hidden=true;button.hidden=true;}).catch(e=>{if(e.code!=='NOT_LINKED')note.textContent=e.message;});
 }
 let dialog,actualWheels;
 function confirm(fields,submit,existing=null,preferPlan=true){
  const defaults=B.confirmationDefaults(fields,existing,preferPlan);
  if(dialog?.open)return;
  if(!dialog){dialog=make('dialog');dialog.id='dkActualFillDialog';dialog.style.cssText='color:#e9e2f2;background:#191421;border:1px solid #665082;border-radius:14px;width:min(460px,calc(100% - 24px));max-height:88dvh;overflow:auto;padding:14px;box-sizing:border-box';document.body.append(dialog);dialog.addEventListener('close',()=>{actualWheels?.destroy();actualWheels=null;});}
  const f=make('form');f.method='dialog';f.className='dk-actual-fill-form';f.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 12px;align-items:start';
  const wide=n=>{n.style.gridColumn='1/-1';return n;};
  const fieldStyle='display:flex;flex-direction:column;gap:4px;min-width:0;font-size:12px;color:#cfc4df';
  const inputStyle='display:block;width:100%;box-sizing:border-box;background:#15111e;color:#eee5f9;border:1px solid #65507b;border-radius:8px;min-height:38px;padding:6px 9px;font-size:14px';
  const title=wide(make('h2',existing?'Submit to Swing Desk':'Confirm actual 0DTE entry')),description=wide(make('p',existing?'Correct an erroneous provisional execution only. Original account, session and journal retained.':'Confirm the actual execution before reserving risk.'));title.style.cssText='margin:0;font-size:17px';description.style.cssText='margin:0;color:#b9aecb;font-size:12px;line-height:1.4';f.append(title,description);
  function input(name,label,value,type='text',min,step){
   const l=make('label',label),i=make('input');l.style.cssText=fieldStyle;i.name=name;i.type=type;i.required=true;i.value=value??'';i.style.cssText=inputStyle;
   if(min!=null)i.min=min;if(step!=null)i.step=step;l.append(i);f.append(l);return i;
  }
  input('ticker','Option root',defaults.ticker);
  const side=make('label','Call / Put'),sel=make('select');side.style.cssText=fieldStyle;sel.name='optionType';sel.required=true;
  for(const v of ['Call','Put']){const o=make('option',v);o.value=v;sel.append(o);}sel.value=defaults.optionType;sel.style.cssText=inputStyle;side.append(sel);f.append(side);
  input('strike','Strike',defaults.strike,'text');input('price','Actual premium USD',defaults.price,'text');input('qty','Contracts',defaults.qty,'text');input('time','Actual time ET',defaults.time,'time',null,'1');
  const stressSummary=wide(make('small','Stress loss: '+(defaults.stressPct===''?'Not set':defaults.stressPct+'%')+(defaults.lotto?' · Lotto':'')+' · inherited from trade plan'));stressSummary.style.cssText='color:#b9aecb;font-size:12px';f.append(stressSummary);
  if(existing){const date=wide(make('small','Execution session: '+existing.date+' ET'));date.style.cssText='color:#b9aecb;font-size:12px';f.append(date);}
  const check=wide(make('label')),i=make('input');i.type='checkbox';i.required=true;i.name='confirmed';i.style.cssText='appearance:auto;width:18px;height:18px;min-width:18px;margin:0;accent-color:#a78bfa';check.style.cssText+=';display:flex;align-items:center;gap:9px;padding:9px 10px;border:1px solid #514264;border-radius:9px;font-size:13px;line-height:1.3;cursor:pointer';check.append(i,make('span','These are the actual executed details.'));f.append(check);
  const err=wide(make('p'));err.style.cssText='color:#fca5a5;margin:0;font-size:12px';err.hidden=true;f.append(err);
  const actions=wide(make('div')),cancel=make('button','Cancel'),save=make('button','Confirm & submit');cancel.type='button';save.type='submit';save.className='dk-primary';actions.style.cssText='display:flex;gap:8px;position:sticky;bottom:0;padding:7px 0 2px;background:#191421';cancel.style.cssText='flex:1;min-height:40px;border:1px solid #65507b;background:#211a2c;color:#e9e2f2;border-radius:9px;font-size:13px';save.style.cssText='flex:2;min-height:40px;border:0;background:#7654c5;color:white;border-radius:9px;font-weight:600;font-size:13px';cancel.onclick=()=>dialog.close();actions.append(cancel,save);f.append(actions);
  f.onsubmit=e=>{e.preventDefault();if(!i.checked)return;try{const values=Object.fromEntries(new FormData(f));if(submit({...values,confirmed:true,stressPct:defaults.stressPct,lotto:defaults.lotto}))dialog.close();}catch(ex){err.hidden=false;err.textContent=ex.message||String(ex);}};
  dialog.replaceChildren(f);dialog.showModal();
  if(root.DKTradePlan?.mobilePriceEditor)actualWheels=root.DKTradePlan.mobilePriceEditor({host:f,field:name=>f.elements.namedItem(name),getSymbol:()=>fields.tradePlanSymbol||'SPX',allowReference:()=>false,names:['strike','price','qty'],labels:{strike:'Strike',price:'Actual premium USD',qty:'Contracts',stressPct:'Stressed loss %'},rememberNames:[],seedField:()=>null,forceWheels:()=>true,dialogId:'dkActualFillWheelTitle',specFor:name=>({strike:{width:4,maxInteger:5,decimals:2,precision:2,max:99999.99,noReference:true},price:{width:3,maxInteger:6,decimals:4,precision:4,max:100000,noReference:true},qty:{width:2,maxInteger:5,decimals:0,precision:0,max:99999,noReference:true},stressPct:{width:3,maxInteger:3,decimals:2,precision:2,max:100,noReference:true}}[name])});
 }
 function attachRecord(box,actions,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('p','Risk Desk: '+c.status(r).status);note.className='dk-muted';note.dataset.riskRecord=r.id;box.append(note);
  const retry=make('button','Submit to Swing Desk');retry.type='button';retry.dataset.riskRetry=r.id;retry.onclick=()=>{
   const record=h.records().find(x=>x.id===r.id);if(!record)return;
   const v=c.status(record);
   if(!['accepted','returned'].includes(v.status)){void c.submit(record,{force:true});return;}
   const source=B.resolveLinkedSource([record]);
   const fields=h.currentDetails?.(record)||record.fields;
   if(fields.account!==source.entry.accountKey||fields.instrument!=='0DTE'){h.onError?.(record,Error('Original account and trading session must be retained; reconcile account changes separately.'));return;}
   if(h.detailConflict?.(record)){h.onError?.(record,Error('Resolve concurrent journal edits before confirming execution.'));return;}
   confirm(fields,actual=>{
    const entry=B.makeCorrectedEntry(source,actual);
    if(B.canonicalEntry(entry)===B.canonicalEntry(source.entry)){
     if(v.status==='returned')void c.resubmit(record);
     return true;
    }
    const amendment={id:h.newRevisionId(),kind:B.amendmentKind,at:Date.now(),parentRevisionId:source.revisionId,basePositionId:v.positionId,returnId:v.status==='returned'?v.returnId:null,entry,text:'Confirmed correction of provisional linked execution; prior submissions retained.'};
    const saved=h.saveCorrection(record.id,amendment);
    if(!saved)throw Error('Correction was not saved; no submission sent.');
    void c.submit(saved,{force:true});return true;
   },source.entry.entry,v.status==='returned');
  };actions.append(retry);
 }
 return Object.assign(c,{render,linkControl,confirm,attachRecord});
}
root.DKRiskBridgeView={mount};
})(typeof globalThis!=='undefined'?globalThis:this);
+remaining.toFixed(2));caption.style.cssText='font-size:9px;letter-spacing:.08em;color:#baacc9';amount.style.cssText='display:block;font-size:22px;line-height:1.15;color:'+(blocked||remaining<=0?'#fca5a5':'#d6baff');primary.append(caption,amount);
    const mini=make('div');mini.style.cssText='display:flex;flex:1;flex-wrap:wrap;gap:4px 12px;justify-content:space-between;min-width:0';
    for(const [label,v] of [['Used',r.realizedLossCad+r.reservedRiskCad],['Losses',r.realizedLossCad],['Reserved',r.reservedRiskCad],['Cap',r.allocationCad]]){const cell=make('div'),l=make('small',label),value=make('strong','$'+v.toFixed(2));l.style.cssText='display:block;color:#b8aec7;font-size:10px';value.style.cssText='display:block;color:#e4dcef;font-size:12px';cell.append(l,value);mini.append(cell);}
    row.append(ring,primary,mini);box.append(row);const footer=make('small',r.accountName+' · '+(blocked?'Risk unavailable':'Synced')+' · '+r.sessionDateET+' ET');footer.style.cssText='display:block;font-size:10px;color:#baacc9;margin-top:4px';box.append(footer);
    if(r.locked){const t=Math.max(0,Math.ceil((Number(r.lockoutUntilMs)-Date.now())/1000));box.append(make('strong','TRADING LOCKED - '+[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(x=>String(x).padStart(2,'0')).join(':')));}
    if(r.unresolvedReceipts)box.append(make('small','Unresolved entry receipt - review required.'));
    if(r.exceededCad>0)box.append(make('strong','Risk exceeded by CAD $'+r.exceededCad.toFixed(2)));
    box.style.color=blocked||r.spendableCad<=0?'#fca5a5':'#86efac';
   }
   h.paint?.();
  }
  for(const button of document.querySelectorAll('[data-risk-retry]')){const r=h.records().find(x=>x.id===button.dataset.riskRetry);if(!r)continue;const v=c.status(r);button.textContent='Submit to Swing Desk';button.hidden=v.status==='closed';button.disabled=v.status==='conflict';}
  for(const node of document.querySelectorAll('[data-risk-record]')){
   const r=h.records().find(x=>x.id===node.dataset.riskRecord);if(!r)continue;
   const v=c.status(r);let info='';try{const e=B.resolveLinkedSource([r]).entry.entry;info=' · '+e.ticker+' '+e.strike+(e.optionType==='Call'?'C':'P')+' · '+e.qty+' @ '+e.price.toFixed(2)+' USD';}catch{}node.textContent='Risk Desk: '+v.status+info+(v.reason?' / '+v.reason:'');node.style.color=['accepted','closed'].includes(v.status)?'#86efac':'#facc15';
  }
 }
 c=root.DKRiskBridgeUI.create({...h,onChange:render});
 function linkControl(card,a){
  if(!h.enabled()||a.accountType!=='Options')return;
  const note=make('small','Risk Desk: enter the pairing code from your selected 0DTE portfolio.'),input=make('input'),button=make('button','Connect Risk Desk');
  input.type='password';input.autocomplete='off';input.placeholder='Pairing code';input.setAttribute('aria-label','Pairing code for '+a.label);button.type='button';
  button.onclick=async()=>{button.disabled=true;try{await c.pair(a.key,input.value.trim().toLowerCase());input.value='';input.hidden=true;button.hidden=true;note.textContent='Connected';void c.refresh(true);void c.scan();}catch(e){note.textContent=e.message;}finally{button.disabled=false;}};
  card.append(note,input,button);
  void c.check(a.key).then(r=>{note.textContent='Connected - '+r.accountName;input.hidden=true;button.hidden=true;}).catch(e=>{if(e.code!=='NOT_LINKED')note.textContent=e.message;});
 }
 let dialog,actualWheels;
 function confirm(fields,submit,existing=null){
  if(dialog?.open)return;
  if(!dialog){dialog=make('dialog');dialog.id='dkActualFillDialog';dialog.style.cssText='color:#e9e2f2;background:#191421;border:1px solid #665082;border-radius:14px;width:min(500px,calc(100% - 32px));max-height:85vh;overflow:auto;padding:14px;box-sizing:border-box';document.body.append(dialog);dialog.addEventListener('close',()=>{actualWheels?.destroy();actualWheels=null;});}
  const f=make('form');f.method='dialog';f.className='dk-form';f.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px';
  const wide=n=>{n.style.gridColumn='1/-1';return n;};
  f.append(wide(make('h2',existing?'Submit to Swing Desk':'Confirm actual 0DTE entry')),wide(make('p',existing?'Original trade and notes stay in Market State. Correct only an erroneous provisional execution; do not use this for a new trade.':'Confirm the actual execution. The original journal is saved before Risk Desk receives the position.')));
  function input(name,label,value,type='text',min,step){
   const l=make('label',label),i=make('input');i.name=name;i.type=type;i.required=true;i.value=value??'';i.style.cssText='width:100%;box-sizing:border-box;background:#15111e;color:#eee5f9;border:1px solid #65507b;border-radius:9px;min-height:44px;padding:7px 10px;font:inherit';
   if(min!=null)i.min=min;if(step!=null)i.step=step;l.append(i);f.append(l);return i;
  }
  input('ticker','Option root',existing?.ticker||(fields.tradePlanSymbol==='SPX'?'SPXW':fields.tradePlanSymbol||''));
  const side=make('label','Call / Put'),sel=make('select');sel.name='optionType';
  for(const v of ['Call','Put']){const o=make('option',v);o.value=v;sel.append(o);}sel.value=existing?.optionType||(fields.direction==='Short'?'Put':'Call');sel.style.cssText='width:100%;background:#15111e;color:#eee5f9;border:1px solid #65507b;border-radius:9px;min-height:44px;font:inherit';side.append(sel);f.append(side);
  input('strike','Strike',existing?.strike??'','text');input('price','Actual premium USD',existing?.price??fields.plannedPremiumEntry??'','text');input('qty','Contracts',existing?.qty??(fields.plannedTradeQuantity>0?fields.plannedTradeQuantity:''),'text');input('time','Actual time ET',existing?.time||B.etParts().time,'time',null,'1');
  let stress,lotto;
  if(existing){const date=wide(make('small','Execution session: '+existing.date+' ET · Original account retained'));f.append(date);stress=input('stressPct','Stressed loss %',existing.stressPct,'text');const l=make('label','Lotto (100% loss)'),check=make('input');check.name='lotto';check.type='checkbox';check.checked=existing.lotto===true;let priorStress=String(existing.stressPct);check.onchange=()=>{if(check.checked){priorStress=stress.value;stress.value='100';}else stress.value=priorStress;stress.disabled=check.checked;};stress.disabled=check.checked;l.append(check);f.append(l);lotto=check;}
  const check=make('label'),i=make('input');i.type='checkbox';i.required=true;i.name='confirmed';check.append(i,document.createTextNode(' These are the actual executed details.'));f.append(wide(check));
  const err=wide(make('p'));err.style.color='#fca5a5';f.append(err);
  const actions=wide(make('div')),cancel=make('button','Cancel'),save=make('button','Confirm & submit');cancel.type='button';save.type='submit';save.className='dk-primary';cancel.onclick=()=>dialog.close();actions.append(cancel,save);f.append(actions);
  f.onsubmit=e=>{e.preventDefault();try{const values=Object.fromEntries(new FormData(f));if(submit({...values,confirmed:i.checked,...(existing?{stressPct:lotto.checked?100:stress.value,lotto:lotto.checked}:{})}))dialog.close();}catch(ex){err.textContent=ex.message||String(ex);}};
  dialog.replaceChildren(f);dialog.showModal();
  if(root.DKTradePlan?.mobilePriceEditor)actualWheels=root.DKTradePlan.mobilePriceEditor({host:f,field:name=>f.elements.namedItem(name),getSymbol:()=>fields.tradePlanSymbol||'SPX',allowReference:()=>false,names:existing?['strike','price','qty','stressPct']:['strike','price','qty'],labels:{strike:'Strike',price:'Actual premium USD',qty:'Contracts',stressPct:'Stressed loss %'},rememberNames:[],seedField:()=>null,forceWheels:()=>true,dialogId:'dkActualFillWheelTitle',specFor:name=>({strike:{width:4,maxInteger:5,decimals:3,precision:3,max:99999.999,noReference:true},price:{width:3,maxInteger:6,decimals:4,precision:4,max:100000,noReference:true},qty:{width:2,maxInteger:5,decimals:0,precision:0,max:99999,noReference:true},stressPct:{width:3,maxInteger:3,decimals:2,precision:2,max:100,noReference:true}}[name])});
 }
 function attachRecord(box,actions,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('p','Risk Desk: '+c.status(r).status);note.className='dk-muted';note.dataset.riskRecord=r.id;box.append(note);
  const retry=make('button','Submit to Swing Desk');retry.type='button';retry.dataset.riskRetry=r.id;retry.onclick=()=>{
   const record=h.records().find(x=>x.id===r.id);if(!record)return;
   const v=c.status(record);
   if(!['accepted','returned'].includes(v.status)){void c.submit(record,{force:true});return;}
   const source=B.resolveLinkedSource([record]);
   confirm(record.fields,actual=>{
    const entry=B.makeCorrectedEntry(source,actual);
    if(B.canonicalEntry(entry)===B.canonicalEntry(source.entry)){
     if(v.status==='returned')void c.resubmit(record);
     return true;
    }
    const amendment={id:h.newRevisionId(),kind:B.amendmentKind,at:Date.now(),parentRevisionId:source.revisionId,basePositionId:v.positionId,returnId:v.status==='returned'?v.returnId:null,entry,text:'Confirmed correction of provisional linked execution; prior submissions retained.'};
    const saved=h.saveCorrection(record.id,amendment);
    if(!saved)throw Error('Correction was not saved; no submission sent.');
    void c.submit(saved,{force:true});return true;
   },source.entry.entry);
  };actions.append(retry);
 }
 return Object.assign(c,{render,linkControl,confirm,attachRecord});
}
root.DKRiskBridgeView={mount};
})(typeof globalThis!=='undefined'?globalThis:this);
+r.remainingCad.toFixed(2):''));footer.style.cssText='display:block;font-size:10px;color:#baacc9;margin-top:4px';box.append(footer);
    if(r.locked){const t=Math.max(0,Math.ceil((Number(r.lockoutUntilMs)-Date.now())/1000));box.append(make('strong','TRADING LOCKED - '+[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(x=>String(x).padStart(2,'0')).join(':')));}
    if(r.unresolvedReceipts)box.append(make('small','Unresolved entry receipt - review required.'));
    if(r.exceededCad>0)box.append(make('strong','Risk exceeded by CAD $'+r.exceededCad.toFixed(2)));
    box.style.color=blocked||r.spendableCad<=0?'#fca5a5':'#86efac';
   }
   h.paint?.();
  }
  for(const button of document.querySelectorAll('[data-risk-retry]')){const r=h.records().find(x=>x.id===button.dataset.riskRetry);if(!r)continue;const v=c.status(r);button.textContent='Submit to Swing Desk';button.hidden=v.status==='closed';button.disabled=v.status==='conflict';}
  for(const node of document.querySelectorAll('[data-risk-record]')){
   const r=h.records().find(x=>x.id===node.dataset.riskRecord);if(!r)continue;
   const v=c.status(r);let info='';try{const e=B.resolveLinkedSource([r]).entry.entry;info=' · '+e.ticker+' '+e.strike+(e.optionType==='Call'?'C':'P')+' · '+e.qty+' @ '+e.price.toFixed(2)+' USD';}catch{}node.textContent='Risk Desk: '+v.status+info+(v.reason?' / '+v.reason:'');node.style.color=['accepted','closed'].includes(v.status)?'#86efac':'#facc15';
  }
 }
 c=root.DKRiskBridgeUI.create({...h,onChange:render});
 function linkControl(card,a){
  if(!h.enabled()||a.accountType!=='Options')return;
  const note=make('small','Risk Desk: enter the pairing code from your selected 0DTE portfolio.'),input=make('input'),button=make('button','Connect Risk Desk');
  input.type='password';input.autocomplete='off';input.placeholder='Pairing code';input.setAttribute('aria-label','Pairing code for '+a.label);button.type='button';
  button.onclick=async()=>{button.disabled=true;try{await c.pair(a.key,input.value.trim().toLowerCase());input.value='';input.hidden=true;button.hidden=true;note.textContent='Connected';void c.refresh(true);void c.scan();}catch(e){note.textContent=e.message;}finally{button.disabled=false;}};
  card.append(note,input,button);
  void c.check(a.key).then(r=>{note.textContent='Connected - '+r.accountName;input.hidden=true;button.hidden=true;}).catch(e=>{if(e.code!=='NOT_LINKED')note.textContent=e.message;});
 }
 let dialog,actualWheels;
 function confirm(fields,submit,existing=null){
  if(dialog?.open)return;
  if(!dialog){dialog=make('dialog');dialog.id='dkActualFillDialog';dialog.style.cssText='color:#e9e2f2;background:#191421;border:1px solid #665082;border-radius:14px;width:min(500px,calc(100% - 32px));max-height:85vh;overflow:auto;padding:14px;box-sizing:border-box';document.body.append(dialog);dialog.addEventListener('close',()=>{actualWheels?.destroy();actualWheels=null;});}
  const f=make('form');f.method='dialog';f.className='dk-form';f.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px';
  const wide=n=>{n.style.gridColumn='1/-1';return n;};
  f.append(wide(make('h2',existing?'Submit to Swing Desk':'Confirm actual 0DTE entry')),wide(make('p',existing?'Original trade and notes stay in Market State. Correct only an erroneous provisional execution; do not use this for a new trade.':'Confirm the actual execution. The original journal is saved before Risk Desk receives the position.')));
  function input(name,label,value,type='text',min,step){
   const l=make('label',label),i=make('input');i.name=name;i.type=type;i.required=true;i.value=value??'';i.style.cssText='width:100%;box-sizing:border-box;background:#15111e;color:#eee5f9;border:1px solid #65507b;border-radius:9px;min-height:44px;padding:7px 10px;font:inherit';
   if(min!=null)i.min=min;if(step!=null)i.step=step;l.append(i);f.append(l);return i;
  }
  input('ticker','Option root',existing?.ticker||(fields.tradePlanSymbol==='SPX'?'SPXW':fields.tradePlanSymbol||''));
  const side=make('label','Call / Put'),sel=make('select');sel.name='optionType';
  for(const v of ['Call','Put']){const o=make('option',v);o.value=v;sel.append(o);}sel.value=existing?.optionType||(fields.direction==='Short'?'Put':'Call');sel.style.cssText='width:100%;background:#15111e;color:#eee5f9;border:1px solid #65507b;border-radius:9px;min-height:44px;font:inherit';side.append(sel);f.append(side);
  input('strike','Strike',existing?.strike??'','text');input('price','Actual premium USD',existing?.price??fields.plannedPremiumEntry??'','text');input('qty','Contracts',existing?.qty??(fields.plannedTradeQuantity>0?fields.plannedTradeQuantity:''),'text');input('time','Actual time ET',existing?.time||B.etParts().time,'time',null,'1');
  let stress,lotto;
  if(existing){const date=wide(make('small','Execution session: '+existing.date+' ET · Original account retained'));f.append(date);stress=input('stressPct','Stressed loss %',existing.stressPct,'text');const l=make('label','Lotto (100% loss)'),check=make('input');check.name='lotto';check.type='checkbox';check.checked=existing.lotto===true;let priorStress=String(existing.stressPct);check.onchange=()=>{if(check.checked){priorStress=stress.value;stress.value='100';}else stress.value=priorStress;stress.disabled=check.checked;};stress.disabled=check.checked;l.append(check);f.append(l);lotto=check;}
  const check=make('label'),i=make('input');i.type='checkbox';i.required=true;i.name='confirmed';check.append(i,document.createTextNode(' These are the actual executed details.'));f.append(wide(check));
  const err=wide(make('p'));err.style.color='#fca5a5';f.append(err);
  const actions=wide(make('div')),cancel=make('button','Cancel'),save=make('button','Confirm & submit');cancel.type='button';save.type='submit';save.className='dk-primary';cancel.onclick=()=>dialog.close();actions.append(cancel,save);f.append(actions);
  f.onsubmit=e=>{e.preventDefault();try{const values=Object.fromEntries(new FormData(f));if(submit({...values,confirmed:i.checked,...(existing?{stressPct:lotto.checked?100:stress.value,lotto:lotto.checked}:{})}))dialog.close();}catch(ex){err.textContent=ex.message||String(ex);}};
  dialog.replaceChildren(f);dialog.showModal();
  if(root.DKTradePlan?.mobilePriceEditor)actualWheels=root.DKTradePlan.mobilePriceEditor({host:f,field:name=>f.elements.namedItem(name),getSymbol:()=>fields.tradePlanSymbol||'SPX',allowReference:()=>false,names:existing?['strike','price','qty','stressPct']:['strike','price','qty'],labels:{strike:'Strike',price:'Actual premium USD',qty:'Contracts',stressPct:'Stressed loss %'},rememberNames:[],seedField:()=>null,forceWheels:()=>true,dialogId:'dkActualFillWheelTitle',specFor:name=>({strike:{width:4,maxInteger:5,decimals:3,precision:3,max:99999.999,noReference:true},price:{width:3,maxInteger:6,decimals:4,precision:4,max:100000,noReference:true},qty:{width:2,maxInteger:5,decimals:0,precision:0,max:99999,noReference:true},stressPct:{width:3,maxInteger:3,decimals:2,precision:2,max:100,noReference:true}}[name])});
 }
 function attachRecord(box,actions,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('p','Risk Desk: '+c.status(r).status);note.className='dk-muted';note.dataset.riskRecord=r.id;box.append(note);
  const retry=make('button','Submit to Swing Desk');retry.type='button';retry.dataset.riskRetry=r.id;retry.onclick=()=>{
   const record=h.records().find(x=>x.id===r.id);if(!record)return;
   const v=c.status(record);
   if(!['accepted','returned'].includes(v.status)){void c.submit(record,{force:true});return;}
   const source=B.resolveLinkedSource([record]);
   confirm(record.fields,actual=>{
    const entry=B.makeCorrectedEntry(source,actual);
    if(B.canonicalEntry(entry)===B.canonicalEntry(source.entry)){
     if(v.status==='returned')void c.resubmit(record);
     return true;
    }
    const amendment={id:h.newRevisionId(),kind:B.amendmentKind,at:Date.now(),parentRevisionId:source.revisionId,basePositionId:v.positionId,returnId:v.status==='returned'?v.returnId:null,entry,text:'Confirmed correction of provisional linked execution; prior submissions retained.'};
    const saved=h.saveCorrection(record.id,amendment);
    if(!saved)throw Error('Correction was not saved; no submission sent.');
    void c.submit(saved,{force:true});return true;
   },source.entry.entry);
  };actions.append(retry);
 }
 return Object.assign(c,{render,linkControl,confirm,attachRecord});
}
root.DKRiskBridgeView={mount};
})(typeof globalThis!=='undefined'?globalThis:this);
+remaining.toFixed(2));caption.style.cssText='font-size:9px;letter-spacing:.08em;color:#baacc9';amount.style.cssText='display:block;font-size:22px;line-height:1.15;color:'+(blocked||remaining<=0?'#fca5a5':'#d6baff');primary.append(caption,amount);
    const mini=make('div');mini.style.cssText='display:flex;flex:1;flex-wrap:wrap;gap:4px 12px;justify-content:space-between;min-width:0';
    for(const [label,v] of [['Used',r.realizedLossCad+r.reservedRiskCad],['Losses',r.realizedLossCad],['Reserved',r.reservedRiskCad],['Cap',r.allocationCad]]){const cell=make('div'),l=make('small',label),value=make('strong','$'+v.toFixed(2));l.style.cssText='display:block;color:#b8aec7;font-size:10px';value.style.cssText='display:block;color:#e4dcef;font-size:12px';cell.append(l,value);mini.append(cell);}
    row.append(ring,primary,mini);box.append(row);const footer=make('small',r.accountName+' · '+(blocked?'Risk unavailable':'Synced')+' · '+r.sessionDateET+' ET');footer.style.cssText='display:block;font-size:10px;color:#baacc9;margin-top:4px';box.append(footer);
    if(r.locked){const t=Math.max(0,Math.ceil((Number(r.lockoutUntilMs)-Date.now())/1000));box.append(make('strong','TRADING LOCKED - '+[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(x=>String(x).padStart(2,'0')).join(':')));}
    if(r.unresolvedReceipts)box.append(make('small','Unresolved entry receipt - review required.'));
    if(r.exceededCad>0)box.append(make('strong','Risk exceeded by CAD $'+r.exceededCad.toFixed(2)));
    box.style.color=blocked||r.spendableCad<=0?'#fca5a5':'#86efac';
   }
   h.paint?.();
  }
  for(const button of document.querySelectorAll('[data-risk-retry]')){const r=h.records().find(x=>x.id===button.dataset.riskRetry);if(!r)continue;const v=c.status(r);button.textContent='Submit to Swing Desk';button.hidden=v.status==='closed';button.disabled=v.status==='conflict';}
  for(const node of document.querySelectorAll('[data-risk-record]')){
   const r=h.records().find(x=>x.id===node.dataset.riskRecord);if(!r)continue;
   const v=c.status(r);let info='';try{const e=B.resolveLinkedSource([r]).entry.entry;info=' · '+e.ticker+' '+e.strike+(e.optionType==='Call'?'C':'P')+' · '+e.qty+' @ '+e.price.toFixed(2)+' USD';}catch{}node.textContent='Risk Desk: '+v.status+info+(v.reason?' / '+v.reason:'');node.style.color=['accepted','closed'].includes(v.status)?'#86efac':'#facc15';
  }
 }
 c=root.DKRiskBridgeUI.create({...h,onChange:render});
 function linkControl(card,a){
  if(!h.enabled()||a.accountType!=='Options')return;
  const note=make('small','Risk Desk: enter the pairing code from your selected 0DTE portfolio.'),input=make('input'),button=make('button','Connect Risk Desk');
  input.type='password';input.autocomplete='off';input.placeholder='Pairing code';input.setAttribute('aria-label','Pairing code for '+a.label);button.type='button';
  button.onclick=async()=>{button.disabled=true;try{await c.pair(a.key,input.value.trim().toLowerCase());input.value='';input.hidden=true;button.hidden=true;note.textContent='Connected';void c.refresh(true);void c.scan();}catch(e){note.textContent=e.message;}finally{button.disabled=false;}};
  card.append(note,input,button);
  void c.check(a.key).then(r=>{note.textContent='Connected - '+r.accountName;input.hidden=true;button.hidden=true;}).catch(e=>{if(e.code!=='NOT_LINKED')note.textContent=e.message;});
 }
 let dialog,actualWheels;
 function confirm(fields,submit,existing=null){
  if(dialog?.open)return;
  if(!dialog){dialog=make('dialog');dialog.id='dkActualFillDialog';dialog.style.cssText='color:#e9e2f2;background:#191421;border:1px solid #665082;border-radius:14px;width:min(500px,calc(100% - 32px));max-height:85vh;overflow:auto;padding:14px;box-sizing:border-box';document.body.append(dialog);dialog.addEventListener('close',()=>{actualWheels?.destroy();actualWheels=null;});}
  const f=make('form');f.method='dialog';f.className='dk-form';f.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px';
  const wide=n=>{n.style.gridColumn='1/-1';return n;};
  f.append(wide(make('h2',existing?'Submit to Swing Desk':'Confirm actual 0DTE entry')),wide(make('p',existing?'Original trade and notes stay in Market State. Correct only an erroneous provisional execution; do not use this for a new trade.':'Confirm the actual execution. The original journal is saved before Risk Desk receives the position.')));
  function input(name,label,value,type='text',min,step){
   const l=make('label',label),i=make('input');i.name=name;i.type=type;i.required=true;i.value=value??'';i.style.cssText='width:100%;box-sizing:border-box;background:#15111e;color:#eee5f9;border:1px solid #65507b;border-radius:9px;min-height:44px;padding:7px 10px;font:inherit';
   if(min!=null)i.min=min;if(step!=null)i.step=step;l.append(i);f.append(l);return i;
  }
  input('ticker','Option root',existing?.ticker||(fields.tradePlanSymbol==='SPX'?'SPXW':fields.tradePlanSymbol||''));
  const side=make('label','Call / Put'),sel=make('select');sel.name='optionType';
  for(const v of ['Call','Put']){const o=make('option',v);o.value=v;sel.append(o);}sel.value=existing?.optionType||(fields.direction==='Short'?'Put':'Call');sel.style.cssText='width:100%;background:#15111e;color:#eee5f9;border:1px solid #65507b;border-radius:9px;min-height:44px;font:inherit';side.append(sel);f.append(side);
  input('strike','Strike',existing?.strike??'','text');input('price','Actual premium USD',existing?.price??fields.plannedPremiumEntry??'','text');input('qty','Contracts',existing?.qty??(fields.plannedTradeQuantity>0?fields.plannedTradeQuantity:''),'text');input('time','Actual time ET',existing?.time||B.etParts().time,'time',null,'1');
  let stress,lotto;
  if(existing){const date=wide(make('small','Execution session: '+existing.date+' ET · Original account retained'));f.append(date);stress=input('stressPct','Stressed loss %',existing.stressPct,'text');const l=make('label','Lotto (100% loss)'),check=make('input');check.name='lotto';check.type='checkbox';check.checked=existing.lotto===true;let priorStress=String(existing.stressPct);check.onchange=()=>{if(check.checked){priorStress=stress.value;stress.value='100';}else stress.value=priorStress;stress.disabled=check.checked;};stress.disabled=check.checked;l.append(check);f.append(l);lotto=check;}
  const check=make('label'),i=make('input');i.type='checkbox';i.required=true;i.name='confirmed';check.append(i,document.createTextNode(' These are the actual executed details.'));f.append(wide(check));
  const err=wide(make('p'));err.style.color='#fca5a5';f.append(err);
  const actions=wide(make('div')),cancel=make('button','Cancel'),save=make('button','Confirm & submit');cancel.type='button';save.type='submit';save.className='dk-primary';cancel.onclick=()=>dialog.close();actions.append(cancel,save);f.append(actions);
  f.onsubmit=e=>{e.preventDefault();try{const values=Object.fromEntries(new FormData(f));if(submit({...values,confirmed:i.checked,...(existing?{stressPct:lotto.checked?100:stress.value,lotto:lotto.checked}:{})}))dialog.close();}catch(ex){err.textContent=ex.message||String(ex);}};
  dialog.replaceChildren(f);dialog.showModal();
  if(root.DKTradePlan?.mobilePriceEditor)actualWheels=root.DKTradePlan.mobilePriceEditor({host:f,field:name=>f.elements.namedItem(name),getSymbol:()=>fields.tradePlanSymbol||'SPX',allowReference:()=>false,names:existing?['strike','price','qty','stressPct']:['strike','price','qty'],labels:{strike:'Strike',price:'Actual premium USD',qty:'Contracts',stressPct:'Stressed loss %'},rememberNames:[],seedField:()=>null,forceWheels:()=>true,dialogId:'dkActualFillWheelTitle',specFor:name=>({strike:{width:4,maxInteger:5,decimals:3,precision:3,max:99999.999,noReference:true},price:{width:3,maxInteger:6,decimals:4,precision:4,max:100000,noReference:true},qty:{width:2,maxInteger:5,decimals:0,precision:0,max:99999,noReference:true},stressPct:{width:3,maxInteger:3,decimals:2,precision:2,max:100,noReference:true}}[name])});
 }
 function attachRecord(box,actions,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('p','Risk Desk: '+c.status(r).status);note.className='dk-muted';note.dataset.riskRecord=r.id;box.append(note);
  const retry=make('button','Submit to Swing Desk');retry.type='button';retry.dataset.riskRetry=r.id;retry.onclick=()=>{
   const record=h.records().find(x=>x.id===r.id);if(!record)return;
   const v=c.status(record);
   if(!['accepted','returned'].includes(v.status)){void c.submit(record,{force:true});return;}
   const source=B.resolveLinkedSource([record]);
   confirm(record.fields,actual=>{
    const entry=B.makeCorrectedEntry(source,actual);
    if(B.canonicalEntry(entry)===B.canonicalEntry(source.entry)){
     if(v.status==='returned')void c.resubmit(record);
     return true;
    }
    const amendment={id:h.newRevisionId(),kind:B.amendmentKind,at:Date.now(),parentRevisionId:source.revisionId,basePositionId:v.positionId,returnId:v.status==='returned'?v.returnId:null,entry,text:'Confirmed correction of provisional linked execution; prior submissions retained.'};
    const saved=h.saveCorrection(record.id,amendment);
    if(!saved)throw Error('Correction was not saved; no submission sent.');
    void c.submit(saved,{force:true});return true;
   },source.entry.entry);
  };actions.append(retry);
 }
 return Object.assign(c,{render,linkControl,confirm,attachRecord});
}
root.DKRiskBridgeView={mount};
})(typeof globalThis!=='undefined'?globalThis:this);
