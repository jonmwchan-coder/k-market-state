// Actual Chromium/DOM smoke test; no production credentials or network writes.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const profile=await mkdtemp(join(tmpdir(),'risk-bridge-chrome-'));
const server=spawn('python3',['-m','http.server','8765','--bind','127.0.0.1'],{stdio:'ignore'});
const chrome=spawn(process.env.CHROME_PATH||'google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
let chromeErrors='';chrome.stderr.on('data',chunk=>{chromeErrors=(chromeErrors+chunk.toString()).slice(-5000);});
let ws,seq=0;const jobs=new Map(),exceptions=[];
try{
 let targets;
 for(let n=0;n<200;n++){try{const port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port>0){targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();if(targets.some(t=>t.type==='page'))break;}}catch{}if(chrome.exitCode!==null)break;await wait(200);}
 assert.ok(targets?.some(t=>t.type==='page'),'Chromium debugging endpoint: '+chromeErrors);
 ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((ok,bad)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',bad,{once:true});});
 ws.addEventListener('message',e=>{const x=JSON.parse(e.data);if(x.id&&jobs.has(x.id)){const {ok,bad}=jobs.get(x.id);jobs.delete(x.id);x.error?bad(Error(x.error.message)):ok(x.result);}if(x.method==='Runtime.exceptionThrown')exceptions.push(x.params.exceptionDetails?.exception?.description||x.params.exceptionDetails?.text||'Unhandled browser exception');});
 const send=(method,params={})=>new Promise((ok,bad)=>{const id=++seq;jobs.set(id,{ok,bad});ws.send(JSON.stringify({id,method,params}));});
 await send('Runtime.enable');await send('Page.enable');await send('Network.enable');await send('Network.setBlockedURLs',{urls:['https://*','http://*.com/*','http://*.co/*']});
 const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.hostname==='127.0.0.1'&&!localStorage.getItem('dk-journal-archive-fixtures')){const at=Date.parse('2026-12-10T15:30:00Z'),base={calendarDate:'2026-12-10',status:'live',recordedAt:at,fields:{instrument:'Futures',direction:'Long',account:'Topstep',label:'A'},notes:[]};const manual={...base,id:'archive-manual-fixture'};const broker={...base,id:'archive-broker-fixture',fields:{...base.fields,label:'B'},brokerMatch:{sourceIds:['fixture-source'],trade:{id:'fixture-broker',broker:'Topstep',account:'Topstep',direction:'Long',instrument:'Futures',contract:'NQ',entryAt:at,exitAt:at+60000,quantity:1,entryPrice:20000,exitPrice:20010,net:200,currency:'USD',status:'closed'}}};localStorage.setItem('dk-trade-lab-v1',JSON.stringify({schema:'dk-trade-lab-v1',records:[manual,broker],states:[],levels:[],visibility:[]}));localStorage.setItem('dk-journal-archive-fixtures','1');}`});
 await send('Page.navigate',{url:'http://127.0.0.1:8765/'});
 const until=async expression=>{for(let i=0;i<100;i++){if(await evaluate(expression))return;await wait(150);}throw Error('DOM readiness check timed out: '+expression);};
 await until('window.__marketStateLayoutReady === true');
 assert.equal(await evaluate('!document.querySelector(".dk-order")&&!!document.querySelector(\'[data-dk-tab="journal"]\')'),true);
 assert.equal(await evaluate('document.body.innerText.includes("Trade Lab could not initialize")'),false);
 assert.equal(await evaluate('document.title.includes("V29.2.4")'),true);
 assert.equal(await evaluate('!!document.getElementById("dkNewAccountType")'),true);
 for(const width of [1280,390]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
  const x=await evaluate('(()=>{const f=document.getElementById("dkForm"),s=f.elements.namedItem("instrument");s.value="0DTE";s.dispatchEvent(new Event("change",{bubbles:true}));const a=document.getElementById("dkCaptureAccount");return {value:a.value,options:[...a.options].map(o=>({value:o.value,disabled:o.disabled}))}})()');
  assert.equal(await evaluate('document.querySelector(\'[data-field=direction] button[aria-label=Call]\') !== null && document.querySelector(\'[data-field=direction] button[aria-label=Put]\') !== null'),true);
  assert.equal(x.value,'IBKR 0DTE');assert.ok(x.options.some(o=>o.value!==x.value&&o.disabled),'incompatible accounts disabled');
  await evaluate('(()=>{const s=document.getElementById("dkForm").elements.namedItem("instrument");s.value="Futures";s.dispatchEvent(new Event("change",{bubbles:true}));})()');
  assert.notEqual(await evaluate('document.getElementById("dkCaptureAccount").value'),'IBKR 0DTE');
 }
 assert.equal(await evaluate('document.body.innerText.includes("Trade Lab could not initialize")'),false);
 // Exercise the real view with an isolated, in-memory authenticated bridge
 // substitute. No production network, account records or tokens are used.
 for(const width of [1280,390]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
  await send('Emulation.setTouchEmulationEnabled',{enabled:width===390,maxTouchPoints:1});
  const result=await evaluate(String.raw`(async()=>{
   const original=window.DKRiskBridge,fields={instrument:'0DTE',account:'IBKR 0DTE',direction:'Short',tradePlanSymbol:'SPX',plannedEntry:'7050.25',plannedPremiumEntry:'1.40',tradeQuantity:'2',stressedStopPct:'40',lottoMode:'false'};
   const date=original.etParts().day,raw=original.makeConfirmedEntry({recordId:'browser-fixture',accountKey:fields.account,fields,actual:{confirmed:true,ticker:'SPXW',optionType:'Put',strike:7050.25,price:1.4,qty:2,time:original.etParts().time}});
   const record={id:raw.recordId,status:'live',calendarDate:date,fields,riskDeskEntry:raw,notes:[]};
   const box=document.createElement('div');document.body.append(box);
   let archived=false,returned=0,verified=false,confirmValue=null,receiptStatus='accepted',corrected=0,amendment=null,details={...fields,maxLossUsd:'50'},detailConflict=false,sourceProtected=false;
   const receipt=()=>({status:receiptStatus,positionId:'fixture',entryRevisionId:null,ledgerRevision:9,returnEligible:!verified,...(receiptStatus==='returned'?{returnId:'return-fixture'}:{})});
   let exhausted=false,reviewing=false;const risk=()=>({version:1,currency:'CAD',sessionDateET:date,generatedAtMs:Date.now(),sourceRevision:9,remainingCad:exhausted?0:reviewing?131.40:40,spendableCad:exhausted||reviewing?0:40,perTradeCapCad:60,fxCadPerUsd:1.4,estimatedBuyFeeUsd:1,estimatedSellFeeUsd:1,roundStepCad:0,reserveMode:'stress',locked:false,unresolvedReceipts:reviewing?1:0,syncStatus:reviewing?'review':'confirmed',contractMultiplier:100,accountName:'Fixture',allocationCad:reviewing?200:120,realizedLossCad:20,reservedRiskCad:60,exceededCad:exhausted?25:0});
   const cloud=window.DKTradeLabCloud,oldSync=cloud.syncRiskDeskRecord;
   const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
   const confirmControl=form=>{const thumb=form.querySelector('[data-swipe-thumb]');if(!thumb){form.elements.namedItem('confirmed').checked=true;return;}const track=thumb.parentElement,x=thumb.getBoundingClientRect().left+10,send=(type,dx)=>thumb.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:9,pointerType:'touch',isPrimary:true,button:0,clientX:x+dx}));send('pointerdown',0);send('pointerup',5);if(form.elements.namedItem('confirmed').checked)throw Error('Short swipe confirmed');send('pointerdown',0);send('pointermove',track.clientWidth);send('pointerup',track.clientWidth);};
   try{
    window.DKRiskBridge={...original,createClient:()=>({call:async(action)=>{if(action==='receipt')return {receipt:receipt()};if(action==='risk')return risk();if(action==='return'){returned++;return {receipt:{...receipt(),status:'returned',returnId:'return-fixture',ledgerRevision:10,returnEligible:false}};}if(action==='correct'){corrected++;return {status:'accepted',receipt:{...receipt(),status:'accepted',entryRevisionId:amendment.id}};}throw Error('unexpected call '+action);}})};
    cloud.syncRiskDeskRecord=async()=>{};
    const v=window.DKRiskBridgeView.mount({enabled:()=>true,owner:()=>'fixture',account:()=>fields.account,instrument:()=>'0DTE',records:()=>[record],imports:()=>[],archived:()=>archived,wasArchived:()=>archived,archive:()=>{archived=true;return true;},currentDetails:()=>details,detailConflict:()=>detailConflict,executionProtected:()=>sourceProtected,newRevisionId:()=> 'edited-fixture',saveCorrection:(id,n)=>{amendment=n;record.notes.push(n);return record;},statusBox:box});
    await v.readReceipt(record);await v.refresh(true);
    const banner=box.textContent.includes('DAILY RISK LEFT')&&box.textContent.includes('$40.00');
    exhausted=true;await v.refresh(true);const zero=box.textContent.includes('0%')&&box.textContent.includes('$0.00')&&box.querySelector('[data-risk-exceeded]')?.style.textAlign==='center';exhausted=false;await v.refresh(true);reviewing=true;await v.refresh(true);const blockedRisk=box.textContent.includes('$131.40')&&box.textContent.includes('RISK BLOCKED')&&!!box.querySelector('[data-risk-blocked]')&&!box.textContent.includes('Exhausted');reviewing=false;await v.refresh(true);
    const planHost=document.createElement('div');document.body.append(planHost);
    let deskBudget={...risk(),remainingCad:131.40,spendableCad:131.40,perTradeCapCad:131.40,fxCadPerUsd:1.4257};
    const planUI=window.DKTradePlan.install(planHost,{direction:()=> 'Long',instrument:()=> '0DTE',account:()=>fields.account,useLinkedRisk:()=>true,linkedRisk:()=>deskBudget});
    const initial={tradePlanSymbol:'SPX',plannedEntry:'7875.80',plannedPremiumEntry:'2.30',stressedStopPct:'50',maxLossUsd:'900'};
    const qty=planHost.querySelector('[name="tradeQuantity"]'),loss=planHost.querySelector('[name="maxLossUsd"]'),deskNote=planHost.querySelector('[data-desk-quantity]');
    const set=(node,v)=>{node.value=v;node.dispatchEvent(new Event('change',{bubbles:true}));planUI.paint();};
    planUI.load(initial,{usePreference:false});
    const planCorrect=planHost.querySelectorAll('[name="tradeQuantity"]').length===1&&!planHost.querySelector('[data-recommended-qty]')&&qty.value==='7'&&planHost.querySelector('[data-option-exposure]').textContent.includes('$805.00')&&planHost.querySelector('[data-extra-qty]').textContent.includes('$20.00')&&deskNote.textContent.includes('Exceeds Swing Desk risk budget')&&deskNote.textContent.includes('CAD &&planUI.capture().plannedTradeQuantity===7&&planUI.capture().tradeQuantity==='';
    planUI.load({...initial,plannedPremiumEntry:'2.00',maxLossUsd:'500'},{usePreference:false});
    const defaultFive=qty.value==='5'&&planUI.capture().plannedTradeQuantity===5&&original.confirmationDefaults({...fields,...planUI.capture()}).qty===5;
    deskBudget={...deskBudget,remainingCad:0,spendableCad:0};planUI.paint();const zeroUnchanged=qty.value==='5'&&planUI.capture().plannedTradeQuantity===5;
    deskBudget={...deskBudget,locked:true};planUI.paint();const lockedUnchanged=qty.value==='5';
    deskBudget=null;planUI.paint();const offlineUnchanged=qty.value==='5';
    set(qty,'6');const manual=qty.value==='6'&&planUI.capture().tradeQuantity==='6'&&planUI.capture().plannedTradeQuantity===6&&planUI.capture().plannedStressLossUsd===600;
    planUI.paint();const manualRetained=qty.value==='6'&&planUI.capture().recommendedQuantity===5;
    planUI.load(planUI.capture(),{usePreference:false});const manualReload=qty.value==='6';
    set(loss,'400');const riskEditResets=qty.value==='4'&&planUI.capture().tradeQuantity===''&&planUI.capture().plannedTradeQuantity===4;
    set(qty,'6');set(loss,'400.00');const sameRiskRetains=qty.value==='6';
    planHost.querySelector('[data-qty-auto]').click();const autoReset=qty.value==='4'&&planUI.capture().tradeQuantity===''&&planUI.capture().plannedTradeQuantity===4;
    set(loss,'500');const autoRecalc=qty.value==='5';
    qty.focus();qty.value='';qty.dispatchEvent(new Event('input',{bubbles:true}));const typingClear=qty.value===''&&planUI.capture().tradeQuantity===''&&planUI.capture().plannedTradeQuantity===5;
    qty.value='8';qty.dispatchEvent(new Event('input',{bubbles:true}));qty.blur();const typingOverride=qty.value==='8'&&planUI.capture().plannedTradeQuantity===8;
    planHost.querySelector('[data-qty-auto]').click();const resetAgain=qty.value==='5'&&planUI.capture().tradeQuantity==='';
    set(qty,'8');const stress=planHost.querySelector('[name="stressedStopPct"]');stress.value='75';stress.dispatchEvent(new Event('input',{bubbles:true}));const stressRecalc=qty.value==='3'&&planUI.capture().plannedTradeQuantity===3&&original.confirmationDefaults({...fields,...planUI.capture()}).qty===3;
    set(qty,'5');set(planHost.querySelector('[name="plannedPremiumEntry"]'),'2.50');const premiumRecalc=qty.value==='2';
    set(qty,'5');planHost.querySelector('[data-lotto-toggle]').click();const lottoRecalc=qty.value==='2'&&planUI.capture().tradeQuantity==='';
    set(qty,'5');planHost.querySelector('[data-lotto-toggle]').click();const lottoOffRecalc=qty.value==='2'&&planUI.capture().tradeQuantity==='';
    const historicalHost=document.createElement('div');document.body.append(historicalHost);const historical=window.DKTradePlan.install(historicalHost,{direction:()=> 'Long',instrument:()=> '0DTE',autoOnSizingEdit:()=>false});historical.load({...initial,tradeQuantity:'6'});const hl=historicalHost.querySelector('[name="maxLossUsd"]');hl.value='400';hl.dispatchEvent(new Event('change',{bubbles:true}));const historicalRetained=historical.capture().plannedTradeQuantity===6;historicalHost.remove();
    planUI.load({...initial,plannedPremiumEntry:'2.00',maxLossUsd:'500'},{usePreference:false});qty.click();const qtyWheel=[...document.querySelectorAll('dialog.dk-price-wheel-sheet')].find(d=>d.open);const threeDigits=qty.readOnly&&qtyWheel?.querySelectorAll('.dk-price-digit').length===3;const wheelDigit=qtyWheel?.querySelector('.dk-price-wheels .dk-price-digit:last-child');wheelDigit?.dispatchEvent(new WheelEvent('wheel',{deltaY:1,bubbles:true,cancelable:true}));qtyWheel?.dispatchEvent(new Event('cancel',{cancelable:true}));const wheelQty=threeDigits&&qty.value==='6'&&planUI.capture().plannedTradeQuantity===6;
    const singleQuantity={wheelQty,defaultFive,zeroUnchanged,lockedUnchanged,offlineUnchanged,manual,manualRetained,manualReload,riskEditResets,sameRiskRetains,autoReset,autoRecalc,typingClear,typingOverride,resetAgain,stressRecalc,premiumRecalc,lottoRecalc,lottoOffRecalc,historicalRetained};
    planHost.remove();
    v.confirm(fields,a=>{confirmValue=a;return true;});
    const dialog=document.getElementById('dkActualFillDialog'),f=dialog.querySelector('form'),rect=dialog.getBoundingClientRect(),checkbox=f.elements.namedItem('confirmed');
    const defaults=document.activeElement===f.querySelector('h2')&&!!f.querySelector('[data-swipe-confirm]')===window.DKTradePlan.isMobileDevice()&&f.elements.namedItem('strike').value==='7050.25'&&f.elements.namedItem('qty').value==='2'&&f.elements.namedItem('price').value==='1.4'&&!f.elements.namedItem('lotto')&&rect.width<=innerWidth;
    const submit=f.querySelector('button[type=submit]');
    submit.click();const blocked=!confirmValue&&dialog.open;confirmControl(f);submit.click();await tick();
    const confirmed=confirmValue?.confirmed===true&&confirmValue?.lotto===false&&!dialog.open;
    await v.archiveRecord(record);
    let d=document.getElementById('dkRiskArchiveDialog');const buttons=()=>[...d.querySelectorAll('button')];
    const eligible=!buttons()[1].disabled;
    buttons()[0].click();await tick();const archiveOnly=archived&&returned===0;
    archived=false;verified=true;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');
    const protectedFill=buttons()[1].disabled;buttons()[2].click();await tick();
    verified=false;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');await buttons()[1].onclick();await tick();
    const acknowledged=archived&&returned===1;
    archived=false;receiptStatus='accepted';await v.promptReturnedAfterSave(record.id);const activeNoPrompt=!dialog.open;
    receiptStatus='returned';sourceProtected=true;await v.promptReturnedAfterSave(record.id);const protectedNoPrompt=!dialog.open;sourceProtected=false;
    detailConflict=true;await v.promptReturnedAfterSave(record.id);const conflictNoPrompt=!dialog.open;detailConflict=false;
    await v.promptReturnedAfterSave(record.id,()=>false);const staleNoPrompt=!dialog.open;
    await v.promptReturnedAfterSave(record.id);const prompted=dialog.open&&dialog.textContent.includes('Changes saved · Resubmit to Swing Desk?');
    dialog.querySelector('[data-confirm-cancel]').click();await tick();const cancelSafe=!dialog.open&&corrected===0&&!amendment;
    await v.promptReturnedAfterSave(record.id);
    const rf=dialog.querySelector('form');rf.elements.namedItem('price').value='1.00';rf.elements.namedItem('qty').value='1';rf.elements.namedItem('price').dispatchEvent(new Event('change',{bubbles:true}));
    const converted=rf.querySelector('[data-planned-risk-summary]').textContent.includes('50%')&&rf.querySelector('[data-planned-risk-summary]').textContent.includes('$100.00');
    confirmControl(rf);rf.querySelector('button[type=submit]').click();await tick();
    const submitted=corrected===1&&amendment?.entry.entry.plannedLossPct===50&&amendment?.entry.entry.stressPct===40&&amendment?.returnId==='return-fixture'&&!dialog.open;
    return {banner,zero,blockedRisk,planCorrect,singleQuantity,defaults,blocked,confirmed,eligible,archiveOnly,protectedFill,acknowledged,activeNoPrompt,protectedNoPrompt,conflictNoPrompt,staleNoPrompt,prompted,cancelSafe,converted,submitted};
   }finally{const fixtureDialog=document.getElementById('dkActualFillDialog');if(fixtureDialog?.open)fixtureDialog.close();await tick();fixtureDialog?.remove();window.DKRiskBridge=original;cloud.syncRiskDeskRecord=oldSync;box.remove();}
  })()`);
  assert.deepEqual(result,{banner:true,zero:true,blockedRisk:true,planCorrect:true,singleQuantity:{wheelQty:true,defaultFive:true,zeroUnchanged:true,lockedUnchanged:true,offlineUnchanged:true,manual:true,manualRetained:true,manualReload:true,riskEditResets:true,sameRiskRetains:true,autoReset:true,autoRecalc:true,typingClear:true,typingOverride:true,resetAgain:true,stressRecalc:true,premiumRecalc:true,lottoRecalc:true,lottoOffRecalc:true,historicalRetained:true},defaults:true,blocked:true,confirmed:true,eligible:true,archiveOnly:true,protectedFill:true,acknowledged:true,activeNoPrompt:true,protectedNoPrompt:true,conflictNoPrompt:true,staleNoPrompt:true,prompted:true,cancelSafe:true,converted:true,submitted:true},'actual V29.2.4 confirmation/archive at '+width);
 }
 // Combined calendar, direct state choices and backdrop-save use the actual app.
 for(const width of [1280,390]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
  const result=await evaluate(`(()=>{const button=document.querySelector('[data-dk-tab="journal"]');button.click();document.getElementById('dkEntryClock').click();const d=document.getElementById('dkPastTimeDialog');const choice=d.querySelector('[data-state-field="htf"][data-state-value="Bullish"]');choice.click();const selected=choice.getAttribute('aria-pressed')==='true';const noFilter=!d.querySelector('[data-state-field="noTrade"]');const r=d.getBoundingClientRect();return {open:d.open,selected,noFilter,width:r.width<=innerWidth};})()`);
  assert.deepEqual(result,{open:true,selected:true,noFilter:true,width:true});
  await evaluate(`(()=>{const d=document.getElementById('dkPastTimeDialog');d.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:-1,clientY:-1}));d.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:-1,clientY:-1}));})()`);
  await until('!document.getElementById("dkPastTimeDialog").open');
  assert.equal(await evaluate('document.getElementById("dkCaptureContext").hidden && document.getElementById("dkRetroCancelTime").hidden && document.getElementById("dkCaptureTitle").hidden'),true);
  assert.equal(await evaluate('document.getElementById("dkSubmit").textContent==="Save past trade" && document.getElementById("dkEntryTimeHint").textContent.includes("actual entry time retained") && document.getElementById("dkEntryTimeHint").dataset.visible==="true"'),true);
  await evaluate('document.getElementById("dkEntryClock").click()');
  assert.equal(await evaluate('document.querySelector(\'[data-state-field="htf"][data-state-value="Bullish"]\').getAttribute("aria-pressed")==="true"'),true);
  await evaluate('document.getElementById("dkPastClearEntry").click()');
  await until('!document.getElementById("dkPastTimeDialog").open');
 }
 // Isolated browser fixture: preference is local owner/account-specific,
 // explicit draft values win, and historical edits do not overwrite it.
 const memory=await evaluate(String.raw`(()=>{
  let inst='0DTE',account='max-loss-fixture-a',allowed=true;
  const host=document.createElement('div');document.body.append(host);
  const P=window.DKTradePlan,owner=localStorage.getItem('dk-trade-lab-owner-v1'),key=a=>P.maxLossMemoryKey(owner,a);
  const p=P.install(host,{direction:()=> 'Long',instrument:()=>inst,account:()=>account,allowMaxLossPreference:()=>allowed});
  const input=host.querySelector('[name="maxLossUsd"]'),set=v=>{input.value=v;input.dispatchEvent(new Event('change',{bubbles:true}));};
  try{
   p.load({});set('125');p.load({});const newForm=input.value==='125';
   p.load({maxLossUsd:'99'});const draftWins=input.value==='99';
   p.load({maxLossUsd:''});const explicitBlank=input.value==='';
   account='max-loss-fixture-b';p.sync();const isolated=input.value==='';set('300');
   account='max-loss-fixture-a';p.sync();const restoresA=input.value==='125';
   inst='Futures';p.sync();const futuresBlank=input.value==='';inst='0DTE';p.sync();const instrumentReturn=input.value==='125';
   allowed=false;p.load({maxLossUsd:'456'});set('457');allowed=true;p.load({});const historicalIsolated=input.value==='125';
   set('');p.load({});const clear=input.value===''&&!localStorage.getItem(key(account));
   account='max-loss-fixture-b';p.sync();const restoresB=input.value==='300';
   return {newForm,draftWins,explicitBlank,isolated,restoresA,futuresBlank,instrumentReturn,historicalIsolated,clear,restoresB};
  }finally{localStorage.removeItem(key('max-loss-fixture-a'));localStorage.removeItem(key('max-loss-fixture-b'));host.remove();}
 })()`);
 assert.deepEqual(memory,{newForm:true,draftWins:true,explicitBlank:true,isolated:true,restoresA:true,futuresBlank:true,instrumentReturn:true,historicalIsolated:true,clear:true,restoresB:true});
 // Real app capture: set a past execution time, confirm actual quantity and
 // ensure the durable journal is routed to the normal Desk submission queue.
 const delayed=await evaluate(String.raw`(async()=>{
  const C=window.DKTradeLabCore,H=window.DKTradeLabHistoryStorage,f=document.getElementById('dkForm'),cloud=window.DKTradeLabCloud,old=cloud.syncRiskDeskRecord;
  const set=(name,value)=>{const x=f.elements.namedItem(name);x.value=value;x.dispatchEvent(new Event('change',{bubbles:true}));};
  const calls=[];cloud.syncRiskDeskRecord=async id=>{calls.push(id);throw Error('Synthetic offline after local save');};
  const time=C.etInput(Date.now()-180000);
  try{
   set('instrument','0DTE');set('direction','Long');set('plannedEntry','7875.80');set('plannedPremiumEntry','2.30');set('stressedStopPct','50');set('maxLossUsd','500');set('tradeQuantity','1');
   const t=document.getElementById('dkRetroTime');t.value=time;t.dispatchEvent(new Event('change',{bubbles:true}));
   const loss=f.elements.namedItem('maxLossUsd');loss.click();
   const wheel=document.getElementById('dkPriceWheelTitle').closest('dialog');
   wheel.querySelector('[data-wheel-keyboard]').click();
   const manual=wheel.querySelector('.dk-price-wheel-manual');manual.value='900';manual.dispatchEvent(new Event('input',{bubbles:true}));
   for(const type of ['pointerdown','pointerup'])wheel.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,isPrimary:true,clientX:-1,clientY:-1}));
   wheel.dispatchEvent(new MouseEvent('click',{bubbles:true,button:0,clientX:-1,clientY:-1}));
   const memoryKey=window.DKTradePlan.maxLossMemoryKey(localStorage.getItem('dk-trade-lab-owner-v1'),f.elements.namedItem('account').value);
   const wheelSaved=!wheel.open&&loss.value==='900'&&JSON.parse(localStorage.getItem(memoryKey)).price==='900'&&f.elements.namedItem('tradeQuantity').value==='7';
   const mode=document.getElementById('dkSubmit').textContent==='Submit past trade'&&document.getElementById('dkEntryTimeHint').textContent.includes('submits actual fill');
   document.getElementById('dkSubmit').click();
   const d=document.getElementById('dkActualFillDialog'),actual=d.querySelector('form');
   const defaults=actual.elements.namedItem('time').value===time.slice(11)&&actual.elements.namedItem('time').readOnly&&d.textContent.includes(time.slice(0,10))&&actual.elements.namedItem('qty').value==='7';
   const slideThumb=actual.querySelector('[data-swipe-thumb]');if(slideThumb)slideThumb.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));else actual.elements.namedItem('confirmed').checked=true;actual.querySelector('button[type=submit]').click();
   await new Promise(r=>setTimeout(r,150));
   const saved=H.parse(localStorage.getItem('dk-trade-lab-v1-compact-v1')||localStorage.getItem('dk-trade-lab-v1'));
   const records=saved.records.filter(x=>x.riskDeskEntry?.entry?.strike===7875.8);
   const record=records[0],e=record?.riskDeskEntry?.entry;
   return {mode,defaults,wheelSaved,rememberedAfterSubmit:loss.value==='900',saved:records.length===1&&record.retrospective===true&&record.reportedEntryAt===C.fromET(time)&&record.calendarDate===time.slice(0,10)&&e.date===time.slice(0,10)&&e.expiry===e.date&&e.time===time.slice(11)&&e.qty===7,routed:calls.includes(record?.id)};
  }finally{cloud.syncRiskDeskRecord=old;}
 })()`);
 assert.deepEqual(delayed,{mode:true,defaults:true,wheelSaved:true,rememberedAfterSubmit:true,saved:true,routed:true},'retrospective 0DTE submits actual confirmed fill');
 // Clear the draft and reload the app with the same normal account preference.
 await evaluate('document.getElementById("dkClear").click()');
 assert.equal(await evaluate('document.getElementById("dkForm").elements.namedItem("maxLossUsd").value'), '900');
 await send('Page.reload',{ignoreCache:true});
 await until('window.__marketStateLayoutReady === true');
 assert.equal(await evaluate('document.getElementById("dkForm").elements.namedItem("maxLossUsd").value'), '900');
 // Direct previous-day journal archive with separate time row and a full
 // three-second monotonic broker confirmation (including cancellation).
 await evaluate(`(()=>{document.querySelector('[data-dk-tab="dailyJournal"]').click();const d=document.getElementById('dkJournalDay');d.value='2026-12-10';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 const openArchive=async id=>{
  const opened=await evaluate(`(()=>{for(const b of document.querySelectorAll('#dkJournalTradeRows button')){if(b.textContent.trim()!=='Notes'&& !b.textContent.includes('Notes'))continue;b.click();const d=document.getElementById('dkJournalTradeDialog');if(d.querySelector('[data-journal-archive="'+${JSON.stringify(id)}+'"]'))return true;d.close();}return false;})()`);
  assert.equal(opened,true,'previous-day journal trade available: '+id);
 };
 await openArchive('archive-manual-fixture');
 assert.deepEqual(await evaluate(`[...document.querySelectorAll('#dkJournalTradeDialog .dk-journal-popup-actions button')].map(b=>b.textContent)`),['Open in Replay →','Edit trade details','Archive']);
 assert.equal(await evaluate(`document.querySelectorAll('#dkJournalTradeDialog .dk-journal-time-row .dk-journal-time-cell').length`),2);
 await evaluate(`(()=>{const old=window.confirm;window.confirm=()=>true;document.querySelector('[data-journal-archive="archive-manual-fixture"]').click();window.confirm=old;})()`);
 await until('!document.getElementById("dkJournalTradeDialog").open');
 await openArchive('archive-broker-fixture');
 await evaluate(`document.querySelector('[data-journal-archive="archive-broker-fixture"]').click()`);
 assert.equal(await evaluate('document.getElementById("dkBrokerArchiveYes").disabled'),true);
 await evaluate('document.getElementById("dkBrokerArchiveYes").onclick()');
 assert.equal(await evaluate('document.getElementById("dkBrokerArchiveConfirm").open'),true);
 await evaluate(`[...document.querySelectorAll('#dkBrokerArchiveConfirm button')].find(b=>b.textContent==='Cancel').click()`);
 await until('!document.getElementById("dkBrokerArchiveConfirm")');
 await evaluate(`document.querySelector('[data-journal-archive="archive-broker-fixture"]').click()`);
 await wait(2100);assert.equal(await evaluate('document.getElementById("dkBrokerArchiveYes").disabled'),true);
 await until('!document.getElementById("dkBrokerArchiveYes").disabled');
 await evaluate('document.getElementById("dkBrokerArchiveYes").click()');
 await until('!document.getElementById("dkBrokerArchiveConfirm")&&!document.getElementById("dkJournalTradeDialog").open');
 assert.equal(await evaluate(`document.querySelector('[data-dk-tab="dailyJournal"]').getAttribute('aria-selected')==='true'&&document.getElementById('dkJournalDay').value==='2026-12-10'`),true);
 // Tablet grid/host sizing uses real browser layout with oversized chart child.
 await evaluate(`(()=>{document.querySelector('[data-dk-tab="replay"]').click();const c=document.getElementById('dkChart');c.replaceChildren();for(const slot of ['main','spx','context']){const p=document.createElement('section');p.className='dk-replay-pane';p.dataset.slot=slot;const host=document.createElement('div');host.className='dk-chart-host';const canvas=document.createElement('canvas');canvas.width=1800;canvas.style.width='1800px';host.append(canvas);p.append(host);c.append(p);}})()`);
 for(const [width,height] of [[834,1194],[1194,834],[768,1024],[390,844]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});await wait(120);
  const bounds=await evaluate(`(()=>{const root=document.getElementById('dkChart'),r=root.getBoundingClientRect(),hosts=[...root.querySelectorAll('.dk-chart-host')];return {count:hosts.length,within:r.left>=-1&&r.right<=innerWidth+1,fit:hosts.every(h=>{const a=h.getBoundingClientRect(),b=h.parentElement.getBoundingClientRect();return a.width>0&&a.right<=b.right+1&&a.left>=b.left-1;})};})()`);
  assert.deepEqual(bounds,{count:3,within:true,fit:true},'Replay viewport '+width+'x'+height);
 }
 assert.equal(exceptions.length,0,exceptions.join('\n'));
 console.log('Actual Chromium desktop/mobile DOM smoke passed');
}finally{ws?.close();chrome.kill();server.kill();await wait(300);await rm(profile,{recursive:true,force:true});}
)&&!deskNote.textContent.includes('quantity unchanged')&&planHost.querySelector('[data-option-exposure]').tagName==='OUTPUT'&&qty.parentElement.contains(planHost.querySelector('[data-extra-qty]'))&&planUI.capture().plannedTradeQuantity===7&&planUI.capture().tradeQuantity==='';
    planUI.load({...initial,plannedPremiumEntry:'2.00',maxLossUsd:'500'},{usePreference:false});
    const defaultFive=qty.value==='5'&&planUI.capture().plannedTradeQuantity===5&&original.confirmationDefaults({...fields,...planUI.capture()}).qty===5;
    deskBudget={...deskBudget,remainingCad:0,spendableCad:0};planUI.paint();const zeroUnchanged=qty.value==='5'&&planUI.capture().plannedTradeQuantity===5;
    deskBudget={...deskBudget,locked:true};planUI.paint();const lockedUnchanged=qty.value==='5';
    deskBudget=null;planUI.paint();const offlineUnchanged=qty.value==='5';
    set(qty,'6');const manual=qty.value==='6'&&planUI.capture().tradeQuantity==='6'&&planUI.capture().plannedTradeQuantity===6&&planUI.capture().plannedStressLossUsd===600;
    planUI.paint();const manualRetained=qty.value==='6'&&planUI.capture().recommendedQuantity===5;
    planUI.load(planUI.capture(),{usePreference:false});const manualReload=qty.value==='6';
    set(loss,'400');const riskEditResets=qty.value==='4'&&planUI.capture().tradeQuantity===''&&planUI.capture().plannedTradeQuantity===4;
    set(qty,'6');set(loss,'400.00');const sameRiskRetains=qty.value==='6';
    planHost.querySelector('[data-qty-auto]').click();const autoReset=qty.value==='4'&&planUI.capture().tradeQuantity===''&&planUI.capture().plannedTradeQuantity===4;
    set(loss,'500');const autoRecalc=qty.value==='5';
    qty.focus();qty.value='';qty.dispatchEvent(new Event('input',{bubbles:true}));const typingClear=qty.value===''&&planUI.capture().tradeQuantity===''&&planUI.capture().plannedTradeQuantity===5;
    qty.value='8';qty.dispatchEvent(new Event('input',{bubbles:true}));qty.blur();const typingOverride=qty.value==='8'&&planUI.capture().plannedTradeQuantity===8;
    planHost.querySelector('[data-qty-auto]').click();const resetAgain=qty.value==='5'&&planUI.capture().tradeQuantity==='';
    set(qty,'8');const stress=planHost.querySelector('[name="stressedStopPct"]');stress.value='75';stress.dispatchEvent(new Event('input',{bubbles:true}));const stressRecalc=qty.value==='3'&&planUI.capture().plannedTradeQuantity===3&&original.confirmationDefaults({...fields,...planUI.capture()}).qty===3;
    set(qty,'5');set(planHost.querySelector('[name="plannedPremiumEntry"]'),'2.50');const premiumRecalc=qty.value==='2';
    set(qty,'5');planHost.querySelector('[data-lotto-toggle]').click();const lottoRecalc=qty.value==='2'&&planUI.capture().tradeQuantity==='';
    set(qty,'5');planHost.querySelector('[data-lotto-toggle]').click();const lottoOffRecalc=qty.value==='2'&&planUI.capture().tradeQuantity==='';
    const historicalHost=document.createElement('div');document.body.append(historicalHost);const historical=window.DKTradePlan.install(historicalHost,{direction:()=> 'Long',instrument:()=> '0DTE',autoOnSizingEdit:()=>false});historical.load({...initial,tradeQuantity:'6'});const hl=historicalHost.querySelector('[name="maxLossUsd"]');hl.value='400';hl.dispatchEvent(new Event('change',{bubbles:true}));const historicalRetained=historical.capture().plannedTradeQuantity===6;historicalHost.remove();
    planUI.load({...initial,plannedPremiumEntry:'2.00',maxLossUsd:'500'},{usePreference:false});qty.click();const qtyWheel=[...document.querySelectorAll('dialog.dk-price-wheel-sheet')].find(d=>d.open);const threeDigits=qty.readOnly&&qtyWheel?.querySelectorAll('.dk-price-digit').length===3;const wheelDigit=qtyWheel?.querySelector('.dk-price-wheels .dk-price-digit:last-child');wheelDigit?.dispatchEvent(new WheelEvent('wheel',{deltaY:1,bubbles:true,cancelable:true}));qtyWheel?.dispatchEvent(new Event('cancel',{cancelable:true}));const wheelQty=threeDigits&&qty.value==='6'&&planUI.capture().plannedTradeQuantity===6;
    const singleQuantity={wheelQty,defaultFive,zeroUnchanged,lockedUnchanged,offlineUnchanged,manual,manualRetained,manualReload,riskEditResets,sameRiskRetains,autoReset,autoRecalc,typingClear,typingOverride,resetAgain,stressRecalc,premiumRecalc,lottoRecalc,lottoOffRecalc,historicalRetained};
    planHost.remove();
    v.confirm(fields,a=>{confirmValue=a;return true;});
    const dialog=document.getElementById('dkActualFillDialog'),f=dialog.querySelector('form'),rect=dialog.getBoundingClientRect(),checkbox=f.elements.namedItem('confirmed');
    const defaults=document.activeElement===f.querySelector('h2')&&!!f.querySelector('[data-swipe-confirm]')===window.DKTradePlan.isMobileDevice()&&f.elements.namedItem('strike').value==='7050.25'&&f.elements.namedItem('qty').value==='2'&&f.elements.namedItem('price').value==='1.4'&&!f.elements.namedItem('lotto')&&rect.width<=innerWidth;
    const submit=f.querySelector('button[type=submit]');
    submit.click();const blocked=!confirmValue&&dialog.open;confirmControl(f);submit.click();await tick();
    const confirmed=confirmValue?.confirmed===true&&confirmValue?.lotto===false&&!dialog.open;
    await v.archiveRecord(record);
    let d=document.getElementById('dkRiskArchiveDialog');const buttons=()=>[...d.querySelectorAll('button')];
    const eligible=!buttons()[1].disabled;
    buttons()[0].click();await tick();const archiveOnly=archived&&returned===0;
    archived=false;verified=true;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');
    const protectedFill=buttons()[1].disabled;buttons()[2].click();await tick();
    verified=false;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');await buttons()[1].onclick();await tick();
    const acknowledged=archived&&returned===1;
    archived=false;receiptStatus='accepted';await v.promptReturnedAfterSave(record.id);const activeNoPrompt=!dialog.open;
    receiptStatus='returned';sourceProtected=true;await v.promptReturnedAfterSave(record.id);const protectedNoPrompt=!dialog.open;sourceProtected=false;
    detailConflict=true;await v.promptReturnedAfterSave(record.id);const conflictNoPrompt=!dialog.open;detailConflict=false;
    await v.promptReturnedAfterSave(record.id,()=>false);const staleNoPrompt=!dialog.open;
    await v.promptReturnedAfterSave(record.id);const prompted=dialog.open&&dialog.textContent.includes('Changes saved · Resubmit to Swing Desk?');
    dialog.querySelector('[data-confirm-cancel]').click();await tick();const cancelSafe=!dialog.open&&corrected===0&&!amendment;
    await v.promptReturnedAfterSave(record.id);
    const rf=dialog.querySelector('form');rf.elements.namedItem('price').value='1.00';rf.elements.namedItem('qty').value='1';rf.elements.namedItem('price').dispatchEvent(new Event('change',{bubbles:true}));
    const converted=rf.querySelector('[data-planned-risk-summary]').textContent.includes('50%')&&rf.querySelector('[data-planned-risk-summary]').textContent.includes('$100.00');
    confirmControl(rf);rf.querySelector('button[type=submit]').click();await tick();
    const submitted=corrected===1&&amendment?.entry.entry.plannedLossPct===50&&amendment?.entry.entry.stressPct===40&&amendment?.returnId==='return-fixture'&&!dialog.open;
    return {banner,zero,blockedRisk,planCorrect,singleQuantity,defaults,blocked,confirmed,eligible,archiveOnly,protectedFill,acknowledged,activeNoPrompt,protectedNoPrompt,conflictNoPrompt,staleNoPrompt,prompted,cancelSafe,converted,submitted};
   }finally{const fixtureDialog=document.getElementById('dkActualFillDialog');if(fixtureDialog?.open)fixtureDialog.close();await tick();fixtureDialog?.remove();window.DKRiskBridge=original;cloud.syncRiskDeskRecord=oldSync;box.remove();}
  })()`);
  assert.deepEqual(result,{banner:true,zero:true,blockedRisk:true,planCorrect:true,singleQuantity:{wheelQty:true,defaultFive:true,zeroUnchanged:true,lockedUnchanged:true,offlineUnchanged:true,manual:true,manualRetained:true,manualReload:true,riskEditResets:true,sameRiskRetains:true,autoReset:true,autoRecalc:true,typingClear:true,typingOverride:true,resetAgain:true,stressRecalc:true,premiumRecalc:true,lottoRecalc:true,lottoOffRecalc:true,historicalRetained:true},defaults:true,blocked:true,confirmed:true,eligible:true,archiveOnly:true,protectedFill:true,acknowledged:true,activeNoPrompt:true,protectedNoPrompt:true,conflictNoPrompt:true,staleNoPrompt:true,prompted:true,cancelSafe:true,converted:true,submitted:true},'actual V29.2.4 confirmation/archive at '+width);
 }
 // Combined calendar, direct state choices and backdrop-save use the actual app.
 for(const width of [1280,390]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
  const result=await evaluate(`(()=>{const button=document.querySelector('[data-dk-tab="journal"]');button.click();document.getElementById('dkEntryClock').click();const d=document.getElementById('dkPastTimeDialog');const choice=d.querySelector('[data-state-field="htf"][data-state-value="Bullish"]');choice.click();const selected=choice.getAttribute('aria-pressed')==='true';const noFilter=!d.querySelector('[data-state-field="noTrade"]');const r=d.getBoundingClientRect();return {open:d.open,selected,noFilter,width:r.width<=innerWidth};})()`);
  assert.deepEqual(result,{open:true,selected:true,noFilter:true,width:true});
  await evaluate(`(()=>{const d=document.getElementById('dkPastTimeDialog');d.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:-1,clientY:-1}));d.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:-1,clientY:-1}));})()`);
  await until('!document.getElementById("dkPastTimeDialog").open');
  assert.equal(await evaluate('document.getElementById("dkCaptureContext").hidden && document.getElementById("dkRetroCancelTime").hidden && document.getElementById("dkCaptureTitle").hidden'),true);
  assert.equal(await evaluate('document.getElementById("dkSubmit").textContent==="Save past trade" && document.getElementById("dkEntryTimeHint").textContent.includes("actual entry time retained") && document.getElementById("dkEntryTimeHint").dataset.visible==="true"'),true);
  await evaluate('document.getElementById("dkEntryClock").click()');
  assert.equal(await evaluate('document.querySelector(\'[data-state-field="htf"][data-state-value="Bullish"]\').getAttribute("aria-pressed")==="true"'),true);
  await evaluate('document.getElementById("dkPastClearEntry").click()');
  await until('!document.getElementById("dkPastTimeDialog").open');
 }
 // Isolated browser fixture: preference is local owner/account-specific,
 // explicit draft values win, and historical edits do not overwrite it.
 const memory=await evaluate(String.raw`(()=>{
  let inst='0DTE',account='max-loss-fixture-a',allowed=true;
  const host=document.createElement('div');document.body.append(host);
  const P=window.DKTradePlan,owner=localStorage.getItem('dk-trade-lab-owner-v1'),key=a=>P.maxLossMemoryKey(owner,a);
  const p=P.install(host,{direction:()=> 'Long',instrument:()=>inst,account:()=>account,allowMaxLossPreference:()=>allowed});
  const input=host.querySelector('[name="maxLossUsd"]'),set=v=>{input.value=v;input.dispatchEvent(new Event('change',{bubbles:true}));};
  try{
   p.load({});set('125');p.load({});const newForm=input.value==='125';
   p.load({maxLossUsd:'99'});const draftWins=input.value==='99';
   p.load({maxLossUsd:''});const explicitBlank=input.value==='';
   account='max-loss-fixture-b';p.sync();const isolated=input.value==='';set('300');
   account='max-loss-fixture-a';p.sync();const restoresA=input.value==='125';
   inst='Futures';p.sync();const futuresBlank=input.value==='';inst='0DTE';p.sync();const instrumentReturn=input.value==='125';
   allowed=false;p.load({maxLossUsd:'456'});set('457');allowed=true;p.load({});const historicalIsolated=input.value==='125';
   set('');p.load({});const clear=input.value===''&&!localStorage.getItem(key(account));
   account='max-loss-fixture-b';p.sync();const restoresB=input.value==='300';
   return {newForm,draftWins,explicitBlank,isolated,restoresA,futuresBlank,instrumentReturn,historicalIsolated,clear,restoresB};
  }finally{localStorage.removeItem(key('max-loss-fixture-a'));localStorage.removeItem(key('max-loss-fixture-b'));host.remove();}
 })()`);
 assert.deepEqual(memory,{newForm:true,draftWins:true,explicitBlank:true,isolated:true,restoresA:true,futuresBlank:true,instrumentReturn:true,historicalIsolated:true,clear:true,restoresB:true});
 // Real app capture: set a past execution time, confirm actual quantity and
 // ensure the durable journal is routed to the normal Desk submission queue.
 const delayed=await evaluate(String.raw`(async()=>{
  const C=window.DKTradeLabCore,H=window.DKTradeLabHistoryStorage,f=document.getElementById('dkForm'),cloud=window.DKTradeLabCloud,old=cloud.syncRiskDeskRecord;
  const set=(name,value)=>{const x=f.elements.namedItem(name);x.value=value;x.dispatchEvent(new Event('change',{bubbles:true}));};
  const calls=[];cloud.syncRiskDeskRecord=async id=>{calls.push(id);throw Error('Synthetic offline after local save');};
  const time=C.etInput(Date.now()-180000);
  try{
   set('instrument','0DTE');set('direction','Long');set('plannedEntry','7875.80');set('plannedPremiumEntry','2.30');set('stressedStopPct','50');set('maxLossUsd','500');set('tradeQuantity','1');
   const t=document.getElementById('dkRetroTime');t.value=time;t.dispatchEvent(new Event('change',{bubbles:true}));
   const loss=f.elements.namedItem('maxLossUsd');loss.click();
   const wheel=document.getElementById('dkPriceWheelTitle').closest('dialog');
   wheel.querySelector('[data-wheel-keyboard]').click();
   const manual=wheel.querySelector('.dk-price-wheel-manual');manual.value='900';manual.dispatchEvent(new Event('input',{bubbles:true}));
   for(const type of ['pointerdown','pointerup'])wheel.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,isPrimary:true,clientX:-1,clientY:-1}));
   wheel.dispatchEvent(new MouseEvent('click',{bubbles:true,button:0,clientX:-1,clientY:-1}));
   const memoryKey=window.DKTradePlan.maxLossMemoryKey(localStorage.getItem('dk-trade-lab-owner-v1'),f.elements.namedItem('account').value);
   const wheelSaved=!wheel.open&&loss.value==='900'&&JSON.parse(localStorage.getItem(memoryKey)).price==='900'&&f.elements.namedItem('tradeQuantity').value==='7';
   const mode=document.getElementById('dkSubmit').textContent==='Submit past trade'&&document.getElementById('dkEntryTimeHint').textContent.includes('submits actual fill');
   document.getElementById('dkSubmit').click();
   const d=document.getElementById('dkActualFillDialog'),actual=d.querySelector('form');
   const defaults=actual.elements.namedItem('time').value===time.slice(11)&&actual.elements.namedItem('time').readOnly&&d.textContent.includes(time.slice(0,10))&&actual.elements.namedItem('qty').value==='7';
   const slideThumb=actual.querySelector('[data-swipe-thumb]');if(slideThumb)slideThumb.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));else actual.elements.namedItem('confirmed').checked=true;actual.querySelector('button[type=submit]').click();
   await new Promise(r=>setTimeout(r,150));
   const saved=H.parse(localStorage.getItem('dk-trade-lab-v1-compact-v1')||localStorage.getItem('dk-trade-lab-v1'));
   const records=saved.records.filter(x=>x.riskDeskEntry?.entry?.strike===7875.8);
   const record=records[0],e=record?.riskDeskEntry?.entry;
   return {mode,defaults,wheelSaved,rememberedAfterSubmit:loss.value==='900',saved:records.length===1&&record.retrospective===true&&record.reportedEntryAt===C.fromET(time)&&record.calendarDate===time.slice(0,10)&&e.date===time.slice(0,10)&&e.expiry===e.date&&e.time===time.slice(11)&&e.qty===7,routed:calls.includes(record?.id)};
  }finally{cloud.syncRiskDeskRecord=old;}
 })()`);
 assert.deepEqual(delayed,{mode:true,defaults:true,wheelSaved:true,rememberedAfterSubmit:true,saved:true,routed:true},'retrospective 0DTE submits actual confirmed fill');
 // Clear the draft and reload the app with the same normal account preference.
 await evaluate('document.getElementById("dkClear").click()');
 assert.equal(await evaluate('document.getElementById("dkForm").elements.namedItem("maxLossUsd").value'), '900');
 await send('Page.reload',{ignoreCache:true});
 await until('window.__marketStateLayoutReady === true');
 assert.equal(await evaluate('document.getElementById("dkForm").elements.namedItem("maxLossUsd").value'), '900');
 // Direct previous-day journal archive with separate time row and a full
 // three-second monotonic broker confirmation (including cancellation).
 await evaluate(`(()=>{document.querySelector('[data-dk-tab="dailyJournal"]').click();const d=document.getElementById('dkJournalDay');d.value='2026-12-10';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 const openArchive=async id=>{
  const opened=await evaluate(`(()=>{for(const b of document.querySelectorAll('#dkJournalTradeRows button')){if(b.textContent.trim()!=='Notes'&& !b.textContent.includes('Notes'))continue;b.click();const d=document.getElementById('dkJournalTradeDialog');if(d.querySelector('[data-journal-archive="'+${JSON.stringify(id)}+'"]'))return true;d.close();}return false;})()`);
  assert.equal(opened,true,'previous-day journal trade available: '+id);
 };
 await openArchive('archive-manual-fixture');
 assert.deepEqual(await evaluate(`[...document.querySelectorAll('#dkJournalTradeDialog .dk-journal-popup-actions button')].map(b=>b.textContent)`),['Open in Replay →','Edit trade details','Archive']);
 assert.equal(await evaluate(`document.querySelectorAll('#dkJournalTradeDialog .dk-journal-time-row .dk-journal-time-cell').length`),2);
 await evaluate(`(()=>{const old=window.confirm;window.confirm=()=>true;document.querySelector('[data-journal-archive="archive-manual-fixture"]').click();window.confirm=old;})()`);
 await until('!document.getElementById("dkJournalTradeDialog").open');
 await openArchive('archive-broker-fixture');
 await evaluate(`document.querySelector('[data-journal-archive="archive-broker-fixture"]').click()`);
 assert.equal(await evaluate('document.getElementById("dkBrokerArchiveYes").disabled'),true);
 await evaluate('document.getElementById("dkBrokerArchiveYes").onclick()');
 assert.equal(await evaluate('document.getElementById("dkBrokerArchiveConfirm").open'),true);
 await evaluate(`[...document.querySelectorAll('#dkBrokerArchiveConfirm button')].find(b=>b.textContent==='Cancel').click()`);
 await until('!document.getElementById("dkBrokerArchiveConfirm")');
 await evaluate(`document.querySelector('[data-journal-archive="archive-broker-fixture"]').click()`);
 await wait(2100);assert.equal(await evaluate('document.getElementById("dkBrokerArchiveYes").disabled'),true);
 await until('!document.getElementById("dkBrokerArchiveYes").disabled');
 await evaluate('document.getElementById("dkBrokerArchiveYes").click()');
 await until('!document.getElementById("dkBrokerArchiveConfirm")&&!document.getElementById("dkJournalTradeDialog").open');
 assert.equal(await evaluate(`document.querySelector('[data-dk-tab="dailyJournal"]').getAttribute('aria-selected')==='true'&&document.getElementById('dkJournalDay').value==='2026-12-10'`),true);
 // Tablet grid/host sizing uses real browser layout with oversized chart child.
 await evaluate(`(()=>{document.querySelector('[data-dk-tab="replay"]').click();const c=document.getElementById('dkChart');c.replaceChildren();for(const slot of ['main','spx','context']){const p=document.createElement('section');p.className='dk-replay-pane';p.dataset.slot=slot;const host=document.createElement('div');host.className='dk-chart-host';const canvas=document.createElement('canvas');canvas.width=1800;canvas.style.width='1800px';host.append(canvas);p.append(host);c.append(p);}})()`);
 for(const [width,height] of [[834,1194],[1194,834],[768,1024],[390,844]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});await wait(120);
  const bounds=await evaluate(`(()=>{const root=document.getElementById('dkChart'),r=root.getBoundingClientRect(),hosts=[...root.querySelectorAll('.dk-chart-host')];return {count:hosts.length,within:r.left>=-1&&r.right<=innerWidth+1,fit:hosts.every(h=>{const a=h.getBoundingClientRect(),b=h.parentElement.getBoundingClientRect();return a.width>0&&a.right<=b.right+1&&a.left>=b.left-1;})};})()`);
  assert.deepEqual(bounds,{count:3,within:true,fit:true},'Replay viewport '+width+'x'+height);
 }
 assert.equal(exceptions.length,0,exceptions.join('\n'));
 console.log('Actual Chromium desktop/mobile DOM smoke passed');
}finally{ws?.close();chrome.kill();server.kill();await wait(300);await rm(profile,{recursive:true,force:true});}
