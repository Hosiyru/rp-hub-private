/* Compare immutable row references first. Only shared containers need their values opened. */
(() => {
    'use strict';
    const A=RPLocalArchive,hub='RPHubDB',table='store',cards='rp_hub_characters',templates='rp_hub_global_ui_templates';
    const globalBook='rp_hub_global_worldinfo',savedBook='__rph_book_version/',localView='rp_hub_last_active_char';
    const key=(...path)=>JSON.stringify(path);
    function same(a,b){
        if(a===b)return true;
        if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
        const fields=Object.keys(a);
        return fields.length===Object.keys(b).length&&fields.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
    }
    const conflict=(where='档案结构')=>{throw Object.assign(Error('同一张卡或共享设置有不同修改，已分别保留进度'),{code:'KEEP_BRANCH',where});};
    function pick(base,local,remote,where){
        if(same(local,base)||same(local,remote))return remote;
        if(same(remote,base))return local;
        return conflict(where);
    }
    const union=(...sets)=>[...new Set(sets.flatMap(s=>[...s]))];
    const keys=(...maps)=>union(...maps.map(m=>m.keys()));
    const field=k=>key(hub,table,k);
    const combined=(common,scoped)=>common.concat(Array.isArray(scoped)?scoped:[]);
    const decode=async(src,id)=>id===undefined?undefined:A.codec.decode(JSON.parse(await src.readBlock(id)));
    function ordered(base,local,remote,existing){
        const here=new Set(local),there=new Set(remote);
        const shared=base.filter(v=>existing.has(v)&&here.has(v)&&there.has(v));
        const sharedIds=new Set(shared),common=s=>s.filter(v=>sharedIds.has(v));
        const order=pick(shared,common(local),common(remote));
        const first=same(order,common(remote))?remote:local;
        return union(first,local,remote).filter(id=>existing.has(id));
    }
    async function layout(src){
        const rows=new Map(),owners=new Map(),schemas=new Map(),orders=new Map(),containers=new Map();
        const state=src.meta.state;
        const records=state.dbs.find(d=>d.name===hub)?.stores.find(s=>s.name===table)?.rows||[];
        const index=await decode(src,new Map(records).get(cards))||[];
        if(!Array.isArray(index)||index.some(c=>!c?.uuid)||new Set(index.map(c=>c.uuid)).size!==index.length)conflict();
        const instances=new Set(index.map(c=>c.uuid));
        const owner=story=>{
            if(typeof story!=='string')return;
            const id=story.split('__branch__',1)[0];
            if(instances.has(id)&&RPCardRecovery.belongs(story,id))return id;
            if(/^\d+$/.test(story))return index[Number(story)]?.uuid;
        };
        function put(path,val,id){
            const p=key(...path);
            if(rows.has(p))conflict();
            rows.set(p,val);if(id)owners.set(p,id);
        }
        for(const db of state.dbs){
            schemas.set(key(db.name),db.version);
            for(const store of db.stores){
                const {rows:entries,...schema}=store;
                schemas.set(key(db.name,store.name),schema);
                for(const [k,id] of entries){
                    const path=[db.name,store.name,k],normalized=typeof k==='string'?k.replace(/^silly_tavern_/,'rp_hub_'):'';
                    if(db.name===hub&&store.name===table){
                        if([cards,templates,'__rph_deleted_cards','__rph_restored_cards','rp_hub_token_usage_history'].includes(k)){
                            const values=k===cards?index:await decode(src,id);
                            if(!Array.isArray(values))conflict();
                            const order=[];containers.set(key(...path),true);
                            for(const item of values){
                                const ident=k===cards?item.uuid:k===templates?item.id:k==='rp_hub_token_usage_history'?(item.id??key(item.timestamp,item.model,item.type)):item;
                                if(typeof ident!=='string'&&typeof ident!=='number')conflict();
                                order.push(ident);
                                if(k===templates){
                                    const {runtimeByCharacter,...definition}=item;put([...path,ident],definition);
                                    for(const [story,value] of Object.entries(runtimeByCharacter||{}))put([...path,ident,story],value,owner(story));
                                }else put([...path,ident],item,k===cards||k.startsWith('__rph_')?ident:null);
                            }
                            orders.set(key(...path),order);continue;
                        }
                    }
                    let who;
                    if([hub,'SillyTavernDB'].includes(db.name))who=owner(RPCardRecovery.scoped(normalized)?.story);
                    if(db.name.startsWith('fate-moment-rebuild@'))who=owner(db.name.slice('fate-moment-rebuild@'.length));
                    if(db.name==='RPImageLibrary'&&store.name==='slots')who=owner(JSON.parse(k)[0]);
                    put(path,id,who);
                }
            }
        }
        for(const [k,v] of state.storage)put([null,k],v,owner(RPCardRecovery.scoped(k)?.story));
        return {rows,owners,schemas,orders,containers,index};
    }
    async function assemble(sources,{branch,baseId,localDevice,remoteDevice,localPlatform,remotePlatform,received,remoteTime,resolve,expected}){
        const [base,local,remote]=sources, parts=await Promise.all(sources.map(layout)), added=Object.create(null);
        const save=v=>A.remember(added,v);
        const catalogs=sources.map(s=>new Set(s.meta.blocks.map(([id])=>id)));
        const sourceFor=id=>sources[catalogs.findIndex(m=>m.has(id))];
        const readBlock=async id=>{
            if(Object.hasOwn(added,id))return added[id];
            const src=sourceFor(id);if(!src)throw Error('合并来源缺少数据块');
            const text=await src.readBlock(id);if(await A.codec.hash(text)!==id)throw Error('合并来源摘要不符');
            return text;
        };
        // Opening older cards assigns createdAt on each device. A migration timestamp
        // and empty default lists carry no independent story progress.
        for(const original of parts[0].index){
            const k=key(hub,table,cards,original.uuid),copies=parts.map(p=>p.rows.get(k)).filter(Boolean);
            if(!original.createdAt){
                const dates=copies.map(c=>c.createdAt).filter(Number.isFinite);
                if(dates.length)for(const c of copies)c.createdAt=Math.min(...dates);
            }
            for(const name of ['worldInfo','regexScripts','recentGenerationTimes','uiTemplates']){
                if(original[name]===undefined&&copies.some(c=>Array.isArray(c[name])))
                    for(const c of copies)if(c[name]===undefined)c[name]=[];
            }
        }
        const rowKeys=keys(...parts.map(p=>p.rows)), byCard=new Map();
        for(const k of rowKeys){
            const owner=parts.map(p=>p.owners.get(k)).filter(Boolean);
            if(new Set(owner).size>1)conflict();
            if(owner.length){if(!byCard.has(owner[0]))byCard.set(owner[0],[]);byCard.get(owner[0]).push(k);}
        }
        for(const changes of byCard.values()){
            const changed=(a,b)=>changes.some(k=>!same(parts[a].rows.get(k),parts[b].rows.get(k)));
            if(changed(0,1)&&changed(0,2)&&changed(1,2))conflict('角色资料 '+changes.filter(k=>!same(parts[0].rows.get(k),parts[1].rows.get(k))||!same(parts[0].rows.get(k),parts[2].rows.get(k))).slice(0,4).join('、'));
        }
        const result=new Map(), get=(p,k)=>parts[p].rows.get(k);
        const choice=remote.manifest.book;
        let book=choice?structuredClone(choice):undefined;
        const bookKey=field(globalBook), books=parts.map(p=>p.rows.get(bookKey));
        let chosen;
        if(resolve){
            if(!book||book.chosen||!same(book,expected)||!book.options.some(o=>o.hash===resolve))throw Error('世界书候选已变化，请重新查看');
            chosen=resolve;book.chosen=resolve;
        }else if(book&&!book.chosen){
            chosen=book.common;
            if(local.manifest.book?.id!==book.id&&books[1]!==books[0]&&books[1]!==book.common)addOption(books[1],localDevice,received,localPlatform);
        }else if(book?.chosen && base.manifest.book?.id!==book.id && book.options.some(o=>o.hash===books[1])){
            chosen=books[2];
        }else if(books[1]!==books[0]&&books[2]!==books[0]&&books[1]!==books[2]){
            const empty=await save([]), common=books[0]||empty;
            const names=new Set();
            for(const [id,changes] of byCard){
                if(changes.some(k=>!same(get(0,k),get(1,k))||!same(get(0,k),get(2,k)))){
                    const card=parts.flatMap(p=>p.index).find(c=>c.uuid===id);if(card?.name)names.add(String(card.name).slice(0,100));
                }
            }
            book={id:await A.codec.hash(key(branch,baseId,common)),common,options:[],cards:[...names].slice(0,4)};
            addOption(books[2]||empty,remoteDevice,remoteTime,remotePlatform);addOption(books[1]||empty,localDevice,received,localPlatform);chosen=common;
        }else chosen=pick(...books);
        function addOption(hash,device,time,platform){
            if(!hash||book.options.some(o=>o.hash===hash))return;
            book.options.push({hash,device:device||'',time,...(platform?{platform}:{})});
        }
        for(const k of rowKeys){
            const path=JSON.parse(k);
            if(path[0]===hub&&path[1]===table){
                if(path[2]===globalBook||String(path[2]).startsWith(savedBook))continue;
                if([localView,'rp_hub_worldinfo','rp_hub_regex'].includes(path[2])){
                    const v=get(2,k)??get(1,k);if(v!==undefined)result.set(k,v);continue;
                }
            }
            const v=pick(get(0,k),get(1,k),get(2,k),k);if(v!==undefined)result.set(k,v);
        }
        if(chosen)result.set(bookKey,chosen);
        if(book&&!book.chosen)for(const hash of [book.common,...book.options.map(o=>o.hash)])result.set(field(savedBook+hash),hash);
        for(const k of keys(...parts.map(p=>p.containers))){
            const path=JSON.parse(k), present=pick(...parts.map(p=>p.containers.get(k)));
            const items=new Map();
            for(const [row,value] of result){
                const p=JSON.parse(row);
                if(p.length<=3||p[0]!==path[0]||p[1]!==path[1]||p[2]!==path[2])continue;
                result.delete(row);
                if(p.length===4)items.set(p[3],structuredClone(value));
            }
            // Runtime records are keyed independently from template definitions.
            if(path[2]===templates){
                for(const row of rowKeys){
                    const p=JSON.parse(row);if(p[0]!==hub||p[2]!==templates||p.length!==5)continue;
                    const v=pick(...parts.map(part=>part.rows.get(row)));
                    if(v!==undefined){const item=items.get(p[3]);if(!item)conflict();(item.runtimeByCharacter||={})[p[4]]=v;}
                }
            }
            if(!present){if(items.size)conflict();continue;}
            const orders=parts.map(p=>p.orders.get(k)||[]);
            const ord=path[2]==='rp_hub_token_usage_history'?[...items.keys()].sort((a,b)=>items.get(b).timestamp-items.get(a).timestamp):ordered(...orders,items);
            result.set(k,await save(ord.map(id=>items.get(id))));
        }
        const readResult=k=>decode({readBlock},result.get(field(k)));
        const mergedCards=await readResult(cards);
        if(mergedCards?.length){
            const remoteIndex=await decode(remote,parts[2].rows.get(field(localView)));
            const remoteCard=parts[2].index[remoteIndex??0]?.uuid;
            const index=Math.max(0,mergedCards.findIndex(c=>c.uuid===remoteCard));
            result.set(field(localView),await save(index));
            for(const [global,view,property] of [[globalBook,'rp_hub_worldinfo','worldInfo'],['rp_hub_global_regex','rp_hub_regex','regexScripts']]){
                const common=await readResult(global);
                if(Array.isArray(common))result.set(field(view),await save(combined(common,mergedCards[index][property])));
            }
        }
        const dbs=new Map(),stores=new Map(),storage=[];
        for(const k of keys(...parts.map(p=>p.schemas)).sort((a,b)=>JSON.parse(a).length-JSON.parse(b).length)){
            const schema=pick(...parts.map(p=>p.schemas.get(k)));if(schema===undefined)continue;
            const [db,store]=JSON.parse(k);
            if(store===undefined)dbs.set(db,{name:db,version:schema,stores:[]});
            else {if(!dbs.has(db))conflict();const s={...schema,rows:[]};dbs.get(db).stores.push(s);stores.set(k,s);}
        }
        for(const [k,v] of result){
            const [db,store,row]=JSON.parse(k);
            if(db===null){storage.push([store,v]);continue;}
            const s=stores.get(key(db,store));if(!s)conflict();
            s.rows.push([row,v]);
        }
        const points=sources.map(s=>new Map(s.meta.points.map(p=>[key(p.time,p.name),p])));
        const snapshots=keys(...points).map(k=>pick(...points.map(m=>m.get(k)))).filter(Boolean);
        const state={dbs:[...dbs.values()],storage}, all=[state,...snapshots.map(p=>p.state)];
        const ids=[...new Set(all.flatMap(s=>s.dbs.flatMap(d=>d.stores.flatMap(t=>t.rows.map(r=>r[1])))))].sort();
        const available=Object.fromEntries(ids.map(id=>[id,true]));
        for(const s of all)A.validateState(s,available);
        const body={version:1,active:'main',runs:[{id:'main',name:remote.manifest.label,state,points:snapshots}]};
        return {body,ids,book,readBlock,recipe:id=>sourceFor(id)?.recipe(id),check:()=>{}};
    }
    async function retainView(pkg){
        const factory=RPLocalScope.storageFactory;
        if(!(await factory.databases()).some(d=>d.name===hub))return;
        const ask=q=>new Promise((ok,no)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
        const db=await ask(factory.open(hub));let uuid;
        try{
            if(!db.objectStoreNames.contains(table))return;
            const s=db.transaction(table).objectStore(table);
            const [list,index]=await Promise.all([ask(s.get(cards)),ask(s.get(localView))]);
            uuid=list?.[index]?.uuid;
        }finally{db.close();}
        if(!uuid)return;
        const rows=pkg.body.runs[0].state.dbs.find(d=>d.name===hub)?.stores.find(s=>s.name===table)?.rows;
        if(!rows)return;
        const byKey=new Map(rows),read=async k=>byKey.has(k)?A.codec.decode(JSON.parse(await pkg.readBlock(byKey.get(k)))):undefined;
        const list=await read(cards),i=list?.findIndex(c=>c.uuid===uuid);if(!(i>=0))return;
        async function set(k,value){
            const id=await A.remember(pkg.body.blocks,value),row=rows.find(r=>r[0]===k);
            if(row)row[1]=id;else rows.push([k,id]);
        }
        await set(localView,i);
        const world=await read(globalBook);if(Array.isArray(world))await set('rp_hub_worldinfo',combined(world,list[i].worldInfo));
        const regex=await read('rp_hub_global_regex');if(Array.isArray(regex))await set('rp_hub_regex',combined(regex,list[i].regexScripts));
    }
    async function applyBook(entries){
        const db=await new Promise((ok,no)=>{const q=RPLocalScope.storageFactory.open(hub);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
        try{
            const tx=db.transaction(table,'readwrite');tx.objectStore(table).put(entries,globalBook);
            await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});
        }finally{db.close();}
    }
    window.RPCardSyncMerge={assemble,retainView,applyBook,globalBook,savedBook,localView};
})();
