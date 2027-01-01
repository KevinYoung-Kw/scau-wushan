// SPDX-License-Identifier: MIT
// Node 24. Save next to deployment.js. No game assets required.
'use strict';
const assert=require('node:assert/strict');
const {deployment}=require('./deployment.js');
const equipment=[null,{r:1.65,length:6.3,v:7.4},null,{r:1.4,length:5.86,v:6.3}];
const P={clear:()=>true,height:()=>0,segment:()=>true,hit:()=>null};
const history=(nav,s,id)=>nav.routeState(s).travel.find(([w])=>w.i===id)?.[2][6];
function fixture(edit,blocked=false){
 const unit=(i,x,z)=>({i,t:0,k:i===1?3:1,x,z,group:i,yaw:0,path:[[x,58]],mode:'push',stance:'assault',
  entryAt:1,pending:false,hp:100,maxHp:100,sup:0,lock:-1,contact:-1,engage:i<2?4:-1,wait:0,waitLine:15,v:0});
 const u=unit(0,0,0),v=Object.assign(unit(1,0,10.1),{routeFailed:true,path:[],mode:'hold'});
 const e=Object.assign(unit(4,100,65),{t:1,path:[],mode:'hold'});
 const s={u:[u,v,unit(2,0,-10),unit(3,0,-20),e],time:1,battle:{},rules:{radius:32},sight:[[0,0,0,0,1],[]],
  zones:[{x:-160,z:130}],tasks:[0,1,2,3].map(i=>({kind:'zone',autoSector:true,zone:0,retries:i===1?1:0}))};
 const nav=deployment(P,equipment);nav.pump(s);
 Object.assign(history(nav,s,0),{go:20,by:1,at:1});
 edit?.(s,u,v);s.time=5.95;nav.pump(s);s.time=6;nav.pump(s);
 const before=structuredClone([s.tasks,u.path,u.x,u.z,v.x,v.z,v.engage]);
 const hull=(x,z,yaw)=>!blocked&&!(x>-.1&&z>9.25&&Math.abs(yaw)>.05);
 nav.move(u,s.u,.05,2.5,[],hull);
 if(v.path.length)assert.deepEqual([s.tasks,u.path,u.x,u.z,v.x,v.z,v.engage],before);
 assert(nav.stats(s).last<=3);
 return {s,nav,hull}
}
const absent=(edit,blocked)=>assert.equal(fixture(edit,blocked).s.u[1].path.length,0);
absent(null,true);
for(const change of [{manualOrder:true},{pending:true},{lock:3},{contact:2},{safe:true},{sup:40},
 {serial15:true},{march15:true},{paused15:true},{lostLinkAt:1},{stance:'guard'}])
 for(const index of [0,1])absent(s=>Object.assign(s.u[index],change));
for(const edit of [s=>s.sight[0][4]=0,s=>s.tasks[1].post={zone:0},s=>s.tasks[0].handoff=1,
 s=>s.zones[0]={x:0,z:60},s=>s.u[2].pending=true,s=>s.u[1].routeFailed=false])absent(edit);

function tick({s,nav,hull}){
 s.time=Math.round((s.time+.05)*20)/20;nav.pump(s);
 const v=s.u[1];
 if(v.path.length&&nav.clearLane(s,v,s.u[4]))nav.move(v,s.u,.05,2.5,[],hull);
 assert(nav.stats(s).last<=3);
 return structuredClone([s.u,s.tasks,history(nav,s,1)])
}
const a=fixture();assert.equal(a.s.u[1].path.length,2);
const saved=structuredClone({s:a.s,record:a.nav.routeState(a.s)});
const b={s:saved.s,nav:deployment(P,equipment),hull:a.hull};
b.nav.restoreRoutes(b.s,saved.record);
const h=history(b.nav,b.s,1),v=b.s.u[1];
assert.equal(v.path[0],h.apron);assert.equal(v.path[1],h.file);
const target=h.file.slice();let reversing=false;
for(let t=0;t<150;t++){
 assert.deepEqual(tick(a),tick(b),'resume frame '+t);
 if(v.z<9.2)reversing=true
}
assert(reversing);assert.deepEqual([v.x,v.z],target);
assert(!v.path.length&&!v.routeFailed);
console.log('PASS packed failed shooter, short reverse and pocket, authority, wall and 150 restored frames');
