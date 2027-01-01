// SPDX-License-Identifier: MIT
// A detour would meet a friendly file on the same edge, in reverse.
// Keep both real orders and leave a way through on the other side.
const assert=require('node:assert/strict');
const {divert}=require('./footTraffic.js');
function road(side=0){
 const end=[60,0],queued=[90,6],s={time:1,battle:{},u:[],tasks:[]};
 const group=(i,x,z,path)=>({i,k:2,t:side,x,z,path,v:1.4,mode:'push',engage:-1,contact:-1,
  men:Array.from({length:7},(_,j)=>({hp:1,x:x+j-3,z}))});
 const a=[0,8],b=[0,11],u=group(0,0,0,[end,queued]),v=group(1,0,14,[b.slice(),a.slice()]);
 s.u.push(u,v,group(2,18,-1,[]),group(3,18,1,[]));
 const nav={active:()=>({end}),local:()=>true};
 const P={bounds:[-10,-60,120,60],segment:()=>true,
  footRoute:()=>[a,b,[0,24],[42,24],[60,0]],route:()=>null};
 function step(){divert(P,nav,s,u);
  assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),queued)}
 return {s,u,v,P,step}
}
for(const side of [0,1]){
 const {s,u,v,step}=road(side);
 step();assert.equal(u.path.length,2);assert.equal(u.v,1.4);assert.equal(v.path.length,2);
 v.path=[];s.time=u.nextArc+.05;step();
 assert.equal(u.detours,1);assert.deepEqual(u.path[0],[0,8])
}
for(const change of [{t:1},{out:true},{dead:true},{hidden:true},{infil:true},{jobSite:1},
 {z:45},{path:[[0,8],[0,11]]},{path:[[1,11],[1,8]]},{path:[[0,27],[0,11],[0,8]]}]){
 const {u,v,step}=road();
 Object.assign(v,change);step();assert.equal(u.detours,1)
}
{
 const {s,u,P,step}=road();
 const open=()=>[[0,-24],[42,-24],[60,0]];
 P.route=open;
 step();
 assert.equal(u.detours,1,'available grid route should be used on the same tick')
 assert.equal(u.detours,1);assert.deepEqual(u.path[0],[0,-24])
}
console.log('PASS reverse entry, queued orders and clear alternatives');
