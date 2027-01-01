// SPDX-License-Identifier: MIT
import {currentMeeting} from './vehicleMeeting.js';
import {reviseRoute,routeRecord} from './routeTransaction.js';
import {arrival,stranded,watchQueue} from './vehicleQueue.js';
import {delegated} from './sectorCommand.js';
import {shoulder,turnout} from './vehicleTurnout.js';
// Rebuild the short driving forecast before moving any hull. Each side
// sees only its own intentions. Current orders stop at the first queued
// endpoint even if another command would cross the same junction later.
const sq=(x,z)=>x*x+z*z;
const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
function trace(u,m,end,rolling,passage){
 const legs=[],dots=[];
 let x=u.x,z=u.z,d=0,sample=0,curve=Infinity,last=null;
 if(!passage?.waiting&&(u.engage<0||rolling)&&!u.lostLinkAt)for(let i=0;i<Math.min(14,u.path.length)&&d<30;i++){
  const p=u.path[i],dx=p[0]-x,dz=p[1]-z,len=Math.hypot(dx,dz);
  if(len>.01){
   const fx=dx/len,fz=dz/len,n=Math.min(len,30-d);
   if(last&&last.fx*fx+last.fz*fz<.66)curve=Math.min(curve,Math.sqrt(4+8*d));
   const leg={x,z,fx,fz,d,n};legs.push(leg);last=leg;
   for(;sample<d+n;sample+=2.5)dots.push({x:x+(sample-d)*fx,z:z+(sample-d)*fz,d:sample,fx,fz});
   x=p[0];z=p[1];d+=n
  }
  if(p===end)break
 }
 return {u,m,legs,dots,curve,d,passage,cap:Infinity,other:null,kind:'',gap:Infinity}
}
// Find real occupants ahead, including those just beyond a turn. The
// leading hull projects a different width and depth at every heading.
function occupied(P,a,b){
 const {u,m}=b,sn=Math.sin(u.yaw),cs=Math.cos(u.yaw);
 let front=null;
 for(const l of a.legs){
  const x=u.x-l.x,z=u.z-l.z,s=x*l.fx+z*l.fz;
  const tail=!u.path.length&&a.legs.length===1&&a.d<30?(a.m.length+m.length)*.5:.25;
  if(s<-.1||s>l.n+tail||l.d+s<=.01)continue;
  const dot=l.fx*sn+l.fz*cs,side=Math.abs(l.fx*cs-l.fz*sn);
  const lateral=Math.abs(x*l.fz-z*l.fx);
  const extent=m.r*Math.abs(dot)+m.length*.5*side;
  if(lateral>a.m.r+extent+(u.path.length?.55:.32))continue;
  const near=clamp(s,0,l.n);
  if(!P.segment(l.x+l.fx*near,l.z+l.fz*near,u.x,u.z,.4))continue;
  const h=b.legs[0],align=h?h.fx*l.fx+h.fz*l.fz:0;
  const gap=l.d+s-a.m.length*.5-(m.length*.5*Math.abs(dot)+m.r*side);
  if(!front||gap<front.gap)front={gap,align}
 }
 return front
}
function constrain(a,b,kind,gap,lead=0){
 const final=kind==='follow'&&gap<5.5&&b.parked&&a.arrival===b.arrival;
 const stop=final?1.4:kind==='merge'?4.6:kind==='opposite'?2.7:4.1;
 // A moving queue opens roughly one second of extra headway. Approach
 // a stationary line with a braking envelope, without a minimum crawl.
 const room=gap-stop;
 const cap=Math.max(0,Math.min(final?.9:Infinity,Math.sqrt(lead*lead+8*Math.max(0,room)),(room+1.24*lead)/2.1));
 if(cap>=a.cap)return;
 a.cap=cap;a.gap=gap;a.kind=kind;a.other=b.u
}
function meeting(P,a,b){
 let best=Infinity,gate;
 for(const p of a.dots)for(const q of b.dots){
  if(p.d+q.d>=best||!p.d||!q.d)continue;
  const d=sq(p.x-q.x,p.z-q.z);
  if(d>(a.m.r+b.m.r+.9)**2||!P.segment(p.x,p.z,q.x,q.z,.4))continue;
  best=p.d+q.d;gate={p,q}
 }
 return gate
}
function pair(P,a,b){
 if(a.passage?.other===b.u||b.passage?.other===a.u)return;
 if(!a.legs.length&&!b.legs.length||sq(a.u.x-b.u.x,a.u.z-b.u.z)>57**2)return;
 const ab=a.crossing===b.u?null:occupied(P,a,b);
 const ba=b.crossing===a.u?null:occupied(P,b,a);
 if(ab?.align<-.62||ba?.align<-.62){
  if(ab)constrain(a,b,'opposite',ab.gap);
  if(ba)constrain(b,a,'opposite',ba.gap);
  return
 }
 // An occupant has priority over a vehicle approaching from a branch.
 // A single comparison prevents the pair yielding to each other on bends.
 if(ab||ba){
  const follows=ab&&(!ba||ab.gap>ba.gap+.5||Math.abs(ab.gap-ba.gap)<=.5&&a.u.i>b.u.i);
  if(follows)constrain(a,b,'follow',ab.gap,Math.max(0,ab.align*b.u.v));
  else constrain(b,a,'follow',ba.gap,Math.max(0,ba.align*a.u.v));
  return
 }
 if(!a.dots.length||!b.dots.length)return;
 const gate=meeting(P,a,b);if(!gate)return;
 const {p,q}=gate,dot=p.fx*q.fx+p.fz*q.fz;
 if(dot<-.62)return; // Leave room for the oncoming shoulder manoeuvre.
 const first=p.d<q.d-1||Math.abs(p.d-q.d)<=1&&a.u.i<b.u.i;
 const wait=first?b:a,go=first?a:b;
 const d=first?q.d:p.d;
 // A turning vehicle needs to clear the intersection with its rear, too.
 constrain(wait,go,'merge',d-wait.m.length*.5-go.m.r)
}
// A short first leg can put a departing vehicle in reverse while it
// still travels INTO a queue. Reserve the leader's turning room for
// that leg only. The forecast expires each tick and the first point
// identifies the leg even when a local repair replaces it in place.
function queueEntry(s,a,frames){
 const {u,other:v}=a;
 if(!v||a.kind!=='follow'&&a.kind!=='merge'||a.legs.length<2||a.legs[0].n>=8||
    a.crossing||u.engage>=0||v.engage>=0||frames.get(v)?.passage||
    !onMarch(s,u,true)||!onMarch(s,v,true)||s.tasks[u.i].zone!==s.tasks[v.i].zone)return;
 // Never constrain a corrective reverse, a private waypoint or a
 // crossing agreed by two drivers. Only an ordinary shared march.
 const r=routeRecord(u);
 if(!r||r.change||r.end!==u.path.at(-1)||r.task!==s.tasks[u.i]||r.zone!==r.task?.zone)return;
 return u.path[0]
}

// A local branch that went nowhere blocks further experiments until
// the commander has paid for a complete route retry. The audit record
// remains ineffective. Never mistake renewal for physical movement.
function renewedColumn({change:c,recovery:q},now){
 return c.reason==='branch'&&q?.retry>c.at&&q.retry<=now&&q.attempts===0&&q.until==null
}

// A merging driver may be yielding to a single vehicle across the lane
// while the next bend is already held by a firing column. Count only
// stationary allies, and require a real blockage on this driver's leg.
function blockedTransfer(P,s,a,lane,memory){
 const {u,m,history:h,other:v}=a;
 if(!a.march||!v||a.kind!=='merge'&&a.kind!=='follow'||a.crossing||
    a.held<5||u.v>.15||v.v>=.5||u.engage>=0||h.checkColumn>s.time||
    h.corner&&h.clearBy>s.time&&u.path.includes(h.corner))return false;
 const r=routeRecord(u);
 if(!r||r.end!==u.path.at(-1)||r.task!==s.tasks[u.i]||r.zone!==r.task?.zone||
    r.change&&!r.change.effective&&!renewedColumn(r,s.time))return false;
 let count=0,blocked=false;
 for(const b of lane){
  const w=b.u;
  if(w===u||w.engage<0||w.v>=.5||a.sight&&a.sight[w.engage]!==1||
     sq(w.x-u.x,w.z-u.z)>24**2)continue;
  count++;
  if(!blocked){
   const r=m.r+Math.hypot(b.m.length*.5,b.m.r)+.35;
   for(const p of a.dots){
    if(p.d>18)break;
    if(p.d&&sq(p.x-w.x,p.z-w.z)<r*r&&P.segment(p.x,p.z,w.x,w.z,.4)){
     blocked=true;break
    }
   }
  }
 }
 if(!count||!blocked&&a.kind!=='merge')return false;
 // A lead that left this queue can mark an open branch for a second
 // crew on the same order. Use only the record of a successful movement.
 // The follower still searches from its own pose and sweeps every turn.
 for(const b of lane){
  const w=b.u,open=memory.get(w.path)?.branchOpen;
  if(!open||open.epoch!==s.terrainEpoch||s.time<open.at||s.time-open.at>20)continue;
  const r=routeRecord(w),move=r?.change;
  if(w===u||move?.reason!=='branch'||!move.effective||move.at!==open.at||
     w.engage>=0||w.v<1.1||w.lostLinkAt||!onMarch(s,w)||r.task!==s.tasks[w.i]||
     r.zone!==s.tasks[u.i].zone||r.end!==w.path.at(-1)||
     sq(u.x-move.x,u.z-move.z)>(3*m.length)**2||sq(w.x-move.x,w.z-move.z)<30**2)continue;
  a.openLane=true;break
 }
 return blocked&&count>=2||a.openLane
}

export function vehicleFlow(P,nav,equipment){
 const frames=new WeakMap(),memory=new WeakMap(),queues=new WeakMap();
 function update(s){
  const lanes=[[],[]];
  for(const u of s.u){
   if(!u||u.k===2||u.dead||u.hidden||u.out)continue;
   const passage=currentMeeting(s,u,memory);
   const rolling=memory.get(u.path)?.go>s.time;
   const row=trace(u,equipment[u.k],nav.active(u)?.end||u.path.at(-1),rolling,passage);
   if(rolling)row.crossing=checkedCrossing(s,u,memory.get(u.path));
   row.sight=s.sight?(s.sight[u.t]||[]):null;
   // Close up slowly behind a stranded crew on this same objective.
   if(u.v<1.1){
    row.arrival=arrival(s,u);
    row.parked=row.arrival&&stranded(s,u,row.arrival)
   }
   for(const other of lanes[u.t])pair(P,row,other);
   lanes[u.t].push(row);frames.set(u,row)
  }
  for(const lane of lanes)for(const a of lane){
   const {u,other}=a;
   if(a.passage){a.history=memory.get(u.path);a.now=s.time;queues.delete(u);continue}
   if(!u.path.length&&u.engage<0){
    if(queues.has(u))watchQueue(s,a,queues);
    continue
   }
   let history=memory.get(u.path);
   if(!history)memory.set(u.path,history={next:0,tries:0,by:-1});
   a.history=history;a.now=s.time;
   if(other)a.entry=queueEntry(s,a,frames);
   // Look for an exit before reaching a queue of firing vehicles.
   // A single stationary contact still gets time to clear on its own.
   if(a.kind==='follow'&&a.gap>2.75&&other.v<.35&&other.engage>=0&&u.engage<0&&
      u.mode==='push'&&!u.pending&&u.lock<0&&s.battle&&s.tasks?.[u.i]?.autoSector&&
      delegated(s,u)&&!(history.branchAfter>s.time)&&
      !(history.clearBy>s.time&&u.path.includes(history.corner))){
    const waiting=history.by===other.i&&s.time-history.at>3&&u.v<.35;
    const packed=a.gap>7&&a.gap<17&&lane.some(b=>b.u!==other&&b.u.engage>=0&&
     b.u.v<.5&&sq(b.u.x-other.x,b.u.z-other.z)<24**2);
    a.column=waiting||packed
   }
   if(queues.has(u)||a.kind==='follow')watchQueue(s,a,queues);
   if(a.relief)a.relief.memory=memory;
   if(u.v<.5&&onMarch(s,u)){a.march=s.zones[s.tasks[u.i].zone];a.epoch=s.terrainEpoch}
   if(a.kind==='follow'&&u.v<.5&&other.engage>=0&&onMarch(s,u,true))a.postTurn=s.tasks[u.i].post;
   if(!other||a.cap>.9||u.v>1.1){
    history.by=-1;
    continue
   }
   if(history.by!==other.i){
    history.by=other.i;history.at=s.time;history.tries=0
   }
   a.held=s.time-history.at;
   if(a.held>=5&&blockedTransfer(P,s,a,lane,memory))a.side=u.path[0];
   if(a.held>3.5&&s.battle&&u.v<.12&&other.v<.12&&u.engage<0&&other.engage<0&&a.kind!=='merge')a.meet=s;
   if(a.held>2.5&&a.kind==='follow'&&a.gap<5.5&&u.v<.45&&!u.pending&&other.engage>=0){
    const head=frames.get(other);
    if(!head.waiter||a.gap<head.waiter.gap)head.waiter=a;
    if(other.routeFailed&&a.march&&a.held>=4)a.pocket=queuedShooter(s,a,memory)
   }
   // A nose-to-nose pair may have different routes: only the one
   // facing the conflict must make room for the other driver's turn.
   if(a.kind==='opposite'&&a.held>1.25&&a.gap<1.35&&u.v<.35&&other.v<.35&&
      u.engage<0&&other.engage<0&&other.path.length&&u.mode==='push'&&!u.pending&&u.lock<0&&
      s.battle&&s.tasks?.[u.i]?.autoSector&&delegated(s,u)&&!(history.backAfter>s.time)&&
      (frames.get(other)?.other!==u||u.i>other.i))a.yieldTurn=true;
   // A moving line keeps its orders. An immobile lead must eventually
   // leave the local search and return to ordinary route recovery.
   if(a.held<17)u.waitLine=s.time+1.7
  }
  // An unfinished grid search belongs to this exact task and pose.
  // Losing its queue, seeing a contact or changing course cancels it.
  for(const lane of lanes)for(const a of lane){
   const h=a.history,f=h?.sideSearch;
   if(!f)continue;
   const u=a.u,task=s.tasks[u.i];
   if(!a.side||a.side!==f.first||a.epoch!==f.epoch||u.entryAt!==f.life||a.other!==f.other||
      f.end!==u.path.at(-1)||task!==f.task||task?.post!==f.post||s.time<f.at||s.time-f.at>2||
      u.x!==f.x||u.z!==f.z||u.yaw!==f.yaw){
    delete h.sideSearch;h.checkColumn=s.time+1;a.side=null
   }
  }
  // Drivers further back cannot see the turn directly. Give the whole
  // line time to follow a verified manoeuvre instead of abandoning the
  // same route just as the front starts to clear. Bound cyclic forecasts.
  for(const lane of lanes)for(const a of lane){
   if(!(a.held>1.25)||a.kind!=='follow')continue;
   let head=a;
   for(let i=0;i<lane.length&&head?.other&&head.kind==='follow';i++){
    head=frames.get(head.other);
    if(!head||head===a)break;
    const h=head.history;
    if(!h?.corner||!(h.clearBy>s.time)||!head.u.path.includes(h.corner))continue;
    a.history.at=s.time;a.held=0;a.u.waitLine=s.time+1.7;
    break
   }
  }
 }
 // A vehicle firing from a single-lane bend can block the column until
 // its target disappears. Only delegated assaults may continue under fire.
 // Short bounds preserve the ordered route and use normal driver checks.
 function clearLane(s,u,e){
  const a=frames.get(u),h=a?.history;
  const task=s.tasks?.[u.i];
  if(!h||!s.battle||!e||u.pending||u.lock>=0||u.lostLinkAt||
     u.routeFailed&&!(h.file&&h.go>s.time&&(u.path[0]===h.file||u.path[0]===h.apron&&u.path[1]===h.file))||
     (u.mode!=='push'&&u.mode!=='hold')||
     task?.autoSector!==true||!delegated(s,u)||
     memory.get(u.path)!==h||s.sight&&s.sight[u.t]?.[e.i]!==1)return false;
  if(h.turnout&&u.path.includes(h.turnout))return true;
  // Damage increases the distance the crew keeps from its current
  // opponent. Being damaged alone is no reason to park in the choke.
  const wear=u.maxHp>0?clamp(1-u.hp/u.maxHp,0,1):0;
  const standOff=(e.k===2?38:48)+20*wear;
  if(u.sup>=50||sq(e.x-u.x,e.z-u.z)<standOff**2)return false;
  if(h.go>s.time)return true;
  if(h.crossUntil>s.time&&!(h.rest>s.time)&&onMarch(s,u)){
   const w=s.u[h.crossBy];
   if(w&&w.t===u.t&&w.entryAt===h.crossLife&&w.engage<0&&onMarch(s,w)&&s.tasks[w.i].zone===task.zone){
    h.go=s.time+6;h.rest=h.go+2;return false
   }
  }
  if(!a.waiter&&h.pivotUntil>s.time&&!(h.rest>s.time)&&clearPivot(s,u,h))return false;
  if(!a.waiter||h.rest>s.time)return false;
  // A firing follower cannot use a shoulder while stopped. Its rolling
  // window lasts only eight seconds, so a ten-second delay can repeat forever.
  if(a.waiter.u.engage<0&&a.waiter.held<10&&shoulder(P,a)){h.rest=s.time+1.5;return false}
  if(u.mode==='hold'&&!u.path.length&&!task.post&&!u.retryOrder){
   // Between automatic assignments, a stopped vehicle has no forward
   // order. A short lateral move is possible without picking a new post.
   if(!nav.local(s.u))return false;
   h.rest=s.time+5;
   const bay=turnout(P,s,a,e,equipment);
   if(!bay)return false;
   nav.cancel(s,u);
   if(!reviseRoute(u,s.time,0,[bay],'turnout'))return false;
   h.turnout=bay;h.go=s.time+9;return false
  }
  if(u.mode!=='push'||!u.path.length)return false;
  h.go=s.time+8;h.rest=h.go+1.5;h.resume=true;
  // Include this lead's path in the next common forecast before starting.
  return false
 }
 return {update,frames,memory,queues,clearLane}
}

// A rear corner can hit a firing ally even without a queue. Limit the
// request to an isolated pair on the same task and diverging routes.
function clearPivot(s,u,h){
 const v=s.u[h.pivotBy],task=s.tasks[v?.i];
 if(!v||v.t!==u.t||v.dead||v.out||v.hidden||v.v>.1||v.wait<5||v.engage>=0||v.contact>=0||
    v.lock>=0||v.lostLinkAt||v.pending||v.mode!=='push'||task?.autoSector!==true||
    task.zone==null||task.zone!==s.tasks[u.i].zone||!delegated(s,v)||u.mode!=='push'||u.v>.1)return false;
 const recedes=(a,b)=>{
  const p=a.path[0];if(!p)return false;
  const x=p[0]-a.x,z=p[1]-a.z,d=Math.hypot(x,z);
  return d>=2&&(a.x-b.x)*x+(a.z-b.z)*z>.5*Math.hypot(a.x-b.x,a.z-b.z)*d
 };
 if(!recedes(u,v)||!recedes(v,u))return false;
 const space=4*sq(u.x-v.x,u.z-v.z);
 for(const w of s.u)if(w&&w!==u&&w!==v&&w.t===u.t&&w.k!==2&&!w.dead&&!w.out&&!w.hidden&&
    sq(w.x-v.x,w.z-v.z)<space)return false;
 h.go=s.time+1.5;h.rest=h.go+5;return true
}

// Keep local traffic adjustments out of close support positions and
// explicitly issued or queued orders.
function onMarch(s,u,local=false){
 const task=s.tasks?.[u.i],zone=s.zones?.[task?.zone];
 return s.battle&&zone&&task?.autoSector===true&&task.kind==='zone'&&!task.duty&&
  task.held==null&&task.handoff==null&&u.mode==='push'&&u.path.length&&u.sup<35&&
  !u.dead&&!u.hidden&&!u.out&&!u.pending&&!u.routeFailed&&!u.retryOrder&&!u.lostLinkAt&&
  u.lock<0&&u.contact<0&&!(u.contactAt>s.time||u.brakeUntil>s.time)&&
  !u.serial15&&!u.march15&&!u.paused15&&delegated(s,u)&&
  sq(u.x-zone.x,u.z-zone.z)>(local?(s.rules?.radius??32)+8:100)**2
}

// A delegated convoy on a long transfer can encounter a failed shooter
// between orders. Require a real follower and other waiting crews bound
// for the same objective before opening a passing pocket.
function queuedShooter(s,a,memory){
 const {u,other:v,march:zone}=a,h=memory.get(v.path),task=s.tasks?.[v.i];
 if(!zone||!h||h.pocketAfter>s.time||!v.routeFailed||v.path.length||v.mode!=='hold'||
    v.v>.01||v.pending||v.retryOrder||v.t!==u.t||v.lock>=0||v.contact>=0||v.sup>=35||
    v.serial15||v.march15||v.paused15||v.lostLinkAt||v.brakeUntil>s.time||v.contactAt>s.time||
    task?.kind!=='zone'||task.autoSector!==true||task.zone!==s.tasks[u.i].zone||task.post||
    task.duty||task.handoff!=null||task.held!=null||!task.retries||!delegated(s,v)||
    sq(v.x-zone.x,v.z-zone.z)<100**2||u.engage!==v.engage||s.sight?.[v.t]?.[v.engage]!==1)return;
 let count=0;
 for(const w of s.u){
  if(!w||w===u||w===v||w.t!==v.t||w.k===2||w.v>.3||w.engage>=0||
     !(w.waitLine>s.time)||sq(w.x-v.x,w.z-v.z)>50**2||!onMarch(s,w)||s.tasks[w.i].zone!==task.zone)continue;
  if(++count>=2)return {s,h,zone,foe:v.engage}
 }
}

// A flank outside the physical lane can still be inside the predicted
// stopping envelope. A fresh sweep supersedes that one prediction only.
// All live hulls, including the yielding crew, still block each step.
function checkedCrossing(s,u,h){
 const p=h.crossCheck;
 if(!p||p.epoch!==s.terrainEpoch||s.time-p.at>6||s.time<p.at||u.path[0]!==p.first||
    sq(p.x-u.x,p.z-u.z)>=(p.reach-.15)**2||!onMarch(s,u))return;
 const w=s.u[h.crossBy];
 if(w&&w.entryAt===h.crossLife&&w.path.at(-1)===p.peer&&w.x===p.bx&&w.z===p.bz&&w.yaw===p.yaw&&
    w.engage<0&&w.t===u.t&&onMarch(s,w)&&s.tasks[w.i].zone===s.tasks[u.i].zone)return w
}
