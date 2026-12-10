/* Trade Lab beta: static assets only. Never cache authentication or database responses. */
const CACHE='market-state-trade-lab-26-5-independent-approach-direction';
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon-180.png','./icon-512.png','./trade-lab-core.js?v=26-5-independent-approach-direction','./trade-lab-broker.js?v=26-5-independent-approach-direction','./trade-lab-cloud.js?v=26-5-independent-approach-direction','./trade-lab-review.js?v=26-5-independent-approach-direction','./trade-lab-history-storage.js?v=26-5-independent-approach-direction','./trade-lab-plan.js?v=26-5-independent-approach-direction','./trade-lab.js?v=26-5-independent-approach-direction','./trade-lab-dictation.js?v=26-5-independent-approach-direction'];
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
