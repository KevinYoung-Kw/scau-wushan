// SPDX-License-Identifier: MIT
// Node 24, no campus files. Reorder and rotate the same two approaches.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {deployment}=require('./deployment.js');
const {routeRecord}=require('./routeTransaction.js');
const eq=[{r:1.15,length:4.4,v:9.6},{r:1.65,length:6.3,v:7.4}];
const P={clear:()=>true,segment:()=>true,hit:()=>null,height:()=>0,route:(x,z,X,Z)=>[[X,Z]]};
const clone=x=>deserialize(serialize(x));

function pair(team,reverse,angle){
 const point=([x,z])=>[x*Math.cos(angle)+z*Math.sin(angle),z*Math.cos(angle)-x*Math.sin(angle)];
 function crew(i,k,at,yaw,path){
  const [x,z]=point(at);
  return {i,t:team,k,x,z,yaw:yaw+angle,path:path.map(point),mode:'push',lock:-1,engage:-1,
   contact:-1,stance:'assault',v:0,sup:0,wait:0,group:0}
 }
 const p=crew(+reverse,1,[0,0],.67,[[4.3,5.4],[14,15],[70,70]]);
 const q=crew(+!reverse,0,[5.44,5.7],Math.PI+1,[[.28,2.4],[-2.7,-.6],[-65,-65]]);
 const u=reverse?[q,p]:[p,q];
 const tasks=u.map(w=>({kind:'zone',zone:0,autoSector:true,
  post:{x:w.path.at(-1)[0],z:w.path.at(-1)[1],zone:0}}));
 const [x,z]=point([65,65]);
 return {u,tasks,battle:true,rules:{radius:32},zones:[{x,z}],terrainEpoch:0}
}
const reservation=(nav,s)=>nav.routeState(s).travel.map(a=>a[2][6]?.meeting).filter(Boolean);
function run(team,reverse,angle,reload){
 let s=pair(team,reverse,angle),nav=deployment(P,eq);
 let links=s.u.map(w=>w.path.at(-1)),posts=s.tasks.map(a=>a.post);
 const log=[],seen=new Set();
 for(let j=1;j<=860;j++){
  s.time=j/20;nav.pump(s);
  for(const w of s.u)if(w.path.length)nav.move(w,s.u,.05,5,[],()=>true);
  assert(nav.stats(s).last<=3);
  for(const w of s.u){
   assert.equal(s.tasks[w.i].post,posts[w.i]);
   if(w.path.length)assert.equal(w.path.at(-1),links[w.i]);
   log.push([w.x,w.z,w.yaw,w.v,w.path.length,w.routeFailed])
  }
  const plans=reservation(nav,s);
  if(!plans.length)continue;
  assert.equal(plans.length,2);assert.equal(plans[0],plans[1]);
  const phase=plans[0].phase;
  if(seen.has(phase))continue;
  seen.add(phase);
  if(reload){
   const snapshot=clone({s,links,posts,routes:nav.routeState(s)});
   ({s,links,posts}=snapshot);nav=deployment(P,eq);nav.restoreRoutes(s,snapshot.routes)
  }
 }
 assert.deepEqual([...seen],[0,1,2]);
 for(const w of s.u){
  assert(!w.path.length&&!w.routeFailed);
  assert.equal(w.x,posts[w.i].x);assert.equal(w.z,posts[w.i].z)
 }
 return log
}
for(const t of [0,1])for(const reverse of [false,true])for(const a of [0,.8])
 assert.deepEqual(run(t,reverse,a,true),run(t,reverse,a,false));

for(const change of [
 (s,w)=>{w.manualOrder=true},(s,w)=>{w.pending=true},(s,w)=>{w.lock=5},
 (s,w)=>{w.engage=5},(s,w)=>{w.contact=5},(s,w)=>{w.serial15=5},
 (s,w)=>{w.path=w.path.slice()},(s,w)=>{w.entryAt=5},s=>{s.terrainEpoch++},
 s=>{s.tasks[1].handoff=s.time+1},s=>{s.tasks[1].post={...s.tasks[1].post}}
]){
 const s=pair(0,false,.5),nav=deployment(P,eq);
 for(let j=1;j<=86;j++){
  s.time=j/20;nav.pump(s);
  for(const w of s.u)if(w.path.length)nav.move(w,s.u,.05,5,[],()=>true)
 }
 const plans=reservation(nav,s);
 assert.equal(plans.length,2);assert.equal(plans[0].phase,0);
 const w=s.u[1];
 change(s,w);
 const path=w.path.slice();
 s.time+=.05;nav.pump(s);
 assert.equal(reservation(nav,s).length,0);
 assert.deepEqual(w.path,path);
 assert(!routeRecord(w).change)
}
// A flank may be inside the stopping envelope even when the first
// straight is physically clear. Drop the exemption immediately on change.
const {nudgeCrossing}=require('./vehicleTurnout.js');
const {vehicleFlow}=require('./vehicleFlow.js');
for(const invalidate of [
 (s,u,v)=>{v.yaw+=.1},(s,u,v)=>{v.x+=.1},(s,u,v)=>{v.manualOrder=true},
 (s,u)=>{u.path[0]=u.path[0].slice()},s=>{s.terrainEpoch++},(s,u)=>{u.x+=3}
]){
 const s=pair(0,false,0),[u,v]=s.u,e={t:1,i:2,k:2,x:80,z:0};
 const cars=eq.concat([{r:.4,length:.6,v:3.6},{r:1.4,length:5.86,v:6.3}]);
 Object.assign(u,{yaw:1.51,path:[[10,.6],[145,135]],engage:e.i});
 Object.assign(v,{x:1.78,z:-4.43,yaw:1.97,path:[[5.7,-10.4],[143,134]],k:3});
 s.zones[0]={x:145,z:135};
 const nav={local:()=>true,active:()=>null},flow=vehicleFlow(P,nav,cars);
 s.time=1;flow.update(s);
 const row=flow.frames.get(u);
 nudgeCrossing(P,nav,v,row,s.u,cars[1],()=>true,[],()=>0);
 assert.equal(row.history.crossBy,v.i);
 assert.equal(flow.clearLane(s,u,e),false);
 s.time=1.05;flow.update(s);
 assert.equal(flow.frames.get(u).crossing,v);
 assert.notEqual(flow.frames.get(u).other,v);
 invalidate(s,u,v);
 s.time=1.1;flow.update(s);assert(!flow.frames.get(u).crossing)
}
// An isolated parked pair can use a bay even with a third crew beyond
// both swept envelopes. A moving or potentially interfering crew vetoes it.
const {beginMeeting}=require('./vehicleMeeting.js');
for(const t of [0,1])for(const mirrored of [false,true])for(const hit of ['clear','close','moving','pending','route','abandoned','manual','terrain']){
 const s=pair(t,false,0),[u,v]=s.u;
 const z=mirrored?-1:1;
 Object.assign(u,{x:0,z:0,yaw:mirrored?Math.PI:0,path:[[0,z*7],[0,z*65]]});
 Object.assign(v,{x:0,z:z*8,yaw:Math.PI/2,mode:'hold',path:[]});
 s.zones[0]={x:0,z:z*65};
 s.tasks[0].post={x:0,z:z*65,zone:0};s.tasks[1].post={x:0,z:z*8,zone:0};
 const w={...v,i:2,x:hit==='close'?19:33,z:0,path:[],engage:8};
 s.u.push(w);s.tasks.push({...s.tasks[1],post:{x:w.x,z:0,zone:0}});
 if(hit==='moving')w.v=.1;
 if(hit==='pending')w.pending=true;
 if(hit==='route')w.path=[[12,0]];
 if(hit==='abandoned')delete s.tasks[2].post;
 if(hit==='manual')v.manualOrder=true;
 const prior=clone(w),nav={active:()=>null,local:()=>true};
 const a={u,other:v,m:eq[u.k],meet:s,history:{},now:6,kind:'follow'};
 const ok=beginMeeting(P,nav,a,new WeakMap(),eq,()=>hit!=='terrain',[],()=>0);
 assert.equal(!!ok,hit==='clear',hit);assert.deepEqual(w,prior);
 if(ok){assert(a.history.meeting?.parked);assert.equal(routeRecord(u).change.reason,'yield-turn')}
}

console.log('Verified both teams and roster orders, three save phases, route identity and crossing invalidation.');
