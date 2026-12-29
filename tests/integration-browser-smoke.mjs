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
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.hostname==='127.0.0.1'&&!localStorage.getItem('dk-journal-archive-fixtures')){const at=Date.parse('2026-12-10T15:30:00Z'),base={calendarDate:'2026-12-10',status:'live',recordedAt:at,fields:{instrument:'Futures',direction:'Long',account:'Topstep',label:'A'},notes:[]};const manual={...base,id:'archive-manual-fixture'};const trade={id:'fixture-broker',broker:'Topstep',account:'Topstep',direction:'Long',instrument:'Futures',contract:'NQZ26',entryAt:at,exitAt:at+60000,quantity:1,entryPrice:20000,exitPrice:20010,gross:204,fees:2,commission:2,net:200,currency:'USD',source:{Id:'fixture-broker'}};const broker={...base,id:'archive-broker-fixture',recordedAt:at+30000,fields:{...base.fields,label:'B',executionStopPoints:'10'},plan:{at:at-30000,fields:{...base.fields,executionStopPoints:''}},brokerMatch:{sourceIds:[trade.id],trade}};localStorage.setItem('dk-trade-lab-v1',JSON.stringify({schema:'dk-trade-lab-v1',records:[manual,broker,...['missed','unfilled','cancelled'].map((status,i)=>({...base,id:'journal-opportunity-fixture-'+status,status,recordedAt:at+(i+2)*60000,fields:{...base.fields,label:['C','D','E'][i],notes:'opportunity fixture '+status}}))],states:[],levels:[],visibility:[],brokerImports:[{id:'fixture-import',broker:'Topstep',accountLabel:'Topstep',filename:'synthetic-test-only.csv',items:[trade],calendarDates:['2026-12-10'],recordedAt:at+60000}]}));localStorage.setItem('dk-journal-archive-fixtures','1');}`});
 await send('Page.navigate',{url:'http://127.0.0.1:8765/'});
 const until=async expression=>{for(let i=0;i<100;i++){if(await evaluate(expression))return;await wait(150);}throw Error('DOM readiness check timed out: '+expression);};
 await until('window.__marketStateLayoutReady === true');
 // Complete the real startup transition before interacting with covered controls.
 assert.equal(await evaluate("document.querySelector('link[rel=apple-touch-icon]').href.endsWith('mountain-v30-5-180.png')"),true);
 await evaluate("document.querySelector('.startup-skip')?.click()");
 await until("!document.getElementById('marketStateStartup')");
 assert.equal(await evaluate('!document.querySelector(".dk-order")&&!!document.querySelector(\'[data-dk-tab="journal"]\')'),true);
 assert.equal(await evaluate('document.body.innerText.includes("Trade Lab could not initialize")'),false);
 const releaseTitle=(await readFile('index.html','utf8')).match(/<title>([^<]+)<\/title>/)?.[1];
 assert.match(releaseTitle,/Market State.*V\d+\.\d+/);
 assert.equal(await evaluate('document.title'),releaseTitle);
 assert.equal(await evaluate(`(()=>{const b=document.getElementById('marketStateRec'),s=document.getElementById('lockStatus');if(!b||b.previousElementSibling!==s||b.disabled||b.getAttribute('aria-pressed')!=='true')throw Error('REC initial layout');const before=JSON.stringify(window.dkMarketStateSnapshot());b.click();if(b.getAttribute('aria-pressed')!=='false'||!b.textContent.includes('REC OFF'))throw Error('REC OFF');b.click();if(b.getAttribute('aria-pressed')!=='true'||!b.textContent.includes('REC ON')||before!==JSON.stringify(window.dkMarketStateSnapshot()))throw Error('REC ON changed timers or live state');return true;})()`),true);
 assert.equal(await evaluate("fetch('./market-state-opening-v30-8.mp4',{method:'HEAD'}).then(r=>r.ok&&Number(r.headers.get('content-length'))===9479441)"),true,'approved splash asset served');
 assert.equal(await evaluate('!!document.getElementById("dkNewAccountType")'),true);
 assert.equal(await evaluate("document.querySelector('#dk-settings').firstElementChild.id==='dkCloudAccountCard'"),true,'account card first in Settings');
 assert.equal(await evaluate("!!document.getElementById('dkCloudGoogle')&&!document.getElementById('dkCloudLogin').hidden&&document.getElementById('dkCloudSigned').hidden&&!document.getElementById('dkCloudRegister')"),true,'private Google login and email fallback');
 // Actual Google account card, local branded mark and collapsible email fallback at desktop, tablet and Fold widths.
 for(const width of [1280,820,390,320]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});await wait(60);
  await evaluate("document.querySelector('[data-dk-tab=settings]').click()");
  assert.equal(await evaluate(String.raw`(()=>{
    const card=document.getElementById('dkCloudAccountCard'),google=document.getElementById('dkCloudGoogle'),fallback=document.getElementById('dkCloudEmailFallback'),input=document.getElementById('dkCloudEmail'),r=google.getBoundingClientRect(),c=card.getBoundingClientRect();
    const state={mark:!!google.querySelector('svg path'),background:getComputedStyle(google).backgroundColor,button:{width:r.width,height:r.height,left:r.left,right:r.right},card:{left:c.left,right:c.right},viewport:innerWidth,open:fallback.open,inputRects:input.getClientRects().length};
    if(!state.mark||state.background!=='rgb(255, 255, 255)'||r.width<=0||r.height<44||r.left<c.left-1||r.right>c.right+1||c.left< -1||c.right>innerWidth+1||fallback.open||input.getClientRects().length)throw Error('Google card closed layout: '+JSON.stringify(state));
    fallback.querySelector('summary').click();const opened=fallback.open&&input.getBoundingClientRect().width>0;fallback.querySelector('summary').click();
    if(!opened||fallback.open||input.getClientRects().length||!document.getElementById('dkCloudSync').hidden)throw Error('Google card disclosure: '+JSON.stringify({opened,open:fallback.open,rects:input.getClientRects().length,syncHidden:document.getElementById('dkCloudSync').hidden}));
    return true;
   })()`),true,'Google card and email fallback '+width);
 }
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:844,deviceScaleFactor:1,mobile:false});await evaluate("document.querySelector('[data-dk-tab=market]').click()");
 assert.equal(await evaluate(`['Bullish','Bearish','Neutral','Transition','Range'].every(v=>window.DKTradeLabReview.makeRetrospectiveState({htf:v},1,2).state.htf===v)`),true,'legacy and new retrospective HTF states retained');

 // Market State summary: actual controls and rendered colors, not a reconstructed mock.
 const marketStateChecks=await evaluate(String.raw`(()=>{
   const snap=()=>window.dkMarketStateSnapshot(),btn=(group,index)=>document.querySelectorAll('#stateGrid .state-card')[group].querySelectorAll('.segment')[index],chip=id=>document.querySelector('[data-summary='+id+']'),value=id=>chip(id).querySelector('.summary-value').textContent,tone=(id,t)=>chip(id).classList.contains(t)&&getComputedStyle(chip(id)).color===(t==='trend-bull'?'rgb(187, 247, 208)':'rgb(254, 202, 202)'),neutral=id=>chip(id).classList.contains('neutral')&&!chip(id).classList.contains('trend-bull')&&!chip(id).classList.contains('trend-bear'),reset=document.getElementById('resetBtn'),chop=document.getElementById('noTradeBtn'),pressure=document.getElementById('pressureSlider'),setPressure=v=>{pressure.value=String(v);pressure.dispatchEvent(new Event('input',{bubbles:true}));},originalNow=Date.now;
   let now=originalNow();Date.now=()=>now;
   try{
    if(document.getElementById('summaryText')||document.querySelectorAll('#stateLine .summary-chip').length!==5||Array.from(document.querySelectorAll('#stateLine .summary-label'),n=>n.textContent).join(',')!=='65m HTF,Regime,Leg,Lean,Pressure')throw Error('Summary must have exactly five named values without duplicate prose');
    if(document.querySelector('#stateGrid .state-card .card-title').textContent!=='65m HTF'||document.querySelectorAll('#stateGrid .state-card .card-title')[1].textContent!=='5m Regime')throw Error('HTF/regime timeframe headings mismatch');
    if(!['htf','regime','leg','lean','pressure'].every(id=>value(id)==='Neutral'&&neutral(id)))throw Error('Initial neutral summary mismatch');
    chop.click();setPressure(1);if(snap().editUntil||snap().lockUntil||!tone('pressure','trend-bull')||value('pressure')!=='Bullish'||!chop.classList.contains('active'))throw Error('Live controls started a commit cycle');
    btn(0,0).click();const fixed=snap();if(fixed.editUntil-now!==10000||fixed.lockUntil-fixed.editUntil!==300000)throw Error('Wrong cycle duration');
    if(!btn(0,0).classList.contains('trend-bull')||!btn(0,0).matches('[aria-pressed=true]'))throw Error('HTF bullish trend selection tone');
    btn(1,0).click();btn(2,0).click();btn(3,2).click();
    if(value('htf')!=='Bullish'||value('regime')!=='Trend ↑'||value('leg')!=='Up'||value('lean')!=='Short'||!['htf','regime','leg'].every(id=>tone(id,'trend-bull'))||!tone('lean','trend-bear')||snap().state.htf!=='Bullish')throw Error('Bullish summary or underlying state mismatch');
    btn(0,0).click();btn(1,0).click();btn(2,2).click();btn(3,0).click();setPressure(-1);chop.click();
    if(value('htf')!=='Bearish'||value('regime')!=='Trend ↓'||value('leg')!=='Down'||value('lean')!=='Long'||value('pressure')!=='Bearish'||!['htf','regime','leg','pressure'].every(id=>tone(id,'trend-bear'))||!tone('lean','trend-bull')||snap().editUntil!==fixed.editUntil||snap().lockUntil!==fixed.lockUntil)throw Error('Bearish summary or non-resetting timer mismatch');
    if(!btn(0,0).classList.contains('trend-bear')||!btn(0,0).matches('[aria-pressed=true]'))throw Error('HTF bearish trend selection tone');
    btn(0,0).click();if(snap().state.htf!==null||value('htf')!=='Neutral')throw Error('HTF trend third click must clear');
    btn(0,1).click();btn(1,1).click();btn(2,1).click();btn(3,1).click();setPressure(0);
    if(value('htf')!=='Transition'||snap().state.htf!=='Transition'||value('regime')!=='Transition'||value('leg')!=='Rotational'||!['htf','regime','leg','lean','pressure'].every(neutral))throw Error('Neutral/transition/rotation colors mismatch');
    btn(0,2).click();btn(1,2).click();if(value('htf')!=='Range'||snap().state.htf!=='Range'||loadState().htf!=='Range'||value('regime')!=='Range'||!neutral('regime')||!neutral('htf'))throw Error('Range summary or persistence mismatch');
    const stored=localStorage.getItem(STORAGE_KEY);try{for(const [v,expected] of [['Bullish','Bullish'],['Bearish','Bearish'],['Neutral','Transition'],['Transition','Transition'],['Range','Range']]){localStorage.setItem(STORAGE_KEY,JSON.stringify({...snap().state,htf:v}));if(loadState().htf!==expected)throw Error('HTF legacy/current persistence mismatch '+v);}}finally{localStorage.setItem(STORAGE_KEY,stored);}
    reset.click();if(!['htf','regime','leg','lean','pressure'].every(id=>value(id)==='Neutral')||snap().editUntil!==fixed.editUntil||snap().lockUntil!==fixed.lockUntil)throw Error('Reset altered cycle or failed to clear summary');
    btn(0,0).click();now=fixed.editUntil+1;render();const H=window.DKTradeLabHistoryStorage,history=H.create(localStorage,null,'dk-trade-lab-v1',window.DKTradeLabCloud?.mergeLocal,()=>localStorage.getItem('dk-trade-lab-owner-v1')),locks=history.read().states.filter(x=>x.type==='market_state_locked'&&x.at===fixed.editUntil);if(locks.length!==1||locks[0].state.htf!=='Bullish'||locks[0].cycleStartedAt!==fixed.editUntil-10000||!locks[0].changedFields.includes('htf'))throw Error('Recorder must persist one final decision at original absolute deadline: '+JSON.stringify(locks));if(!reset.disabled||!btn(0,2).disabled||chop.disabled||pressure.disabled||!document.getElementById('lockStatus').textContent.startsWith('LOCKED'))throw Error('Lock control regression');
    chop.click();setPressure(-1);reset.click();btn(0,2).click();if(value('htf')!=='Bullish'||!tone('pressure','trend-bear')||!snap().state.noTrade||snap().editUntil!==fixed.editUntil||snap().lockUntil!==fixed.lockUntil)throw Error('Live controls/reset changed committed lock');
    now=fixed.lockUntil+1;clearExpiredCycle();render();reset.click();if(snap().editUntil||snap().lockUntil||reset.disabled||chop.disabled)throw Error('Cycle did not clear');
    return true;
   }finally{Date.now=originalNow;}
 })()`);assert.equal(marketStateChecks,true);
 // Configurable decision window, real Settings control, actual reload during edit and lock.
 for(const width of [1280,390]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
  assert.equal(await evaluate(String.raw`(()=>{
   document.querySelector('[data-dk-tab=settings]').click();
   const select=document.getElementById('dkDecisionWindowSeconds'),r=select.getBoundingClientRect();
   if(!select||select.value!=='10'||r.width<=0||r.left<0||r.right>innerWidth+1)throw Error('Decision window settings default or layout');
   document.querySelector('[data-dk-tab=market]').click();
   return true;
  })()`),true,'Decision window Settings at '+width);
 }
 const configuredCycle=await evaluate(String.raw`(()=>{
   const snap=()=>window.dkMarketStateSnapshot(),btn=()=>document.querySelector('#stateGrid .segment'),nav=id=>document.querySelector('[data-dk-tab='+id+']').click();
   const change=v=>{nav('settings');const s=document.getElementById('dkDecisionWindowSeconds');s.value=String(v);s.dispatchEvent(new Event('change',{bubbles:true}));nav('market');};
   change(30);if(decisionWindowSeconds()!==30||document.getElementById('decisionWindowHint').textContent!=='30-second')throw Error('Saved preference/hint mismatch');
   btn().click();const fixed=snap();if(fixed.editUntil-Date.now()>30000||fixed.editUntil-Date.now()<29000||fixed.lockUntil-fixed.editUntil!==300000)throw Error('Wrong configured duration');
   change(15);btn().click();document.getElementById('resetBtn').click();
   if(snap().editUntil!==fixed.editUntil||snap().lockUntil!==fixed.lockUntil)throw Error('Settings/reset extended active window');
   return {editUntil:fixed.editUntil,lockUntil:fixed.lockUntil};
 })()`);
 await send('Page.reload',{ignoreCache:true});await until('window.__marketStateLayoutReady === true');await evaluate("document.querySelector('.startup-skip')?.click()");await until("!document.getElementById('marketStateStartup')");
 assert.deepEqual(await evaluate("(()=>{const s=window.dkMarketStateSnapshot();return {editUntil:s.editUntil,lockUntil:s.lockUntil}})()"),configuredCycle,'Active deadlines survive refresh');
 assert.equal(await evaluate("document.getElementById('dkDecisionWindowSeconds').value==='15'&&document.getElementById('decisionWindowHint').textContent==='15-second'"),true,'Preference persists after actual reload');
 assert.equal(await evaluate(String.raw`(()=>{
   const original=Date.now,snap=()=>window.dkMarketStateSnapshot(),fixed=snap(),nav=id=>document.querySelector('[data-dk-tab='+id+']').click(),select=document.getElementById('dkDecisionWindowSeconds'),btn=()=>document.querySelector('#stateGrid .segment');
   let now=fixed.editUntil+1;Date.now=()=>now;
   try{
    render();if(!btn().disabled||!document.getElementById('resetBtn').disabled||document.getElementById('pressureSlider').disabled||document.getElementById('noTradeBtn').disabled)throw Error('Configured lock regression');
    nav('settings');select.value='60';select.dispatchEvent(new Event('change',{bubbles:true}));nav('market');
    if(snap().editUntil!==fixed.editUntil||snap().lockUntil!==fixed.lockUntil||!btn().disabled)throw Error('Preference bypassed lock');
    now=fixed.lockUntil+1;clearExpiredCycle();render();btn().click();const next=snap();
    if(next.editUntil-now!==60000||next.lockUntil-next.editUntil!==300000)throw Error('Next cycle did not use new duration');
    now=next.lockUntil+1;clearExpiredCycle();render();document.getElementById('resetBtn').click();
    localStorage.setItem(DECISION_WINDOW_KEY,'corrupt');if(decisionWindowSeconds()!==10)throw Error('Invalid preference fallback');
    localStorage.removeItem(DECISION_WINDOW_KEY);refreshDecisionWindowUI();
    if(select.value!=='10'||document.getElementById('decisionWindowHint').textContent!=='10-second')throw Error('Default restore');
    return true;
   }finally{Date.now=original;}
 })()`),true);
 // Recorder integration: actual pause, test controls, resume and selected-date event stream.
 assert.equal(await evaluate(String.raw`(()=>{
   const H=window.DKTradeLabHistoryStorage,history=H.create(localStorage,null,'dk-trade-lab-v1',window.DKTradeLabCloud?.mergeLocal,()=>localStorage.getItem('dk-trade-lab-owner-v1')),read=()=>history.read(),button=document.getElementById('marketStateRec'),original=Date.now,snap=()=>window.dkMarketStateSnapshot();let now=original();Date.now=()=>now;
   try{const prior=new Set(read().states.map(x=>x.id)),trades=JSON.stringify(read().records);button.click();if(button.getAttribute('aria-pressed')!=='false')throw Error('Recorder pause');document.querySelector('#stateGrid .segment').click();document.getElementById('noTradeBtn').click();let times=snap();now=times.lockUntil+1;clearExpiredCycle();render();window.dkFlushMarketRecorder();button.click();if(button.getAttribute('aria-pressed')!=='true')throw Error('Recorder resume');const gap=read().states.filter(x=>!prior.has(x.id));if(!gap.some(x=>x.type==='unrecorded_change')||gap.some(x=>x.state||x.observation)||JSON.stringify(read().records)!==trades)throw Error('Paused test values or trades leaked: '+JSON.stringify(gap));document.getElementById('resetBtn').click();return true;}finally{Date.now=original;}
 })()`),true);
 // Verify full-width layout in desktop, tablet/Fold and narrow phone; longest labels.
 await evaluate("(()=>{const cards=document.querySelectorAll('#stateGrid .state-card');cards[1].querySelectorAll('.segment')[1].click();cards[2].querySelectorAll('.segment')[1].click();document.getElementById('pressureSlider').value=-1;document.getElementById('pressureSlider').dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('noTradeBtn').click();})()");
 for(const [width,height] of [[1280,844],[1194,834],[820,844],[670,844],[390,844],[320,844]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});
  const fit=await evaluate(String.raw`(()=>{
   const rect=e=>e.getBoundingClientRect(),line=document.getElementById('stateLine'),outer=rect(line),chips=[...line.children],rows=new Map(),r=document.getElementById('resetBtn'),c=document.getElementById('noTradeBtn'),s=document.getElementById('lockStatus'),rec=document.getElementById('marketStateRec'),bar=rect(c.parentElement);
   for(const chip of chips){const x=rect(chip),key=Math.round(x.top);if(!rows.has(key))rows.set(key,[]);rows.get(key).push(x);}
   return {single:rows.size===1,rows:rows.size,full:[...rows.values()].every(xs=>Math.abs(Math.min(...xs.map(x=>x.left))-outer.left)<=1&&Math.abs(Math.max(...xs.map(x=>x.right))-outer.right)<=1),fit:chips.every(chip=>{const x=rect(chip),v=rect(chip.querySelector('.summary-value')),l=rect(chip.querySelector('.summary-label'));return v.left>=x.left&&v.right<=x.right&&l.left>=x.left&&l.right<=x.right;}),controls:r.parentElement===c.parentElement&&c.previousElementSibling===r&&rec.previousElementSibling===s&&r.previousElementSibling===rec&&Math.abs(rect(rec).top+rect(rec).height/2-(rect(r).top+rect(r).height/2))<=1&&rect(rec).left>=rect(s).right-1&&rect(rec).right<=rect(r).left+1&&rect(rec).width>0&&rec.scrollWidth<=rec.clientWidth+2&&Math.abs(rect(c).top+rect(c).height/2-(rect(r).top+rect(r).height/2))<=1&&Math.abs(rect(s).top+rect(s).height/2-(rect(r).top+rect(r).height/2))<=1&&rect(c).left>=rect(r).right&&rect(c).right<=bar.right+1&&rect(s).left>=bar.left-1,controlText:c.textContent==='NO TRADE'};
  })()`);
  assert.deepEqual(fit,{single:width>620,rows:width>620?1:2,full:true,fit:true,controls:true,controlText:true},'Market State summary viewport '+width+'x'+height);
  const layout=await evaluate(`(()=>{const n=document.querySelector('nav.dk-nav'),r=document.querySelector('#stateGrid .state-card'),b=r.querySelector('.segment'),head=r.querySelector('.card-head'),v=document.querySelector('.summary-value'),t=document.getElementById('msRailToggle'),nr=n.getBoundingClientRect(),br=b.getBoundingClientRect(),hr=head.getBoundingClientRect();return {nav:getComputedStyle(n).display,position:getComputedStyle(n).position,width:nr.width,row:br.left>=hr.right-1,button:br.height>=44,summaryCase:getComputedStyle(v).textTransform,fit:document.documentElement.scrollWidth<=innerWidth+1,toggle:t.getBoundingClientRect().height>=44};})()`);
  assert.equal(layout.nav,width<=400?'grid':width>=700?'flex':'none');assert.equal(layout.position,'fixed');if(width>=700)assert.ok(layout.width<=70&&layout.row,'compact rail and decision rows');assert.ok(layout.button&&layout.fit&&layout.toggle===(width>400));assert.equal(layout.summaryCase,'none');
 }

 // All normal pages share one navigation rail. Verify the actual router, narrow drawer,
 // fixed scroll access, outside dismissal, wide expanded persistence and full-width Replay.
 for(const [width,height] of [[1280,900],[1194,834],[820,844],[700,844],[430,844],[401,844],[400,844],[390,844],[320,844]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});await wait(100);
  const navChecks=await evaluate(String.raw`(()=>{
    const nav=document.querySelector('nav.dk-nav'),toggle=document.getElementById('msRailToggle'),back=document.getElementById('msRailBackdrop');
    const css=e=>getComputedStyle(e),r=e=>e.getBoundingClientRect(),open=()=>toggle.getAttribute('aria-expanded')==='true',active=()=>nav.querySelector('[aria-selected=true]')?.dataset.dkTab;
    const click=id=>nav.querySelector('[data-dk-tab='+id+']').click(),ensure=(condition,msg)=>{if(!condition)throw Error(msg+' at '+innerWidth+' tab '+active());};
    const panel=()=>active()==='market'?document.querySelector('main.app'):document.getElementById('dk-'+active());
    if(active()!=='market')click('market');if(open())toggle.click();
    const bottom=innerWidth<=400;
    const bottomFits=()=>{const box=r(nav),items=[...nav.querySelectorAll('[data-dk-tab]')];return css(nav).display==='grid'&&box.left>=0&&box.right<=innerWidth+1&&Math.abs(box.bottom-innerHeight)<=1&&box.height<78&&items.length===6&&items.every(btn=>btn.getAttribute('aria-label')&&r(btn).height>=44&&r(btn).width>=44&&r(btn).left>=box.left&&r(btn).right<=box.right)&&document.documentElement.scrollWidth<=innerWidth+1};
    for(const id of ['journal','dailyJournal','levels','settings','market']){
      const narrow=innerWidth<700,oldWidth=r(panel()).width;
      if(narrow&&!bottom){toggle.click();ensure(open()&&css(nav).display==='flex'&&css(back).display==='block','mobile drawer open');ensure(r(panel()).width===oldWidth,'drawer changed content width');}
      click(id);
      ensure(active()===id&&!panel().hidden,'navigation failed');
      if(bottom){
        ensure(bottomFits()&&css(toggle).display==='none'&&!open(),'bottom dock does not fit or duplicate toggle visible');
        window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});
        ensure(bottomFits(),'bottom dock unavailable when scrolled');
        continue;
      }
      ensure(css(toggle).display==='grid'&&r(toggle).height>=44,'persistent toggle missing');
      ensure(css(nav).display===(narrow?'none':'flex')&&css(nav).position==='fixed','rail visibility');
      ensure(!open(),'overlay failed to dismiss');
      if(!narrow)ensure(r(panel()).left>=r(nav).right-1&&r(nav).width<=70,'content behind compact rail');
      window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});
      ensure(r(toggle).top>=0&&r(toggle).bottom<=innerHeight+1,'menu unavailable when scrolled');
      if(!narrow)ensure(Math.abs(r(nav).top)<=1&&Math.abs(r(nav).bottom-innerHeight)<=1,'rail must span full viewport on scroll');
    }
    if(!bottom){
    toggle.click();ensure(open()&&css(nav).display==='flex','expand');
    if(innerWidth<1050){ensure(css(back).display==='block','overlay backdrop missing');back.click();ensure(!open(),'outside dismissal');toggle.click();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));ensure(!open(),'escape dismissal');}
    else {click('journal');ensure(open()&&active()==='journal'&&r(nav).width>=180&&r(panel()).left>=r(nav).right-1,'expanded dock not persistent');click('dailyJournal');ensure(open()&&active()==='dailyJournal','expanded dock lost');}
    }
    const normalToggle=r(toggle);click('replay');ensure(active()==='replay'&&!open()&&(bottom?bottomFits()&&css(toggle).display==='none':css(nav).display==='none'),'Replay navigation visibility');
    const replayToggle=r(toggle),bar=r(document.getElementById('dkReplayBottom')),toolbar=r(document.getElementById('dkReplayToolbar'));
    ensure(bottom||Math.abs(normalToggle.left-replayToggle.left)<=1&&Math.abs(normalToggle.bottom-replayToggle.bottom)<=1&&Math.abs(normalToggle.width-replayToggle.width)<=1&&Math.abs(normalToggle.height-replayToggle.height)<=1,'menu moved between tabs '+JSON.stringify({normal:{x:normalToggle.left,bottom:normalToggle.bottom,w:normalToggle.width,h:normalToggle.height},replay:{x:replayToggle.left,bottom:replayToggle.bottom,w:replayToggle.width,h:replayToggle.height},vw:innerWidth,vh:innerHeight,scrollWidth:document.documentElement.scrollWidth}));
    ensure((bottom?bar.bottom<=r(nav).top+1&&bar.width>=innerWidth-12:bar.left>=replayToggle.right+3)&&Math.abs((bar.left+bar.right)/2-innerWidth/2)<=1,'Replay bar overlaps navigation or is not centered');
    ensure(Math.abs((toolbar.left+toolbar.right)/2-innerWidth/2)<=1&&document.documentElement.scrollWidth<=innerWidth+1,'Replay controls not centered or overflow');
    for(const b of document.querySelectorAll('#dkReplayToolbar button'))ensure(r(b).left>=bar.left-1&&r(b).right<=bar.right+1,'playback button spills outside bar '+b.id);
    const buttons=[...document.querySelectorAll('#dkReplayToolbar button')].map(r);
    const rows=new Map();
    for(const button of buttons){
      const center=Math.round(button.top+button.height/2);
      if(!rows.has(center))rows.set(center,[]);
      rows.get(center).push(button);
    }
    for(const row of rows.values()){
      const left=Math.min(...row.map(b=>b.left)),right=Math.max(...row.map(b=>b.right));
      ensure(Math.abs((left+right)/2-innerWidth/2)<=1,'playback button group shifted off screen center');
    }
    const chart=document.getElementById('dkChart'),before=r(chart).width;
    ensure(before>innerWidth-30,'Replay lost horizontal chart space');
    if(!bottom){
    toggle.click();ensure(open()&&css(nav).display==='flex'&&css(back).display==='block','Replay drawer inaccessible');ensure(r(nav).width<=70&&Math.abs(r(nav).bottom-innerHeight)<=1&&css(nav.querySelector('[data-dk-tab=market]')).flexDirection==='column','Replay drawer must use compact full-height rail');ensure(Math.abs(r(chart).width-before)<=1,'Replay drawer shrank chart');ensure(Math.abs(r(document.getElementById('dkReplayBottom')).left-bar.left)<=1,'Replay bar moved with drawer');    }else{
      window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});
      ensure(bottomFits(),'Replay dock disappears when scrolled');
    }
    click('market');ensure(active()==='market','Replay navigation failed');
    if(innerWidth>=1050)ensure(open(),'normal dock preference not restored after Replay');else ensure(!open(),'overlay retained after leaving Replay');
    if(open())toggle.click();if(bottom)ensure(bottomFits(),'bottom dock not restored after Replay');return true;
  })()`);assert.equal(navChecks,true);
 }
 
 // Level Workspace: exercise actual import, selection, style and versioned removal with synthetic records.
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await wait(100);
 const levelChecks=await evaluate("(async()=>{\n const $=id=>document.getElementById(id),change=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}));},click=id=>$(id).click(),assert=(v,m)=>{if(!v)throw Error('Levels: '+m);},cats=k=>document.querySelector('[data-level-category=\"'+k+'\"]'),rows=()=>[...$('dkLevelsList').querySelectorAll('tbody tr')],checks=()=>rows().map(r=>r.querySelector('input[type=checkbox]')),confirm0=window.confirm;\n const currentCount=k=>Number(cats(k).querySelector('.dk-lw-count').textContent);\n const finishLevelDialog=async(title,action)=>{const dialog=[...document.querySelectorAll('dialog[open]')].find(d=>d.getAttribute('aria-label')===title);assert(dialog,'themed '+title);const button=[...dialog.querySelectorAll('button')].find(b=>b.textContent===action);assert(button,'action '+action);button.click();for(let i=0;i<40&&dialog.isConnected;i++)await new Promise(r=>setTimeout(r,15));assert(!dialog.isConnected,'dialog closed');};\n try{\n  document.querySelector('[data-dk-tab=levels]').click();assert($('dkLevelWorkspace')&&!$('dk-levels').hidden,'workspace visible');\n  cats('DK').click();const initial=currentCount('DK');click('dkLWBulk');assert($('dkLWImportDialog').open,'bulk dialog');\n  assert($('dkLevelKind').value==='DK'&&$('dkLevelSymbol').value==='NQ','target default');\n  change('dkLevelText','27000.25 | 27010.00 | 27020.25');click('dkPreviewLevels');assert(!$('dkSaveLevels').disabled&&$('dkLevelPreview').textContent.includes('NQ')&&$('dkLevelPreview').textContent.includes('DK'),'paste preview');\n  click('dkSaveLevels');assert(!$('dkLWImportDialog').open&&rows().length===initial+3&&currentCount('DK')===initial+3,'save and category count');\n  click('dkLWSelectAll');assert($('dkLWSelectAll').checked&&checks().every(c=>c.checked),'select all');\n  click('dkLWSelectAll');assert(checks().every(c=>!c.checked)&&$('dkLWSelection').hidden,'deselect all');\n  const find=p=>rows().find(r=>r.textContent.includes(p));\n  const rowCheck=p=>find(p).querySelector('input[type=checkbox]');\n  rowCheck('27000.25').click();rowCheck('27010').click();assert($('dkLWSelectAll').indeterminate&&$('dkLWSelected').textContent==='2 selected','partial selection');\n  click('dkLWStyleSelected');change('dkStyleColor','#ff0000');click('dkStyleSave');await finishLevelDialog('Apply style to 2 selected levels?','Apply style');\n  assert(find('27000.25').querySelector('.dk-lw-sample').style.borderTopColor==='rgb(255, 0, 0)'&&find('27010').querySelector('.dk-lw-sample').style.borderTopColor==='rgb(255, 0, 0)'&&find('27020.25').querySelector('.dk-lw-sample').style.borderTopColor!=='rgb(255, 0, 0)','selected-only style');\n  click('dkLWDelete');await finishLevelDialog('Delete 2 selected level(s)?','Cancel');assert(rows().length===initial+3,'cancel deletion');\n  click('dkLWDelete');await finishLevelDialog('Delete 2 selected level(s)?','Delete');assert(rows().length===initial+1&&currentCount('DK')===initial+1,'delete selected');\n  click('dkLWHistory');assert(rows().filter(r=>r.textContent.includes('removed')&&(r.textContent.includes('27000.25')||r.textContent.includes('27010'))).length===2,'append-only history');click('dkLWHistory');\n  rowCheck('27020.25').click();change('dkQuickLow','27030.25');click('dkQuickSave');assert(rows().length===initial+1&&find('27030.25')&&!find('27020.25'),'edit retires old identity');\n  cats('HTF AOI').click();const aoi=currentCount('HTF AOI');click('dkLWBulk');assert($('dkLevelKind').value==='HTF AOI','AOI target default');\n  change('dkLevelText','27000.00 - 27005.00\\n27010.00 - 27015.00');click('dkPreviewLevels');assert(!$('dkSaveLevels').disabled&&$('dkLevelPreview').textContent.includes('HTF AOI'),'AOI paste');\n  click('dkSaveLevels');assert(rows().length===aoi+2&&currentCount('HTF AOI')===aoi+2,'AOI count');\n  change('dkLWSearch','270');const dkResult=rows().find(r=>r.dataset.bound==='Level'&&r.textContent.includes('27030.25')),aoiLB=rows().find(r=>r.dataset.bound==='LB'&&r.textContent.includes('27000.00'));assert(dkResult&&aoiLB,'search covers both DK and AOI');const dkId=dkResult.dataset.levelId,aoiId=aoiLB.dataset.levelId,byId=(id,bound)=>rows().find(r=>r.dataset.levelId===id&&(!bound||r.dataset.bound===bound));aoiLB.querySelector('input[type=checkbox]').click();assert(byId(aoiId,'UB').querySelector('input[type=checkbox]').checked&&$('dkLWSelected').textContent==='1 selected','whole AOI shared selection');byId(dkId).querySelector('input[type=checkbox]').click();byId(dkId).querySelector('td:last-child button').click();assert($('dkLWSelected').textContent==='2 selected'&&$('dkQuickSave').disabled,'Edit keeps batch and locks geometry');change('dkStyleColor','#15aa77');click('dkStyleSave');await finishLevelDialog('Apply style to 2 selected levels?','Cancel');assert(byId(dkId).querySelector('.dk-lw-sample').style.borderTopColor!=='rgb(21, 170, 119)','cancel batch style');click('dkStyleSave');await finishLevelDialog('Apply style to 2 selected levels?','Apply style');assert(byId(dkId).querySelector('.dk-lw-sample').style.borderTopColor==='rgb(21, 170, 119)'&&byId(aoiId,'UB').querySelector('.dk-lw-sample').style.borderTopColor==='rgb(21, 170, 119)','cross-category source style applied');click('dkLWSearchClear');assert($('dkLWSelection').hidden&&$('dkLWTitle').textContent.startsWith('HTF AOI'),'clearing search clears selection, preserves category');\n  rowCheck('27005').click();rowCheck('27015').click();click('dkLWStyleSelected');change('dkStyleOpacity','40');click('dkStyleSave');await finishLevelDialog('Apply style to 2 selected levels?','Apply style');assert(find('27005').querySelector('.dk-lw-sample').style.opacity==='0.4'&&find('27015').querySelector('.dk-lw-sample').style.opacity==='0.4','bulk AOI opacity');\n  click('dkLWDelete');await finishLevelDialog('Delete 2 selected level(s)?','Delete');assert(rows().length===aoi,'AOI remove');click('dkLWHistory');assert(rows().filter(r=>r.textContent.includes('removed')&&(r.textContent.includes('27005')||r.textContent.includes('27015'))).length===2,'AOI history retained');click('dkLWHistory');\n  cats('DK').click();click('dkLWBulk');change('dkLevelText','NQ DK Levels below\\n27040.25\\nSPX DK Levels below\\n7300.25');click('dkPreviewLevels');assert($('dkLevelPreview').textContent.includes('NQ')&&$('dkLevelPreview').textContent.includes('SPX'),'mixed DK routing');\n  window.confirm=()=>false;click('dkSaveLevels');assert($('dkLWImportDialog').open,'cross-target confirmation');window.confirm=()=>true;click('dkSaveLevels');assert(find('27040.25'),'NQ import destination');click('dkLWSPX');assert(find('7300.25'),'SPX import destination');click('dkLWNQ');\n  cats('DK').click();click('dkLWBulk');change('dkLevelText','27050.25');click('dkPreviewLevels');change('dkLevelKind','HTF AOI');assert($('dkSaveLevels').disabled&&!$('dkReplaceLevels'),'target change invalidates preview; no group replacement control');click('dkLWCloseImport');\n  return true;\n }finally{window.confirm=confirm0;}\n})()");assert.equal(levelChecks,true);
 // Additional V30.3 import/swatch/history and scroll-to-top regression coverage.
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await wait(100);
 assert.equal(await evaluate("(async()=>{\n const $=id=>document.getElementById(id),click=id=>$(id).click(),input=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}));},check=(v,m)=>{if(!v)throw Error('V30.3 import: '+m)},cat=k=>document.querySelector('[data-level-category=\"'+k+'\"]'),rows=()=>[...$('dkLevelsList').querySelectorAll('tbody tr')],find=p=>rows().find(r=>r.textContent.includes(p)),H=window.DKTradeLabHistoryStorage;\n const saved=()=>H.parse(localStorage.getItem('dk-trade-lab-v1-compact-v1')||localStorage.getItem('dk-trade-lab-v1'));\n const open=()=>click('dkLWBulk'),paste=v=>{input('dkLevelText',v);click('dkPreviewLevels');},commit=()=>click('dkSaveLevels');\n document.querySelector('[data-dk-tab=levels]').click();click('dkLWNQ');cat('DK').click();open();\n check($('dkLWImportTarget').textContent.includes('NQ → DK')&&$('dkSaveLevels').textContent==='Import to DK'&&!$('dkReplaceLevels'),'default destination and no replace mode');\n check(!$('dkLWPastePanel').hidden&&$('dkLWFilePanel').hidden,'paste default');click('dkLWFileTab');check($('dkLWPastePanel').hidden&&!$('dkLWFilePanel').hidden,'file tab');click('dkLWPasteTab');\n input('dkLevelKind','HTF AOI');check($('dkSaveLevels').textContent==='Import to HTF AOI'&&$('dkLWImportTarget').textContent.includes('HTF AOI'),'editable target');input('dkLevelKind','DK');\n paste('27100.25 | 27110.25 | 27120.25');commit();check(find('27100.25')&&find('27110.25')&&find('27120.25'),'new DK rows');\n check(find('27100.25').querySelector('.dk-lw-sample').style.borderTopStyle==='dashed','default swatch matches chart');\n find('27100.25').querySelector('input[type=checkbox]').click();click('dkLWStyleSelected');input('dkStyleColor','#dd3355');input('dkStylePattern','1');click('dkStyleSave');\n let sample=find('27100.25').querySelector('.dk-lw-sample');check(sample.style.borderTopStyle==='dotted'&&sample.style.borderTopColor==='rgb(221, 51, 85)','dotted colored override');\n const before=saved(),same=before.levels.find(r=>r.symbol==='NQ'&&r.kind==='DK'&&r.low===27100.25&&!r.retired);check(same,'saved fixture');\n open();paste('27100.25 | 27130.25');commit();const after=saved();check(after.levels.filter(r=>r.symbol==='NQ'&&r.kind==='DK'&&r.low===27100.25).length===before.levels.filter(r=>r.symbol==='NQ'&&r.kind==='DK'&&r.low===27100.25).length&&after.levels.some(r=>r.id===same.id&&r.recordedAt===same.recordedAt),'identical import retains original record and timestamp');\n check(find('27110.25')&&find('27120.25')&&find('27130.25'),'omitted rows remain');sample=find('27100.25').querySelector('.dk-lw-sample');check(sample.style.borderTopStyle==='dotted'&&sample.style.borderTopColor==='rgb(221, 51, 85)','style preserved on duplicate');\n cat('HTF AOI').click();open();paste('Test AOI 27140.25 - 27150.25\\nOther AOI 27160.25 - 27170.25');commit();const priorOverride=[...document.querySelectorAll('dialog[open]')].find(d=>d.getAttribute('aria-label')==='Override existing AOIs?');if(priorOverride){[...priorOverride.querySelectorAll('button')].find(b=>b.textContent==='Override').click();for(let i=0;i<40&&$('dkLWImportDialog').open;i++)await new Promise(r=>setTimeout(r,30));}const old=rows().find(r=>r.textContent.includes('Test AOI'));check(old,'labeled AOI import');old.querySelector('input[type=checkbox]').click();click('dkLWStyleSelected');input('dkStyleOpacity','35');click('dkStyleSave');\n open();paste('Test AOI 27141.25 - 27151.25');commit();const override=[...document.querySelectorAll('dialog[open]')].find(d=>d.getAttribute('aria-label')==='Override existing AOIs?');check(override,'explicit AOI override confirmation');[...override.querySelectorAll('button')].find(b=>b.textContent==='Override').click();for(let i=0;i<40&&$('dkLWImportDialog').open;i++)await new Promise(r=>setTimeout(r,30));const updated=rows().filter(r=>r.textContent.includes('Test AOI'));check(updated.length===1&&updated[0].textContent.includes('27141.25')&&updated[0].querySelector('.dk-lw-sample').style.opacity==='0.35'&&!find('Other AOI'),'confirmed AOI override preserves style and retires omitted AOI');\n click('dkLWHistory');check(rows().filter(r=>r.textContent.includes('Test AOI')).length===2,'previous AOI version retained');click('dkLWHistory');\n cat('DK').click();open();click('dkLWFileTab');const dt=new DataTransfer();dt.items.add(new File(['27180.25\\n27190.25'],'synthetic-levels.txt',{type:'text/plain'}));$('dkLevelFile').files=dt.files;$('dkLevelFile').dispatchEvent(new Event('change',{bubbles:true}));\n for(let i=0;i<40&&$('dkSaveLevels').disabled;i++)await new Promise(r=>setTimeout(r,30));\n check(!$('dkSaveLevels').disabled&&$('dkLWFileName').textContent==='synthetic-levels.txt','file loaded and previewed: '+$('dkLWFileName').textContent+' / '+$('dkLevelStatus').textContent);commit();check(find('27180.25')&&find('27190.25'),'file import saved');\n click('dkLWHistory');const spacer=document.createElement('div');spacer.style.height='1200px';$('dkLevelWorkspace').append(spacer);window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));check(!$('dkScrollToTop').hidden,'scroll to top visible on Levels');$('dkScrollToTop').click();for(let i=0;i<60&&window.scrollY>=10;i++)await new Promise(r=>setTimeout(r,50));check(window.scrollY<10,'scroll to top works');spacer.remove();click('dkLWHistory');return true;\n})()"),true);
 for(const width of [1194,820,700,390,320]){await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});await wait(80);assert.equal(await evaluate("(()=>{const w=document.getElementById('dkLevelWorkspace').getBoundingClientRect();return w.left>=0&&w.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth+1})()"),true,'Levels responsive viewport '+width);assert.equal(await evaluate("(()=>{document.getElementById('dkLWBulk').click();const d=document.getElementById('dkLWImportDialog'),r=d.getBoundingClientRect();const ok=d.open&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1;document.getElementById('dkLWCloseImport').click();return ok})()"),true,'Import dialog fits viewport '+width);}
 await evaluate("document.querySelector('[data-dk-tab=market]').click()");

 // Restore a clean synthetic state before existing Trade Lab/bridge tests.
 await evaluate("(()=>{const original=Date.now;try{Date.now=()=>window.dkMarketStateSnapshot().lockUntil+1;clearExpiredCycle();render();document.getElementById('resetBtn').click();}finally{Date.now=original;}})()");
 for(const width of [1280,390]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
  const x=await evaluate('(()=>{const f=document.getElementById("dkForm"),s=f.elements.namedItem("instrument");s.value="0DTE";s.dispatchEvent(new Event("change",{bubbles:true}));const a=document.getElementById("dkCaptureAccount");return {value:a.value,options:[...a.options].map(o=>({value:o.value,disabled:o.disabled}))}})()');
  assert.equal(await evaluate('document.querySelector(\'[data-field=direction] button[aria-label=Call]\') !== null && document.querySelector(\'[data-field=direction] button[aria-label=Put]\') !== null'),true);
  assert.equal(x.value,'IBKR 0DTE');assert.ok(x.options.some(o=>o.value!==x.value&&o.disabled),'incompatible accounts disabled');
  assert.equal(await evaluate(`(()=>{const stress=document.querySelector('#dkCaptureCard [name="stressedStopPct"]'),exposure=document.querySelector('#dkCaptureCard [data-option-exposure]'),same=el=>getComputedStyle(el).color==='rgb(225, 223, 231)'&&getComputedStyle(el).backgroundColor==='rgb(41, 39, 48)';return stress.readOnly&&!stress.dataset.priceWheel&&exposure.tagName==='OUTPUT'&&same(stress)&&same(exposure);})()`),true,'neutral prominent calculated loss fields at '+width);
  await evaluate('(()=>{const s=document.getElementById("dkForm").elements.namedItem("instrument");s.value="Futures";s.dispatchEvent(new Event("change",{bubbles:true}));})()');
  assert.notEqual(await evaluate('document.getElementById("dkCaptureAccount").value'),'IBKR 0DTE');
  const setup=await evaluate(String.raw`(()=>{const f=document.getElementById('dkForm'),basis=f.elements.namedItem('entryBasis'),pattern=f.elements.namedItem('pattern'),button=v=>document.querySelector('[data-pattern="'+v+'"]'),basisButton=v=>document.querySelector('[data-field=entryBasis] button[aria-label="'+v+'"]');if(pattern.value==='Anticipatory 2B')button('Anticipatory 2B').click();button('Anticipatory 2B').click();const anticipatory=basis.value==='Anticipatory entry'&&basisButton('Anticipatory entry').getAttribute('aria-pressed')==='true';button('Confirmed 2B').click();const confirmed=basis.value==='Qualified retest'&&basisButton('Qualified retest').getAttribute('aria-pressed')==='true';button('Confirmed 2B').click();const cleared=basis.value==='';return {anticipatory,confirmed,cleared};})()`);assert.deepEqual(setup,{anticipatory:true,confirmed:true,cleared:true},'2B setup buttons at '+width);
 }
 assert.equal(await evaluate('document.body.innerText.includes("Trade Lab could not initialize")'),false);
 // Exercise the real view with an isolated, in-memory authenticated bridge
 // substitute. No production network, account records or tokens are used.
 for(const width of [1280,390,320,820]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width!==1280});
  await send('Emulation.setTouchEmulationEnabled',{enabled:width!==1280,maxTouchPoints:1});
  const result=await evaluate(String.raw`(async()=>{
   const original=window.DKRiskBridge,fields={instrument:'0DTE',account:'IBKR 0DTE',direction:'Short',tradePlanSymbol:'SPX',plannedStrike:'7050.25',plannedEntry:'7051.25',plannedPremiumEntry:'1.40',tradeQuantity:'2',stressedStopPct:'40',lottoMode:'false'};
   const date=original.etParts().day,raw=original.makeConfirmedEntry({recordId:'browser-fixture',accountKey:fields.account,fields,actual:{confirmed:true,ticker:'SPXW',optionType:'Put',strike:7050.25,price:1.4,qty:2,time:original.etParts().time}});
   const record={id:raw.recordId,status:'live',calendarDate:date,fields,riskDeskEntry:raw,notes:[]};
   const box=document.createElement('div');document.body.append(box);
   let archived=false,returned=0,verified=false,confirmValue=null,confirmCount=0,receiptStatus='accepted',corrected=0,amendment=null,details={...fields,maxLossUsd:'50'},detailConflict=false,sourceProtected=false,ledgerRevision=9,receiptOffline=false,failUndo=false,archiveFails=false;
   const setReceiptStatus=status=>{receiptStatus=status;ledgerRevision++;};
   const receipt=()=>({status:receiptStatus,positionId:'fixture',entryRevisionId:null,ledgerRevision,returnEligible:!verified,...(receiptStatus==='returned'?{returnId:'return-fixture'}:{})});
   let exhausted=false,reviewing=false,planningPreview=false,extraCap=0;const risk=()=>({version:1,currency:'CAD',sessionDateET:date,riskDateET:date,planningPreview,generatedAtMs:Date.now(),sourceRevision:ledgerRevision,remainingCad:exhausted?0:reviewing?131.40:40+extraCap,spendableCad:exhausted||reviewing||planningPreview?0:40+extraCap,perTradeCapCad:60,fxCadPerUsd:1.4,estimatedBuyFeeUsd:1,estimatedSellFeeUsd:1,roundStepCad:0,reserveMode:'stress',locked:false,unresolvedReceipts:reviewing?1:0,syncStatus:reviewing?'review':'confirmed',contractMultiplier:100,accountName:'Fixture',allocationCad:reviewing?200:120+extraCap,realizedLossCad:20,reservedRiskCad:60,exceededCad:exhausted?25:0});
   const cloud=window.DKTradeLabCloud,oldSync=cloud.syncRiskDeskRecord,oldReady=cloud.riskSessionReady;
   const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
   const same=(a,b)=>Math.abs(a-b)<=1;
   const fullRows=form=>{const outer=form.getBoundingClientRect(),action=form.querySelector('[data-actual-fill-actions]'),grid=form.querySelector('[data-actual-fill-fields]');if(!action||!grid||form.lastElementChild!==action)throw Error('Missing separate full-width bottom action and input grid');for(const row of form.children){const r=row.getBoundingClientRect();if(r.height>0&&(!same(r.left,outer.left)||!same(r.right,outer.right)))throw Error('Half-width actual-fill row: '+row.textContent.slice(0,100)+' / '+r.width+' vs '+outer.width);}const slider=form.querySelector('[data-swipe-confirm]');if(slider){const r=slider.getBoundingClientRect();if(!same(r.left,outer.left)||!same(r.right,outer.right))throw Error('Slider must span whole dialog content, not just its own parent');}if(form.scrollWidth>form.clientWidth+1)throw Error('Confirmation overflows horizontally');};
   const swipe=(form,kind='full')=>{fullRows(form);const thumb=form.querySelector('[data-swipe-thumb]'),track=thumb.parentElement,fill=track.querySelector('[data-swipe-fill]'),tr=track.getBoundingClientRect(),hr=thumb.getBoundingClientRect(),cs=getComputedStyle(track),hs=getComputedStyle(thumb),fs=getComputedStyle(fill),left=tr.left+track.clientLeft,right=left+track.clientWidth,top=tr.top+track.clientTop,bottom=top+track.clientHeight,x=hr.left+10,send=(type,dx)=>thumb.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:9,pointerType:'touch',isPrimary:true,button:0,clientX:x+dx}));send('pointerdown',0);const initial=thumb.getBoundingClientRect();if(!same(initial.left,left)||!same(initial.top,top)||!same(initial.bottom,bottom)||hs.paddingLeft!=='0px'||hs.paddingTop!=='0px'||hs.borderRadius!=='0px'||hs.backgroundColor!==fs.backgroundColor||hs.backgroundColor!==cs.borderTopColor)throw Error('Swipe handle must be flush with track and match fill color');send('pointermove',track.clientWidth/3);if(parseFloat(fill.style.width)<=0||!same(fill.getBoundingClientRect().right,thumb.getBoundingClientRect().right))throw Error('Missing seamless purple progress');if(kind==='short')send('pointerup',5);else{send('pointermove',track.clientWidth);if(!same(thumb.getBoundingClientRect().right,right)||!same(fill.getBoundingClientRect().right,right)||fill.style.width!=='100%')throw Error('Full travel leaves an unfilled sliver');send(kind==='cancel'?'pointercancel':kind==='lost'?'lostpointercapture':'pointerup',track.clientWidth);}return {thumb,track,fill};};
   const confirmControl=form=>{const thumb=form.querySelector('[data-swipe-thumb]');if(!thumb){form.elements.namedItem('confirmed').checked=true;form.querySelector('button[type=submit]').click();return;}const track=thumb.parentElement;if(form.querySelector('button[type=submit]')||track.querySelector('[data-swipe-label]').textContent!=='Slide to Send to Swing Desk'||Math.abs(track.getBoundingClientRect().width-track.parentElement.getBoundingClientRect().width)>1)throw Error('Mobile requires one full-width swipe, not a submit button');for(const kind of ['short','cancel','lost']){const {fill}=swipe(form,kind);if(form.elements.namedItem('confirmed').checked||track.dataset.swipeComplete||fill.style.width!=='0px'||thumb.style.transform!=='translateX(0px)')throw Error(kind+' swipe must not confirm');}const {fill}=swipe(form);if(!form.elements.namedItem('confirmed').checked||track.dataset.swipeComplete!=='true'||fill.style.width!=='100%'||fill.style.background!=='rgb(21, 128, 61)'||track.style.background!=='rgb(21, 128, 61)'||!thumb.hidden||getComputedStyle(thumb).display!=='none'||track.querySelector('[data-swipe-label]').textContent!=='Actual Execution confirmed✓'||track.querySelector('[data-swipe-label] [data-swipe-success-check]')?.textContent!=='✓'||track.querySelectorAll('[data-swipe-success-check]').length!==1||!thumb.disabled)throw Error('Completed swipe must submit once and display one centered green success row with adjacent check');thumb.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));form.requestSubmit();};
   const settled=()=>new Promise(resolve=>setTimeout(resolve,1150));
   try{
    window.DKRiskBridge={...original,createClient:()=>({call:async(action,data)=>{if(action==='receipts'){if(receiptOffline)throw Error('fixture offline');return {receipts:data.recordIds.map(recordId=>({recordId,receipt:receipt()}))};}if(action==='receipt'){if(receiptOffline)throw Error('fixture offline');return {receipt:receipt()};}if(action==='risk')return risk();if(action==='return'){if(failUndo)throw Error('fixture undo rejected');returned++;setReceiptStatus('returned');return {receipt:{...receipt(),returnEligible:false}};}if(action==='correct'){corrected++;setReceiptStatus('accepted');return {status:'accepted',receipt:{...receipt(),entryRevisionId:amendment.id}};}throw Error('unexpected call '+action);}})};
    cloud.syncRiskDeskRecord=async()=>{};cloud.riskSessionReady=()=>true;
    const v=window.DKRiskBridgeView.mount({enabled:()=>true,owner:()=>'fixture',account:()=>fields.account,instrument:()=>'0DTE',records:()=>[record],imports:()=>[],archived:()=>archived,wasArchived:()=>archived,archive:()=>{if(archiveFails)return false;archived=true;return true;},currentDetails:()=>details,detailConflict:()=>detailConflict,executionProtected:()=>sourceProtected,newRevisionId:()=> 'edited-fixture',saveCorrection:(id,n)=>{amendment=n;record.notes.push(n);return record;},statusBox:box});
    await v.readReceipt(record);await v.refresh(true);
    const banner=box.textContent.includes('DAILY RISK LEFT')&&box.textContent.includes('$40.00');setReceiptStatus('pending');await v.readReceipt(record);await v.refresh(true);const immediateReported=box.textContent.includes('DESK REPORTED RISK LEFT')&&box.textContent.includes('$40.00')&&!!box.querySelector('[data-risk-awaiting-receipt]')&&v.pending(fields.account);setReceiptStatus('accepted');await v.readReceipt(record);
    exhausted=true;await v.refresh(true);const zero=box.textContent.includes('0%')&&box.textContent.includes('$0.00')&&box.querySelector('[data-risk-exceeded]')?.style.textAlign==='center';exhausted=false;await v.refresh(true);reviewing=true;await v.refresh(true);const blockedRisk=box.textContent.includes('$131.40')&&box.textContent.includes('RISK BLOCKED')&&!!box.querySelector('[data-risk-blocked]')&&!box.textContent.includes('Exhausted');reviewing=false;await v.refresh(true);
    planningPreview=true;ledgerRevision++;await v.refresh(true);await tick();const previewShown=box.textContent.includes('NEXT SESSION RISK PREVIEW')&&box.textContent.includes('$40.00')&&!!box.querySelector('[data-risk-planning-preview]')&&!box.textContent.includes('RISK BLOCKED');extraCap=30;ledgerRevision++;await v.refresh(true);await tick();if(!box.textContent.includes('$150.00')||!box.textContent.includes('$70.00'))throw Error('Updated max/remaining not painted after Desk settings change');extraCap=0;planningPreview=false;ledgerRevision++;await v.refresh(true);await tick();
    const planHost=document.createElement('div');document.body.append(planHost);
    let deskBudget={...risk(),remainingCad:131.40,spendableCad:131.40,perTradeCapCad:131.40,fxCadPerUsd:1.4257};
    const planUI=window.DKTradePlan.install(planHost,{direction:()=> 'Long',instrument:()=> '0DTE',account:()=>fields.account,useLinkedRisk:()=>true,linkedRisk:()=>deskBudget});
    const initial={tradePlanSymbol:'SPX',plannedStrike:'7875',plannedEntry:'7875.80',plannedPremiumEntry:'2.30',plannedLossPct:'25',stressLossMultiple:'2',stressedStopPct:'50',maxLossUsd:'900'};
    const qty=planHost.querySelector('[name="tradeQuantity"]'),loss=planHost.querySelector('[name="maxLossUsd"]'),deskNote=planHost.querySelector('[data-desk-quantity]');
    const set=(node,v)=>{node.value=v;node.dispatchEvent(new Event('change',{bubbles:true}));planUI.paint();};
    planUI.load(initial,{usePreference:false});
    if(planUI.capture().plannedStrike!=='7875'||original.confirmationDefaults(planUI.capture()).strike!=='7875.00'||!(planHost.querySelector('[name="plannedStrike"]').compareDocumentPosition(planHost.querySelector('[name="plannedEntry"]'))&Node.DOCUMENT_POSITION_FOLLOWING))throw Error('Separate strike and underlying');
    const planCorrect=planHost.querySelectorAll('[name="tradeQuantity"]').length===1&&!planHost.querySelector('[data-recommended-qty]')&&qty.value==='7'&&planHost.querySelector('[data-option-exposure]').textContent.includes('$805.00')&&planHost.querySelector('[data-extra-qty]').textContent.includes('$20.00')&&deskNote.textContent.includes('Exceeds Swing Desk risk budget')&&deskNote.textContent.includes('CAD $')&&!deskNote.textContent.includes('quantity unchanged')&&planHost.querySelector('[data-option-exposure]').tagName==='OUTPUT'&&qty.parentElement.contains(planHost.querySelector('[data-extra-qty]'))&&planUI.capture().plannedTradeQuantity===7&&planUI.capture().tradeQuantity==='';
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
    set(qty,'8');const stress=planHost.querySelector('[name="stressedStopPct"]'),planned=planHost.querySelector('[name="plannedLossPct"]'),multiple=planHost.querySelector('[name="stressLossMultiple"]');
    const planMobile=window.DKTradePlan.isMobileDevice();const separateInputs=stress.readOnly&&!stress.dataset.priceWheel&&planned.readOnly===planMobile&&!!planned.dataset.priceWheel===planMobile&&multiple.readOnly===planMobile&&!!multiple.dataset.priceWheel===planMobile&&stress.value==='50';
    multiple.click();const multiWheel=[...document.querySelectorAll('dialog.dk-price-wheel-sheet')].find(d=>d.open);const multiDigit=multiWheel?.querySelector('.dk-price-wheels .dk-price-digit');multiDigit?.dispatchEvent(new WheelEvent('wheel',{deltaY:1,bubbles:true,cancelable:true}));multiWheel?.dispatchEvent(new Event('cancel',{cancelable:true}));if(!planMobile)set(multiple,'3.00');const multiplierWheel=multiple.value==='3.00'&&stress.value==='75'&&qty.value==='3';
    set(multiple,'2');set(planned,'37.5');const stressRecalc=stress.value==='75'&&qty.value==='3'&&planUI.capture().plannedTradeQuantity===3&&original.confirmationDefaults({...fields,...planUI.capture()}).qty===3;
    const captured=planUI.capture();planUI.load(captured);const savedStop=planned.value==='37.5'&&multiple.value==='2'&&stress.value==='75';
    set(qty,'5');set(planHost.querySelector('[name="plannedPremiumEntry"]'),'2.50');const premiumRecalc=qty.value==='2';
    set(qty,'5');planHost.querySelector('[data-lotto-toggle]').click();const lottoRecalc=qty.value==='2'&&planUI.capture().tradeQuantity==='';
    set(qty,'5');planHost.querySelector('[data-lotto-toggle]').click();const lottoOffRecalc=qty.value==='2'&&planUI.capture().tradeQuantity==='';
    const historicalHost=document.createElement('div');document.body.append(historicalHost);const historical=window.DKTradePlan.install(historicalHost,{direction:()=> 'Long',instrument:()=> '0DTE',autoOnSizingEdit:()=>false});historical.load({...initial,tradeQuantity:'6'});const hl=historicalHost.querySelector('[name="maxLossUsd"]');hl.value='400';hl.dispatchEvent(new Event('change',{bubbles:true}));const historicalRetained=historical.capture().plannedTradeQuantity===6;historicalHost.remove();
    planUI.load({...initial,plannedPremiumEntry:'2.00',maxLossUsd:'500'},{usePreference:false});qty.click();const qtyWheel=[...document.querySelectorAll('dialog.dk-price-wheel-sheet')].find(d=>d.open);const threeDigits=qty.readOnly&&qtyWheel?.querySelectorAll('.dk-price-digit').length===3;const wheelDigit=qtyWheel?.querySelector('.dk-price-wheels .dk-price-digit:last-child');wheelDigit?.dispatchEvent(new WheelEvent('wheel',{deltaY:1,bubbles:true,cancelable:true}));qtyWheel?.dispatchEvent(new Event('cancel',{cancelable:true}));if(!planMobile)set(qty,'6');const wheelQty=(planMobile?threeDigits:!qty.readOnly)&&qty.value==='6'&&planUI.capture().plannedTradeQuantity===6;
    planUI.load({plannedPremiumEntry:'2.00',stressedStopPct:'50',maxLossUsd:'500'});const legacyPreserved=stress.value==='50'&&planned.value===''&&!Object.hasOwn(planUI.capture(),'plannedLossPct')&&qty.value==='5';
    set(loss,'400');const legacyBudgetEdit=stress.value==='50'&&qty.value==='4'&&!Object.hasOwn(planUI.capture(),'plannedLossPct');
    planUI.load({plannedPremiumEntry:'2.00',maxLossUsd:'500'});const defaultMultiple=multiple.value==='2'&&planned.value===''&&stress.value===''&&qty.value==='';
    planned.click();const stopWheel=[...document.querySelectorAll('dialog.dk-price-wheel-sheet')].find(d=>d.open);stopWheel?.querySelector('[data-wheel-keyboard]')?.click();const stopManual=stopWheel?.querySelector('.dk-price-wheel-manual');if(stopManual){stopManual.value='20';stopManual.dispatchEvent(new Event('input',{bubbles:true}));}
    stopWheel?.dispatchEvent(new Event('cancel',{cancelable:true}));if(!planMobile)set(planned,'20');const stopWheelSaved=planned.value==='20'&&stress.value==='40'&&qty.value==='6';
    // The plan price wheel uses chart geometry, not the QQQ option strike.
    for(const [ticker,expected] of [['QQQ',5],['SPX',4]]){planUI.load({tradePlanSymbol:ticker,plannedEntry:''},{usePreference:false});const entry=planHost.querySelector('[name="plannedEntry"]');if(!planMobile){if(entry.readOnly||entry.dataset.priceWheel)throw Error('Desktop entry unexpectedly opens wheel');continue;}entry.click();const dial=[...document.querySelectorAll('dialog.dk-price-wheel-sheet')].find(d=>d.open);if(dial?.querySelectorAll('[aria-label^="Integer digit"]').length!==expected)throw Error(ticker+' plan price width');if(ticker==='QQQ'&&!dial.querySelector('[aria-label="Decimal tick"]'))throw Error('NQ tick wheel missing');dial.dispatchEvent(new Event('cancel',{cancelable:true}));}
    const singleQuantity={legacyPreserved,legacyBudgetEdit,defaultMultiple,stopWheelSaved,separateInputs,multiplierWheel,savedStop,wheelQty,defaultFive,zeroUnchanged,lockedUnchanged,offlineUnchanged,manual,manualRetained,manualReload,riskEditResets,sameRiskRetains,autoReset,autoRecalc,typingClear,typingOverride,resetAgain,stressRecalc,premiumRecalc,lottoRecalc,lottoOffRecalc,historicalRetained};
    planHost.remove();
    v.confirm({...fields,plannedLossPct:'20',stressLossMultiple:'2.5',maxLossUsd:'900'},()=>{throw Error('Unexpected submit');});
    const stopDialog=document.getElementById('dkActualFillDialog'),stopForm=stopDialog.querySelector('form'),stopSummary=stopForm.querySelector('[data-planned-risk-summary]');
    const stressReadout=stopForm.querySelector('[data-actual-fill-stress]');const stopBefore=stopSummary.textContent.includes('Planned Loss 20%')&&stopSummary.textContent.includes('$56.00')&&stressReadout.textContent==='Stress Loss 50% · $140.00 USD'&&stopSummary.nextElementSibling===stressReadout&&Number(getComputedStyle(stressReadout).fontWeight)>Number(getComputedStyle(stopSummary).fontWeight);
    stopForm.elements.namedItem('qty').value='3';stopForm.elements.namedItem('qty').dispatchEvent(new Event('change',{bubbles:true}));
    const separateConfirmation=stopBefore&&stopSummary.textContent.includes('Planned Loss 20%')&&stopSummary.textContent.includes('$84.00')&&stressReadout.textContent==='Stress Loss 50% · $210.00 USD';stopForm.elements.namedItem('qty').value='1.5';stopForm.elements.namedItem('qty').dispatchEvent(new Event('input',{bubbles:true}));if(stressReadout.textContent!=='Stress Loss 50% · — USD')throw Error('Invalid quantity must not display calculated stress USD');stopDialog.close();
    v.confirm({...fields,maxLossUsd:'50'},a=>{confirmCount++;confirmValue=a;return true;});
    const dialog=document.getElementById('dkActualFillDialog'),f=dialog.querySelector('form'),rect=dialog.getBoundingClientRect(),checkbox=f.elements.namedItem('confirmed');
    const defaults=document.activeElement===f.querySelector('h2')&&!!f.querySelector('[data-swipe-confirm]')===window.DKTradePlan.isMobileDevice()&&f.elements.namedItem('strike').value==='7050.25'&&f.elements.namedItem('qty').value==='2'&&f.elements.namedItem('price').value==='1.4'&&!f.elements.namedItem('lotto')&&rect.width<=innerWidth;
    fullRows(f);if(f.querySelector('[data-actual-fill-stress]').textContent!=='Stress Loss 40% · $112.00 USD')throw Error('Stress summary should be concise');f.requestSubmit();const blocked=!confirmValue&&dialog.open;confirmControl(f);
    if(f.querySelector('[data-swipe-thumb]')){
     const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
     if(!dialog.open||!reduced&&!dialog.getAnimations().some(a=>a.effect?.getTiming().duration===1000))throw Error('Missing one-second success fade');
     await new Promise(resolve=>setTimeout(resolve,350));if(!dialog.open)throw Error('Success closed too early');
     if(!reduced){await new Promise(resolve=>setTimeout(resolve,500));if(!dialog.open||Number(getComputedStyle(dialog).opacity)>=.99)throw Error('Dialog did not fade');}
    }
    await settled();
    const confirmed=confirmCount===1&&confirmValue?.confirmed===true&&confirmValue?.lotto===false&&!dialog.open;
    let failedAttempts=0;v.confirm(fields,()=>{failedAttempts++;throw Error('fixture rejected');});
    const ff=dialog.querySelector('form'),mobile=!!ff.querySelector('[data-swipe-thumb]'),ticker=ff.elements.namedItem('ticker'),originalTicker=ticker.value;
    ticker.value='';if(mobile)swipe(ff);else{ff.elements.namedItem('confirmed').checked=true;ff.requestSubmit();}
    if(failedAttempts||!dialog.open)throw Error('Invalid form submitted');
    ticker.value=originalTicker;if(mobile)swipe(ff);else ff.requestSubmit();
    const rejected=failedAttempts===1&&dialog.open&&dialog.textContent.includes('fixture rejected')&&(!mobile||(!ff.elements.namedItem('confirmed').checked&&!ff.querySelector('[data-swipe-confirm]').dataset.swipeComplete&&ff.querySelector('[data-swipe-fill]').style.width==='0px'));
    if(!rejected)throw Error('Rejected submission must remain open without success state');fullRows(ff);
    dialog.querySelector('[data-confirm-close]').click();await tick();
    const riskFields={...fields,maxLossUsd:'50'};let invalidSaves=0;v.confirm(riskFields,actual=>{const entry=original.makeConfirmedEntry({recordId:'invalid-qty-layout',accountKey:riskFields.account,fields:riskFields,actual});invalidSaves++;return !!entry;});
    const ef=dialog.querySelector('form'),eq=ef.elements.namedItem('qty');eq.value='1.5';eq.dispatchEvent(new Event('change',{bubbles:true}));
    if(!ef.querySelector('[data-planned-risk-summary]').textContent.includes('Confirm actual premium and whole contract quantity'))throw Error('Missing planned-risk validation fixture');fullRows(ef);
    if(mobile)swipe(ef);else{ef.elements.namedItem('confirmed').checked=true;ef.requestSubmit();}
    if(invalidSaves||!dialog.open||ef.querySelector('[data-actual-fill-error]').hidden||!ef.querySelector('[data-actual-fill-error]').textContent.includes('Enter the actual contract, quantity, premium'))throw Error('Invalid quantity must show actual execution error without submitting');fullRows(ef);
    if(ef.querySelector('[data-swipe-confirm]')&&ef.querySelector('[data-swipe-confirm]').getBoundingClientRect().top<ef.querySelector('[data-actual-fill-error]').getBoundingClientRect().bottom-1)throw Error('Slider must follow execution error on its own row');
    dialog.querySelector('[data-confirm-close]').click();await tick();
    v.confirm(fields,()=>{failedAttempts++;return true;});
    for(const type of ['pointerdown','pointerup'])dialog.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,isPrimary:true,clientX:-1,clientY:-1}));
    dialog.dispatchEvent(new MouseEvent('click',{bubbles:true,button:0,clientX:-1,clientY:-1}));await tick();
    if(dialog.open||failedAttempts!==1)throw Error('Backdrop dismissal submitted or did not close');
    if(mobile){
     let quickCount=0;
     for(const dismiss of ['x','backdrop']){
      v.confirm(fields,()=>{quickCount++;return true;});const current=dialog.querySelector('form');swipe(current);
      if(!dialog.open)throw Error('Success closed before manual dismissal');
      if(dismiss==='x')dialog.querySelector('[data-confirm-close]').click();
      else{for(const type of ['pointerdown','pointerup'])dialog.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,isPrimary:true,clientX:-1,clientY:-1}));dialog.dispatchEvent(new MouseEvent('click',{bubbles:true,button:0,clientX:-1,clientY:-1}));}
      if(dialog.open)throw Error('Success '+dismiss+' did not dismiss immediately');await tick();
     }
     v.confirm(fields,()=>{quickCount++;return true;});await settled();
     if(!dialog.open||quickCount!==2||Number(getComputedStyle(dialog).opacity)!==1)throw Error('Prior success timer or fade affected reopened confirmation');
     dialog.querySelector('[data-confirm-close]').click();await tick();
    }
    await v.archiveRecord(record);
    let d=document.getElementById('dkRiskArchiveDialog');const buttons=()=>[...d.querySelectorAll('button')];
    const eligible=buttons().length===2&&!buttons()[0].disabled&&buttons()[0].textContent==='Archive & undo Desk submission'&&buttons()[1].textContent==='Cancel'&&!d.textContent.includes('Archive journal only');
    buttons()[1].click();await tick();const archiveCancel=!archived&&returned===0;
    verified=true;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');
    const protectedFill=buttons().length===2&&buttons()[0].disabled;await buttons()[0].onclick();buttons()[1].click();await tick();if(archived||returned)throw Error('Verified execution changed');
    verified=false;sourceProtected=true;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');const localProtected=buttons()[0].disabled;await buttons()[0].onclick();buttons()[1].click();await tick();sourceProtected=false;
    setReceiptStatus('closed');await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');const closedBlocked=buttons()[0].disabled;await buttons()[0].onclick();buttons()[1].click();await tick();setReceiptStatus('accepted');
    receiptOffline=true;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');const offlineBlocked=buttons()[0].disabled&&!d.textContent.includes('Archive journal only');await buttons()[0].onclick();buttons()[1].click();await tick();receiptOffline=false;
    failUndo=true;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');await buttons()[0].onclick();await tick();const rejectedSafe=!archived&&returned===0&&d.open;buttons()[1].click();await tick();failUndo=false;
    if(archived||returned)throw Error('Blocked archive modified state');
    archiveFails=true;await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');await buttons()[0].onclick();await tick();const retryArchive=d.open&&returned===1&&!archived&&buttons()[0].textContent==='Archive returned journal';
    archiveFails=false;await buttons()[0].onclick();await tick();const acknowledged=archived&&returned===1&&!document.getElementById('dkRiskArchiveDialog');
    archived=false;setReceiptStatus('accepted');await v.readReceipt(record);const retryCard=document.createElement('div'),retryActions=document.createElement('div');retryCard.append(retryActions);document.body.append(retryCard);v.attachRecord(retryCard,retryActions,record);const retry=retryActions.querySelector('[data-risk-retry]');const acceptedDisabled=retry.disabled&&retry.textContent==='Submitted to Swing Desk';
    setReceiptStatus('returned');await v.refresh(true);await tick();const returnedEnabled=!retry.disabled&&retry.textContent==='Resubmit to Swing Desk';retryCard.remove();await v.archiveRecord(record);d=document.getElementById('dkRiskArchiveDialog');const returnedLabel=buttons().length===2&&buttons()[0].textContent==='Archive returned journal'&&!buttons()[0].disabled&&buttons()[1].textContent==='Cancel'&&d.textContent.includes('no additional risk');buttons()[0].click();await tick();const returnedArchive=archived&&returned===1&&!document.getElementById('dkRiskArchiveDialog');archived=false;setReceiptStatus('accepted');await v.promptReturnedAfterSave(record.id);const activeNoPrompt=!dialog.open;
    setReceiptStatus('returned');sourceProtected=true;await v.promptReturnedAfterSave(record.id);const protectedNoPrompt=!dialog.open;sourceProtected=false;
    detailConflict=true;await v.promptReturnedAfterSave(record.id);const conflictNoPrompt=!dialog.open;detailConflict=false;
    await v.promptReturnedAfterSave(record.id,()=>false);const staleNoPrompt=!dialog.open;
    await v.promptReturnedAfterSave(record.id);const prompted=dialog.open&&dialog.textContent.includes('Changes saved · Resubmit to Swing Desk?');
    dialog.querySelector('[data-confirm-close]').click();await tick();const cancelSafe=!dialog.open&&corrected===0&&!amendment;
    await v.promptReturnedAfterSave(record.id);
    const rf=dialog.querySelector('form');rf.elements.namedItem('price').value='1.00';rf.elements.namedItem('qty').value='1';rf.elements.namedItem('price').dispatchEvent(new Event('change',{bubbles:true}));
    const converted=rf.querySelector('[data-planned-risk-summary]').textContent.includes('50%')&&rf.querySelector('[data-planned-risk-summary]').textContent.includes('$100.00');
    confirmControl(rf);await settled();
    const submitted=corrected===1&&amendment?.entry.entry.plannedLossPct===50&&amendment?.entry.entry.stressPct===40&&amendment?.returnId==='return-fixture'&&!dialog.open;
    return {banner,immediateReported,zero,blockedRisk,previewShown,planCorrect,singleQuantity,separateConfirmation,defaults,blocked,confirmed,eligible,archiveCancel,protectedFill,localProtected,closedBlocked,offlineBlocked,rejectedSafe,retryArchive,acknowledged,acceptedDisabled,returnedEnabled,returnedLabel,returnedArchive,activeNoPrompt,protectedNoPrompt,conflictNoPrompt,staleNoPrompt,prompted,cancelSafe,converted,submitted};
   }finally{const fixtureDialog=document.getElementById('dkActualFillDialog');if(fixtureDialog?.open)fixtureDialog.close();await tick();fixtureDialog?.remove();window.DKRiskBridge=original;cloud.syncRiskDeskRecord=oldSync;cloud.riskSessionReady=oldReady;box.remove();}
  })()`);
  assert.deepEqual(result,{banner:true,immediateReported:true,zero:true,blockedRisk:true,previewShown:true,planCorrect:true,singleQuantity:{legacyPreserved:true,legacyBudgetEdit:true,defaultMultiple:true,stopWheelSaved:true,separateInputs:true,multiplierWheel:true,savedStop:true,wheelQty:true,defaultFive:true,zeroUnchanged:true,lockedUnchanged:true,offlineUnchanged:true,manual:true,manualRetained:true,manualReload:true,riskEditResets:true,sameRiskRetains:true,autoReset:true,autoRecalc:true,typingClear:true,typingOverride:true,resetAgain:true,stressRecalc:true,premiumRecalc:true,lottoRecalc:true,lottoOffRecalc:true,historicalRetained:true},separateConfirmation:true,defaults:true,blocked:true,confirmed:true,eligible:true,archiveCancel:true,protectedFill:true,localProtected:true,closedBlocked:true,offlineBlocked:true,rejectedSafe:true,retryArchive:true,acknowledged:true,acceptedDisabled:true,returnedEnabled:true,returnedLabel:true,returnedArchive:true,activeNoPrompt:true,protectedNoPrompt:true,conflictNoPrompt:true,staleNoPrompt:true,prompted:true,cancelSafe:true,converted:true,submitted:true},'actual linked archive confirmation at '+width);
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
   set('instrument','0DTE');set('direction','Long');set('plannedStrike','7875');set('plannedEntry','7875.80');set('plannedPremiumEntry','2.30');set('plannedLossPct','25');set('stressLossMultiple','2');set('maxLossUsd','500');set('tradeQuantity','1');
   const optionsButton=document.querySelector('#dkCaptureCard button[aria-label="0DTE/1DTE"]');
   if(optionsButton?.lastElementChild.textContent!=='0DTE/1DTE'||optionsButton.getAttribute('aria-pressed')!=='true'||f.elements.namedItem('instrument').value!=='0DTE'||document.querySelector('#dkCaptureCard [data-entry-caption]').textContent!=='Planned entry (underlying)')throw Error('Order Entry instrument label and stored value');
   const t=document.getElementById('dkRetroTime');t.value=time;t.dispatchEvent(new Event('change',{bubbles:true}));
   const loss=f.elements.namedItem('maxLossUsd');if(loss.readOnly){loss.click();
   const wheel=document.getElementById('dkPriceWheelTitle').closest('dialog');
   wheel.querySelector('[data-wheel-keyboard]').click();
   const manual=wheel.querySelector('.dk-price-wheel-manual');manual.value='900';manual.dispatchEvent(new Event('input',{bubbles:true}));
   for(const type of ['pointerdown','pointerup'])wheel.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,isPrimary:true,clientX:-1,clientY:-1}));
   wheel.dispatchEvent(new MouseEvent('click',{bubbles:true,button:0,clientX:-1,clientY:-1}));
   }else set('maxLossUsd','900');
   const memoryKey=window.DKTradePlan.maxLossMemoryKey(localStorage.getItem('dk-trade-lab-owner-v1'),f.elements.namedItem('account').value);
   const wheelSaved=!document.querySelector('dialog.dk-price-wheel-sheet[open]')&&loss.value==='900'&&JSON.parse(localStorage.getItem(memoryKey)).price==='900'&&f.elements.namedItem('tradeQuantity').value==='7';
   const mode=document.getElementById('dkSubmit').textContent==='Submit past trade'&&document.getElementById('dkEntryTimeHint').textContent.includes('submits actual fill');
   document.getElementById('dkSubmit').click();
   const d=document.getElementById('dkActualFillDialog'),actual=d.querySelector('form');
   const defaults=actual.elements.namedItem('time').value===time.slice(11)&&actual.elements.namedItem('time').readOnly&&d.textContent.includes(time.slice(0,10))&&actual.elements.namedItem('qty').value==='7';
   const slideThumb=actual.querySelector('[data-swipe-thumb]');if(slideThumb)slideThumb.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));else{actual.elements.namedItem('confirmed').checked=true;actual.querySelector('button[type=submit]').click();}
   await new Promise(r=>setTimeout(r,1150));
   const saved=H.parse(localStorage.getItem('dk-trade-lab-v1-compact-v1')||localStorage.getItem('dk-trade-lab-v1'));
   const records=saved.records.filter(x=>x.riskDeskEntry?.entry?.strike===7875&&Number(x.fields.plannedEntry)===7875.8&&Number(x.fields.plannedStrike)===7875);
   const record=records[0],e=record?.riskDeskEntry?.entry;
   return {mode,defaults,wheelSaved,rememberedAfterSubmit:loss.value==='900',saved:records.length===1&&record.retrospective===true&&record.reportedEntryAt===C.fromET(time)&&record.calendarDate===time.slice(0,10)&&e.date===time.slice(0,10)&&e.expiry===e.date&&e.time===time.slice(11)&&e.qty===7&&e.plannedLossPct===25&&e.stressPct===50&&record.fields.plannedLossPct==='25'&&record.fields.stressLossMultiple==='2',routed:calls.includes(record?.id)};
  }finally{cloud.syncRiskDeskRecord=old;}
 })()`);
 assert.deepEqual(delayed,{mode:true,defaults:true,wheelSaved:true,rememberedAfterSubmit:true,saved:true,routed:true},'retrospective 0DTE submits actual confirmed fill');
 // Clear the draft and reload the app with the same normal account preference.
 await evaluate('document.getElementById("dkClear").click()');
 assert.equal(await evaluate('document.getElementById("dkForm").elements.namedItem("maxLossUsd").value'), '900');
 await evaluate('window.__oldDocumentForReload=true');
 await send('Page.reload',{ignoreCache:true});
 await until('!window.__oldDocumentForReload && window.__marketStateLayoutReady === true');
 await evaluate("document.querySelector('.startup-skip')?.click()");
 await until("!document.getElementById('marketStateStartup')");
 assert.equal(await evaluate('document.getElementById("dkForm").elements.namedItem("maxLossUsd").value'), '900');
 // Exercise each static heading, independent height and the real journal revision path.
 await send('Emulation.setDeviceMetricsOverride',{width:1194,height:834,mobile:true,deviceScaleFactor:1});
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
 const studioDay=day=>evaluate(`(()=>{const d=document.getElementById('dkJournalDay');d.value='${day}';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 const reflections=()=>evaluate("[...document.querySelectorAll('[data-dk-reflection]')].map(f=>f.value)");
 const heights=()=>evaluate("[...document.querySelectorAll('[data-dk-reflection]')].map(f=>f.offsetHeight)");
 await evaluate("document.querySelector('[data-dk-tab=dailyJournal]').click()");
 await studioDay('2026-12-09');await wait(160);
 // Reference header: shared title and three equal tabs, real ET date controls,
 // right-aligned undo/redo, and a stacked but unclipped phone layout.
 const headerState=()=>evaluate(`(()=>{const header=document.querySelector('.dk-studio-header'),top=header.querySelector('.dk-studio-top'),intro=header.querySelector('.dk-studio-heading'),nav=header.querySelector('.dk-journal-subnav'),date=header.querySelector('.dk-studio-date'),label=header.querySelector('.dk-studio-date-label'),input=document.getElementById('dkJournalDay'),actions=header.querySelector('.dk-icon-actions'),r=e=>e.getBoundingClientRect(),tabs=[...nav.children],buttons=[...header.querySelectorAll('button')];return {title:intro.querySelector('h1').textContent,subtitle:intro.querySelector('p').textContent,tabs:tabs.map(b=>b.textContent),selected:tabs.find(b=>b.getAttribute('aria-selected')==='true')?.textContent,label:label.textContent,forId:label.htmlFor,inputId:input.id,sideBySide:r(nav).left>=r(intro).right-1,stacked:r(nav).top>=r(intro).bottom-1,dateBelow:r(date).top>=r(top).bottom-1,actionsRight:r(actions).right<=r(date).right&&r(actions).right>=r(date).right-20,fit:buttons.every(b=>r(b).left>=r(header).left-1&&r(b).right<=r(header).right+1),tabSpread:Math.max(...tabs.map(b=>r(b).width))-Math.min(...tabs.map(b=>r(b).width)),dateHidden:date.hidden,headerVisible:r(header).height>0};})()`);
 const wideHeader=await headerState();
 assert.equal(wideHeader.title,'Daily Review Studio');assert.equal(wideHeader.subtitle,'Trade reflection, lessons and daily review');
 assert.deepEqual(wideHeader.tabs,['Daily','All Trades','Performance']);assert.equal(wideHeader.selected,'Daily');
 assert.equal(wideHeader.label,'Review date (ET)');assert.equal(wideHeader.forId,wideHeader.inputId);
 assert.ok(wideHeader.sideBySide&&wideHeader.dateBelow&&wideHeader.actionsRight&&wideHeader.fit&&wideHeader.tabSpread<=1,'Wide Studio header matches the reference layout');
 await evaluate("document.querySelector('[aria-label=\"Previous journal day\"]').click()");
 assert.equal(await evaluate("document.getElementById('dkJournalDay').value"),'2026-12-08');
 await evaluate("document.querySelector('[aria-label=\"Next journal day\"]').click()");
 assert.equal(await evaluate("document.getElementById('dkJournalDay').value"),'2026-12-09');
 await evaluate("document.getElementById('dkJournalToday').click()");
 assert.match(await evaluate("document.getElementById('dkNoteDateStatus').textContent"),/^Today · /);
 await studioDay('2026-12-09');
 for(const view of ['history','performance','daily']){
  await evaluate(`document.querySelector('[data-journal-view=${view}]').click()`);
  const h=await headerState();assert.equal(h.headerVisible,true);assert.equal(h.dateHidden,view!=='daily');
 }
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
 await wait(100);
 const narrowHeader=await headerState();assert.ok(narrowHeader.stacked&&narrowHeader.dateBelow&&narrowHeader.fit&&narrowHeader.actionsRight&&narrowHeader.tabSpread<=1,'Phone header stacks without clipped controls');
 await send('Emulation.setDeviceMetricsOverride',{width:1194,height:834,mobile:true,deviceScaleFactor:1});
 await wait(100);
 assert.deepEqual(await reflections(),['','','','']);
 assert.deepEqual(await evaluate("[...document.querySelectorAll('.dk-reflection:not([hidden]) label')].map(l=>l.textContent)"),['What I did right','What I learned','What to improve']);
 assert.equal(await evaluate("document.querySelectorAll('#dkDailyVoice .dk-voice-button').length"),1);
 const startHeight=await heights();
 const touchHandle=await evaluate("(()=>{const r=document.querySelector('[aria-controls=dkDailyLearned]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
 for(const [type,dy] of [['touchStart',0],['touchMove',48],['touchMove',92],['touchEnd',92]]){
  await send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:touchHandle.x,y:touchHandle.y+dy}]});await wait(55);
 }
 const afterDrag=await heights();
 assert.ok(afterDrag[1]>=startHeight[1]+85,'Touch drag makes the selected field taller');
 assert.equal(afterDrag[0],startHeight[0]);assert.equal(afterDrag[2],startHeight[2]);
 const savedText=['Kept size','Waited for the range','Check the 5m close',''];
 for(let i=0;i<3;i++){
  await evaluate(`document.querySelectorAll('[data-dk-reflection]')[${i}].focus()`);
  await send('Input.insertText',{text:savedText[i]});
  assert.equal(await evaluate("document.querySelector('[data-voice-target]').id===document.activeElement.id"),true);
 }
 await evaluate('document.activeElement.blur()');
 await studioDay('2026-12-08');assert.deepEqual(await reflections(),['','','','']);
 await studioDay('2026-12-09');assert.deepEqual(await reflections(),savedText);
 await evaluate("document.getElementById('dkNoteUndo').click()");assert.deepEqual(await reflections(),[...savedText.slice(0,2),'','']);
 await evaluate("document.getElementById('dkNoteRedo').click()");assert.deepEqual(await reflections(),savedText);
 for(const view of ['history','performance','daily']){
  await evaluate(`document.querySelector('[data-journal-view=${view}]').click()`);
  assert.equal(await evaluate("document.querySelector('.dk-studio-columns').hidden"),view!=='daily');
 }
 assert.deepEqual(await reflections(),savedText);
 await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,mobile:false,deviceScaleFactor:1});
 await wait(150);
 const grip=await evaluate("(()=>{const r=document.querySelector('[aria-controls=dkDailyNote]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
 const onDesktop=await heights();
 await send('Input.dispatchMouseEvent',{type:'mousePressed',...grip,button:'left',buttons:1,clickCount:1});
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:grip.x,y:grip.y+70,button:'left',buttons:1});
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:grip.x,y:grip.y+70,button:'left',buttons:0,clickCount:1});
 assert.ok((await heights())[0]>=onDesktop[0]+65,'Mouse drag resizes first answer');
 assert.deepEqual(await reflections(),savedText);
 // Direct previous-day journal archive with separate time row and a full
 // three-second monotonic broker confirmation (including cancellation).
 await evaluate(`(()=>{document.querySelector('[data-dk-tab="dailyJournal"]').click();const d=document.getElementById('dkJournalDay');d.value='2026-12-10';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 // Journal column controls use the existing isolated fixture records.
 const columnSnapshot=async host=>evaluate(`(()=>{const t=document.querySelector('#${host} table');return t?{names:[...t.querySelectorAll('th')].map(e=>e.dataset.journalColumn),rows:[...t.querySelectorAll('tbody tr')].map(r=>[...r.children].map(e=>e.dataset.journalColumn)),marks:[...t.querySelectorAll('.dk-reconcile-mark')].map(e=>e.getAttribute('aria-label'))}:null;})()`);
 const dailyTable=await columnSnapshot('dkJournalTradeRows');
 assert.deepEqual(dailyTable.names,['Trade','Reconciled','Net P&L','RR','Actions']);
 assert.ok(dailyTable.rows.length>=2);assert.ok(dailyTable.rows.every(r=>JSON.stringify(r)===JSON.stringify(dailyTable.names)));
 assert.ok(dailyTable.marks.includes('Manual · unmatched'));
 assert.ok(dailyTable.marks.includes('Reconciled'));
 assert.equal(await evaluate("[...document.querySelectorAll('#dkJournalTradeRows td[data-journal-column=RR]')].some(e=>e.textContent==='+1.00R'&&e.title.includes('10 pt stop'))"),true,'Daily calculates original stop after execution, with real imported broker row');
 assert.equal(await evaluate("!document.getElementById('dkJournalOtherRecords')&&!document.getElementById('dkJournalOtherRows')"),true,'Daily no longer renders opportunity section');
 assert.ok(dailyTable.marks.every(s=>!['Missed','Not filled','Cancelled'].includes(s)));
 const toggleColumn=async(view,name)=>evaluate(`(()=>{const p=document.getElementById('dkJournalColumns-${view}');if(p.hidden)document.querySelector('[aria-controls="dkJournalColumns-${view}"]').click();const input=[...p.querySelectorAll('input')].find(e=>e.dataset.column===${JSON.stringify(name)});input.click();})()`);
 await toggleColumn('daily','RR');
 assert.equal(await evaluate("[...document.querySelectorAll('#dkJournalTradeRows [data-journal-column=RR]')].every(e=>e.hidden)"),true);
 await evaluate("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
 assert.equal(await evaluate("document.getElementById('dkJournalColumns-daily').hidden"),true);
 await evaluate("document.querySelector('[data-journal-view=history]').click()");
 const historyTable=await columnSnapshot('dkJournalHistoryRows');assert.ok(historyTable.names.includes('Reconciled'));
 assert.equal(historyTable.names[historyTable.names.indexOf('Net P&L')+1],'RR');
 assert.ok(historyTable.rows.every(r=>JSON.stringify(r)===JSON.stringify(historyTable.names)));
 assert.equal(await evaluate("[...document.querySelectorAll('#dkJournalHistoryRows td[data-journal-column=RR]')].some(e=>e.textContent==='+1.00R')"),true,'All Trades calculates the same RR');
 assert.ok(historyTable.marks.every(s=>!['Missed','Not filled','Cancelled'].includes(s)));
 assert.equal(await evaluate("[...document.getElementById('dkJournalStatus').options].every(o=>!['Missed','Not filled','Cancelled'].includes(o.value))"),true,'Only executed statuses in All Trades filters');
 assert.equal(await evaluate("!document.getElementById('dkJournalColumns-history').innerText.includes('Cancelled')"),true);
 // Opportunity notes remain searchable in saved history/Replay, not the execution ledger.
 await evaluate("(()=>{const i=document.getElementById('dkJournalSearch');i.value='opportunity fixture';i.dispatchEvent(new Event('input',{bubbles:true}));})()");
 assert.equal(await evaluate("!document.querySelector('#dkJournalHistoryRows tbody tr')"),true,'Search cannot reintroduce non-executed trades');
 await evaluate("(()=>{const i=document.getElementById('dkJournalSearch');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));})()");
 assert.ok((await columnSnapshot('dkJournalHistoryRows')).rows.length>=2);
 assert.equal(await evaluate("[...document.querySelectorAll('#dkJournalHistoryRows [data-journal-column=RR]')].every(e=>!e.hidden)"),true);
 await toggleColumn('history','Account');
 assert.equal(await evaluate("[...document.querySelectorAll('#dkJournalHistoryRows [data-journal-column=Account]')].every(e=>e.hidden)"),true);
 await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
 assert.equal(await evaluate("document.getElementById('dkJournalColumns-history').hidden"),true);
 assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('dk-journal-visible-columns-v1:daily'))"),['RR']);
 assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('dk-journal-visible-columns-v1:history'))"),['Account']);
 await evaluate("document.querySelector('[data-journal-view=daily]').click()");
 assert.equal(await evaluate("[...document.querySelectorAll('#dkJournalTradeRows [data-journal-column=RR]')].every(e=>e.hidden)"),true);
 // Re-mount controls from persisted preferences, as on a fresh page load.
 assert.deepEqual(await evaluate(`(()=>{const header=document.createElement('div'),host=document.createElement('div'),cell=document.createElement('span');cell.dataset.journalColumn='RR';host.append(cell);const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};const ui=window.DKDailyReview.mountColumns({header,hosts:[host],view:'daily',el});ui.apply();return [cell.hidden,[...header.querySelectorAll('input')].find(e=>e.dataset.column==='RR').checked];})()`),[true,false]);
 await toggleColumn('daily','RR');
 await evaluate("document.querySelector('[data-journal-view=history]').click()");
 await toggleColumn('history','Account');
 await evaluate("document.querySelector('[data-journal-view=daily]').click()");
 // Verify the gear can be opened by an actual narrow-screen touch, with the
 // menu bounded by the visual viewport and the table contained by its card.
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
 for(const [view,host] of [['daily','dkJournalTradeRows'],['history','dkJournalHistoryRows']]){
  await evaluate(`document.querySelector('[data-journal-view=${view}]').click()`);
  await evaluate(`document.querySelector('[aria-controls="dkJournalColumns-${view}"]').scrollIntoView({block:'center',behavior:'instant'})`);
  await wait(180);
  const point=await evaluate(`(()=>{const r=document.querySelector('[aria-controls="dkJournalColumns-${view}"]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await until(`!document.getElementById('dkJournalColumns-${view}').hidden`);
  const fits=await evaluate(`(()=>{const p=document.getElementById('dkJournalColumns-${view}'),r=p.getBoundingClientRect(),w=document.getElementById('${host}').querySelector('.dk-journal-table-scroll').getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&w.width<=innerWidth+1})()`);
  assert.equal(fits,true,'Narrow journal column menu and table fit '+view);
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
 }
 await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,mobile:false,deviceScaleFactor:1});
 await evaluate("document.querySelector('[data-journal-view=daily]').click()");
 await wait(150);
 // Open Replay for the very same day and verify all three hidden records
 // are still selectable. This exercises the actual replay picker, not a copy.
 await evaluate("document.getElementById('dkDailyReplay').click()");
 assert.deepEqual(await evaluate(`(()=>{const opts=[...document.getElementById('dkReplayPick').options];return ['missed','unfilled','cancelled'].map(s=>{const o=opts.find(o=>o.value==='journal-opportunity-fixture-'+s);return !!o&&o.textContent.includes(s==='unfilled'?'not filled':s);});})()`),[true,true,true]);
 await evaluate(`(()=>{document.querySelector('[data-dk-tab="dailyJournal"]').click();const d=document.getElementById('dkJournalDay');d.value='2026-12-10';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 assert.ok((await columnSnapshot('dkJournalTradeRows')).marks.every(s=>!['Missed','Not filled','Cancelled'].includes(s)));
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
 // The live default reflects journal visibility, not original letter aliases.
 await evaluate(`(()=>{document.querySelector('[data-dk-tab="journal"]').click();const time=document.getElementById('dkRetroTime');time.value='2026-12-10T11:00:00';time.dispatchEvent(new Event('change',{bubbles:true}));const day=document.getElementById('dkOrderDay');day.value='2026-12-10';day.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 assert.equal(await evaluate(`document.getElementById('dkTradeLabel').value`),'A','both archived → A');
 const restoreLabel=async letter=>evaluate(`(()=>{const old=window.confirm;window.confirm=()=>true;try{const b=[...document.querySelectorAll('#dkRemoved button')].find(b=>b.getAttribute('aria-label')?.startsWith('Restore '+${JSON.stringify(letter)}+' ·'));if(!b)return false;b.click();return true;}finally{window.confirm=old;}})()`);
 assert.equal(await restoreLabel('B'),true);assert.equal(await evaluate(`document.getElementById('dkTradeLabel').value`),'B','restore B alone → B, not C');
 assert.equal(await restoreLabel('A'),true);assert.equal(await evaluate(`document.getElementById('dkTradeLabel').value`),'C','restore both → C');
 await evaluate(`document.getElementById('dkClear').click()`);
 // Tablet grid/host sizing uses real browser layout with oversized chart child.
 await evaluate(`(()=>{document.querySelector('[data-dk-tab="replay"]').click();const c=document.getElementById('dkChart');c.replaceChildren();for(const slot of ['main','spx','context']){const p=document.createElement('section');p.className='dk-replay-pane';p.dataset.slot=slot;const host=document.createElement('div');host.className='dk-chart-host';const canvas=document.createElement('canvas');canvas.width=1800;canvas.style.width='1800px';host.append(canvas);p.append(host);c.append(p);}})()`);
 for(const [width,height] of [[834,1194],[1194,834],[768,1024],[850,390],[344,880],[390,844]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});await wait(120);
  const bounds=await evaluate(`(()=>{const root=document.getElementById('dkChart'),r=root.getBoundingClientRect(),hosts=[...root.querySelectorAll('.dk-chart-host')];return {count:hosts.length,within:r.left>=-1&&r.right<=innerWidth+1,fit:hosts.every(h=>{const a=h.getBoundingClientRect(),b=h.parentElement.getBoundingClientRect();return a.width>0&&a.right<=b.right+1&&a.left>=b.left-1;})};})()`);
  assert.deepEqual(bounds,{count:3,within:true,fit:true},'Replay viewport '+width+'x'+height);
   const snapping=await evaluate("(()=>{const w=document.getElementById('dkReplayWorkspace'),nav=document.querySelector('.dk-nav'),details=w.nextElementSibling,style=e=>getComputedStyle(e);return {touch:matchMedia('(pointer:coarse)').matches,active:document.documentElement.classList.contains('dk-replay-active'),root:style(document.documentElement).scrollSnapType.replace(/^y$/,'y proximity'),nav:style(nav).scrollSnapAlign,workspace:style(w).scrollSnapAlign,stop:style(w).scrollSnapStop,details:style(details).scrollSnapAlign,toolbar:style(document.getElementById('dkReplaySticky')).position,bottom:style(document.getElementById('dkReplayBottom')).position};})()");
   assert.deepEqual(snapping,{touch:true,active:true,root:'y proximity',nav:'none',workspace:'start',stop:'normal',details:'start',toolbar:'relative',bottom:'relative'},'Restored mobile native snap '+width+'x'+height);
   // Actual root scrolling near the workspace must land at its native snap point.
   await evaluate("(()=>{const w=document.getElementById('dkReplayWorkspace');window.scrollTo({top:Math.max(0,scrollY+w.getBoundingClientRect().top-12),behavior:'instant'});})()");
   await wait(180);
   const landed=await evaluate("(()=>{const w=document.getElementById('dkReplayWorkspace').getBoundingClientRect(),top=document.getElementById('dkReplaySticky').getBoundingClientRect(),bottom=document.getElementById('dkReplayBottom').getBoundingClientRect(),padding=parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||0;return {snapped:Math.abs(w.top-padding)<=2,toolbarVisible:top.top>=-2,bottomVisible:bottom.bottom<=innerHeight+2};})()");
   assert.deepEqual(landed,{snapped:true,toolbarVisible:true,bottomVisible:true},'Mobile snap includes chart and both toolbars '+width+'x'+height);
   assert.equal(await evaluate("(()=>{const b=document.getElementById('msRailToggle').getBoundingClientRect(),bar=document.getElementById('dkReplayBottom').getBoundingClientRect(),nav=document.getElementById('msAppNavigation').getBoundingClientRect();return (innerWidth<=400?bar.bottom<=nav.top+1&&nav.top-bar.bottom<=32&&bar.width>=innerWidth-12:bar.left>=b.right+3&&b.top<bar.bottom&&b.bottom>bar.top)&&Math.abs((bar.left+bar.right)/2-innerWidth/2)<=1})()"),true,'Replay playback centered without overlapping app navigation '+width+'x'+height);
   if(width>=700){
     const centerError=await evaluate("(()=>{const b=document.getElementById('msRailToggle').getBoundingClientRect(),bar=document.getElementById('dkReplayBottom').getBoundingClientRect();return Math.abs((bar.top+bar.bottom-b.top-b.bottom)/2)})()");
     assert.ok(centerError<=1,'Replay control row vertically aligned to shelf '+width+'x'+height);
   }
   await evaluate("window.scrollTo({top:0,behavior:'instant'})");await wait(120);
   assert.equal(await evaluate("(()=>{const b=document.getElementById('msRailToggle').getBoundingClientRect();const n=document.querySelector('.dk-nav'),r=n.getBoundingClientRect();return innerWidth<=400?b.height===0&&getComputedStyle(n).display==='grid'&&Math.abs(r.bottom-innerHeight)<=1:b.top>=0&&b.bottom<=innerHeight&&getComputedStyle(n).display==='none';})()"),true,'Replay menu accessible without a top tab bar');
   await evaluate("document.getElementById('dkReplayWorkspace').nextElementSibling.scrollIntoView({block:'start',behavior:'instant'})");await wait(120);
   assert.equal(await evaluate("(()=>{const d=document.getElementById('dkReplayWorkspace').nextElementSibling.getBoundingClientRect();return d.top>=-2&&d.top<innerHeight;})()"),true,'Mobile can scroll down to Replay data');

 }
  // Mouse desktop retains the independent V26.6 gentle snap below sticky tabs.
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await send('Emulation.setTouchEmulationEnabled',{enabled:false});await wait(120);
  const desktopSnap=await evaluate("(()=>{const css=e=>getComputedStyle(e),w=document.getElementById('dkReplayWorkspace');return {fine:matchMedia('(pointer:fine)').matches,noPointer:matchMedia('(pointer:none)').matches,root:css(document.documentElement).scrollSnapType.replace(/^y$/,'y proximity'),nav:css(document.querySelector('.dk-nav')).position,workspace:css(w).scrollSnapAlign,stop:css(w).scrollSnapStop,details:css(w.nextElementSibling).scrollSnapAlign};})()");
  if(desktopSnap.fine){
   assert.deepEqual(desktopSnap,{fine:true,noPointer:false,root:'y proximity',nav:'fixed',workspace:'start',stop:'normal',details:'none'},'Desktop native snap preserved with overlay navigation');
  }else{
   assert.deepEqual(desktopSnap,{fine:false,noPointer:true,root:'none',nav:'fixed',workspace:'none',stop:'normal',details:'none'},'Headless pointer-none fallback must not activate mobile or desktop snap');
   // Exercise the identical existing desktop CSS in the real DOM when headless Chrome has no fine pointer.
   const desktopEmulated=await evaluate(`(()=>{const styles=[...document.querySelectorAll('style')],rules=styles.flatMap(s=>[...(s.sheet?.cssRules||[])]).filter(r=>r.conditionText?.includes('(pointer: fine)')&&r.cssText.includes('dk-replay-active'));const desktop=rules.find(r=>r.cssText.includes('scroll-snap-type: y !important')||r.cssText.includes('scroll-snap-type: y proximity !important'));if(!desktop)throw Error('Missing desktop snap rule');const override=document.createElement('style');override.textContent=desktop.cssText.replace(/\\(pointer:\\s*fine\\)/g,'(min-width: 0px)');document.head.append(override);try{const css=e=>getComputedStyle(e),w=document.getElementById('dkReplayWorkspace');return {root:css(document.documentElement).scrollSnapType.replace(/^y$/,'y proximity'),nav:css(document.querySelector('.dk-nav')).position,workspace:css(w).scrollSnapAlign,stop:css(w).scrollSnapStop,details:css(w.nextElementSibling).scrollSnapAlign};}finally{override.remove();}})()`);
   assert.deepEqual(desktopEmulated,{root:'y proximity',nav:'fixed',workspace:'start',stop:'normal',details:'none'},'Fine-pointer snap with overlay navigation (media gate simulated)');
  }
  await evaluate("document.querySelector('[data-dk-tab=market]').click()");
  assert.equal(await evaluate("!document.documentElement.classList.contains('dk-replay-active')&&getComputedStyle(document.documentElement).scrollSnapType==='none'"),true,'Snap does not leak to other tabs');
  // Successful non-executed outcomes reuse the real capture confirmations, without Desk submissions.
  for(const width of [1280,390]){
   await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
   assert.equal(await evaluate(String.raw`(async()=>{
    const $=id=>document.getElementById(id),C=window.DKTradeLabCore,H=window.DKTradeLabHistoryStorage,f=$('dkForm'),cloud=window.DKTradeLabCloud;
    const read=()=>H.parse(localStorage.getItem('dk-trade-lab-v1-compact-v1')||localStorage.getItem('dk-trade-lab-v1'));
    const set=(name,v)=>{const e=f.elements.namedItem(name);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));};
    const check=(v,m)=>{if(!v)throw Error('Opportunity confirmation: '+m);},tick=ms=>new Promise(r=>setTimeout(r,ms));
    const old=cloud.syncRiskDeskRecord,calls=[],ids=[];cloud.syncRiskDeskRecord=async id=>{calls.push(id);throw Error('Synthetic offline');};
    try{
     document.querySelector('[data-dk-tab=journal]').click();$('dkClear').click();
     for(const [button,status,title] of [['dkMiss','missed','Missed trade'],['dkUnfilled','unfilled','Not filled'],['dkCancel','cancelled','Cancelled trade']]){
      set('instrument',innerWidth<700?'0DTE':'Futures');set('direction','Long');
      const input=$('dkTradeNoteDraft'),note='Synthetic '+status+' '+innerWidth;
      input.value=note;input.dispatchEvent(new Event('input',{bubbles:true}));$('dkTradeNoteSubmit').click();
      check($('dkTradeNoteFeed').textContent.includes(note)&&!input.value,'note saved before '+status);
      const previous=read().records,known=new Set(previous.map(r=>r.id));
      window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});await tick(50);check(scrollY>0,'scroll fixture');
      $(button).click();
      const all=read().records,newRecords=all.filter(r=>!known.has(r.id)),rec=newRecords[0];
      check(newRecords.length===1&&rec.status===status&&!rec.riskDeskEntry,'exactly one non-execution record '+status+': '+$('dkJStatus').textContent);ids.push(rec.id);
      check(C.tradeNarrationNotes(rec.fields).some(n=>n.text===note&&Number.isFinite(n.at)),'historical timestamped note retained');
      check(previous.every(r=>all.some(x=>x.id===r.id&&x.status===r.status)),'previous records retained');
      const receipt=$('dkCaptureReceipt'),banner=$('dkEditSavedBanner');
      for(const e of [receipt,banner])check(!e.hidden&&e.dataset.tone==='opportunity'&&getComputedStyle(e).borderTopColor==='rgb(251, 191, 36)'&&e.textContent.includes(title),'yellow '+status+' '+e.id);
      check($('dkCaptureReceiptIcon').textContent==='✓'&&$('dkSavedBannerIcon').textContent==='✓','saved, not an error');
      check(!input.value&&!$('dkTradeNoteFeed').textContent.includes(note)&&$('dkTradeNoteFeed').textContent.includes('No submitted notes yet')&&!$('dkTradeNoteStatus').textContent,'active notes reset');
      const next=JSON.parse(localStorage.getItem('dk-trade-lab-v1-draft')||'{}');check(!C.tradeNarrationNotes(next.fields||{}).length&&!next.fields?.tradeNoteDraft,'persisted draft reset');
      await tick(850);const bounds=receipt.getBoundingClientRect(),mid=document.elementFromPoint(bounds.left+bounds.width/2,bounds.top+bounds.height/2);check(!receipt.hidden&&getComputedStyle(receipt).opacity==='1'&&bounds.width>0&&bounds.height>0&&bounds.top>=0&&bounds.bottom<=innerHeight&&bounds.left>=0&&bounds.right<=innerWidth+1&&receipt.contains(mid),'actually visible and unobscured receipt '+status+' '+JSON.stringify({top:bounds.top,bottom:bounds.bottom,width:innerWidth,hit:mid?.id}));check(scrollY<10&&!document.documentElement.classList.contains('dk-replay-active'),'return to Order Entry top: '+JSON.stringify({status,width:innerWidth,y:scrollY,scrollHeight:document.documentElement.scrollHeight,active:document.querySelector('[data-dk-tab][aria-current=true]')?.dataset.dkTab}));
      if(status==='cancelled'){await tick(1350);check(!receipt.hidden&&getComputedStyle(receipt).opacity==='1','receipt remains visible at 2.2s');await tick(1600);check(receipt.hidden&&banner.hidden,'yellow auto-dismiss');}
     }
     check(!calls.some(id=>ids.includes(id)),'no Desk call for missed/unfilled/cancelled');
     return true;
    }finally{cloud.syncRiskDeskRecord=old;}
   })()`),true,'opportunity capture, saved notes, yellow receipt and scroll at '+width);
  }
  // Real notes-only confirmation, recovery checkpoint and visible blocked-submission warning.
  for(const width of [1280,820,390,320]){
   await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
   assert.equal(await evaluate(String.raw`(async()=>{
    const $=id=>document.getElementById(id),C=window.DKTradeLabCore,H=window.DKTradeLabHistoryStorage,f=$('dkForm');
    const check=(v,m)=>{if(!v)throw Error('Notes-only clear: '+m);},set=(n,v)=>{const e=f.elements.namedItem(n);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));};
    const history=H.create(localStorage,null,'dk-trade-lab-v1',window.DKTradeLabCloud?.mergeLocal,()=>localStorage.getItem('dk-trade-lab-owner-v1')),read=()=>history.read(),draft=()=>JSON.parse(localStorage.getItem('dk-trade-lab-v1-draft')||'{}'),input=$('dkTradeNoteDraft'),clear=$('dkTradeNoteClear');
    document.querySelector('[data-dk-tab=journal]').click();$('dkClear').click();
    set('instrument','Futures');set('direction','Long');set('plannedEntry','27010.25');
    const submitted='Synthetic submitted clear '+innerWidth,unfinished='Synthetic unfinished clear '+innerWidth;
    input.value=submitted;input.dispatchEvent(new Event('input',{bubbles:true}));$('dkTradeNoteSubmit').click();
    input.value=unfinished;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('focusout',{bubbles:true}));
    const row=clear.closest('.dk-voice-row'),rect=clear.getBoundingClientRect();check(row&&clear.previousElementSibling?.classList.contains('dk-voice-model')&&rect.width>=44&&rect.height>=44&&rect.left>=0&&rect.right<=innerWidth+1,'Clear immediately after Fast and reachable');
    const before=read(),prior=draft();check(C.tradeNarrationNotes(prior.fields).some(n=>n.text===submitted)&&prior.fields.tradeNoteDraft===unfinished,'saved input fixture');
    $('dkCancel').click();check(read().records.length===before.records.length&&$('dkCaptureReceipt').dataset.tone==='warning'&&!$('dkCaptureReceipt').hidden&&$('dkCaptureReceiptTitle').textContent==='Trade not saved','explicit unsaved-note warning, no fake trade');$('dkCaptureReceipt').querySelector('button').click();
    clear.click();let dialog=$('dkClearTradeNotesDialog');check(dialog?.open&&dialog.classList.contains('dk-modal'),'themed confirmation');$('dkClearTradeNotesNo').click();await new Promise(r=>setTimeout(r,40));check(!dialog.open&&input.value===unfinished&&$('dkTradeNoteFeed').textContent.includes(submitted),'Cancel preserves notes');
    clear.click();dialog=$('dkClearTradeNotesDialog');check(dialog.open,'reopen');$('dkClearTradeNotesYes').click();await new Promise(r=>setTimeout(r,40));
    const after=read(),next=draft();
    check(!dialog.open&&!input.value&&$('dkTradeNoteFeed').textContent.includes('No submitted notes yet')&&!$('dkTradeLegacyNotes').textContent&&!C.tradeNarrationNotes(next.fields||{}).length&&!next.fields?.tradeNoteDraft&&!next.fields?.notes,'active notes only cleared');
    check(f.elements.namedItem('direction').value==='Long'&&f.elements.namedItem('instrument').value==='Futures'&&f.elements.namedItem('plannedEntry').value==='27010.25'&&next.handoffId===prior.handoffId,'setup and capture identity retained');
    check(after.records.length===before.records.length&&before.records.every(r=>after.records.some(x=>x.id===r.id&&JSON.stringify(x)===JSON.stringify(r))),'saved historical records unchanged');
    check(after.captureDrafts.some(x=>x.draftId===prior.handoffId&&C.tradeNarrationNotes(x.draft.fields).some(n=>n.text===submitted)&&x.draft.fields.tradeNoteDraft===unfinished),'recoverable previous draft with all notes');
    $('dkClear').click();return true;
   })()`),true,'notes-only clear and confirmation '+width);
  }
  // Isolated historical state corrections use real saved records, not the live state.
  for(const width of [1280,390,320]){
   await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
   assert.equal(await evaluate(String.raw`(async()=>{
    const $=id=>document.getElementById(id),C=window.DKTradeLabCore,H=window.DKTradeLabHistoryStorage,R=window.DKTradeLabReview,f=$('dkForm'),cloud=window.DKTradeLabCloud;
    const history=H.create(localStorage,null,'dk-trade-lab-v1',cloud?.mergeLocal,()=>localStorage.getItem('dk-trade-lab-owner-v1')),read=()=>history.read();
    const check=(v,m)=>{if(!v)throw Error('Historical state correction: '+m);},set=(n,v)=>{const e=f.elements.namedItem(n);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));};
    document.querySelector('[data-dk-tab=journal]').click();$('dkClear').click();
    const old=cloud.syncRiskDeskRecord,calls=[];cloud.syncRiskDeskRecord=async id=>{calls.push(id);throw Error('Synthetic offline');};
    try{
     for(const kind of ['live','cancelled']){
      const ids=new Set(read().records.map(r=>r.id));set('instrument','Futures');set('direction','Long');
      const note='Historical correction test '+kind+' '+innerWidth,input=$('dkTradeNoteDraft');input.value=note;input.dispatchEvent(new Event('input',{bubbles:true}));$('dkTradeNoteSubmit').click();
      $(kind==='live'?'dkSubmit':'dkCancel').click();
      const r=read().records.find(x=>!ids.has(x.id));check(r&&r.status===kind&&!r.retrospective,'normal submitted record '+kind);
      const liveBefore=JSON.stringify(window.dkMarketStateSnapshot()),before=read().records,thesis=JSON.stringify(R.thesis(r)),draftBefore=localStorage.getItem('dk-trade-lab-v1-draft');
      const button=$('dkRecords').querySelector('[data-edit-market-state="'+r.id+'"]');check(button,'record action');button.click();
      let dialog=$('dkSavedStateDialog');check(dialog?.open&&$('dkSaveHistoricalState').disabled,'seed from stored state; unchanged disabled');
      const opposite=r.marketAtRecord?.state?.htf==='Bullish'?'Bearish':'Bullish',choice=()=>dialog.querySelector('[data-state-field=htf][data-state-value='+opposite+']');
      choice().click();$('dkCancelHistoricalState').click();await new Promise(r=>setTimeout(r,30));check(JSON.stringify(read().records)===JSON.stringify(before),'cancel creates no revision');
      button.click();dialog=$('dkSavedStateDialog');choice().click();
      const bounds=dialog.getBoundingClientRect();check(bounds.left>=0&&bounds.right<=innerWidth+1&&bounds.bottom<=innerHeight+1,'dialog fits viewport');
      $('dkSaveHistoricalState').click();await new Promise(r=>setTimeout(r,40));
      const records=read().records,after=records.find(x=>x.id===r.id),oldIds=new Set((r.notes||[]).map(n=>n.id)),added=after.notes.filter(n=>!oldIds.has(n.id));
      const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v)??'null';
      check(added.length===1,'exactly one revision appended: '+added.length);const rev=added[0],recalled=R.retrospectiveStateValue(rev.fields),original={...after,notes:after.notes.filter(n=>oldIds.has(n.id))};
      const diff=[...new Set([...Object.keys(original),...Object.keys(r)])].filter(k=>canonical(original[k])!==canonical(r[k]));
      check(records.length===before.length&&canonical(original)===canonical(r),'original record, fills, snapshots, notes and status unchanged; differences: '+JSON.stringify(diff));
      check(before.filter(x=>x.id!==r.id).every(x=>records.some(y=>y.id===x.id&&canonical(x)===canonical(y))),'every other record unchanged');
      check(rev.kind==='journal_details_revision'&&recalled.state.htf===opposite&&recalled.captureMethod==='saved_trade_correction'&&Number.isFinite(recalled.recordedAt),'new timestamped state revision');
      const fields={...rev.fields};delete fields.retrospectiveMarketState;check(canonical(fields)===canonical(r.fields),'all other fields unchanged');
      check(C.tradeNarrationNotes(rev.fields).some(n=>n.text===note),'submitted notes retained');
      check(JSON.stringify(R.thesis(after))===thesis,'original decision thesis preserved');
      check(JSON.stringify(window.dkMarketStateSnapshot())===liveBefore&&localStorage.getItem('dk-trade-lab-v1-draft')===draftBefore,'live state, timers and active draft unchanged');
      check(!calls.includes(r.id),'no Desk submission or correction');
      const currentButton=$('dkRecords').querySelector('[data-edit-market-state="'+r.id+'"]');currentButton.click();dialog=$('dkSavedStateDialog');check(choice().getAttribute('aria-pressed')==='true','latest correction preselected');$('dkCancelHistoricalState').click();await new Promise(r=>setTimeout(r,30));
      document.querySelector('[data-dk-tab=replay]').click();
      $('dkReplayDay').value=r.calendarDate;$('dkReplayDay').dispatchEvent(new Event('change',{bubbles:true}));
      const pick=$('dkReplayPick');check([...pick.options].some(o=>o.value===r.id),'corrected record still in Replay');
      pick.value=r.id;pick.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,80));
      const strip=$('dkReplayMarketState');check(strip.dataset.corrected==='true'&&strip.querySelector('strong').textContent===opposite,'corrected replay strip, explicitly hindsight');
      document.querySelector('[data-dk-tab=journal]').click();

     }
     return true;
    }finally{cloud.syncRiskDeskRecord=old;}
   })()`),true,'historical market-state correction '+width);
  }
  // Selected filenames are row-local immediately and must not imply successful imports.
  for(const width of [1280,390,320]){
   await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
   assert.equal(await evaluate(String.raw`(async()=>{
    const $=id=>document.getElementById(id),check=(v,m)=>{if(!v)throw Error('CSV filename rows: '+m);},wait=ms=>new Promise(r=>setTimeout(r,ms));
    document.querySelector('[data-dk-tab="dailyJournal"]').click();
    $('dkJournalDay').value='2026-12-10';$('dkJournalDay').dispatchEvent(new Event('change',{bubbles:true}));$('dkDailyImports').open=true;
    const rows=()=>[...$('dkDailyImports').querySelectorAll('[data-daily-upload]')],row=(kind,key,session=null)=>rows().find(n=>{const h=JSON.parse(n.dataset.dailyUpload).hint;return h.kind===kind&&(h.account===key||h.symbol===key&&(h.session||null)===session);});
    for(let i=0;i<100&&!row('candles','NQ');i++)await wait(20);
    const main=()=>row('Topstep','Main'),combine=()=>row('Topstep','Combine'),nq=()=>row('candles','NQ'),spx=()=>row('candles','SPX','cash');
    check(main()&&combine()&&nq()&&spx(),'all target rows present');
    $('dkDailyClearBatch').click();
    const original=main().textContent,other=combine().textContent;
    const stage=async(node,name,csv)=>{
     const button=node.parentElement.querySelector('button'),input=$('dkDailyFiles'),click=input.click;
     input.click=()=>{};try{button.click();}finally{input.click=click;}
     const dt=new DataTransfer();dt.items.add(new File([csv],name,{type:'text/csv'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
     check(node.textContent.includes(name),'filename visible synchronously: '+name);
     for(let i=0;i<100&&input.disabled;i++)await wait(20);
     check(!input.disabled,'file inspection finished');
    };
    const long='Topstep-synthetic-'+('x'.repeat(100))+'.csv';
    const csv='Id,ContractName,EnteredAt,ExitedAt,EntryPrice,ExitPrice,Fees,PnL,Size,Type,TradeDay,Commissions\nfilename-test,NQZ26,12/10/2026 09:30:00 -05:00,12/10/2026 09:31:00 -05:00,20000,20001,1,20,1,Long,12/10/2026,1';
    await stage(main(),long,csv);
    check(main().textContent.includes(long)&&main().textContent.includes('Selected · not imported')&&!main().classList.contains('dk-good'),'valid broker filename staged, not uploaded');
    check(combine().textContent===other,'other account unchanged');
    const bounds=main().getBoundingClientRect();check(bounds.left>=-1&&bounds.right<=innerWidth+1,'long filename wraps within viewport');
    await stage(nq(),'invalid-market-data.csv','invalid,csv\n1,2');
    check(nq().textContent.includes('invalid-market-data.csv')&&nq().textContent.includes('blocked'),'invalid candle file remains clearly blocked on its row');
    check(!spx().textContent.includes('invalid-market-data.csv'),'other ticker not affected');
    const remove=[...$('dkDailyBatch').querySelectorAll('button')].find(b=>b.textContent==='Remove');remove.click();
    check(main().textContent===original,'remove restores original broker label');
    $('dkDailyClearBatch').click();
    check(!nq().textContent.includes('invalid-market-data.csv')&&$('dkDailyBatch').children.length===0,'clear restores candle status');
    return true;
   })()`),true,'CSV upload filename labels '+width);
  }

  // AI review import uses a synthetic linked trade only. No real data enters CI.
  for(const width of [1280,390]){
   await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
   assert.equal(await evaluate(String.raw`(async()=>{
    const $=id=>document.getElementById(id),R=window.DKTradeLabReview,H=window.DKTradeLabHistoryStorage,cloud=window.DKTradeLabCloud;
    const history=H.create(localStorage,null,'dk-trade-lab-v1',cloud?.mergeLocal,()=>localStorage.getItem('dk-trade-lab-owner-v1')),read=()=>history.read(),check=(v,m)=>{if(!v)throw Error('AI review: '+m);};
    const r=read().records.find(x=>x.id==='archive-broker-fixture'),entry=r.brokerMatch.trade.entryAt,field='leg',old=R.aiSummary(r),now=Date.now(),original=old.original[field],reviewed=original==='Up'?'Down':'Up',reviewedThesis=R.aiChoices.thesis.find(x=>x!==old.original.thesis);
    const packet={schema:R.aiSchema,calendarDateET:r.calendarDate,packageId:'synthetic-ai-'+innerWidth,reviewedAt:new Date(now).toISOString(),corrections:[{recordId:r.id,field,original,reviewed,classification:'interpretation_difference',confidence:'high',reason:'Synthetic fixture, no personal data.',cutoffAt:entry,evidence:[{kind:'closed_candle',at:entry-1,reference:'Synthetic test'}],baseHeads:old.heads[field]},{recordId:r.id,field:'thesis',original:old.original.thesis,reviewed:reviewedThesis,classification:'interpretation_difference',confidence:'high',reason:'Synthetic thesis fixture.',cutoffAt:entry,evidence:[{kind:'closed_candle',at:entry-1,reference:'Synthetic test'}],baseHeads:old.heads.thesis}]};
    document.querySelector('[data-dk-tab=dailyJournal]').click();document.querySelector('[data-journal-view=daily]').click();$('dkJournalDay').value=r.calendarDate;$('dkJournalDay').dispatchEvent(new Event('change',{bubbles:true}));
    const classification=$('dkAIReviewMode'),source=$('dkAIReviewSource'),rect=e=>e.getBoundingClientRect(),sameRow=(a,b)=>Math.min(rect(a).bottom,rect(b).bottom)>Math.max(rect(a).top,rect(b).top),within=(a,b)=>rect(a).left>=rect(b).left-1&&rect(a).right<=rect(b).right+1;
    const dailyGear=document.querySelector('.dk-day-trades .dk-columns-gear'),dailyHeader=document.querySelector('.dk-day-trades h2');
    check(source.parentElement===dailyGear.parentElement&&source.nextElementSibling===dailyGear&&sameRow(classification,dailyGear)&&rect(classification).right<=rect(dailyGear).left+1&&within(classification,dailyHeader),'classification dropdown directly left of Daily gear');
    dailyGear.click();check(dailyGear.getAttribute('aria-expanded')==='true','column menu opens');classification.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));check(dailyGear.getAttribute('aria-expanded')==='false','classification closes column menu');
    classification.value='compare';classification.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-journal-view=history]').click();
    const historyGear=document.querySelector('[data-view=history] .dk-columns-control:has(#dkAIReviewMode) .dk-columns-gear');check(historyGear&&source.nextElementSibling===historyGear&&classification.value==='compare','shared selector beside All Trades gear');
    document.querySelector('[data-journal-view=performance]').click();check(source.parentElement.classList.contains('dk-ai-performance-heading')&&classification.value==='compare','performance classification preserved');
    document.querySelector('[data-journal-view=daily]').click();check(source.nextElementSibling===dailyGear&&classification.value==='compare','Daily mode survives navigation');classification.value='reviewed';classification.dispatchEvent(new Event('change',{bubbles:true}));
    const input=$('dkAIReviewFile'),host=$('dkAIReviewPreview'),load=async p=>{const dt=new DataTransfer();dt.items.add(new File([JSON.stringify(p)],'synthetic-review.json',{type:'application/json'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));for(let i=0;i<50&&!host.children.length;i++)await new Promise(r=>setTimeout(r,20));};
    const before=read().records.find(x=>x.id===r.id),snap=JSON.stringify(window.dkMarketStateSnapshot()),oldThesis=JSON.stringify(R.thesis(before)),calls=[],oldRisk=cloud.syncRiskDeskRecord;cloud.syncRiskDeskRecord=async id=>{calls.push(id);throw Error('Offline fixture');};
    try{
     await load(packet);check(host.textContent.includes('Synthetic fixture')&&host.querySelector('select').value==='skip','review preview with no default approval');
     check(JSON.stringify(read().records.find(x=>x.id===r.id))===JSON.stringify(before),'preview is read-only');
     const stamp=host.querySelector('[data-ai-review-entry]'),reviewLink=host.querySelector('[data-ai-review-replay]');
     check(stamp?.dataset.aiReviewEntry===String(entry)&&stamp.textContent.includes(window.DKTradeLabCore.etInput(entry).replace('T',' ')+' ET'),'visible exact broker entry in Eastern time');
     check(reviewLink?.dataset.aiReviewReplay===r.id,'record-specific replay shortcut');
     host.querySelector('select').value='approve';reviewLink.click();
     const back=$('dkAIReviewReturn');check(!back.hidden&&$('dkReplayPick').value===r.id&&$('dkReplayDay').value===window.DKTradeLabCore.etDate(entry),'opens selected trade at correct replay date');
     check(JSON.stringify(read().records.find(x=>x.id===r.id))===JSON.stringify(before),'opening replay does not write the decision');
     back.click();check(back.hidden&&host.querySelector('select').value==='approve'&&document.activeElement===reviewLink,'returns to same card with unsubmitted choice preserved');
     check(JSON.stringify(read().records.find(x=>x.id===r.id))===JSON.stringify(before),'return is read-only');
     for(const choice of host.querySelectorAll('select'))choice.value='approve';
     [...host.querySelectorAll('button')].find(b=>b.textContent==='Apply decisions').click();
     const after=read().records.find(x=>x.id===r.id);check(R.aiSummary(after).reviewed.leg===reviewed&&R.aiSummary(after).reviewed.thesis===reviewedThesis&&after.notes.length===before.notes.length+2,'approved sidecar persisted');
     check(JSON.stringify(R.thesis(after))===oldThesis&&JSON.stringify(after.brokerMatch)===JSON.stringify(before.brokerMatch),'original thesis and fills unchanged');
     check(JSON.stringify(window.dkMarketStateSnapshot())===snap&&!calls.includes(r.id),'no live-state or Desk changes');
     await load(packet);check(host.textContent.includes('Already processed')&&!host.querySelector('select'),'duplicate file cannot write again');
     document.querySelector('[data-dk-tab=replay]').click();$('dkReplayDay').value=r.calendarDate;$('dkReplayDay').dispatchEvent(new Event('change',{bubbles:true}));$('dkReplayPick').value=r.id;$('dkReplayPick').dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,100));
     const mode=$('dkAIReplayMode'),state=$('dkReplayMarketState'),legCell=()=>state.querySelectorAll('.dk-replay-state-cell')[2],leg=()=>legCell().querySelector('strong').textContent,hero=()=>$('dkTradeThesis').querySelector('.dk-idea-hero'),purple=e=>getComputedStyle(e).color==='rgb(196, 160, 255)',strip=$('dkTradeThesis');
     check(mode.closest('label').previousElementSibling===$('dkReplayPick').closest('label')&&sameRow(mode,$('dkReplayPick'))&&rect(mode).left>=rect($('dkReplayPick')).right-1&&within(mode,state.parentElement),'classification dropdown to right of Trade to replay on same row '+JSON.stringify({width:innerWidth,adjacent:mode.closest('label').previousElementSibling===$('dkReplayPick').closest('label'),trade:rect($('dkReplayPick')).toJSON(),mode:rect(mode).toJSON(),row:rect(state.parentElement).toJSON(),columns:getComputedStyle(state.parentElement).gridTemplateColumns}));
     mode.value='original';mode.dispatchEvent(new Event('change',{bubbles:true}));check(!leg().includes('AI')&&state.dataset.ai==='false'&&legCell().dataset.aiCorrected==='false'&&!hero().hasAttribute('data-ai-corrected'),'original mode has no AI color');
     mode.value='reviewed';mode.dispatchEvent(new Event('change',{bubbles:true}));check(leg()===reviewed&&state.dataset.ai==='true'&&legCell().dataset.aiCorrected==='true'&&purple(legCell().querySelector('strong')),'reviewed leg shown purple without suffix');
     check(hero().dataset.aiCorrected==='true'&&purple(hero().querySelector('.dk-idea-val'))&&hero().querySelector('.dk-idea-val').textContent===reviewedThesis,'reviewed thesis shown purple');
     check(state.querySelectorAll('[data-ai-corrected=true]').length===1&&strip.querySelectorAll('[data-ai-corrected=true]').length===1&&!strip.querySelector('.dk-idea-lane').textContent.includes('AI corrections'),'only approved values purple; no standalone AI corrections tile');
     mode.value='compare';mode.dispatchEvent(new Event('change',{bubbles:true}));check(leg().includes('→')&&state.dataset.compare==='true'&&purple(legCell().querySelector('strong'))&&hero().querySelector('.dk-idea-val').textContent.includes('→'),'comparison mode preserves original and reviewed values');
     const notes=$('dkTradeThesis').querySelector('button[aria-label="View original notes and evidence"]');if(!notes)throw Error('AI comparison detail unavailable');notes.click();
     const box=document.querySelector('[data-ai-review-comparison="'+r.id+'"]');check(box?.textContent.includes('Original')&&box.textContent.includes('AI reviewed'),'two data columns and history');
     [...box.querySelectorAll('button')].find(b=>b.textContent==='Revert reviewed 1m Leg').click();check(!Object.hasOwn(R.aiSummary(read().records.find(x=>x.id===r.id)).reviewed,'leg'),'revert preserves original and removes effective override');
     [...box.querySelectorAll('button')].find(b=>b.textContent==='Revert reviewed Thesis').click();check(!Object.hasOwn(R.aiSummary(read().records.find(x=>x.id===r.id)).reviewed,'thesis'),'revert reviewed thesis');
     check(R.aiHistory(read().records.find(x=>x.id===r.id)).length===old.history.length+4,'append-only approvals and reverts');
     $('dkIdeaDialog').close();mode.value='mine';mode.dispatchEvent(new Event('change',{bubbles:true}));return true;
    }finally{cloud.syncRiskDeskRecord=oldRisk;}
   })()`),true,'AI review preview, separate data and replay comparison '+width);
  }

  // Replace a synthetic wrong futures contract; assert real IndexedDB persistence and exported evidence.
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert.equal(await evaluate(String.raw`(async()=>{
    const $=id=>document.getElementById(id),check=(v,m)=>{if(!v)throw Error('Candle replace: '+m)},wait=ms=>new Promise(r=>setTimeout(r,ms)),C=window.DKTradeLabCore;
    const day='2026-12-14',old='CME_MINI:NQZ2026',next='CME_MINI:NQH2027',oldId='NQ|'+old,newId='NQ|'+next,t=C.fromET(day+'T09:30:00')/1000;
    document.querySelector('[data-dk-tab="dailyJournal"]').click();$('dkJournalDay').value=day;$('dkJournalDay').dispatchEvent(new Event('change',{bubbles:true}));$('dkDailyImports').open=true;$('dkDailySavedData').parentElement.open=true;$('dkDailyClearBatch').click();
    const csv=(times,base)=>'time,open,high,low,close,volume\n'+times.map((time,i)=>[time,base+i,base+i+1,base+i-1,base+i,1].join(',')).join('\n');
    const stage=async(button,name,raw)=>{check(!!button,'button exists '+name);const input=$('dkDailyFiles'),original=input.click;input.click=()=>{};try{button.click()}finally{input.click=original}const dt=new DataTransfer();dt.items.add(new File([raw],name,{type:'text/csv'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));for(let i=0;i<150&&input.disabled;i++)await wait(20);check(!input.disabled,'file inspection complete '+name)};
    const commit=async()=>{const b=$('dkDailyImportReady');check(!b.disabled,'confirmed action enabled '+$('dkDailyBatchStatus').textContent);b.click();for(let i=0;i<150&&$('dkDailyFiles').disabled;i++)await wait(20);check(!$('dkDailyFiles').disabled,'write completed')};
    const find=id=>[...$('dkDailySavedData').querySelectorAll('[data-replace-candle]')].find(b=>b.dataset.replaceCandle===id);
    const row=()=>[...$('dkDailyImports').querySelectorAll('[data-daily-upload]')].find(n=>JSON.parse(n.dataset.dailyUpload).hint.symbol==='NQ');
    for(let i=0;i<100&&!row();i++)await wait(20);
    await stage(row().parentElement.querySelector('button'),'CME_MINI_NQZ2026, 1_wrong.csv',csv([t-86400,t-86340,t,t+60,t+120],20000));await commit();
    check(find(oldId),'old data saved');
    await stage(find(oldId),'CME_MINI_NQH2027, 1_wrong_day.csv',csv([t-86400,t-86340,t-86280],21000));
    check($('dkDailyImportReady').disabled&&$('dkDailyBatch').textContent.includes('Wrong date'),'wrong date blocked');$('dkDailyClearBatch').click();
    await stage(find(oldId),'CME_MINI_NQH2027, 1_right.csv',csv([t,t+60,t+120,t+180],21000));
    check($('dkDailyImportReady').textContent.includes('Replace'),'explicit replacement action');await commit();
    check(!find(oldId)&&find(newId),'only corrected contract active on selected date: '+$('dkDailySavedData').textContent);
    check(row().textContent.includes('1_right.csv')&&!row().textContent.includes('1_wrong.csv'),'active filename correct');
    const raw=await new Promise((ok,bad)=>{const request=indexedDB.open('dk-trade-lab-v1-candles');request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('datasets')){db.close();bad(Error('dataset store missing'));return;}const q=db.transaction('datasets').objectStore('datasets').getAll();q.onsuccess=()=>{db.close();ok(q.result)};q.onerror=()=>bad(q.error)};request.onerror=()=>bad(request.error)});
    check(raw.some(d=>d.id===oldId&&d.bars.some(b=>b.time===t))&&raw.some(d=>d.id.startsWith(newId+'|replace:')),'original and immutable replacement both saved');
    const active=C.effectiveCandleDatasets(raw),prior=active.find(d=>d.id===oldId),correct=active.find(d=>d.id===newId);check(prior.bars.some(b=>b.time===t-86400)&&!prior.bars.some(b=>b.time===t)&&correct.bars.some(b=>b.time===t&&b.close===21000),'selected date only');
    $('dkJournalExport').click();for(let i=0;i<100&&!$('dkDailyExportDialog').open;i++)await wait(20);check($('dkDailyExportDialog').open&&$('dkDailyExportDialog').textContent.includes(next),'corrected export coverage');$('dkDailyExportDialog').close();
    $('dkDailyReplay').click();check($('dkNqPick').value===newId,'Replay selects corrected contract');
    return true;
  })()`),true,'actual replace wrong contract on selected day');
  await send('Page.reload',{ignoreCache:true});await until('window.__marketStateLayoutReady === true');await evaluate("document.querySelector('.startup-skip')?.click()");await until("!document.getElementById('marketStateStartup')");
  await evaluate("document.querySelector('[data-dk-tab=dailyJournal]').click();document.getElementById('dkJournalDay').value='2026-12-14';document.getElementById('dkJournalDay').dispatchEvent(new Event('change',{bubbles:true}));");
  await until("[...document.querySelectorAll('#dkDailySavedData [data-replace-candle]')].some(b=>b.dataset.replaceCandle==='NQ|CME_MINI:NQH2027')");
  assert.equal(await evaluate("![...document.querySelectorAll('#dkDailySavedData [data-replace-candle]')].some(b=>b.dataset.replaceCandle==='NQ|CME_MINI:NQZ2026')"),true,'replacement survives actual reload');

  assert.equal(exceptions.length,0,exceptions.join('\n'));
 console.log('Actual Chromium desktop/mobile DOM smoke passed');
}finally{ws?.close();chrome.kill();server.kill();await wait(300);await rm(profile,{recursive:true,force:true});}
