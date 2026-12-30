// SPDX-License-Identifier: MIT
// Node 24. A short deterministic traffic test, independent of campus assets.
const assert=require('node:assert/strict');
const {footFlow}=require('./footFlow.js');
const {divert,footCost}=require('./footTraffic.js');
const {deployment}=require('./deployment.js');
const {physics}=require('./physical.js');
const equipment=[null,{r:1.65,length:6.3,v:7.4},{r:.4,length:.6,v:3.6}];
function unit(i,x=0,z=0){
 return {i,x,z,t:0,k:1,yaw:0,path:[],group:i,mode:'hold',engage:-1,contact:-1,v:0,wait:0}
}

function merge(x=18,side=0){
 const end=[60,0],queued=[90,6],s={time:1,battle:{},u:[],tasks:[]};
 for(let i=0;i<3;i++){
  s.u.push({...unit(i),k:2,t:side,yaw:Math.PI/2,men:[],people:15,path:[end,queued],mode:'push'});
  s.tasks.push({autoSector:true})
 }
 for(let i=3;i<=4;i++){
  const men=Array.from({length:7},(_,j)=>({hp:1,x:x+j-3,z:i===3?-1:1}));
  s.u.push({...unit(i,41,16),t:side,k:2,men,people:men.length})
 }
 let budget=3;
 const P={segment:()=>true},nav={active:()=>({end}),local:()=>budget-->0};
 const flow=footFlow(P,nav);
 const tick=(time,n=3)=>{budget=n;s.time=time;flow.update(s)};
 return {s,P,end,queued,nav,tick,flow}
}
for(const side of [0,1])for(const x of [8,18]){
 const {s,end,queued,tick,flow}=merge(x,side);
 const [a,b,c]=s.u;
 tick(1);
 if(x===8){assert.equal(flow.pace(a,1.8),0);tick(3)}
 assert(a.path[0][1]*b.path[0][1]<0,'two columns must not claim the same shoulder');
 assert.equal(c.path[0],end,'third column waits for space');
 for(const u of [a,b]){
  assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),queued);
  assert.equal(u.detours,1);assert.equal(flow.pace(u,1.8),1.8);
  if(x===8)assert(u.path[0][0]<3&&u.path[1][0]>x)
 }
 tick(8);assert.equal(c.path[0],end,'a slow approach still owns its shoulder')
}
for(const x of [8,18]){
 // Move both leading cursors, including the load of their trailing ranks.
 // A shoulder must carry the file beyond the jam, not just change a label.
 const {s,end,P}=merge(x),files=s.u.slice(0,2);
 s.u[2].out=true;
 const nav=deployment({...P,height:()=>0,clear:()=>true,hit:()=>null},equipment);
 for(const u of files){
  u.path=[end];
  u.men=Array.from({length:15},(_,j)=>({hp:1,x:-2*Math.floor(j/3),z:u.i?-1:1}))
 }
 for(let frame=1;frame<=300;frame++){
  s.time=frame*.05;nav.pump(s);
  for(const u of files){
   const a=u.x,b=u.z;
   assert(nav.move(u,s.u,.05,1.8,[],()=>true));
   assert(Math.hypot(u.x-x,u.z)>7);
   for(const m of u.men){m.x+=u.x-a;m.z+=u.z-b;m.vx=20*(u.x-a);m.vz=20*(u.z-b)}
  }
 }
 for(const u of files)assert(u.x>x&&u.detours===1)
}
{
 const {s,end,tick,P}=merge();
 const [a,b,c]=s.u;c.manualOrder=true;P.segment=(_x,z,_X,Z)=>z>=-2&&Z>=-2;
 tick(1,0);assert.equal(a.path[0],end);
 tick(1.65,1);assert(a.path[0][1]>0);assert.equal(b.path[0],end);
 assert.equal(c.path[0],end);assert.equal(c.flowing,false)
}
{
 // The pooled cells must shed dead files and old team contributions.
 const {s,P}=merge(),u=s.u[0];
 const cost=footCost(s,u,P);assert(cost(18,0)>0);
 s.u[3].dead=true;s.u[4].t=1;s.time+=.5;
 assert.equal(footCost(s,u,P)(18,0),0);
 s.u[3].dead=false;s.u[3].t=1;s.time+=.5;
 assert(footCost(s,s.u[4],P)(18,0)>0);
 assert.equal(footCost(s,u,P)(18,0),0)
}
{
 // A rejected shortcut must not consume the only available search slot
 // again next tick. A moving team must still keep both actual endpoints.
 const {s,end,queued,P,nav}=merge();
 const u=s.u[0],lane={path:u.path,merge:{},cap:0,until:8};u.flowing=true;
 let budget=1,foot=0,grid=0;nav.local=()=>budget-->0;
 P.bounds=[-10,-60,120,60];
 P.footRoute=()=>{foot++;return [[60,0]]};
 P.route=()=>{grid++;return [[0,24],[42,24],[60,0]]};
 divert(P,nav,s,u,lane);
 assert.equal(grid,0);assert.equal(u.path[0],end);
 s.time+=.1;budget=1;divert(P,nav,s,u,lane);
 assert.equal(foot,1);assert.equal(grid,1);assert.equal(u.detours,1);
 assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),queued);
 assert(!u.flowing&&lane.cap===Infinity)
}
// A junction with two approaching files and dispersed tails from three
// more groups. The first interval should carry the file through the turn.
for(const wall of [false,true]){
 const a={...unit(0),k:2,yaw:Math.PI/2,path:[[60,0]],men:[],mode:'push',inFile:true};
 const b={...unit(1,18,-12),k:2,path:[[18,60]],men:[],mode:'push',inFile:true};
 const s={time:1,battle:{},tasks:[{autoSector:true},{autoSector:true}],u:[a,b]};
 for(let i=2;i<5;i++){
  const men=Array.from({length:5},(_,j)=>({hp:1,x:19+j,z:i-3}));
  s.u.push({...unit(i,22,i-3),k:2,men,people:5})
 }
 const P={segment:(x,z,X,Z,r)=>{
  // The gate-to-gate sightline is blocked in the second case.
  if(r===.32)return !wall||z!==0||Z!==-6;
  if(x<12&&z===0&&X===x&&Math.abs(Z)>1)return false;
  if(x===18&&z<0&&z===Z&&Math.abs(X-x)>1)return false;
  return true
 }};
 const flow=footFlow(P,{active:()=>null,local:()=>false});
 const tick=time=>{s.time=time;flow.update(s)};
 tick(1);
 assert(!flow.records.get(b).meter,'the nearer entrance has priority');
 if(wall){assert(flow.pace(a,1.8)>0,'cannot yield through walls');continue}
 assert.equal(flow.pace(a,1.8),0);
 tick(8);assert(flow.pace(a,1.8)>0);
 a.x=1.6;tick(10);assert(flow.pace(a,1.8)>0,'keep the turn beyond the displacement reset');
 s.u[2].dead=s.u[3].dead=true;
 tick(11);assert.equal(flow.pace(a,1.8),1.8,'release when the junction clears')
}
for(const committed of [true,false]){
 const {s,P,nav,end,queued}=merge(),u=s.u[0];
 const lane={path:u.path,merge:committed?{}:null};
 P.bounds=[-10,-60,120,60];
 P.route=()=>[[0,32],[46,32],[60,0]];
 divert(P,nav,s,u,lane);
 assert.equal(u.path[0]===end,committed,'only upstream groups should take a full-block detour');
 assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),queued)
}
for(const set of [(u)=>u.manualOrder=true,(u)=>u.stance='guard',(u,s)=>s.plans=[{}]]){
 const {s,P,end,nav}=merge(),u=s.u[0];
 set(u,s);P.bounds=[-10,-60,120,60];P.route=()=>assert.fail('override of an explicit order');
 divert(P,nav,s,u);assert.equal(u.path[0],end)
}
{
 const P={clear:()=>true,segment:()=>true,route:(x,z,a,b)=>[[a,b]]};
 const s={time:0,u:Array.from({length:12},(_,i)=>unit(i,i*12))},nav=deployment(P,equipment);
 nav.enqueue(s,s.u,0,100,'line');
 assert.equal(nav.pump(s).last,3);assert(!nav.local(s.u));
 s.time+=.05;assert.equal(nav.pump(s).last,2);
 s.time+=.05;assert.equal(nav.pump(s).last,2);assert(nav.local(s.u));assert(!nav.local(s.u));
 for(let i=0;i<8&&nav.stats(s).queued;i++){
  s.time+=.05;assert(nav.pump(s).last<=3)
 }
 assert.equal(nav.stats(s).completed,s.u.length)
}

// A temporary wall can split an otherwise connected objective. Retest a
// different post only for an automatic driver, retaining its assignment.
for(const scenario of ['edge','outer','sealed','manual']){
 const u=unit(0),goal={x:100,z:0},a={zone:0,autoSector:true};
 const s={time:1,battle:{},u:[u],rules:{radius:32},zones:[goal],tasks:[a]};
 const manual=scenario==='manual';u.manualOrder=manual;
 const min=scenario==='edge'?20:scenario==='sealed'?Infinity:35;
 const P={clear:()=>true,connected:()=>true,segment:()=>true,
  route:(x,z,X,Z)=>Math.hypot(X-100,Z)>=min?[[X,Z]]:null};
 const nav=deployment(P,equipment);
 for(let round=0;round<5;round++){
  nav.enqueue(s,[u],100,0,'auto',false,'push');
  for(let step=0;step<5&&u.pending;step++){
   s.time+=.05;
   const used=nav.pump(s).last;
   assert(used<=(manual?3:1))
  }
  assert(!u.pending);
  if(!u.routeFailed)break;
  const delay=manual?1.5:Math.min(12,1.5*2**round);
  assert(Math.abs(a.next-s.time-delay)<1e-6);
  s.time=a.next
 }
 if(scenario==='edge'||scenario==='outer'){
  assert.equal(a.retries,0);assert.equal(a.post.zone,0);
  const d=Math.hypot(a.post.x-goal.x,a.post.z-goal.z);
  assert(scenario==='edge'?d>=20&&d<32:d>35)
 }else assert(u.routeFailed&&!a.post&&!u.path.length)
}

// Real grid routing on a fixture. The only open loop starts behind the
// rear driver and rejoins the original street outside the local search.
function road(){
 const w=56,n=w*171,bytes=new ArrayBuffer(32+5*n);
 new Int32Array(bytes,0,8).set([0x57535048,1,-15,-60,40,110,n,0]);
 const track=new Uint8Array(bytes,32+3*n,n);
 for(let i=0;i<n;i++){
  const x=i%w-15,z=(i/w|0)-60;
  const cross=x>=0&&x<=15&&(Math.abs(z+12)<=4||Math.abs(z-54)<=5);
  if(Math.abs(x)<=1||Math.abs(x-15)<=2||cross)track[i]=255
 }
 new Uint8Array(bytes,32+4*n,n).set(track);
 return physics(bytes,null,{original:true})
}
function drive(saveAt=0){
 const P=road();
 let s={time:0,battle:true,u:[unit(0,0,10),unit(1,0,-15)]},nav=deployment(P,equipment);
 let u=s.u[1],peak=0,passed=false;
 u.manualOrder=true;
 nav.enqueue(s,[u],0,72,'auto',false,'move');nav.enqueue(s,[u],0,95,'auto',true,'push');
 for(let t=1;t<1200;t++){
  s.time=t*.05;nav.pump(s);if(!u.path.length)break;
  const {x,z}=u;
  assert(nav.move(u,s.u,.05,4.73,[],()=>true));
  assert(Math.hypot(x-u.x,z-u.z)<=.237&&P.segment(x,z,u.x,u.z,1.65));
  assert(Math.hypot(u.x,u.z-10)>7&&nav.stats(s).last<=3);
  if(!passed&&u.mode==='push'){assert.equal(z,72);passed=true}
  peak=Math.max(peak,u.x);
  if(t===saveAt){
   const copy=structuredClone({s,record:nav.routeState(s)});
   s=copy.s;u=s.u[1];nav=deployment(P,equipment);nav.restoreRoutes(s,copy.record)
  }
 }
 assert(peak>=13&&passed&&!u.routeFailed&&!u.pending&&!u.path.length);
 assert.equal(u.z,95);assert.equal(s.u[0].z,10);
 return {peak,time:s.time}
}
const trip=drive();assert.deepEqual(drive(160),trip);
function convoy(start,tailFirst){
 const P=road(),nav=deployment(P,equipment),s={time:0,battle:true,u:[unit(0,0,10)]};
 for(let j=0;j<4;j++)s.u.push({...unit(j+1,0,start-j*12),path:[[0,106-j*14]],mode:'push'});
 const order=tailFirst?s.u.slice().reverse():s.u;
 for(let t=1;t<=1000;t++){
  s.time=t*.05;nav.pump(s);
  for(const u of order)if(u.path.length){
   const {x,z}=u;
   assert(nav.move(u,s.u,.05,4.73,[],()=>true));
   assert(P.segment(x,z,u.x,u.z,1.65)&&Math.hypot(x-u.x,z-u.z)<=.237);
   for(const v of s.u)if(v!==u)assert(Math.hypot(u.x-v.x,u.z-v.z)>7.2)
  }
  assert(nav.stats(s).last<=3);
  if(s.u.every(u=>!u.path.length))break
 }
 assert.deepEqual(s.u.map(u=>u.z),[10,106,92,78,64]);
 return s.time
}
// Test both a junction still ahead of the column and one already behind
// its leader. The latter requires the second vehicle to make space.
for(const start of [-15,-2])for(const tail of [false,true])assert(convoy(start,tail)<43);
// A narrow road is clear down its centre, but a post catches a front
// corner. A standard 2.2 m sidestep would leave the road. The lead has
// to reverse a little, finish turning and let the queue follow.
function corner(side,saveAt=0){
 const clear=x=>Math.abs(x)<=2.15;
 const P={clear,segment:(x,z,X,Z)=>clear(x)&&clear(X),height:()=>0,hit:()=>null};
 const hull=(x,z,yaw,m)=>{
  const dx=-side*1.35-x,dz=2.94-z;
  return Math.abs(dx*Math.sin(yaw)+dz*Math.cos(yaw))>m.length*.46||
   Math.abs(dx*Math.cos(yaw)-dz*Math.sin(yaw))>m.r*.82
 };
 const ends=[80,67,54,41];
 let nav=deployment(P,equipment),back=0;
 let s={time:0,battle:true,u:ends.map((z,i)=>({...unit(i,0,-10.5*i),mode:'push',path:[[0,z]]}))};
 for(let frame=1;frame<=900;frame++){
  s.time=frame*.05;nav.pump(s);
  for(const u of s.u)if(u.path.length){
   const {x,z}=u;
   assert(nav.move(u,s.u,.05,4.73,[],hull));
   assert(Math.hypot(x-u.x,z-u.z)<=.237&&clear(u.x)&&hull(u.x,u.z,u.yaw,equipment[1]));
   for(const v of s.u)if(v!==u)assert(Math.hypot(u.x-v.x,u.z-v.z)>7.2);
   if(!u.i)back=Math.min(back,u.z)
  }
  assert(nav.stats(s).last<=3);
  if(frame===saveAt){
   const copy=structuredClone({s,record:nav.routeState(s)});
   s=copy.s;nav=deployment(P,equipment);nav.restoreRoutes(s,copy.record)
  }
  if(s.u.every(u=>!u.path.length))break
 }
 assert(back<0);assert.deepEqual(s.u.map(u=>u.z),ends);
 return s.time
}
const clearance=corner(1);
assert.equal(corner(-1),clearance);assert.equal(corner(1,4),clearance);
for(const distance of [5,72]){
 // A hit missed by the grid used to grow the waypoint list indefinitely.
 const P={segment:()=>true,clear:()=>true,hit:()=>true,height:()=>0};
 const u={...unit(0),k:2,path:[[0,distance]],mode:'move'},s={time:0,u:[u]};
 const nav=deployment(P,equipment);
 for(let i=0;i<100&&u.path.length;i++){
  s.time+=.05;nav.pump(s);nav.move(u,s.u,.05,1.8,[],()=>true);
  assert(u.path.length<=2&&u.z===0&&u.x===0)
 }
 assert(u.routeFailed,'return the blocked order to normal route recovery')
}

// A post catches the nose when the centre grid sends a long hull around
// two square corners one cell apart. Check both sides and all headings.
for(const side of [1,-1])for(let quarter=0;quarter<4;quarter++){
 const yaw=quarter*Math.PI/2,c=Math.round(Math.cos(yaw)),s=Math.round(Math.sin(yaw));
 const point=(x,z)=>[c*x+s*z,c*z-s*x];
 const post=point(-side*1.2,2.8),goal=point(side*2,17),next=point(side*2,32);
 const hull=(x,z,a,m)=>{
  const dx=post[0]-x,dz=post[1]-z;
  return Math.abs(dx*Math.sin(a)+dz*Math.cos(a))>m.length*.46||
   Math.abs(dx*Math.cos(a)-dz*Math.sin(a))>m.r*.82
 };
 const P={height:()=>0,segment:()=>true,clear:()=>true,hit:()=>null};
 const nav=deployment(P,equipment),u={...unit(0,...point(0,-7)),yaw,mode:'move',
  path:[point(0,0),point(side,0),point(side*2,0),goal,next]};
 const game={time:0,u:[u]},record=nav.routeState(game);
 record.units.push([u,[{mode:'move',end:goal},{mode:'push',end:next}]]);
 nav.restoreRoutes(game,record);
 let passed=false;
 for(let t=0;t<300&&u.path.length;t++){
  game.time=t*.05;nav.pump(game);
  const {x,z,yaw:a}=u;
  assert(nav.move(u,game.u,.05,5,[],hull));
  if(t===0)assert.deepEqual(u.path.slice(-2),[goal,next]);
  if(u.x===goal[0]&&u.z===goal[1])passed=true;
  if(u.mode==='push')assert(passed);
  assert(Math.hypot(u.x-x,u.z-z)<=.251&&Math.abs(u.yaw-a)<=.07751);
  for(let i=1;i<=8;i++)assert(hull(x+(u.x-x)*i/8,z+(u.z-z)*i/8,a+(u.yaw-a)*i/8,equipment[1]))
 }
 assert(passed&&!u.path.length&&u.x===next[0]&&u.z===next[1])
}
{
 // Neither a deferred search nor a completely closed turn may erase a
 // queued waypoint, move a vehicle or spend the same budget every tick.
 const {recoverTurn,easeBend}=require('./vehicleTurnout.js');
 const end=[2,15],path=[[0,1],[2,1],end,[2,24]],u={...unit(0),path};
 let calls=0;
 const P={segment:()=>false},nav={local:()=>{calls++;return true}};
 const blocked=()=>false,h={};
 easeBend(P,nav,u,[u],equipment[1],blocked,[],path[1],{history:h,now:0});
 assert.equal(calls,0);
 for(let i=0;i<60;i++){
  const answer=recoverTurn(P,nav,u,[u],equipment[1],blocked,[],end,{history:h,now:i*.05});
  assert(answer!==true);
  assert.equal(u.path[2],end)
 }
 assert(calls>0&&calls<16);assert.equal(u.x,0);assert.equal(u.z,0);
 // A new order can be accepted after the old failed search.
 const road={segment:()=>true},pending={history:{},now:4};
 const tryTurn=budget=>recoverTurn(road,{local:()=>budget},u,[u],equipment[1],()=>true,[],end,pending);
 assert.equal(tryTurn(false),null);assert.equal(u.path[2],end);
 assert(tryTurn(true));assert.equal(u.path.at(-2),end);
 assert(u.path[0][1]<0&&u.x===0&&u.z===0)
}
{
 // The last metre can require a different heading. Keep the exact endpoint
 // and do not advance the next shift-queued order before reaching it.
 const {recoverTurn}=require('./vehicleTurnout.js');
 const end=[0,1],next=[0,8],u={...unit(0),yaw:.28,path:[end,next]};
 const post=(x,z,a)=>z<-.2||z>.2||a>.24||Math.abs(x)>.04;
 const P={segment:()=>true},nav={local:()=>true};
 assert(recoverTurn(P,nav,u,[u],equipment[1],post,[],end,{history:{},now:1}));
 assert.equal(u.path[1],end);assert.equal(u.path[2],next);
 assert(u.path[0][1]<0&&u.x===0&&u.z===0)
}

{
 // A firing driver only gets a short rolling window. A parked chain must
 // permit the lead to leave while that window is still open.
 const {vehicleFlow}=require('./vehicleFlow.js');
 const front={...unit(0),mode:'push',path:[[0,80]],engage:2,lock:-1,hp:100,maxHp:100,sup:0};
 const rear={...unit(1,0,-10.4),mode:'push',path:[[0,80]],engage:2,lock:-1,hp:100,maxHp:100,sup:0};
 const e={...unit(2,0,75),t:1},s={time:1,battle:true,u:[front,rear,e],tasks:[{autoSector:true},{autoSector:true}]};
 const F=vehicleFlow({segment:()=>true},{active:()=>null},equipment);
 F.memory.set(rear.path,{go:9,by:-1});
 F.update(s);s.time=4;F.update(s);
 assert.equal(F.clearLane(s,front,e),false);
 s.time+=.05;F.update(s);assert(F.clearLane(s,front,e));
 front.manualOrder=true;assert(!F.clearLane(s,front,e));
 front.manualOrder=false;front.sup=60;assert(!F.clearLane(s,front,e))
}
for(const manual of [false,true]){
 const P=road(),route=P.route,searches=[];
 const behind={...unit(0,0,-10.4),mode:'push',path:[[0,85]],manualOrder:manual,lock:-1};
 const target=behind.path[0];
 const s={time:0,battle:true,u:[behind,{...unit(1),engage:4,path:[[0,67]]},{...unit(2,0,24),engage:4,path:[[0,66]]},{...unit(3,0,36),t:1,hidden:true}],tasks:[{autoSector:true}]};
 const index=(x,z)=>x+15+(z+60)*56;
 P.route=(x,z,X,Z,r,o)=>{
  if(o?.localOnly){
   assert(!manual&&o.localBudget<=3200);
   assert(o.blocked.has(index(0,0))&&o.blocked.has(index(0,24)));
   assert(!o.blocked.has(index(0,36)));searches.push(s.time)
  }
  return route(x,z,X,Z,r,o)
 };
 const nav=deployment(P,equipment);
 let peak=0;
 for(let i=0;i<(manual?85:620)&&behind.path.length;i++){
  s.time=i*.05;nav.pump(s);
  assert(nav.move(behind,s.u,.05,5,[],()=>true));
  peak=Math.max(peak,behind.x);
  if(behind.path.length)assert.equal(behind.path.at(-1),target);
  assert(nav.stats(s).last<=3&&P.clear(behind.x,behind.z,1.65))
 }
 if(manual)assert.equal(searches.length,0);
 else assert(searches.length===1&&peak>=13&&behind.z===85)
}

for(const block of ['none','rear','manual']){
 const P={clear:x=>Math.abs(x)<.2,segment:(x,z,X)=>Math.abs(x)<.2&&Math.abs(X)<.2,hit:()=>null,height:()=>0};
 const a={...unit(0),mode:'push',lock:-1,path:[[0,30]]};
 const b={...unit(1,0,7),mode:'push',lock:-1,yaw:Math.PI,path:[[0,-12]],manualOrder:block==='manual'};
 const nav=deployment(P,equipment),s={time:0,battle:true,u:[a,b],tasks:[{autoSector:true},{autoSector:true}]};
 if(block==='rear')s.u.push(unit(2,0,13.7));
 nav.pump(s);s.time=1.5;nav.pump(s);
 for(const v of [a,b])assert(nav.move(v,s.u,.05,5,[],()=>true));
 assert.deepEqual(a.path,[[0,30]]);assert.deepEqual(b.path.at(-1),[0,-12]);
 assert.equal(b.path.length,block==='none'?2:1);
 if(block==='none')assert(b.path[0][1]>b.z)
}
{
 const {rejoin}=require('./vehicleTurnout.js');
 const u={...unit(0),path:[[2,0],[3,4],[0,10],[0,14]]};
 const end=u.path[2],next=u.path[3],P={segment:()=>true},nav={local:()=>true};
 const tryJoin=(others,hull)=>rejoin(P,nav,u,others,equipment[1],hull,[],end,{go:8},equipment);
 assert(!tryJoin([unit(1,0,5)],()=>true));assert(!tryJoin([],()=>false));
 assert.equal(u.path.length,4);assert(tryJoin([],()=>true));
 assert.equal(u.path[0],end);assert.equal(u.path[1],next)
}

{
 // Two stopped vehicles can alternate as the nearest obstruction at a
 // junction. A failed route must not run again on every forecast.
 const P=road(),u={...unit(0,0,-14),path:[[0,85]],mode:'move'};
 const s={time:0,u:[u,unit(1),unit(2,0,2)]},nav=deployment(P,equipment);
 let calls=0;
 P.route=()=>{calls++;return null};
 for(let i=0;i<61;i++){
  s.u[1].out=!!(i%2);s.time=i*.05;nav.pump(s);
  assert(nav.move(u,s.u,.05,0,[],()=>true))
 }
 assert.equal(calls,2)
}

for(const packed of [false,true]){
 // Split before joining a long queue, not for a single passing contact.
 const P=road(),u={...unit(0,0,-16),path:[[0,85]],mode:'push',lock:-1};
 const s={time:1,u:[u,{...unit(1),engage:9}],tasks:[{autoSector:true}],battle:true};
 if(packed)s.u.push({...unit(2,0,16),engage:9});
 const nav=deployment(P,equipment);
 let calls=0;
 P.route=(x,z,X,Z,r,o)=>{if(o?.localOnly)calls++;return null};
 nav.pump(s);assert(nav.move(u,s.u,.05,4,[],()=>true));
 assert.equal(calls,packed?1:0)
}
console.log('PASS split shoulders, queued orders, retry budget, wall, loop, swept corners and save',{trip,clearance});

// A surviving infantryman stands in the only open column between a
// wall and the exact face of a fieldwork. The conservative half-cell
// margin hides the first four cells from the grid, in both directions.
{
 const {layered,shape}=require('./earthworks.js');
 const w=15,n=w*21,key=(x,z)=>x+7+(z+4)*w;
 function aisle(closed=false,vehicle=false){
  const bytes=new ArrayBuffer(32+5*n);
  new Int32Array(bytes,0,8).set([0x57535048,1,-7,-4,7,16,n,0]);
  const track=new Uint8Array(bytes,32+3*n,n);
  for(let z=0;z<=16;z++)if(!closed||z!==2)track[key(0,z)]=255;
  new Uint8Array(bytes,32+4*n,n).set(track);
  const P=layered(physics(bytes,null,{original:true}));
  P.use({sites:[{...shape('sand',vehicle?2:1,0,1),y:0,built:true,hp:90}]});
  return P
 }
 const p=[-.18,.2],q=[0,12.25],P=aisle();
 for(const [from,to] of [[p,q],[q,p]]){
  const path=P.route(...from,...to,.4);
  assert(path?.some(([x,z])=>x===0&&z===4),'connect to the first reachable cell beyond the margin');
  assert.deepEqual(path.at(-1),to,'retain the precise requested endpoint');
  let a=from;
  for(const b of path){assert(P.segment(...a,...b,.4));a=b}
 }
 assert.equal(aisle(true).route(...p,...q,.4),null,'a free cell across a wall is not an exit');
 assert.equal(P.route(...p,...q,.4,{blocked:new Set([key(0,3)])}),null,'respect the caller mask');
 const car=aisle(false,true);
 assert(car.clear(...p,1.4)&&car.segment(...p,...q,1.4));
 assert.equal(car.route(...p,...q,1.4),null,'never widen vehicle access')
}
console.log('PASS fieldwork entry, exit, solid wall and route masks');

{
 const {layered,shape}=require('./earthworks.js');
 const direct=[24,11],last=[62,9],route=[direct,last];
 const world={height:()=>0,bounds:[-20,-20,75,30],hit:()=>null,clear:()=>true,segment:()=>true,footRoute:()=>route,
  route:()=>assert.fail('walking round a barrier must not trigger another grid search')};
 const P=layered(world);
 P.use({sites:[{...shape('sand',6,3),y:0,built:true,hp:90}]});
 assert.equal(P.footRoute(0,0,...last,.4),null,'a player order cannot be shortened');
 assert.equal(P.footRoute(0,0,...last,.4,{partial:true,blocked:new Set()}),null);
 const path=P.footRoute(0,0,...last,.4,{partial:true});
 assert(path?.length>=2);assert(path.some(p=>p[0]===direct[0]&&p[1]===direct[1]));
 let from=[0,0];
 for(const p of path){assert(P.segment(...from,...p,.4));from=p}
 world.hit=()=>({x:0,y:0,z:0});
 assert.equal(P.footRoute(0,0,...last,.4,{partial:true}),null,'solid walls close both shoulders');
 console.log('PASS returning walker, wall, extra mask and exact orders')
}

// Only automatic files sharing a connected approach with a crowd
// should open their spacing. Ignore people behind walls.
{
 const {escapeLanes}=require('./footTraffic.js');
 function exit(n,manualOrder=false,wall=false){
  const m={hp:1,warn:7,x:0,z:0,tx:6,tz:0,avoid:{x:6,z:0}};
  const men=[m,...Array.from({length:n},(_,j)=>({hp:1,x:2+j%4,z:1+Math.floor(j/4)}))];
  const u={i:0,t:0,x:0,z:0,manualOrder,men};
  const b={id:7,kind:'he',x:-6,z:0,radius:12,t:1,at:1};
  const s={u:[u],time:2,tasks:[{autoSector:true}],wg:{barrages:[b]}};
  const P={segment:()=>!wall};
  escapeLanes(P,s);
  assert(m.tx===m.avoid.x&&m.tz===m.avoid.z);
  return !!m.avoid.spread
 }
 assert(exit(8));assert(!exit(7));assert(!exit(8,false,true));assert(!exit(8,true))
}

// A freshly built wall closes the short road. The parallel return lane
// lies three graph tiles away, reachable only by backing out first.
{
 const {layered,shape}=require('./earthworks.js');
 const w=160,h=64,n=w*h,bytes=new ArrayBuffer(32+5*n);
 new Int32Array(bytes,0,8).set([0x57535048,2,0,0,w-1,h-1,n,0]);
 const track=new Uint8Array(bytes,32+3*n,n);
 for(let z=7;z<=57;z++)for(let x=17;x<=151;x++)
  if(z<=9||x<=43&&(x<=19||x>=41||z>=55))track[x+z*w]=250;
 const P=layered(physics(bytes,null,{original:true}));
 const from=[24,8],to=[150,8],r=1.65;
 const wall={...shape('sand',28,8,1),built:true,y:0,hp:90};
 P.use({sites:[wall]});
 assert(!P.segment(...from,...to,r));
 const path=P.route(...from,...to,r);
 assert(path&&path[0][0]<from[0]&&path.some(p=>p[1]>=55),'back out to the alternate road');
 assert.deepEqual(path.at(-1),to,'detour must preserve the exact destination');
 let last=from;
 for(const p of path){assert(P.segment(...last,...p,r));last=p}
 const blocked=new Set([17,18,19].map(x=>x+32*w));
 assert.equal(P.route(...from,...to,r,{blocked}),null,'sealed alternative stays closed');
 // The wall can be farther away after the vehicle backs up.
 P.use({sites:[{...wall,x:35}]});
 assert.deepEqual(P.route(...from,...to,r)?.at(-1),to,'backing up preserves the detour');
 P.use({sites:[]});
 assert(P.segment(...from,...to,r));

 // A distant sealed road in open terrain should keep the two-ring cap.
 track.fill(250);
 const open=physics(bytes,null,{original:true});
 let farthest=0;
 const screen={has(i){
  farthest=Math.max(farthest,Math.floor(i/w));return i%w===120
 }};
 assert.equal(open.route(...from,...to,r,{blocked:screen}),null);
 assert(farthest<55,'avoid an expensive third ring for a distant closure');
}
console.log('PASS vehicle detour at new fieldworks, target and sealed exit');

// A firing driver blocks the lane, while repeated automatic assignments
// replace the rear driver's route faster than any per-route retry.
// The only escape starts at a junction behind the waiting vehicle.
function repeatedAssault(save=false){
 const w=161,n=w*191,bytes=new ArrayBuffer(32+5*n);
 new Int32Array(bytes,0,8).set([0x57535048,1,-80,-65,80,125,n,0]);
 const track=new Uint8Array(bytes,32+3*n,n);
 for(let i=0;i<n;i++){
  const x=i%w-80,z=(i/w|0)-65;
  if(Math.abs(x)<=2||z< -14||z>26||Math.abs(x-36)<4)track[i]=255
 }
 new Uint8Array(bytes,32+4*n,n).set(track);
 const P=physics(bytes,null,{original:true});
 let end=[0,82],next=[0,108],driver={...unit(0,0,-10.4),path:[end,next],mode:'push',lock:-1};
 const front={...unit(1),engage:2,mode:'push',lock:-1,path:[[0,68]]};
 let s={time:0,battle:true,u:[driver,front,{...unit(2,0,21),t:1,hidden:true}],
  tasks:[{autoSector:true,zone:0},{autoSector:true,zone:0}]};
 let nav=deployment(P,equipment),saved=false,passed=false,peak=0,work=0;
 const record=nav.routeState(s);
 record.units.push([driver,[{mode:'push',end},{mode:'move',end:next}]]);
 nav.restoreRoutes(s,record);
 for(let i=1;i<=1600;i++){
  s.time=i*.05;
  if(i<550&&i%30===0)driver.path=[end,next];
  if(i===250){driver.path=[];driver.pending=true}
  if(i===254){driver.path=[end,next];driver.pending=false}
  nav.pump(s);
  if(!driver.path.length){assert(driver.pending);continue}
  const {x,z,yaw}=driver;
  assert(nav.move(driver,s.u,.05,5,[],()=>true));
  assert(nav.stats(s).last<=3&&Math.hypot(driver.x-x,driver.z-z)<=.251);
  assert(Math.abs(driver.yaw-yaw)<=.07751&&P.segment(x,z,driver.x,driver.z,1.65));
  assert(Math.hypot(driver.x,driver.z)>6.5);
  if(s.time<28)assert(Math.abs(driver.x)<.01&&Math.abs(driver.z+10.4)<.01);
  if(driver.mode==='move')assert(passed,'the active order must finish before the next one');
  if(driver.x===end[0]&&driver.z===end[1])passed=true;
  if(!passed)assert.equal(driver.path.at(-2),end);
  peak=Math.max(peak,driver.x);
  if(!driver.path.length)break;
  assert.equal(driver.path.at(-1),next);
  const state=nav.routeState(s),q=state.vehicleQueues.find(([v])=>v===driver)?.[1];
  if(q?.search){
   assert(q.search.read<=220*(++work));
   if(save&&!saved){
    const copy=structuredClone({s,state,end,next});saved=true;
    s=copy.s;end=copy.end;next=copy.next;driver=s.u[0];
    nav=deployment(P,equipment);nav.restoreRoutes(s,copy.state)
   }
  }
 }
 assert(work>1&&work<=51&&passed&&peak>=32&&driver.z===108&&s.u[1].z===0);
 if(save)assert(saved);
 return [s.time,peak,work]
}
assert.deepEqual(repeatedAssault(true),repeatedAssault());

{
 const {watchQueue,relieveQueue}=require('./vehicleQueue.js');
 const end=[0,90],later=[0,120],u={...unit(0,0,-10.4),mode:'push',lock:-1,path:[end,later]};
 const other={...unit(1),engage:2},all=[u,other],task={autoSector:true,zone:1};
 const s={time:0,battle:true,u:all,tasks:[task]},queues=new WeakMap();
 const row={u,other,m:equipment[1],kind:'follow',cap:0,history:{}};
 const frames=new WeakMap([[other,{u:other}]]),nav={active:()=>({end}),local:()=>true};
 function sample(t){
  const a={...row,now:t};s.time=t;watchQueue(s,a,queues);
  return a
 }
 for(let t=0;t<=27;t++)assert(!sample(t).queue);
 const closed=sample(28);
 assert(closed.queue);
 const P={bounds:[-90,-60,90,140],route:()=>null,segment:()=>false};
 assert(!relieveQueue(P,nav,closed,frames,all,equipment,()=>true,[]));
 assert.deepEqual(u.path,[end,later]);
 assert(!sample(29).queue);
 task.zone=2;sample(30);assert.equal(queues.get(u).since,30);
 other.entryAt=31;sample(31);assert.equal(queues.get(u).since,31);
 other.x+=3;sample(32);assert.equal(queues.get(u).since,32);
 u.x+=3;sample(33);assert.equal(queues.get(u).since,33);
 u.manualOrder=true;sample(34);assert(!queues.has(u));
 u.manualOrder=false;u.mode='return';sample(35);assert(!queues.has(u));
 u.mode='push';sample(36);sample(39);assert.equal(queues.get(u).since,39);
 u.engage=2;sample(40);assert(!queues.has(u));
 u.engage=-1;u.lock=2;sample(41);assert(!queues.has(u));
 u.lock=-1;u.lostLinkAt=41;sample(42);assert(!queues.has(u));
 delete u.lostLinkAt;u.stance='guard';sample(43);assert(!queues.has(u));
 u.stance='assault';s.plans=[{}];sample(44);assert(!queues.has(u));
 assert.equal(u.path[0],end);assert.equal(u.path[1],later)
}
console.log('PASS persistent vehicle queue, save during search, exact orders and closed exits');

// A local exit can pass a line of firing vehicles before the regular
// detour sends the driver back toward an occupied cross street.
{
 const {watchQueue,relieveQueue}=require('./vehicleQueue.js');
 function junction({moving=false,hidden=false,opponent=false,manual=false,wall=false,blocked=false}={}){
  const goal=[0,86],queued=[0,115];
  const u={...unit(0,0,-10.4),mode:'push',lock:-1,manualOrder:manual,path:[goal,queued]};
  const front={...unit(1),engage:3},side={...unit(2,0,10),engage:3,t:opponent?1:0,v:moving?1:0,hidden};
  const flank=[-1,1].map((x,i)=>({...unit(4+i,14*x,.5),engage:3}));
  const s={u:[u,front,side,...flank],time:0,battle:true,tasks:[{autoSector:true,zone:0}]};
  const queues=new WeakMap(),frames=new WeakMap([[front,{u:front}]]);
  const P={bounds:[-50,-50,50,100],route:()=>null,segment:(x,z,X,Z)=>
    Math.max(Math.abs(x),Math.abs(X))<=14&&Math.min(z,Z)>=-12&&(!wall||Math.max(z,Z)<10)};
  let calls=0;
  const nav={active:()=>({end:goal}),local:()=>{calls++;return !blocked}};
  for(let i=0;i<=136&&u.path[0]===goal;i++){
   s.time=i*.05;
   const a={u,other:front,m:equipment[1],kind:'follow',cap:0,history:{},now:s.time};
   watchQueue(s,a,queues);
   if(a.queue)relieveQueue(P,nav,a,frames,s.u,equipment,()=>true,[]);
   if(s.time<5)assert.equal(calls,0);
   assert.equal(u.path.at(-2),goal);assert.equal(u.path.at(-1),queued)
  }
  if(moving||hidden||opponent||manual)assert.equal(calls,0);
  assert.equal(u.x,0);assert.equal(u.z,-10.4);
  return u.path[0]!==goal
 }
 assert(junction());
 for(const key of ['moving','hidden','opponent','manual','wall','blocked'])assert(!junction({[key]:true}))
}
console.log('PASS nearby firing column, local bypass, hidden vehicles, queue and deferred budget');

// A long bypass can aim straight back at the next vehicle in the file.
// Use friendly movement only. Leave short reverse and clear roads legal.
{
 const {turnsIntoColumn}=require('./vehicleQueue.js');
 const P={segment:()=>true};
 const u={...unit(0),mode:'push'},other={...unit(1,1,-26),v:4.2};
 const test=(v,first=[0,-22],map=P)=>turnsIntoColumn(map,u,[u,v],equipment,first);
 assert(test(other));
 assert(!test(other,[0,-5]));
 assert(!test(other,[0,22]));
 assert(!test(other,[0,-22],{segment:()=>false}));
 for(const patch of [{t:1},{hidden:true},{out:true},{dead:1},{k:2},{x:12},{z:-80},{v:0},{yaw:Math.PI}]){
  assert(!test({...other,...patch}))
 }
}
console.log('PASS projected friendly traffic, short reverse and clear roads');
