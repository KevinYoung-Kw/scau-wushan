// SPDX-License-Identifier: MIT
// Node 24. Skin, kit identity, load transfer and public blast reactions.
// No browser, GPU, map data, network or changes to the simulation.
const assert=require('node:assert/strict');
const {makeTrooper,releaseTrooperAssets}=require('./trooper.js');
const {createCrowd}=require('./crowd.js');
const {min,max,abs,PI}=Math;
const flat=()=>0;
module.exports=import('three').then(T=>{
 const v=new T.Vector3(),materials=new Set(),atlases=new Set(),sizes=[[],[]];
 const guard=[],profile=[],gaps=[],knees=[];
 const range=a=>max(...a)-min(...a);
 function uniform(skin,team,style,low){
  const {material,geometry:g}=skin,{position:p,uv,skinIndex:j}=g.attributes;
  materials.add(material);
  assert.equal(material.roughnessMap,material.metalnessMap);
  for(const m of [material.map,material.roughnessMap]){
   assert.equal(m.image.width,256);assert.equal(m.image.height,512);atlases.add(m)
  }
  assert.equal(skin.skeleton.bones.length,12);
  assert.equal(g.groups.length,0);
  assert(p.count<=(low?1976:8997));
  assert(g.index.count/3<=(low?2422:10426));
  sizes[+low].push([p.count,g.index.count/3]);
  // The six recognition tabs occupy the same bind-space corners in
  // both meshes. The carrier's back tab is in one of four atlas cells.
  const tags=[];
  for(let i=0;i<p.count;i++)if(uv.getY(i)>.9){
   const k=j.getX(i),x=p.getX(i),y=p.getY(i),z=p.getZ(i);
   const slot=Math.floor(uv.getX(i)*256/51);
   assert.equal(slot,k===1&&z<0?style+1:0);
   tags.push([k,x,y,z])
  }
  assert.equal(tags.length,6*24);
  const tab=tags.filter(a=>a[0]===1&&a[3]<0);
  assert.equal(tab.length,24);
  if(!low&&!team)profile.push(min(...tab.map(a=>a[3])));
  // The rear patch cannot sit under a displaced fabric triangle.
  for(const k of [1,2]){
   const t=tags.filter(a=>a[0]===k&&a[3]<-.09);
   assert.equal(t.length,24);
   const z=min(...t.map(a=>a[3])),y0=min(...t.map(a=>a[2])),y1=max(...t.map(a=>a[2]));
   for(let i=0;i<p.count;i++){
    if(j.getX(i)!==k||uv.getY(i)>.9||abs(p.getX(i))>.06)continue;
    const y=p.getY(i);
    if(y>y0&&y<y1)assert(p.getZ(i)>z,'covered tab')
   }
  }
  return tags
 }
 function standing(skin){
  const {bones}=skin.skeleton;
  return [bones[0].position.y,bones[1].rotation.y,bones[2].rotation.x,bones[2].rotation.y,
   bones[3].rotation.x,bones[3].rotation.y]
 }
 function testPose(team,style){
  const a=makeTrooper(team,true,style),root=a.root,skin=root.children[0],{bones}=skin.skeleton;
  try{
   const id=Array.from({length:16},(_,i)=>i+48).find(n=>(Math.imul(n^(team*31337),0x9e3779b1)>>>30)===style);
   a.setStyle(style,id);
   const sample=(t,pose,d,snap=true,speed=0,phase=0)=>{
    a.update(1/60,speed,0,0,t,d,phase,pose,snap,speed>0,flat);
    root.updateMatrixWorld(true);
    return standing(skin)
   };
   const idle=sample(2,0,4);
   guard.push(idle);
   const near=uniform(skin,team,style,false);
   sample(2,0,27);
   assert.deepEqual(uniform(skin,team,style,true),near);
   a.setStyle(style,id+16);const other=sample(2,0,4);
   assert(abs(other[3]-idle[3])>.001||abs(other[4]-idle[4])>.001);
   a.setStyle(style,id);assert.deepEqual(sample(2,0,4),idle);
   const {position:p,skinIndex:j,skinWeight:w}=skin.geometry.attributes;
   const parts=Array.from({length:12},()=>[]);
   for(let i=0;i<p.count;i++){
    const k=w.getX(i)>.5?j.getX(i):j.getY(i);
    if(k!==5&&k!==8&&k!==6&&k!==9&&k!==10&&k!==11)continue;
    v.fromBufferAttribute(p,i).applyMatrix4(skin.skeleton.boneInverses[k]);
    if((k===5||k===8)&&v.y<-.11)continue;
    parts[k].push(i)
   }
   function floor(k){
    let y=Infinity;
    for(const i of parts[k]){
     v.fromBufferAttribute(p,i);
     skin.applyBoneTransform(i,v).applyMatrix4(skin.matrixWorld);y=min(y,v.y)
    }
    return y
   }
   let minZ=Infinity,prev=null;
   for(let i=1;i<=100;i++){
    sample(2+i/60,i<=54?4:0,4,false);
    const tip=a.muzzle.getWorldPosition(v.clone());
    assert(tip.y>.19,'barrel dipped under the ground');
    if(prev)assert(tip.distanceTo(prev)<.134,'discontinuous weapon transition');
    prev=tip;
    minZ=min(minZ,bones[3].position.z);
    assert(min(floor(6),floor(9))>-.006);
    if(i===48){
     const L=bones[5].getWorldPosition(v.clone()),R=bones[8].getWorldPosition(v.clone());
     knees.push(R.x-L.x);gaps.push(min(floor(5),floor(8)));
     assert(abs(a.feet[1].z-a.feet[0].z)>.008)
    }
   }
   assert(minZ<-.005,'stock not drawn in on descent');
   for(let i=0;i<36;i++){
    const f=i/36;
    root.position.z=f*.54;sample(5+f,4,4,!i,.54,f*2*PI);
    const elbow=min(floor(10),floor(11)),knee=min(floor(5),floor(8));
    assert(elbow>-.004&&elbow<.012,'elbow lost contact');
    assert(knee>-.007&&knee<.028,'supporting knee missed ground')
   }
  }finally{skin.skeleton.dispose()}
 }
 function reactions(){
  const scene=new T.Scene(),crowd=createCrowd(scene,{height:flat});
  const unit={i:0,t:0,k:2,people:1,x:0,z:0,hp:100,foot:[0,0,0,0,0,100,0]};
  const s={time:2,u:[unit]},aim=new T.Vector3(0,1,0),eye=new T.Vector3(0,1,-6);
  const lens={fov:52,aspect:1.7,far:700,team:0};
  const h={n:1,a:[3,24,0],b:[3,0,0],from:-1,to:-1,blast:true,done:true,t:1.76,duration:.04};
  function read(event,extra={},view=lens,reset=true){
   const snap={...s,fx:event?[event]:[],...extra},before=JSON.stringify(snap);
   crowd.draw(snap,eye,.025,reset,false,()=>true,aim,view);
   assert.equal(JSON.stringify(snap),before,'changed projected game state');
   const r=scene.children.find(m=>m.name.startsWith('Patrol '));
   assert(r);assert.equal(r.position.length(),0);
   return standing(r.children[0])
  }
  try{
   const idle=read(),start=read(h);
   assert(idle[0]-start[0]>.05&&start[2]-idle[2]>.1,'no near blast response');
   assert.deepEqual(start,read(h,{},lens,false));
   for(const patch of [{hidden:true},{audience:2},{done:false},{blast:false},{wall:true},
    {t:2},{t:1},{from:77},{b:[16,0,0]},{b:[0,24,0]},{b:null},{b:[NaN,1,0]}]){
    assert.deepEqual(read({...h,...patch}),idle)
   }
   assert.deepEqual(read(h,{sight:[]}),idle);
   assert.deepEqual(read(h,{traces15:{team:1,board:'///'}}),idle);
   assert.deepEqual(read(h,{},{...lens,lab:true}),idle);
   assert.deepEqual(read(h,{},{...lens,team:undefined}),idle);
   const air={done:true,t:0,until:1.8,end:[1,.72,0]};
   assert(read(null,{raids:[air]})[0]<idle[0]-.05);
   for(const patch of [{hidden:true},{done:false},{blocked:true},{until:2.1}]){
    assert.deepEqual(read(null,{raids:[{...air,...patch}]}),idle)
   }
   assert.deepEqual(read(),idle);
   console.log('PASS public blast response, hidden/future/remote events, pause and unchanged game state')
  }finally{crowd.dispose()}
 }
 try{
  for(const t of [0,1])for(let k=0;k<4;k++)testPose(t,k);
  assert.equal(materials.size,2);assert.equal(atlases.size,4);
  assert.equal(new Set(profile).size,4);
  assert(range(guard.map(x=>x[3]))>.13);
  assert(range(guard.map(x=>x[4]))>.17);
  assert(range(knees)>.035);
  assert(min(...gaps)>-.004&&max(...gaps)<.018);
  console.log('PASS 8 kits, 2 materials, 4 atlases, matching tabs, individual guard, support, rise and crawl');
  console.log('max vertices / triangles by distance',sizes.map(a=>[max(...a.map(x=>x[0])),max(...a.map(x=>x[1]))]));
  reactions()
 }finally{releaseTrooperAssets()}
});
