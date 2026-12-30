// SPDX-License-Identifier: MIT
// Node 24. Synthetic resident triangles and public member rows only.
const assert=require('node:assert/strict');
const {visualGround}=require('./visualGround.js');
const {makeTrooper,releaseTrooperAssets}=require('./trooper.js');
const {createCrowd}=require('./crowd.js');
const {abs,max,min,sin,cos}=Math;
const close=(a,b)=>assert(abs(a-b)<1e-7,a+' != '+b);
function part(y,tag=0,w=2,rgb=[174,170,153]){
 const points=new Int16Array([-1,0,-1,-1,0,1,1,0,-1,1,0,-1,-1,0,1,1,0,1]);
 const ink=new Uint8Array(24);
 for(let j=0;j<6;j++)ink.set([...rgb,tag],4*j);
 const attributes={position:{itemSize:3,array:points},ink:{itemSize:4,array:ink}};
 const box={min:{x:-w,y,z:-w},max:{x:w,y,z:w}};
 return {box,count:2,level:0,material:0,mesh:{position:{x:0,y,z:0},scale:{x:w,y:w,z:w},geometry:{attributes}}}
}
function ground(){
 for(const delta of [.46,-.42]){
  const height=(x,z)=>1.2+delta*max(0,1-x*x-z*z);
  const land={loaded:[],groundRevision:0},g=visualGround(land,{height});
  const prepare=(...resident)=>{
   land.loaded=[{resident}];land.groundRevision++;g.prepare({x:0,z:0})
  };
  try{
   for(const t of [0,4]){
    prepare(part(1.2,t));close(g.height(0,0),height(0,0));close(g.footHeight(0,0),1.2);
    g.prepare({x:49,z:0});
    const faded=g.footHeight(0,0);
    assert(faded>min(1.2,height(0,0))&&faded<max(1.2,height(0,0)));
    g.prepare({x:60,z:0});close(g.footHeight(0,0),height(0,0))
   }
   for(const item of [part(1.2,0,.4),part(1.2,0,2,[246,247,247]),part(1.2,7),part(1.2,11),
    part(1.2,0,2,[170,55,33]),part(1.2+delta*2)]){
    prepare(item);close(g.footHeight(0,0),height(0,0))
   }
   prepare(part(1.2),part(height(0,0)+.046));close(g.footHeight(0,0),height(0,0)+.046);
   prepare();close(g.footHeight(0,0),height(0,0))
  }finally{g.dispose()}
 }
 console.log('PASS local turf and paving, narrow steps, separate levels, paint, range fade and eviction')
}
module.exports=import('three').then(T=>{
 ground();
 const flat=()=>0,V=T.Vector3;
 function ankles(other,raw=false){
  const scene=new T.Scene(),crowd=createCrowd(scene,{height:flat});
  const member=(i,x,z,yaw)=>({i,t:0,k:2,x,z,people:1,foot:[0,x*100,z*100,yaw*100,0,100,1024]});
  const unit=member(0,0,0,1.57),next=member(1,-.58,-1.21,0);
  const s={time:2,u:[unit,next],...raw&&{sight:[]}};
  next.hidden=!other;
  const before=JSON.stringify(s);
  function draw(reset){
   crowd.draw(s,new V(0,2,-6),1/60,reset,false,u=>!u.hidden,new V(0,1,0),{fov:55,far:300,aspect:1.65,team:0});
   scene.updateMatrixWorld(true);
   const r=scene.children.find(g=>g.name.startsWith('Patrol ')&&g.position.length()<1e-8);
   assert(r,'root moved to solve a leg collision');
   const b=r.children[0].skeleton.bones;
   const left=b[6].getWorldPosition(new V()),right=b[9].getWorldPosition(new V());
   const rifle=b[3].getWorldDirection(new V());
   return {centre:(left.z+right.z)*.5,aim:Math.atan2(rifle.x,rifle.z)}
  }
  try{
   const a=draw(true),b=draw(false);
   close(a.centre,b.centre);close(a.aim,b.aim);
   assert.equal(JSON.stringify(s),before);
   return a
  }finally{crowd.dispose()}
 }
 function pivot(){
  const a=makeTrooper(0,true,1),skin=a.root.children[0],bones=skin.skeleton.bones;
  try{
   for(let i=0;i<=48;i++){
    a.root.rotation.y=i*.061;
    a.update(1/60,0,0,0,i/60,6,0,3,!i,false,flat);
    a.root.updateMatrixWorld(true);
    const rear=bones[8].getWorldPosition(new V());
    assert(rear.y>.08&&rear.y<.174,'rear knee left the support plane')
   }
   a.root.rotation.y=0;
   for(let i=0;i<=60;i++){
    a.root.position.set(i*.02,0,i*.02);
    a.update(1/60,1.7,0,0,2+i/60,6,i*.12,0,!i,false,flat);
    a.root.updateMatrixWorld(true)
   }
   const aim=bones[3].getWorldDirection(new V());
   assert(bones[0].rotation.y>.3&&abs(Math.atan2(aim.x,aim.z))<.14);
   close(a.root.position.x,1.2);close(a.root.position.z,1.2)
  }finally{skin.skeleton.dispose()}
 }
 try{
  const clear=ankles(false),publicView=ankles(true),raw=ankles(true,true);
  close(clear.centre,raw.centre);
  assert(publicView.centre-clear.centre>.18);
  close(clear.aim,publicView.aim);
  pivot();
  console.log('PASS prone clearance, hidden and raw poses, fixed clock, kneeling pivot and preserved aim')
 }finally{releaseTrooperAssets()}
});
