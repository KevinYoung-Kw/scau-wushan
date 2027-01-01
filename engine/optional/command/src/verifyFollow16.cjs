// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {course16,followTarget16}=require('./followTarget16.js')
const {AT_QUEUE,MAKING_ROOM}=require('./marchSignals15.js')
const {createCameraMove}=require('./zoom.js')
for(const team of [0,1]){
 const rig={x:0,z:0,angle:.51,tilt:.3,d:9,desired:9,follow:4,flight:-1,tracking:true}
 const move=createCameraMove(rig)
 const f={rig,glide:(...args)=>{move.cancel();move.start(...args)},stopZoom:move.cancel,
  get travelling(){return move.active}}
 const u={i:4,t:team,k:2,x:100,z:200,people:3,foot:[0,0,0,0,0,0,0,2,812,0,0,0,0,0,4,0,554,0,0,0,0]}
 const s={time:100,u:[]};s.u[4]=u
 const g={s,team,watchMan:{i:4,j:0,quick:true},selected:[0,1],air:-1}
 const calls=[]
 const update=followTarget16(g,f,t=>calls.push(t))
 update();assert.equal(g.viewSubject16.j,0)
 u.foot.splice(0,7);s.time+=.05;u.people--
 update();assert.deepEqual(g.watchMan,{i:4,j:4,quick:true})
 assert.ok(f.travelling);assert.equal(rig.z,0)
 for(let i=0;i<50;i++){
  update();const prev=rig.z
  move.tick(1/60,{x:0,z:5.54})
  assert.ok(rig.z>=prev&&rig.z-prev<.4)
 }
 assert.equal(rig.z,5.54);assert.equal(rig.follow,4)
 assert.equal(calls.length,1);assert.deepEqual(g.selected,[0,1])
 g.watchMan={i:4,j:4};u.foot.splice(7,7);u.people--;update()
 assert.equal(rig.follow,-1);assert.equal(g.watchMan,null)
 assert.equal(g.viewSubject16,null);assert.equal(calls.length,2)
 g.watchMan={i:4,j:2,quick:true};rig.follow=4;u.t=1-team;update()
 assert.equal(g.viewSubject16,null);assert.equal(rig.follow,-1)
 assert.deepEqual(g.selected,[0,1])
}
const bearing=course16()
function pose(x,z,yaw,flags=0){return {i:0,j:0,x,z,yaw,flags}}
assert.equal(bearing(pose(1,3,0),true,0),0)
for(let i=0;i<40;i++){
 const p=pose(1+(i%2)*2,3,Math.sin(i)*Math.PI,i%2?AT_QUEUE:MAKING_ROOM)
 assert.equal(bearing(p,false,p.yaw),0)
}
assert.equal(bearing(pose(7,3,0),false,0),0)
assert.equal(bearing(pose(10,3,0),false,0),Math.PI/2)
console.log('PASS maintained course through queue, explicit stop, automatic adjacent focus, seat selection')

// An automatic follow can turn along a passage. Do not turn either
// the camera or the subject when a player owns the orbit.
{
 const {followLens16}=require('./followLens16.js')
 let hits=0
 const P={height:()=>0,hit(x,y,z,a,b,c,damage){
  hits++
  if(damage?.gap||Math.abs(a)<1.68)return null
  const t=(Math.sign(a)*1.68-x)/(a-x)
  return {x:x+(a-x)*t,y:y+(b-y)*t,z:z+(c-z)*t,solid:true}
 }}
 const lens=followLens16(P)
 const subject=Object.freeze({i:4,j:1,x:0,z:0})
 const bearing=lens.choose(subject,8.6,.22,.44,0)
 assert.ok(Math.abs(bearing)<.13)
 assert.ok(hits<=100)
 const before=hits
 for(let f=0;f<7;f++)assert.equal(lens.choose(subject,8.6,.22,.44,1/60),bearing)
 assert.equal(hits,before)
 assert.equal(lens.choose(subject,8.6,.22,.44,.24,{gap:true}),.44)
 assert.equal(lens.across(subject,{x:0,z:20}),false)
 assert.equal(lens.across(subject,{x:12,z:10}),true)
 assert.equal(lens.across(subject,{x:12,z:10},{gap:true}),false)
 const calls=hits
 assert.equal(lens.choose(null,9,.22,.44,.2),.44)
 assert.equal(lens.choose(subject,75,.22,.44,.2),.44)
 assert.equal(lens.choose(subject,8,1.11,.44,.2),.44)
 assert.equal(hits,calls)
 const sealed=followLens16({height:()=>0,hit:()=>({x:.1,z:.1,solid:true})})
 assert.equal(sealed.choose(subject,8,.2,.6,0),.6)
}
console.log('PASS corridor lens, unobstructed course, natural cadence, inactive and wide views')

// Short-range handover around a rectangular building. Neither the room's
// pathfinder nor a Three scene is required for this geometry regression.
{
 const {followLens16}=require('./followLens16.js')
 const a=Object.freeze({x:6,z:-1,d:8.6,angle:Math.PI/2,tilt:.245,flight:-1,tracking:true,follow:4})
 const b=Object.freeze({x:-4,z:8,i:4,j:2})
 function box(x,z,X,Z,r=0){
  let lo=0,hi=1,nx=0,nz=0
  for(const [p,v,k]of [[x,X-x,0],[z,Z-z,1]]){
   if(!v){if(p< -r||p>7+r)return;continue}
   const t=((v>0?-r:7+r)-p)/v
   if(t>lo){lo=t;nx=k?0:-Math.sign(v);nz=k?-Math.sign(v):0}
   hi=Math.min(hi,((v>0?7+r:-r)-p)/v)
  }
  if(lo<=hi)return {solid:true,nx,ny:0,nz}
 }
 const P={height:()=>0,hit:(x,y,z,X,Y,Z,cuts)=>cuts?.blocked?{solid:true}:box(x,z,X,Z),
  segment:(x,z,X,Z,r)=>!box(x,z,X,Z,r)}
 const guide=followLens16(P)
 assert(guide.across(a,b))
 function start(){
  const rig={...a},move=createCameraMove(rig),path=guide.corner(a,b)
  assert.equal(typeof path,'function')
  move.start(b.x,b.z,a.d,a.angle,a.tilt,b.i,1,path)
  return {rig,move}
 }
 const {rig,move}=start()
 let n=0
 while(move.active){
  const {x,z}=rig
  assert(move.tick(1/60,b));assert(P.segment(x,z,rig.x,rig.z,.24))
  assert(Math.hypot(rig.x-x,rig.z-z)<.8)
  assert.deepEqual([rig.follow,rig.d,rig.angle,rig.tilt],[b.i,a.d,a.angle,a.tilt])
  assert(++n<=61)
 }
 assert(n>=59);assert.deepEqual([rig.x,rig.z],[b.x,b.z])
 assert.equal(guide.corner(a,{...b,z:30}),undefined)
 assert.equal(guide.corner(a,{...b,x:6}),undefined)
 assert.equal(followLens16({...P,segment:()=>false}).corner(a,b),undefined)
 const blocked=start()
 assert.equal(blocked.move.tick(.02,b,{blocked:true}),false)
 assert(!blocked.move.active);assert.equal(blocked.rig.follow,b.i)
 const manual=start()
 assert(manual.move.tick(.02,b));manual.move.cancel()
 const stop={...manual.rig};assert.equal(manual.move.tick(.03,b),false)
 assert.deepEqual(manual.rig,stop)
}
console.log('PASS corner handover, obstruction fallback and manual interruption')
