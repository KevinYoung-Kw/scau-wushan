// SPDX-License-Identifier: MIT
// A stopped guard has room for a small side step, but neither shoulder
// nor a forward bay. Only a persistently detached walker needs that step.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {shareLane,bypassFile}=require('./makeRoom.js');
const {cell}=require('./shelter.js');
function run(t,mode){
 const dir=t?1:-1;
 const P={segment:(x,z,X,Z,r)=>r===.32&&Math.abs(z)<=.8&&Math.abs(Z)<=.8&&
  !(mode==='wall'&&x===-14*dir&&Math.abs(Z)>.1)};
 let g={x:0,z:0,id:1,team:t,tx:0,tz:0,tight:true,stuck:0,
  post:{x:0,z:0,ax:-14*dir,az:0,until:mode==='fresh'?103:60,arrived:true}};
 let q={x:-.95*dir,z:.65*dir,id:18,team:t,tx:60*dir,tz:.65*dir,
  tight:true,stuck:.75,rejoining:true};
 const u={i:0,x:-14*dir,z:0,t,engage:-1,stance:'assault',mode:'hold',path:[]};
 const v={i:1,x:60*dir,z:0,t,engage:-1,stance:'assault',mode:'push',path:[[60*dir,0]]};
 if(mode==='guard')u.stance='guard';
 if(mode==='manual')u.manualOrder=true;
 if(mode==='engaged')u.engage=2;
 if(mode==='march')u.path=[[20,1]];
 if(mode==='safe')u.safe=true;
 if(mode==='walkerOrder')v.manualOrder=true;
 if(mode==='near')v.x=35*dir;
 if(mode==='task')v.jobSite=4;
 if(mode==='alert')q.threat=true;
 if(mode==='open')q.tight=false;
 if(mode==='cover')g.cover={arrived:true};
 const waiting=mode==='allow'||mode==='save';
 let proposed=0;
 for(let i=0;i<=42;i++){
  const now=100+i*.4;
  if(mode==='interrupt')q.aiming=i===28;
  if(mode==='progress')v.x=(i===26?30:60)*dir;
  if(mode==='save'&&i===30)[g,q]=deserialize(serialize([g,q]));
  const bins=new Map(),ctx={claims:[new Map(),new Map()],bins};
  for(const a of [q,g]){
   const k=cell(a.x,a.z);
   a.nextInBin=bins.get(k);bins.set(k,a)
  }
  bypassFile(P,v,q,now,ctx);
  shareLane(P,u,g,now,ctx);
  assert.equal(g.x,0);assert.equal(g.z,0);
  if(!g.post.arrived){
   assert.ok(now>=115&&waiting,mode);assert.equal(g.post.givingWay,true);
   assert.ok(P.segment(g.x,g.z,g.tx,g.tz,.32)&&P.segment(u.x,u.z,g.tx,g.tz,.32));
   assert.ok(Math.hypot(u.x-g.tx,u.z-g.tz)<=16);
   assert.ok(Math.hypot(q.x-g.tx,q.z-g.tz)>=1.65);
   assert.ok(Math.abs(g.tz-q.z)>=1.15);
   proposed++;break
  }
 }
 assert.equal(proposed,+waiting,mode)
}
for(const team of [0,1])for(const mode of ['allow','save','guard','manual','engaged','march','safe',
 'walkerOrder','near','task','alert','open','cover','interrupt','progress','fresh','wall'])run(team,mode);
console.log('PASS narrow guard clearance, delayed and saved returns, task and combat exclusions on both sides');
