// SPDX-License-Identifier: MIT
// Even when a metre grid cannot draw a walkable straight line between
// two walkers, their own next steps on that floor can close the gap.
const assert=require('node:assert/strict');
const {advance}=require('./actorMotion.js');
const {cell}=require('./shelter.js');
const {enlist}=require('./members.js');

function approach(t,side,form,kind,offset=.84,angle=0){
 const n=1,u={i:0,t,k:2,slot:0,x:0,z:0,v:0,yaw:0,cap:n,people:n,hp:90,maxHp:90,
  mode:'push',stance:'assault',sup:0,engage:-1,lock:-1,path:[]};
 const s={u:[u],time:0,rules:{roster:'battalion',operation:'siege',pace:'realism',brigades:13,radius:16},
  sight:[[1],[1]],battle:{},sites:[],zones:[],damage:[],smokes:[],tasks:[],terrainEpoch:0,raids:[]};
 const P={height:()=>0,hit:()=>null,clear:()=>true,segment:()=>true};
 enlist(P,u,s);
 const m=u.men[0],x=side*Math.cos(angle),z=Math.sin(angle);
 Object.assign(u,{x:50*side,path:[[80*side,0]],inFile:form==='column',engage:form==='combat'?2:-1});
 Object.assign(m,{x:0,z:0,tx:5*x,tz:5*z,vx:2*x,vz:2*z,yaw:Math.atan2(x,z),
  energy:1,tight:true,threat:form==='combat',rejoining:form!=='column'&&form!=='back'});
 const q={id:16,team:t,hp:1,x:offset*side,z:0,vx:0,vz:0,rejoining:form!=='column'&&form!=='front',
  interval:3,tight:true,pose:0};
 P.segment=(x,z,X,Z)=>X!==q.x||Z!==q.z;
 if(kind==='wall')P.hit=()=>({solid:true,ny:0});
 if(kind==='deck')P.height=X=>X===q.x?.76:0;
 const before={...q};
 advance(P,u,m,2,.05,new Map([[cell(q.x,q.z),q]]),[],[],2.2,0,side,2500);
 assert.deepEqual(q,before);
 assert.ok(Math.hypot(m.x,m.z)<=.121001);
 return {x:m.x*side,z:m.z,gap:Math.hypot(m.x-q.x,m.z-q.z)}
}
for(const t of [0,1])for(const side of [-1,1])for(const form of ['both','column','front','back','combat']){
 const probe=(...a)=>approach(t,side,form,...a);
 const seam=probe('grid');
 assert.ok(seam.x>0&&Math.abs(seam.gap-.80)<1e-9);
 for(const kind of ['wall','deck'])assert.ok(probe(kind).x>.08);
 // Do not eject actors already close in an old save. They may freely
 // increase distance or take a tangent, but cannot squeeze any closer.
 const saved=probe('grid',.58),leave=probe('grid',.58,Math.PI),pass=probe('grid',.58,Math.PI/2);
 assert.ok(Math.hypot(saved.x,saved.z)<1e-9&&leave.gap>.66&&pass.z>.08&&pass.gap>.58);
}
console.log('PASS returning pairs at grid edges, wall and deck separation, loaded gaps and free tangents');

// A closer body at the side must not hide the shoulder straight ahead.
// Iterate both orders and verify that a wall at that shoulder still wins.
for(const side of [-1,1])for(const blocked of [false,true])for(const swap of [false,true]){
 const u={t:0,path:[[20*side,0]],engage:-1,v:0,x:20*side,z:0};
 const m={id:0,x:0,z:0,hp:1,team:0,tx:2.9*side,tz:0,vx:2*side,vz:0,energy:1,interval:3,stamina:1,
  yaw:0,rejoining:true,tight:true,threat:false,pose:0,lookUntil:0,stuck:0};
 const q={id:16,x:.84*side,z:0,hp:1,team:0,tx:0,tz:0,vx:0,vz:0,interval:3,rejoining:true,tight:true};
 const p={...q,id:17,x:0,z:.81};
 const P={height:()=>0,hit:(x,h,z,X)=>blocked&&(x-.38*side)*(X-.38*side)<=0?{solid:true,ny:0}:null,
  segment:(x,z,X,Z)=>X!==q.x&&Z!==p.z};
 const first=swap?q:p;
 first.nextInBin=swap?p:q;
 advance(P,u,m,2,.05,new Map([[cell(0,0),first]]),[],[],2.2,0,side,400);
 assert.ok(m.x*side>0);
 assert.equal(Math.abs(m.x-q.x)>=.80-1e-9,!blocked);
 assert.equal(q.x,.84*side);
 assert.equal(p.z,.81)
}
console.log('PASS two nearby shoulders in either order');

// Existing doorway intent is local to each soldier. A squad marker can
// be on clear ground while the two files still meet at the last bend.
const {Intent}=require('./actorIntent16.js');
function headOn(side,t,kind){
 const u={t,path:[[20*side,0]],manualOrder:kind==='manual',engage:kind==='contact'?4:-1,v:0,x:20*side,z:0};
 const m={id:0,x:0,z:0,hp:1,team:t,tx:2.9*side,tz:0,vx:0,vz:0,energy:1,interval:3,stamina:1,yaw:0,
  rejoining:true,tight:true,intent16:kind==='trails'?Intent.trail:Intent.gap,threat:false,pose:0,lookUntil:0,stuck:0};
 const q={id:kind==='own'?1:16,x:1.4*side,z:0,hp:1,team:t,tx:(kind==='parallel'?4:-1.5)*side,tz:0,
  vx:0,vz:0,interval:3,rejoining:true,tight:true,intent16:Intent.trail};
 const P={height:()=>0,hit:()=>null,clear:()=>true,segment:()=>true};
 const old={...q};
 advance(P,u,m,2,.05,new Map([[cell(q.x,q.z),q]]),[],[],2.2,0,side,400);
 assert.deepEqual(q,old);
 return [m.x*side,m.z*side]
}
for(const side of [-1,1])for(const t of [0,1]){
 const sample=kind=>headOn(side,t,kind);
 const cross=sample('opposite'),ordinary=sample('trails');
 assert.ok(cross[0]>ordinary[0]&&ordinary[0]>0&&cross[1]<0);
 assert.deepEqual(sample('manual'),ordinary);
 assert.deepEqual(sample('contact'),ordinary);
 assert.deepEqual(sample('own'),ordinary);
 assert.ok(sample('parallel')[0]<ordinary[0])
}
console.log('PASS opposing groups in a doorway, regular trail, manual, contact and same-group controls');

// Returning files follow one another down a narrow alley. A slow lead
// should pause a follower without creating a wave of backward steps.
function queueStep(side,t,gap){
 const u={t,path:[[60*side,0]],engage:2,v:0,x:40*side,z:0};
 const m={id:0,x:0,z:0,hp:1,team:t,tx:12*side,tz:0,vx:0,vz:0,energy:1,interval:3,stamina:1,yaw:0,
  rejoining:true,tight:true,intent16:Intent.trail,threat:true,pose:0,lookUntil:0,stuck:0};
 const q={id:16,x:gap*side,z:0,hp:1,team:t,tx:12*side,tz:0,vx:0,vz:0,interval:3,rejoining:true,
  tight:true,intent16:Intent.route};
 const P={height:()=>0,hit:()=>null,clear:()=>true,segment:()=>true};
 advance(P,u,m,2,.05,new Map([[cell(q.x,q.z),q]]),[],[],2.2,0,side,1600);
 return m.x*side
}
for(const side of [-1,1])for(const t of [0,1]){
 assert.ok(queueStep(side,t,1.1)<0);
 assert.ok(Math.abs(queueStep(side,t,1.9))<1e-10);
 assert.ok(queueStep(side,t,4.2)>0)
}
console.log('PASS radial separation at arm’s length, queueing and free travel');

// An actor behind a wall initially projects less than a metre away.
// A step may stay behind the wall or leave freely. It must stop before
// emerging into a new body overlap.
for(const side of [-1,1])for(const clear of [false,true])for(const approach of [false,true]){
 const u={t:0,path:[[20*side,0]],engage:-1,v:0,x:20*side,z:0};
 const travel=approach?side:-side;
 const m={id:0,x:0,z:0,hp:1,team:0,tx:2.9*travel,tz:0,vx:2*travel,vz:0,energy:1,interval:3,stamina:1,
  yaw:0,rejoining:true,tight:true,threat:false,pose:0,lookUntil:0,stuck:0};
 const q={id:16,x:.70*side,z:0,hp:1,team:0,tx:0,tz:0,vx:0,vz:0,interval:3,rejoining:true,tight:true};
 const P={height:()=>0,hit:(x,h,z,X)=>clear&&x*side>.05&&X===q.x?null:{solid:true,ny:0},segment:(x,z,X,Z)=>X!==q.x};
 advance(P,u,m,2,.05,new Map([[cell(q.x,q.z),q]]),[],[],2.2,0,side,400);
 assert.equal(m.x*travel>.08,!(clear&&approach));
 assert.equal(q.x,.70*side)
}
console.log('PASS hidden positions, wall exit and separation');

// At a wall end a short two-leg shoulder path is clear, even though the
// centre ray is blocked. A longer divider and a second floor stay separate.
for(const side of [-1,1])for(const kind of ['tip','divider','deck']){
 const u={t:0,path:[[20*side,0]],engage:-1,v:0,x:20*side,z:0};
 const m={id:0,x:0,z:0,hp:1,team:0,tx:2.9*side,tz:0,vx:2*side,vz:0,energy:1,interval:3,stamina:1,
  yaw:0,rejoining:true,tight:true,threat:false,pose:0,lookUntil:0,stuck:0};
 const q={id:16,x:.84*side,z:0,hp:1,team:0,tx:0,tz:0,vx:0,vz:0,interval:3,rejoining:true,tight:true};
 function hit(x,h,z,X,H,Z){
  const t=(.35*side-x)/(X-x);
  return t>=0&&t<=1&&(kind==='divider'||z+(Z-z)*t<.06)?{solid:true,ny:0}:null
 }
 const P={height:x=>kind==='deck'&&x===q.x?.9:0,hit,segment:(x,z,X,Z)=>X!==q.x};
 advance(P,u,m,2,.05,new Map([[cell(q.x,q.z),q]]),[],[],2.2,0,side,400);
 assert.ok(m.x*side>0);
 assert.equal(Math.abs(m.x-q.x)>=.80-1e-9,kind==='tip')
}
console.log('PASS short shoulder connection at wall ends, solid dividers and separate floors');

function recoverLane(door,since,neighbour){
 const u={t:0,path:[[80,0]],engage:-1,v:0,x:50,z:0};
 const m={id:0,x:0,z:0,hp:1,team:0,tx:2.9,tz:0,vx:0,vz:0,energy:1,interval:3,stamina:1,yaw:0,
  rejoining:true,tight:true,intent16:Intent.route,threat:false,pose:0,lookUntil:0,stuck:0,
  progress16:{since,x:0,z:0,last:4},returnPath:[[2.9,0]],recover16:true};
 const q={id:16,x:1.4,z:0,hp:1,team:0,tx:4.3,tz:0,vx:0,vz:0,interval:3,rejoining:true,
  tight:true,intent16:door?Intent.gap:Intent.trail};
 if(neighbour)q.nextInBin={...q,id:32,team:neighbour==='other'?1:0,x:3,z:1,intent16:Intent.gap};
 const P={height:()=>0,hit:()=>null,clear:()=>true,segment:(x,z,X,Z)=>neighbour!=='wall'||Z!==1};
 advance(P,u,m,4,.05,new Map([[cell(q.x,q.z),q]]),[],[],2.2,0,1,2500);
 return m.x
}
assert.ok(recoverLane(true,0)>recoverLane(false,0));
assert.equal(recoverLane(true,2),recoverLane(false,0));
assert.equal(recoverLane(false,0,'open'),recoverLane(true,0));
assert.equal(recoverLane(false,0,'wall'),recoverLane(false,0));
assert.equal(recoverLane(false,0,'other'),recoverLane(false,0));
console.log('PASS an isolated walker meeting a returning file at the opening');
