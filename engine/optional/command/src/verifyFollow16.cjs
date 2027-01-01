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
