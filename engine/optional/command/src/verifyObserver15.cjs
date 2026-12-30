// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {holdMargin,deadlineLine}=require('./frontStatus13.js')
{
 const s={time:2116.4,rules:{pace:'realism',holdTime:45},battle:{deadline:2134.7},
  zones:[null,null,{i:2,team:0,secured:true},{i:3,team:0,held:14.7}]}
 const ids=[2,3],read=()=>holdMargin(s,ids)
 assert.equal(read().short,'D缺12秒')
 s.time-=12
 assert.equal(read().short,'D余0秒');assert(!read().lost)
 s.time-=8.25;assert.equal(read().short,'D余8.25秒')
 s.zones[2].secured=false;assert.equal(read().short,'C缺6.45秒')
 s.zones[3].closed=s.time+20;assert.equal(read().short,'D缺11.7秒')
 s.rules.pace='quick';assert.equal(read(),null)
 s.rules.pace='realism';s.time-=100;delete s.zones[3].closed;assert.equal(read(),null)
 s.battle=null;assert.equal(read(),null)
}
{
 const s={time:4251.75,win:1,reason:'防守方守住第 4 区',rules:{pace:'realism',holdTime:45},
  battle:{phase:3,deadline:4251.75,tickets:386},zones:[]}
 const z=s.zones[7]={i:7,team:0,held:40.54999999999999}
 s.zones[6]={i:6,secured:true}
 const read=()=>holdMargin(s,[6,7]),end=()=>deadlineLine(s,[6,7])
 assert.equal(read().short,'H缺4.45秒')
 assert.match(end(),/40\.55 \/ 45 秒，至少还需 4\.45 秒。蓝方余 386 票/)
 z.closed=s.time+.05
 assert.equal(read().short,'H缺4.45秒')
 z.closed=s.time+.10
 assert.equal(read().short,'H缺4.5秒')
 assert.match(end(),/仍封锁 0\.1 秒/)
 s.win=0;assert.equal(end(),'')
 s.win=1;s.reason='进攻方兵力票耗尽';assert.equal(end(),'')
 s.reason='防守方守住第 4 区';s.time-=.05;assert.equal(end(),'')
 s.time+=.05;s.rules.pace='quick';assert.equal(end(),'')
}
const {candidates,frameSubject,selectShot,subjectAt}=require('./observer15.js')
const {marchReceipt}=require('./receipt15.js')
const {createCameraMove}=require('./zoom.js')
const f=(i,t)=>({i,slot:i,t,k:2,engage:-1,foot:[0,640,210,74,12,100,0,7,870,352,97,5,100,1]})
const tank={i:3,t:0,slot:3,x:45,yaw:.65,z:28,k:1,v:2,engage:-1}
const s={u:[f(0,0),{...f(1,0),dead:1,entry:true},f(2,1),tank,{...f(4,0),out:true},{...f(5,1),hidden:true}]}
let starts=0
const P={height:()=>0,clear:(x,z,r)=>x>r,hit(x,y,z,X,Y,Z){
 starts++
 return X<x&&Z<z
}}
assert.equal(subjectAt(s,0,2,7),undefined)
assert.equal(subjectAt(s,0,0,3),undefined)
assert.equal(subjectAt(s,0,1,7),undefined)
assert.equal(subjectAt(s,0,4,0),undefined)
assert.equal(subjectAt(s,1,5,7),undefined)
assert.deepEqual(candidates(s,1).map(u=>u.i),[2])
assert.deepEqual(candidates(s,0).map(u=>u.i),[0,3])
assert.equal(candidates(s,0,[],'man')[0].j,7)
assert.equal(candidates(s,0,[],'man',{i:0,j:0})[0].j,0)
assert.equal(candidates(s,0,[0])[0].i,3)
const p=selectShot(P,s,0,[],'man')
assert.equal(p.j,7)
assert(Math.abs(p.x-8.7)<1e-8)
assert.equal(p.z,3.52)
assert(starts>0&&p.lens.cost<2)
const wall=frameSubject(P,s,p,.55)
assert(wall.cost<2&&wall.angle!==.55)
for(const hz of [24,30,60,120]){
 const rig={x:0,z:0,d:2230,tilt:.26,angle:Math.PI,flight:-1,follow:-1}
 const move=createCameraMove(rig)
 const launch=()=>move.start(-1148,-330,6.9,-2.1,.205,0,7.25)
 launch()
 let frames=0,prev=rig.d
 while(move.active){
  assert(move.tick(1/hz,{x:-1148,z:-330}))
  assert(Number.isFinite(rig.d+rig.angle+rig.x+rig.z)&&rig.d<=prev+1e-8)
  assert(Math.log(prev/rig.d)<.085)
  prev=rig.d
  assert(++frames<9*hz)
 }
 assert.equal(rig.d,6.9)
 assert.equal(rig.x,-1148)
 assert.equal(rig.z,-330)
 launch()
 move.tick(1/hz,p)
 move.cancel()
 assert.equal(rig.follow,-1)
 assert.equal(move.active,false)
}
const receipt=marchReceipt(P,s,0,{ids:[0,1,1,3,4],action:'replace',steps:[{x:1.4,z:3}]},[{}, {r:2},{r:.5}])
assert.equal(receipt(1),'1 队受令 · 1 站 · 1 队待进场 · 1 队途经点净空不足 · 1 队不可用')
assert.match(receipt(2),/状态已变化/)
console.log('PASS observer seat, death, occlusion, handoff, continuous camera and march acknowledgements')

// A guardrail in front of the Huashan steps is high enough to eclipse
// a kneeling soldier but not a standing one. Repeatedly switching pose
// should not swing the follow camera up to a bird's eye view.
{
 const {cameraBoom}=require('./cameraBoom.js');
 let wall=1.2;
 const hit=(x,y,z,X,Y,Z)=>{
  const t=-1.57/Z;
  if(t>=0&&t<=1&&y+t*(Y-y)<=wall)return {x:0,y:y+t*(Y-y),z:-1.57}
 };
 const lens=cameraBoom({hit});
 const ticks=[],d=9.35,p=.214;
 for(let k=0;k<480;k++){
  const y=[1.1,.86,.95,.43][Math.floor(k/30)%4];
  const eye={x:0,z:-d*Math.cos(p),y:y+d*Math.sin(p)};
  const length=lens.solve({x:0,y,z:0},eye,d,1/60,null,!k,.41);
  assert.equal(length,1);
  assert(!hit(0,y,0,eye.x,eye.y,eye.z));
  ticks.push(Math.atan2(eye.y-y,-eye.z))
 }
 assert(Math.max(...ticks)<.59&&Math.max(...ticks)-Math.min(...ticks)<.04);
 wall=32;
 const eye={x:0,y:.43+d*Math.sin(p),z:-d*Math.cos(p)};
 lens.solve({x:0,y:.43,z:0},eye,d,1/60,null,false,.41);
 assert(!hit(0,.43,0,eye.x,eye.y,eye.z));
 console.log('PASS short rails, posture continuity and tall facade')
}

// The road outside Teaching Building 2 faces an authored curtain wall.
// Only its lower wall is solid in the gameplay mesh. A bare navigation
// exclusion and a soldier-follow camera must retain their normal pitches.
{
 const {cameraBoom}=require('./cameraBoom.js')
 const at={x:0,y:1.45,z:0},d=12,p=.225
 let opaque=true,barrier=true
 const hit=(x,y,z,X,Y,Z)=>{
  const t=(5.17-z)/(Z-z)
  if(opaque&&t>=0&&t<=1&&y+t*(Y-y)<3.05)return {solid:true,x:0,y:y+t*(Y-y),z:5.17}
 }
 const clear=(x,z)=>!barrier||z<4.4
 const lens=cameraBoom({hit,clear})
 const test=(street,tilt=p)=>{
  const eye={x:0,y:at.y+d*Math.sin(tilt),z:d*Math.cos(tilt)}
  assert.equal(lens.solve(at,eye,d,1/60,null,true,null,street),1)
  assert(!hit(0,at.y,0,eye.x,eye.y,eye.z))
  return eye.z
 }
 assert(test(true)<6.4&&test(true)>5)
 for(const a of [.35,.41,.52,.68,.8,1,1.1])assert(test(true,a)<6.4)
 assert(test(false)>10)
 barrier=false
 assert(test(true)>10)
 opaque=false;barrier=true
 assert(Math.abs(test(true)-d*Math.cos(p))<1e-6)
 console.log('PASS free street orbit, upper facade clearance and open edge')
}

// A nearly horizontal face clipped the camera to 6 cm above the
// pivot on a clear sidewalk. A higher roof or a work stays opaque.
{
 const {cameraBoom}=require('./cameraBoom.js')
 let height=1.8,fort=null
 function hit(x,y,z,X,Y,Z){
  const t=(height-y)/(Y-y)
  if(t>0&&t<=1)return {x:x+t*(X-x),z:z+t*(Z-z),y:height,ny:y<Y?-1:1,solid:true,fort}
 }
 const lens=cameraBoom({hit,clear:()=>true})
 const run=()=>{
  const eye={x:14,y:10.45,z:0},at={x:0,y:1.45,z:0}
  return {reach:lens.solve(at,eye,Math.hypot(14,9),1/60,[],true,null,true),at,eye}
 }
 const a=run()
 assert.equal(a.reach,1)
 assert(a.at.y>height&&a.eye.x===14)
 assert(Math.abs(a.eye.y-a.at.y-9)<1e-6)
 fort=0
 assert(run().reach<.1)
 fort=null; height=3.2
 assert(run().reach<.2)
 console.log('PASS low street pivot, overhead roof and fieldwork distinction')
}

// An aerial pivot crosses a low roof just as the arm approaches the old
// 205 m cutoff. The previous solver swung over the facade and snapped back
// to the requested pitch on the very next frame, including on descent.
{
 const {cameraBoom}=require('./cameraBoom.js')
 const at={x:0,y:1.1,z:0},pitch=1.16
 let near=0,top=false
 const hit=(x,y,z,X,Y,Z)=>{
  if(z===Z)return top&&Y>y?{x,y:y+2,z}:null
  const length=near&&z<Z?near:4
  const f=-length
  const t=(f-z)/(Z-z)
  if(t<0||t>1)return null
  return {x:0,y:y+t*(Y-y),z:f}
 }
 const lens=cameraBoom({hit})
 const shot=(d,p=pitch)=>{
  const eye={x:0,y:at.y+d*Math.sin(p),z:-d*Math.cos(p)}
  const reach=lens.solve(at,eye,d,1/30,null)
  return {eye,reach,a:Math.atan2(eye.y-at.y,-eye.z)}
 }
 for(const d of [218,206,202,190,170,110,68,63,68,110,165,175,185,195,206,218]){
  const {a,reach}=shot(d)
  assert(Math.abs(a-pitch)<1e-6)
  assert.equal(reach,1)
 }
 // A taller second wall immediately in front of the camera and a lens
 // inside a roof must still stop on the near side of the first facade.
 near=38
 assert(shot(98).eye.z>-4)
 near=0;top=true
 assert(shot(98).eye.z>-4)
 lens.reset()
 // A shallow shot at the same range must still collide with that facade.
 top=false
 assert(shot(98,.115).eye.z>-4)
 console.log('PASS aerial roof handoff, reverse facade and low-angle obstruction')
}

// The map skirt uses the actual outer vertex ring, even on a compact map.
const {PlaneGeometry}=require('three')
const {rimGeometry}=require('./mapMargin15.js')
for(const [w,h] of [[250,155],[400,248]]){
 const terrain=new PlaneGeometry(3200,1984,w,h)
 terrain.rotateX(-Math.PI/2);terrain.translate(0,0,-160)
 const v=terrain.attributes.position
 for(let i=0;i<v.count;i++)v.setY(i,Math.sin(v.getX(i))*5+Math.cos(v.getZ(i)))
 const g=rimGeometry(terrain),r=g.attributes.position
 const n=2*(w+h),xyz=(a,i)=>[a.getX(i),a.getY(i),a.getZ(i)]
 assert.equal(r.count,n*8)
 assert.equal(g.index.count,n*7*6)
 for(let i=0;i<r.count;i++){
  const [x,y,z]=xyz(r,i)
  assert(Number.isFinite(x+y+z))
  assert(Math.abs(x)>=1600||Math.abs(z+160)>=992)
  if(i< w)assert.deepEqual(xyz(r,i),xyz(v,i))
 }
 terrain.dispose();g.dispose()
}
