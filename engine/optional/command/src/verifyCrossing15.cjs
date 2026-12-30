// SPDX-License-Identifier: MIT
// Node 24. No campus binaries or browser required.
'use strict';
const assert=require('node:assert/strict');
const {deployment}=require('./deployment.js');
const equipment=[null,{r:1.65,length:6.3,v:7.4},null,{r:1.4,length:5.86,v:6.3}];
const P={clear:()=>true,height:()=>0,segment:()=>true,hit:()=>null};
const enemy={i:2,t:1,k:1,x:10,z:87};
const history=(nav,s)=>nav.routeState(s).travel.find(([v])=>v.i===0)[2][6];
function fixture(edit,blocked=false){
 // The lead is beside the first short leg and outside the next leg.
 // A 5 mm longitudinal clearance blocks the first ordinary driver step.
 const unit=(i,k,x,z,yaw,path)=>({i,k,x,z,yaw,path,t:0,group:i,mode:'push',stance:'assault',
  entryAt:1,pending:false,hp:100,maxHp:100,sup:0,lock:-1,contact:-1,engage:i?-1:2,wait:i ? .5 : 0,v:0});
 const v=unit(0,1,4.785,4.5,0,[[4.785,27]]),u=unit(1,3,0,0,Math.PI/2,[[1.5,0],[18,-16]]);
 const s={u:[v,u],time:2,battle:{},rules:{radius:32},sight:[[0,0,1],[]],
  zones:[{x:160,z:0}],tasks:[v,u].map(()=>({kind:'zone',autoSector:true,zone:0}))};
 edit?.(s,u,v);
 const nav=deployment(P,equipment);
 nav.pump(s);
 const before=structuredClone([s.tasks,u.path,v.path]);
 assert(nav.move(u,s.u,.05,4.8,[],(x,z)=>!blocked||z<5));
 assert.deepEqual([s.tasks,u.path,v.path],before);
 assert.equal(u.x,0);assert.equal(v.z,4.5);
 assert(nav.stats(s).last<=3);
 return {s,nav}
}
function run(edit,blocked){
 const {s,nav}=fixture(edit,blocked);
 return history(nav,s).crossUntil>s.time
}
assert(run());
assert(!run(null,true));
for(const flag of [{manualOrder:true},{pending:true},{lock:3},{contact:2},{safe:true},
 {serial15:true},{march15:true},{paused15:true},{lostLinkAt:1},{sup:42}]){
 for(const which of [1,2])assert(!run((...args)=>Object.assign(args[which],flag)))
}
assert(!run(s=>{s.tasks[1].handoff=4}));
assert(!run(s=>{s.zones[0].x=30}));
function tick({s,nav}){
 s.time=Math.round((s.time+.05)*20)/20;
 nav.pump(s);
 const [v,u]=s.u;
 if(nav.clearLane(s,v,enemy))assert(nav.move(v,s.u,.05,2,[],()=>true));
 assert(nav.move(u,s.u,.05,4.8,[],()=>true));
 assert(nav.stats(s).last<=3);
 return structuredClone([s.u,s.tasks,history(nav,s)])
}
// Save after the real side contact asks for room and before the firing
// crew has reacted. Verify the first release and every following frame.
const a=fixture(),snapshot=structuredClone({s:a.s,record:a.nav.routeState(a.s)});
const b={s:snapshot.s,nav:deployment(P,equipment)};
b.nav.restoreRoutes(b.s,snapshot.record);
const h=history(b.nav,b.s);
assert.equal(h.crossBy,1);assert.equal(h.crossLife,1);assert(h.crossUntil>b.s.time);
assert(!(h.go>b.s.time));
for(let frame=1;frame<=60;frame++)assert.deepEqual(tick(b),tick(a),'restored crossing frame '+frame);
assert(a.s.u[0].z>8);assert(a.s.u[1].x>3);
assert.deepEqual(a.s.u[0].path.at(-1),[4.785,27]);
assert.deepEqual(a.s.u[1].path.at(-1),[18,-16]);
for(const edit of [s=>s.sight[0][2]=0,s=>s.u[1].entryAt++,s=>s.u[0].manualOrder=true]){
 const scene=fixture();edit(scene.s);tick(scene);tick(scene);
 assert.equal(scene.s.u[0].z,4.5)
}
console.log('PASS side obstruction, visible target, delegated orders, sweep, life and 60 restored frames');
