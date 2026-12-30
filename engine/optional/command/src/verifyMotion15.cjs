// SPDX-License-Identifier: MIT
// Node 24. Test skinned boot vertices, not IK targets or a motion flag.
// No WebGL, simulation steps, map files or machine-specific timing gates.
const assert=require('node:assert/strict');
const {makeTrooper,releaseTrooperAssets}=require('./trooper.js');
const {strideMeters,crawlMeters}=require('./trooperIK.js');
const {createCrowd}=require('./crowd.js');
const {sin,cos,abs,max,min,hypot,PI}=Math;

module.exports=import('three').then(T=>{
 const rig=makeTrooper(0,true,1),root=rig.root,skin=root.children[0];
 const {bones,boneInverses}=skin.skeleton,probes=new WeakMap();
 function markers(){
  const g=skin.geometry;
  if(probes.has(g))return probes.get(g);
  const {position,skinIndex,skinWeight}=g.attributes,sets=[[],[],[],[]];
  for(let i=0;i<position.count;i++){
   const w=skinWeight.getX(i),k=skinIndex.getX(i),b=w===1?k:skinIndex.getY(i);
   assert(abs(w+skinWeight.getY(i)-1)<1e-6,'joint weights must sum to one');
   if(w!==1&&w!==0||![6,9,10,11].includes(b))continue;
   const p=new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(boneInverses[b]);
   if(b>=10)sets[b-8].push(p);
   else if(p.y<-.089||p.z>.17)sets[b===6?0:1].push(p)
  }
  assert(sets.every(s=>s.length));
  probes.set(g,sets);return sets
 }
 function sample(fps,speed,heading,path,pose=0,slope=0){
  const ground=(x,z)=>slope*(z+.42*x),dt=1/fps;
  let prev,support=0,slip=0,elbow=0,high=0,hip=null,jump=0;
  for(let frame=0;frame<=fps*3;frame++){
   const t=frame*dt,k=typeof pose==='function'?pose(t):pose;
   const x=t*speed*sin(path),z=t*speed*cos(path),yaw=heading(t);
   const phase=.23+t*speed/(k===4?crawlMeters:strideMeters(speed));
   root.position.set(x,ground(x,z),z);root.rotation.y=yaw;
   const args=[dt,speed,0,0,t,5,phase*2*PI,k,!frame,k===4,ground];
   rig.update(...args);root.updateMatrixWorld(true);
   assert.equal(root.position.x,x);assert.equal(root.position.z,z);
   const next=bones[0].position.y;
   if(hip!==null)jump=max(jump,abs(next-hip)/dt);
   hip=next;
   if(frame%7===3){
    const before=bones.map(b=>b.matrixWorld.clone());
    rig.update(...args);root.updateMatrixWorld(true);
    for(const [i,b] of bones.entries()){
     const changed=before[i].elements.some((v,j)=>abs(v-b.matrixWorld.elements[j])>1e-8);
     assert(!changed,'pause advanced an animation')
    }
   }
   const points=markers().map((s,j)=>s.map(p=>{
    const v=p.clone().applyMatrix4(bones[[6,9,10,11][j]].matrixWorld);
    v.gap=v.y-ground(v.x,v.z);return v
   }));
   const low=points.map(list=>min(...list.map(v=>v.gap)));
   assert(min(low[0],low[1])>-.006,'buried sole');
   high=max(high,low[0],low[1]);
   if(k===4)elbow=max(elbow,min(low[2],low[3]));
   if(prev&&t>.4){
    // The same material point must be on the ground in both frames.
    let best=Infinity;
    for(let j=0;j<2;j++)for(const [i,v] of points[j].entries()){
     const p=prev[j][i];
     if(max(p.gap,v.gap)<.009)best=min(best,hypot(v.x-p.x,v.z-p.z))
    }
    if(isFinite(best)){support++;slip+=best/dt}
   }
   prev=points
  }
  assert(support>fps*2,'too few supported intervals');
  assert(jump<2.4,'pelvis jumped');
  return {fps,slip:+(slip/support).toFixed(4),elbow,high,support}
 }
 const zero=()=>0;
 try{
  for(const fps of [30,60]){
   const walk=sample(fps,1.5,zero,0),across=sample(fps,1.1,zero,PI/2);
   const ramp=sample(fps,1.65,zero,0,0,.16);
   const turn=sample(fps,0,t=>min(PI,t*2.2),0);
   const crawl=sample(fps,.7,zero,0,4);
   const rise=sample(fps,0,zero,0,t=>t<.5?0:t<1.45?4:t<2.25?3:0);
   for(const item of [walk,across,ramp,turn,crawl,rise]){
    assert(item.slip<.08,'sliding support '+JSON.stringify(item));
    assert(item.high>.035,'both shoes stayed on the ground')
   }
   assert(crawl.elbow<.012,'both elbows floated');
   console.log('PASS world contact at',fps,'Hz, mean m/s',
    [walk,across,ramp,turn,crawl,rise].map(x=>x.slip))
  }
  // A newly pooled skeleton must match a clean instance even if the
  // previous owner was turning on a slope or crawling in a different kit.
  rig.setStyle(3);
  const clean=makeTrooper(0,true,3);
  for(const a of [rig,clean]){
   a.root.rotation.y=1.3;a.root.position.set(-1200,0,-120);
   a.update(.025,1.6,.07,0,8,29,1.74,0,true,false,()=>0);
   a.root.updateMatrixWorld(true)
  }
  markers();
  for(const [i,b] of clean.root.children[0].skeleton.bones.entries()){
   assert(b.matrixWorld.elements.every((v,j)=>abs(v-bones[i].matrixWorld.elements[j])<1e-8))
  }
  clean.root.children[0].skeleton.dispose();
  const scene=new T.Scene(),crowd=createCrowd(scene,{height:()=>0});
  const unit={i:5,k:2,t:0,people:1,x:0,z:0,foot:[0,0,0,0,0,100,1]};
  const s={u:[unit],time:1},aim=new T.Vector3(0,1,0),eye=new T.Vector3(0,1,-8);
  let fired=0;
  const lens={fov:52,aspect:1.7,far:700,muzzle(u,tip,j){
   assert.equal(u,unit);assert.equal(j,0);
   assert(tip.getWorldPosition(new T.Vector3()).z>.65);
   assert.equal(tip.children.length,0);fired++
  }};
  try{
   crowd.draw(s,eye,.025,true,false,()=>true,aim,lens);
   assert.equal(fired,1);
   for(const d of [29,45,105]){
    eye.z=-d;s.time+=.025;unit.foot[6]=0;
    crowd.draw(s,eye,.025,false,false,()=>true,aim,lens);
    assert.equal(crowd.stats.foot,1);
    assert.equal(crowd.stats[d<32?'rigs':d<70?'posed':'bodies'],1)
   }
   assert.equal(fired,1);
   for(const m of scene.children)if(m.isInstancedMesh&&m.visible&&m.count===2){
    const mat=new T.Matrix4(),p=m.geometry.attributes.position;
    for(let i=0;i<m.count;i++){
     m.getMatrixAt(i,mat);let floor=Infinity;
     for(let j=0;j<p.count;j++)floor=min(floor,new T.Vector3().fromBufferAttribute(p,j).applyMatrix4(mat).y);
     assert(abs(floor)<.001,'distant resting boot lost terrain contact')
    }
   }
  }finally{crowd.dispose()}
  console.log('PASS stationary clock, rig reuse, detail bands and one muzzle anchor')
 }finally{
  skin.skeleton.dispose();releaseTrooperAssets()
 }
});
