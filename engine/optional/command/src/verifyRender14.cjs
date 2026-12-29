// SPDX-License-Identifier: MIT
// Deterministic workload and geometry checks. Does not require WebGL or
// enforce machine-dependent timing thresholds. Run directly with Node 24.
const assert=require('node:assert/strict');
const {createCrowd}=require('./crowd.js');
const {releaseTrooperAssets}=require('./trooper.js');

// Serial 5 can be a rifle squad and serial 2 can be a tank. Preserve
// member zero and avoid attaching an emplacement to its operating squad.
const {firingStyle,impactInset}=require('./vfx.js');
const units=[];
units[2]={i:2,k:1};units[5]={i:5,k:2};units[8]={i:8,k:3};
assert.equal(firingStyle(units,{from:5}).muzzle,.84);
assert.equal(firingStyle(units,{from:2}).muzzle,4.4);
assert.equal(firingStyle(units,{from:8}).power,.74);
assert.equal(firingStyle(units,{from:1,man:0}).muzzle,.84);
assert.equal(firingStyle(units,{from:5,station:0}).muzzle,0);
assert.equal(impactInset(units,{to:2}),1.68);
assert.equal(impactInset(units,{to:5}),.21);
assert.equal(impactInset(units,{to:1,toMan:0}),.21);
assert.equal(impactInset(units,{to:-1,blast:true}),0);
assert.equal(impactInset(units,{to:2,blocked:true}),.13);
assert.equal(impactInset(units,{to:99}),0);

module.exports=import('three').then(check);
function sportCheck(T){
 const {sportsSurface}=require('./sportsSurface.js');
 const row=[];row[11]='testpage';
 const g=new T.BufferGeometry(),base=new Int16Array([0,30,0, 0,0,100, 100,0,0]);
 g.setAttribute('position',new T.BufferAttribute(base,3));
 const ink=new Uint8Array([10,80,80,4, 10,80,80,4, 10,80,80,4]);
 g.setAttribute('ink',new T.BufferAttribute(ink,4));
 const mesh=new T.Mesh(g);mesh.scale.setScalar(.01);
 const part={mesh,level:0,material:0},ground={loaded:new Set([{row,resident:[part]}]),groundRevision:1};
 const table={testpage:[[0,3,[[0,0,600,200,0]]]]};
 const fit=sportsSurface(ground,table);
 fit.update();assert.notEqual(mesh.geometry,g);
 assert.equal(mesh.geometry.attributes.position.getY(0),10);
 assert.equal(base[1],30);
 const copy=mesh.geometry;
 fit.update();assert.equal(mesh.geometry,copy);
 fit.dispose();assert.equal(mesh.geometry,g);
 // The same tile can be reloaded with a new lawn height or repainted
 // as a road. Do not modify either of these non-matching buffers.
 for(const [height,tag] of [[31,4],[30,0]]){
  base[1]=height;ink[3]=tag;ground.groundRevision++;
  fit.update();assert.equal(mesh.geometry,g)
 }
 ink[3]=4;ground.groundRevision++;fit.update();
 let freed=0;g.addEventListener('dispose',()=>freed++);
 mesh.geometry.dispose();assert.equal(freed,1);
 ground.loaded.clear();fit.dispose();assert.equal(freed,1);
 mesh.material.dispose()
}
function arenaCheck(T){
 const {arenaExterior}=require('./arenaExterior.js');
 const scene=new T.Scene(),root=new T.Group(),wall=new T.Group(),bowl=new T.Group();
 wall.name='facade';bowl.name='bowl';root.add(wall,bowl);scene.add(root);
 const source=new T.BoxGeometry(),original=new T.MeshBasicMaterial();
 original.name='gym-wall';
 const mesh=new T.Mesh(source,original);wall.add(mesh);
 mesh.position.set(12,15,9);scene.updateMatrixWorld(true);
 // Simulate the empty native draw list left by a distant frame.
 const triangle=new Uint32Array([0,2,1]),cells=[{levels:[triangle,triangle,new Uint32Array()]}];
 source.setIndex([]);source.setDrawRange(0,0);
 const view={scene,partitions:{assemblies:[{root,batches:[{mesh,cells}]}]}};
 const damage={bindSite:m=>assert.notEqual(original,m)};
 assert.equal(arenaExterior({scene},damage),undefined);
 const far=arenaExterior(view,damage),cover=scene.children[1],remote=cover.children[0];
 let freed=0;
 for(const item of [remote.geometry,remote.material])item.addEventListener('dispose',()=>freed++);
 assert.notEqual(source.attributes.position,remote.geometry.attributes.position);
 assert.deepEqual(remote.geometry.index.array,triangle);
 assert.deepEqual(remote.matrix.elements,mesh.matrixWorld.elements);
 far.sync(true);assert.equal(cover.visible,false);
 root.visible=false;far.sync(true);assert(cover.visible);
 far.sync(false);assert.equal(cover.visible,false);
 root.removeFromParent();far.sync(true);assert.equal(cover.visible,false);
 far.dispose();assert.equal(freed,2);assert.equal(scene.children.length,0);
 assert.equal(source.index.count,0);source.dispose();original.dispose()
}
function check(T){
 sportCheck(T);arenaCheck(T);
 const scene=new T.Scene(),eye=new T.Vector3(0,1,0),aim=new T.Vector3(0,1,1);
 const lens={fov:52,aspect:16/9,far:600};
 let samples=0;
 const crowd=createCrowd(scene,{height:()=>{samples++;return 0}});
 const s={time:1,u:[]},stats=crowd.stats;
 const shown=u=>!u.hidden&&!u.dead;
 function populate(z){
  s.u.length=0;
  for(let i=0;i<80;i++){
   const foot=[];
   for(let j=0;j<15;j++){
    const n=i*15+j,x=(n%48-23.5)*90,depth=z*100+(Math.floor(n/48)-12)*70;
    foot.push(j,x,depth,63,n%5?18:0,100,[0,64,0,9216,512][n%5])
   }
   s.u.push({i,k:2,t:i%2,people:15,x:0,z,foot})
  }
 }
 function draw(reset=true,low=false){
  samples=0;s.time+=.05;
  crowd.draw(s,eye,.05,reset,low,shown,aim,lens);
  assert.equal(stats.instanced,stats.posed+stats.bodies+stats.far);
  assert.equal(stats.foot,stats.instanced+stats.rigs)
 }
 const peak=new Map();
 function verifyWeights(){
  let instances=0,bytes=0;
  for(const m of scene.children)if(m.visible&&m.morphTexture){
   const {width,height,data}=m.morphTexture.image,a=m.geometry.attributes.wsPose;
   peak.set(m,Math.max(peak.get(m)||16,m.count));
   assert(height>=m.count&&height<2*peak.get(m));
   assert.equal(a.updateRanges[0].count,m.count*4);
   for(let i=0;i<m.count;i++){
    const first=a.getX(i),second=a.getY(i),wa=a.getZ(i),wb=a.getW(i);
    assert(Math.abs(data[width*i]-(1-wa-wb))<1e-6);
    for(let k=0;k<width-1;k++)assert.equal(data[width*i+k+1],(k===first?wa:0)+(k===second?wb:0))
   }
   const shader={vertexShader:T.ShaderLib.standard.vertexShader};
   m.material.onBeforeCompile(shader);
   assert.match(shader.vertexShader,/attribute vec4 wsPose/);
   assert.doesNotMatch(shader.vertexShader,/#include <morph(instance|normal|target)_vertex>/);
   const other={vertexShader:'void main(){}'};m.material.onBeforeCompile(other);
   assert.equal(other.vertexShader,'void main(){}');
   instances+=m.count;bytes+=data.byteLength
  }
  assert.equal(instances,1200);
  assert(bytes<100000)
 }
 try{
  populate(50);draw();assert.equal(stats.posed,1200);verifyWeights();
  for(const u of s.u)for(let i=0;i<u.foot.length;i+=7){
   u.foot[i+1]++;u.foot[i+2]+=3;
   if(u.foot[i+6]===512)u.foot[i+6]=1024
  }
  draw(false);verifyWeights();
  populate(114);draw();assert.equal(stats.foot,1200);assert.equal(stats.bodies,720);
  let vertices=0,triangles=0;
  for(const m of scene.children)if(m.visible&&m.isInstancedMesh){
   const g=m.geometry;
   vertices+=g.attributes.position.count*m.count;triangles+=g.index.count*m.count/3
  }
  assert.equal(triangles,720*16*12+480*5*12);
  assert.equal(vertices,2*triangles);
  draw(true,true);assert.equal(stats.far,1200);
  aim.z=-1;draw();assert.equal(samples,0);assert.equal(stats.foot,0);
  aim.z=1;populate(20);
  for(const u of s.u)if(u.t)u.hidden=true;
  draw();assert.equal(stats.rigs,32);
  const watched=s.u[78],slot=7;
  assert(crowd.focus(s,false,watched,slot));
  draw(false);assert.equal(stats.rigs,32);
  assert(scene.children.some(m=>m.name.startsWith('Patrol B')&&
   m.position.x===watched.foot[slot*7+1]/100&&m.position.z===watched.foot[slot*7+2]/100));
  for(const u of s.u)u.hidden=true;
  draw(false);assert.equal(samples,0);assert.equal(stats.foot,0);
  assert(!scene.children.some(m=>m.name.startsWith('Patrol ')));
  // A nearly vertical camera sees both sides of its ground projection.
  populate(0);eye.set(0,140,-.01);aim.set(0,0,0);lens.aspect=.5;
  draw();assert.equal(stats.foot,1200)
 }finally{
  crowd.dispose();releaseTrooperAssets()
 }
 assert.equal(scene.children.length,0);
 console.log('PASS 1,200 infantry, indexed geometry, pose weights, fog, priority and inactive rigs')
}
