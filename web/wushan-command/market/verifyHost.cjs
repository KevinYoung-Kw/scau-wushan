// From extracted market bundle with its server listening locally.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto');
const address='http://127.0.0.1:'+Number(process.argv[2]||4414)+'/';
const root=path.resolve(process.argv[3]||path.join(__dirname,'../..'));
const meta=JSON.parse(fs.readFileSync(root+'/engine/dist/worlds/campus/meta.json'));
(async()=>{
 const catalog=await fetch(address+'market/v1/catalog.json');
 assert.equal(catalog.headers.get('cache-control'),'no-store');
 const {apps}=await catalog.json();assert.equal(apps.length,1);
 const game=apps[0];assert.equal(game.world,meta.manifest.maps.campus.version);
 const files=Object.entries(meta.artifacts);
 for(const [ext,sha256] of [['svg',game.cover],['wspack',game.hash]])
  files.push(['market/v1/'+game.id+'.'+sha256+'.'+ext,{sha256}]);
 let total=0,matched=0,shared=0;
 async function run(){
  while(files.length){
   const [name,{sha256,bytes,sharedR3}]=files.shift();
   const response=await fetch(address+name);
   assert.equal(response.status,200,name);
   const b=Buffer.from(await response.arrayBuffer());
   if(bytes!=null)assert.equal(b.length,bytes,name);
   assert.equal(crypto.createHash('sha256').update(b).digest('hex'),sha256,name);
   matched++;total+=b.length;if(sharedR3)shared++
  }
 }
 await Promise.all(Array.from({length:6},run));
 const resp=await fetch(address+'index.html',{headers:{Range:'bytes=0-120'}});
 assert.equal(resp.status,206);assert.equal((await resp.arrayBuffer()).byteLength,121);
 assert.equal((await fetch(address+'meta.json')).status,404);
 assert.equal((await fetch(address+'server.cjs')).status,404);
 console.log('Market files PASS',{matched,shared,total,world:game.world,hash:game.hash})
})().catch(err=>{console.error(err);process.exitCode=1})
