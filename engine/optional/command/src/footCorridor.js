// SPDX-License-Identifier: MIT
import {available} from './sectorCommand.js';

const squared=(x,z)=>x*x+z*z;
// A route can leave a narrow link before most of its actual occupants
// have even reached it. Keep a moving reference for a detached file.
export function followFile(s,u,a){
 const file=a.link||u.inFile||a.tail||a.merge;
 const exiting=!a.slot&&a.exitUntil>s.time&&u.people>=5&&u.spreadBound>24;
 if(!a.task||!u.path.length||a.side||a.shoulder===u.path[0]||a.merge?.exiting||
    !(file||exiting)||
    !available(s,u)||u.mode!=='push'||u.march15||u.paused15||u.serial15||
    u.spreadBound<15||!u.people||u.men.some(m=>m.hp&&(m.avoid||m.aiming||m.cover)))return;
 let far=0,near=0,joining=0,pace=0,detached=0,rear=0,length=0;
 for(const m of u.men)if(m.hp){
  const dx=u.x-m.x,dz=u.z-m.z,d=Math.hypot(dx,dz);
  if(d<12)near++;
  if(d<16||!m.rejoining)continue;
  if(d>20)far++;
  joining++;
  const advance=Math.max(0,((m.vx||0)*dx+(m.vz||0)*dz)/d);
  pace+=advance;
  if(exiting&&d>24){detached++;rear+=advance;length+=d}
 }
 // The leading groups may already be around the corner when the rear
 // fire team is still in the passage. Let the marker follow their pace
 // for the first stretch after the exit. Preserve the ordinary walking
 // formation and release the file as soon as its rear team catches up.
 if(detached>=2&&detached*5>=u.people){
  const speed=rear/detached+(26-length/detached)*.065;
  a.cap=Math.min(a.cap,Math.max(.46,Math.min(1.15,speed)));
  a.rear=true
 }
 if(!file||joining*2<u.people||near*3>u.people)return;
 // Use the component of velocity towards the marker. Sideways motion
 // while avoiding a neighbour earns no extra lead. Allow a short step
 // after a prolonged halt without overriding stricter opposing traffic.
 const speed=pace/joining+(far*2>=u.people?-.09:.12);
 a.cap=Math.min(a.cap,Math.max(s.time-a.last.at>=7?.52:0,Math.min(.95,speed)));
 a.following=u.flowing=true
}
// The two entrances may not have the same coordinates. Find a segment
// beyond the merge which both orders actually use, not just a crossing
// of their bounding boxes. Samples stop at the current order endpoint.
function common(P,a,b){
 let best=null,score=Infinity;
 for(const p of a.samples){
  if(p.d<a.link.entry||p.d>a.link.entry+24||p.d>score+5)continue;
  for(const q of b.samples){
   if(q.d<b.link.entry||q.d>b.link.entry+24||q.d>score+5)continue;
   const dx=q.x-p.x,dz=q.z-p.z,d=squared(dx,dz);
   const dot=p.fx*q.fx+p.fz*q.fz;
   if(d>4.6**2||Math.abs(dot)<.65)continue;
   const here=p.d+.5*(dx*p.fx+dz*p.fz),there=q.d-.5*(dx*q.fx+dz*q.fz);
   const value=Math.max(here,there)+.17*d;
   if(value>=score||!P.segment(p.x,p.z,q.x,q.z,.4))continue;
   score=value;best={gap:here-there,p,reverse:dot<0}
  }
 }
 return best
}
function eligible(s,u,a){
 return a?.link&&a.path===u.path&&a.task&&a.shoulder!==u.path[0]&&!a.side&&
  u.mode==='push'&&u.men.length&&!u.hidden&&u.path.length&&available(s,u)&&
  !u.march15&&!u.paused15&&!u.serial15&&!u.men.some(m=>m.hp&&m.avoid?.until>s.time)
}

// Two files can still occupy the approach after their markers have
// cleared it. Check the actual walkers only for the first incoming file.
// Leave an existing reservation alone if it already covers both groups.
function mixedTail(P,s,u,a){
 if(a.link.entry>12||u.spreadBound>21)return;
 const q=a.samples[1]||a.samples[0];
 let n=0,groups=0,pace=0;
 for(const v of s.u){
  if(!v||v===u||v.t!==u.t||v.hidden||v.out||v.dead||!v.men||v.spreadBound<16)continue;
  const x=v.x-u.x,z=v.z-u.z;
  if(x*q.fx+z*q.fz<7||squared(x,z)>50**2)continue;
  let near=0;
  for(const m of v.men)if(m.hp&&m.rejoining&&!m.avoid&&!m.cover&&
     squared(m.x-u.x,m.z-u.z)<11**2&&P.segment(u.x,u.z,m.x,m.z,.32)){
   near++;pace+=Math.max(0,(m.vx||0)*q.fx+(m.vz||0)*q.fz)
  }
  n+=near;
  if(near>=2)groups++
 }
 if(n>=7&&groups>=2)
  return Math.max(.14,Math.min(.68,.46*pace/n))
}

// Reserve an interval, not an absolute start time. The front of the queue
// keeps moving. A second feeder measures its distance to the same stretch
// of ground and matches the departing file's speed as space opens up.
// Only numbers and samples from this order are retained in the save.
export function reserveCorridor(P,s,u,a,records){
 if(!eligible(s,u,a)||a.merge?.exiting)return;
 let peers=0,first=null,head=null,gap=Infinity,site,single=a.link.single;
 let opposing=0,yieldTo=null,ahead=0,rank=Infinity;
 for(const v of s.u){
  if(!v||v===u||v.t!==u.t||!v.men||squared(v.x-u.x,v.z-u.z)>106**2)continue;
  const b=records.get(v);
  if(!eligible(s,v,b))continue;
  const shared=common(P,a,b);
  if(!shared)continue;
  peers++;single||=b.link.single;
  if(!first||first.d>shared.p.d)first=shared.p;
  if(shared.reverse){
   opposing++;
   if(a.link.entry&&(!b.link.entry||b.since<a.since||b.since===a.since&&v.i<u.i))
    yieldTo=shared.p;
   continue
  }
  // Once several feeders have queued for the same crossing, allow a
  // shorter file to clear it first if both are still on the approach.
  // Never reverse two files in the same lane or one inside the gate.
  let priority=shared.gap;
  if(a.link.entry&&b.link.entry&&s.time-a.pressureAt>=12&&s.time-b.pressureAt>=12){
   const p=a.samples[0],q=b.samples[0];
   if(p.fx*q.fx+p.fz*q.fz<.4&&squared(v.x-u.x,v.z-u.z)>6**2)
    priority+=Math.max(-4,Math.min(4,(u.people-v.people)*.5))
  }
  if(priority< -1||priority<=1&&u.i<v.i)continue;
  ahead++;
  if(head&&(rank<priority||rank===priority&&v.i>head.i))continue;
  rank=priority;
  gap=shared.gap;head=v;site=shared.p
 }
 if(!peers||!single)return;
 // Watch for detached groups only after a long column has formed.
 // A brief reduction in pressure as the front ranks exit is expected.
 if(peers>=6)a.pressureAt??=s.time;
 if(peers>=4&&(a.exitUntil>s.time||s.time-a.pressureAt>=12))a.exitUntil=s.time+52;
 const stop=yieldTo?Math.max(0,(a.link.entry-18)*.15):Infinity;
 if(!head)return {peers,opposing,site:yieldTo||first,waiting:!!yieldTo,cap:stop,
  rearLimit:!yieldTo&&peers===1?mixedTail(P,s,u,a):undefined};
 const n=Math.min(15,head.people),self=Math.min(15,u.people);
 const room=6+n*(a.link.single?1.24:.84)+self*.35;
 const speed=Math.max(0,head.v||0);
 const cap=Math.min(stop,Math.max(0,speed+(gap-room)*.16));
 let overlap;
 // A marker can be a dozen metres ahead while its rear team is still
 // walking through this file. On a connected stretch, keep the pace
 // of the people actually leaving before feeding in another front rank.
 if(a.link.entry===0&&gap>12&&gap<36&&ahead<=2&&a.exitUntil>s.time){
  const p=a.samples[0];
  let count=0,total=0;
  for(const m of head.men)if(m.hp&&m.rejoining&&!m.avoid&&!m.cover){
   const x=m.x-u.x,z=m.z-u.z;
   if(squared(x,z)>12**2||x*p.fx+z*p.fz>5||Math.abs(x*p.fz-z*p.fx)>6||
      !P.segment(u.x,u.z,m.x,m.z,.32))continue;
   count++;total+=Math.max(0,(m.vx||0)*p.fx+(m.vz||0)*p.fz)
  }
  if(count>=3&&count*4>=head.people)overlap=Math.max(.16,.8*total/count)
 }
 return {peers,opposing,site,waiting:!!yieldTo,leader:head.i,gap,cap,ahead,speed,overlap}
}

// Several feeders can project onto different bends and each see another
// file in front. Trace only changed chains, after all reservations have
// been published. Give one file a short step without waiving a yield to
// oncoming traffic or the slower pace of people still on the crossing.
export function openCycles(s,refresh,records){
 let visited,line;
 for(const start of refresh){
  if(records.get(start)?.slot?.leader==null||visited?.has(start))continue;
  visited??=new Set();line??=[];line.length=0;
  let u=start;
  while(u&&!visited.has(u)){
   const a=records.get(u),next=a?.slot?.leader;
   if(next==null||u.t!==start.t||!eligible(s,u,a))break;
   visited.add(u);line.push(u);
   u=s.u[next]?.i===next?s.u[next]:s.u.find(v=>v?.i===next)
  }
  const first=line.indexOf(u);
  if(first<0)continue;
  // A right of way can change between two staggered updates. A chain
  // that is still advancing needs no release, especially deep in a line.
  let winner,rank=Infinity,stalled=true;
  for(let j=first;j<line.length;j++){
   const v=line[j],a=records.get(v);
   if(s.time-a.last.at<3.5){stalled=false;break}
   if(a.slot.waiting)continue;
   const d=a.link.entry;
   if(!winner||d<rank||d===rank&&v.i<winner.i){winner=v;rank=d}
  }
  if(stalled&&winner){
   const slot=records.get(winner).slot;
   slot.leader=undefined;slot.release=true
  }
 }
}

export function passagePace(s,u,a){
 const {leader,gap,cap,waiting,ahead=0,speed=0}=a.slot;
 const busy=a.convoyUntil>s.time;
 if(waiting)return Math.max(cap,s.time-a.last.at>=9?.46:0);
 let limit=a.slot.release?Math.max(cap,.53):leader==null?Math.max(a.cap,1.3):cap;
 // A cursor reaching the far bank while its whole file is still behind
 // the bend makes the entrance look free. Match the rear half's progress
 // before handing the lane over. A single straggler gets no veto.
 if(u.spreadBound>15){
  let far=0,tail=0;
  for(const m of u.men)if(m.hp){
   const d=squared(m.x-u.x,m.z-u.z);
   if(d>15**2)far++;
   if(d>20**2)tail++
  }
  if(tail*2>=u.people)limit=Math.min(limit,busy&&!ahead ? .65 : .46);
  else if(far*2>=u.people)limit=Math.min(limit,busy&&!ahead ? 1.1 : .88)
 }
 if(busy&&leader!=null){
  if(a.link.entry===0&&gap>12&&ahead<=2)limit=Math.max(limit,Math.min(.73,.45+speed*.25));
  if(a.slot.overlap!=null)limit=Math.min(limit,a.slot.overlap);
  const headway=7+Math.min(5,ahead)*1.1;
  if(s.time-a.last.at>=headway)limit=Math.max(limit,.53)
 }else if(leader!=null){
  if(a.link.entry===0&&gap>10)limit=Math.max(limit,.47);
  if(s.time-a.last.at>=9)limit=Math.max(limit,.47)
 }
 if(a.slot.release&&a.slot.overlap!=null)limit=Math.min(limit,a.slot.overlap);
 return Math.min(limit,a.slot.rearLimit??Infinity)
}
