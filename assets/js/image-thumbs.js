(() => {
    'use strict';
    let db,queue=Promise.resolve();
    const waiting=new Map(),day=86400000;
    const result=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
    const complete=tx=>new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});
    function open(){
        if(!db){
            const q=RPLocalScope.factory.open('__rph_thumbs',1);
            q.onupgradeneeded=()=>q.result.createObjectStore('thumbs').createIndex('used','used');
            db=result(q).catch(e=>{db=null;throw e;});
        }
        return db;
    }
    async function resize(blob){
        const bitmap=await createImageBitmap(blob);
        try{
            const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(1,1):document.createElement('canvas');
            for(const edge of [384,288,192,128]){
                const ratio=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
                canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
                canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
                for(const quality of [.8,.65,.48]){
                    const thumb=canvas.convertToBlob?await canvas.convertToBlob({type:'image/webp',quality}):
                        await new Promise(ok=>canvas.toBlob(ok,'image/webp',quality));
                    if(thumb&&thumb.size<=40000)return thumb;
                }
            }
            throw Error('缩略图超出大小限制');
        }finally{bitmap.close();}
    }
    async function load(id){
        const database=await open(),row=await result(database.transaction('thumbs').objectStore('thumbs').get(id));
        const cached=row?.blob?.size<=40000?row.blob:null;
        if(cached && Date.now()-row.used<day)return cached;
        const blob=cached||await resize(await RPImages.getOriginal(id));if(!blob)throw Error('缩略图生成失败');
        const tx=database.transaction('thumbs','readwrite');tx.objectStore('thumbs').put({blob,used:Date.now()},id);await complete(tx);
        return blob;
    }
    function get(id){
        if(waiting.has(id))return waiting.get(id);
        const task=queue.then(()=>load(id)).finally(()=>waiting.delete(id));waiting.set(id,task);
        queue=task.catch(()=>{});return task;
    }
    function schedule(id){(window.requestIdleCallback||window.setTimeout)(()=>get(id).catch(()=>{}));}
    async function trim(){
        const database=await open(),tx=database.transaction('thumbs','readwrite'),end=complete(tx),s=tx.objectStore('thumbs');
        const count=s.count();count.onsuccess=()=>{
            let excess=count.result-5000;const cursor=s.index('used').openKeyCursor();
            cursor.onsuccess=()=>{const c=cursor.result;if(!c || (excess<=0 && c.key>=Date.now()-60*day))return;
                s.delete(c.primaryKey);excess--;c.continue();};
        };
        await end;
        // Most openings find every thumbnail in a live originals store. Only inspect slot metadata for unresolved keys.
        const candidates=new Set(await result(database.transaction('thumbs').objectStore('thumbs').getAllKeys()));
        if(!candidates.size)return;
        const scope=RPLocalScope,libraries=(await scope.factory.databases()).filter(({name})=>
            name==='RPImageLibrary'||(name.startsWith(scope.prefix)&&name.endsWith('/RPImageLibrary')));
        async function inspect(name,table){
            const r=scope.factory.open(name);r.onupgradeneeded=()=>r.transaction.abort();
            const lib=await result(r);
            try{
                if(!lib.objectStoreNames.contains(table))throw Error('图库尚未就绪');
                const t=lib.transaction(table),q=table==='originals'?t.objectStore(table).openKeyCursor():t.objectStore(table).openCursor();
                q.onsuccess=()=>{const c=q.result;if(c){candidates.delete(table==='originals'?c.key:c.value.digest);if(candidates.size)c.continue();}};
                await complete(t);
            }finally{lib.close();}
        }
        for(const table of ['originals','slots'])for(const {name} of libraries){
            if(!candidates.size)return;
            await inspect(name,table);
        }
        if(candidates.size && (await scope.factory.databases()).some(d=>d.name===scope.catalog)){
            const q=scope.factory.open(scope.catalog);q.onupgradeneeded=()=>q.transaction.abort();
            const catalog=await result(q);
            try{
                const tx=catalog.transaction('points'),r=tx.objectStore('points').openCursor();
                r.onsuccess=()=>{
                    const c=r.result;if(!c)return;
                    const library=c.value.state?.dbs.find(d=>d.name==='RPImageLibrary');
                    for(const [digest] of library?.stores.find(s=>s.name==='originals')?.rows||[])candidates.delete(digest);
                    if(candidates.size)c.continue();
                };
                await complete(tx);
            }finally{catalog.close();}
        }
        if(!candidates.size)return;
        const sweep=database.transaction('thumbs','readwrite');
        for(const key of candidates)sweep.objectStore('thumbs').delete(key);
        await complete(sweep);
    }
    window.RPImageThumbs={get,schedule,trim};
})();
