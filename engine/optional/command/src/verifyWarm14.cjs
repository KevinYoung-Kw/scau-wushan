// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const T=require('three');
const {warm}=require('./warm.js');
const {releaseUnitAssets}=require('./units.js');

// A single campus paint can be used in two different shader variants.
// Inspect submissions without requiring GPU timing or a browser in CI.
module.exports=async function verifyWarm(){
 const scene=new T.Scene(),camera=new T.PerspectiveCamera();
 const paints=[new T.MeshBasicMaterial(),new T.MeshBasicMaterial()];
 for(const p of paints)p.defines={SITE_FINISH:1};
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,-2,1,0,-2,0,1,-2],3));
 const pavement=new T.Mesh(geometry,paints[0]);
 const group=new T.Group();
 group.add(pavement);scene.add(group);
 let released=0,draws=0,compiled=[],prev=null;
 const renderer={
  getContext:()=>({getExtension:()=>true}),
  setRenderTarget:t=>{prev=t},
  getRenderTarget:()=>prev,
  compileAsync(batch){
   batch.traverse(m=>{
    if(m.geometry!==geometry)return;
    compiled.push(m);
    if(m.isInstancedMesh)m.addEventListener('dispose',()=>released++)
   });
   return Promise.resolve()
  }
 };
 const view={renderer,camera,scene,landscape:{paints,aprons:{}},renderScene(){draws++}};
 const submit=()=>warm(view,()=>view.renderScene(),()=>{},()=>{});
 try{
  await submit();
  assert.equal(compiled.filter(o=>o.material===paints[0]).length,2);
  assert(compiled.includes(pavement));
  const extra=compiled.filter(o=>o!==pavement);
  assert(extra.some(o=>o.isInstancedMesh&&o.material===paints[0]));
  assert(extra.some(o=>o.material===paints[1]));
  assert(extra.every(o=>!o.parent));
  assert.equal(released,1);
  assert.equal(draws,1);
  assert.equal(prev,null);
  assert.deepEqual(group.children,[pavement]);
  compiled=[];view.landscape={};
  await submit();
  assert.deepEqual(compiled,[pavement]);
  assert.equal(released,1);assert.equal(draws,2)
 }finally{
  geometry.dispose();paints.forEach(m=>m.dispose());releaseUnitAssets()
 }
};
