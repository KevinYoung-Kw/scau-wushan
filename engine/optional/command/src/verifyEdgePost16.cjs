// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {shareLane}=require('./makeRoom.js');
const {cell}=require('./shelter.js');
const {advance}=require('./actorMotion.js');

for(const t of [0,1])for(const side of [-1,1]){
 function sample({group,guard,walker,rail=true,block=false,pressure=true}={}){
  const u={t,x:4*side,z:0,path:[],mode:'hold',stance:'assault',engage:-1,claimZone:-1,...group};
  const m={team:t,x:.68*side,z:.45,id:1,speed:0,post:{arrived:true,until:1},tight:true,...guard};
  const q={team:t,x:0,z:0,id:17,speed:0,tx:0,tz:9,rejoining:true,tight:true,stuck:5,
   progress16:pressure?{x:0,z:0,since:1,last:10}:null,...walker};
  const bins=new Map(),book=new Map(),ctx={bins,claims:[book,book]};
  const first={x:m.x,z:m.z};
  for(const p of block?[q,{x:1.05*side,z:1.24,team:t,id:18}]:[q]){
   const key=cell(p.x,p.z);p.nextInBin=bins.get(key);bins.set(key,p)
  }
  const before=structuredClone(q),command=structuredClone(u);
  const P={segment:(x,z,X,Z,r)=>{
   assert.equal(r,.32);
   return x!==u.x&&(!rail||X*side>=-.2)
  }};
  shareLane(P,u,m,10,ctx);
  assert.deepEqual(u,command);assert.deepEqual(q,before);assert.deepEqual({x:m.x,z:m.z},first);
  if(!m.post.givingWay)return false;
  assert.equal(m.post.arrived,false);
  assert.ok(m.post.settleAt>10&&m.post.until>m.post.settleAt);
  assert.ok(Math.hypot(m.tx-m.x,m.tz-m.z)<=2.4);
  assert.ok(m.tx*side>1.3&&m.tz>m.z&&P.segment(m.x,m.z,m.tx,m.tz,.32));
  assert.deepEqual(book.get(cell(m.tx,m.tz))[0],{id:m.id,x:m.tx,z:m.tz});
  const occupied=m.post;
  Object.assign(m,{pose:0,vx:0,vz:0,yaw:0,energy:1,interval:3,stamina:1,lookUntil:0});
  Object.assign(q,{vx:0,vz:0,interval:3,pose:0});
  for(let tick=1;tick<=50&&!m.post.arrived;tick++){
   const x=m.x,z=m.z;
   advance(P,u,m,10+tick*.05,.05,bins,[],[],2,1,0,(m.x-u.x)**2+(m.z-u.z)**2);
   assert.ok(Math.hypot(m.x-x,m.z-z)<=.111);
   assert.ok(Math.hypot(m.x-q.x,m.z-q.z)>=.8)
  }
  assert.equal(m.post,occupied);assert.ok(m.post.arrived);
  assert.equal(m.post.x,m.x);assert.equal(m.post.z,m.z);
  assert.deepEqual(u,command);
  return true
 }
 assert.ok(sample());
 for(const c of [{rail:false},{pressure:false},{block:true},{guard:{aiming:true}},{guard:{tight:false}},
   {guard:{threat:true}},{guard:{cover:{}}},{guard:{post:{arrived:true,until:11}}},
   {walker:{stuck:.2}},{walker:{speed:.8}},{walker:{team:1-t}},{walker:{rejoining:false}},
   {walker:{role:2}},{walker:{work:true}},{walker:{threat:true}},{walker:{crawling:true}},
   {walker:{progress16:{since:6,last:10}}},{walker:{progress16:{since:1,last:8}}},
   {group:{manualOrder:true}},{group:{engage:1}},{group:{claimZone:0}},{group:{infil:true}},
   {group:{mode:'push'}},{group:{pending:true}},{group:{jobSite:4}},{group:{occupying:true}}]){
  assert.equal(sample(c),false)
 }
}
console.log('PASS shoulder clearance for pinned walkers, timers, guard duties and mirrored teams');
