(() => {
    'use strict';
    const icons={
        "book": "<path d=\"M12 6.25v13m0-13C10.83 5.48 9.25 5 7.5 5S4.17 5.48 3 6.25v13C4.17 18.48 5.75 18 7.5 18s3.33.48 4.5 1.25m0-13C13.17 5.48 14.75 5 16.5 5S19.83 5.48 21 6.25v13C19.83 18.48 18.25 18 16.5 18s-3.33.48-4.5 1.25\"/>",
        "shield": "<path d=\"M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z\"/><path d=\"M8.5 12l2.5 2.5 4.5-5\"/>",
        "clock": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>",
        "pc": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"12\" rx=\"2\"/><path d=\"M8 20h8M12 16v4\"/>",
        "phone": "<rect x=\"7\" y=\"2.5\" width=\"10\" height=\"19\" rx=\"2.5\"/><path d=\"M11 18.5h2\"/>",
        "down": "<path d=\"M6 9l6 6 6-6\"/>"
    };
    const Icon={props:['name'],setup:()=>({icons}),template:'<svg class="wb-svg" viewBox="0 0 24 24" aria-hidden="true" v-html="icons[name]"></svg>'};
    const label=e=>e?.comment||e?.name||e?.keys?.join('、')||'未命名条目';
    function changes(before,after){
        const id=e=>e.id||e.uuid||e.comment||e.name;
        const index=list=>new Map(list.map((e,i)=>[id(e),{e,i}]));
        const a=index(before),b=index(after);
        if([before,after].some(arr=>arr.some(e=>!id(e))||index(arr).size!==arr.length))
            return [{id:'full',title:'完整原文',kind:'原文',from:JSON.stringify(before,null,2),to:JSON.stringify(after,null,2)}];
        const result=[];
        for(const k of new Set([...a.keys(),...b.keys()])){
            const l=a.get(k),r=b.get(k);
            if(l?.i===r?.i&&JSON.stringify(l?.e)===JSON.stringify(r?.e))continue;
            const describe=x=>x?[(x.e.enabled===false?'停用':'启用')+' · 第 '+(x.i+1)+' 项',x.e.content||''].join('\n'):'无此条目';
            const item={id:k,title:label(r?.e||l.e),kind:l?r?'修改':'删除':'新增',from:describe(l),to:describe(r)};
            if(l&&r&&l.e.order!==r.e.order){item.from+='\n顺序值 '+(l.e.order??'默认');item.to+='\n顺序值 '+(r.e.order??'默认');}
            if(item.from===item.to){item.from=JSON.stringify(l?.e,null,2);item.to=JSON.stringify(r?.e,null,2);}
            result.push(item);
        }
        return result;
    }
    let loading,dialog;
    const script=url=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=url;s.onload=ok;s.onerror=()=>no(Error('界面组件加载失败'));document.head.append(s);});
    async function open(){
        if(dialog?.open)return;
        if(!loading)loading=(async()=>{
            const css=document.createElement('link');css.rel='stylesheet';css.href='assets/css/worldbook-choice.css';document.head.append(css);
            if(!window.Vue)await script('assets/vendor/vue.global.prod.js');
            if(!window.RPHubComponents)await script('assets/js/ui-components.js');
        })().catch(e=>{loading=null;throw e;});
        await loading;if(dialog?.open)return;
        const trigger=document.activeElement,el=document.createElement('dialog');dialog=el;
        el.className='wb-dialog';el.setAttribute('aria-labelledby','wb-title');
        document.body.append(el);
        const app=Vue.createApp({
            components:{WbIcon:Icon,ModalShell:RPHubComponents.ModalShell,ModalHeader:RPHubComponents.ModalHeader},
            setup(){
                const {ref,computed}=Vue, data=ref(null),selected=ref(''),busy=ref(false),note=ref('');
                const options=computed(()=>data.value?.book?.options.map((o,i)=>({...o,name:o.device||'版本 '+(i+1),
                    when:[o.platform&&!o.device?.includes(o.platform)?o.platform:'',new Date(o.time*1000).toLocaleString()].filter(Boolean).join(' · '),diff:data.value.values?changes(data.value.values[data.value.book.common],data.value.values[o.hash]):[]}))||[]);
                async function refresh(){data.value=await RPPrivateSync.bookDetails();selected.value='';
                    if(data.value?.book?.chosen)note.value='已采用'+(options.value.find(o=>o.hash===data.value.book.chosen)?.name||'已确认版本');
                }
                async function adopt(){
                    busy.value=true;
                    try{
                        const book=await RPPrivateSync.adoptBook(data.value.book,selected.value);
                        note.value='已采用'+(options.value.find(o=>o.hash===book.chosen)?.name||'已确认版本');
                        data.value={book};
                    }catch(e){note.value=e.message;try{await refresh();}catch{}}
                    finally{busy.value=false;}
                }
                Vue.onMounted(()=>refresh().catch(e=>note.value=e.message));
                return {data,options,selected,note,busy,adopt,close:()=>el.close()};
            },
            template:`<modal-shell :show="true" overlay-class="wb-shell" panel-class="wb-panel">
                <modal-header @close="close"><div class="wb-icon"><wb-icon name="book"/></div><div><h2 id="wb-title">选择全局世界书</h2><small>多个设备各有修改，选一份继续用</small></div></modal-header>
                <section class="wb-content">
                 <p class="wb-note"><wb-icon name="shield"/><span>{{data?.book?.cards?.length ? data.book.cards.map(n=>'「'+n+'」').join('和') : '两张卡'}}的聊天均已保留。选择只影响之后聊天使用的全局世界书。</span></p>
                 <p role="status" v-if="note">{{note}}</p>
                 <template v-if="data?.book && !data.book.chosen">
                  <p class="wb-using"><wb-icon name="clock"/>待选择期间使用上次共同版本</p>
                  <div class="wb-choices" :class="{'wb-many':options.length>2}">
                    <div v-for="opt in options" :key="opt.hash" class="wb-card" :class="{'wb-on':selected===opt.hash}">
                      <label><input name="wb-version" type="radio" v-model="selected" :value="opt.hash"><i class="wb-device"><wb-icon :name="/Android|iOS/.test(opt.platform)?'phone':'pc'"/></i><span><b>{{opt.name}}</b><small>{{opt.when}} 收到</small></span><small>改动 {{opt.diff.length}} 条</small></label>
                      <div class="wb-changes" :class="{'wb-visible':(selected||options[0].hash)===opt.hash}">
                       <details v-for="d in opt.diff" :key="d.id"><summary><span class="wb-tag" :data-kind="d.kind">{{d.kind}}</span><strong>{{d.title}}</strong><wb-icon name="down"/></summary>
                        <div><small>共同版本</small><pre>{{d.from}}</pre><small>此版本</small><pre>{{d.to}}</pre></div></details>
                      </div>
                    </div>
                  </div>
                 </template>
                </section>
                <footer><small>只需在一台设备选一次</small><button @click="close">{{data?.book?.chosen?'关闭':'稍后'}}</button><button v-if="!data?.book?.chosen" class="wb-primary" :disabled="!selected||busy" @click="adopt">采用此版本</button></footer>
            </modal-shell>`
        });
        app.mount(el);
        el.querySelector('.modal-close-button')?.setAttribute('aria-label','关闭');
        el.addEventListener('close',()=>{app.unmount();el.remove();if(dialog===el)dialog=null;
            if(trigger?.isConnected)trigger.focus({preventScroll:true});else document.querySelector('.app-nav-trigger--chat')?.focus({preventScroll:true});
        },{once:true});
        el.showModal();
    }
    window.RPWorldbookChoice={open};
})();
