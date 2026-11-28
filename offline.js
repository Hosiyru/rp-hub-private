/* The APK ships these assets in its package. A hosted copy retains the same shell after the first online visit. */
const cacheName='rph-local-shell-__RPH_BUILD__';
const shell=[
    'index.html','open.html','gallery.html','local.html','private.html','deploy.html','character/index.html','novel/index.html',
    ...['theme','styles','gallery','local','private','worldbook-choice'].map(n=>'assets/css/'+n+'.css'),
    ...['web-shell','theme','tailwind-theme','built-in-content','core-utils','api-utils','data-services','runtime-services',
        'cloud-backup','update-check','ui-components','app','local-scope','local-library','local-archive','capture-cache','archive-stream','card-recovery','local-native','local-panel','legacy-shards','private-site','private-archives','private-api','fate-saves','image-removals','sync-format','card-sync-merge','private-sync','worldbook-choice','private-jobs','image-thumbs','image-library','image-jobs','image-provider','gallery-export','gallery-storage','gallery','deploy'].map(n=>'assets/js/'+n+'.js'),
    ...['vue.global.prod.js','tailwind.js','marked.min.js','purify.min.js','sortable.min.js',
        'qrcode.js','jsQR.js','jquery.min.js','daisyui.min.css','localforage.min.js'].map(n=>'assets/vendor/'+n)
].map(s=>new URL(s,self.registration.scope).href);
const allowed=new Set(shell);
self.addEventListener('install',event=>event.waitUntil((async()=>{
    const cache=await caches.open(cacheName);
    // Revalidate HTTP cache entries before switching the offline copy as a unit.
    await cache.addAll(shell.map(url=>new Request(url,{cache:'reload'})));
    await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith('rph-local-shell-')&&key!==cacheName)await caches.delete(key);
    await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
    if(event.request.method!=='GET')return;
    const url=new URL(event.request.url);
    if(url.href.split('?')[0]===self.registration.scope){
        // Let the private site's server choose its online landing page. Offline, open the local game.
        event.respondWith(fetch(event.request,{signal:AbortSignal.timeout(8000)}).catch(async()=> (await caches.open(cacheName)).match(new URL('index.html',self.registration.scope).href)));
        return;
    }
    url.search='';
    if(!allowed.has(url.href))return;
    // Online opens must see the deployment even while an older tab stays open.
    // Offline fallback is the last complete shell. Never refresh a running game tab.
    event.respondWith((async()=>{
        let response;
        try{
            response=await fetch(event.request,{cache:'no-cache',signal:AbortSignal.timeout(8000)});
            if(response.status<500)return response;
        }catch{}
        return await (await caches.open(cacheName)).match(url.href)||response||Response.error();
    })());
});
