/* Inspect the current device only when the player opens the storage panel. */
(() => {
    'use strict';
    async function sizes(host){
        const scope=host.RPLocalScope,current=(scope.id==='main'?'':scope.prefix+scope.id+'/')+'RPImageLibrary';
        const result={current:0,others:0,thumbs:0,points:0,sync:0,mirror:0};
        const size=v=>typeof v==='string'?new Blob([v]).size:v?.byteLength??v?.size??new Blob([JSON.stringify(v)]).size;
        async function measure(name,stores){
            const request=scope.factory.open(name);
            request.onupgradeneeded=()=>request.transaction.abort();
            const db=await new Promise((ok,no)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>no(request.error);});
            try{
                for(const [table,key,bytes] of stores){
                    if(!db.objectStoreNames.contains(table))continue;
                    await new Promise((ok,no)=>{
                        const tx=db.transaction(table),q=tx.objectStore(table).openCursor();
                        q.onsuccess=()=>{const c=q.result;if(c){result[key]+=bytes(c.value);c.continue();}};
                        tx.oncomplete=ok;tx.onabort=()=>no(tx.error);
                    });
                }
            }finally{db.close();}
        }
        for(const {name} of await scope.factory.databases()){
            if(name==='RPImageLibrary'||(name.startsWith(scope.prefix)&&name.endsWith('/RPImageLibrary')))
                await measure(name,[['originals',name===current?'current':'others',v=>v.size]]);
            else if(name==='__rph_thumbs')await measure(name,[['thumbs','thumbs',v=>v.blob?.size||0]]);
            else if(name===scope.catalog)await measure(name,[['blocks','points',v=>/[^\x00-\x7F]/.test(v)?size(v):v.length]]);
            else if(name==='__rph_sync_cache')await measure(name,[['parts','sync',size],['outbox','sync',size]]);
        }
        if(host.RPLocalNative)result.mirror=await host.RPLocalNative.usage?.().catch(()=>null)??null;
        result.reported=(await navigator.storage.estimate?.())?.usage;
        return result;
    }
    async function dailyUsage(){
        const site=RPPrivateAPI.session();
        if(!site?.account||site.detached||site.storage==='basic')return;
        const key='__rph_storage_checked/'+site.site+'/'+site.account,disk=RPLocalScope.disk;
        const check=async()=>{
            const today=new Date().toLocaleDateString('sv-SE');
            if(disk.getItem(key)===today)return;
            disk.setItem(key,today);
            const usage=await RPPrivateAPI.request(site,'/storage/usage'),active=RPPrivateAPI.session();
            if(usage.storage!=='basic'&&usage.lastCleanup>0&&active?.site===site.site&&active.account===site.account&&!active.detached&&usage.bytes>8e9)return usage.bytes;
        };
        if(navigator.locks)return navigator.locks.request(key,check);
        return check();
    }
    window.RPGalleryStorage={sizes,dailyUsage};
})();
