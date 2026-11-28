/* One shell owns the queue across its gallery and chat views. */
(() => {
    'use strict';
    const {disk,id:run}=RPLocalScope;
    const session=()=>{const s=RPPrivateAPI.session();return s?.account&&!s.detached?s:null;};
    function key(){const s=session();return '__rph_image_job/'+JSON.stringify([s?.origin,s?.site,s?.account,run]);}
    const read=k=>JSON.parse(disk.getItem(k)||'null');
    const active=s=>s && ['running','paused'].includes(s.status);
    let owner=null,stop=null,changed=[],networkWait=false;
    function notify(){window.dispatchEvent(new Event('rph-image-job'));}
    function write(k,s){disk.setItem(k,JSON.stringify(s));if(k===key())notify();}
    function flush(k){
        if(!changed.length)return;
        const digests=changed.splice(0);
        if(k===key())window.dispatchEvent(new CustomEvent('rph-images-changed',{detail:digests}));
    }
    async function used(){
        const s=session();if(!s||s.storage==='basic'||!navigator.onLine)return null;
        try{return (await RPPrivateAPI.request(s,'/storage/usage')).bytes;}catch{return null;}
    }
    async function execute(k,s,items){
        let consecutive=0,dirty=false;
        const times=[];
        try{
            while(s.at<s.total && !stop && k===key()){
                if(session()&&!navigator.onLine){stop='network';break;}
                const item=items[s.at],begin=performance.now();
                try{
                    const result=await RPImages.remove(item,{skipKept:s.smart,token:s.id,batch:true,isCurrent:()=>k===key()});
                    if(result.skipped)s.skipped++;
                    else{changed.push(item.digest);s.done++;s.bytesProcessed+=result.bytes;dirty=true;}
                    consecutive=0;
                }catch(e){
                    if(k!==key())break;
                    if(session()&&!navigator.onLine){stop='network';break;}
                    // A navigation or lost connection can abort fetch before the offline event.
                    // Keep the same cursor and removal token for the next attempt.
                    if(e.networkUnavailable){stop='connection';break;}
                    s.failed.push({at:s.at,digest:item.digest,reason:e.message||String(e)});
                    if(++consecutive===5)stop||='failures';
                }
                times.push(performance.now()-begin);if(times.length>20)times.shift();
                s.at++;
                s.remainingMs=times.length>=5?Math.round(times.reduce((a,b)=>a+b,0)/times.length*(s.total-s.at)):null;
                if(changed.length>=20)flush(k);
                s.stopping=stop;write(k,s);
            }
        }finally{
            flush(k);
            const reason=stop;
            s.status=s.at===s.total?'done':reason==='cancel'?'cancelled':'paused';
            s.reason=reason;s.stopping=null;networkWait=['network','connection'].includes(reason)&&s.status==='paused'&&k===key();
            if(dirty&&k===key())window.RPPrivateSync?.schedule();
            if(s.status!=='paused'&&s.before!=null&&k===key()){
                const after=await used();if(after!=null)s.cloudDelta=s.before-after;
            }
            owner=null;stop=null;write(k,s);
            if(!active(s)&&!s.failed.length)disk.removeItem(k+'/'+s.id);
        }
    }
    function launch(prepare){
        const k=key();
        return new Promise((accept,reject)=>{
            navigator.locks.request(k,{ifAvailable:true},async lock=>{
                if(!lock||k!==key())throw Error('另一页正在处理图库任务');
                const {s,items,prior}=await prepare(k,read(k));
                if(k!==key())throw Error('当前账号已切换');
                s.status='running';s.reason=null;s.stopping=null;
                owner=k;stop=null;networkWait=false;write(k,s);if(prior)disk.removeItem(k+'/'+prior.id);accept(s.id);
                await execute(k,s,items);
            }).then(()=>{
                if(networkWait&&navigator.onLine&&k===key()&&read(k)?.reason==='network')resume().catch(console.warn);
            }).catch(reject);
        });
    }
    function manifest(k,s,items){disk.setItem(k+'/'+s.id,JSON.stringify(items.map(i=>i.digest)));}
    function fresh(total,smart,before){
        return {id:crypto.randomUUID(),total,done:0,at:0,bytesProcessed:0,skipped:0,
            failed:[],smart,startedAt:Date.now(),before};
    }
    async function imageSlots(ids){
        const wanted=new Set(ids),slots=new Map();
        for(const {digest,story,message,prompt,occurrence} of await RPImages.list())
            if(wanted.has(digest))slots.set(digest,{digest,story,message,prompt,occurrence});
        return ids.map(digest=>slots.get(digest)||{digest});
    }
    function start(digests,smart=false){
        return launch(async(k,prior)=>{
            if(active(prior))throw Error('请先结束上一次删除');
            const ids=[...new Set(digests)];
            if(!ids.length||ids.some(id=>!/^[a-f0-9]{64}$/.test(id)))throw Error('请先选择有效的原图');
            const items=await imageSlots(ids);
            const s=fresh(items.length,smart,await used());
            manifest(k,s,items);return {s,items,prior};
        });
    }
    function resume(retry=false){
        return launch(async(k,s)=>{
            if(!s)throw Error('没有可继续的删除任务');
            if(!retry && s.status!=='paused')throw Error('任务没有暂停');
            if(retry && (active(s)||!s.failed.length))throw Error('没有可重试的失败项');
            const saved=read(k+'/'+s.id);
            if(!Array.isArray(saved))throw Error('未找到这次删除的清单，请取消后重新挑选');
            const ids=retry?s.failed.map(f=>saved[f.at]):saved;
            const items=await imageSlots(ids.map(id=>typeof id==='string'?id:id.digest));
            if(retry){
                const next=fresh(items.length,s.smart,await used());
                manifest(k,next,items);return {s:next,items,prior:s};
            }
            return {s,items};
        });
    }
    function requestStop(reason){
        const k=key(),s=read(k);
        if(owner===k){stop=reason;s.stopping=reason;write(k,s);return;}
        return navigator.locks.request(k,{ifAvailable:true},lock=>{
            if(!lock)throw Error('请在发起任务的页面操作');
            const latest=read(k);
            if(active(latest)&&reason==='cancel'){
                latest.status='cancelled';latest.reason=reason;networkWait=false;write(k,latest);
                if(!latest.failed.length)disk.removeItem(k+'/'+latest.id);
            }
        });
    }
    function recover(){
        const k=key();if(read(k)?.status!=='running')return;
        navigator.locks.request(k,{ifAvailable:true},lock=>{
            const s=read(k);
            if(lock && s?.status==='running'){s.status='paused';s.stopping=null;s.reason='interrupted';write(k,s);}
        });
    }
    window.addEventListener('storage',e=>{if(e.key===key()||e.key==='__rph_connection_v1')notify();});
    window.addEventListener('focus',recover);window.addEventListener('pageshow',recover);
    window.addEventListener('online',()=>{if(networkWait&&['network','connection'].includes(read(key())?.reason))resume().catch(console.warn);});
    function dismiss(){
        const k=key();
        return navigator.locks.request(k,{ifAvailable:true},lock=>{
            const s=read(k);if(!lock||!s||active(s))return;
            disk.removeItem(k);disk.removeItem(k+'/'+s.id);notify();
        });
    }
    window.RPImageJobs={start,dismiss,resume:()=>resume(),pause:()=>requestStop('pause'),cancel:()=>requestStop('cancel'),
        retryFailed:()=>resume(true),get state(){return read(key());},get controlling(){return owner===key();}};
    recover();
})();
