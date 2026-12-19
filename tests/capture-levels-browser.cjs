const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const url='http://localhost:8436/';
(async()=>{
const browser=await chromium.launch({args:['--no-sandbox']});
try{
for(const width of [360,834,1440]){
const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<1000,reducedMotion:'reduce',acceptDownloads:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
await page.addInitScript(()=>{
 if(sessionStorage.getItem('fixture'))return;
 sessionStorage.setItem('fixture','1');
 const now=Date.now();
 const states=Array.from({length:27},(_,i)=>({id:'fixture-'+i,type:'market_state_locked',recordingVersion:1,deviceId:'fixture',at:now-60000*(i+1),state:{htf:'Bullish',regime:'Trend',leg:'Up',lean:'Long',pressure:'Neutral',noTrade:false}}));
 const prior={...states[0],id:'older-capture',at:now-86400000};
 const levels=[{symbol:'NQ',kind:'DK',label:'DK 27000',low:27000,high:27000,key:'NQ|DK|DK 27000',id:'level-1',recordedAt:now-5000,effectiveAt:now-5000}];
 localStorage.setItem('dk-trade-lab-v1',JSON.stringify({schema:'dk-trade-lab-v1',records:[],states:[prior,...states.reverse()],levels}));
});
async function ready(){
 await page.waitForFunction(()=>window.__marketStateLayoutReady&&document.querySelector('#dkMarketStateHistory'));
 await page.evaluate(()=>document.querySelector('#marketStateStartup')?.remove());
}
async function tab(id){await page.locator('[data-dk-tab="'+id+'"]').first().evaluate(x=>x.click());}
await page.goto(url);await ready();
await tab('journal');
const battle=page.locator('[aria-label="Where is the battle?"]');
await battle.getByRole('button',{name:'Secret Sauce'}).click();
assert.equal(await page.locator('select[name=location]').inputValue(),'Secret Sauce');
assert.equal(await page.locator('input[name=confluence][value="Secret Sauce"]').isChecked(),false);
await tab('settings');
const history=page.locator('#dkMarketStateHistory');
await history.locator('summary').click();
await history.getByText('Page 1 of 2 · 28 captures').waitFor();
assert.equal(await history.locator('tbody tr').count(),25);
await history.getByRole('button',{name:'Next',exact:true}).click();
assert.equal(await history.locator('tbody tr').count(),3);
await history.getByRole('button',{name:'Previous',exact:true}).click();
const t=await history.locator('tbody tr td').first().textContent();
assert.match(t,/\d:\d{2}:\d{2}/);
await history.getByRole('button',{name:/Remove capture/}).first().click();
await page.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
await history.getByText('Page 1 of 2 · 28 captures').waitFor();
await history.getByRole('button',{name:/Remove capture/}).first().click();
await page.getByRole('dialog').getByRole('button',{name:'Remove',exact:true}).click();
await history.getByText('Page 1 of 2 · 27 captures').waitFor();
await page.reload();await ready();await tab('settings');await history.locator('summary').click();
await history.getByText('Page 1 of 2 · 27 captures').waitFor();
await tab('levels');
await page.locator('[data-level-category="RTH AOI"]').click();
await page.locator('#dkQuickLow').fill('27010');
await page.locator('#dkQuickHigh').fill('27020');
await page.locator('#dkQuickSave').click();
await page.locator('#dkLWTitle').getByText(/Current levels \(1\)/).waitFor();
await page.locator('#dkQuickLow').fill('27030');
await page.locator('#dkQuickHigh').fill('27040');
await page.locator('#dkQuickSave').click();
await page.getByRole('dialog',{name:'Override NQ RTH AOI?'}).getByRole('button',{name:'Cancel'}).click();
assert.equal(await page.locator('#dkQuickLow').inputValue(),'27030');
await page.locator('#dkQuickSave').click();
await page.getByRole('dialog',{name:'Override NQ RTH AOI?'}).getByRole('button',{name:'Override'}).click();
await page.getByText('27030 – 27040',{exact:true}).waitFor();
assert.equal(await page.getByText('27010 – 27020',{exact:true}).count(),0);
const db=page.waitForEvent('download');await page.locator('#dkLWExportInstrument').click();
const download=await db;
assert.equal(download.suggestedFilename(),'NQ-levels.txt');
const contents=fs.readFileSync(await download.path(),'utf8');
assert.match(contents,/NQ DK levels\n27000/);assert.match(contents,/NQ RTH AOI levels\n27030 - 27040/);
const parsed=await page.evaluate(text=>window.DKTradeLabCore.parseLevels(text,'NQ','DK'),contents);
assert.deepEqual(parsed.errors,[]);assert.deepEqual(parsed.rows.map(x=>x.kind),['DK','RTH AOI']);
assert.deepEqual(errors,[]);
console.log(width+'px passed');
await page.close();
}
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
