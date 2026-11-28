import {periods,historyPredicate} from './cleanup.mjs';
const hash = /^[a-f0-9]{64}$/;
const reject = (status,message) => {throw Object.assign(Error(message),{status});};
const same = (a,b) => a.every(value=>b.includes(value));
export async function syncRoute({db,account,path,method,req,readJson,sha}) {
    if(path==='/sync/device' && method==='POST'){
        const {id,name,rename}=await readJson(req,1200);
        if(!/^[0-9a-f-]{36}$/.test(id)||typeof name!=='string'||!name.trim()||name.length>80)reject(400,'设备名称无效');
        const read=()=>db.prepare('SELECT name FROM sync_devices WHERE account=? AND id=?').bind(account,id).first('name');
        const prior=await read();
        if(prior&&!rename)return Response.json({name:prior});
        const label=name.trim();
        for(let n=1;n<=1000;n++){
            const value=n===1?label:label+' ('+n+')';
            if(prior)await db.prepare('UPDATE OR IGNORE sync_devices SET name=? WHERE account=? AND id=?').bind(value,account,id).run();
            else await db.prepare('INSERT OR IGNORE INTO sync_devices VALUES(?,?,?)').bind(account,id,value).run();
            const saved=await read();
            if(saved===value||saved&&!rename)return Response.json({name:saved});
        }
        reject(409,'设备名已占用，请换一个');
    }
    if(path==='/sync' && method==='GET') {
        const {results}=await db.prepare(`SELECT h.branch,r.id,r.parent,r.created,json_extract(r.manifest,'$.book') AS book,json_extract(r.manifest,'$.label') AS label
            FROM sync_heads h JOIN sync_revisions r ON r.account=h.account AND r.id=h.revision
            WHERE h.account=? ORDER BY r.created DESC,r.rowid DESC`).bind(account).all();
        return Response.json(results);
    }
    if(path==='/sync/backups' && method==='GET'){
        const {results}=await db.prepare(periods+`
        SELECT r.id,r.branch,r.created,group_concat(k.kind) AS periods,json_extract(r.manifest,'$.label') AS label
        FROM ranked k JOIN sync_revisions r ON r.rowid=k.seq
        WHERE `+historyPredicate+' GROUP BY r.rowid ORDER BY r.created DESC,r.rowid DESC').bind(account).all();
        const removed=await db.prepare(`SELECT revision AS id,parent,branch,card,removed AS created
            FROM card_recycle WHERE account=? AND removed>unixepoch()-2592000 ORDER BY removed DESC`).bind(account).all();
        return Response.json([...removed.results,...results]);
    }
    if(path.startsWith('/sync/') && method==='GET' && hash.test(path.slice(6))){
        const row=await db.prepare('SELECT manifest FROM sync_revisions WHERE account=? AND id=?').bind(account,path.slice(6)).first();
        if(!row)reject(404,'找不到所选修订');
        const manifest=JSON.parse(row.manifest);
        if(manifest.tombstone)reject(410,'该修订已清理');
        if(new URL(req.url).searchParams.get('gallery')!=='1' && (manifest.galleryVersion===1 ||
            (manifest.imageVersion && await db.prepare('SELECT 1 FROM removed_images WHERE account=? LIMIT 1').bind(account).first())))
            reject(409,'请升级 RP-Hub 客户端后读取带图片管理的云档');
        if(manifest.book && new URL(req.url).searchParams.get('merge')!=='1')reject(409,'此进度有世界书版本记录，请升级客户端');
        return Response.json(manifest);
    }
    if(path!=='/sync' || method!=='POST')reject(404,'同步接口不存在');
    const commit=await prepareSync(db,account,await readJson(req,850000),sha);
    await commit.insert.run();
    return Response.json(await commit.result());
}
export async function prepareSync(db,account,m,sha){
    if(!m || !hash.test(m.root)||!Array.isArray(m.parts)||!m.parts.length||m.parts.length>10000||
        m.parts.some(k=>!hash.test(k))||!m.parts.includes(m.root)||
        !(m.parent===null||hash.test(m.parent))||!/^([a-f0-9]{64}|main)$/.test(m.branch)||
        typeof m.label!=='string'||m.label.length>160||
        ['cards','deleted','points'].some(k=>!Array.isArray(m[k])||m[k].some(v=>typeof v!=='string'||v.length>200)))
        reject(400,'同步清单无效');
    const restored=m.restored??[];
    if(!Array.isArray(restored)||(restored.length && m.recoveryVersion!==1)||restored.some(id=>!m.cards.includes(id)||m.deleted.includes(id)))reject(400,'单卡恢复清单无效');
    const turns=m.turns||[];
    if(!Array.isArray(turns)||turns.length>5000||turns.some(t=>!t||[t.story,t.message,t.token].some(v=>typeof v!=='string'||!v||v.length>300)||
        !(t.first===null && t.record===null || hash.test(t.first||'') && hash.test(t.record||''))))reject(400,'游戏回合清单无效');
    const modern=m.protocol===1;
    const book=m.book;
    if(book&&(!modern||!hash.test(book.id)||!hash.test(book.common)||!Array.isArray(book.options)||book.options.length<2||
        book.options.some(o=>!hash.test(o.hash)||typeof o.device!=='string'||o.device.length>100||!Number.isSafeInteger(o.time))||
        new Set(book.options.map(o=>o.hash)).size!==book.options.length||book.chosen&&!book.options.some(o=>o.hash===book.chosen)))reject(400,'世界书候选无效');
    if(book&&!book.chosen&&(!Array.isArray(m.bookRefs)||![book.common,...book.options.map(o=>o.hash)].every(id=>m.bookRefs.includes(id))))reject(409,'缺少世界书候选内容，原云档已保留');
    if(modern&&(typeof m.device!=='string'||m.device.length>100||m.platform!==undefined&&(typeof m.platform!=='string'||m.platform.length>80)))reject(400,'设备来源无效');
    const manifest=JSON.stringify({...(modern?{protocol:1,device:m.device,...(m.platform?{platform:m.platform}:{})}:{}),...(book?{book,...(!book.chosen?{bookRefs:m.bookRefs}:{})}:{}),...(m.galleryVersion===1?{galleryVersion:1}:{}),...(m.imageVersion===1?{imageVersion:1}:{}),...(m.gameVersion===1?{gameVersion:1}:{}),...(m.recoveryVersion===1?{recoveryVersion:1}:{}),...(restored.length?{restored}:{}),root:m.root,parts:m.parts,parent:m.parent,branch:m.branch,label:m.label,cards:m.cards,deleted:m.deleted,points:m.points,...(turns.length?{turns}:{})});
    const conflict=`SELECT g.revision FROM json_each(?) t JOIN game_turns g ON g.account=?
        AND g.story=t.value->>'$.story' AND g.message=t.value->>'$.message' AND g.token=t.value->>'$.token'
        WHERE g.first IS NOT (t.value->>'$.first')`;
    const id=await sha(manifest);
    if(m.parent){
        const previous=await db.prepare('SELECT manifest,branch FROM sync_revisions WHERE account=? AND id=?').bind(account,m.parent).first();
        if(previous?.branch!==m.branch)reject(409,'同步基线不属于此分支');
        const before=JSON.parse(previous.manifest);
        if(before.book&&!(modern&&m.strategy==='fork')){
            if(!modern||!book)reject(409,'请先接收云端世界书版本，再继续同步');
            if(!before.book.chosen){
                if(book.id!==before.book.id||book.common!==before.book.common||!before.book.options.every(o=>book.options.some(v=>o.hash===v.hash)))reject(409,'世界书候选已变化');
                if(book.chosen&&m.adopt!==book.chosen)reject(409,'需要确认采用的世界书');
            }else if(book.id===before.book.id&&book.chosen!==before.book.chosen)reject(409,'世界书版本已经选定');
        }
        if(before.recoveryVersion===1 && m.recoveryVersion!==1)reject(409,'此分支含单卡恢复记录，请使用支持回收站的客户端同步');
        if(before.galleryVersion===1 && m.galleryVersion!==1)reject(409,'请升级 RP-Hub 客户端后继续同步此分支');
        if(before.imageVersion && m.imageVersion!==1)reject(409,'此进度已有图库，请更新客户端或恢复完整本机档案');
        if((before.turns?.length||before.hadTurns) && m.gameVersion!==1)reject(409,'此进度含独立游戏存档，请更新客户端后继续同步');
        if(!same(before.cards,[...m.cards,...m.deleted])||!same(before.points,m.points)||!same(before.deleted,[...m.deleted,...restored])||m.cards.some(k=>m.deleted.includes(k)))
            reject(409,'本机缺少已确认的角色、删除记录或存档点，已保留上一份云档');
    }
    // A diverging device gets its own tip. The trigger advances it only on a new, complete insertion.
    const insert=db.prepare(`INSERT OR IGNORE INTO sync_revisions(account,id,parent,branch,manifest,created)
        SELECT ?,?,?,CASE WHEN ?=0 AND (SELECT revision FROM sync_heads WHERE account=? AND branch=?) IS ? THEN ? ELSE ? END,?,unixepoch()
        WHERE NOT EXISTS(SELECT 1 FROM json_each(?) p LEFT JOIN chunks c ON c.account=? AND c.hash=p.value AND c.bytes>0 AND c.pending_delete=0 WHERE c.hash IS NULL)
        AND NOT EXISTS (${conflict})
        AND (?=0 OR (SELECT revision FROM sync_heads WHERE account=? AND branch=?) IS ?)`)
        .bind(account,id,m.parent,modern&&m.strategy==='fork'?1:0,account,m.branch,m.parent,m.branch,id,manifest,JSON.stringify(m.parts),account,JSON.stringify(turns),account,modern&&m.strategy!=='fork'&&m.parent?1:0,account,m.branch,m.parent);
    async function result(){
        const row=await db.prepare('SELECT id,branch FROM sync_revisions WHERE account=? AND id=?').bind(account,id).first();
        if(!row){
            if(modern&&m.strategy!=='fork'&&m.parent){
                const head=await db.prepare('SELECT r.id,r.branch,r.created,unixepoch() AS received FROM sync_heads h JOIN sync_revisions r ON r.account=h.account AND r.id=h.revision WHERE h.account=? AND h.branch=?').bind(account,m.branch).first();
                if(head&&head.id!==m.parent)throw Object.assign(Error('分支已有新进度'),{status:409,code:'HEAD_MOVED',head});
            }
            const winner=await db.prepare(conflict).bind(JSON.stringify(turns),account).first();
            if(winner){
                const head=await db.prepare('SELECT h.branch,h.revision AS id FROM sync_heads h JOIN sync_revisions r ON r.account=h.account AND r.branch=h.branch WHERE r.account=? AND r.id=?').bind(account,winner.revision).first();
                throw Object.assign(Error('此回合已有正式结算，请拉取已确认的游戏进度'),{status:409,official:head});
            }
            throw Object.assign(Error('还有未确认的分块，云端版本已保留'),{status:409,code:'MISSING_CHUNKS'});
        }
        return row;
    }
    return {id,insert,result};
}
