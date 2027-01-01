// SPDX-License-Identifier: MIT
// Node 24. Regression probes for crossing a real vehicle footprint.
const assert=require('node:assert/strict');
const {advance}=require('./actorMotion.js');
const {deployment}=require('./deployment.js');
const {footContact,walkingFraction,leaveHull}=require('./vehiclePeople16.js');
const {serialize,deserialize}=require('node:v8');
const eq=[{r:1.15,length:4.4,v:9.6},{r:1.65,length:6.3,v:7.4},{r:.4,length:.6,v:3.6},{r:1.4,length:5.86,v:6.3}];
const P={segment:()=>true,height:()=>0,clear:()=>true,hit:()=>null,route:(x,z,X,Z)=>[[X,Z]]};
const sq=(x,z)=>x*x+z*z;
const copy=x=>deserialize(serialize(x));
function scene(t=0,x=.26,z=3.85){
 const m={x,z,id:16,team:t,j:0,hp:1,tx:x,tz:-20,vx:0,vz:0,speed:0,pose:0,yaw:Math.PI,
  interval:3,energy:1,stamina:1,faceX:0,faceZ:-1,tight:true,rejoining:true};
 const v={x:0,z:0,i:0,k:1,t,yaw:0,sup:0,group:0,v:1.7,wait:0,lock:-1,contact:-1,
  engage:-1,mode:'push',stance:'assault',path:[[0,8],[0,32],[0,77]]};
 const u={x:0,z:-45,i:1,k:2,t,yaw:Math.PI,heading:Math.PI,v:1.8,sup:0,lock:-1,contact:-1,
  engage:-1,men:[m],spreadBound:52,mode:'push',stance:'assault',trail:[],path:[[0,-80]]};
 const s={u:[v,u],time:0,tasks:[null,null],zones:[],battle:true,rules:{radius:32},terrainEpoch:0};
 return {m,u,v,s}
}
function distance(v,m){
 const a=m.x-v.x,b=m.z-v.z,c=Math.cos(v.yaw),s=Math.sin(v.yaw);
 const x=Math.abs(a*c-b*s)-1.70,d=a*s+b*c,z=d<0?-d-3.27:d-3.16;
 return x>0&&z>0?Math.hypot(x,z):Math.max(x,z)
}
for(const t of [0,1])for(const sign of [-1,1]){
 const {v,m,u,s}=scene(t,sign*1.67,3.66);
 const before=copy(s);
 assert.equal(footContact(v,s.u,0,.2,0),u);
 assert.equal(footContact(v,s.u,0,0,-sign*.0775),u);
 assert.equal(footContact(v,s.u,0,-.2,0),undefined);
 assert.equal(footContact(v,s.u,0,0,sign*.0775),undefined);
 assert.deepEqual(s,before);
 // No teleport, no renewed penetration when resuming an old save.
 m.x=sign*.26;m.z=2.738;
 assert.equal(walkingFraction(m,[v],0,-.1),0);
 assert.equal(walkingFraction(m,[v],0,.1),1);
 assert.equal(footContact(v,s.u,0,.1,0),u);
 assert.equal(footContact(v,s.u,0,-.1,0),undefined);
 m.z=-3.76;
 assert.equal(footContact(v,s.u,0,-.15,0),u);
 const f=walkingFraction(m,[v],0,.1);
 assert(f>0&&f<1);
 assert.ok(distance(v,{x:m.x,z:m.z+.1*f})>=.44-1e-9);
 for(const state of [{dead:1},{out:true},{men:[]},{men:[{...m,hp:0}]}])
  assert.equal(footContact(v,[v,{...u,...state}],0,-.15,0),undefined);
}
function pass(t,x,restore,pose=0){
 let {v,u,m,s}=scene(t,x),nav=deployment(P,eq);
 m.pose=pose;
 const positions=[];
 for(let i=1;i<=110;i++){
  s.time=i*.05;
  const prior=[m.x,m.z];
  nav.pump(s);
  nav.move(v,s.u,.05,3.75,[],()=>true,s.u,true);
  assert.deepEqual([m.x,m.z],prior);
  assert(distance(v,m)>=.44-1e-6);
  advance(P,u,m,s.time,.05,new Map(),[v],[],2.2,-1,0,sq(u.x-m.x,u.z-m.z));
  assert(Math.hypot(m.x-prior[0],m.z-prior[1])<=.121001);
  assert(distance(v,m)>=.44-1e-6);
  positions.push([m.x,m.z,m.vx,m.vz,v.x,v.z,v.yaw,v.v]);
  if(restore&&[2,11,27].includes(i)){
   const q=copy({s,link:nav.routeState(s)});
   s=q.s;[v,u]=s.u;m=u.men[0];nav=deployment(P,eq);nav.restoreRoutes(s,q.link)
  }
 }
 assert(v.z>=9&&m.z<-.5);
 return positions
}
for(const t of [0,1])for(const x of [-.26,.26])for(const pose of [0,1,2]){
 assert.deepEqual(pass(t,x,false,pose),pass(t,x,true,pose))
}
console.log('Both teams clear a moving hull. Old overlaps, rear and pivot contacts, saved routes and gait verified.');
// At a parked bumper keep the free tangent. For an arriving car,
// use the open shoulder instead of running down the lane in front
// of the car. A wall leaves room for the vehicle but not the walker.
for(const t of [0,1])for(const side of [-1,1])for(const dir of [0,-1,1])for(const offset of [.26,1.93]){
 const {s,v,u,m}=scene(t,offset*side,dir<0?-3.85:3.85);
 const wall={...P,segment:(x,z,a,b,r)=>r>.6||a*side<=2};
 const nav=deployment(wall,eq),mark=m.z;
 if(!dir){v.path=[];v.v=0}
 else{
  if(dir<0)v.path=[[0,-7],[0,-11],[0,-14]];
  m.rejoining=false;m.post={arrived:true,x:m.x,z:m.z};m.tz=m.z
 }
 let far=0;
 for(let i=1;i<=160;i++){
  s.time=i*.05;
  u.spreadBound=Math.hypot(m.x-u.x,m.z-u.z);
  nav.pump(s);
  if(v.path.length)nav.move(v,s.u,.05,3.75,[],()=>true,s.u,true);
  const x=m.x,z=m.z;
  advance(wall,u,m,s.time,.05,new Map(),[v],[],2.2,-1,0,sq(u.x-m.x,u.z-m.z));
  far=Math.max(far,-m.x*side);
  assert(m.x*side<=2);
  assert(Math.hypot(x-m.x,z-m.z)<=.121001);
  assert(distance(v,m)>=.44-1e-6);
  if(dir)assert(Math.abs(m.z-mark)<1.5)
 }
 assert(far>=2.14);
 if(dir)assert(v.z*dir>9);
 else assert(m.z<-5)
}
console.log('PASS free tangent at rest, both shoulder choices under forward and reverse motion.');
// A short stride at a corner does not reserve a route along an
// entire wall. Restoring the save may not renew that stride budget.
{
 const {m,v}=scene(0,1.95,4.35),wall={...P,segment:(x,z,a,b)=>a<=2.25};
 const step=leaveHull(wall,m,[v]);
 assert(step.nz>0&&step.nx===0);
 const next=copy({m,v});
 next.m.z+=3.25;next.v.z+=3.25;
 assert(leaveHull(wall,next.m,[next.v]).nx<0);
}
