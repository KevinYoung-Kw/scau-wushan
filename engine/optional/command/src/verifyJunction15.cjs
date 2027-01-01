// SPDX-License-Identifier: MIT
// Local movement only. A full street can have no geometric bottleneck.
const assert=require('node:assert/strict');
const {footFlow}=require('./footFlow.js');

function street(t=0,counts=[6,6,6],wall=false){
 const end=[60,0],later=[-20,0];
 const u={i:0,t,k:2,x:0,z:0,yaw:Math.PI/2,v:1.7,mode:'push',engage:-1,contact:-1,
  path:[end,later],people:15,men:Array.from({length:15},(_,j)=>({hp:1,x:-j-1,z:0}))};
 const s={time:1,battle:{},u:[u],tasks:[{autoSector:true}]};
 for(const [j,n] of counts.entries()){
  const z=(j-1)*2;
  const men=Array.from({length:n},(_,i)=>({hp:1,x:16+i%4,z}));
  s.u.push({...u,i:j+1,x:18,z,men,people:n,mode:'hold',v:0,path:[]})
 }
 let jobs=0;
 const P={segment:(x,z,X,Z,r)=>!wall||r!==.32||Z<2};
 const flow=footFlow(P,{active:()=>({end}),local:()=>{jobs++;return true}});
 const tick=time=>{s.time=time;flow.update(s);return flow.pace(u,1.7)};
 return {s,u,flow,tick,end,later,jobs:()=>jobs}
}

for(const side of [0,1]){
 const {s,u,flow,tick,end,later,jobs}=street(side);
 assert.equal(tick(1),0);
 assert.equal(flow.records.get(u).link,null);
 assert.equal(jobs(),0,'do not book a bypass through the other files');
 assert(u.waitLine>1);
 assert(tick(7.6)>0,'give a waiting file a turn');
 u.x=1.6;
 assert(tick(8.4)>0,'keep moving past the displacement reset');
 s.u[1].out=s.u[2].dead=true;
 assert.equal(tick(9.2),1.7,'release after the queue disperses');
 assert.equal(u.path[0],end);
 assert.equal(u.path[1],later)
}
// A pair of groups can still split around a stopped column. Do not count
// another floor, an opposing team, or one straggler as a third file.
for(const kind of ['pair','single','wall','enemy']){
 const counts=kind==='pair'?[9,9]:[9,9,kind==='single'?1:6];
 const {s,u,flow,tick,end,later}=street(0,counts,kind==='wall');
 if(kind==='enemy')s.u[3].t=1;
 assert.equal(tick(1),1.7);
 assert.equal(flow.records.get(u).merge.groups,2);
 assert.notEqual(u.path[0],end);
 assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),later)
}
for(const change of [
 ({u})=>u.manualOrder=true,({u})=>u.contact=2,({u})=>u.pending=true,
 ({u})=>u.stance='guard',({s})=>s.plans=[{}],({s})=>s.tasks[0].autoSector=false
]){
 const scene=street();change(scene);
 assert.equal(scene.tick(1),1.7);
 assert.equal(scene.u.path[0],scene.end);
 assert.equal(scene.jobs(),0)
}
console.log('PASS open junction staging, release, subgroup filtering and queued orders');
