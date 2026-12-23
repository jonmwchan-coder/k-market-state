// Read-only relay to the existing Swing Desk market-data service. No keys or
// broker credentials are transferred; no request can choose a destination.
const desk='https://swing-risk-desk-vercel-v11.vercel.app';
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store, max-age=0');
 if(req.method!=='GET')return res.status(405).json({error:'GET only'});
 const symbol=String(req.query?.symbol||'').toUpperCase(),m=symbol.match(/^([A-Z][A-Z0-9.\-]{0,10})\d{6}[CP]\d{8}$/);
 if(!m)return res.status(400).json({error:'Exact OCC option required'});
 const ticker=m[1],get=async(path,s)=>{try{const r=await fetch(desk+path+'?symbol='+encodeURIComponent(s)+(path==='/api/option-quote'?'&anchor=1':''),{signal:AbortSignal.timeout(16000)});return r.ok?await r.json():null;}catch{return null;}};
 const [o,u]=await Promise.all([get('/api/option-quote',symbol),get('/api/underlying-price',ticker)]);
 if(!o&&!u)return res.status(503).json({error:'Quote inputs unavailable'});
 return res.status(200).json({option:o?{symbol:o.symbol,ivPct:o.ivPct,quoteAt:o.quoteAt,optionBidUsd:o.optionBidUsd,optionAskUsd:o.optionAskUsd,spotUsd:o.spotUsd,underlyingAt:o.underlyingAt,anchorSpotUsd:o.anchorSpotUsd,anchorSpotAt:o.anchorSpotAt}:null,underlying:u?{ticker:u.ticker,price:u.price,at:u.at,feed:u.feed}:null});
};
