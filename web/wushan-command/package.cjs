// From the isolated engine folder: node I:/projects/wushan-rts-3d-r5/package.cjs release-01
// No campus duplication. The R3 archive is verified and opened read-only.
const fs=require('node:fs'),path=require('node:path');
const label=process.argv[2];
if(!fs.existsSync('../.wushan-demo-stage')||fs.existsSync('../.git')||!/^release-[a-z0-9-]+$/.test(label||''))throw Error('Use a dedicated build stage and fresh release-name');
if(!fs.existsSync('../campus.idx.gz'))throw Error('Run indexCampus.py in the stage first');
const d=path.resolve('..',label),dst=d+'/engine/dist/worlds/campus',src='dist/worlds/campus';
if(fs.existsSync(d))throw Error('Refusing to overwrite a prior release');
const copy=(a,b)=>fs.cpSync(a,b,{recursive:true,force:false,errorOnExist:true});
fs.mkdirSync(dst,{recursive:true});
for(const name of ['index.html','command.js','command.css','fog.worker.js'])copy(src+'/'+name,dst+'/'+name);
for(const name of ['server.cjs','sim.cjs','base.cjs','node_modules/ws'])copy(name,d+'/engine/'+name);
copy('../campus.idx.gz',d+'/engine/campus.idx.gz');
for(const f of ['infantry.bin','campus.dat','path.bin','foot-campus.bin'])copy('../site/'+f,d+'/site/'+f);
for(const f of fs.readdirSync(__dirname)){
 const p=path.join(__dirname,f);
 if(['README.md','启动本机演示.cmd','启动局域网联机.cmd','验收记录.md'].includes(f))copy(p,d+'/'+f);
 else if(f==='market'||f==='aircraft'||/\.(js|mjs|cjs|html|css|md|py)$/.test(f))copy(p,d+'/source/'+f)
}
for(const f of ['LICENSING.md','LICENSE-MIT','content/campus/LICENSE','content/campus/CREDITS.md'])copy(f,d+'/source/'+path.basename(f));
const read=f=>fs.readFileSync(f,'utf8');
let notice=read(src+'/NOTICE.txt')+'\n\n五山兵棋 R5 · 追加许可与归属\n';
for(const name of ['three-mesh-bvh','ws'])notice+='\n'+name+'\n'+read('node_modules/'+name+'/LICENSE');
for(const m of ['GROVE.md','ASPHALT.md','INFANTRY.md','FRAGMENTS.md','AIRCRAFT.md','aircraft/COPYING'])notice+='\n'+read(path.join(__dirname,m));
notice+='\nPark Parking 1K | Andreas Mischok | Poly Haven CC0 https://polyhaven.com/a/park_parking\n';
fs.writeFileSync(dst+'/NOTICE.txt',notice);
for(const name of fs.readdirSync(path.join(__dirname,'assets')))copy(path.join(__dirname,'assets',name),dst+'/'+name);
fs.writeFileSync(d+'/source/随包源码.md','本目录是 R5 增量源码。重建前将 engine/dist/worlds/campus 里的三份 .air、asphalt-01-pbr.webp 和 park-parking.hdr 复制到此处的 assets/ 子目录。同版本五山引擎的完整源文件、脚本和许可随原 R3 的 engine-code/ 提供。请在独立副本中执行 stage.cjs。');
console.log(d);