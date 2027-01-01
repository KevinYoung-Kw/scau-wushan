// SPDX-License-Identifier: MIT
// Deterministic actor-level scenes. Fixed orders, 20 Hz, no renderer or map assets.
const assert=require('node:assert/strict');
const {enlist,individuals,packFoot}=require('./members.js');
const {advance}=require('./actorMotion.js');
const {coordinate,assignment,progress,changePose}=require('./squadMotion.js');
const {exposed}=require('./exposure.js');
const {clip}=require('./earthworks.js');
const plain={height:()=>0,segment:()=>true,clear:()=>true,hit:()=>null};
function scene(P,cap=1){
 const u=[0,1].map(i=>({i,t:i,x:0,z:i*41,k:2,v:0,slot:i,yaw:i*Math.PI,cap,people:cap,
  hp:116,maxHp:116,sup:0,mode:'hold',stance:'assault',path:[],lock:-1,shots:0,engage:i?-1:1,safe:!!i}));
 const s={time:0,battle:{},u,sight:[[1,1],[1,1]],rules:{roster:'battalion',operation:'siege',
  pace:'realism',brigades:13,radius:16},tasks:[],zones:[],stats:[{shots:0},{shots:0}],
  sites:[],obstacles:[],terrainEpoch:0,smokes:[],damage:[],serial:0,fx:[]};
 for(const a of u)enlist(P,a,s);
 return s
}
function tick(P,s){
 s.time=Math.round(20*s.time+1)/20;
 individuals(P,s,.05)
}
{
 // A short first sample must not suppress the moving half of a squad.
 const s=scene(plain,15),u=s.u[0],started=new Set(),prone=Array(15).fill(0);
 Object.assign(u,{mode:'push',path:[[0,.1],[0,32]]});
 let copy,peakStarts=0,maxProne=0;
 for(let k=1;k<=360;k++){
  tick(plain,s);
  let starts=0;
  for(const m of u.men){
   if(m.role===2&&m.speed>.2&&!started.has(m.id)){started.add(m.id);starts++}
   prone[m.j]=m.pose===2&&!m.crawling?prone[m.j]+1:0;
   maxProne=Math.max(maxProne,prone[m.j])
  }
  peakStarts=Math.max(peakStarts,starts);
  if(copy){
   tick(plain,copy);
   assert.deepEqual(packFoot(u,s.time),packFoot(copy.u[0],copy.time))
  }else if(k===22)copy=JSON.parse(JSON.stringify(s))
 }
 assert(started.size>=13&&maxProne<12*20&&peakStarts<=3&&u.shots>0);
 console.log('PASS independent starts, handoff and restored movement',
  {started:started.size,peakStarts,maxProne:maxProne/20})
}
{
 // Passing the first sample is illegal when the rest of the route turns
 // behind a barrier. Losing the supporting actor cancels further releases.
 const s=scene(plain,15),u=s.u[0],m=u.men[0],partner=u.men[1];
 Object.assign(u,{mode:'push',path:[[0,.1],[0,32]]});
 partner.aiming=true;
 coordinate(s,u,1);
 assert.equal(assignment(u,m,1),2);
 assert(!progress({...plain,segment:(x,z,X,Z)=>Z<1},u,m,s.u[1],1));
 partner.aiming=false;
 coordinate(s,u,1.5);
 assert.equal(assignment(u,m,1.5),0)
}
{
 // Against a wide obstacle only a later, wider review can see around it.
 // At 1.32 a head-to-head ray passes but the actual body ray does not.
 for(const [width,h] of [[4,2.1],[8,2.1],[4,1.32]]){
  const wall={x:0,y:0,z:2.5,dx:width,dz:.5,h};
  const P={...plain,segment:(x,z,X,Z,r)=>!clip(wall,x,0,z,X,0,Z,r),
   hit:(x,y,z,X,Y,Z)=>clip(wall,x,y,z,X,Y,Z)};
  const s=scene(P),m=s.u[0].men[0];
  let edge=false,returned=false;
  for(let k=1;k<=480;k++){
   const {x,z,shots}=m;
   tick(P,s);
   assert(P.segment(x,z,m.x,m.z,.32)&&Math.hypot(x-m.x,z-m.z)<.122);
   if(m.shots>shots)assert(Math.abs(m.x)>width);
   if(m.cover?.peek&&Math.abs(m.x)>width)edge=true;
   if(edge&&m.shots&&m.cover?.arrived)returned=true
  }
  assert(edge&&returned)
 }
 console.log('PASS wider shelter search and physical return')
}
{
 const s=scene(plain),u=s.u[0],m=u.men[0];
 u.engage=-1;
 let changes=0,last=-100,rapid=0;
 for(let k=1;k<=300;k++){
  const {pose,shots}=m;
  s.sight[0][1]=(Math.floor((k-1)/8)+1)%2;
  tick(plain,s);
  if(!s.sight[0][1])assert.equal(m.shots,shots);
  if(m.pose!==pose){changes++;if(k-last<=12)rapid++;last=k}
 }
 assert(m.shots>0&&changes<10&&rapid<=1);
 console.log('PASS brief contact loss, no firing through fog',{changes,rapid})
}
{
 for(const distance of [.25,.8]){
  const s=scene(plain),m=s.u[0].men[0];
  s.sight[0][1]=0;s.u[0].sup=6;
  m.post={x:0,z:distance,ax:0,az:0,until:99,arrived:false};
  for(let k=0;k<100;k++)tick(plain,s);
  assert(m.post?.arrived&&Math.abs(m.z-distance)<.42&&m.speed===0)
 }
 console.log('PASS finish the last step before kneeling')
}
{
 for(const side of [-1,1,0,null]){
  const s=scene(plain),u=s.u[0],m=u.men[0],bins=new Map();
  const parked=(i,x)=>({i,x,z:8,k:1,yaw:0,v:0,path:[]});
  const near=[parked(23,0)];
  if(side===null)near.push(parked(24,-4),parked(25,4));
  // Zero allows neither shoulder. A blocked passage must stay blocked.
  const legal=x=>side===null||(side?side*x>-1.42:Math.abs(x)<1.42);
  const P={...plain,segment:(x,z,X)=>legal(x)&&legal(X)};
  m.tx=0;m.tz=26;m.energy=1;u.path=[[0,26]];
  for(let k=1;k<=355;k++){
   advance(P,u,m,k*.05,.05,bins,near,[],2.2,1,0,0);
   assert(legal(m.x)&&near.every(v=>Math.hypot(m.x-v.x,m.z-v.z)>3.3))
  }
  if(side!==0)assert(m.z>25&&m.stuck<.1);
  else assert(m.z<6)
 }
 console.log('PASS either free side, parked row and a sealed lane')
}
{
 // Narrow-lane regression reduced from a 20 Hz replay. Slot pressure
 // changes sides during boundary slides. Aim must still turn at full rate.
 const s=scene(plain),u=s.u[0],m=u.men[0],bins=new Map();
 const P={...plain,segment:(x,z,X,Z)=>Math.max(z,Z)<=.50};
 Object.assign(u,{v:.6,path:[[32,0]],inFile:true,leftWidth:.23,rightWidth:.50});
 Object.assign(m,{x:0,z:.49,yaw:Math.PI/2,vx:.55,vz:.22,faceX:.54,faceZ:.20,
  speed:.6,energy:1,track:true,tight:true,ax:0,az:0});
 let turns=0,last=0;
 for(let k=1;k<=100;k++){
  const yaw=m.yaw;
  m.tx=m.x+4.21;m.tz=m.z-1.4;m.flowZ=k%4<2?1.6:-.9;
  advance(P,u,m,k/20,.05,bins,[],[],.9,0,1,0);
  const diff=m.yaw-yaw;
  if(diff*last<0&&Math.min(Math.abs(diff),Math.abs(last))>.08)turns++;
  last=diff;
  assert(m.z<=.50&&Math.abs(diff)<=.196)
 }
 assert(m.x>1.8&&turns<3);
 const target=m.yaw+1.53;
 Object.assign(m,{look:target,lookUntil:6,aiming:true,track:false});
 for(let k=101;k<=109;k++)advance(P,u,m,k/20,.05,bins,[],[],2.2,0,1,0);
 assert(Math.abs(m.yaw-target)<.01);
 console.log('PASS stable low-speed facing and undamped explicit aim',{turns})
}
{
 // A blocked nav segment near an inside corner may temporarily hide
 // another walker from lane steering even though their bodies touch.
 const s=scene(plain),u=s.u[0],m=u.men[0];
 const bins=new Map([[0,{x:0,z:.82,id:5,team:0,tight:true,interval:3}]]);
 const P={...plain,segment:(x,z,X,Z)=>Z<.7};
 u.path=[[0,20]];Object.assign(m,{x:0,z:0,tx:0,tz:5,energy:1,tight:true});
 for(let k=1;k<=10;k++)advance(P,u,m,k/20,.05,bins,[],[],2.2,1,0,0);
 assert(m.z<=.021);
 bins.clear();
 for(let k=11;k<=17;k++)advance(P,u,m,k/20,.05,bins,[],[],2.2,1,0,0);
 assert(m.z>.35&&m.z<.7)
}
{
 const s=scene(plain),m=s.u[0].men[0];
 Object.assign(m,{pose:1,threat:true,post:{arrived:false},tx:8,tz:6,
  focusUntil:3,blockedUntil:3.2,alertUntil:3.6});
 changePose(m,0,2.5);
 assert.equal(m.pose,1);
 changePose(m,0,3.1);
 assert.equal(m.pose,0);
 console.log('PASS short contact interruptions do not force a stance cycle')
}
{
 // A detached actor may use the first reachable bend, never a wall
 // shortcut or a stale route leading away from the current group.
 for(const [open,end] of [[true,0],[false,0],[true,40]]){
  const s=scene(plain),u=s.u[0],m=u.men[0],P={...plain,segment:(x,z,X,Z)=>open&&X>x&&Z===z};
  s.time=20;Object.assign(u,{mode:'push',path:[[0,30]]});
  Object.assign(m,{x:20,z:0,tight:true,returnPath:[[23,0],[23,5],[end,0]],
   exposure:{x:20,z:0,hp:m.hp,since:0,seen:20,failures:3}});
  const ctx={claims:[new Map(),new Map()],bins:new Map(),shifts:1};
  const moved=exposed(P,s,u,m,{x:45,z:0},20,ctx,0);
  assert.equal(moved,open&&end===0);
  if(moved)assert(m.tx===23&&m.tz===0)
 }
 console.log('PASS detached actor checks the return bend before committing')
}

{
 const {layered,shape}=require('./earthworks.js');
 const {routeOne}=require('./actorRoute.js');
 // A private return order may start at a sandbag corner with amply
 // legal body clearance, while the larger squad envelope cannot depart.
 {
  const P=layered({clear:()=>true,segment:()=>true,bounds:[-75,-10,75,12]});
  P.use({sites:[{...shape('sand',0,0,1),y:0,built:true,hp:90}]});
  function test(x,z,d){
   const end=[x-d,z],m={x,z,j:0,next:1},u={x:x-d,z,path:[end],v:0,engage:-1};
   let radius;
   P.route=(x,z,a,b,r)=>{radius=r;return P.segment(x,z,a,b,r)?[[a,b]]:null};
   routeOne(P,{u,m},1);
   assert.equal(u.path[0],end);
   if(radius===.32)assert(m.tx===end[0]&&P.segment(x,z,m.tx,m.tz,.32));
   return radius
  }
  assert(P.clear(-.84,-2.84,.4)&&!P.segment(-.84,-2.84,-.84,-2.84,.4));
  assert.equal(test(-.84,-2.84,18),.32);
  assert.equal(test(-.84,-2.84,58),.4);
  assert.equal(test(-1,-3,18),.4);
  assert.equal(test(-.81,-2.81,18),.4)
 }
 console.log('PASS personal envelope at a fieldwork corner')
}

// A visible neighbour in the selected squad must matter even if a previous
// target is still alive at the far side. The same check applies to both teams.
{
 const {attend}=require('./contact.js');
 function meeting(team,{hidden=false,lock=-1,block=false,old=false,nearby=3.85,stale=false,skip=0}={}){
  const m={id:7,j:7,x:0,z:0,hp:1,pose:1,speed:0,yaw:0,foe:1,victim:old?1:0,life:0,
   focusUntil:5,ready:0,steadyAt:0,poseReady:0,skipUntil:skip,shiftUntil:stale?6:0,shiftTo:stale?{x:0,z:3}:null};
  const u={i:0,t:team,x:16.4,z:0,men:[m],lock,mode:'push'};
  const far={x:1,z:18.8,j:0,hp:1},close={x:0,z:nearby,j:1,hp:1};
  const v={i:1,t:1-team,x:0,z:10,spreadBound:12,men:[far,close]};
  const s={u:[u,v]},P={segment:()=>!block};
  let shots=0;
  attend(P,s,u,m,v,4,(P,s,m,q)=>!hidden||q!==close,()=>shots++);
  return [m.victim,!!m.relocating,!!(m.tz<0),shots]
 }
 for(const team of [0,1]){
  assert.deepEqual(meeting(team),[1,true,true,0]);
  assert.deepEqual(meeting(team,{stale:true}),[1,true,true,0]);
  for(const options of [{hidden:true},{lock:1},{nearby:9}])assert.deepEqual(meeting(team,options),[0,false,false,1]);
  assert.deepEqual(meeting(team,{old:true,block:true}),[1,false,false,1])
 }
 console.log('PASS symmetric close contact, blocked view, explicit lock and sealed escape')
}

// Nearby bodies still stop a follower, but background pressure from the
// other side of a corner cannot undo a verified return bend.
{
 const {sampleSpace}=require('./actorMotion.js'),{cell}=require('./shelter.js');
 const u={i:18,t:0,path:[[0,30]],heading:0,v:1,flowing:false};
 const bins=new Map(),put=p=>{
  const k=cell(p.x,p.z);p.nextInBin=bins.get(k);bins.set(k,p)
 };
 for(let i=0;i<14;i++)put({team:0,id:800+i,x:3+(i%4)*1.1,z:-6.3+(i>>2)*1.1});
 const m={id:289,team:0,x:0,z:0,tx:-6,tz:-1.3,vx:0,vz:0,yaw:0,speed:0,pose:0,
  energy:1,stamina:1,interval:3,rejoining:true,returnPath:[[-6,-1.3],[-7,-19]]};
 sampleSpace(plain,u,m,bins);
 assert(Math.hypot(m.flowX,m.flowZ)>1,'lost dispersion on open ground');
 m.tight=true;
 sampleSpace(plain,u,m,bins);
 assert(m.flowX===0&&m.flowZ===0,'pressure discarded a narrow return bend');
 const q={team:0,id:41,x:-.82,z:-.18,vx:0,vz:0,tx:-3,tz:-1,interval:3};
 put(q);
 m.vx=-2.3;m.vz=-.35;m.speed=Math.hypot(m.vx,m.vz);
 advance(plain,u,m,2,.05,bins,[],[],2.2,1,0,9500);
 assert(Math.hypot(q.x-m.x,q.z-m.z)>=.8,'lost personal collision at a bend');
 m.returnPath=null;
 sampleSpace(plain,u,m,bins);
 assert(Math.hypot(m.flowX,m.flowZ)>1,'lost ordinary regrouping pressure');
 console.log('PASS keep a tight return bend with local collision and open-space dispersion')
}
