// SPDX-License-Identifier: MIT
// Local transfer beside a firing line. No external geometry or random input.
const assert=require('node:assert/strict');
const {vehicleFlow}=require('./vehicleFlow.js');
const {trackRoute,routeRecord}=require('./routeTransaction.js');
const {passColumn}=require('./vehicleTurnout.js');
const {turnsIntoColumn}=require('./vehicleQueue.js');
const eq=[{r:1.15,length:4.4,v:9.6},{r:1.65,length:6.3,v:7.4}];
const key=(x,z)=>x+255+(z+255)*511;
const visible=()=>true,noOverlap=()=>0;
function stage(t=0,change=()=>{}){
 const P={bounds:[-255,-255,255,255],clear:()=>true,segment:()=>true,height:()=>0,hit:()=>null};
 let searches=0;
 const nav={local:()=>true,active:()=>null};
 const flow=vehicleFlow(P,nav,eq);
 const cars=[[0,0],[8.1,0],[14,2.6],[21,0]].map(([x,z],i)=>({i,k:0,t,x,z,v:0,yaw:Math.PI/2,
  mode:'push',sup:0,lock:-1,contact:-1,engage:i>=2?7:-1,path:i>=2?[]:[[20,0],[80,0],[190,0]],wait:0}));
 const tasks=cars.map(()=>({kind:'zone',autoSector:true,zone:0,post:{zone:0,x:190,z:0}}));
 const s={time:1,u:cars,tasks,zones:[{x:182,z:0}],battle:true,rules:{radius:32},sight:[[],[]],terrainEpoch:0};
 s.sight[t][7]=1;
 const u=cars[0],goal=u.path.at(-1),second=u.path[1];
 for(const w of cars){
  const r=trackRoute(w,1,w.path.at(-1));r.task=tasks[w.i];r.zone=0
 }
 change(s,u,cars);
 flow.update(s);assert(!flow.frames.get(u).side);
 s.time=6.6;flow.update(s);
 const a=flow.frames.get(u);
 const original=u.path.slice(),others=structuredClone(cars.slice(1)),post=tasks[0].post;
 P.route=(x,z,X,Z,r,{blocked,localOnly})=>{
  assert(localOnly);assert(blocked instanceof Set);
  for(const w of cars.slice(1))assert(blocked.has(key(Math.round(w.x),Math.round(w.z))));
  searches++;
  return [[0,-8],[31,-8],[40,0],[X,Z]]
 };
 function run(clear=visible,contact=noOverlap){
  const unseen={t:1-t,k:0,get x(){throw Error('Opponent position inspected')}};
  const ok=passColumn(P,nav,a,[...cars,unseen],eq,goal,clear,[],contact,turnsIntoColumn);
  assert.equal(tasks[0].post,post);assert.equal(u.path.at(-1),goal);assert.equal(u.path.at(-2),second);
  assert.deepEqual(cars.slice(1),others);
  if(!ok){assert.deepEqual(u.path,original);assert(!routeRecord(u).change)}
  return ok
 }
 return {s,u,P,a,flow,nav,run,goal,count:()=>searches}
}
for(const t of [0,1]){
 const {s,u,a,run,flow,count}=stage(t);
 assert(a.side);assert(run());assert.equal(count(),1);
 assert.equal(routeRecord(u).change.reason,'branch');
 s.time+=.05;flow.update(s);assert(!flow.frames.get(u).side)
}
for(const condition of [
 (s,u)=>{u.manualOrder=true},(s,u)=>{u.pending=true},(s,u)=>{u.engage=7},(s,u)=>{u.contact=7},
 (s,u)=>{u.lock=7},(s,u)=>{u.sup=45},(s,u)=>{u.march15=true},(s,u)=>{u.serial15=true},
 (s,u)=>{u.path.push([225,5])},(s,u)=>{s.tasks[u.i].held=0},(s,u)=>{s.tasks[u.i].autoSector=false},
 (s,u)=>{s.sight[u.t][7]=0},(s,u,v)=>{v[2].hidden=true},(s,u,v)=>{v[2].engage=-1},
 (s,u,v)=>{v[2].v=1},(s,u)=>{routeRecord(u).change={effective:false}}
])assert(!stage(0,condition).a.side);
for(const failure of ['blocked','reverse','hull','vehicle','budget','gap']){
 const {P,a,run,flow,s,u,nav}=stage();
 assert(a.side);
 if(failure==='blocked')P.route=()=>null;
 if(failure==='reverse')P.route=(x,z,X,Z)=>[[-10,0],[-10,-10],[36,-10],[X,Z]];
 if(failure==='budget')nav.local=()=>false;
 if(failure==='gap')P.segment=(x,z,X,Z)=>X!==80;
 assert(!run(failure==='hull'?()=>false:visible,failure==='vehicle'?()=>1:noOverlap));
 s.time+=.05;flow.update(s);assert(!flow.frames.get(u).side)
}
// Only plain, serializable search state outlives the tick. Any change
// to the order, visibility, crew, map or entry pose abandons it.
for(const change of [
 (s,u)=>{u.manualOrder=true},(s,u)=>{u.engage=7},(s,u)=>{s.sight[u.t][7]=0},
 (s,u)=>{s.terrainEpoch++},(s,u)=>{u.entryAt=5},(s,u)=>{u.yaw+=.02},(s,u)=>{u.x+=.01},
 (s,u)=>{s.tasks[u.i].post={...s.tasks[u.i].post}},(s,u)=>{u.path[0]=u.path[0].slice()},
 (s,u)=>{u.path[u.path.length-1]=u.path.at(-1).slice()},(s,u)=>{s.time+=3}
]){
 const {s,P,a,flow,u,run}=stage();
 P.route=(x,z,X,Z,r,{cursor16})=>{cursor16.pending=true;cursor16.entries=new Int32Array([0,1,2]);return null};
 const path=u.path;
 assert(run());assert.equal(u.path,path);assert(!routeRecord(u).change);
 const h=a.history;
 assert(h.sideSearch?.cursor?.pending);
 structuredClone(h);
 change(s,u);s.time+=.05;flow.update(s);
 assert(!h.sideSearch);assert(!routeRecord(u).change)
}

console.log('Verified stationary firing columns, both sides, movement authority, stale orders, geometric rejection, navigation budget and cooldown.');
