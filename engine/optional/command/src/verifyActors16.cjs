// SPDX-License-Identifier: MIT
// Node 24. Fixed 20 Hz scenes without the renderer or external terrain.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {enlist,individuals,packFoot,wound}=require('./members.js');
const {actorReason16,packIntent16,Intent}=require('./actorIntent16.js');
const {advance,sampleSpace}=require('./actorMotion.js');
const {rejoin,routeOne,reviewReturn}=require('./actorRoute.js');
const {cell}=require('./shelter.js');

const plain={height:()=>0,hit:()=>null,clear:()=>true,segment:()=>true};
function scene(t,n=1){
 const u={i:0,t,k:2,slot:0,x:0,z:0,v:0,yaw:0,cap:n,people:n,hp:90,maxHp:90,
  mode:'hold',stance:'assault',sup:0,engage:-1,lock:-1,path:[]};
 const s={u:[u],time:0,rules:{roster:'battalion',operation:'siege',pace:'realism',brigades:13,radius:16},
  sight:[[1],[1]],battle:{},sites:[],zones:[],damage:[],smokes:[],tasks:[],terrainEpoch:0,raids:[]};
 enlist(plain,u,s);
 return s
}
function step(s){
 s.time=Math.round(s.time*20+1)/20;
 individuals(plain,s,.05)
}
function code(u,now){return packIntent16(u,now)}

for(const t of [0,1]){
 const {marchSignal,AT_QUEUE}=require('./marchSignals15.js')
 const u=scene(t).u[0],m=u.men[0]
 Object.assign(u,{stagingAt:4,flowing:true})
 Object.assign(m,{x:0,z:0,tx:1,tz:1,waitPlace:{x:1,z:1,at:4}})
 assert.equal(code(u,1),'q')
 m.passing16=true
 assert.equal(code(u,1),'v')
 assert.equal(marchSignal(u,m,1),0)
 assert.equal(actorReason16({...u,intent16:code(u,1)},0,1-t),'')
 m.avoid={until:2}
 assert.equal(code(u,1),'e')
 m.avoid=null;m.passing16=false
 m.x=m.z=1
 assert.equal(code(u,2),'Q')
 assert.equal(marchSignal(u,m,2),AT_QUEUE)
}

// The normal following distance is wider than the free passage. Two
// people in a neighbouring file are stationary on opposite shoulders.
function passage(t,sign,restore){
 const u=scene(t).u[0];
 Object.assign(u,{x:sign*56,v:1.6,path:[[sign*80,0]],mode:'push',heading:sign*Math.PI/2});
 const lane={...plain,segment:(x,z,X,Z,r)=>r===.32&&Math.max(Math.abs(z),Math.abs(Z))<1.05};
 let m=u.men[0];
 Object.assign(m,{x:0,z:0,tx:u.x,tz:0,energy:1,tight:true,rejoining:true,intent16:Intent.return});
 const neighbours=[-1,1].map((k,j)=>({id:16+j,team:t,hp:1,x:sign*2.6,z:k*.96,
  tx:sign*2.6,tz:k*.96,vx:0,vz:0,tight:true,interval:3,pose:0}));
 let min=Infinity,started=0,cleared=0;
 for(let tick=1;tick<=160;tick++){
  const now=tick/20;
  if(tick%9===1)reviewReturn(u,m,now);
  if(m.recover16){
   started||=now;
   assert.equal(code(u,now),'A')
  }else if(started)cleared||=now;
  const bins=new Map();
  for(const p of [m,...neighbours]){
   const key=cell(p.x,p.z);p.nextInBin=bins.get(key);bins.set(key,p)
  }
  const x=m.x,z=m.z;
  advance(lane,u,m,now,.05,bins,[],[],2.2,0,sign,(m.x-u.x)**2+m.z*m.z);
  assert.ok(lane.segment(x,z,m.x,m.z,.32));
  assert.ok(Math.hypot(m.x-x,m.z-z)<=.1210001);
  for(const q of neighbours)min=Math.min(min,Math.hypot(m.x-q.x,m.z-q.z));
  m.nextInBin=null;
  if(restore&&[26,48].includes(tick))u.men[0]=m=deserialize(serialize(m))
 }
 assert.ok(started>=1.8&&started<3&&cleared>started);
 assert.ok(min>=.8&&m.x*sign>7);
 assert.deepEqual(u.path,[[sign*80,0]]);
 assert.equal(u.x,sign*56);
 return [m.x,m.z,m.yaw,m.stamina,min,started,cleared]
}
for(const t of [0,1])for(const sign of [-1,1]){
 assert.deepEqual(passage(t,sign,true),passage(t,sign,false))
}

// Crossing return paths keep the terrain test and the last body brake.
// Check both directions and a save made while the files are passing.
function counterflow(t,sign,save){
 const u=scene(t).u[0],v=scene(t).u[0];
 const file=[u,v],lane={...plain,segment:(x,z,X,Z,r)=>r===.32&&Math.max(Math.abs(z),Math.abs(Z))<.56};
 for(const [j,a] of file.entries()){
  const k=j?-sign:sign;
  Object.assign(a,{i:j,x:k*56,z:0,v:1.6,path:[[k*80,0]],mode:'push'});
  Object.assign(a.men[0],{id:j*16,x:-k*3,z:0,tx:k*25,tz:0,energy:1,tight:true,rejoining:true,
   intent16:Intent.route,returnPath:[[k*25,0],[k*56,0]],progress16:{x:-k*3,z:0,since:-3,last:0}})
 }
 let gap=Infinity;
 for(let tick=1;tick<=150;tick++){
  const bins=new Map(),people=file.map(a=>a.men[0]);
  for(const m of people){
   const key=cell(m.x,m.z);m.nextInBin=bins.get(key);bins.set(key,m)
  }
  for(const a of file){
   const m=a.men[0],x=m.x,z=m.z;
   advance(lane,a,m,tick/20,.05,bins,[],[],2.2,0,sign,(x-a.x)**2+z*z);
   assert.ok(lane.segment(x,z,m.x,m.z,.32));
   assert.ok(Math.hypot(m.x-x,m.z-z)<=.1210001);
   const [p,q]=people;
   gap=Math.min(gap,Math.hypot(p.x-q.x,p.z-q.z))
  }
  for(const m of people)m.nextInBin=null;
  if(save&&[22,32,48].includes(tick))for(const a of file)a.men[0]=deserialize(serialize(a.men[0]))
 }
 const positions=file.map(a=>a.men[0].x);
 assert.ok(gap>=.8-1e-10&&positions[0]*sign>6&&positions[1]*sign< -6,JSON.stringify({positions,gap}));
 return [...positions,gap]
}
for(const team of [0,1])for(const sign of [-1,1]){
 assert.deepEqual(counterflow(team,sign,true),counterflow(team,sign,false))
}

// A posted friend may own the first corner. The only alternate path
// runs on the other side of a wall. Both legs must be clear and the
// shared original coordinate, next bend and post must stay unchanged.
{
 const u=scene(0).u[0],m=u.men[0];
 const guard={id:18,team:0,hp:1,x:.8,z:0,post:{arrived:true}};
 const p=[.9,0],q=[1,8];
 const bins=new Map([[cell(guard.x,guard.z),guard]]);
 const begin=()=>Object.assign(m,{x:0,z:0,tx:p[0],tz:p[1],rejoining:true,recover16:true,
  returnPath:[p,q],progress16:{since:0,last:3,x:0,z:0}});
 const corner={...plain,segment:(x,z,X,Z,r)=>r===.32&&(Z===8?x< -1&&z>0:Z>=0)};
 begin();sampleSpace({...corner,segment:()=>false},u,m,bins);
 assert.deepEqual([m.tx,m.tz],p);
 begin();sampleSpace(corner,u,m,bins);
 assert.ok(m.tx< -1&&m.tz>0);
 assert.ok(corner.segment(0,0,m.tx,m.tz,.32)&&corner.segment(m.tx,m.tz,...q,.32));
 assert.deepEqual(m.returnPath,[[m.tx,m.tz],q]);
 assert.deepEqual(p,[.9,0]);assert.equal(m.returnPath[1],q);
 assert.deepEqual([guard.x,guard.z,guard.post.arrived],[.8,0,true]);
 guard.team=1;begin();sampleSpace(corner,u,m,bins);
 assert.deepEqual([m.tx,m.tz],p)
}

// A soldier without a target may keep returning while the squad is
// in contact. A new personal combat task must immediately take over.
{
 const u=scene(0).u[0],m=u.men[0];
 Object.assign(u,{x:52,engage:4,mode:'push',path:[[70,0]]});
 Object.assign(m,{x:0,z:0,threat:true,target:-1,foe:-1,rejoining:true,intent16:Intent.route});
 for(let k=0;k<7;k++)reviewReturn(u,m,k*.4);
 assert.ok(m.recover16);
 m.foe=4;reviewReturn(u,m,2.8);
 assert.ok(!m.recover16&&!m.progress16)
}

// A push past the first turn should not send the walker back into a
// crossing queue. If the continuation is blocked, keep the original.
{
 const u=scene(0).u[0],m=u.men[0],p=[0,0],q=[0,10];
 Object.assign(u,{path:[[0,60]],mode:'push'});
 Object.assign(m,{x:1,z:4,tx:0,tz:0,rejoining:true,intent16:Intent.route,tight:true,
  progress16:{x:1,z:4,since:1,last:4},returnPath:[p,q]});
 sampleSpace({...plain,segment:(x,z,X,Z)=>Z!==10},u,m,new Map());
 assert.equal(m.returnPath[0],p);
 sampleSpace(plain,u,m,new Map());
 assert.ok(m.tz>m.z&&m.tz<q[1]&&m.tx===0);
 assert.deepEqual(m.returnPath,[[m.tx,m.tz],q]);
 assert.equal(m.returnPath[1],q);assert.deepEqual(p,[0,0])
}

// A stationary formation can leave a trail through a friendly sentry.
// The walker takes a connected shoulder. A wall or an alarm vetoes it.
{
 const u=scene(0).u[0],m=u.men[0];
 const guard={id:16,team:0,hp:1,x:1.2,z:.15,post:{arrived:true}};
 const bins=new Map([[cell(guard.x,guard.z),guard]]);
 Object.assign(m,{x:0,z:0,tx:4,tz:0,rejoining:true,recover16:true,tight:true,intent16:Intent.trail,
  progress16:{x:0,z:0,since:0,last:4}});
 sampleSpace({...plain,segment:(x,z,X,Z)=>X!==4},u,m,bins);
 assert.deepEqual([m.tx,m.tz],[4,0]);
 m.avoid={until:6};sampleSpace(plain,u,m,bins);
 assert.deepEqual([m.tx,m.tz],[4,0]);
 m.avoid=null;sampleSpace(plain,u,m,bins);
 assert.ok(m.tx>guard.x&&m.tx<4&&Math.hypot(m.tx-guard.x,m.tz-guard.z)>.9);
 assert.deepEqual([guard.x,guard.z,guard.post.arrived],[1.2,.15,true])
}

// At a grid corner two reachable positions can fail the clearance
// capsule test for a single tick. Keep the last brake between a walker
// returning to the file and a friend moving to cover on the same floor.
for(const side of [-1,1])for(const returning of [false,true])for(const condition of ['seam','wall','rise','other']){
 const u=scene(0).u[0],m=u.men[0];
 Object.assign(u,{x:50*side,engage:2,path:[[80*side,0]]});
 Object.assign(m,{x:0,z:0,tx:5*side,tz:0,vx:side*2,vz:0,yaw:side*Math.PI/2,
  energy:1,tight:true,threat:true,rejoining:returning,cover:returning?null:{x:5*side,z:0}});
 const q={id:16,team:0,hp:1,x:.84*side,z:0,vx:0,vz:0,rejoining:!returning,
  cover:returning?{x:2*side,z:0}:null,interval:3,tight:true};
 const seam={...plain,segment:(x,z,X,Z)=>X!==q.x||Z!==q.z};
 if(condition==='wall')seam.hit=()=>({solid:true,ny:0});
 if(condition==='rise')seam.height=x=>x===q.x?.74:0;
 if(condition==='other')q.team=1;
 advance(seam,u,m,2,.05,new Map([[cell(q.x,q.z),q]]),[],[],2.2,0,side,2500);
 assert.ok(m.x*side>0);
 assert.equal(Math.abs(m.x-q.x)>=.8-1e-10,condition==='seam');
 assert.equal(q.x,.84*side)
}

// Alternating shoulder pressure creates real steps without changing the
// direction of the queue. A deliberate reversal and a look must still turn.
{
 const u=scene(0).u[0],m=u.men[0],bins=new Map();
 Object.assign(u,{path:[[20,0]],inFile:true,flowing:true,corridor16:true,v:.1});
 Object.assign(m,{x:0,z:0,tx:10,tz:0,faceX:1,faceZ:0,yaw:Math.PI/2,energy:1,rejoining:true});
 const tick=k=>advance(plain,u,m,k*.05,.05,bins,[],[],2.2,0,1,0);
 let walk=0,turn=0;
 for(let k=1;k<=120;k++){
  m.flowX=-2.2;m.flowZ=k%12<6?1.9:-1.9;
  const old=m.yaw;tick(k);
  walk+=m.speed*.05;turn+=Math.abs(m.yaw-old);
  assert.ok(Math.hypot(m.x,m.z)<.5)
 }
 assert.ok(walk>5&&turn<.1);
 m.tx=-10;m.flowX=m.flowZ=0;
 for(let k=121;k<=160;k++)tick(k);
 assert.ok(m.x< -4&&Math.cos(m.yaw+Math.PI/2)>.99);
 const look=m.yaw+1.35;
 Object.assign(m,{look,lookUntil:9,aiming:true});
 for(let k=161;k<=169;k++)tick(k);
 assert.ok(Math.abs(look-m.yaw)<.01)
}

// Microsteps and frequent requests for new bends cannot restart the
// timer. A nearby squadmate, fresh assignment or real progress can.
{
 const u=scene(0,2).u[0],m=u.men[0],q=u.men[1];
 Object.assign(u,{x:60,path:[[80,0]],mode:'push'});
 Object.assign(m,{x:0,z:0,rejoining:true});
 q.x=55;
 for(let k=0;k<=6;k++){
  m.x=(k%2)*.6;m.tx=k%2?5:-5;m.stuck=0;
  reviewReturn(u,m,k*.45)
 }
 assert.ok(m.recover16);
 m.avoid={until:4};reviewReturn(u,m,3);
 assert.ok(!m.recover16);
 m.avoid=null;reviewReturn(u,m,3.5);
 assert.ok(m.recover16);
 q.x=2;reviewReturn(u,m,4);
 assert.ok(!m.recover16);
 q.x=55;m.x=6;reviewReturn(u,m,4.5);
 assert.ok(!m.recover16);
 for(const flag of ['aiming','work','runner','help','cover','threat','crawling']){
  const p={...m,[flag]:true,recover16:true};
  reviewReturn(u,p,5);
  assert.ok(!p.recover16&&!p.progress16,flag)
 }
}

// An individual route request can report waiting before the shared
// budget admits it. A checked bend replaces the waiting reason.
{
 const u=scene(1).u[0],m=u.men[0],budget={};
 u.x=40;u.path=[[60,0]];m.x=m.z=0;
 const P={...plain,segment:(x,z,X,Z)=>X<6,route:()=>[[4,2],[40,0]]};
 assert.ok(rejoin(P,u,m,2,budget));
 assert.equal(code(u,2),'n');
 routeOne(P,budget.route,2);
 assert.equal(code(u,2),'R');
 assert.deepEqual([m.tx,m.tz],[4,2]);
 assert.deepEqual(u.path,[[60,0]])
}

// A raid interrupts a live decision. Dead slots stay empty and compact
// private reasons never occupy the seven shared pose fields.
for(const team of [0,1]){
 const s=scene(team,4),u=s.u[0],m=u.men[2];
 for(let i=0;i<12;i++)step(s);
 wound(u,90,1);
 const saved=JSON.parse(JSON.stringify(s)),end=[m.x,0,m.z];
 for(const state of [s,saved]){
  state.raids=[{n:19007,t:1-team,end:end.slice(),until:2.5}];
  step(state)
 }
 assert.equal(m.intent16,Intent.evade);
 const raw=code(u,s.time);
 assert.match(raw,/^[a-zA-Z-]{4}$/);
 assert.equal(raw[1],'-');assert.equal(raw[2],'e');
 const row={t:team,cap:4,intent16:raw};
 assert.match(actorReason16(row,2,team),/避险/);
 for(const j of [-1,1,4,NaN,.5])assert.equal(actorReason16(row,j,team),'');
 for(const props of [{hidden:true},{out:true},{dead:4},{intent16:null},{t:1-team}]){
  assert.equal(actorReason16({...row,...props},2,team),'')
 }
 assert.equal(actorReason16(row,2,1-team),'');
 const publicPose=packFoot(u,s.time,false);
 assert.equal(publicPose.length,21);
 m.foe=93654;m.victim=8912;m.target=9919;
 assert.equal(code(u,s.time),raw);
 assert.deepEqual(packFoot(u,s.time,false),publicPose);
 for(let k=0;k<120;k++){
  step(s);step(saved);
  assert.equal(code(u,s.time),code(saved.u[0],saved.time));
  assert.deepEqual(packFoot(u,s.time),packFoot(saved.u[0],saved.time))
 }
 assert.ok(!m.avoid&&m.intent16!==Intent.evade)
}
console.log('PASS personal decisions, interrupted returns, body clearance, old pose format, both seats and saved movement');
