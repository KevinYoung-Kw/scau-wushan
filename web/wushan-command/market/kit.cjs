// From a built PR #54 staging engine:
// node <source>/market/kit.cjs <R5 stage>/engine release-market-01
// A local test host is a separate product from the optional .wspack.
// Only explicitly registered content is served; old catalog versions stay out.
'use strict';
const fs=require('node:fs'),path=require('node:path'),hash=require('node:crypto'),zlib=require('node:zlib');
const root=process.cwd(),stage=path.resolve(process.argv[2]||''),label=process.argv[3]||'';
const project=path.dirname(__dirname),out=path.resolve(stage,'..',label);
if(!fs.existsSync('../.wushan-market-stage')||fs.existsSync('../.git')||
 !fs.existsSync(path.resolve(stage,'../.wushan-demo-stage'))||!/^release-market-[a-z0-9-]+$/.test(label)||fs.existsSync(out))throw Error('Use two isolated build stages and a fresh release-market-<name>');
const engine=out+'/engine',assets='dist/worlds/campus/',catalog='local/market/v1/',lib=out+'/source/host';
const digest=raw=>hash.createHash('sha256').update(raw).digest('hex');
const read=f=>fs.readFileSync(f);
const copy=(from,to)=>fs.cpSync(from,to,{recursive:true,errorOnExist:true,force:false});
const index=JSON.parse(zlib.gunzipSync(read(path.resolve(stage,'../campus.idx.gz'))));
// The standalone engine does not need an index during development. Read the
// original ZIP in place, verifying its total digest before using any ranges.
const file=process.env.WUSHAN_R3_ZIP;
if(!file||fs.statSync(file).size!==index.size)throw Error('Set WUSHAN_R3_ZIP to the original archive');
const fd=fs.openSync(file,'r'),chunk=Buffer.allocUnsafe(1048576),h=hash.createHash('sha256');
let got;
while((got=fs.readSync(fd,chunk)))h.update(chunk.subarray(0,got));
if(h.digest('hex')!==index.sha256)throw Error('R3 archive mismatch');
const matches=(key,meta)=>{
 const item=index.entries[key];
 if(!item||item[2]!==meta.bytes)return false;
 const [offset,len,,method]=item;
 const buf=Buffer.allocUnsafe(len);
 if(fs.readSync(fd,buf,0,len,offset)!==len)return false;
 return digest(method===8?zlib.inflateRawSync(buf,{maxOutputLength:meta.bytes}):buf)===meta.sha256
};
const meta=JSON.parse(read(assets+'meta.json')),apps=JSON.parse(read(catalog+'catalog.json')).apps;
if(apps.length!==1||apps[0].id!=='wushan.command'||meta.manifest.maps.campus.version!==apps[0].world)throw Error('Host, map or market catalog mismatch');
fs.mkdirSync(engine+'/'+assets,{recursive:true});
let shared=0,delta=0,reused=0,copied=0;
for(const [name,item] of Object.entries(meta.artifacts)){
 if(name!=='index.html'&&name.endsWith('.html')||name.endsWith('.gz')&&meta.artifacts[name.slice(0,-3)]){
  // No single-file offline build or redundant HTTP pre-compression.
  delete meta.artifacts[name];continue
 }
 if(/[:\\\0]/.test(name)||name.split('/').some(s=>!s||s.startsWith('.')))throw Error('Invalid asset key');
 if(matches(name,item)){item.sharedR3=true;shared+=item.bytes;reused++;continue}
 const data=read(assets+name);
 if(digest(data)!==item.sha256||data.length!==item.bytes)throw Error('Host asset mismatch '+name);
 copy(assets+name,engine+'/'+assets+name);
 copied++;delta+=item.bytes
}
fs.closeSync(fd);
fs.writeFileSync(engine+'/'+assets+'meta.json',JSON.stringify(meta));
copy(catalog+'catalog.json',engine+'/'+catalog+'catalog.json');
for(const [id,ext] of [[apps[0].hash,'wspack'],[apps[0].cover,'svg']]){
 const name=catalog+apps[0].id+'.'+id+'.'+ext;
 if(digest(read(name))!==id)throw Error('Market package mismatch');
 copy(name,engine+'/'+name)
}
for(const name of ['server.cjs','sim.cjs','base.cjs','node_modules/ws'])copy(path.join(stage,name),engine+'/'+name);
copy(path.resolve(stage,'../campus.idx.gz'),engine+'/campus.idx.gz');
for(const f of ['infantry.bin','campus.dat','path.bin','foot-campus.bin'])copy(path.resolve(stage,'../site',f),out+'/site/'+f);
for(const name of ['启动五山市场.cmd','市场试玩.md'])copy(path.join(__dirname,name),out+'/'+name);
for(const name of ['src','scripts','tsconfig.json','package-lock.json','package.json','LICENSE-MIT','LICENSING.md','content/campus/LICENSE','content/campus/CREDITS.md','docs/app-market.md'])copy(name,lib+'/'+name);
for(const f of fs.readdirSync(project))if(f==='market'||f==='aircraft'||f==='assets'||/\.(js|mjs|cjs|html|css|md|py)$/.test(f))copy(project+'/'+f,out+'/source/'+f);
console.log(JSON.stringify({out,reused,shared,copied,delta,world:apps[0].world,pack:apps[0].hash}));
