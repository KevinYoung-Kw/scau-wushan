// SPDX-License-Identifier: MIT
// Run with Node 24. A column assembled facing away from its next objective.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {deployment}=require('./deployment.js');
const {vehicleFlow}=require('./vehicleFlow.js');
const {trackRoute,routeRecord}=require('./routeTransaction.js');
const eq=[{r:1.15,length:4.4,v:9.6},{r:1.65,length:6.3,v:7.4}];
const P={segment:()=>true,clear:()=>true,hit:()=>null,height:()=>0,route:(x,z,X,Z)=>[[X,Z]]};
const clone=a=>deserialize(serialize(a));
function line(t,angle,reverse,count=3){
 const sin=Math.sin(angle),cos=Math.cos(angle);
 const point=(x,z=0)=>[x*cos+z*sin,z*cos-x*sin];
 const u=Array.from({length:count},(_,j)=>{
  const a=-6.7*j,[x,z]=point(a);
  return {x,z,k:1-j%2,t,group:0,sup:0,v:0,wait:0,mode:'push',lock:-1,engage:-1,contact:-1,
   stance:'assault',yaw:angle-Math.PI/2,path:[point(a+(j?5:12)),point(68),point(180-11*j)]}
 });
 const order=u.slice();
 if(reverse)u.reverse();
 const tasks=u.map((w,i)=>{
  w.i=i;const [x,z]=w.path.at(-1);
  return {zone:0,autoSector:true,kind:'zone',post:{x,z,zone:0}}
 });
 const [x,z]=point(165);
 return {s:{u,tasks,zones:[{x,z},{x,z}],time:0,battle:true,rules:{radius:32},terrainEpoch:0},order}
}
function test(team,angle,reverse,save){
 let {s,order}=line(team,angle,reverse);
 let nav=deployment(P,eq),ends=order.map(u=>u.path.at(-1)),posts=order.map(u=>s.tasks[u.i].post);
 const distance=u=>u.x*Math.cos(angle)-u.z*Math.sin(angle);
 const start=order.map(distance),history=[];
 for(let j=1;j<=280;j++){
  s.time=j/20;
  nav.pump(s);
  for(const u of s.u)nav.move(u,s.u,.05,5,[],()=>true);
  assert(nav.stats(s).last<=3);
  const now=order.map(distance);
  if(j===15)assert(Math.abs(now[1]-start[1])<1e-6&&Math.abs(now[2]-start[2])<1e-6);
  for(let i=0;i<order.length;i++){
   const u=order[i];
   if(i)assert(now[i-1]-now[i]>(eq[order[i-1].k].length+eq[u.k].length)*.5+.19);
   assert.equal(u.path.at(-1),ends[i]);assert.equal(s.tasks[u.i].post,posts[i]);
   assert(!routeRecord(u)?.change&&!u.routeFailed);
   history.push([u.x,u.z,u.yaw,u.v,u.path.length])
  }
  if(save&&[5,19,49,78].includes(j)){
   const q=clone({s,order,ends,posts,routes:nav.routeState(s)});
   ({s,order,ends,posts}=q);nav=deployment(P,eq);nav.restoreRoutes(s,q.routes)
  }
 }
 for(const [i,u] of order.entries())assert(distance(u)-start[i]>22);
 return history
}
for(const team of [0,1])for(const reverse of [false,true])for(const angle of [0,.74,2.3])
 assert.deepEqual(test(team,angle,reverse,true),test(team,angle,reverse,false));

function fixture(merge=false){
 const {s,order:[front,rear]}=line(0,0,false,2);
 if(merge){
  front.x=-3.4;front.yaw=Math.PI/2;
  rear.x=0;rear.z=-6;rear.yaw=Math.PI;
  rear.path[0]=[0,-1.5]
 }
 const f=vehicleFlow(P,{active:()=>null},eq);
 for(const u of s.u){
  const r=trackRoute(u,0,u.path.at(-1));r.task=s.tasks[u.i];r.zone=0
 }
 f.update(s);
 const a=f.frames.get(rear);
 assert.equal(a.kind,merge?'merge':'follow');
 assert.equal(a.entry,rear.path[0]);assert.equal(a.cap,0);
 return {s,front,rear,f}
}
const exceptions=[
 (s,u)=>{u.manualOrder=true},(s,u)=>{u.lock=3},(s,u)=>{u.engage=5},(s,u,v)=>{v.engage=5},
 (s,u)=>{u.contact=3},(s,u)=>{u.pending=true},(s,u)=>{u.serial15=true},(s,u)=>{u.march15={}},
 (s,u)=>{u.paused15=true},(s,u)=>{u.lostLinkAt=.02},(s,u)=>{u.safe=true},
 (s,u)=>{routeRecord(u).change={reason:'reverse',effective:false}},
 (s,u)=>{routeRecord(u).change={reason:'yield-turn',effective:true}},
 (s,u)=>{u.path.push([400,10])},(s,u)=>{s.tasks[u.i]={...s.tasks[u.i]}},
 (s,u,v)=>{s.tasks[v.i].zone=1},(s,u)=>{s.tasks[u.i].held=0},(s,u)=>{s.tasks[u.i].autoSector=false},
 (s,u)=>{s.tasks[u.i].handoff=0},(s,u)=>{s.zones[0]={x:0,z:0}}
];
for(const merge of [false,true])for(const change of exceptions){
 const {s,front,rear,f}=fixture(merge);
 change(s,rear,front);
 s.time=.05;f.update(s);
 assert.equal(f.frames.get(rear).entry,undefined)
}
console.log('Verified 12 rotated or reordered columns, 4 restores per run, and '+2*exceptions.length+' releases across following and merging.');
