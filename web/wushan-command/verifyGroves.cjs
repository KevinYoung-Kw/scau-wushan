// Run: node path/to/verifyGroves.cjs path/to/staged/engine
// No browser, rendering, file writes, network or updates to engine assets.
'use strict';
const assert=require('node:assert/strict');
const {resolve,join}=require('node:path');
const engine=resolve(process.argv[2]||'.');
const esbuild=require(join(engine,'node_modules/esbuild'));
const source=resolve(__dirname,'grove.js').replaceAll('\\','/');
const build=esbuild.buildSync({
 stdin:{resolveDir:engine,contents:`
 import * as T from 'three';
 import {tree,families} from './src/view/botany/forms.ts';
 import {createGrove} from ${JSON.stringify(source)};
 export {T,tree,families,createGrove};
 `},
 write:false,bundle:true,platform:'node',format:'cjs',nodePaths:[join(engine,'node_modules')]
});
const library={exports:{}};
new Function('module','exports','require',build.outputFiles[0].text)(library,library.exports,require);
const {T,tree,families,createGrove}=library.exports;
function envelope(g){
 let r=0,top=-Infinity,bottom=Infinity;
 const v=g.attributes.position;
 for(let i=0;i<v.count;i++){
  r=Math.max(r,Math.hypot(v.getX(i),v.getZ(i)));top=Math.max(top,v.getY(i));bottom=Math.min(bottom,v.getY(i));
 }
 return {r,top,bottom}
}
function attached(wood,crown){
 const p=wood.attributes.position,q=crown.attributes.position;
 const lines=[],a=new T.Vector3(),b=new T.Vector3();
 for(let i=0;i<wood.index.count;i+=3){
  const v=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(p,wood.index.getX(i+j)));
  for(let j=0;j<3;j++)lines.push(new T.Line3(v[j],v[(j+1)%3]))
 }
 for(let i=1;i<q.count;i+=6){
  a.fromBufferAttribute(q,i);
  // Axial attachment inside the thickest stem is also valid.
  assert(lines.some(line=>line.closestPointToPoint(a,true,b).distanceToSquared(a)<.14**2),'Floating spray')
 }
} function inspect(mesh,old){
 const g=mesh.geometry;
 assert.notEqual(g,old);
 const v=g.attributes.position,n=g.attributes.normal;
 for(const a of Object.values(g.attributes)){
  assert.equal(a.count,v.count);
  assert(a.array.every(Number.isFinite))
 }
 assert(g.index.array.every(i=>i<v.count));
 assert(g.boundingSphere.radius>0);
 for(let i=0;i<n.count;i++)assert(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))>.01,'empty normal');
 const box=envelope(g),was=envelope(old);
 if(g.attributes.uv){
  assert(g.attributes.uv.array.every(a=>a>=0&&a<=1));
  const inner=h=>h.attributes.color.array.reduce((sum,n,i)=>sum+(i%3===2&&n>.5?1:0),0);
  assert.equal(inner(g),inner(old));
  assert(box.bottom>=was.bottom-1e-4,'new low foliage');
  assert(box.top<=was.top+1e-4,'new high foliage');
  assert(box.r<=was.r+1e-4,'crown too wide');
 }else{
  assert(box.bottom<0&&box.bottom>=was.bottom);
  assert(box.r<was.r+.11)
 }
 return g.index.count/3
}
for(const compact of [false,true]){
 const scene=new T.Scene(),P={bounds:[-880,-470,-160,180]},view={scene};
 const records=[];
 for(let band=0;band<3;band++)for(const f of families){
   const model=tree(f,band,compact);
   const wood=new T.InstancedMesh(model.wood,new T.MeshLambertMaterial(),11);
   const leaves=new T.InstancedMesh(model.leaves,new T.MeshBasicMaterial({map:new T.Texture()}),11);
   wood.name=leaves.name='五山 · '+f+' '+band;
   leaves.instanceMatrix=wood.instanceMatrix;
   scene.add(wood,leaves);
   records.push({band,f,model,wood,leaves,material:leaves.material,transforms:wood.instanceMatrix});
 }
 const near={x:-666,z:-131,d:12};
 globalThis.location={search:'?trees=0'};
 const original=createGrove(view,P);original(near);
 assert.equal(original.stats.templates,0);original.dispose();
 globalThis.location={search:''};
 const upgrade=createGrove(view,P);
 upgrade(near);
 assert.equal(upgrade.stats.templates,3);
 assert.equal(upgrade.stats.trees,33);
 let disposals=0;
 for(const r of records){
  const {band,f,model,wood,leaves}=r;
  assert.equal(wood.instanceMatrix,r.transforms);
  assert.equal(leaves.instanceMatrix,r.transforms);
  assert.equal(leaves.material,r.material);
  if(band!==0||['palm','cypress'].includes(f)){
   assert.equal(wood.geometry,model.wood);assert.equal(leaves.geometry,model.leaves);continue
  }
  const a=inspect(wood,model.wood),b=inspect(leaves,model.leaves); attached(wood.geometry,leaves.geometry);
  console.log(compact?'compact':'standard',f,{wood:a,leaves:b,total:a+b,host:(model.wood.index.count+model.leaves.index.count)/3});
  for(const m of [wood,leaves])m.geometry.addEventListener('dispose',()=>disposals++)
 }
 const overview={...near,d:90};
 upgrade(overview);assert(!upgrade.stats.active);upgrade(near);assert(upgrade.stats.active);
 upgrade({...near,x:999});assert(!upgrade.stats.active);
 const start=performance.now();
 for(let i=0;i<50000;i++)upgrade(i%1000===0?overview:near);
 const time=performance.now()-start;
 console.log(JSON.stringify({...upgrade.stats,loops:50000,loopMs:time}));
 upgrade.dispose();upgrade.dispose();upgrade(near);
 assert.equal(disposals,6);assert.equal(scene.children.length,30);
 for(const {wood,leaves,model} of records){
  assert.equal(wood.geometry,model.wood);assert.equal(leaves.geometry,model.leaves)
 }
}
console.log('Grove bounds, batches, LOD, off switch and teardown passed.');


