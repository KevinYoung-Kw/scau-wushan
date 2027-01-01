// SPDX-License-Identifier: MIT
// A centre can enter a half-cell from which the hull cannot pivot. Keep
// command boundaries, the physical recovery history and a finite search.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {avoidCorner}=require('./vehicleCorner16.js');
const {sweep}=require('./vehicleTurnout.js');
const {trackRoute,retryRoute,blockedTurn,bindRoute,reviseRoute,renewTrial}=require('./routeTransaction.js');

function blockedPose(base=0,sign=1,ahead=false){
 const s=Math.sin(base),c=Math.cos(base),local=(x,z)=>[z*s+sign*x*c,z*c-sign*x*s];
 const project=(x,z)=>[sign*(x*c-z*s),x*s+z*c];
 const m={length:6.3,r:1.65};
 const p=local(0,1),join=local(ahead?24:13,3.55),exit=local(33,4),end=local(125,4);
 const u={i:0,t:0,k:1,x:0,z:0,yaw:base+sign*.2325,path:[p,join,exit,end],v:0,wait:2,
  stance:'assault',mode:'push',lock:-1,contact:-1,engage:-1};
 const rec=trackRoute(u,2,end);
 rec.task={zone:3,kind:'zone',autoSector:true};rec.zone=3;
 retryRoute(u,3);trackRoute(u,5,end);blockedTurn(u,11);
 const a={u,m,history:{},now:5,epoch:11,march:{x:end[0],z:end[1]}};
 let sweepCount=0,slots=0;
 const P={bounds:[-200,-200,200,200],
  route(){return null},
  segment(x,z,X,Z){
   const [lat,fwd]=project(X,Z);
   return (lat<=.01||fwd>=.73)&&fwd>=-.267;
  }};
 const hull=(x,z,yaw)=>{
  sweepCount++;
  const [lat,fwd]=project(x,z);
  const theta=sign*Math.atan2(Math.sin(yaw-base),Math.cos(yaw-base));
  return fwd>.75||theta>=.2+lat*.34-Math.max(0,fwd+.26)*.12
 };
 const nav={local(list,wide){slots++;assert.equal(wide,true);return true}};
 const all=[u];
 if(ahead)all.push({k:1,t:0,x:join[0],z:join[1]});
 const overlap=(x,z,y,m,v)=>Math.max(0,m.length-Math.hypot(x-v.x,z-v.z));
 const run=()=>avoidCorner(P,nav,a,all,end,hull,[],overlap);
 return {u,rec,a,P,all,run,nav,hull,m,end,join,p,counts:()=>[slots,sweepCount]}
}
for(let i=0;i<4;i++)for(const side of [1,-1]){
 const q=blockedPose(i*Math.PI*.5,side);
 const {u,a,rec,run,m,P,hull,join,end}=q;
 const trial=u.path;
 assert.equal(run(),true);
 const [slots,checks]=q.counts();
 assert(slots===1&&checks>0&&checks<=600);
 assert.equal(rec.change.reason,'shunt');assert.equal(rec.changes,1);
 assert.equal(u.path,trial);assert.equal(u.path.at(-1),end);assert.equal(u.path[3],join);
 assert.equal(a.history.corner,u.path[2]);
 let yaw=u.yaw,p=[0,0];
 for(const next of u.path.slice(0,3)){
  yaw=sweep(P,m,hull,[],p,next,yaw,.0125,.04);
  assert(Number.isFinite(yaw));p=next
 }
 u.wait=2;assert.equal(run(),false);assert.equal(q.counts()[0],1)
}
// A departing leader is outside the three-length hold but still covers
// a remote waypoint. Return to the existing approach without erasing it.
for(const side of [1,-1]){
 const q=blockedPose(0,side,true);
 assert.equal(q.run(),true);
 const corner=q.a.history.corner;
 assert.equal(q.u.path[3],q.join);
 assert.equal(q.u.path[2],corner);
 assert(Math.hypot(corner[0]-q.join[0],corner[1]-q.join[1])>q.m.length);
 assert.equal(q.counts()[0],1);
}
const stop=[
 q=>{q.u.manualOrder=true},q=>{q.u.pending=true},q=>{q.u.engage=2},q=>{q.u.contact=2},
 q=>{q.u.lock=4},q=>{q.a.march=null},q=>{q.u.path.push([22,22])},q=>{q.u.lostLinkAt=1},
 q=>{q.a.epoch++},q=>{q.a.passage={}},q=>{q.a.crossing={}},
 q=>{q.nav.local=()=>false},q=>{q.P.segment=()=>false},q=>{q.rec.recovery.wall.trialAfter=9},
 q=>{q.all.push({k:1,t:0,x:4,z:12})},q=>{q.rec.recovery.wall.observed=4},
 q=>{q.rec.recovery.failures=0}
];
for(const change of stop){
 const q=blockedPose();change(q);
 const old=q.u.path.slice();
 assert.equal(q.run(),false);
 assert.deepEqual(q.u.path,old);assert.equal(q.rec.change,undefined);
 const [slots,checks]=q.counts();
 assert(slots<=1&&checks<=600)
}
{
 const {u,rec,p}=blockedPose();
 const old=rec.recovery.wall;
 for(let i=1;i<14;i++){
  u.path[0]=[i*.25,1];blockedTurn(u,11)
 }
 assert.equal(old.steps.length,6);
 u.path[0]=p;blockedTurn(u,11);
 const saved=deserialize(serialize({u,rec}));
 bindRoute(saved.u,saved.rec);renewTrial(saved.rec);
 assert.equal(reviseRoute(saved.u,5,1,[[1,0]],'detour'),true);
 assert.equal(reviseRoute(saved.u,5,1,[[...p]],'detour'),false);
 assert.equal(saved.rec.changes,1);
 blockedTurn(saved.u,12);
 assert.equal(saved.rec.recovery.wall.steps.length,1);
 assert.equal(reviseRoute(saved.u,5,1,[[...p]],'detour'),true);
 saved.u.z=2.1;trackRoute(saved.u,6,saved.rec.end);
 assert.equal(saved.rec.recovery,undefined)
}
console.log('Verified eight mirrored hull exits, two occupied approaches, '+stop.length+' cancellation and safety cases, bounded history, restore, map changes and progress.');
