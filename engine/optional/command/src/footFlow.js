// SPDX-License-Identifier: MIT
import {escapeLanes,mergeAhead,sideLane,tailAhead} from './footTraffic.js';
import {available,delegated} from './sectorCommand.js';
import {reviseRoute,routeRecord} from './routeTransaction.js';
import {reserveCorridor,passagePace,followFile,openCycles} from './footCorridor.js';
import {separate} from './footGate.js';
// Moving queues are local to the match. Look at the next part of the
// current order only. A second order can send the squad back the other way.
const sq=(x,z)=>x*x+z*z;
// An automatic retry can enter the road network by walking back and
// forth over the same two points. Only shorten a repeated turn. A fresh
// approach or a turn on another route keeps its original entry point.
function joinEdge(P,s,u,end){
 const [p,q]=u.path;
 if(!q||p===end||!(u.trail?.length>=4)||!available(s,u)||u.mode!=='push'||
    u.march15||u.paused15||u.serial15||u.men.some(m=>m.hp&&m.avoid?.until>s.time))return;
 const a=u.trail.at(-4),b=u.trail.at(-3),c=u.trail.at(-2),last=u.trail.at(-1);
 if(sq(a.x-c.x,a.z-c.z)>.6**2||sq(b.x-last.x,b.z-last.z)>.6**2||
    sq(p[0]-c.x,p[1]-c.z)>1.3**2)return;
 const dx=p[0]-u.x,dz=p[1]-u.z,ex=q[0]-p[0],ez=q[1]-p[1];
 const d=sq(dx,dz),length=sq(ex,ez),dot=dx*ex+dz*ez;
 if(d>3**2||length<d||dot>=0||dot*dot<.995*d*length||
    !P.segment(u.x,u.z,...q,.4))return;
 reviseRoute(u,s.time,1,[],'foot-join')
}
function preview(u,end){
 const samples=[];
 let x=u.x,z=u.z,d=0,next=0;
 for(let i=0;i<Math.min(32,u.path.length);i++){
  const p=u.path[i],dx=p[0]-x,dz=p[1]-z,l=Math.hypot(dx,dz);
  if(l>.001){
   const fx=dx/l,fz=dz/l;
   for(;next<d+l;next+=6){
    samples.push({x:x+fx*(next-d),z:z+fz*(next-d),fx,fz,d:next});
    if(next>=54)return samples
   }
   d+=l
  }
  if(p===end)break;
  x=p[0];z=p[1]
 }
 return samples
}
// Ray widths use the infantry clearance mask, including temporary works.
// A long wall with a free shoulder is not a bottleneck. A single blocked
// probe can be a tree or the inside corner of a street.
function neck(P,samples){
 let prev=0;
 for(const p of samples){
  const {x,z,fx,fz}=p;
  const open=d=>P.segment(x,z,x+d*fz,z-d*fx,.4);
  let narrow=0;
  if(!open(6)&&!open(-6)){
   narrow=!open(1.65)&&!open(-1.65)?2:1;
   if(prev)return {gate:p,entry:p.d-6,single:prev===2&&narrow===2}
  }
  prev=narrow
 }
 return null
}
// Measure along bends, then verify the lateral connection. Two columns can
// be metres apart in plan view, yet on different levels or behind a wall.
function project(P,samples,v){
 let nearby=null,error=5.6**2;
 for(const p of samples){
  const dx=v.x-p.x,dz=v.z-p.z;
  if(sq(dx,dz)>11**2)continue;
  const along=dx*p.fx+dz*p.fz,d=p.d+along;
  if(along< -3.5||along>6||d<-.2)continue;
  const e=(dx*p.fz-dz*p.fx)**2+Math.max(0,Math.abs(along)-3)**2;
  if(e>=error||!P.segment(p.x,p.z,v.x,v.z,.4))continue;
  nearby={d,fx:p.fx,fz:p.fz};error=e
 }
 return nearby
}
// On a bend two squads can each see the other as in front. Project a
// nearby pair onto the same axis, chosen from both routes beyond the
// bend. A tie uses the stable slot number on either team.
function orderAlong(u,a,v,b){
 const p=a.samples[2]||a.samples.at(-1),q=b.samples[2]||b.samples.at(-1);
 if(!p||!q)return;
 const fx=p.x-u.x+q.x-v.x,fz=p.z-u.z+q.z-v.z,l=Math.hypot(fx,fz);
 if(l<5)return;
 const d=((v.x-u.x)*fx+(v.z-u.z)*fz)/l;
 return Math.abs(d)<.65?(u.i<v.i?-1:1):d
}
// Compare distances to the first common section. This handles two groups
// arriving from separate streets where neither is on the other's line yet.
function approach(P,v,end,gate,limit){
 let x=v.x,z=v.z,d=0;
 for(let i=0;i<Math.min(32,v.path.length)&&d<limit;i++){
  const p=v.path[i],dx=p[0]-x,dz=p[1]-z,l=Math.hypot(dx,dz);
  if(l>.001){
   const fx=dx/l,fz=dz/l,dot=gate.fx*fx+gate.fz*fz;
   const to=(gate.x-x)*fx+(gate.z-z)*fz;
   if(Math.abs(dot)>.65&&to>=-.5&&to<=l+.5&&to+d<limit){
    const a=x+fx*to,b=z+fz*to;
    if(sq(a-gate.x,b-gate.z)<4.4**2&&P.segment(a,b,gate.x,gate.z,.4))return {d:d+to,dot}
   }
   d+=l
  }
  if(p===end)break;
  x=p[0];z=p[1]
 }
}
// The cursor can already be outside with most of its file still inside.
// Check the motion of actual occupants across the entrance. The short
// grace period expires even if a survivor stops there or changes orders.
function exiting(P,v,{x,z,fx,fz}){
 for(const m of v.men)if(m.hp&&m.vx*fx+m.vz*fz<-.12){
  const dx=m.x-x,dz=m.z-z,d=dx*fx+dz*fz;
  if(d>=-6&&d<=20&&Math.abs(dx*fz-dz*fx)<2.5&&P.segment(x,z,m.x,m.z,.32))return true
 }
 return false
}
function speedLimit(P,s,u,a,records,drain){
 const {link,samples,merge}=a;
 const p0=samples[0];
 const through=!link.entry&&!link.single&&a.task&&u.mode==='push'&&available(s,u)&&
  !merge?.exiting&&!(a.clearBy>s.time);
 let blocked=false,backed=false;
 // Give the last members time to clear after their cursor leaves the link.
 let cap=link.entry>0&&a.clearBy>s.time?.24:Infinity;
 for(const v of s.u){
  if(!v||v===u||v.t!==u.t||v.dead||v.out||v.hidden||!v.men)continue;
  const dist=sq(v.x-u.x,v.z-u.z);
  if(link.single&&link.entry>0&&a.clearBy>s.time&&dist<90**2&&exiting(P,v,link.gate))
   a.clearBy=Math.max(a.clearBy,s.time+2.4);
  if(!v.path?.length)continue;
  if(dist>120**2)continue;
  let p=dist<=61**2&&project(P,samples,v);
  const other=records.get(v);
  // Check that a packed approach behind this file reaches its lane.
  // A nearby parallel street, or an evacuation, cannot open the gate.
  const next=other?.merge;
  if(through&&!blocked&&!backed&&next&&!next.exiting&&next.n>=16&&next.groups>=3&&dist<35**2&&
     other.path===v.path&&available(s,v)&&
     (u.x-v.x)*p0.fx+(u.z-v.z)*p0.fz>0&&
     sq(next.x-u.x,next.z-u.z)<19**2&&P.segment(next.x,next.z,u.x,u.z,.4))backed=true;
  // Stage the farther of two files approaching the same busy junction.
  if(merge&&merge.groups>=3&&merge.d>=12&&u.inFile&&next&&dist<40**2&&
     (next.d<merge.d||next.d===merge.d&&v.i<u.i)&&sq(merge.x-next.x,merge.z-next.z)<14**2&&
     P.segment(merge.x,merge.z,next.x,next.z,.32))a.meter=true;
  if(link.entry>0&&other?.link&&v.engage<0){
   const join=approach(P,v,other.end,link.gate,110);
   if(join?.dot<0){
    // Keep clearing the link once inside. At opposite entrances the first
    // arrival has priority, with a slow advance as a safety release.
    if(!other.link.entry||other.since<a.since||other.since===a.since&&v.i<u.i){
     cap=Math.min(cap,.24);a.yielding=true;
     const seconds=link.single?1.2:.64;
     a.clearBy=Math.max(a.clearBy,s.time+3+seconds*v.people)
    }
    continue
   }
   if(join&&!p)p={d:link.gate.d-join.d,fx:link.gate.fx,fz:link.gate.fz}
  }
  if(!p)continue;
  if(other&&dist<13**2)p.d=orderAlong(u,a,v,other)??p.d;
  if(p.d<-.2||p.d<=.2&&v.i>u.i)continue;
  const alignment=p.fx*Math.sin(v.yaw)+p.fz*Math.cos(v.yaw);
  if(p.d<14&&alignment<.3)blocked=true;
  if(alignment<.3)continue; // Do not make oncoming files wait for each other.
  let n=0,tail=0;
  for(const m of v.men)if(m.hp){
   n++;tail+=Math.min(16,Math.max(0,(v.x-m.x)*p.fx+(v.z-m.z)*p.fz))
  }
  if(!n)continue;
  // Leave a longer interval behind a stretched file. A dispersed survivor
  // far behind the group must not hold up the entire column.
  const gap=6+Math.min(15,n)*(link.single?1.23:.8)+Math.min(15,u.people)*.29+tail/n*.64;
  const pace=v.v*alignment+(p.d-gap)*.18;
  if(p.d<gap*.8)a.ahead++;
  if(p.d<6||alignment<.6||v.engage>=0)blocked=true;
  cap=Math.min(cap,Math.max(0,pace))
 }
 if(backed&&!blocked&&a.ahead>0&&a.ahead<=2)drain.add(u);
 return link.single&&link.entry>0&&a.clearBy>s.time?Math.min(cap,.14):cap
}
// Leave the mouth of the passage open for the first column to exit.
// At most one checked pull-off per order. Never delete a queued waypoint.
function shoulder(P,s,u,a,records){
 if(a.shoulder||a.bayAt>s.time||a.link.entry>36||!available(s,u)||u.mode!=='push'||
    u.march15||u.paused15||u.serial15)return;
 a.bayAt=s.time+2;
 const {x,z,fx,fz}=a.link.gate;
 const lateral=(u.x-x)*fz-(u.z-z)*fx;
 if(Math.abs(lateral)>=10)return;
 const sign=lateral<0?-1:1;
 for(const n of [16,-16,10,-10]){
  const d=n*sign-lateral;
  if(Math.abs(d)<3||Math.abs(d)>18)continue;
  const p=[u.x+d*fz-4*fx,u.z-d*fx-4*fz];
  if(!P.segment(u.x,u.z,...p,.4)||!P.segment(...p,u.x,u.z,.4))continue;
  if(s.u.some(v=>{
   if(!v||v===u||v.t!==u.t||v.dead||v.out||v.hidden)return false;
   const bay=records.get(v)?.shoulder;
   return sq(v.x-p[0],v.z-p[1])<11**2||bay&&bay===v.path?.[0]&&sq(bay[0]-p[0],bay[1]-p[1])<13**2
  }))continue;
  const path=P.segment(...p,...u.path[0],.4)?[p]:[p,[u.x,u.z]];
  if(!reviseRoute(u,s.time,0,path,'foot-shoulder'))return;
  a.shoulder=p;a.cap=Infinity;
  return
 }
}
export function footFlow(P,nav){
 const records=new WeakMap(),refresh=[],drain=new Set();
 const meeting=[],delays=[[],[]];
 function update(s){
  if(!s.battle)return;
  escapeLanes(P,s);
  refresh.length=0;
  // Only stopped friendly vehicles on a current leg can close a crossing.
  // Derive the delay from measured progress, including failed retries.
  meeting.length=delays[0].length=delays[1].length=0;
  for(const u of s.u){
   if(!u?.men){
    if(u&&u.k!==2&&!u.out&&!u.dead&&!u.hidden&&u.path?.length&&Math.abs(u.v)<.3){
     const entry=routeRecord(u);
     const since=entry?.recovery?.since??entry?.time;
     if(s.time-since>=5)delays[u.t].push(u)
    }
    continue
   }
   if(u.dead||u.out||u.hidden||u.infil||u.jobSite){
    u.counter16=u.corridor16=u.flowing=false;records.delete(u);continue
   }
   const old=records.get(u);
   const task=s.tasks?.[u.i]?.autoSector&&delegated(s,u)?s.tasks[u.i]:null;
   // An automatic retry clears the path for a tick and replaces the end
   // object. It has not moved the file or given it another assignment.
   const retry=task&&old?.task===task&&old.zone===task.zone&&old.assigned===task.since&&
    old.until+2>s.time&&u.engage<0&&!(u.contact>=0||u.brakeUntil>s.time);
   if(!u.path.length){
    u.counter16=u.corridor16=u.flowing=false;
    if(!retry||!(u.pending||task.retries))records.delete(u);
    else old.retrying=true;
    continue
   }
   const end=nav.active(u)?.end||u.path.at(-1);
   if(task&&old?.end!==end)joinEdge(P,s,u,end);
   const interrupted=old?.rear&&(u.march15||u.paused15||u.serial15||
    old.zone!==task?.zone||old.assigned!==task?.since||
    u.men.some(m=>m.hp&&(m.avoid||m.aiming||m.cover)));
   if(old&&!interrupted&&old.path===u.path&&old.end===end&&old.until>s.time&&old.epoch===s.terrainEpoch&&
      (!old.slot&&!old.tail&&!old.following&&!old.rear||task===old.task&&available(s,u)&&u.mode==='push'))continue;
   const samples=preview(u,end),link=neck(P,samples);
   u.counter16=u.corridor16=false;
   const same=old?.end===end,bay=same&&old.shoulder;
   const unbroken=same&&task&&task===old.task&&old.zone===task.zone&&old.assigned===task.since;
   const side=same&&old.side;
   u.flowing=!!link||bay===u.path[0];
   const since=old?.link&&same?old.since:s.time;
   // Carry a release across a real retry only after the file has waited
   // long enough. A new turn or a replacement order earns no priority.
   const resume=retry&&old.retrying&&u.mode==='push'&&s.time-old.last.at>=6.4;
   const last=(same||resume)&&old.last;
   const mark=last&&sq(u.x-last.x,u.z-last.z)<1.3**2?last:{x:u.x,z:u.z,at:s.time};
   const a={path:u.path,end,until:s.time+.42+(u.i%5)*.053,epoch:s.terrainEpoch,
    samples,link,since,shoulder:bay,bayAt:same?old.bayAt:0,clearBy:same?old.clearBy:0,
    last:mark,cap:Infinity,ahead:0,nextSide:same?old.nextSide:0,
    convoyUntil:same&&old.convoyUntil>s.time?old.convoyUntil:0,
    pressureAt:unbroken&&old.slot?.peers>=6?old.pressureAt:undefined,
    retryDoor:unbroken&&old.retryDoor>s.time?old.retryDoor:0,
    missedDoor:unbroken&&old.missedDoor||0,
    shortGate:unbroken&&old.retryDoor>s.time?old.shortGate:null,
    exitUntil:unbroken&&old.exitUntil>s.time?old.exitUntil:0,
    side:side?.until>s.time&&(u.path[0]===side.turn||u.path[0]===side.exit||u.path[0]===side.goal)?side:null,
    task,zone:task?.zone,assigned:task?.since};
   if(bay!==u.path[0])a.merge=mergeAhead(P,s,u,a);
   // Keep the displacement clock while stationary, even if a few people
   // step outside the sample briefly and re-enter.
   if(a.merge){
    // A new route may enter a different queue. Credit only this stop.
    a.mergeAt=same&&old.merge?old.mergeAt:mark.at;
    if(same&&old.meter&&old.joinBy>s.time)a.joinBy=old.joinBy;
    // Do not start a second contact queue during the first step granted
    // by the preserved clock. Narrow and evacuation traffic keep priority.
    if(!same&&resume&&last===mark&&!link&&!a.merge.exiting)
     u.passUntil=Math.max(u.passUntil||0,s.time+1.5)
   }
   records.set(u,a);
   if(task&&!link&&!a.side)meeting.push(u);
   if(bay!==u.path[0])a.tail=tailAhead(P,s,u,a);
   if((link||a.merge||a.tail||u.inFile||a.exitUntil>s.time&&u.spreadBound>24)&&bay!==u.path[0])refresh.push(u)
  }
  // Publish all approaches before assigning priority. Reversing the order
  // in which the roster is scanned must not reverse the right of way.
  for(const u of meeting)separate(P,nav,s,u,records.get(u),records);
  meeting.length=0;
  for(const u of refresh){
   const a=records.get(u);
   if(a.link){
    a.cap=speedLimit(P,s,u,a,records,drain);
    a.slot=reserveCorridor(P,s,u,a,records);
    if(a.slot?.peers>=4)a.convoyUntil=s.time+28;
    u.corridor16=!!a.slot;
    u.counter16=a.slot?.opposing>=2&&a.slot.opposing*2>a.slot.peers
   }
  }
  openCycles(s,refresh,records);
  for(const u of refresh){
   const a=records.get(u);
   if(a.slot||a.tail){
    // Peers on the other feeder can be facing this file immediately
    // before the turn. They share this exit, so clear it in order.
    if(a.slot)a.cap=passagePace(s,u,a);
    if(a.tail){
     const approach=Math.max(a.tail.crossing||0,(a.tail.site.d-20)*.11);
     a.cap=Math.max(s.time-a.last.at>=8?.52:0,Math.min(approach,a.cap));
     u.flowing=u.corridor16=true
    }
    if(a.cap<.05){
     u.waitLine=Math.max(u.waitLine||0,a.until);
     u.lineAt=Math.max(u.lineAt||0,a.until)
    }
    continue
   }
   if(a.merge){
    // Three files can fill an open junction without a narrow gate. Stage
    // the incoming file before its front rank reaches the others. Keep
    // the exit clear and reuse the existing timed release below.
    const packed=!a.merge.exiting&&a.merge.d>=12&&a.merge.n>=16&&a.merge.groups>=3;
    if(packed){a.meter=true;u.flowing=true}
    if(!packed&&sideLane(P,nav,s,u,a,records)){a.cap=Infinity;continue}
    const t=s.time-a.mergeAt;
    // Match the moving tail after a short yield. Even if the crowd stays
    // put, release progressively instead of launching the next file into it.
    if(a.meter&&!a.merge.exiting){
     a.cap=Math.min(a.cap,Math.max(a.joinBy>s.time?.7:0,(a.merge.d-18)*.12))
    }else if(t<17||a.merge.exiting){
     const gap=a.merge.d-12;
     const limit=a.merge.exiting?Math.max(0,gap*.12):Math.max(0,(t-5)*.16,gap*.17+a.merge.pace*.42);
     a.cap=Math.min(a.cap,limit);
     // During a merge, let the formation use the shoulders behind its
     // lead rank. Otherwise the front ranks walk into the occupied gap
     // even as the squad waits to join the column.
     if(a.cap<.35)u.flowing=true
    }
   }
   // A same-direction file already in the throat cannot pull out and
   // retrace its steps without sending the tail back across the entrance.
   if(a.link&&(a.yielding||a.ahead>=2&&!a.meter&&a.link.entry>=12))shoulder(P,s,u,a,records);
   // A squad already through the entrance can pull its leading
   // ranks back into a packed approach on each stop. Use a slow
   // pace only with a clear gap ahead and a short, cohesive column.
   if(a.cap<.45&&drain.has(u)){
    const p=a.samples[0];
    let tail=0;
    for(const m of u.men)if(m.hp){
     if(m.avoid?.until>s.time||m.aiming||m.crawling){tail=u.people;break}
     if((u.x-m.x)*p.fx+(u.z-m.z)*p.fz>18)tail++;
    }
    if(tail*4<u.people)a.cap=.45;
   }
   // A common positive minimum speed compresses every queue into one
   // group. Let a follower stop, then release a short step if a leader
   // has not moved. The timeout is tied to displacement, not speed.
   if(a.cap<.14){
    if(s.time-a.last.at>=6.4){
     a.cap=.7;
     // Keep the turn past the 1.3 m displacement reset. A slower leader
     // or an evacuating file can still lower the limit on the next refresh.
     if(a.meter&&!a.merge.exiting&&!a.joinBy)a.joinBy=s.time+6
    }else if(a.cap<.05&&u.engage<0&&u.mode==='push'){
     u.waitLine=Math.max(u.waitLine||0,a.until);
     u.lineAt=Math.max(u.lineAt||0,a.until)
    }
   }
  }
  for(const u of refresh)followFile(s,u,records.get(u));
  drain.clear();refresh.length=0
 }
 function pace(u,speed){
  if(u.engage>=0)return speed;
  const a=records.get(u);
  return a?.path===u.path&&(u.flowing||a.merge||a.rear)?Math.min(speed,a.cap):speed
 }
 return {update,pace,records,delays}
}
