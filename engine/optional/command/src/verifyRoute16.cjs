// SPDX-License-Identifier: MIT
// Node 24. Deterministic traffic and order-lifetime checks, no map files.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {routeRecord,routeStatus,reviseRoute,trackRoute,bindRoute,retryRoute}=require('./routeTransaction.js');
const {watchQueue,relieveQueue,arrival}=require('./vehicleQueue.js');
const {avoidCorner}=require('./vehicleCorner16.js');
const {advanceFile}=require('./vehicleTurnout.js');
const {deployment}=require('./deployment.js');
const {physics}=require('./physical.js');
const clone=x=>deserialize(serialize(x));
const equipment=[{r:1.15,length:4.4,v:9.6},{r:1.65,length:6.3,v:7.4},{r:.4,length:.6,v:3.6}];
const unit=(t,k=0)=>({i:0,t,k,x:0,z:0,mode:'push',group:0,stance:'assault',lock:-1,
 engage:-1,contact:-1,yaw:0,v:0,wait:0,path:[]});
const open={segment:()=>true,clear:()=>true,height:()=>0,hit:()=>null,route:(x,z,X,Z)=>[[X,Z]]};

// A committed replacement on an old save must get time to turn. The two
// command stops deliberately share coordinates but have distinct identities.
for(const t of [0,1])for(const k of [0,2]){
 const u=unit(t,k),a=[0,20],b=[0,20],turn=[4,6],later=[1,18];
 const path=u.path=[[0,4],a,later,b];
 const legacy={x:0,z:0,time:1,stalled:true};bindRoute(u,legacy);
 trackRoute(u,21,a);
 const before=clone({u,r:routeRecord(u)});
 for(const [n,p] of [[1,[[0,4]]],[1,[[NaN,7]]],[2,[turn,b]],[4,[turn,a]],[2,[b,a]],[0,[a]],[1,[later]]]){
  assert.equal(reviseRoute(u,21,n,p,'invalid'),false);
  assert.deepEqual({u,r:routeRecord(u)},before)
 }
 assert(reviseRoute(u,21,2,[turn,a],'turn'));
 assert.equal(u.path,path);assert.deepEqual(path,[turn,a,later,b]);
 assert.equal(path[1],a);assert.equal(path[3],b);
 assert.deepEqual(routeStatus(u,21),{stall:0,elapsed:20,changes:1,age:0,reason:'turn',effective:false,retryIn:0});
 assert(!trackRoute(u,21.5,a).stalled);
 let accepted=0;
 for(let i=1;i<=400;i++){
  const now=21+i*.1;trackRoute(u,now,a);
  if(reviseRoute(u,now,1,[[i,7]],'turn'))accepted++
 }
 assert(accepted<16,'bound the number of ineffective turns');
 const r=routeStatus(u,61);
 assert(r.stall>=26&&r.elapsed===60&&!r.effective);
 u.x=2.1;trackRoute(u,61.1,a);
 assert(routeRecord(u).change.effective);
 assert.equal(routeStatus(u,61.1),undefined,'an old manoeuvre should retire after true movement');
 assert(reviseRoute(u,61.1,1,[[5,9]],'turn'));
 assert(!reviseRoute(u,60,1,[[6,9]],'stale'))
}

function itinerary(t,blocked){
 let noRoad=false,searches=0;
 const P={...open,route(x,z,X,Z){searches++;return noRoad?null:[[X,Z]]}};
 let u=unit(t),s={u:[u],time:0},nav=deployment(P,equipment);
 u.manualOrder=true;
 nav.enqueue(s,[u],0,15,'auto',false,'move',true);
 nav.enqueue(s,[u],0,35,'auto',true,'push',true);
 u.serial15=9;nav.pump(s);assert(!u.pending);
 assert.equal(u.path.length,2);
 const phases=[];
 for(let step=1;step<=480;step++){
  s.time=step*.05;noRoad=blocked;
  nav.pump(s);
  if(step===4){
   assert(nav.repair(u));
   const copy=clone({s,state:nav.routeState(s)});
   s=copy.s;u=s.u[0];nav=deployment(P,equipment);nav.restoreRoutes(s,copy.state)
  }
  if(u.path.length){
   const orig=nav.active(u);
   if(orig.mode==='push')assert(u.z>=15);
   if(phases.at(-1)!==orig.mode)phases.push(orig.mode);
   assert(nav.move(u,s.u,.05,5,[],()=>true))
  }
  assert(nav.stats(s).last<=3);
  if(!u.path.length){s.time+=.05;nav.pump(s);break}
 }
 if(blocked){
  assert.equal(searches,5);assert.equal(u.serial15,9);
  assert(u.routeFailed&&u.blocked15&&!u.march15&&u.manualOrder);
  assert.deepEqual(u.paused15.map(p=>[p.z,p.mode]),[[15,'move'],[35,'push']]);
  nav.cancel(s,u);assert(!u.paused15&&!u.serial15&&!u.blocked15&&!routeRecord(u))
 }else{
  assert.deepEqual(phases,['move','push']);assert.equal(u.z,35);assert(!u.paused15&&!u.march15)
 }
}
for(const t of [0,1])for(const blocked of [false,true])itinerary(t,blocked);
{
 // A failed queued request cannot be popped as if it had been reached.
 const u=unit(0),s={time:0,u:[u]},P={...open,route:(x,z,X,Z)=>Z>35?null:[[X,Z]]};
 const nav=deployment(P,equipment);
 for(const z of [10,80,25])nav.enqueue(s,[u],0,z,'auto',z!==10,'move',true);
 for(let i=0;i<6;i++){nav.pump(s);s.time+=.05}
 assert.equal(nav.stats(s).queued,0);
 assert.deepEqual(u.paused15.map(p=>p.z),[10,80,25]);
 assert(!u.path.length&&u.blocked15)
}

// A wall with just one distant opening forces several A* slices. Run other
// queries between them and reload in the middle of the search. Heap order,
// cost, blocked cells and every simplified vertex must survive intact.
function road(){
 const w=173,n=w*231,bytes=new ArrayBuffer(32+5*n);
 new Int32Array(bytes,0,8).set([0x57535048,1,-86,-115,86,115,n,0]);
 const track=new Uint8Array(bytes,32+3*n,n);
 for(let i=0;i<n;i++)if(i%w!==86||Math.floor(i/w)<8)track[i]=255;
 new Uint8Array(bytes,32+4*n,n).set(track);
 return physics(bytes,null,{original:true})
}
{
 const P=road(),opts={localOnly:true,localBudget:100000,blocked:new Set([5])};
 const ask=cursor16=>P.route(-20,40,20,40,1.15,{...opts,cursor16});
 const direct=ask();assert(direct?.length);
 let c={},steps=0,path;
 do{
  path=ask(c);steps++;
  if(c.pending){
   assert.equal(path,null);assert(c.entries instanceof Int32Array);
   assert.equal(c.remaining,opts.localBudget-steps*3072);
   assert(P.route(30,20,30,65,1.15)?.length);
   const stale=clone(c);
   assert.equal(P.route(-20,41,20,40,1.15,{...opts,cursor16:stale}),null);
   assert(!stale.pending);
   c=clone(c)
  }
 }while(c.pending&&steps<40);
 assert(steps>2);assert.deepEqual(path,direct);assert.deepEqual(ask(),direct);
 const limit={};
 assert(!P.route(-20,40,20,40,1.15,{...opts,localBudget:3000,cursor16:limit}));
 assert(!limit.pending)
}

// Only a persistent, delegated file may use an extended bypass. Never move
// the shooter, route through a wall, or commit an obsolete search.
function motor(t,scenario){
 const sign=t?-1:1;
 let u=unit(t),v={...unit(t,1),i:1,z:10*sign,engage:3},end=[0,90*sign];
 const task={kind:'zone',autoSector:true,zone:1,post:{zone:1,x:0,z:end[1]}};
 u.path=[end];u.yaw=t?Math.PI:0;
 const s={time:0,battle:{},u:[u,v],tasks:[task],terrainEpoch:7};
 const queues=new WeakMap(),frames=new WeakMap([[v,{u:v}]]),h={};
 const P={bounds:[-150,-150,150,150],segment:()=>scenario!=='wall',route(x,z,X,Z,r,opts){
  const c=opts.cursor16;
  if(!c.called){c.called=c.pending=true;return null}
  c.pending=false;return [[12,0],[12,90*sign],[0,90*sign]]
 }};
 let used=0;
 const nav={active:()=>({end}),local:()=>{used++;return true}};
 function tick(i){
  s.time=i;trackRoute(u,i,end);
  const a={u,m:equipment[0],history:h,kind:'follow',now:i,cap:0,other:v};
  watchQueue(s,a,queues);
  if(a.queue)relieveQueue(P,nav,a,frames,s.u,equipment,()=>scenario!=='hull',[],()=>0)
 }
 for(let i=0;i<=52;i++){
  // Earlier local searches have already failed to open this lane.
  s.time=i;watchQueue(s,{u,kind:'follow',other:v,cap:0},queues)
 }
 tick(52);
 assert(queues.get(u).far?.cursor.pending);
 if(scenario==='manual')u.manualOrder=true;
 if(scenario==='epoch')s.terrainEpoch++;
 if(scenario==='replace')u.path=[end=[1,90*sign]];
 if(scenario==='new-task')s.tasks[0]={...task};
 if(scenario==='moving')v.v=1;
 if(scenario==='order')u.march15=[{}];
 if(scenario==='cancel')u.path=[];
 if(scenario==='resume'){
  const save=clone({s,q:queues.get(u),progress:routeRecord(u)});
  Object.assign(s,save.s);u=s.u[0];v=s.u[1];end=u.path.at(-1);
  bindRoute(u,save.progress);queues.set(u,save.q);frames.set(v,{u:v})
 }
 tick(52.05);tick(52.1);
 if(scenario==='ok'||scenario==='resume'){
  assert.equal(u.path.length,3);assert.equal(u.path.at(-1),end);
  assert.equal(routeStatus(u,52.1).reason,'relief');assert.equal(used,3)
 }else assert(u.path.length<=1,scenario);
 assert.equal(v.z,10*sign);assert.equal(u.x,0);assert.equal(u.z,0)
}
for(const t of [0,1])for(const mode of ['ok','resume','manual','epoch','replace','new-task','moving','order','cancel','wall','hull'])motor(t,mode);

// Three adjacent arrivals can all be waiting for the innermost crew.
// Do not forget the queue during backoff or cross a manual/hidden crew.
for(const t of [0,1])for(const mode of ['ok','manual','hidden','new-task','late']){
 const fleet=[39,29,21,13].map((z,i)=>({...unit(t),i,z:t?z:-z,sup:0,mode:i?'hold':'push',routeFailed:!!i}));
 const [u,v,middle,head]=fleet,end=[0,t?-54:54],queues=new WeakMap();
 const s={time:0,u:fleet,battle:{},zones:[{x:0,z:0}],rules:{radius:32},
  tasks:fleet.map(()=>({kind:'zone',autoSector:true,zone:0,sector:0}))};
 u.path=[end];trackRoute(u,0,end);
 if(mode==='manual')middle.manualOrder=true;
 if(mode==='hidden')middle.hidden=true;
 function tick(now){
  s.time=now;
  const a={u,now,other:v,kind:'follow',cap:0,arrival:arrival(s,u)};
  watchQueue(s,a,queues);return a
 }
 for(let j=0;j<=6;j++)tick(j);
 retryRoute(u,6,12);u.path=[];tick(12);tick(17);
 if(mode==='new-task')s.tasks[0]={...s.tasks[0]};
 u.path=[end];const a=tick(mode==='late'?21:18);
 if(mode==='late'||mode==='new-task')assert(!a.relief);
 else assert.deepEqual(a.relief.heads,mode==='ok'?[head,middle,v]:[v]);
}

// A locally sealed bend must be traversable by the whole hull before
// committing a reverse. An identical subsequent stop stays untouched.
for(const t of [0,1])for(const mode of ['ok','manual','fight','busy','turn','wall','occupied']){
 const u=unit(t),sign=t?-1:1,m=equipment[0],end=[0,24*sign],later=[...end];
 u.wait=1.2;u.yaw=t?Math.PI:0;u.path=[[0,sign],[1,sign],end,later];trackRoute(u,8,end);
 if(mode==='manual')u.manualOrder=true;
 if(mode==='fight')u.engage=4;
 const before=clone(u),a={u,m,history:{},now:8,march:{}};
 const P={...open,bounds:[-100,-100,100,100],segment:()=>mode!=='wall',route(x,z,X,Z,r,o){
  assert(o.blocked.has(100+201*100));assert(o.localOnly);assert(o.localBudget<=4200);
  return [[7,-3*sign],[7,15*sign],[X,Z]]
 }};
 const v={...unit(t),x:7,z:5*sign};
 const ok=avoidCorner(P,{local:()=>mode!=='busy'},a,[u,v],end,()=>mode!=='turn',null,()=>mode==='occupied'?1:0);
 assert.equal(ok,mode==='ok',mode);
 if(!ok){assert.deepEqual(u,before);continue}
 assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),later);
 assert(u.path[0][1]*sign<0);assert.equal(u.z,0);
}
// Only stationary neighbours can use the more precise parking test.
// Check the extra clearance and reject an obstructed swept hull.
for(const mode of ['open','moving','blocked','early','manual']){
 const u={...unit(0),z:-37},v={...unit(0),i:1,z:-26,mode:'hold',routeFailed:false};
 const beside={...unit(0),i:2,x:4,z:-26,v:mode==='moving'?1:0};
 if(mode==='manual')v.manualOrder=true;
 const s={u:[u,v,beside]},zone={x:0,z:0};
 const a={u,other:v,history:{},now:mode==='early'?10:15,queue:{since:0},
  relief:{heads:[v],zone,radius:32,state:s,memory:new Map()}};
 let checked=0;
 const overlap=(x,z,yaw,m,w)=>{
  assert(m.r>equipment[0].r&&m.length>equipment[0].length);checked++;
  return Number(mode==='blocked'&&w===beside)
 };
 const ok=advanceFile(open,{local:()=>true},a,s.u,equipment,()=>true,null,overlap);
 assert.equal(ok,mode==='open',mode);assert.equal(v.z,-26);
 assert.equal(v.path.length,Number(ok));assert.equal(checked>0,ok||mode==='blocked')
}

// A tight turn needs multiple navigation slots. A saved
// partial steering sequence is private to one pose, field and assignment.
for(const mode of ['terrain','order','manual','timeout','moved','traffic']){
 let u=unit(0),end=[0,25],a={u,m:equipment[0],history:{},now:5,march:{},epoch:1};
 u.path=[[1,1],end];u.wait=.5;
 trackRoute(u,0,end);retryRoute(u,1,0);retryRoute(u,2,0);trackRoute(u,5,end);
 const P={...open,bounds:[-100,-100,100,100],segment:(x,z,X,Z)=>Math.hypot(x-X,z-Z)<2};
 const all=[],nav={local:()=>true},tick=()=>avoidCorner(P,nav,a,all,end,()=>true,null,()=>0);
 assert(tick());assert(tick());
 assert.equal(a.history.tight.path.length,4);
 const saved=clone({a,end,record:routeRecord(u)});
 a=saved.a;u=a.u;end=saved.end;bindRoute(u,saved.record);
 if(mode==='terrain')a.epoch++;
 if(mode==='order')u.path[0]=[1,3];
 if(mode==='manual')u.manualOrder=true;
 if(mode==='timeout')a.now+=3;
 if(mode==='moved')u.z+=.1;
 if(mode==='traffic')all.push({...unit(0),z:-3});
 const before=clone(u);
 assert(!tick());assert(!a.history.tight);assert.deepEqual(u,before)
}
console.log('PASS route transactions, signed stops, recovery backoff, interleaved searches, saved frontier, terrain and order invalidation');
