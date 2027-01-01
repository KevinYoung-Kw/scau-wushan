// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {advance}=require('./actorMotion.js');
const {blocksApproach,restPlace}=require('./spacing.js');

for(const t of [0,1])for(const dir of [-1,1]){
 const u={i:2,x:0,z:0,t,heading:dir>0?Math.PI:0,mode:'hold',engage:-1,path:[],claimZone:-1,
  trail:Array.from({length:8},(_,i)=>({x:0,z:dir*(8-i)}))};
 const m={id:32,x:0,z:dir*12,lateral:0,behind:0,team:t};
 const open=(x,z)=>z*dir<=3||Math.abs(x)<.85;
 const P={clear:()=>true,segment:(x,z,a,b,r)=>{
  assert.equal(r,.32);
  for(let k=0;k<=64;k++)if(!open(x+(a-x)*k/64,z+(b-z)*k/64))return false;
  return true
 }};
 const book=()=>({claims:[new Map(),new Map()],bins:new Map()});
 const test=(p=P,q=u,n=m)=>blocksApproach(p,q,n,m.x,m.z);
 const start=structuredClone({u,m});
 assert.ok(test());
 for(const state of [{manualOrder:true},{engage:0},{jobSite:8},{mode:'push'},{path:[[0,0]]},{safe:true},
                     {occupying:true},{pending:true},{infil:true},{claimZone:0},{trail:[]}]){
  assert.equal(test(P,{...u,...state}),false)
 }
 assert.equal(test(P,u,{...m,threat:true}),false);
 assert.equal(test({segment:()=>false}),false);
 assert.equal(test({segment:()=>true}),false);
 assert.equal(test({segment:(x,z,a,b)=>a>x}),false);
 assert.equal(blocksApproach(P,u,m,0,-dir*7),false);
 assert.equal(blocksApproach(P,u,m,8,dir*7),false);
 const post=restPlace(P,u,m,2,book(),null,null);
 assert.ok(post&&post.z*dir<=3);
 assert.ok(P.segment(m.x,m.z,post.x,post.z,.32));
 assert.ok(P.segment(u.x,u.z,post.x,post.z,.32));
 assert.deepEqual({u,m},start);
 // A momentary stop before reaching the chosen post must not create
 // a new sentry on the approach, even after sustained waiting.
 for(const manualOrder of [false,true]){
  const guard={...m,tx:0,tz:0,stuck:2,pose:0,hp:1,yaw:0,speed:1.4,vx:0,vz:dir*1.4,
   energy:1,stamina:1,tight:true,post:{x:0,z:0,arrived:false}};
  advance(P,{...u,manualOrder,v:0},guard,2,.05,new Map(),[],[],2.2,-dir,0,144);
  assert.equal(guard.post.arrived,manualOrder);
  assert.equal(guard.z,dir*12)
 }
}
console.log('Both teams clear the approach while keeping the original order.');
