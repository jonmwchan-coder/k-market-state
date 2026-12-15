/* Trade Lab beta: static assets only. Never cache authentication or database responses. */
const CACHE='market-state-trade-lab-31-9-market-state-recording';
const ASSETS=['./','./index.html','./market-state-recorder.js?v=31-9-market-state-recording','./daily-review.css?v=30-6','./trade-lab-daily.js?v=30-7','./manifest.webmanifest?v=30-5','./mountain-v30-5-180.png','./mountain-v30-5-192.png','./mountain-v30-5-512.png','./mountain-v30-5.svg','./trade-lab-core.js?v=31-9-market-state-recording','./trade-lab-broker.js?v=28-0-reconciliation-2','./trade-lab-cloud.js?v=31-1-google-account-polish','./trade-lab-review.js?v=31-6-ai-review-corrections','./trade-lab-history-storage.js?v=27-6-timestamped-trade-notes','./trade-lab-plan.js?v=29-2-9-entry-polish','./trade-lab-risk-bridge.js?v=29-2-8-planned-stop','./trade-lab-risk-ui.js?v=29-2-7-risk-sync','./trade-lab-risk-view.js?v=29-2-9-entry-polish','./trade-lab.js?v=31-9-market-state-recording','./trade-lab-dictation.js?v=31-3-notes-receipts'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)));self.skipWaiting();});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE&&key.startsWith('market-state-')).map(key=>caches.delete(key)))));self.clients.claim();});
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin)return;
 if(req.mode==='navigate'){event.respondWith(fetch(req).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(c=>c.put('./index.html',copy));}return response;}).catch(()=>caches.match('./index.html')));return;}
 const allowed=ASSETS.some(p=>new URL(p,self.registration.scope).href===url.href);
 if(!allowed)return;
 event.respondWith(fetch(req).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(c=>c.put(req,copy));}return response;}).catch(()=>caches.match(req)));
});
