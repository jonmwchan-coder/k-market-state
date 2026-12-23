const {test}=require('node:test'),assert=require('node:assert/strict');
const P=require('../trade-lab-premarket.js');
const now=Date.parse('2026-12-23T13:00:00Z');
test('same-day opening, DST, next session and early close',()=>{
 assert.equal(new Date(P.opening(now)).toISOString(),'2026-12-23T14:30:00.000Z');
 assert.equal(new Date(P.close('2026-12-24')).toISOString(),'2026-12-24T18:00:00.000Z');
 assert.equal(new Date(P.opening(Date.parse('2026-12-24T19:00:00Z'))).toISOString(),'2026-12-28T14:30:00.000Z');
 assert.equal(new Date(P.opening(Date.parse('2027-07-06T12:00:00Z'))).toISOString(),'2027-07-06T13:30:00.000Z');
 assert.equal(P.session('2026-12-25'),false);
});
test('exact option identity and supported index distinction',()=>{
 assert.equal(P.contract('QQQ','2026-12-23',500,'Long').key,'QQQ261223C00500000');
 assert.equal(P.contract('SPX','2026-12-23',7000,'Short').key,'SPXW261223P07000000');
 assert.equal(P.contract('SPX','2026-12-23',7000,'Short').index,true);
 assert.equal(P.contract('NQ','2026-12-23',500,'Long'),null);
 assert.equal(P.contract('QQQ','2026-12-25',500,'Long'),null);
});
test('0DTE/1DTE nonlinear calls and puts, reverse calculation and IV sensitivity',()=>{
 for(const direction of ['Long','Short']){
  const c=P.contract('QQQ','2026-12-23',500,direction),m=P.model(c,30,now),v=m.price(500);
  assert.ok(v>1&&v<2);
  assert.ok(Math.abs(P.implied(m,c,v)-500)<.0001);
  const r=m.range(500);assert.ok(r[0]<r[1]&&r[1]<r[2]);
  assert.ok(P.model(P.contract('QQQ','2026-12-24',500,direction),30,now).price(500)>v);
  assert.equal(P.model(c,0,now),null);
  assert.equal(P.model(c,30,Date.parse('2026-12-23T22:00:00Z')),null);
 }
});
test('IV exact contract and recent regular session only; spot fresh and exact ticker',()=>{
 const c=P.contract('QQQ','2026-12-23',500,'Long'),q={symbol:c.key,ivPct:30,quoteAt:'2026-12-22T20:59:00Z'};
 assert.ok(P.validIv(q,c,now));assert.ok(!P.validIv({...q,symbol:'other'},c,now));
 assert.ok(!P.validIv({...q,quoteAt:'2026-12-21T20:59:00Z'},c,now));
 assert.ok(!P.validIv({...q,quoteAt:'2026-12-23T12:59:00Z'},c,now));
 const spot={ticker:'QQQ',price:500,at:'2026-12-23T12:55:00Z'};
 assert.ok(P.validSpot(spot,c,now));assert.ok(!P.validSpot({...spot,ticker:'NQ'},c,now));
 assert.ok(!P.validSpot({...spot,at:'2026-12-23T12:00:00Z'},c,now));
});
test('read-only relay limits symbols, returns only valuation fields, handles partial failures',async()=>{
 const orig=global.fetch,handler=require('../api/premium-inputs.js'),calls=[];
 global.fetch=async url=>{calls.push(url);return {ok:true,json:async()=>url.includes('option-quote')?{symbol:'QQQ261223C00500000',ivPct:null,quoteAt:'time',optionBidUsd:1,optionAskUsd:1.1,anchorSpotUsd:499,anchorSpotAt:'anchor',other:'discard'}:{ticker:'QQQ',price:500,at:'time',feed:'iex'}}};
 const request=async(method,symbol)=>{const res={setHeader(){},status(n){this.code=n;return this;},json(body){this.body=body;return this;}};await handler({method,query:{symbol}},res);return res;};
 try{assert.equal((await request('POST','QQQ261223C00500000')).code,405);assert.equal((await request('GET','https://evil')).code,400);assert.equal(calls.length,0);
 const r=await request('GET','QQQ261223C00500000');assert.equal(r.code,200);assert.equal(calls.length,2);assert.equal(r.body.option.other,undefined);assert.equal(r.body.option.optionBidUsd,1);assert.equal(r.body.option.anchorSpotUsd,499);assert.ok(calls.some(x=>x.includes('anchor=1')));assert.ok(calls.every(x=>x.startsWith('https://swing-risk-desk-vercel-v11.vercel.app/api/')));
 global.fetch=async()=>{throw Error('offline')};assert.equal((await request('GET','QQQ261223C00500000')).code,503);
 }finally{global.fetch=orig;}
});

test('suggested TSLA expiry follows normal M/W/F convention, without skipping holiday expiry',()=>{
 assert.equal(P.suggestedExpiry('TSLA',Date.parse('2026-12-22T13:00:00Z')),'2026-12-23');
 assert.equal(P.suggestedExpiry('TSLA',Date.parse('2026-12-24T13:00:00Z')),'2026-12-24');
 assert.equal(P.suggestedExpiry('QQQ',Date.parse('2026-12-22T13:00:00Z')),'2026-12-22');
});

test('intraday null IV recovers from synchronized TSLA quote, never from guessed IV',()=>{
 const c=P.contract('TSLA','2026-12-23',395,'Long'),qt=Date.parse('2026-12-23T17:59:23Z'),n=qt+30000;
 const q={symbol:c.key,ivPct:null,quoteAt:new Date(qt).toISOString(),optionBidUsd:.64,optionAskUsd:.65,spotUsd:394.065,underlyingAt:'2026-12-23T17:59:05Z'};
 const r=P.recoverIv(q,c,n);assert.equal(r.ivSource,'derived midpoint');assert.ok(Math.abs(P.model(c,r.ivPct,qt).price(394.065)-.645)<.00001);
 for(const bad of [{optionBidUsd:0},{optionBidUsd:.01},{symbol:'wrong'},{underlyingAt:'2026-12-23T17:00:00Z'}])assert.equal(P.recoverIv({...q,...bad},c,n),null);
 assert.equal(P.recoverIv({...q,ivPct:30},c,n).ivSource,'provider');
});
test('premarket prior-session quote uses quote-time anchor, not morning stock',()=>{
 const c=P.contract('QQQ','2026-12-23',500,'Long'),qt=Date.parse('2026-12-22T20:59:00Z'),mid=P.model(c,30,qt).price(499);
 const q={symbol:c.key,quoteAt:new Date(qt).toISOString(),ivPct:null,optionBidUsd:mid-.01,optionAskUsd:mid+.01,spotUsd:500,underlyingAt:'2026-12-23T12:55:00Z'};
 assert.equal(P.recoverIv(q,c,now),null);
 const r=P.recoverIv({...q,anchorSpotUsd:499,anchorSpotAt:'2026-12-22T20:58:30Z'},c,now);
 assert.ok(Math.abs(r.ivPct-30)<.001);
 assert.equal(P.recoverIv({...q,anchorSpotUsd:499,anchorSpotAt:'2026-12-22T20:45:00Z'},c,now),null);
});
