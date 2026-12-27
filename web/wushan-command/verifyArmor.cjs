// Node 24. Pass an engine directory with esbuild and three installed, e.g.
// node source/verifyArmor.cjs D:/my-build/engine
// In-memory build and CPU checks only. No browser, screenshots or cache writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const modules=path.join(path.resolve(process.argv[2]||process.cwd()),'node_modules');
if(!fs.existsSync(path.join(modules,'esbuild'))||!fs.existsSync(path.join(modules,'three')))
 throw Error('Pass the staged engine directory with esbuild and three installed.');
const esbuild=require(path.join(modules,'esbuild'));
const bundle=esbuild.buildSync({
 stdin:{contents:"export * from './units.js';export * from './armorPBR.js';export {ShaderLib} from 'three'",resolveDir:__dirname},
 bundle:true,write:false,nodePaths:[modules],platform:'node',format:'cjs',target:'node24'
});
const run=new Function('module','exports','require','globalThis',bundle.outputFiles[0].text);
function load(search){
 const mod={exports:{}};
 run(mod,mod.exports,require,{location:{search}});
 return mod.exports;
}
const active=load('?demo=1'),legacy=load('?demo=1&pbr=0');
assert.equal(active.useArmorPBR,true);
assert.equal(legacy.useArmorPBR,false);
const visible=actor=>{
 const meshes=[];
 actor.root.traverseVisible(o=>{if(o.isMesh&&!o.material.transparent)meshes.push(o)});
 return meshes
};
const bytes=a=>Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength);
const uvSeen=new Set(),materials=new Set(),textures=new Set();
let extra=0;
const make=api=>{
 let arr=[];
 for(let team of [0,1])for(let i of [0,1,3])arr.push(api.makeUnit(i,team));
 return arr;
};
function ms(f){const start=performance.now();const value=f();return [value,+(performance.now()-start).toFixed(2)]}
const [before,t0]=ms(()=>make(legacy)),[after,t1]=ms(()=>make(active));
// The same chassis retains its vertex data and material across all six
// brigades. Only the rear number's indexed segments change per slot.
for(const team of [0,1])for(const kind of [0,1,3]){
 const variants=new Set();let first;
 for(let i=0;i<6;i++){
  const id=i*4+kind+1;
  const actor=active.makeUnit(kind,team,id);
  actor.update(.01,0,0,0,0,8);
  const panels=visible(actor).filter(o=>o.geometry.userData.slotNumber);
  assert.equal(panels.length,kind===1?2:1);
  for(const o of panels)assert.equal(o.geometry.userData.slotNumber,id);
  const hull=panels[0].geometry;
  if(first)assert.equal(hull.attributes.position,first.attributes.position);
  else first=hull;
  variants.add(bytes(hull.index).toString('base64'))
 }
 assert.equal(variants.size,6)
}
console.log('PASS   unique numbers for 36 vehicles with shared vertex buffers');
const stats=[];
for(let i=0;i<6;i++){
 for(let [distance,detail] of [[10,true],[85,false],[45,false],[39,true]]){
   const actors=[after[i],before[i]];
   for(const actor of actors){
     actor.update(.05,5,.13,.24,.75,distance);
     actor.root.updateMatrixWorld(true)
   }
   const [all,old]=actors.map(visible);
   assert.equal(all.length,old.length);
   assert(all.length>0);
   let triangles=0;
   for(let j=0;j<all.length;j++){
     const mesh=all[j],prev=old[j],m=mesh.material,G=mesh.geometry,B=prev.geometry;
     assert.equal(mesh.name,prev.name);assert.equal(mesh.count,prev.count);
     assert.deepEqual(mesh.matrixWorld.elements,prev.matrixWorld.elements);
     assert(bytes(G.index).equals(bytes(B.index)));
     for(const key of ['position','normal','color','uv'])assert(bytes(G.attributes[key]).equals(bytes(B.attributes[key])));
     if(mesh.isInstancedMesh)assert(bytes(mesh.instanceMatrix).equals(bytes(prev.instanceMatrix)));
     triangles+=(mesh.count||1)*G.index.count/3;
     assert(!prev.material.normalMap&&!B.attributes.uv1);
     assert.equal(!!m.normalMap,detail);assert.equal(!!G.attributes.uv1,detail);
     if(!detail)continue;
     assert.equal(m.roughnessMap,m.metalnessMap);
     assert.equal(m.normalMap.channel,1);assert.equal(m.roughnessMap.channel,1);
     assert.equal(G.attributes.uv1.count,G.attributes.position.count);
     assert(G.attributes.uv1.normalized);
     if(!uvSeen.has(G)){
       extra+=G.attributes.uv1.array.byteLength;uvSeen.add(G);
       for(const uv of G.attributes.uv1.array)assert(uv>0&&uv<65535)
     }
     materials.add(m);textures.add(m.normalMap);textures.add(m.roughnessMap);
   }
   if(i<3&&distance!==45&&distance!==39)stats.push({unit:actors[0].root.name,distance,triangles,draws:all.length})
 }
}
assert.equal(materials.size,2);assert.equal(textures.size,2);
for(const m of materials){
 const s={fragmentShader:active.ShaderLib.standard.fragmentShader};
 m.onBeforeCompile(s);
 assert(s.fragmentShader.includes('vec4 armorSurface'));
 assert(!s.fragmentShader.includes('#include <metalnessmap_fragment>'));
 assert(m.roughnessMap.generateMipmaps&&m.normalMap.generateMipmaps)
}
const material=materials.values().next().value;
const n=material.normalMap.image.data,orm=material.roughnessMap.image.data;
let relief=0,chips=0,deep=0,rmin=255,rmax=0,mmin=255,mmax=0;
for(let i=0;i<n.length;i+=4){
 const x=n[i]/127.5-1,y=n[i+1]/127.5-1,z=n[i+2]/127.5-1;
 assert(Math.abs(x*x+y*y+z*z-1)<.017&&z>.1&&n[i+3]===255);
 if(Math.abs(x)+Math.abs(y)>.1)relief++;
 if(orm[i+3]>90)chips++;
 if(orm[i]<180)deep++;
 rmin=Math.min(orm[i+1],rmin);rmax=Math.max(orm[i+1],rmax);
 mmin=Math.min(orm[i+2],mmin);mmax=Math.max(orm[i+2],mmax)
}
assert(relief>2000&&chips>2000&&deep>2000&&rmax-rmin>130&&mmax-mmin>130);
const disposed=new Set();
for(const o of [...textures,...materials])o.addEventListener('dispose',()=>disposed.add(o));
const [pairs,t2]=ms(()=>make(active));
for(const a of pairs)for(const o of visible(a))assert(materials.has(o.material));
function animate(actors){
 const [,t]=ms(()=>{for(let j=0;j<1200;j++)for(const a of actors)a.update(.05,6,.13,.24,1+j*.05,25)});
 return +(t/1200).toFixed(4);
}
animate(before);animate(after);
const timings=actors=>Array.from({length:5},()=>animate(actors)).sort((a,b)=>a-b)[2];
const animBase=timings(before),animDetail=timings(after);
console.table(stats);
console.log({sharedMaps:textures.size,extraUVBytes:extra,mipmappedBytes:(n.length+orm.length-2)*4/3,relief,chips,deep,roughness:[rmin,rmax],metalness:[mmin,mmax],firstSixBaseMs:t0,firstSixDetailMs:t1,reuseSixMs:t2,animateSixBaseMs:animBase,animateSixDetailMs:animDetail});
active.releaseUnitAssets();legacy.releaseUnitAssets();
assert.equal(disposed.size,4);
const times=[];
for(let i=0;i<5;i++){
 const [m,t]=ms(()=>active.highFinish(material));
 times.push(t);
 assert.deepEqual(m.normalMap.image.data,n);assert.deepEqual(m.roughnessMap.image.data,orm);
 active.releaseArmor();
}
console.log('Deterministic map generation (median of five, CPU ms)',times.sort((a,b)=>a-b)[2]);
console.log('PASS   geometry / batching / LOD / PBR maps / release / ?pbr=0 fallback');
