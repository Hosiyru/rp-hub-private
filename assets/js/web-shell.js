/* Register on standalone web entries too. The Android package owns its offline shell. */
(() => {
    const landing=document.currentScript.hasAttribute('data-landing');
    const enter=()=>location.replace('private.html'+location.search+location.hash);
    async function refresh(){
        if(!window.isSecureContext||location.protocol==='file:'||location.hostname==='rphub.local'||!navigator.serviceWorker)return;
        const sw=navigator.serviceWorker, prior=await sw.getRegistration();
        if(!prior && landing)return;
        const registration=await sw.register('./offline.js',{updateViaCache:'none'});
        if(prior)await registration.update();
        const next=registration.installing||registration.waiting;
        if(!landing||!next)return;
        // The legacy worker still serves cached HTML. Wait here, before opening any save.
        await new Promise(resolve=>{
            const changed=()=>{if(['activated','redundant'].includes(next.state)){next.removeEventListener('statechange',changed);resolve();}};
            next.addEventListener('statechange',changed);changed();
        });
    }
    const done=refresh().catch(error=>console.warn('离线界面更新暂不可用',error));
    if(landing)done.finally(enter);
})();
