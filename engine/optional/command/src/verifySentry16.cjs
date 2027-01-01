// SPDX-License-Identifier: MIT
// Node 24. One fixed sentry, one returning walker and a wall on one side.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {cell}=require('./shelter.js');
const {packIntent16}=require('./actorIntent16.js');
const {advance,sampleSpace}=require('./actorMotion.js');
const {rejoin,reviewReturn}=require('./actorRoute.js');
const {passSentry,sentryLeg}=require('./actorSentry16.js');

function scene(team=0,sign=1,side=1){
 const P={height:()=>0,hit:()=>null,clear:()=>true,
  segment:(x,z,X,Z,r)=>r===.32&&[z*side,Z*side].every(t=>t>=-2&&t<=.04)};
 const m={id:16,team,j:0,hp:1,x:0,z:0,tx:56*sign,tz:0,vx:0,vz:0,speed:0,
  rejoining:true,recover16:true,tight:true,interval:3,energy:1,stamina:1,pose:0,
  yaw:sign*Math.PI/2,faceX:sign,faceZ:0,progress16:{x:0,z:0,since:0,last:4}};
 const u={i:1,t:team,k:2,x:56*sign,z:0,heading:m.yaw,v:1.8,mode:'push',stance:'assault',
  path:[[80*sign,0]],trail:[],men:[m],sup:0,engage:-1};
 const q={id:32,team,hp:1,x:.52*sign,z:-.67*side,vx:0,vz:0,speed:0,pose:0,
  tight:true,interval:3,post:{arrived:true}};
 const bins=new Map([[cell(q.x,q.z),q]]);
 return {P,m,u,q,bins}
}

// A diagonal move to the far shoulder would graze the guard. Back out
// first, leave the command untouched, then return to the original leg.
function crossing(team,sign,side,save){
 const {P,u,q,bins}=scene(team,sign,side);
 const goal=u.path[0],ctx={bins,claims:[new Map(),new Map()]};
 let min=Infinity,back=0,active=false;
 for(let k=1;k<=200;k++){
  const m=u.men[0],now=4+k*.05;
  if(k%8===1){
   assert.ok(rejoin(P,u,m,now,ctx));
   reviewReturn(u,m,now);
   sampleSpace(P,u,m,bins);
   if(k===1)assert.equal(m.sentry16?.legs.length,4);
   if(m.sentry16)active=true
  }
  const x=m.x,z=m.z;
  advance(P,u,m,now,.05,bins,[],[],2.2,0,sign,(x-u.x)**2+z*z);
  min=Math.min(min,Math.hypot(m.x-q.x,m.z-q.z));
  back=Math.min(back,m.x*sign);
  assert.ok(Math.hypot(m.x-x,m.z-z)<=.1210001&&P.segment(x,z,m.x,m.z,.32));
  if(save&&[8,22,35].includes(k))u.men[0]=deserialize(serialize(m))
 }
 const m=u.men[0];
 assert.ok(active&&!m.sentry16&&min>=.8-1e-9&&back<-.5&&m.x*sign>5);
 assert.equal(u.path[0],goal);
 assert.deepEqual([goal,u.x,q.x,q.z,q.post.arrived],[[80*sign,0],56*sign,.52*sign,-.67*side,true]);
 return [min,back,m.x,m.z,m.yaw,m.stamina]
}
for(const t of [0,1])for(const a of [-1,1])for(const b of [-1,1]){
 assert.deepEqual(crossing(t,a,b,true),crossing(t,a,b,false))
}

// A private local course cannot survive a changed order, an alarm,
// occupation of the next step or the departure of the sentry.
for(const change of ['command','manual','alarm','cover','depart','wall','friend','timeout']){
 const {P,u,m,q,bins}=scene();
 passSentry(P,u,m,bins);assert.ok(m.sentry16);
 assert.equal(packIntent16(u,4),'o');
 if(change==='command')u.path[0]=[0,60];
 if(change==='manual')u.manualOrder=true;
 if(change==='alarm')m.avoid={until:8};
 if(change==='cover')m.cover={arrived:true};
 if(change==='depart')q.post.arrived=false;
 if(change==='wall')P.segment=()=>false;
 if(change==='friend'){
  const a={id:48,team:0,x:-1,z:-.6};
  const k=cell(a.x,a.z);a.nextInBin=bins.get(k);bins.set(k,a)
 }
 assert.equal(sentryLeg(P,u,m,change==='timeout'?10:4.4,bins),undefined,change);
 assert.equal(m.sentry16,null)
}
for(const change of ['blocked','enemy','moving','recent','threat','job','halt']){
 const {P,u,m,q,bins}=scene();
 if(change==='blocked')P.segment=(x,z,X,Z)=>Z>=-1&&Z<=.04;
 if(change==='enemy')q.team=1;
 if(change==='moving')q.post.arrived=false;
 if(change==='recent')m.progress16.since=3;
 if(change==='threat')m.threat=true;
 if(change==='job')u.jobSite={};
 if(change==='halt')u.path=[];
 passSentry(P,u,m,bins);
 assert.ok(!m.sentry16,change);
 assert.deepEqual([m.tx,m.tz],[56,0])
}
console.log('PASS posted sentry, body clearance, connected return, interruption and save restoration');
