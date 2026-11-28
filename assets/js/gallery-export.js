(() => {
    'use strict';
    const utf8=new TextEncoder(),max32=0xffffffff;
    const checksum=Uint32Array.from({length:256},(_,value)=>{
        for(let i=0;i<8;i++)value=value&1?(value>>>1)^0xedb88320:value>>>1;
        return value;
    });
    async function crc32(blob,signal){
        let crc=0xffffffff;
        for(let at=0;at<blob.size;at+=1024*1024){
            signal.throwIfAborted();
            const bytes=new Uint8Array(await blob.slice(at,at+1024*1024).arrayBuffer());
            for(const byte of bytes)crc=(crc>>>8)^checksum[(crc^byte)&255];
        }
        return (crc^0xffffffff)>>>0;
    }
    function component(value){
        const clean=Array.from(String(value||'').normalize('NFC').replace(/[\x00-\x1f<>:"/\\|?*]/g,'_')).slice(0,60).join('').trim().replace(/[. ]+$/,'')||'未命名角色';
        return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(clean)?'_'+clean:clean;
    }
    function extension(blob){return ({'image/jpeg':'jpg','image/x-icon':'ico'})[blob.type]||blob.type.split('/')[1]||'bin';}
    function day(date){
        return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
    }
    async function destination(name,mime,signal){
        const native=window.parent.RPLocalNative;
        if(native)return native.openBinary(name,mime,signal);
        if(window.showSaveFilePicker){
            try{
                const handle=await window.showSaveFilePicker({suggestedName:name});
                return await handle.createWritable();
            }catch(e){if(e.name!=='SecurityError'&&e.name!=='NotAllowedError')throw e;}
        }
        const parts=[];
        return {
            write(blob){parts.push(blob);},
            close(){
                const url=URL.createObjectURL(new Blob(parts,{type:mime})),link=document.createElement('a');
                link.href=url;link.download=name;document.body.append(link);link.click();link.remove();
                parts.length=0;setTimeout(()=>URL.revokeObjectURL(url),60000);
            },
            abort(){parts.length=0;}
        };
    }
    async function save(name,mime,signal,write){
        const sink=await destination(name,mime,signal);
        try{
            signal.throwIfAborted();const result=await write(sink);signal.throwIfAborted();
            await sink.close();return result;
        }catch(e){try{await sink.abort();}catch{}throw e;}
    }
    function original(blob,name,digest,signal){
        return save(component(name)+'-'+digest.slice(0,8)+'.'+extension(blob),blob.type,signal,s=>s.write(blob));
    }
    // Fields use little endian sizes from the ZIP specification, including ZIP64 extra fields at their sentinels.
    function fields(...pairs){
        const bytes=new Uint8Array(pairs.reduce((n,[size])=>n+size,0)),view=new DataView(bytes.buffer);let at=0;
        for(const [size,value] of pairs){
            if(size===2)view.setUint16(at,value,true);else if(size===4)view.setUint32(at,value,true);else view.setBigUint64(at,BigInt(value),true);
            at+=size;
        }
        return bytes;
    }
    function extra64(values){return values.length?fields([2,1],[2,8*values.length],...values.map(n=>[8,n])):new Uint8Array();}
    function headers(path,bytes,offset,crc,date){
        const name=utf8.encode(path),big=bytes>=max32,far=offset>=max32;
        const localExtra=extra64(big?[bytes,bytes]:[]),centralExtra=extra64([...(big?[bytes,bytes]:[]),...(far?[offset]:[])]);
        const version=big||far?45:20,size=Math.min(bytes,max32);
        const common=fields([2,version],[2,0x800],[2,0],[2,date.getHours()<<11|date.getMinutes()<<5|date.getSeconds()>>1],
            [2,(Math.max(1980,Math.min(2107,date.getFullYear()))-1980)<<9|(date.getMonth()+1)<<5|date.getDate()],
            [4,crc],[4,size],[4,size],[2,name.length]);
        return {
            local:new Blob([fields([4,0x04034b50]),common,fields([2,localExtra.length]),name,localExtra]),
            central:new Blob([fields([4,0x02014b50],[2,version]),common,
                fields([2,centralExtra.length],[2,0],[2,0],[2,0],[4,0],[4,Math.min(max32,offset)]),name,centralExtra])
        };
    }
    function ending(count,size,offset){
        const end=fields([4,0x06054b50],[2,0],[2,0],[2,Math.min(count,65535)],[2,Math.min(count,65535)],
            [4,Math.min(max32,size)],[4,Math.min(max32,offset)],[2,0]);
        if(count<65535&&size<max32&&offset<max32)return end;
        return new Blob([fields([4,0x06064b50],[8,44],[2,45],[2,45],[4,0],[4,0],[8,count],[8,count],[8,size],[8,offset]),
            fields([4,0x07064b50],[4,0],[8,offset+size],[4,1]),end]);
    }
    function zip(items,owner,read,signal,progress){
        return save('RP-Hub-图库-'+day(new Date())+'.zip','application/zip',signal,async sink=>{
            const central=[];let offset=0,skipped=0,writtenBytes=0;
            for(const [i,item] of items.entries()){
                signal.throwIfAborted();progress(i,items.length,writtenBytes);
                const blob=await read(item.digest);
                if(!blob){skipped++;continue;}
                const date=new Date(item.created||Date.now()),folder=component(item.owners.get(owner)||item.owners.values().next().value);
                const path=folder+'/'+String(central.length+1).padStart(4,'0')+'-'+day(date)+'.'+extension(blob);
                const head=headers(path,blob.size,offset,await crc32(blob,signal),date);
                signal.throwIfAborted();await sink.write(new Blob([head.local,blob]));
                central.push(head.central);offset+=head.local.size+blob.size;writtenBytes+=blob.size;progress(i+1,items.length,writtenBytes);
            }
            if(!central.length)throw Error('所选原图均已缺失，已取消导出');
            const directory=new Blob(central);
            await sink.write(new Blob([directory,ending(central.length,directory.size,offset)]));
            return {written:central.length,skipped};
        });
    }
    window.RPGalleryExport={original,zip};
})();
