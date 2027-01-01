// SPDX-License-Identifier: MIT
// A side road around a firing queue has to be drivable from entry to
// rejoin. A follower can share a moving leader's route, not its space.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {trackRoute,routeRecord}=require('./routeTransaction.js');
const {vehicleFlow}=require('./vehicleFlow.js');
const {passColumn}=require('./vehicleTurnout.js');
const {turnsIntoColumn}=require('./vehicleQueue.js');
const equipment=[{r:1.15,length:4.4,v:9.6},{r:1.65,length:6.3,v:7.4}];
const blocked=()=>0,clear=()=>true;
function scene(t=0,mirror=1){
 const sign=x=>x*mirror,pt=(x,z)=>[sign(x),z],angle=sign(Math.PI/2);
 const initial=[[0,0],[8.1,0],[14,2.6],[66,2]];
 const u=initial.map(([x,z],i)=>({i,k:0,t,x:sign(x),z,v:0,yaw:angle,mode:'push',sup:0,
  lock:-1,contact:-1,engage:i>0?7:-1,path:i?[]:[pt(20,0),pt(80,0),pt(220,0)],wait:0}));
 const zone={x:sign(220),z:0};
 const tasks=u.map(()=>({kind:'zone',autoSector:true,zone:0,post:{zone:0,...zone}}));
 const s={u,time:1,battle:true,tasks,zones:[zone],rules:{radius:32},terrainEpoch:2,sight:[[],[]]};
 s.sight[t][7]=1;
 const P={bounds:[-255,-255,255,255],clear,segment:clear};
 let slots=0;
 const nav={active:()=>null,local(list,wide){assert.equal(wide,true);slots++;return true}};
 const flow=vehicleFlow(P,nav,equipment);
 const car=u[0],goal=car.path.at(-1),original=car.path.slice();
 for (const v of u){
  const r=trackRoute(v,1,v.path.at(-1));r.task=tasks[v.i];r.zone=0
 }
 flow.update(s);s.time=6.6;flow.update(s);
 let a=flow.frames.get(car);
 assert.equal(a.side,original[0]);
 const attempt=(hull=clear,overlap=blocked)=>{
  const enemy={t:1-t,k:0,get x(){throw Error('Read opponent position')}};
  const others=structuredClone(u.slice(1)),before=slots;
  const ok=passColumn(P,nav,a,[...u,enemy],equipment,goal,hull,[],overlap,turnsIntoColumn);
  assert(slots-before<=1);
  assert.deepEqual(u.slice(1),others);assert.equal(car.path.at(-1),goal);
  if(!ok||a.history.sideSearch){assert.deepEqual(car.path,original);assert(!routeRecord(car).change)}
  return ok
 };
 return {u,car,s,a,P,nav,goal,pt,attempt,slots:()=>slots,flow}
}
const trip=(pt,X,Z)=>[pt(0,-8),pt(40,-8),pt(90,-8),pt(120,-8),[X,Z]];
for(const t of [0,1])for(const mirror of [-1,1]){
 const q=scene(t,mirror),{P,car,a,pt,attempt,s,goal}=q;
 let first=true;
 P.route=(x,z,X,Z,r,{cursor16:c,blocked,localOnly})=>{
  assert(localOnly);assert(blocked instanceof Set);
  c.pending=false;
  if(first){first=false;assert.equal(Math.abs(X),72);c.remaining=15360;return [pt(40,110),[X,Z]]}
  assert.equal(c.remaining,12288);assert(Math.abs(X)>144&&Math.abs(X)<160);
  return trip(pt,X,Z)
 };
 assert(attempt());
 const f=a.history.sideSearch;
 assert(f.extended&&f.cursor.pending);assert.equal(q.slots(),1);
 const copy=deserialize(serialize({car,task:s.tasks[0],goal,search:f}));
 assert.equal(copy.search.first,copy.car.path[0]);assert.equal(copy.search.end,copy.goal);
 assert.equal(copy.search.task,copy.task);assert.equal(copy.search.post,copy.task.post);
 s.time+=.05;a.now=s.time;
 assert(attempt());assert(!a.history.sideSearch);
 assert.equal(q.slots(),2);assert.equal(routeRecord(car).change.reason,'branch');
 assert.equal(car.path.at(-1),goal)
}
for(const hit of ['spent','again','manual','map','pose','post','order','lost']){
 const q=scene(),{P,car,a,s,flow,attempt}=q;
 P.route=(x,z,X,Z,r,{cursor16:c})=>{c.pending=false;if(hit==='spent')c.remaining=3072;return [[-150,40],[X,Z]]};
 if(hit==='spent'){assert(!attempt());assert(!a.history.sideSearch);continue}
 assert(attempt());assert(a.history.sideSearch);
 if(hit==='again'){a.now+=.05;assert(!attempt());assert(!a.history.sideSearch);continue}
 if(hit==='manual')car.manualOrder=true;
 if(hit==='map')s.terrainEpoch++;
 if(hit==='pose')car.x+=.01;
 if(hit==='post')s.tasks[0].post={...s.tasks[0].post};
 if(hit==='order')car.path[0]=car.path[0].slice();
 if(hit==='lost')s.sight[car.t][7]=0;
 s.time+=.05;flow.update(s);assert(!a.history.sideSearch);assert(!routeRecord(car).change)
}
// A route which starts by driving back down the queue cannot be
// accepted. It may spend the remaining slices on a nearer rejoin once.
for(const t of [0,1])for(const mirror of [-1,1])for(const hit of ['free','terrain','friend','again','spent']){
 const q=scene(t,mirror),{P,car,a,pt,attempt,s,goal}=q;
 let calls=0,firstMask;
 P.route=(x,z,X,Z,r,{cursor16:c,blocked,localOnly})=>{
  assert(localOnly);assert(blocked instanceof Set);c.pending=false;
  if(!calls++){
   firstMask=blocked;assert.equal(Math.abs(X),72);c.remaining=hit==='spent'?3072:15360;
   return [pt(-12,-8),pt(48,-98),[X,Z]]
  }
  assert.equal(c.remaining,12288);assert.equal(Math.abs(X),72-3*equipment[car.k].length);
  assert.notEqual(firstMask,blocked);assert(blocked.size>=firstMask.size);
  return hit==='again'?[pt(-12,-8),pt(48,-98),[X,Z]]:[pt(0,-8),pt(36,-8),[X,Z]]
 };
 if(hit==='spent'){assert(!attempt());assert.equal(calls,1);continue}
 assert(attempt());assert(a.history.sideSearch?.cursor.pending);assert.equal(calls,1);
 s.time+=.05;a.now=s.time;
 const hull=(x,z)=>hit!=='terrain'||Math.abs(x)<24;
 const overlap=(x,z)=>hit==='friend'&&Math.abs(x)>20?1:0;
 assert.equal(attempt(hull,overlap),hit==='free');
 assert.equal(calls,2);assert(!a.history.sideSearch);assert.equal(car.path.at(-1),goal);
 assert(!a.history.branchOpen)
}

// An ineffective branch cannot fuel repeated local repairs. A paid
// retry with a new trial may search again while the old audit stays false.
for(const flag of ['ready','unpaid','waiting','used','old','active','manual','locked','combat','other']){
 const {s,flow,car}=scene();
 const r=routeRecord(car);
 r.change={reason:flag==='other'?'bend':'branch',at:2,x:0,z:0,effective:false};
 r.recovery={retry:4,attempts:0};
 if(flag==='unpaid')delete r.recovery.retry;
 if(flag==='waiting')r.recovery.retry=12;
 if(flag==='used')r.recovery.attempts=1;
 if(flag==='old')r.recovery.retry=1;
 if(flag==='active')r.recovery.until=9;
 if(flag==='manual')car.manualOrder=true;
 if(flag==='locked')car.lock=1;
 if(flag==='combat')car.engage=7;
 s.time+=.05;flow.update(s);
 assert.equal(!!flow.frames.get(car).side,flag==='ready',flag);
 assert.equal(r.change.effective,false)
}

// Only a moving friendly already cleared onto the same two legs can
// be followed. A predicted conflict near the entrance always rejects.
for(const flag of ['advance','stationary','short','turn','cross','reverse','contact','manual','queued','different','other','stale','expired','combat']){
 const q=scene(),{u,car,a,s,P,attempt,goal}=q;
 const friend=u[3],p=[60,-8],next=[68,-8];
 Object.assign(friend,{x:flag==='short'?24:52,z:-8,v:4,engage:-1,path:[p,next,[205,-8]]});
 const r=trackRoute(friend,s.time,friend.path.at(-1));
 r.zone=0;r.task=s.tasks[friend.i];r.change={reason:'branch',effective:true,at:s.time-9,x:4,z:1};
 if(flag==='stationary')friend.v=0;
 if(flag==='turn')friend.yaw=0;
 if(flag==='reverse')friend.yaw=-Math.PI/2;
 if(flag==='cross')friend.path[1]=[68,-12];
 if(flag==='contact')friend.contact=7;
 if(flag==='manual')friend.manualOrder=true;
 if(flag==='queued')friend.path.push([230,0]);
 if(flag==='different')r.task.zone=1;
 if(flag==='other')r.change.reason='detour';
 if(flag==='stale')r.change.effective=false;
 if(flag==='expired')r.change.at=s.time-21;
 if(flag==='combat')friend.engage=7;
 P.route=(x,z,X,Z)=>[[0,-8],p.slice(),next.slice(),[X,Z]];
 const overlap=(x,z,y,m,w)=>w===friend&&Math.hypot(x-w.x,z-w.z)<1?1:0;
 assert.equal(attempt(clear,overlap),flag==='advance',flag);
 assert.equal(car.path.at(-1),goal)
}
// A distant wall can be approached from a nearer rejoin. This is a hint
// for a fresh search only. A changed map, post or origin drops that hint.
for(const flag of ['same','post','map','angle','moved','order']){
 const q=scene(),{a,P,car,s,attempt}=q;
 const reaches=[];
 P.route=(x,z,X,Z)=>{reaches.push(X);return [[0,-8],[30,-8],[X,Z]]};
 assert(!attempt((x,z)=>x<64));
 assert(a.history.blockedExit);
 if(flag==='map')a.epoch++;
 if(flag==='post')s.tasks[0].post={...s.tasks[0].post};
 if(flag==='angle')car.yaw+=.2;
 if(flag==='moved')car.x+=1;
 if(flag==='order')car.path[0]=car.path[0].slice();
 s.time+=12.1;a.now=s.time;
 assert(attempt());
 if(flag==='same')assert(reaches[1]<reaches[0]);
 else assert(reaches[1]>=reaches[0])
}

// The observer must know that the far end of the exit is also blocked.
// A single local shooter or hidden contact is not enough.
for(const flag of ['unseen','moving','vacated','noContact']){
 const {a,car,P,u,s,attempt}=scene();
 const far=u[3];
 if(flag==='unseen'){far.engage=8;s.sight[0][8]=0}
 if(flag==='moving')far.v=1;
 if(flag==='vacated')far.x=150;
 if(flag==='noContact')far.engage=-1;
 P.route=(x,z,X,Z)=>[[-145,34],[X,Z]];
 assert(!attempt());assert(!a.history.sideSearch);assert(!routeRecord(car).change)
}
// A recent confirmed exit may admit a merging driver. It never changes
// authority or queues an instruction on that leader's behalf.
for(const flag of ['open','map','stale','stopped','manual','task','wrongTeam','contact','origin','inactive','noProgress']){
 const {s,flow,u,car}=scene(),lead=u[3];
 u[2].engage=-1;
 Object.assign(lead,{x:41,z:-8,engage:-1,v:4,path:[[60,-8],[68,-8],[210,0]]});
 const r=trackRoute(lead,s.time,lead.path.at(-1));
 r.zone=0;r.task=s.tasks[lead.i];
 r.change={reason:'branch',effective:true,at:s.time-4,x:2,z:0};
 const open={at:r.change.at,epoch:s.terrainEpoch};
 flow.memory.set(lead.path,{branchOpen:open,by:-1,tries:0,next:0});
 if(flag==='map')s.terrainEpoch++;
 if(flag==='stale')open.at=r.change.at=s.time-25;
 if(flag==='stopped')lead.v=.1;
 if(flag==='manual')lead.manualOrder=true;
 if(flag==='task')r.task={...r.task};
 if(flag==='wrongTeam')lead.t=1;
 if(flag==='contact')lead.contact=7;
 if(flag==='origin')r.change.x=-25;
 if(flag==='inactive')r.change.reason='bend';
 if(flag==='noProgress')r.change.effective=false;
 const control=structuredClone(lead.path);
 s.time+=.05;flow.update(s);
 const a=flow.frames.get(car);
 assert.equal(!!a.openLane,flag==='open',flag);
 assert.equal(!!a.side,flag==='open',flag);
 assert.deepEqual(lead.path,control)
}

// A viable rejoin can still be reached only by driving through the
// tail on the first attempt. Reuse the paid frontier for one search
// on the driver's side, and sweep it again against live obstacles.
for(const t of [0,1])for(const mirror of [-1,1])for(const hit of ['free','spent','again','terrain','friend','unseen','post','manual','rolling','late']){
 const q=scene(t,mirror),{car,a,pt,P,s,goal,attempt,flow}=q;
 const key=(x,z)=>pt(x,z)[0]+255+(z+255)*511;
 let calls=0;
 if(hit==='rolling')s.u[1].v=.2;
 if(hit==='unseen'){s.u[3].engage=8;s.sight[t][8]=0}
 P.route=(x,z,X,Z,r,{cursor16:c,blocked,localOnly,localBudget})=>{
  assert(localOnly);assert.equal(localBudget,24576);assert.equal(Math.abs(X),72);
  c.pending=false;
  if(!calls++){
   assert(!blocked.has(key(-10,-8)));c.remaining=hit==='spent'?3072:15360;
   return hit==='late'?[pt(0,-8),pt(-10,-8),pt(36,-8),[X,Z]]:[pt(-10,-8),pt(36,-8),[X,Z]]
  }
  assert.equal(c.remaining,12288);
  assert(blocked.has(key(-10,-8)));assert(!blocked.has(key(-7,-8)));
  return [pt(hit==='again'?-10:0,-8),pt(36,-8),[X,Z]]
 };
 if(['spent','unseen','rolling','late'].includes(hit)){
  assert(!attempt());assert.equal(calls,1);assert(!a.history.sideSearch);continue
 }
 assert(attempt());assert.equal(calls,1);
 const saved=deserialize(serialize({s,goal,f:a.history.sideSearch}));
 assert(saved.f.forward&&saved.f.cursor.pending);
 assert.equal(saved.f.end,saved.goal);assert.equal(saved.f.task,saved.s.tasks[0]);
 assert.equal(saved.f.first,saved.s.u[0].path[0]);
 if(hit==='post')s.tasks[0].post={...s.tasks[0].post};
 if(hit==='manual')car.manualOrder=true;
 s.time+=.05;
 if(hit==='post'||hit==='manual'){
  flow.update(s);assert(!a.history.sideSearch);assert(!routeRecord(car).change);continue
 }
 a.now=s.time;
 assert.equal(attempt((x,z)=>hit!=='terrain'||Math.abs(x)<24,(x,z)=>hit==='friend'&&Math.abs(x)>24?1:0),hit==='free');
 assert.equal(calls,2);assert(!a.history.sideSearch);assert.equal(car.path.at(-1),goal)
}

// Minimum remaining travel is measured to the active endpoint along
// the order. A winding approach may finish near its starting position.
const {relieveQueue}=require('./vehicleQueue.js');
for(const t of [0,1])for(const hit of ['winding','straight','queued','short','manual','contact','waiting','overspend','body']){
 const {car,u,a,s,P,nav,pt,flow}=scene(t,t?-1:1);
 const goal=pt(0,45),later=pt(90,0),winding=[pt(15,0),pt(15,45),goal];
 car.path=hit==='straight'?[goal]:hit==='queued'?[...winding,later]:winding;
 trackRoute(car,7,goal);
 const prev=car.path.slice();
 Object.assign(a,{standing:s.tasks[0],now:66,epoch:2,queue:{since:hit==='waiting'?15:1},cap:0,short:hit==='short'});
 if(hit==='manual')car.manualOrder=true;
 if(hit==='contact')car.contact=4;
 nav.active=()=>({end:goal});
 let calls=0;
 P.route=(x,z,X,Z,r,{blocked,cursor16:c,localOnly})=>{
  assert(localOnly&&blocked instanceof Set);calls++;c.pending=false;
  return hit==='overspend'?[[420,9],[X,Z]]:[[0,19],[X,Z]]
 };
 const run=()=>relieveQueue(P,nav,a,flow.frames,u,equipment,()=>hit!=='body',[],blocked);
 if(hit==='waiting')a.queue.next=999;
 if(hit==='queued'||hit==='waiting'||hit==='short')P.segment=()=>false;
 const result=run();
 if(hit==='winding'){
  assert(result);assert.equal(routeRecord(car).change.reason,'relief');assert.equal(car.path.at(-1),goal)
 }else{assert(!result);assert.deepEqual(car.path,prev);assert(!routeRecord(car).change)}
 assert.equal(calls,+['winding','overspend','body'].includes(hit))
}

// Test the first stationary opportunity independently of the later
// routine check. A failed early attempt must leave that check available.
const {watchQueue}=require('./vehicleQueue.js');
for(const hit of ['pass','busy','tail','manual','delay','post','appended','terrain','expensive','map','pending']){
 const {car,u,s,P,a,nav,flow,pt}=scene();
 const end=pt(80,0);car.path=[pt(40,0),end];
 const stationary=u[1];stationary.v=0;stationary.engage=7;
 const qset=new WeakMap();
 const old=trackRoute(car,1,end);old.task=s.tasks[0];old.zone=0;
 const frame=at=>{
  s.time=at;
  const row={...a,standing:null,queue:null,early:false,kind:'follow',other:stationary,cap:0,now:at};
  watchQueue(s,row,qset);return row
 };
 if(hit==='appended')car.path.push(pt(110,0));
 if(hit==='busy')u[2].v=.5;
 if(hit==='tail')u[2].x=-6;
 if(hit==='manual')car.manualOrder=true;
 if(hit==='delay')car.brakeUntil=26;
 if(hit==='post')delete s.tasks[0].post;
 let count=0;
 for(let i=1;i<13;i++)assert(!frame(i).early);
 const current=frame(13);
 if(['busy','tail','manual','delay','post','appended'].includes(hit)){assert(!current.early);continue}
 assert(current.early);
 P.route=(x,z,X,Z,r,{cursor16:c})=>{
  count++;c.pending=(hit==='map'||hit==='pending')&&count===1;
  return c.pending?null:hit==='expensive'?[[0,200],[X,Z]]:[[0,7],[X,Z]]
 };
 const run=b=>relieveQueue(P,nav,b,flow.frames,u,equipment,()=>hit!=='terrain',[],blocked);
 const ok=run(current);
 assert.equal(count,1);assert(current.queue.earlyTried);
 if(hit==='terrain'||hit==='expensive'){
  assert(!ok);assert(!current.queue.far);
  for(let t=14;t<53;t++)assert(!frame(t).early);
  const late=frame(53);
  assert(late.queue&&!late.early);run(late);assert.equal(count,2);continue
 }
 assert(ok);
 if(hit==='map'||hit==='pending'){
  assert(current.queue.far?.early);
  if(hit==='map')s.terrainEpoch++;
  const next=frame(13.05);
  if(hit==='map'){assert(!next.early);assert(!current.queue.far);continue}
  assert(next.early&&run(next));assert.equal(count,2)
 }
 assert.equal(car.path.at(-1),end);
 assert.equal(routeRecord(car).change.reason,'relief')
}

console.log('Verified shared branch following, collision rejection, cursor budget, resumed route identity and command cancellation.');
