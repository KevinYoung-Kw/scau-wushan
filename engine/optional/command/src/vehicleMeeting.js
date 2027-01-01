// SPDX-License-Identifier: MIT
import {available} from './sectorCommand.js';
import {sweep} from './vehicleTurnout.js';
import {reviseRoute,routeRecord} from './routeTransaction.js';
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
const point=u=>[u.x,u.z];
function free(s,u,zone){
 const a=s.tasks?.[u.i];
 return s.u[u.i]===u&&u.k!==2&&!u.hidden&&!u.heldBack&&u.lock<0&&u.sup<35&&!u.lostLinkAt&&
  !u.routeFailed&&!u.retryOrder&&!u.serial15&&!u.march15&&!u.paused15&&
  a?.kind==='zone'&&a.zone===zone&&a.post?.zone===zone&&a.autoSector===true&&
  !a.duty&&a.handoff==null&&a.held==null&&available(s,u)
}
function course(start,path){
 const points=[];
 let p=start,left=24;
 for(const q of path){
  if(points.length>=12)return;
  const d=distance(p,q);
  if(d>=left-.01){
   const join=d<left+.2?q:[p[0]+(q[0]-p[0])*left/d,p[1]+(q[1]-p[1])*left/d];
   points.push(join);
   return points
  }
  points.push(q);left-=d;p=q
 }
}
// Plan three successive moves before starting the first. Enlarge the
// moving body for every pivot and straight section, including the exit.
function plan(P,u,v,m,o,post,parked,hull,damage,overlap){
 const start=point(u),park=point(v),path=course(start,u.path);
 if(!path||path.length>12)return;
 const anchor=parked?[post.x,post.z]:v.path[0],d=distance(anchor,park);
 // A long straight may have no intermediate node near the obstruction.
 // Aim from the section the yielding driver can actually reach.
 const centre=parked||d<=7?anchor:park.map((x,i)=>x+(anchor[i]-x)*6/d);
 const rejoin=!parked&&course(park,v.path);
 if(!parked&&(!rejoin||rejoin.length>8))return;
 let budget=600;
 function line(p,yaw,points,body,other){
  const pad={...body,r:body.r+.24,length:body.length+.48};
  const clear=(x,z,a,m,D)=>--budget>=0&&!overlap(x,z,a,pad,other)&&hull(x,z,a,m,D);
  for(const q of points){
   yaw=sweep(P,body,clear,damage,p,q,yaw);
   if(yaw===undefined)return;
   p=q
  }
  return {k:body===m?u.k:v.k,x:p[0],z:p[1],yaw}
 }
 for(const yaw of parked?[0]:[0,.25,-.25])for(const length of parked?[1.5,4.5,7.5]:[7.5]){
  const back=[u.x-length*Math.sin(u.yaw+yaw),u.z-length*Math.cos(u.yaw+yaw)];
  const waiting=line(start,u.yaw,[back],m,v);if(!waiting)continue;
  // Remain within the six-metre post radius, or take a short
  // shoulder beyond the conflict and rejoin the original leg.
  const span=parked?5.85:15-distance(park,centre);
  for(const turn of parked?[0,1,-1,2,-2]:[0,.4,-.4]){
   if(budget<=0)return;
   const b=v.yaw+turn*Math.PI/12;
   const bay=[centre[0]+span*Math.sin(b),centre[1]+span*Math.cos(b)];
   if(distance(park,bay)>18||!P.clear(...bay,o.r))continue;
   const pulled=line(park,v.yaw,[bay],o,waiting);if(!pulled)continue;
   const exit=line(back,waiting.yaw,[start,...path],m,pulled);
   if(!exit)continue;
   if(parked)return {back,bay,start,skip:0,entry:[bay]};
   const join=rejoin.at(-1),skip=rejoin.length-1;
   if(!line(bay,pulled.yaw,[join],o,exit)||!P.segment(...join,...v.path[skip],o.r))continue;
   return {back,bay,start,skip,entry:join===v.path[skip]?[bay]:[bay,join]}
  }
 }
}
// A stationary post beside the next junction can be inside the broad
// neighbourhood but outside both manoeuvres. The through vehicle never
// travels farther than its preview (including the join tolerance). Both
// ends of the parked driver's stroke stay in the same post circle.
function separatePost(s,w,u,post,m,o,equipment){
 const assigned=s.tasks?.[w.i]?.post;
 if(!assigned||w.v||w.mode!=='hold'||w.path.length||w.pending||w.retryOrder||w.routeFailed||
    Math.hypot(w.x-assigned.x,w.z-assigned.z)>6)return false;
 // Include the driver's standard 10 cm padding on both bodies as
 // well as the extra clearance reserved during a planned manoeuvre.
 const shape=equipment[w.k],radius=Math.hypot(shape.r+.10,shape.length*.5+.10);
 const envelope=b=>radius+Math.hypot(b.r+.24+.10,b.length*.5+.24+.10);
 return Math.hypot(w.x-u.x,w.z-u.z)>24.2+envelope(m)&&
  Math.hypot(w.x-post.x,w.z-post.z)>6+envelope(o)
}
// A shared, short-lived reservation for an isolated pair on the same
// automatic transfer. Store only plain links already in the save graph.
export function beginMeeting(P,nav,a,memory,equipment,hull,damage,overlap){
 const {u,other:v,now,history:h,meet:s,m}=a;
 const o=equipment[v.k],parked=!v.path.length,t=s.tasks?.[u.i],zone=s.zones?.[t?.zone];
 if(!zone||!s.battle||u.t!==v.t||h.meeting||h.meetAfter>now||memory.get(v.path)?.meeting||
    u.v>.12||v.v>.12||u.mode!=='push'||!free(s,u,t.zone)||!free(s,v,t.zone)||
    Math.hypot(u.x-zone.x,u.z-zone.z)<s.rules.radius+10||
    Math.hypot(v.x-zone.x,v.z-zone.z)<s.rules.radius+10||
    (nav.active(u)?.end||u.path.at(-1))!==u.path.at(-1)||
    distance(point(u),u.path.at(-1))<30||distance(point(u),point(v))>13)return;
 const post=s.tasks[v.i].post;
 if(parked){
  if(a.kind!=='follow'||v.mode!=='hold'||Math.hypot(v.x-post.x,v.z-post.z)>6)return
 }else if(a.kind!=='opposite'||v.mode!=='push'||v.path.length<2||(nav.active(v)?.end||v.path.at(-1))!==v.path.at(-1)||
    m.length<o.length||m.length===o.length&&u.i<v.i)return;
 h.meetAfter=now+.25;
 for(const w of s.u)if(w&&w!==u&&w!==v&&w.t===u.t&&w.k!==2&&!w.dead&&!w.out&&!w.hidden&&
    Math.hypot(w.x-u.x,w.z-u.z)<36&&(!parked||!separatePost(s,w,u,post,m,o,equipment)))return;
 if(!nav.local(s.u,true))return;
 h.meetAfter=now+4;
 const p=plan(P,u,v,m,o,post,parked,hull,damage,overlap);
 if(!p||!reviseRoute(u,now,0,[p.back,p.start],'yield-turn'))return;
 let g=memory.get(v.path);
 if(!g)memory.set(v.path,g={next:0,tries:0,by:-1});
 Object.assign(p,{u,v,parked,zone:t.zone,lead:t.post,post,up:u.path,vp:v.path,tu:t,tv:s.tasks[v.i],
  ua:u.entryAt,va:v.entryAt,epoch:s.terrainEpoch,at:now,until:now+22,phase:0,
  cu:routeRecord(u)?.changes,cv:routeRecord(v)?.changes});
 h.meeting=g.meeting=p;
 u.v=0;reserve(p,now);
 return true
}
function reserve({u,v},now){
 u.waitLine=Math.max(u.waitLine||0,now+.35);
 v.waitLine=Math.max(v.waitLine||0,now+.35)
}
function advance(s,p,memory){
 const {u,v,parked,zone,lead,post,up,vp}=p;
 const atBay=distance(point(v),p.bay)<.01;
 if(!s.battle||s.time<p.at||s.time>p.until||u.entryAt!==p.ua||v.entryAt!==p.va||p.epoch!==s.terrainEpoch||
    u.t!==v.t||u.mode!=='push'||v.mode!==(parked?'hold':'push')||!free(s,u,zone)||!free(s,v,zone)||
    s.tasks[u.i]!==p.tu||s.tasks[v.i]!==p.tv||p.tu.post!==lead||p.tv.post!==post||
    u.path!==up||v.path!==vp&&!(parked&&p.phase&&atBay&&!v.path.length)||
    routeRecord(u)?.changes!==p.cu||routeRecord(v)?.changes!==p.cv)return false;
 // First hold the yielding crew until the reverse has completed.
 // Then let it pull into the bay while the other driver waits.
 if(!p.phase&&u.path[0]===p.start){
  if(distance(point(u),p.back)>.01||!reviseRoute(v,s.time,p.skip,p.entry,parked?'vacate':'give-way'))return false;
  p.cv=routeRecord(v).changes;p.phase=1
 }
 if(p.phase===1&&atBay&&v.path[0]!==p.bay)p.phase=2;
 if(p.phase===2&&distance(point(u),p.start)>14){
  // Let the waiting hull accelerate through the first metre before
  // returning to the ordinary no-progress timeout.
  if(!parked){
   const h=memory.get(vp);
   v.waitLine=Math.max(v.waitLine||0,s.time+2);
   if(h){h.corner=p.entry[1]||vp[0];h.clearBy=s.time+5}
  }
  return false
 }
 reserve(p,s.time);
 return true
}
export function currentMeeting(s,u,memory){
 const h=memory.get(u.path),p=h?.meeting;if(!p)return;
 if(p.tick!==s.time){p.tick=s.time;p.done=!advance(s,p,memory)}
 if(p.done){delete h.meeting;h.by=-1;return}
 return {other:u===p.u?p.v:p.u,waiting:(p.phase===1)===(u===p.u)}
}
