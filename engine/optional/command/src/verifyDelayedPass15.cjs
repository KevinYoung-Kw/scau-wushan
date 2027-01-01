// SPDX-License-Identifier: MIT
// An isolated member at a work site should keep the existing file spacing
// while approaching. Only a stationary, delayed return can pass the crew.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {advance}=require('./actorMotion.js');
const {cell}=require('./shelter.js');
function simulate(t,mode){
 const sign=t?1:-1,dt=.05;
 const u={i:1,t,x:sign*60,z:0,v:2,heading:0,engage:-1,path:[[sign*60,0]],stance:'assault'};
 let m={id:18,j:2,team:t,x:0,z:0,vx:0,vz:0,speed:0,tx:sign*60,tz:0,stamina:1,energy:1,pose:0,
  faceX:0,faceZ:0,yaw:0,lookUntil:0,tight:true,rejoining:true,interval:3,stuck:0};
 const q={id:32,j:0,team:t,x:3.10*sign,z:0,tx:3.10*sign,tz:0,vx:0,vz:0,speed:0,pose:0,work:true,tight:true,interval:3};
 if(mode==='manual')u.manualOrder=true;
 if(mode==='engaged')u.engage=5;
 if(mode==='near')u.x=30*sign;
 if(mode==='pending')u.pending=1;
 if(mode==='safe')u.safe=true;
 if(mode==='hold')u.path=[];
 if(mode==='job')u.jobSite=5;
 if(mode==='guard')u.stance='guard';
 if(mode==='alert')m.threat=true;
 if(mode==='file')q.work=false,q.rejoining=true,q.stuck=1.9;
 if(mode==='ordinary')q.work=false;
 if(mode==='squad')q.id=17;
 const P={segment:(x,z,X,Z,r)=>r===.32&&Math.abs(Z)<3};
 const passing=['worker','save'].includes(mode);
 let closest=Infinity,first=null;
 for(let i=0;i<=400;i++){
  const now=100+i*dt;
  if(mode==='save')if(i===207)m=deserialize(serialize(m));
  if(mode==='reset')m.aiming=i===220;
  const bins=new Map();
  for(const p of [m,q]){
   const key=cell(p.x,p.z);
   p.nextInBin=bins.get(key);bins.set(key,p)
  }
  const oldX=m.x,oldZ=m.z,order=JSON.stringify(u);
  advance(P,u,m,now,dt,bins,[],[],2.2,0,sign,(u.x-m.x)**2+m.z*m.z);
  assert.equal(JSON.stringify(u),order);
  assert.equal(q.x,3.10*sign);assert.equal(q.z,0);assert.equal(q.speed,0);
  assert.ok(Math.hypot(oldX-m.x,oldZ-m.z)<=.1210001,mode);
  assert.ok(P.segment(oldX,oldZ,m.x,m.z,.32));
  closest=Math.min(closest,Math.hypot(q.x-m.x,q.z-m.z));
  if(m.x*sign>.1)first??=now;
  if(now<115)assert.ok(m.x*sign<.1,mode);
 }
 assert.ok(closest>=.8,mode);
 if(passing){assert.ok(first>=115,mode);assert.ok(m.x*sign>5,mode)}
 else assert.equal(first,null,mode);
 return [m.x,m.z,m.speed,m.stamina,first,closest]
}
for(const t of [0,1]){
 const run=simulate(t,'worker');
 assert.deepEqual(simulate(t,'save'),run);
 for(const mode of ['file','manual','engaged','near','pending','safe','hold','job','guard','alert','ordinary','squad','reset'])simulate(t,mode)
}
console.log('PASS delayed file clearance and work crews, save, orders, combat and body spacing on both sides');
