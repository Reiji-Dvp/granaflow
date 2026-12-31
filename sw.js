// Change the release ID whenever a file in the app shell changes.
const CACHE_NAME='granaflow-v5.4.0-1';
const CORE=['index.html','manifest.json','icon-192.png','icon-512.png',
  'css/app.css','css/finance.css',
'css/ledger.css','vendor/dm-sans.woff2','vendor/syne.woff2',
  'vendor/supabase.js',...['database','sync','libraries','auth','appearance','utils',
  'navigation','cards','vault','transactions','receipts','overview','dashboard','statement','finance','profile','exports',
  'settings','app'].map(name=>'js/'+name+'.js')];
const REPORTS=['jspdf.umd.min.js','jspdf.plugin.autotable.min.js','jszip.min.js','xlsx.full.min.js']
  .map(file=>'vendor/'+file);
const scope=self.registration.scope;
const paths=new Set([...CORE,...REPORTS].map(file=>new URL(file,scope).href));
self.addEventListener('install',event=>{
  // Wait for older tabs to close before replacing their shell.
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>
    cache.addAll(CORE.map(file=>new Request(new URL(file,scope),{cache:'reload'})))));
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith('granaflow-v')&&k!==CACHE_NAME).map(k=>caches.delete(k)));
    await self.clients.claim();
    // Keep reports available offline without executing them at launch.
    const cache=await caches.open(CACHE_NAME);
    await Promise.allSettled(REPORTS.map(file=>cache.add(new URL(file,scope))));
  })());
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  const home=new URL('index.html',scope).href;
  const key=request.mode==='navigate' && [scope,home].includes(url.origin+url.pathname)?home:url.href;
  if(!paths.has(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE_NAME);
    const hit=await cache.match(key);
    if(hit)return hit;
    try{
      const response=await fetch(key);
      if(response.ok)await cache.put(key,response.clone()).catch(()=>{});
      return response;
    }catch{return new Response('Recurso indisponível offline',{status:503})}
  })());
});

self.addEventListener('message',event=>{
  if(event.data==='ACTIVATE_UPDATE')event.waitUntil(self.skipWaiting());
});
