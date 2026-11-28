import { cp, mkdir, mkdtemp, rename, rm, readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root,'dist');
await mkdir(dist,{recursive:true});
const stage = await mkdtemp(path.join(dist,'site-build-'));
try {
    for (const name of ['assets','character','novel','index.html','open.html','gallery.html','local.html','private.html','deploy.html','offline.js','LICENSE'])
        await cp(path.join(root,name),path.join(stage,name),{recursive:true});
    const digest=createHash('sha256');
    async function fingerprint(dir){
        for(const name of (await readdir(dir)).sort()){
            const file=path.join(dir,name);
            const entries=await stat(file);
            if(entries.isDirectory())await fingerprint(file);
            else digest.update(path.relative(stage,file).split(path.sep).join('/')).update('\0').update(await readFile(file)).update('\0');
        }
    }
    await fingerprint(stage);
    const worker=path.join(stage,'offline.js');
    await writeFile(worker,(await readFile(worker,'utf8')).replace('__RPH_BUILD__',digest.digest('hex').slice(0,20)));
    const dest = path.join(dist,'site');
    await rm(dest,{recursive:true,force:true});
    await rename(stage,dest);
} finally {
    await rm(stage,{recursive:true,force:true});
}
