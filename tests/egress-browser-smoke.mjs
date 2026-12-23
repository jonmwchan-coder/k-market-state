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

 await send('Page.navigate',{url:'http://127.0.0.1:8765/'});
 for(let i=0;i<100&&!await evaluate('window.__marketStateLayoutReady===true');i++)await wait(100);
 assert.equal(await evaluate('window.__marketStateLayoutReady===true'),true);
 await evaluate("document.querySelector('.startup-skip')?.click()");
 for(const width of [1280,390,320]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<700});
  assert.equal(await evaluate(String.raw`(async()=>{
   const B=window.DKRiskBridge,cloud=window.DKTradeLabCloud,oldReady=cloud.riskSessionReady;let calls=0,rev=1;
   const host=document.createElement('div');host.style.width='100%';document.body.append(host);
   const risk=()=>({version:1,currency:'CAD',sessionDateET:B.etParts().day,generatedAtMs:Date.now(),sourceRevision:rev,remainingCad:100,spendableCad:100,perTradeCapCad:50,fxCadPerUsd:1.4,estimatedBuyFeeUsd:1,estimatedSellFeeUsd:1,roundStepCad:0,reserveMode:'stress',locked:false,unresolvedReceipts:0,syncStatus:'confirmed',contractMultiplier:100,accountName:'Fixture',allocationCad:150,realizedLossCad:30,reservedRiskCad:20,exceededCad:0});
   try{
    cloud.riskSessionReady=()=>true;window.DKRiskBridge={...B,createClient:()=>({call:async(action)=>{if(action!=='risk')throw Error('unexpected request');calls++;return risk();}})};
    const view=window.DKRiskBridgeView.mount({enabled:()=>true,owner:()=> 'fixture',account:()=> 'cash',instrument:()=> '0DTE',records:()=>[],imports:()=>[],statusBox:host});
    await view.refresh(true);const button=host.querySelector('[aria-label="Refresh daily risk"]');if(!button||button.disabled||!host.textContent.includes('$100.00'))throw Error('Risk refresh control absent');
    rev++;button.click();await new Promise(r=>setTimeout(r,40));if(calls!==2||!host.textContent.includes('$100.00'))throw Error('Refresh duplicated or did not update');
    if(host.getBoundingClientRect().width>innerWidth+1||host.scrollWidth>host.clientWidth+1)throw Error('Risk card overflow');
    let protocol;const client=B.createClient(async()=> 'fixture',{fetcher:async(url,options)=>{protocol=JSON.parse(options.body).bridgeProtocol;return {ok:true,json:async()=>risk()};}});
    await client.call('risk',{accountKey:'cash'});if(protocol!==2)throw Error('Missing efficient bridge protocol');
    return true;
   }finally{window.DKRiskBridge=B;cloud.riskSessionReady=oldReady;host.remove();}
  })()`),true,'Risk card + explicit refresh + protocol at '+width);
 }
 console.log('Egress browser smoke passed at desktop and mobile widths');
}finally{ws?.close();chrome.kill();server.kill();await wait(100);await rm(profile,{recursive:true,force:true});}
