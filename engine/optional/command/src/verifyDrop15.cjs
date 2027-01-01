// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {opening}=require('./lowSpace.js'),{advance}=require('./actorMotion.js');
const {cell}=require('./shelter.js');
const plain={segment:()=>true,height:()=>0,hit:()=>null};
function seed(){
 const m={id:21,team:0,x:0,z:0,yaw:.05,tx:0,tz:1.05,pose:2,crawling:true,poseReady:.58,
          energy:1,speed:0,vx:0,vz:0,stamina:1,stuck:0};
 const q={id:10,team:0,x:.22,z:1.34,yaw:Math.PI/2,tx:8,tz:1,pose:2,crawling:true,poseReady:.13,
          speed:.6,vx:.6,vz:0,stamina:1,stuck:0};
 const bins=new Map([[cell(q.x,q.z),q]]);
 return {m,q,bins}
}
const {m,q,bins}=seed(),a=opening(plain,m,bins,0,1);
assert(Math.abs(a)>.5&&Math.abs(a)<.8);
assert.equal(opening({...plain,segment:()=>false},m,bins,0,1),0);
assert.equal(opening({...plain,height:(x,z)=>x*2},m,bins,0,1),0);
for(const patch of [{team:1},{pose:1},{poseReady:-1},{poseReady:.9},{x:3.1},{z:-1}]){
 const sample=seed();Object.assign(sample.q,patch);
 assert.equal(opening(plain,sample.m,sample.bins,0,1),0)
}
function run(sample,checkpoint=false){
 let {m,q,bins}=sample;
 const u={path:[],t:0,heading:0};
 for(let i=0;i<34;i++){
  const before=m.yaw,x=m.x,z=m.z,now=i*.05;
  if(i>12)q.x+=.03;
  advance(plain,u,m,now,.05,bins,[],null,2.2,1,0,0);
  assert.ok(Number.isFinite(m.yaw)&&Number.isFinite(m.speed));
  assert.ok(Math.abs(m.yaw-before)<=.11251);
  assert.ok(Math.hypot(m.x-x,m.z-z)<=.78*.05+.00001);
  if(i===11){
   assert.ok(Math.abs(m.yaw)>.5);assert.equal(m.speed,0);
   if(checkpoint)m=JSON.parse(JSON.stringify(m))
  }
 }
 assert.ok(m.z>.05);assert.equal(m.pullYaw,null);
 return m
}
assert.deepEqual(run(seed()),run(seed(),true));
console.log('ok: simultaneous drop, team, grade, wall, priority, real speed, release and checkpoint')
