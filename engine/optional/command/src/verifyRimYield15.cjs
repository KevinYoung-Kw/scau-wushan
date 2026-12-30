// SPDX-License-Identifier: MIT
// Narrow exit, a settled occupant near the edge of the assigned post,
// and just one open shoulder behind it. Both teams see mirrored layouts.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {cell}=require('./shelter.js');
const {shareLane,bypassFile}=require('./makeRoom.js');
function simulate(t,scenario){
 const dir=t?1:-1,sign=scenario==='mirror'?-1:1;
 const P={segment(x,z,X,Z,r){
  if(r!==.32||Math.min(z*sign,Z*sign)<-.56||Math.max(z*sign,Z*sign)>1.55)return false;
  if(scenario==='blocked'&&x===0&&X*dir<0&&Z*sign>.1)return false;
  if(scenario==='hidden'&&x*dir<-12&&X*dir<0&&Z*sign>.1)return false;
  if(scenario==='inner'&&x===0&&X*dir>0)return false;
  return true
 }};
 const u={i:0,t,x:-15.8*dir,z:0,stance:'assault',mode:'hold',path:[],engage:-1};
 const v={i:1,t,x:56*dir,z:0,stance:'assault',mode:'push',path:[[56*dir,0]],engage:-1};
 let m={x:0,z:0,id:3,j:3,team:t,tight:true,stuck:0,tx:0,tz:0,post:{x:0,z:0,ax:u.x,az:0,arrived:true,until:44}};
 let q={x:-.51*dir,z:-.42*sign,id:18,j:2,team:t,tight:true,tx:56*dir,tz:-.42*sign,rejoining:true,stuck:4};
 if(scenario==='manual')u.manualOrder=true;
 if(scenario==='manualWalker')v.manualOrder=true;
 if(scenario==='guard')u.stance='guard';
 if(scenario==='inner')u.x=-10*dir;
 if(scenario==='near')v.x=30*dir;
 if(scenario==='task')v.jobSite=2;
 if(scenario==='work')q.work=true;
 if(scenario==='safe')u.safe=true;
 if(scenario==='pending')u.pending=true;
 if(scenario==='engaged')v.engage=4;
 if(scenario==='alert')m.threat=true;
 if(scenario==='fresh')m.post.until=112;
 if(scenario==='moving')q.stuck=.8;
 if(scenario==='march')u.path=[[16,2]];
 if(scenario==='open')q.tight=false;
 const pass=['yes','save','mirror'].includes(scenario);
 let proposed=0;
 for(let i=0;i<=45;i++){
  const now=100+i*.4;
  if(scenario==='save'&&i===28)[m,q]=deserialize(serialize([m,q]));
  if(scenario==='interrupted')q.aiming=i===26;
  const ctx={bins:new Map(),claims:[new Map(),new Map()]};
  for(const p of [m,q]){
   const k=cell(p.x,p.z);p.nextInBin=ctx.bins.get(k);ctx.bins.set(k,p)
  }
  const before=JSON.stringify([u,v]);
  bypassFile(P,v,q,now,ctx);
  shareLane(P,u,m,now,ctx);
  assert.equal(JSON.stringify([u,v]),before);
  assert.equal(m.x,0);assert.equal(m.z,0);
  if(m.post.arrived)continue;
  assert.ok(pass&&now>=115,scenario);
  assert.equal(m.post.givingWay,true);assert.ok(m.tx*dir<0&&m.tz*sign>0);
  assert.ok(P.segment(m.x,m.z,m.tx,m.tz,.32)&&P.segment(u.x,u.z,m.tx,m.tz,.32));
  assert.ok(Math.hypot(m.tx-u.x,m.tz-u.z)<=16);
  assert.ok(Math.hypot(m.tx-q.x,m.tz-q.z)>=1.65);
  proposed++;break
 }
 assert.equal(proposed,+pass,scenario)
}
for(const t of [0,1])for(const mode of ['yes','save','mirror','manual','manualWalker','guard','inner','near','task','work','safe','pending','engaged','alert','fresh','moving','march','open','interrupted','blocked','hidden'])simulate(t,mode);
console.log('PASS rear shoulder at outer post, both teams, save, manual orders, collision, movement and combat exclusions');
