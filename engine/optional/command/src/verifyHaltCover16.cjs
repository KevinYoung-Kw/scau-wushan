// SPDX-License-Identifier: MIT
// Node 24. Public warning only, no aircraft or opposing roster.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {evade,warningFor}=require('./impact15.js');
const {footprint}=require('./areaEffects.js');
const {advance}=require('./actorMotion.js');
const {cell}=require('./shelter.js');

const marker={raid:true,id:47,x:-8,y:.72,z:0,radius:32,impactAt:4.5};
const person=()=>({id:16,j:0,team:0,hp:8,x:0,z:0,tx:0,tz:0,energy:1,stamina:1,
 speed:0,vx:0,vz:0,pose:1,role:0,aiming:false,yaw:0,interval:3,stuck:0,lookUntil:0});
const section=m=>({i:1,t:0,x:0,z:0,heading:0,yaw:0,v:0,path:[],engage:-1,men:[m]});
const state={damage:[],rules:{pace:'realism'}};
function scene(height,walk=true){
 const m=person(),u=section(m);
 const P={height:()=>0,segment:()=>walk,hit:(x,y,z,X,Y,Z)=>Y<=height?{x:-1,y:Y,z:Z}:null};
 const ctx={claims:[new Map(),new Map()],bins:new Map()};
 return {P,m,u,ctx}
}
function decide(b,t=0){
 const {P,m,u,ctx}=b;
 const a=evade(P,state,u,m,marker,t,ctx);
 Object.assign(m,{avoid:a,pose:a.pose,tx:a.x,tz:a.z});
 return a
}
function exposed({P,m,u}){
 return !!footprint(P,state,u,marker.x,marker.y,marker.z,marker.radius)?.victims.includes(m.j)
}
function step({P,u,m,ctx},t,cars=[]){
 advance(P,u,m,t,.05,ctx.bins,cars,[],2.2,1,0,0)
}

// Body height used when crouching or prone must agree with the impact.
for(const [height,pose] of [[.83,1],[.82,1],[.81,2],[.32,2]]){
 const b=scene(height);b.m.pose=pose;
 assert.equal(decide(b).pose,pose);
 assert.equal(exposed(b),false);
 assert.equal(b.m.avoid.braced,true)
}
// A ray 1 cm below the body and an unusable prone slot grant no protection.
for(const b of [scene(.31),scene(.81,false)]){
 assert.ok(!decide(b).braced);
 assert.ok(exposed(b))
}
const b=scene(.83);decide(b);
const neighbour={...person(),id:18,j:2,x:.94,z:.11};
b.ctx.bins.set(cell(neighbour.x,neighbour.z),neighbour);
const restored=scene(.83);
restored.m=deserialize(serialize(b.m));restored.u=section(restored.m);restored.ctx.bins=b.ctx.bins;
for(let k=1;k<=24;k++){
 step(b,k*.05);step(restored,k*.05);
 assert.deepEqual(b.m,restored.m);
 assert.deepEqual([b.m.x,b.m.z,b.m.speed],[0,0,0])
}
// A running actor keeps its legal route through its planned review.
// A broken screen must not preserve a braced order through the next review.
b.P.hit=()=>null;
assert.ok(!decide(b,1.21).braced);
assert.ok(exposed(b));
assert.ok(Math.hypot(b.m.tx,b.m.tz)>1);
b.P.hit=()=>({});
const held=b.m.avoid;
assert.equal(decide(b,1.3),held);
b.m.pose=1;b.m.speed=.52;
assert.ok(!decide(b,3).braced);
b.m.speed=0;
assert.equal(decide(b,3.8).braced,true);
assert.equal(exposed(b),false);
// Even valid cover yields to an existing overlap with a vehicle.
const car={i:3,k:0,t:0,x:-1.66,z:0,yaw:0,path:[],v:0};
b.ctx.bins.clear();
step(b,3.9,[car]);
assert.equal(b.m.pose,0);
assert.ok(b.m.x>0&&Math.hypot(b.m.x,b.m.z)<=.121001);
// Old alerts and bodies outside the public circle are ignored.
assert.equal(warningFor([marker],b.m,4.51),undefined);
assert.equal(warningFor([marker],{x:31,z:0},1),undefined);
console.log('Raid cover: shared heights, cached route, moving body, pressure, reload, lost cover and vehicle priority passed');
