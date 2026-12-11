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
   const r=c.current(),pending=c.pending(h.account());
   box.replaceChildren(make('strong','Daily risk - Swing Risk Desk'));
   if(!h.account()||!B.isFreshRisk(r)||pending){
    box.append(make('p',pending?'Entry or broker acknowledgement pending. Capacity unverified.':c.loading?'Checking linked daily risk...':c.error||'Risk Desk not connected.'));
    box.style.color='#facc15';
   }else{
    const blocked=r.locked||r.unresolvedReceipts||r.syncStatus!=='confirmed';
    const amount=make('strong','CAD $'+(blocked?0:r.spendableCad).toFixed(2));amount.style.cssText='display:block;font-size:23px;font-variant-numeric:tabular-nums';
    box.append(amount,make('small',r.accountName+' / '+r.sessionDateET+' ET'),make('p','Allocation $'+r.allocationCad.toFixed(2)+' / Losses $'+r.realizedLossCad.toFixed(2)+' / Reserved $'+r.reservedRiskCad.toFixed(2)));
    if(r.locked){const t=Math.max(0,Math.ceil((Number(r.lockoutUntilMs)-Date.now())/1000));box.append(make('strong','TRADING LOCKED - '+[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(x=>String(x).padStart(2,'0')).join(':')));}
    if(r.unresolvedReceipts)box.append(make('small','Unresolved entry receipt - review required.'));
    if(r.exceededCad>0)box.append(make('strong','Risk exceeded by CAD $'+r.exceededCad.toFixed(2)));
    box.style.color=blocked||r.spendableCad<=0?'#fca5a5':'#86efac';
   }
   h.paint?.();
  }
  for(const button of document.querySelectorAll('[data-risk-retry]')){const r=h.records().find(x=>x.id===button.dataset.riskRetry);if(!r)continue;const v=c.status(r);button.textContent=v.status==='returned'?'Resubmit to Risk Desk':'Risk Desk retry';button.hidden=['accepted','closed'].includes(v.status);}
  for(const node of document.querySelectorAll('[data-risk-record]')){
   const r=h.records().find(x=>x.id===node.dataset.riskRecord);if(!r)continue;
   const v=c.status(r);node.textContent='Risk Desk: '+v.status+(v.reason?' / '+v.reason:'');node.style.color=['accepted','closed'].includes(v.status)?'#86efac':'#facc15';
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
 let dialog;
 function confirm(fields,submit){
  if(dialog?.open)return;
  if(!dialog){dialog=make('dialog');dialog.id='dkActualFillDialog';dialog.style.cssText='color:#e9e2f2;background:#191421;border:1px solid #665082;border-radius:14px;width:min(500px,calc(100% - 32px));max-height:85vh;overflow:auto;padding:14px;box-sizing:border-box';document.body.append(dialog);}
  const f=make('form');f.method='dialog';f.className='dk-form';f.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px';
  const wide=n=>{n.style.gridColumn='1/-1';return n;};
  f.append(wide(make('h2','Confirm actual 0DTE entry')),wide(make('p','Confirm the actual execution. The original journal is saved before Risk Desk receives the position.')));
  function input(name,label,value,type='text',min,step){
   const l=make('label',label),i=make('input');i.name=name;i.type=type;i.required=true;i.value=value??'';i.style.cssText='width:100%;box-sizing:border-box';
   if(min!=null)i.min=min;if(step!=null)i.step=step;l.append(i);f.append(l);return i;
  }
  input('ticker','Option root',fields.tradePlanSymbol==='SPX'?'SPXW':fields.tradePlanSymbol||'');
  const side=make('label','Call / Put'),sel=make('select');sel.name='optionType';
  for(const v of ['Call','Put']){const o=make('option',v);o.value=v;sel.append(o);}sel.value=fields.direction==='Short'?'Put':'Call';side.append(sel);f.append(side);
  input('strike','Strike','','number','.001','.001');input('price','Actual premium USD',fields.plannedPremiumEntry||'','number','.0001','.0001');input('qty','Contracts',fields.plannedTradeQuantity>0?fields.plannedTradeQuantity:'','number','1','1');input('time','Actual time ET',B.etParts().time,'time',null,'1');
  const check=make('label'),i=make('input');i.type='checkbox';i.required=true;i.name='confirmed';check.append(i,document.createTextNode(' These are the actual executed details.'));f.append(wide(check));
  const err=wide(make('p'));err.style.color='#fca5a5';f.append(err);
  const actions=wide(make('div')),cancel=make('button','Cancel'),save=make('button','Confirm & submit');cancel.type='button';save.type='submit';save.className='dk-primary';cancel.onclick=()=>dialog.close();actions.append(cancel,save);f.append(actions);
  f.onsubmit=e=>{e.preventDefault();try{const values=Object.fromEntries(new FormData(f));if(submit({...values,confirmed:i.checked}))dialog.close();}catch(ex){err.textContent=ex.message||String(ex);}};
  dialog.replaceChildren(f);dialog.showModal();
 }
 function attachRecord(box,actions,r){
  if(!h.enabled()||!r.riskDeskEntry)return;
  const note=make('p','Risk Desk: '+c.status(r).status);note.className='dk-muted';note.dataset.riskRecord=r.id;box.append(note);
  const retry=make('button','Risk Desk retry');retry.type='button';retry.dataset.riskRetry=r.id;retry.onclick=()=>{const v=c.status(r);if(v.status==='returned'){if(root.confirm('Resubmit this original entry? The same position identity and history will be retained.'))void c.resubmit(r);}else void c.submit(r,{force:true});};actions.append(retry);
 }
 return Object.assign(c,{render,linkControl,confirm,attachRecord});
}
root.DKRiskBridgeView={mount};
})(typeof globalThis!=='undefined'?globalThis:this);
