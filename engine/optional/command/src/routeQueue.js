import {bindRoute,routeRecord,trackRoute,reviseRoute,retryRoute,renewTrial,validPath,installRoute} from './routeTransaction.js';
import {legDone,maxLegs} from './marchOrders15.js';
import {footCost,postRoom} from './footTraffic.js';
import {destination} from './sectorSpace.js';
import {workReach} from './workAccess16.js';
import {delegated} from './sectorCommand.js';
// A separate queue and two private congestion layers per local game / room.
// Geometry, UI and rules objects do not own any route reservations.
const live=u=>!!u&&!u.dead&&!u.out&&!u.hidden&&Number.isFinite(u.x)&&Number.isFinite(u.z);
const point=u=>[u.x,u.z];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const clock=()=>performance.now();
const key=(x,z)=>Math.round(x/3)+1024*Math.round(z/3);
const vehicleGap2=7.3**2;
const spiral=[[0,0]];
for(const r of [3,6,8,11,14,18,22,26,30,36,42]){
 const n=Math.ceil(r*1.65);
 for(let i=0;i<n;i++){
  const a=i*Math.PI*2/n;
  spiral.push([r*Math.cos(a),r*Math.sin(a)]);
 }
}
const overflow=[];
for(const r of [44,50,56,64,72,80])for(let j=0;j<64;j++){
 const a=Math.PI*j/32;overflow.push([r*Math.cos(a),r*Math.sin(a)])
}
const extended=spiral.concat(overflow);
// Only commitments to this same objective count. Spread arriving vehicles
// along the approach, with a passable exit. No enemy data is consulted.
export function vehicleSupport(P,s,u,goal,r,reserved,retry=0){
 let committed=0;
 for(const v of s.u){
  if(!live(v)||v.k===2||v.t!==u.t||v===u)continue;
  const p=v.path.at(-1)||point(v);
  if((p[0]-goal.x)**2+(p[1]-goal.z)**2<(s.rules.radius-1)**2)committed++
 }
 if(committed<3&&!retry)return null;
 const heading=Math.atan2(u.z-goal.z,u.x-goal.x);
 const offset=(u.i+retry)*1.9347;
 let best=null,score=0;
 for(let i=0;i<(retry?48:24);i++){
  // Works may isolate the centre, or even the entire capture circle.
  // Check the edge first, then look for a support position on a different
  // approach to the same objective. Only actual occupants can capture.
  const a=heading+(retry?offset+i*Math.PI/24:Math.sin(offset+i*2.4)*1.44);
  const d=committed<3&&retry===1?s.rules.radius-3-(i+u.i)%4:s.rules.radius+10+((i*13+u.i)%28);
  const x=Math.round(goal.x+Math.cos(a)*d),z=Math.round(goal.z+Math.sin(a)*d);
  if(!P.clear(x,z,r+.4)||P.connected&&!P.connected(u.x,u.z,x,z,r))continue;
  let space=24;
  for(const [px,pz] of reserved)space=Math.min(space,Math.hypot(x-px,z-pz));
  if(space<9)continue;
  const grade=space+(P.segment(x,z,goal.x,goal.z,.4)?8:0)-.17*(d-s.rules.radius);
  if(grade>score){best=[x,z];score=grade}
 }
 return best
}
const offsets=[17,0,-5,-25];
const automaticDriver=(s,u,task,mode,queue)=>s.battle&&u.k!==2&&!queue&&
 mode==='push'&&task?.autoSector&&delegated(s,u);
const heatAt=(map,k,time)=>Math.max(0,(map.get(k)||0)-time*2.4);
function mark(map,x,z,time,weight){
 const k=key(x,z);
 map.set(k,time*2.4+Math.min(24,weight+heatAt(map,k,time)));
}
function layTrail(map,time,[x,z],path){
 let last=null;
 for(let [a,b] of path){
  const n=Math.ceil(Math.hypot(a-x,b-z)/2);
  for(let i=0;i<=n;i++){
   const px=x+(a-x)*i/(n||1),pz=z+(b-z)*i/(n||1),k=key(px,pz);
   if(k!==last){mark(map,px,pz,time,5);last=k}
  }
  x=a;z=b;
 }
 mark(map,x,z,time,9);
}
function advanceHeat(q,s){
 if(q.next>s.time)return;
 q.next=s.time+.65;
 for(const layer of q.heat)for(const [k,expires] of layer)if(expires<=s.time*2.4)layer.delete(k);
 for(const u of s.u)if(live(u)){
  const map=q.heat[u.t];
  mark(map,u.x,u.z,s.time,u.v<.3?10:4);
  if(u.k!==2){
   for(const sign of [-1,1])mark(map,u.x+2*sign*Math.sin(u.yaw),u.z+2*sign*Math.cos(u.yaw),s.time,4);
  }
 }
}
export function routeQueue(P,equipment){
 const games=new WeakMap(),byRoster=new WeakMap(),groups=new WeakMap(),timings=new WeakMap();
 function context(s){
  if(!games.has(s)){
   const q={jobs:[[],[]],heat:[new Map(),new Map()],turn:0,next:0,last:0,
    peak:0,requests:0,completed:0,failed:0,recast:0,local:0,astar:0,wide:false,localMiss:0};
   games.set(s,q);
   // Wall time belongs to this scheduler instance. The simulation only
   // consumes counts. No clock reading crosses a checkpoint or a handoff.
   timings.set(q,{ms:0,maximum:0,astarMs:0,astarPeak:0,astarStep:0})
  }
  const q=games.get(s);
  byRoster.set(s.u,q);return q;
 }
 function stats(s,t){
  const q=context(s),wall=timings.get(q),both=t!==0&&t!==1;
  return {queued:both?q.jobs[0].length+q.jobs[1].length:q.jobs[t].length,last:q.last,
   requests:q.requests,completed:q.completed,failed:q.failed,ms:wall.ms,peak:q.peak,maximum:wall.maximum,
   heat:both?q.heat[0].size+q.heat[1].size:q.heat[t].size,recast:q.recast,local:q.local,
   astar:q.astar,astarMs:wall.astarMs,astarPeak:wall.astarPeak,astarStep:wall.astarStep};
 }
 const pending=(s,u)=>!!u.pending;
 function cancel(s,u){
  const q=context(s);
  if(u.pending)q.jobs[u.t]=q.jobs[u.t].filter(job=>job.u!==u);
  if(u.march15)delete u.march15;
  if(u.paused15)delete u.paused15;
  if(u.serial15)delete u.serial15;
  if(u.blocked15)delete u.blocked15;
  u.flowing=false;u.scanTraffic=u.nextArc=0;u.gridArc=null;
  u.waitLine=u.lineAt=u.queueStart=u.passUntil=u.nextTry=0;u.reroutedAt=-100;
  u.pending=false;u.regroup=false;u.routeFailed=false;groups.delete(u);bindRoute(u);
 }
 // Geometry for a batch is based on a common origin, even when its path
 // searches span multiple frames. A batch token never spans two commands.
 function enqueue(s,units,x,z,form='auto',queue=false,mode='move',record=false){
  const q=context(s),back=mode==='return';
  if(back)queue=false;
  const group=units.filter(u=>live(u)&&(!record||!queue||(u.march15?.length||0)<maxLegs)&&(!queue||u.path.length<(s.rules?.field==='campus'?512:106)&&q.jobs[u.t].filter(j=>j.u===u).length<8));
  if(!group.length||!back&&(!Number.isFinite(x)||!Number.isFinite(z)||!group.some(u=>P.clear(x,z,equipment[u.k].r))))return [];
  const list=q.jobs[group[0].t],start=u=>queue&&(list.findLast(j=>j.u===u)?.dest||u.path.at(-1))||point(u);
  const n=group.length,ax=group.reduce((a,v)=>a+start(v)[0]/n,0),az=group.reduce((a,v)=>a+start(v)[1]/n,0);
  const yaw=back?0:Math.atan2(x-ax,z-az),fx=Math.sin(yaw),fz=Math.cos(yaw);
  const front=u=>(start(u)[0]-ax)*fx+(start(u)[1]-az)*fz;
  const side=u=>(start(u)[0]-ax)*fz-(start(u)[1]-az)*fx;
  group.sort((a,b)=>front(b)-front(a)||a.i-b.i);
  const width=form==='line'?Math.min(n,6):form==='column'?1:2;
  const rows=Math.ceil(n/width),accepted=[];
  const wings=[...new Set(group.map(u=>u.group))];
  const batch={units:group,x,z,fx,fz,form,tasks:s.tasks};
  for(let row=0;row<rows;row++){
   const rank=group.slice(row*width,(row+1)*width).sort((a,b)=>side(a)-side(b)||a.i-b.i);
   for(let j=0;j<rank.length;j++){
    const u=rank[j],g=group.filter(a=>a.group===u.group);
    const joint=!back&&g.length>1&&g.some(v=>v.k===1);
    let depth=form==='line'?((rows-1)*.5-row)*8.5:-row*8.3;
    let across=(j-(rank.length-1)*.5)*(form==='line'?8.5:7.8);
    if(joint&&form==='auto'){
     depth=offsets[u.k];across=(wings.indexOf(u.group)-(wings.length-1)*.5)*9+(u.k===2?5:0);
    }
    const dest=back?u.home:[x+depth*fx+across*fz,z+depth*fz-across*fx];
    const task=s.tasks?.[u.i],goal=s.zones?.[task?.zone];
    const carry=!queue&&mode==='push'&&task?.handoff!=null&&task.handoff<=s.time&&
     goal?.x===x&&goal?.z===z&&u.mode==='push'&&u.path.length>0;
    if(!queue){
     const prior=!record&&!carry&&task?.retries>0&&task.zone!=null&&
      goal?.x===x&&goal?.z===z&&mode==='push'&&routeRecord(u);
     delete u.retryOrder;cancel(s,u);
     if(prior?.recovery&&prior.task===task&&prior.zone===task.zone){
      prior.end=null;bindRoute(u,prior)
     }
     if(!carry){u.path=[];u.wait=0;u.v=0;u.lock=-1;u.engage=-1;u.breach=null;u.mode='hold'}
     if(task)delete task.handoff
    }
    const job={u,dest,batch,depth,across,mode,joint,queue,back,carry};
    if(record&&!back){
     if(u.paused15)delete u.paused15;
     const tag={x,z,mode,formation:form};
     (u.march15??=[]).push(tag);job.tag15=tag
    }
    u.pending=true;u.routeFailed=false;
    q.jobs[u.t].push(job);accepted.push(u.i);
   }
  }
  return accepted;
 }
 // Each yield represents exactly one search; the generator continues on
 // the next available slot. Lane sampling, retries and returns use this too.
 function* plan(job,s,q){
  const {u,batch,queue,back,joint}=job,{units,x,z,form}=batch;
  // A suspended search can outlive a move, a re-task or a new obstacle.
  // Keep its exact inputs and cursor; never replay a search to reconstruct it.
  const resume=job.cursor15;
  const work=u.jobSite&&job.mode==='move'&&s.sites?.find(b=>b.id===u.jobSite&&!b.built&&b.worker===u.i&&b.team===u.t);
  const origin=resume?.origin||queue&&u.path.at(-1)||point(u),r=equipment[u.k].r;
  const layer=q.heat[u.t];
  const foot=footCost(s,u,P,key,k=>heatAt(layer,k,s.time),!!resume);
  const opts={heat:(px,pz)=>heatAt(layer,key(px,pz),s.time)+(foot?foot(px,pz):0)};
  if(foot?.vertex)opts.vertexHeat=foot.vertex;
  function grid(a,b,options){
   const start=clock();
   try{return P.route(...origin,a,b,r,options)}
   finally{
    const ms=clock()-start,wall=timings.get(q);q.astar++;wall.astarMs+=ms;
    wall.astarPeak=Math.max(wall.astarPeak,ms);wall.astarStep+=ms
   }
  }
  function* find(a,b){
   if(!cursor.grid&&u.k===2&&P.footRoute){
    const path=yield ()=>{q.recast++;return P.footRoute(...origin,a,b,r,opts)};
    if(path?.length)return path;
   }
   cursor.grid=true;
   const result=yield ()=>grid(a,b,opts);
   cursor.grid=false;
   return result;
  }
  // The player assigned an area, not a single parking space. A replenished
  // slot first attempts its former post on the same objective. A replacement
  // cannot evict a friendly already occupying it.
  if(!resume){
   const a=s.tasks?.[u.i],goal=s.zones?.[a?.zone];
   const standing=!back&&goal&&x===goal.x&&z===goal.z&&!u.evading?a:null;
   job.cursor15={origin,standing,goal,centre:job.dest,index:0,attempts:0}
  }
  const cursor=job.cursor15,{standing,goal}=cursor;
  if(!cursor.ranges){
   let centre=cursor.centre;
   if(!cursor.lane&&standing&&units.length===1){
    const prev=standing.post;
    if(prev&&prev.zone===standing.zone&&!u.routeFailed)centre=[prev.x,prev.z];
    else if(form==='auto'&&u.k===3){
     const len=Math.hypot(origin[0]-x,origin[1]-z)||1;
     centre=[x+25*(origin[0]-x)/len,z+25*(origin[1]-z)/len]
    }
   }
   if(cursor.lane||!back&&form==='column'&&job.depth<0&&P.clear(x,z,r)){
    cursor.lane=true;cursor.centre=centre;
    const lane=yield* find(x,z);
    if(lane?.length){
     let left=-job.depth,last=lane.at(-1);
     for(let i=lane.length-2;i>=-1;i--){
      const p=i<0?origin:lane[i],d=dist(last,p);
      if(d>.01&&left<=d){
       centre=[last[0]+(p[0]-last[0])*left/d,last[1]+(p[1]-last[1])*left/d];break;
      }
      left-=d;last=p;
     }
    }
   }
   if(joint&&form==='auto'&&u.k===2&&P.footCover)centre=P.footCover(...centre,10,opts)||centre;
   const sector=standing&&s.battle&&u.k===2&&standing.sector!=null;
   if(sector){
    const saved=standing.post;
    centre=saved?.zone===standing.zone&&!standing.retries?[saved.x,saved.z]:destination(P,s,u,standing,goal,r)||centre
   }
   const reserved=[];
   for(const a of s.u){
    if(!live(a)||a.t!==u.t||a===u)continue;
    if(units.includes(a)&&q.jobs[a.t].some(j=>j.batch===batch&&j.u===a))continue;
    let pos=a.path.at(-1)||point(a);
    // A vehicle still far from its route endpoint cannot reserve the few
    // walkable spots on a narrow objective. Keep its actual hull protected.
    if(sector&&standing.directPost&&a.k!==2&&(pos[0]-a.x)**2+(pos[1]-a.z)**2>120**2)pos=point(a);
    if(Math.abs(centre[0]-pos[0])<90&&Math.abs(centre[1]-pos[1])<90)
     reserved.push([pos[0],pos[1],u.k===2&&a.k===2?(s.battle?13.6**2:9):vehicleGap2]);
   }
   // Automatic vehicle groups share one frontage. A late arrival takes an
   // open position off the congested bend; the driver may close in again once
   // a berth opens. Never redirect an explicit player coordinate or a return.
   const vehiclePost=standing&&s.battle&&standing.autoSector&&u.k!==2&&!u.manualOrder;
   const retry=vehiclePost&&automaticDriver(s,u,standing,job.mode,queue)?standing.retries||0:0;
   const depth=vehiclePost&&(!standing.post||retry)&&vehicleSupport(P,s,u,goal,r,reserved,retry);
   if(depth)centre=depth;
   // Prefer wide spacing. A crowded objective still needs a legal destination.
   // Keep resting groups off a narrow link when the assigned sector has a
   // nearby clearing. Relax the requirement before giving up on a legal post.
   const staging=sector&&standing.duty!=='入点'&&!standing.relayPost;
   const direct=sector&&standing.directPost&&standing.duty==='入点';
   // A crew may tighten its spacing with friendly infantry at the edge of
   // a work site. Vehicles retain the full clearance required for a berth.
   const ranges=work?[Infinity,8**2,4**2]:direct?[10**2,8.2**2,7.5**2]:standing&&s.battle&&u.k===2?[13.6**2,10**2,8.2**2]:[Infinity];
   Object.assign(cursor,{centre,sector,reserved,retry,staging,ranges});
  }
  const {centre,sector,reserved,retry,staging,ranges}=cursor;
  let index=0;
  for(const limit of ranges)for(const [dx,dz] of standing&&s.battle?extended:spiral){
   if(back&&(dx||dz)||units.length===1&&!standing&&Math.hypot(dx,dz)>18)break;
   // The pending candidate already passed its clearance checks. Only new
   // candidates consult the current geometry and objective assignment.
   if(++index<cursor.index)continue;
   const a=centre[0]+dx,b=centre[1]+dz;
   if(index!==cursor.index){
    if(sector){
     const d=(a-x)**2+(b-z)**2;
     if(standing.duty==='入点'?d>(s.rules.radius-2)**2:d<(s.rules.radius+1)**2)continue;
    }
    if(!P.clear(a,b,r))continue;
    if(!back&&reserved.some(([x,z,min])=>(a-x)**2+(b-z)**2<(work&&min===vehicleGap2?min:Math.min(min,limit))))continue;
    if(work&&!workReach(P,s,work,a,b))continue;
    if(sector&&standing.directPost&&!P.segment(a,b,x,z,r))continue;
    if(sector&&standing.duty==='入点'&&P.hit(a,P.height(a,b)+1.7,b,x,P.height(x,z)+1.7,z,s.damage))continue;
    if((cursor.attempts>=2||sector)&&P.connected&&!P.connected(...origin,a,b,r))continue;
    if(staging&&limit>8.2**2&&postRoom(P,a,b)<(limit>10**2?6:4))continue;
    cursor.index=index;
   }
   if(!cursor.direct){
    const path=yield* find(a,b);
    if(path?.length&&(!work||workReach(P,s,work,...path.at(-1)))){
     layTrail(layer,s.time,origin,path);
     return path;
    }
    if(++cursor.attempts<(retry?2:3))continue;
   }
   // Last resort: an unweighted search can resolve a heavily congested junction.
   if(u.k!==2&&!retry){
    cursor.direct=true;
    const direct=yield ()=>grid(a,b);
    if(direct?.length){layTrail(layer,s.time,origin,direct);return direct}
   }
   return null;
  }
  return null;
 }
 // Keep a signed route and its remaining stops together. The normal
 // fallback in the simulator only knows a single destination. An active
 // itinerary retries this exact leg or waits for explicit resumption.
 function pauseBlocked(s,u){
  const steps=u.march15,serial=u.serial15;
  cancel(s,u);u.path=[];u.paused15=steps;
  if(serial)u.serial15=serial;
  u.mode='hold';u.blocked15=u.routeFailed=true;u.wait=u.v=0
 }
 function repair(u){
  const r=routeRecord(u);
  if(!r||!r.end)return false;
  if(!u.march15?.length){
   if(r.task)retryRoute(u,r.now);
   return false
  }
  r.repair=retryRoute(u,r.now);
  u.v=u.wait=0;return true
 }
 function serviceRepair(s,u,r){
  if(r.repair>s.time||u.pending||u.engage>=0||u.contact>=0)return;
  const end=r.end,stop=u.path.indexOf(end);
  if(stop<0||r.recovery?.failures>3){pauseBlocked(s,u);return}
  if(!local(s.u))return;
  const radius=equipment[u.k].r;
  const path=P.route?.(u.x,u.z,...end,radius);
  if(validPath(path)&&dist(path.at(-1),end)<.01){
   path[path.length-1]=end;
   // Reopening the old road is a valid retry, but an identical proposal
   // earns no clock reset and is never counted as an effective detour.
   renewTrial(r);reviseRoute(u,s.time,stop+1,path,'retry');
   delete r.repair;return
  }
  r.repair=retryRoute(u,s.time)
 }
 function pump(s){
  const q=context(s),wall=timings.get(q),begin=clock();
  q.last=0;q.local=0;wall.astarStep=0;q.wide=false;
  advanceHeat(q,s);
  for(const u of s.u){
   if(!live(u)){if(u&&(u.pending||u.regroup||groups.has(u)))cancel(s,u);continue}
   if(u.march15&&!u.path.length){
    const links=groups.get(u);
    if(links){for(const leg of links)legDone(u,leg.tag15);groups.delete(u)}
   }
   u.regroup=false;const leg=active(u);
   // Temporarily detach stationary members from the speed reference.
   // Ordinary turns, pauses and short waits keep the original spacing.
   const prev=trackRoute(u,s.time,leg?.end||u.path.at(-1));
   if(!prev.task&&s.tasks?.[u.i]){prev.task=s.tasks[u.i];prev.zone=prev.task.zone}
   if(prev.repair){serviceRepair(s,u,prev);continue}
   if(prev.stalled){
    const job=s.tasks?.[u.i],z=s.zones?.[job?.zone],q=prev.recovery;
    // Permission to try a different route must expire even if a different
    // local traffic rule asks to hold the same stationary marker again.
    const delay=u.flowing?14:8;
    const stale=q?.attempts>=2&&s.time-q.until>delay;
    if(s.battle&&z&&!u.manualOrder&&!u.march15&&!u.paused15&&!u.serial15&&
       !(u.brakeUntil>s.time||u.waitLine>s.time&&!stale)&&u.engage<0&&!u.pending&&!u.jobSite&&!u.infil&&
       u.contact<0&&s.time-prev.time>delay&&Math.hypot(u.x-z.x,u.z-z.z)>s.rules.radius+6){
     const at=retryRoute(u,s.time);
     cancel(s,u);u.path=[];u.v=0;u.wait=0;job.next=at;delete job.post;job.retries=(job.retries||0)+1;
     prev.end=null;prev.task=job;prev.zone=job.zone;bindRoute(u,prev)
    }
   }
  }
  // A whole-army order can fill all three slots for many ticks. If a
  // driver was turned away, reserve one slot through the staggered retry
  // window. Release it on use or after three ticks. Both queues still run.
  const quota=Math.max(0,(q.localMiss?2:3)-q.last);
  if(q.localMiss)q.localMiss--;
  let deferred;
  for(let turn=0;turn<quota;turn++){
   let jobs=q.jobs[q.turn];
   if(!jobs.length)jobs=q.jobs[1-q.turn];
   const job=jobs[0];if(!job||job===deferred)break;
   const {u,batch,mode,queue,joint}=job;q.turn=1-u.t;
   if(!live(u)||s.u[u.i]!==u){jobs.shift();u.pending=false;continue}
   if(!job.gen){job.gen=plan(job,s,q);job.next=job.gen.next()}
   if(!job.next.done){
    q.requests++;q.last++;
    const result=job.next.value();
    job.next=job.gen.next(result);
    // Do not flood the same inaccessible area three times in one tick.
    // The other side can still spend its turn on an independent order.
    if(!job.next.done&&!result?.length&&!deferred&&automaticDriver(s,u,s.tasks?.[u.i],mode,queue))deferred=job;
   }
   if(!job.next.done)continue;
   jobs.shift();u.pending=jobs.some(j=>j.u===u);
   const path=job.next.value;
   // Multi-tick searches can finish beyond a bend. Never link a new route
   // through a wall. A failed transfer retries from the current location.
   if(!validPath(path)||job.carry&&P.segment&&!P.segment(u.x,u.z,...path[0],equipment[u.k].r)){
    if(job.carry){u.path=[];u.v=0;u.wait=0;u.mode='hold'}
    if(job.tag15&&u.march15){
     // A failed leg cannot be silently counted as reached. Suspend the
     // uncompleted orders, even when two stops share one coordinate.
     pauseBlocked(s,u);
     q.failed++;continue
    }
    const task=s.tasks?.[u.i];
    if(task&&s.battle){
     task.retries=(task.retries||0)+1;
     const factor=automaticDriver(s,u,task,mode,queue)?2**Math.min(3,task.retries-1):1;
     task.next=retryRoute(u,s.time,1.5*factor+u.i%3*.27)
    }
    if(!task&&!queue&&!job.back&&['push','move'].includes(mode)&&!u.jobSite&&!u.infil&&(u.recoveries||0)<3){
     u.retryOrder={goal:job.dest,command:mode,issuer:u.command16?.id,at:s.time+.4+.21*(u.i%4)}
    }
    legDone(u,job.tag15);
    q.failed++;u.routeFailed=true;continue
   }
   q.completed++;u.routeFailed=false;delete u.retryOrder;
   const a=s.tasks?.[u.i],goal=s.zones?.[a?.zone],endpoint=path.at(-1);
   if(goal&&batch.x===goal.x&&batch.z===goal.z&&!u.evading){
    a.post={zone:a.zone,x:endpoint[0],z:endpoint[1]};a.retries=0;
   }
   const append=queue&&u.path.length;
   let links=append?groups.get(u)||[]:[];
   if(append&&!links.length)links.push({joint:false,end:u.path.at(-1),mode:u.mode});
   links.push({batch,joint,end:path.at(-1),mode,...(job.tag15?{tag15:job.tag15}:{})});
   groups.set(u,links);
   installRoute(u,s.time,path,mode,append,a)
  }
  q.peak=Math.max(q.peak,q.last);wall.ms=clock()-begin;wall.maximum=Math.max(wall.maximum,wall.ms);
  return stats(s);
 }
 function local(all,wide=false){
  const q=byRoster.get(all);
  if(!q)return true;
  if(wide&&q.wide)return false;
  if(q.last>=3){q.localMiss=3;return false}
  if(wide)q.wide=true;
  q.localMiss=0;
  q.last++;q.local++;q.requests++;q.peak=Math.max(q.last,q.peak);return true;
 }
 function active(u){
  const links=groups.get(u);
  if(!links||!u.path.length)return;
  while(links.length>1&&!u.path.includes(links[0].end)){
   legDone(u,links.shift().tag15);u.mode=links[0].mode;
  }
  return links[0];
 }
 function pace(u,speed){
  u.regroup=false;
  const leg=active(u);if(!leg?.joint)return speed;
  const b=leg.batch;
  const peers=b.units.filter(v=>live(v)&&v.army===u.army&&active(v)?.batch===b&&
   v.engage<0&&v.wait<1.1&&!routeRecord(v)?.stalled);
  const tank=peers.find(v=>v.group===u.group&&v.k===1);
  if(!tank||Math.hypot(u.x-b.x,u.z-b.z)<31)return speed;
  const ahead=v=>(v.x-tank.x)*b.fx+(v.z-tank.z)*b.fz;
  const foot=peers.find(v=>v.group===u.group&&v.k===2);
  let pace=speed;
  // A theatre command sends the vehicles in formation on long transfers.
  // Regroup on the approach. Hand-drawn moves still synchronize from the start.
  if(u.k===1&&foot&&(b.tasks?.[u.i]?.front==null||Math.hypot(u.x-b.x,u.z-b.z)<82)&&ahead(foot)<-15&&foot.engage<0)pace=Math.max(speed*.62,equipment[2].v+1.2+.05*(ahead(foot)+15));
  if(u.k===0||u.k===3){
   const gap=ahead(u)-offsets[u.k];
   pace=Math.min(pace,Math.max(speed*.58,(tank.v||speed*.65)-.35*gap));
  }
  if(u.k!==2&&peers.some(v=>v.k===1&&v.group!==u.group&&ahead(v)<-45))pace=Math.min(pace,speed*.78);
  u.regroup=pace<speed*.72;
  return pace;
 }
 function assign(units,x,z,form='auto',all=[],queue=false){
  const result=new Map();if(!units.length)return result;
  const selected=new Set(units.map(u=>u.i));
  const roster=all.length?all:units;
  const s={u:[],time:0};
  for(let u of roster)if(live(u))s.u[u.i]={...u,path:[...u.path]};
  const movers=s.u.filter(u=>selected.has(u.i));
  const old=new Map(movers.map(u=>[u.i,queue?u.path.length:0]));
  const accepted=enqueue(s,movers,x,z,form,queue);
  while(stats(s).queued)pump(s);
  for(let u of movers){
   if(!accepted.includes(u.i))continue;
   let path=u.path.slice(old.get(u.i));
   if(path.length)result.set(u.i,{x:path.at(-1)[0],z:path.at(-1)[1],path});
  }
  return result;
 }
 // Clone this record and s together. Job batches share unit references,
 // and the identity of an endpoint in u.path selects the current order.
 // Only plain data crosses a save boundary. Rebind the current search
 // to this match at its next yield. Older saves have no saved cursor.
 function routeState(s){
  const q=context(s);
  const jobs=q.jobs.map(team=>team.map(({gen,next,...job})=>job));
  const units=[];
  for(const u of s.u)if(u&&(groups.has(u)||routeRecord(u)))
   units.push([u,groups.get(u),routeRecord(u)]);
  return {queue:{...q,jobs},units}
 }
 function restoreRoutes(s,record){
  games.delete(s);
  const q=context(s);
  for(const u of s.u)if(u){
   u.pending=false;groups.delete(u);bindRoute(u)
  }
  if(!record?.queue)return;
  const {jobs}=record.queue;
  // Old saves included profiling numbers. Restore only known queue
  // properties and keep the new instance's default for missing fields.
  for(const k of Object.keys(q))if(k!=='jobs'&&Object.hasOwn(record.queue,k))q[k]=record.queue[k];
  for(const [u,links,progress] of record.units){
   if(!live(u)||s.u[u.i]!==u)continue;
   if(links?.length)groups.set(u,links);
   if(progress)bindRoute(u,progress)
  }
  for(const team of jobs)for(const job of team){
   const u=job.u;
   if(!live(u)||s.u[u.i]!==u)continue;
   q.jobs[u.t].push({...job});u.pending=true
  }
 }
 return {enqueue,cancel,pump,repair,pending,stats,local,pace,assign,active,routeState,restoreRoutes};
}
