(() => {
    'use strict';
    const host=window.parent, api=host.RPImages, disk=host.RPLocalScope?.disk;
    const el=id=>document.getElementById(id);
    const icons={
img:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
db:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
miss:'<path d="M3 3l18 18M21 15V5a2 2 0 00-2-2H9M3 7v12a2 2 0 002 2h12"/>',
search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
refresh:'<path d="M4 4v6h6M20 20v-6h-6"/><path d="M20 10a8 8 0 00-14.9-3M4 14a8 8 0 0014.9 3"/>',
eyeoff:'<path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A10 10 0 0121 12a17 17 0 01-2.1 3M6.6 6.6A17 17 0 003 12s3.5 7 9 7a9 9 0 004.1-1"/>',
eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
dl:'<path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M8 12l4 4 4-4M12 4v12"/>',
check:'<path d="M5 13l4 4L19 7"/>',
pick:'<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 12.5l3 3 5-6"/>',
broom:'<path d="M12 3v11.5"/><path d="M7.5 14.5h9l1.5 6.5h-12z"/><path d="M10 18v3M14 18v3"/>',
star:'<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
back:'<path d="M15 18l-6-6 6-6"/>',fwd:'<path d="M9 18l6-6-6-6"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',down:'<path d="M6 9l6 6 6-6"/>',
more:'<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
trash:'<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 002 2h8a2 2 0 002-2l1-12M9 7V4h6v3"/>',
pause:'<path d="M9 5v14M15 5v14"/>'};
    function icon(name){
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.innerHTML=icons[name];return svg;
    }
    const mobile=matchMedia('(max-width: 767px), (orientation: landscape) and (pointer: coarse) and (max-height: 540px)');
    for(const node of document.querySelectorAll('[data-icon]'))node.append(icon(node.dataset.icon));
    const node=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label)n.textContent=label;return n;};
    const format=bytes=>{
        const [scale,unit]=[[1e9,'GB'],[1e6,'MB'],[1e3,'KB']].find(([size])=>bytes>=size)||[1,'B'];
        return (bytes/scale).toLocaleString('zh-CN',{maximumFractionDigits:2})+' '+unit;
    };
    const measure=list=>list.length+' 张 · '+format(list.reduce((total,item)=>total+item.bytes,0));
    const viewer=el('imageView'),grid=el('imageList'),picked=new Set();
    let entries=[],byOwner=new Map(),group='all',query='',groupItems=[],visible=[],offset=0,selecting=null,saving=false;
    let exportGroup,controller,originalBlob,goal=0,oldest=[],cloudBytes=null;
    const candidates=new Set(),jobs=host.RPImageJobs;
    const deleting=()=>selecting==='delete'||selecting==='quick';
    let opened=null,originalUrl,viewVersion=0,listVersion=0;
    const originalItems=()=>entries.filter(i=>i.digest);
    const labelOf=item=>item.owners.get(group)||[...new Set(item.owners.values())].join('、');
    const matches=(item,text)=>item.uses.some(s=>[s.name,s.prompt].some(t=>t?.toLocaleLowerCase().includes(text)));
    const message=e=>{(viewer.open?el('viewerStatus'):el('status')).textContent=e.message||String(e);};
    const changeParent=slot=>window.frameElement?.dispatchEvent(new CustomEvent('gallery-image-change',{detail:slot}));
    el('menu').onclick=()=>window.frameElement?window.frameElement.dispatchEvent(new Event('gallery-menu')):location.assign('index.html');
    if(!api){message('请从 RP-Hub 侧边栏打开图库。');return;}
    const activeThumbs=new Map(),tickets=new WeakMap();
    const thumbs=new IntersectionObserver(events=>{
        for(const e of events){
            const img=e.target,token={};tickets.set(img,token);
            if(!e.isIntersecting){freeThumb(img);continue;}
            if(activeThumbs.has(img))continue;
            host.RPImageThumbs.get(img.dataset.digest).catch(()=>api.getOriginal(img.dataset.digest)).then(blob=>{
                if(!blob||!img.isConnected||tickets.get(img)!==token)return;
                const url=URL.createObjectURL(blob);activeThumbs.set(img,url);img.src=url;
            }).catch(()=>{});
        }
    },{rootMargin:'160px'});
    function freeThumb(img){
        if(activeThumbs.has(img)){URL.revokeObjectURL(activeThumbs.get(img));activeThumbs.delete(img);img.removeAttribute('src');}
    }
    function clear(container){
        for(const img of container.querySelectorAll('img')){thumbs.unobserve(img);tickets.delete(img);freeThumb(img);}
        container.replaceChildren();
    }
    function thumbnail(id){
        const img=node('img','img');img.alt='';img.dataset.digest=id;thumbs.observe(img);return img;
    }
    function releaseOriginal(){originalBlob=null;if(originalUrl)URL.revokeObjectURL(originalUrl);originalUrl=null;el('originalImage').removeAttribute('src');}
    window.addEventListener('pagehide',()=>{controller?.abort();thumbs.disconnect();for(const img of activeThumbs.keys())freeThumb(img);releaseOriginal();});
    function navigate(id){
        if(id==='storage'&&selecting){if(saving)return;selection(null);}
        group=id;document.body.classList.add('inside');el('status').textContent='';
        for(const b of document.querySelectorAll('.item[data-group]')){
            if(b.dataset.group===id)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
        }
        renderGrid();if(group==='storage')refreshStorage().catch(message);
        if(mobile.matches&&!selecting){el('back').focus();el('back').scrollIntoView({block:'nearest'});}
    }
    function avatar(art,kind='img'){
        const face=node('span',art?'ava avatar':'ico');if(!art){face.append(icon(kind));return face;}
        const img=node('img');img.alt='';img.loading='lazy';img.decoding='async';img.onerror=()=>face.replaceChildren(icon('img'));img.src=art;face.append(img);return face;
    }
    function row(id,name,count,art,kind){
        const b=node('button','item');b.dataset.group=id;
        if(id===group)b.setAttribute('aria-current','page');if(id==='missing'&&count)b.classList.add('warn');
        const chevron=icon('fwd');chevron.classList.add('chev');
        b.append(avatar(art,kind),node('span','name',name),node('span','cnt count',String(count??'')),chevron);b.onclick=()=>navigate(id);return b;
    }
    function renderRail(){
        const originals=originalItems();el('emptyOwners').hidden=byOwner.size!==0;
        clear(el('groups'));clear(el('owners'));
        el('groups').append(row('all','全部图片',originals.length),row('storage','存储空间',null,null,'db'));
        const missing=entries.length-originals.length;
        if(missing)el('groups').append(row('missing','缺图',missing,null,'miss'));
        for(const [id,g] of byOwner)el('owners').append(row(id,g.name,g.items.length,g.cover));
        filterOwners();
    }
    function filterOwners(){
        const term=el('search').value.trim().toLocaleLowerCase();
        for(const button of el('owners').children){
            const g=byOwner.get(button.dataset.group);
            button.hidden=!!term&&!g.name.toLocaleLowerCase().includes(term)&&!g.items.some(i=>matches(i,term));
        }
    }
    el('search').oninput=filterOwners;
    el('searchForm').onsubmit=e=>{e.preventDefault();query=el('search').value.trim().toLocaleLowerCase();navigate(query?'search':'all');};
    el('back').onclick=()=>{document.body.classList.remove('inside');(el('owners').querySelector('[aria-current]')||el('groups').querySelector('[aria-current]')||el('search')).focus();};
    el('switchGroup').onclick=()=>el('back').click();
    function renderGrid(){
        groupItems=group==='all'?entries:group==='missing'?entries.filter(i=>!i.digest):
            group==='search'?entries.filter(i=>matches(i,query)):byOwner.get(group)?.items||[];
        if(selecting==='quick')groupItems=oldest.filter(i=>candidates.has(i.digest)&&(group==='all'||i.owners.has(group)||(group==='search'&&matches(i,query))));
        visible=(deleting()||selecting==='export')&&el('onlyPicked').checked?groupItems.filter(i=>picked.has(i.digest)):groupItems;
        const title=({all:'全部图片',storage:'存储空间',missing:'缺图',search:'搜索结果'})[group]||byOwner.get(group)?.name||'角色卡';
        el('title').textContent=({quick:'快捷清理',delete:'选择要删除的图',keep:'保留图片'})[selecting]||title;
        const counts=group==='missing'?groupItems.length+' 个图位':measure(groupItems.filter(i=>i.digest));
        el('galleryCount').textContent=group==='storage'?checkedTime():selecting==='quick'?'目标：'+targetLabel:
            selecting==='export'?'选择导出 · '+counts:selecting==='delete'?title+' · '+counts:selecting==='keep'?'已保留的图，快捷清理会跳过':counts;
        const emptyGallery=!entries.length&&group==='all'&&!selecting;
        el('emptyGallery').hidden=!emptyGallery;
        document.querySelector('.gallery-scroll').hidden=group==='storage'||emptyGallery;el('storagePage').hidden=group!=='storage';
        el('showStorage').disabled=group==='storage';el('refreshStorage').hidden=group!=='storage';
        document.querySelector('.top').classList.toggle('selhd',!!selecting);

        quickGroups.clear();clear(grid);offset=0;el('empty').hidden=!!visible.length;
        el('empty').textContent=(el('onlyPicked').checked&&groupItems.length)?'当前分组没有已选图片':group==='missing'?'没有缺图':group==='search'?'没有匹配的图片':'当前进度还没有图片';
        document.querySelector('.gallery-scroll').scrollTop=0;appendPage();updateSelection();
    }
    function syncCard(b,i){
        const item=visible[i],checked=picked.has(item.digest);
        if(selecting){b.setAttribute('aria-pressed',String(checked));const check=b.querySelector('.check');if(check)check.replaceChildren(...(checked?[icon('check')]:[]));}
        b.setAttribute('aria-label',[labelOf(item),item.uses.find(s=>s.owner===group)?.prompt||item.uses[0].prompt,
            !item.digest?'缺图':item.keep?'已保留':''].filter(Boolean).join(' · '));
    }
    const quickGroups=new Map(),folded=new Set();
    function appendPage(){
        const limit=Math.min(offset+60,visible.length),fragment=document.createDocumentFragment();
        for(;offset<limit;offset++){
            const i=offset,item=visible[i],b=node('button','card');b.dataset.index=String(i);
            if(item.digest){
                b.append(thumbnail(item.digest));
                const meta=node('span','meta');meta.append(node('b','',labelOf(item)),node('small','chip',format(item.bytes)));b.append(meta);
                if(item.keep){const mark=node('span','keep mark');mark.title='已保留，快捷清理会跳过';mark.append(icon('star'));b.append(mark);}
                if(selecting)b.append(node('span','check'));
            }else{b.classList.add('missing');const note=node('span');note.append(icon('miss'),node('br'),item.uses[0].status==='removed'?'原图已删除':'原图未保存');b.append(note);b.disabled=!!selecting;}
            syncCard(b,i);
            if(selecting==='quick'){
                let first=true;
                for(const [id,name] of item.owners){
                    if(byOwner.has(group)&&group!==id)continue;
                    let section=quickGroups.get(id);
                    if(!section){
                        const wrap=node('section','grpwrap'),head=node('div','grp'),toggle=node('button','name-toggle'),check=node('button','gc'),arrow=node('button','cv');
                        toggle.append(avatar(byOwner.get(id)?.cover),node('b','',name));arrow.append(icon('fwd'));
                        section=node('div','grid');wrap.append(head,section);fragment.append(wrap);
                        const items=groupItems.filter(i=>i.owners.has(id)),count=node('span','',measure(items));
                        check.setAttribute('role','checkbox');check.setAttribute('aria-label','选择'+name+'的候选图片');
                        const syncFold=()=>{const closed=folded.has(id);section.hidden=closed;head.classList.toggle('closed',closed);
                            toggle.setAttribute('aria-expanded',String(!closed));arrow.setAttribute('aria-label',(closed?'展开':'折叠')+name);};
                        toggle.onclick=arrow.onclick=()=>{if(folded.has(id))folded.delete(id);else folded.add(id);syncFold();};
                        check.onclick=()=>{const on=items.some(i=>!picked.has(i.digest));for(const i of items){if(on)picked.add(i.digest);else picked.delete(i.digest);}renderGrid();};
                        syncFold();head.append(toggle,count,check,arrow);quickGroups.set(id,{section,items,check});
                    }else section=section.section;
                    if(first){section.append(b);first=false;}
                    else{const copy=b.cloneNode(true);thumbs.observe(copy.querySelector('img'));section.append(copy);}
                }
            }else fragment.append(b);
        }
        grid.append(fragment);el('moreImages').hidden=offset>=visible.length;
    }
    grid.onclick=e=>{
        const b=e.target.closest('.card');if(!b||saving)return;
        const i=Number(b.dataset.index),item=visible[i];
        if(!selecting){openImage(i).catch(message);return;}
        if(!item.digest)return;
        if(picked.has(item.digest))picked.delete(item.digest);else picked.add(item.digest);
        if(el('onlyPicked').checked)renderGrid();else{for(const copy of grid.querySelectorAll('[data-index="'+i+'"]'))syncCard(copy,i);updateSelection();}
    };
    el('moreImages').onclick=appendPage;
    new IntersectionObserver(([e])=>{if(e.isIntersecting&&!el('moreImages').hidden)appendPage();},{root:document.querySelector('.gallery-scroll')}).observe(el('moreImages'));
    function setBlur(value){el('blur').replaceChildren(icon(value?'eyeoff':'eye'));el('blur').classList.toggle('on',value);document.body.classList.toggle('blur',value);el('blur').setAttribute('aria-pressed',String(value));}
    setBlur(disk.getItem('__rph_gallery_blur_default')!=='off'||disk.getItem('__rph_gallery_blur_last')!=='off');
    el('blur').onclick=()=>{const value=!document.body.classList.contains('blur');setBlur(value);disk.setItem('__rph_gallery_blur_last',value?'on':'off');};
    function updateSelection(){
        const exporting=selecting==='export';
        for(const key of ['stars','export','blur','deleteMenuButton','moreMenuButton'])el(key).hidden=!!selecting||group==='storage';
        if(!entries.length){el('blur').hidden=true;el('moreMenuButton').hidden=true;}
        for(const key of ['stars','export','deleteMenuButton'])el(key).disabled=!entries.length;
        el('back').hidden=!!selecting;el('switchGroup').hidden=!selecting;
        for(const key of ['all','cancel','dock'])el(key).hidden=!selecting;
        el('zip').hidden=!exporting;el('filterPicked').hidden=saving||(!exporting&&selecting!=='delete');
        el('deletePicked').hidden=!deleting();el('deletePicked').disabled=saving||!picked.size;
        el('quickSummary').hidden=selecting!=='quick';
        el('set').hidden=el('unset').hidden=selecting!=='keep';
        if(selecting==='quick'){updateGoal();for(const {items,check} of quickGroups.values()){
            const n=items.filter(i=>picked.has(i.digest)).length,state=n===items.length?'true':n?'mixed':'false';
            check.setAttribute('aria-checked',state);check.classList.toggle('part',state==='mixed');check.replaceChildren(...(state==='true'?[icon('check')]:[]));
        }}
        el('pack').hidden=el('packCancel').hidden=!(saving&&exporting);
        el('selectionTotal').hidden=saving&&exporting;if(saving&&exporting)el('zip').hidden=true;
        if(!selecting)return;
        const selectable=groupItems.filter(i=>i.digest);
        el('all').textContent=selectable.length&&selectable.every(i=>picked.has(i.digest))?'取消全选':'全选';
        el('all').disabled=!selectable.length||saving;el('onlyPicked').disabled=saving;
        el('picked').textContent=(selecting==='quick'?'删除 ':'已选 ')+picked.size+' 张';
        el('pickedBytes').textContent=format(entries.reduce((n,i)=>n+(picked.has(i.digest)?i.bytes:0),0));
        el('zip').disabled=el('set').disabled=el('unset').disabled=!picked.size||saving;
    }
    function selection(mode){
        const focus=mode?'cancel':selecting==='export'?'export':deleting()?'deleteMenuButton':'stars';
        selecting=mode;picked.clear();el('onlyPicked').checked=false;el('status').textContent='';
        if(mode==='export'){
            exportGroup=group;
            for(const item of groupItems)if(item.digest)picked.add(item.digest);
        }
        renderGrid();(mobile.matches&&!mode?el('moreMenuButton'):el(focus)).focus();
    }
    el('stars').onclick=()=>selection('keep');el('export').onclick=()=>selection('export');
    el('cancel').onclick=()=>{if(controller)controller.abort();else if(!saving)selection(null);};
    const onlyPicked=el('onlyPicked');
    onlyPicked.onchange=renderGrid;
    let dragStart,dragValue;
    onlyPicked.onpointerdown=e=>{
        dragValue=undefined;if(!e.isPrimary||e.button!==0)return;
        dragStart=e.clientX;onlyPicked.setPointerCapture(e.pointerId);
    };
    onlyPicked.onpointerup=e=>{
        if(e.isPrimary&&dragStart!==undefined&&Math.abs(e.clientX-dragStart)>=5)dragValue=e.clientX>dragStart;
        dragStart=undefined;
    };
    onlyPicked.onpointercancel=()=>{dragStart=dragValue=undefined;};
    onlyPicked.onclick=e=>{
        if(e.detail&&dragValue!==undefined)onlyPicked.checked=dragValue;
        dragValue=undefined;
    };
    el('all').onclick=()=>{
        const ids=groupItems.filter(i=>i.digest).map(i=>i.digest),remove=ids.every(id=>picked.has(id));
        for(const id of ids){if(remove)picked.delete(id);else picked.add(id);}
        if(el('onlyPicked').checked)renderGrid();else{for(const b of grid.querySelectorAll('.card'))syncCard(b,Number(b.dataset.index));updateSelection();}
    };
    function exportError(e){
        return controller?.signal.aborted||e.name==='AbortError'||e.message==='已取消选择文件'?'已取消导出':e.message||String(e);
    }
    el('zip').onclick=async()=>{
        if(saving||controller||!picked.size)return;
        const items=entries.filter(i=>picked.has(i.digest));
        if(items.reduce((sum,i)=>sum+i.bytes,0)>2000000000&&!confirm('所选原图超过 2 GB，建议分角色导出。继续导出？'))return;
        controller=new AbortController();saving=true;updateSelection();el('packStatus').textContent='等待保存文件…';el('packBar').removeAttribute('value');
        try{
            const result=await RPGalleryExport.zip(items,exportGroup,api.getOriginal,controller.signal,
                (at,total,bytes)=>{el('packStatus').textContent='正在打包 '+at+' / '+total+' · '+format(bytes);el('packBar').max=total;el('packBar').value=at;});
            selection(null);el('status').textContent='已导出 '+result.written+' 张'+(result.skipped?'，跳过 '+result.skipped+' 张缺图':'');
        }catch(e){message(exportError(e));}finally{controller=null;saving=false;updateSelection();}
    };
    el('packCancel').onclick=()=>controller?.abort();
    async function saveMarks(value){
        if(saving||!picked.size)return;saving=true;updateSelection();
        try{
            const count=picked.size,marks=await api.setKept([...picked],value);
            for(const item of entries)item.keep=!!marks[item.digest];
            selection(false);el('status').textContent=(value?'已设为保留 ':'已取消保留 ')+count+' 张';
        }catch(e){message(e);}finally{saving=false;updateSelection();}
    }
    el('set').onclick=()=>saveMarks(true);el('unset').onclick=()=>saveMarks(false);
    async function refresh(){
        const version=++listVersion;
        const [list,covers]=await Promise.all([api.gallery(),api.cardCovers(window.frameElement?.cards)]);
        if(version!==listVersion)return;
        entries=list;byOwner=new Map();
        for(const item of entries)for(const [id,name] of item.owners){
            if(!byOwner.has(id))byOwner.set(id,{name,cover:covers.get(id),items:[]});
            if(item.digest)byOwner.get(id).items.push(item);
        }
        if(!['all','missing','search','storage'].includes(group)&&!byOwner.has(group))group='all';
        const available=new Set(originalItems().map(i=>i.digest));for(const id of picked)if(!available.has(id))picked.delete(id);
        if(group==='missing'&&!entries.some(entry=>!entry.digest))group='all';
        renderRail();renderGrid();
        if(el('resultDialog').open&&jobs.state?.id===resultId)showResult(jobs.state);
    }
    let usageRequest,checkedAt=0,cloudCategories,storageVersion=0;
    const checkedTime=()=>checkedAt?'上次检查 '+new Date(checkedAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'正在检查…';
    const defaultBlur=()=>disk.getItem('__rph_gallery_blur_default')!=='off';
    function syncBlurSetting(){el('storageBlur').checked=el('menuBlur').checked=defaultBlur();}
    for(const id of ['storageBlur','menuBlur'])el(id).onchange=e=>{
        disk.setItem('__rph_gallery_blur_default',e.target.checked?'on':'off');syncBlurSetting();host.dispatchEvent(new Event('gallery-default-blur'));
    };
    syncBlurSetting();window.addEventListener('storage',syncBlurSetting);
    function storageRow(label,value,tone){
        const r=node('div','ln');if(tone){const dot=node('i');dot.style.background='rgb(var(--'+tone+'-500))';r.append(dot);}
        r.append(label,node('span','',value));return r;
    }
    let cloudMode='none';
    function cloudState(mode){
        cloudMode=mode;
        el('cloudCapacity').hidden=mode==='none';el('cloudBox').hidden=mode!=='full';
        el('basicBox').hidden=mode!=='basic';el('offlineBox').hidden=mode!=='none';el('r2Bar').hidden=mode!=='full';
        el('meterName').textContent=mode==='basic'?'私人站点':'私人站点 R2';
        if(mode==='basic')el('meterName').append(node('span','vpill','基础版'));
        updateSyncLabel();
    }
    function updateSyncLabel(){
        const confirmed=cloudMode==='basic'&&host.RPPrivateSync?.synced;
        el('cloudUsage').classList.toggle('ok',!!confirmed);
        if(cloudMode==='basic')el('cloudUsage').textContent=confirmed?'● 已同步':'待同步';
    }
    host.addEventListener('rph-sync-status',updateSyncLabel);
    window.addEventListener('pagehide',()=>host.removeEventListener('rph-sync-status',updateSyncLabel));
    for(const id of ['enablePictures','connectCloud'])el(id).onclick=e=>{
        if(!window.frameElement)return;
        e.preventDefault();window.frameElement.dispatchEvent(new CustomEvent('gallery-cloud',{detail:id==='enablePictures'?'deploy.html#r2':'private.html'}));
    };
    function usage(){
        const session=host.RPPrivateAPI.session();
        cloudState(!session?.account||session.detached?'none':session.storage==='basic'?'basic':'full');
        if(cloudMode==='none'){cloudBytes=null;el('menuUsage').textContent='';return;}
        if(usageRequest)return usageRequest;
        usageRequest=host.RPPrivateAPI.request(session,'/storage/usage').then(({bytes,categories,storage})=>{
            const current=host.RPPrivateAPI.session();
            if(!current||current.site!==session.site||current.account!==session.account||current.detached)return;
            if(storage==='basic'||storage==='full'){
                if(current.storage!==storage)host.RPPrivateAPI.save({...current,storage});
                if(storage!==cloudMode)cloudState(storage);
            }
            cloudBytes=bytes;cloudCategories=categories;checkedAt=Date.now();
            if(cloudMode==='basic'){
                el('usageTime').textContent='图片只存本机 · '+checkedTime();
                el('basicBytes').textContent=el('menuUsage').textContent=format(categories?categories.saves+categories.imports:bytes);
                const pic=storageRow('图片','—'),note=node('small','','只存本机');note.append(node('span','desktop-note','，不上云'));
                pic.prepend(node('i','local-dot'));pic.insertBefore(note,pic.lastElementChild);
                el('basicRows').replaceChildren(storageRow('存档',categories?format(categories.saves):'未提供','green'),storageRow('迁入档案',categories?format(categories.imports):'未提供','amber'),pic);
                return;
            }
            el('cloudUsage').textContent=format(bytes)+' / 10 GB';el('menuUsage').textContent=el('r2Bytes').textContent=format(bytes);
            document.body.style.setProperty('--used',Math.min(100,bytes/1e8)+'%');el('usageTime').textContent='8 GB 处提醒 · '+checkedTime();
            el('cloudRows').replaceChildren(...[['images','图片','primary'],['saves','存档','green'],['imports','迁入档案','amber']].map(([key,name,tone])=>storageRow(name,cloudCategories?format(cloudCategories[key]):'旧站未提供明细',tone)));
        }).catch(()=>{cloudBytes=null;el('basicBytes').textContent=el('r2Bytes').textContent='暂时无法读取';el('cloudRows').replaceChildren();el('basicRows').replaceChildren();
            if(cloudMode==='full')el('cloudUsage').textContent='暂时无法读取';el('usageTime').textContent='上次检查失败';})
          .finally(()=>{usageRequest=null;});
        return usageRequest;
    }
    async function refreshStorage(){
        const version=++storageVersion;
        const [local]=await Promise.all([RPGalleryStorage.sizes(host),usage()]);
        if(version!==storageVersion||group!=='storage')return;
        checkedAt=Date.now();el('galleryCount').textContent=checkedTime();el('estimate').textContent=local.reported==null?'':'浏览器报告 '+format(local.reported);
        const labels={current:'图片原件',others:'其他进度的图片',thumbs:'缩略图',points:'命名存档点',sync:'同步缓存',mirror:'APK 额外副本'};
        el('localRows').replaceChildren(...Object.entries(labels).map(([key,name])=>{
            const row=storageRow(name,local[key]==null?'未提供':format(local[key]));
            if(key==='mirror')row.insertBefore(node('small','',host.RPLocalNative?.enabled()?'已开启':'已关闭'),row.lastElementChild);
            return row;
        }));
    }
    el('refreshUsage').onclick=usage;el('refreshStorage').onclick=()=>refreshStorage().catch(message);
    el('refresh').onclick=()=>{closeMenus();refresh().catch(message);void usage();};
    el('showStorage').onclick=()=>{closeMenus();navigate('storage');};
    el('storageClean').onclick=()=>openTarget();
    async function showPlaces(item,ticket){
        const uses=item.uses.slice(0,3),histories=new Map();
        for(const s of uses)if(!histories.has(s.story))histories.set(s.story,host.RPHubStorage?.getScopedStoredValue('chat',s.story));
        const places=await Promise.all(uses.map(async s=>{
            const chat=await histories.get(s.story),pos=Array.isArray(chat)?chat.findIndex(m=>String(m.id)===String(s.message)):-1;
            const branch=s.story===s.owner?'主线':'分支';
            return (s.name||'角色')+' · '+branch+' · '+(pos<0?'消息 '+s.message:'第 '+(pos+1)+' 条消息');
        }));
        if(ticket===viewVersion)el('places').textContent='出现 '+item.uses.length+' 处：'+places.join(' / ')+(item.uses.length>3?' …':'');
    }
    async function openImage(i){
        const item=visible[i];if(!item)return;
        opened=item;const ticket=++viewVersion,s=item.uses.find(s=>s.owner===group)||item.uses[0];
        releaseOriginal();el('viewerStatus').textContent='';el('places').textContent='';
        el('imageTitle').textContent=[...new Set(item.owners.values())].join('、');el('position').textContent=(i+1)+' / '+visible.length;
        el('mobilePosition').textContent=el('position').textContent;
        el('prev').disabled=i===0;el('next').disabled=i+1===visible.length;
        el('prompt').textContent=s.prompt;el('prompt').classList.remove('expanded');el('expandPrompt').textContent='展开';
        el('imageInfo').replaceChildren();
        const fields=[['画风',s.plan?.style],['模型',s.plan?.model||s.plan?.params?.model],['大小',item.bytes?format(item.bytes):''],['生成',item.created?new Date(item.created).toLocaleString('zh-CN'):'']];
        for(const [label,value] of fields){const dd=node('dd','',value||'—');if(label==='大小')dd.dataset.size='';el('imageInfo').append(node('dt','',label),dd);}
        for(const id of ['originalImage','saveOriginal','removeImage','restoreImage','legacyLabel'])el(id).hidden=true;
        el('missing').textContent='读取原图…';if(!viewer.open)viewer.showModal();
        updatePromptToggle();void showPlaces(item,ticket).catch(message);
        const blob=item.digest?await api.getOriginal(item.digest):null;if(ticket!==viewVersion)return;
        if(blob){
            const u=originalUrl=URL.createObjectURL(blob),img=el('originalImage'),link=el('saveOriginal');
            originalBlob=blob;img.alt=s.prompt||'原图';img.onload=()=>{if(ticket===viewVersion)el('imageInfo').querySelector('[data-size]').textContent=format(blob.size)+' · '+img.naturalWidth+' × '+img.naturalHeight;};img.src=u;
            img.hidden=link.hidden=el('removeImage').hidden=false;el('missing').textContent='';
        }else{
            const gone=s.status==='removed'||(item.digest&&host.RPImageRemovals.slot(s,host.RPImageRemovals.known()).status==='removed');
            el('missing').textContent=gone?'原图已删除，可在聊天中点重绘':'原图未保存';
            el('restoreImage').hidden=gone;el('legacyLabel').hidden=gone||!s.legacyQuery;
        }
    }
    el('saveOriginal').onclick=async()=>{
        if(!originalBlob||controller)return;
        controller=new AbortController();el('saveOriginal').disabled=true;
        const item=opened;
        try{
            await RPGalleryExport.original(originalBlob,item.owners.get(group)||item.owners.values().next().value,item.digest,controller.signal);
            if(opened===item)el('viewerStatus').textContent='原图已导出';
        }catch(e){if(opened===item)message(exportError(e));}finally{controller=null;el('saveOriginal').disabled=false;}
    };
    el('mobileClose').onclick=()=>viewer.close();
    function updatePromptToggle(){
        const prompt=el('prompt');el('expandPrompt').hidden=!prompt.classList.contains('expanded')&&prompt.scrollHeight<=prompt.clientHeight;
    }
    new ResizeObserver(()=>{if(viewer.open)updatePromptToggle();}).observe(el('prompt'));
    el('expandPrompt').onclick=()=>{const expanded=el('prompt').classList.toggle('expanded');el('expandPrompt').textContent=expanded?'收起':'展开';};
    function step(n){if(opened)openImage(visible.indexOf(opened)+n).catch(message);}
    el('prev').onclick=()=>step(-1);el('next').onclick=()=>step(1);el('close').onclick=()=>viewer.close();
    viewer.onclose=()=>{opened=null;++viewVersion;releaseOriginal();};
    viewer.onkeydown=e=>{if(e.target.tagName==='INPUT')return;if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1);};
    let start;const stage=document.querySelector('.stage');
    stage.ontouchstart=e=>{start=e.touches.length===1?e.touches[0]:null;};
    stage.ontouchend=e=>{if(!start)return;const t=e.changedTouches[0],dx=t.clientX-start.clientX;
        if(Math.abs(dx)>50 && Math.abs(dx)>1.5*Math.abs(t.clientY-start.clientY))step(dx<0?1:-1);start=null;};
    async function restored(s,blob){
        await api.resolve(s,s.plan,null,{original:new host.Blob([blob],{type:blob.type})});changeParent(s);viewer.close();await refresh();el('status').textContent='已保存原文件';
    }
    el('restoreImage').onclick=()=>el('originalFile').click();
    el('originalFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(f&&opened)try{await restored(opened.uses[0],f);}catch(err){message(err);}};
    el('readLegacy').onclick=async()=>{
        const slot=opened?.uses[0];if(!slot?.legacyQuery)return;
        try{
            const url=new URL(el('legacySite').value);if(url.protocol!=='https:'||url.username||url.password)throw Error('请填写原站 HTTPS 地址');
            const res=await fetch(url.origin+'/api/rp-image?'+slot.legacyQuery,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
            if(!res.ok)throw Error('旧站未返回原图，可从文件补回。');await restored(slot,await res.blob());
        }catch(e){message(e);}
    };
    el('removeImage').onclick=()=>{if(opened?.digest)confirmImages([opened]);};
    const menus=[['deleteMenu','deleteMenuButton'],['moreMenu','moreMenuButton']];
    function closeMenus(){for(const [id] of menus)if(el(id).open)el(id).close();}
    function positionMenu(id,trigger){
        const rect=el(trigger).getBoundingClientRect(),d=el(id);
        d.style.setProperty('--menu-top',(rect.bottom+10)+'px');d.style.setProperty('--menu-right',Math.max(8,innerWidth-rect.right)+'px');
    }
    for(const [id,trigger] of menus){
        const d=el(id),button=el(trigger);
        button.onclick=()=>{closeMenus();if(id==='deleteMenu'){el('deleteHint').textContent=(cloudMode==='full'?'本机和私人站点一起删除。':'从本机删除。')+'已保留的图会标出星标。';}positionMenu(id,trigger);d.showModal();button.setAttribute('aria-expanded','true');};
        d.onclose=()=>button.setAttribute('aria-expanded','false');
        window.addEventListener('resize',()=>{if(d.open)positionMenu(id,trigger);});
    }
    for(const d of document.querySelectorAll('dialog:not(#imageView)'))d.addEventListener('click',e=>{
        if(e.target!==d)return;const r=d.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();
    });
    el('manual').onclick=()=>{closeMenus();selection('delete');};
    el('mobileStars').onclick=()=>{closeMenus();selection('keep');};el('mobileExport').onclick=()=>{closeMenus();selection('export');};
    let targetLabel='';
    const targetValue=()=>el('targetForm').elements.goal.value;
    function openTarget(){
        closeMenus();const s=host.RPPrivateAPI.session(),under=el('target').querySelector('[value="under"]');
        under.closest('label').hidden=!s?.account||!!s.detached||cloudMode!=='full';
        el('targetForm').elements.goal.value=!under.closest('label').hidden&&cloudBytes>8e9?'under':'1';
        el('targetCurrent').textContent=cloudBytes==null?'':'当前 '+format(cloudBytes);
        el('targetDelta').textContent=cloudBytes>8e9?'约 '+format(cloudBytes-8e9):'';
        updateTargetInput();el('targetError').textContent='';el('targetDialog').showModal();
    }
    el('quick').onclick=openTarget;
    function updateTargetInput(){
        const custom=targetValue()==='custom';el('customMB').readOnly=!custom;el('customMB').required=custom;
    }
    el('target').onchange=updateTargetInput;
    el('customMB').onfocus=()=>{el('targetForm').elements.goal.value='custom';updateTargetInput();};
    el('targetCancel').onclick=()=>el('targetDialog').close();
    const chosenBytes=()=>oldest.reduce((n,i)=>n+(picked.has(i.digest)?i.bytes:0),0);
    function updateGoal(){
        const bytes=chosenBytes(),gap=goal-bytes,more=oldest.some(i=>!candidates.has(i.digest));
        el('targetSummary').textContent='已选 '+picked.size+' 张 · 可腾出 '+format(bytes);el('goalBytes').textContent='目标 '+format(goal);
        el('goalBar').firstElementChild.style.width=Math.min(100,100*bytes/goal)+'%';
        el('shortfall').hidden=gap<=0;el('shortfall').firstElementChild.textContent='还差 '+format(Math.max(0,gap))+(more?'':'，可选原图不足');
        el('topUp').hidden=gap<=0||!more;
    }
    function fillGoal(){
        let bytes=chosenBytes();
        for(const i of oldest){
            if(bytes>=goal)break;
            if(candidates.has(i.digest))continue;
            candidates.add(i.digest);picked.add(i.digest);bytes+=i.bytes;
        }
        renderGrid();
    }
    el('topUp').onclick=fillGoal;
    el('targetForm').onsubmit=async e=>{
        e.preventDefault();
        try{
            const target=targetValue();targetLabel=target==='under'?'降到 8 GB 以下':'腾出 '+(target==='custom'?el('customMB').value+' MB':target+' GB');
            if(target==='under'){await usage();if(cloudBytes==null)throw Error('暂时无法读取私人站点用量');}
            goal=target==='under'?cloudBytes-8e9:target==='custom'?Math.round(el('customMB').valueAsNumber*1e6):Number(target)*1e9;
            if(!Number.isSafeInteger(goal)||goal<=0)throw Error(target==='under'?'用量已在 8 GB 以内':'请输入有效的清理大小');
            await refresh();if(!el('targetDialog').open)return;
            oldest=originalItems().filter(i=>!i.keep).sort((a,b)=>a.created-b.created||a.digest.localeCompare(b.digest));
            candidates.clear();folded.clear();el('targetDialog').close();navigate('all');selection('quick');fillGoal();
        }catch(err){el('targetError').textContent=err.message;}
    };
    let confirmed=[];
    el('deletePicked').onclick=()=>{
        confirmImages((selecting==='quick'?oldest:entries).filter(i=>i.digest&&picked.has(i.digest)));
    };
    function confirmImages(items){
        confirmed=items;if(!confirmed.length)return;
        const refs=new Map();
        for(const item of confirmed)for(const [id,name] of item.owners){
            if(!refs.has(id))refs.set(id,{name,images:0,uses:0});
            const ref=refs.get(id);ref.images++;ref.uses+=item.uses.filter(s=>s.owner===id).length;
        }
        const keptCount=confirmed.filter(i=>i.keep).length;
        el('confirmTitle').textContent='删除 '+confirmed.length+' 张原图？';el('confirmDelete').textContent='删除 '+confirmed.length+' 张';
        el('confirmCount').textContent='共 '+format(confirmed.reduce((n,i)=>n+i.bytes,0))+'，'+(cloudMode==='full'?'本机和私人站点一起删除。':'从本机删除。')+'引用它们的楼层和命名存档点会显示缺图，删除后不能恢复。';
        const rows=[...refs.values()].map(r=>[r.name,r.images+' 张 · '+r.uses+' 处']);rows.push(['其中已保留',keptCount+' 张']);
        el('confirmPlaces').replaceChildren(...rows.map(([name,stats])=>{const r=node('div');r.append(node('em','',name),node('span','',stats));return r;}));
        el('confirmDialog').showModal();
    }
    el('confirmBack').onclick=()=>el('confirmDialog').close();
    el('confirmDelete').onclick=async()=>{
        const button=el('confirmDelete');button.disabled=true;
        try{await jobs.start(confirmed.map(i=>i.digest),selecting==='quick');el('confirmDialog').close();if(viewer.open)viewer.close();selection(null);}
        catch(e){el('confirmDialog').close();message(e);}
        finally{button.disabled=false;confirmed=[];}
    };
    const busyJob=s=>s && ['running','paused'].includes(s.status);
    let previousStatus,resultId;
    function showResult(s){
        if(!s)return;resultId=s.id;
        const active=busyJob(s);
        el('resultTitle').textContent=(active?'删除进度':s.status==='cancelled'?'已取消，已删除 ':'已删除 ')+(active?'':s.done+' 张');
        const delta=s.cloudDelta;
        el('resultInfo').textContent=delta!=null?'私人站点用量'+(delta>=0?'减少 ':'增加 ')+format(Math.abs(delta))+'（'+format(s.before)+' → '+format(s.before-delta)+'）。':'已处理 '+format(s.bytesProcessed)+' 原图。';
        if(s.skipped)el('resultInfo').textContent+=' 已跳过 '+s.skipped+' 张保留图片。';
        clear(el('failedRows'));el('failedRows').hidden=!s.failed.length;
        const items=new Map(entries.filter(i=>i.digest).map(i=>[i.digest,i]));
        for(const failure of s.failed){
            const item=items.get(failure.digest),row=node('div','fl'),label=node('em','',item?[...item.owners.values()].join('、')+' · '+format(item.bytes):failure.digest.slice(0,12));
            label.append(node('small','',failure.reason));if(item)row.append(thumbnail(item.digest));row.append(label);el('failedRows').append(row);
        }
        el('retryFailed').hidden=active||!s.failed.length;el('retryFailed').textContent='重试 '+s.failed.length+' 张';
        if(!el('resultDialog').open)el('resultDialog').showModal();
    }
    function renderJob(){
        const s=jobs.state;el('jobPanel').hidden=!busyJob(s);el('deleteMenuButton').disabled=el('storageClean').disabled=!!busyJob(s);
        if(!s){previousStatus=null;return;}
        const running=s.status==='running',paused=s.status==='paused';
        const label=running?s.stopping?'正在结束当前图片':'正在删除':
            ({network:'等待网络',connection:'连接中断，已暂停',failures:'连续失败，已暂停',interrupted:'上次删除未完成'})[s.reason]||'删除已暂停';
        el('jobTitle').textContent=label+' '+s.at+' / '+s.total;
        const seconds=Math.max(1,Math.ceil(s.remainingMs/1000));
        el('jobDetail').textContent='· 已处理 '+format(s.bytesProcessed)+' 原图'+(running?' · '+(s.remainingMs==null?'计算剩余时间中':'约剩 '+(seconds>=60?Math.ceil(seconds/60)+' 分钟':seconds+' 秒')):'');
        el('jobBar').max=s.total;el('jobBar').value=s.at;el('jobPause').textContent=paused?'继续':'暂停';
        el('jobPause').disabled=el('jobCancel').disabled=!!s.stopping||(running&&!jobs.controlling);
        el('jobFailures').hidden=!s.failed.length;el('jobFailures').textContent=s.failed.length+' 张失败';
        if(previousStatus==='running'&&!running){refresh().catch(message);void usage();}
        if(!busyJob(s)&&resultId!==s.id){closeMenus();showResult(s);}
        previousStatus=s.status;
    }
    el('jobFailures').onclick=()=>showResult(jobs.state);
    el('jobPause').onclick=async()=>{try{if(jobs.state.status==='paused')await jobs.resume();else await jobs.pause();}catch(e){message(e);}};
    el('jobCancel').onclick=async()=>{if(confirm('取消剩余删除？已经删除的原图无法恢复，其余原图会保留。'))try{await jobs.cancel();}catch(e){message(e);}};
    el('jobDismiss').onclick=()=>el('resultDialog').close();
    el('resultDialog').onclose=()=>{if(jobs.state?.id===resultId&&!busyJob(jobs.state))jobs.dismiss().catch(message);};
    function openProgress(){
        if(location.hash==='#clean'){
            document.body.classList.add('inside');
            Promise.resolve(usage()).then(()=>{if(!busyJob(jobs.state)&&!el('targetDialog').open)openTarget();}).catch(message);
        }else if(location.hash==='#progress'){
            document.body.classList.add('inside');if(jobs.state?.failed.length)showResult(jobs.state);
        }
    }
    openProgress();window.addEventListener('hashchange',openProgress);
    el('retryFailed').onclick=async()=>{try{await jobs.retryFailed();el('resultDialog').close();}catch(e){message(e);}};
    host.addEventListener('rph-image-job',renderJob);
    window.addEventListener('pagehide',()=>host.removeEventListener('rph-image-job',renderJob));
    renderJob();void refresh().catch(message);void usage();void host.RPImageThumbs.trim().catch(()=>{});
})();
