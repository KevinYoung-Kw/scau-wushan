// SPDX-License-Identifier: MIT
import {reviseRoute,routeRecord} from './routeTransaction.js';
// A centre grid may miss an overhang or a corner swept during rotation.
// On contact, test a short reverse, a new heading and a return to the
// current order with the driver's own body collision checks.
const nudges=[.25,.1,.6,0,1.3,2.5];
const angles=[.34,.26,.42,.18,.5,.62,.78,.1,.3,.38,.22,.46,.54,.92];
const diff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
export function recoverTurn(P,nav,u,all,m,hull,damage,end,{history:h,now}){
 const tight=shunt(P,nav,u,all,m,hull,damage,end,{history:h,now});
 if(tight!==false)return tight;
 if(!h)return false;
 // Both the short shunt and the ordinary turn must have had a chance.
 if(h.retryTurn>now)return h.parkAfter>now&&backOut(P,nav,u,all,m,hull,damage,end,h,now);
 let probe=h.probe;
 if(!probe||probe.first!==u.path[0]||probe.x!==u.x||probe.z!==u.z||probe.yaw!==u.yaw)
  h.probe=probe={first:u.path[0],x:u.x,z:u.z,yaw:u.yaw,at:now,n:0};
 const finish=()=>{h.probe=null;h.retryTurn=now+3.25;return false};
 if(now-probe.at>1.25)return finish();
 const start=[u.x,u.z];
 let goal=start,skip=0,left=22;
 for(const p of u.path){
  const dx=p[0]-goal[0],dz=p[1]-goal[1],len=Math.hypot(dx,dz);
  if(len>left){goal=[goal[0]+dx*left/len,goal[1]+dz*left/len];break}
  goal=p;skip++;left-=len;
  if(p===end||left<.01||Math.hypot(p[0]-u.x,p[1]-u.z)>m.length*1.8)break
 }
 const reach=Math.hypot(goal[0]-u.x,goal[1]-u.z);
 if(reach<m.length){
  // A grid-valid final waypoint can need a different parking angle.
  // Try a short reverse and straight approach without changing the goal.
  if(skip!==1||u.path[0]!==end||reach<.08)return finish();
  if(!nav.local(all))return null;
  const bearing=Math.atan2(goal[0]-u.x,goal[1]-u.z),body=limited(hull);
  for(const a of [.1,-.1,.2,-.2]){
   const mid=[goal[0]-(reach+.5)*Math.sin(bearing+a),goal[1]-(reach+.5)*Math.cos(bearing+a)];
   if(!follow(P,m,body,damage,u,[mid,goal]))continue;
   if(!reviseRoute(u,now,0,[mid],'park'))continue;
   h.probe=null;h.corner=goal;h.retryTurn=now+3.25;h.clearBy=now+8;
   return true
  }
  return finish()
 }
 if(!nav.local(all))return null;
 let checks=0;
 const body=(x,z,a,m,d)=>{checks++;return hull(x,z,a,m,d)};
 function line(a,b,yaw){
  checks++;
  return sweep(P,m,body,damage,a,b,yaw,.055,.28)
 }
 const bearing=Math.atan2(goal[0]-u.x,goal[1]-u.z);
 const width=angles.length*2,leg=Math.min(m.length,reach*.64);
 let origin,prior;
 for(;probe.n<nudges.length*width;probe.n++){
  // Each pass has a fixed work limit and resumes deterministically.
  if(checks>=100)return null;
  const j=probe.n%width,back=nudges[Math.floor(probe.n/width)];
  if(!origin||prior!==back){
   prior=back;origin=[u.x-back*Math.sin(u.yaw),u.z-back*Math.cos(u.yaw)];
   if(back&&line(start,origin,u.yaw)===undefined){probe.n+=width-j-1;continue}
  }
  const a=bearing+(j%2?-1:1)*angles[j>>1];
  const turn=[origin[0]+leg*Math.sin(a),origin[1]+leg*Math.cos(a)];
  const heading=line(origin,turn,u.yaw);
  if(heading===undefined||line(turn,goal,heading)===undefined)continue;
  if(!reviseRoute(u,now,skip,back?[origin,turn,goal]:[turn,goal],'turn'))return finish();
  h.probe=null;h.corner=goal;h.retryTurn=now+.75;h.clearBy=now+8;
  return true
 }
 return finish()
}

const branchLimit=24576,backLimit=7;
// A failed route can use its unspent slices for one different, fully
// checked approach. Charge the entire slice that ended the first route.
function retryBranch(f,mode){
 const remaining=(f.cursor.remaining??branchLimit)-3072;
 if(remaining<=0)return false;
 if(mode==='near')f.apron=true;
 if(mode!=='extended')delete f.blocked;
 f[mode]=true;delete f.join;
 f.cursor={remaining,pending:true};
 return null
}

// Look for a street that rejoins beyond the local square, possibly via
// a junction behind the driver.
// The temporary exclusion covers only the known friendly obstruction.
export function aroundQueue(P,nav,u,all,other,equipment,end,column=false,check=null,search=null,sight=null){
 const m=equipment[u.k],o=equipment[other.k],start=[u.x,u.z];
 if(other.t!==u.t||other.v>=.5||!end)return false;
 const radius=Math.hypot(o.r,o.length*.5)+m.r+.75;
 const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 let left=72,goal=start,skip=0;
 for(const p of u.path){
  const d=distance(goal,p);
  if(d>left){
   const k=left/d;
   goal=[goal[0]+(p[0]-goal[0])*k,goal[1]+(p[1]-goal[1])*k];left=0;break
  }
  goal=p;skip++;left-=d;
  if(p===end||left<.01)break
 }
 const [x0,z0,x1]=P.bounds,w=x1-x0+1;
 const near=(x,z)=>(x-other.x)**2+(z-other.z)**2;
 let blocked={has:k=>near(k%w+x0,(k/w|0)+z0)<(radius+.72)**2};
 if(near(...start)<(radius+1.5)**2||near(...goal)<(radius+1.5)**2)return false;
 if(!nav.local(all,!!check))return null;
 if(search?.blocked)blocked=search.blocked;
 else if(column){
  // The first parked vehicle can mask several others on the same road.
  // Stamp only friendly stopped hulls into a temporary grid for this search.
  blocked=new Set();
  for(const v of all){
   if(!v||v===u||v.t!==u.t||v.k===2||v.dead||v.out||v.hidden||v.v>=.5)continue;
   const d=Math.hypot(v.x-u.x,v.z-u.z);
   if(d>84)continue;
   // Only a firing line reaching the original merge needs a longer
   // reservation. One local obstruction keeps the ordinary search.
   if(search?.mayExtend&&v.engage>=0&&(!sight||sight[v.engage]===1)&&
      Math.hypot(v.x-goal[0],v.z-goal[1])<24)search.farEnd=true;
   const o=equipment[v.k],margin=!search||search.apron?1.47:(search.near||search.forward) ? .75 : .35;
   const radius=Math.min(d-.72,Math.hypot(o.r,o.length*.5)+m.r+margin);
   for(let z=Math.max(z0,Math.ceil(v.z-radius));z<=Math.min(P.bounds[3],v.z+radius);z++){
    const width=Math.sqrt(radius*radius-(v.z-z)**2);
    for(let x=Math.max(x0,Math.ceil(v.x-width));x<=Math.min(x1,v.x+width);x++)blocked.add(x-x0+(z-z0)*w)
   }
  }
 }
 if(search){
  if(!search.join){
   // Work backwards to a free rejoin on this order. An extended search
   // needs a second block and room to straighten before merging.
   search.blocked=blocked;
   const far=search.extended,limit=far?72+4*m.length:32;
   const range=far?2*72+2*m.length:search.near?72-3*m.length:72;
   for(let reach=range;reach>=limit;reach-=4){
    let p=start,walked=0,count=0;
    for(const next of u.path){
     const d=distance(p,next);
     if(walked+d>reach){
      const k=(reach-walked)/d;
      p=[p[0]+k*(next[0]-p[0]),p[1]+k*(next[1]-p[1])];walked=reach;break
     }
     walked+=d;p=next;count++;if(next===end)break
    }
    if(blocked.has(Math.round(p[0])-x0+(Math.round(p[1])-z0)*w)||!P.clear(...p,m.r))continue;
    search.join={goal:p,skip:count,left:72-walked};break
   }
  }
  if(!search.join)return false;
  ({goal,skip,left}=search.join)
 }
 // A branch that would cut back through the queue cannot pass the
 // final sweep. Reject those cells in the remaining search slices.
 // The mask is rebuilt from the saved set, never stored as a closure.
 let mask=blocked;
 if(search?.forward){
  const dx=end[0]-u.x,dz=end[1]-u.z,limit=-backLimit*Math.hypot(dx,dz);
  mask={has:k=>blocked.has(k)||(k%w+x0-u.x)*dx+((k/w|0)+z0-u.z)*dz<limit}
 }
 const path=P.route(...start,...goal,m.r,{blocked:mask,localBudget:search?branchLimit:column?3200:4600,localOnly:column,cursor16:search?.cursor});
 if(search?.cursor.pending)return null;
 if(!path?.length||distance(path.at(-1),goal)>.72)return false;
 path[path.length-1]=goal;
 let prev=start,total=0;
 for(const p of path){
  const dx=p[0]-prev[0],dz=p[1]-prev[1],d2=dx*dx+dz*dz;
  total+=Math.sqrt(d2);
  if(total>72-left+96){
   // A visible firing line at both bends permits one alternate rejoin.
   // A path that starts by driving back down the queue would fail the
   // sweep. Look for a nearer exit with full parked-vehicle clearance
   // in that case. Otherwise join beyond the second obstruction.
   if(search?.farEnd&&!search.forward&&!search.near&&!search.extended&&goal!==end&&
      u.path.at(-1)===end&&distance(goal,end)>4*m.length){
    return retryBranch(search,backsIntoQueue(u,path[0],end)?'near':'extended')
   }
   return false
  }
  if(!P.segment(...prev,...p,m.r))return false;
  const t=d2?Math.min(1,Math.max(0,((other.x-prev[0])*dx+(other.z-prev[1])*dz)/d2)):0;
  if(near(prev[0]+t*dx,prev[1]+t*dz)<radius**2)return false;
  prev=p
 }
 if(check&&!check(path,goal,skip)){
  if(search?.retreat&&search.farEnd&&!search.forward&&!search.near&&!search.extended&&
     other.v<.12&&backsIntoQueue(u,path[0],end)&&
     u.path.at(-1)===end&&goal!==end)return retryBranch(search,'forward');
  return false
 }
 return reviseRoute(u,null,skip,path,'branch')
}

function backsIntoQueue(u,next,end){
 const x=end[0]-u.x,z=end[1]-u.z;
 return x*(next[0]-u.x)+z*(next[1]-u.z)< -backLimit*Math.hypot(x,z)
}

// A moving lead may have already taken this exact branch. Reserve
// entry only after it has cleared the entire 30 m driving forecast.
// Keep the full test for a stop, turn, crossing or unrelated order.
function followingBranch(w,u,task,from,next,after,now){
 if(!after||w.v<1.1||w.engage>=0||w.contact>=0||w.lock>=0||w.lostLinkAt||
    w.mode!=='push'||w.manualOrder||w.pending||w.routeFailed||w.retryOrder||w.brakeUntil>now||w.contactAt>now||
    w.serial15||w.march15||w.paused15||Math.hypot(w.x-u.x,w.z-u.z)<30)return false;
 const r=routeRecord(w),link=r?.task;
 if(r?.change?.reason!=='branch'||!r.change.effective||now<r.change.at||now-r.change.at>20||r.end!==w.path.at(-1)||
    !link?.autoSector||link.zone!==task.zone||r.zone!==link.zone||
    link.held!=null||link.handoff!=null||link.duty)return false;
 const same=(a,b)=>a&&a[0]===b[0]&&a[1]===b[1];
 if(!same(w.path[0],next)||!same(w.path[1],after))return false;
 const dx=next[0]-from[0],dz=next[1]-from[1];
 return dx*Math.sin(w.yaw)+dz*Math.cos(w.yaw)>.95*Math.hypot(dx,dz)
}

// Reuse the same lane search, but verify the connected exit against
// live friendly hulls before changing a queued vehicle's course.
export function passColumn(P,nav,a,all,equipment,end,hull,damage,overlap,turnsIntoColumn){
 const {u,m,history:h,other,now}=a,start=[u.x,u.z];
 const d=Math.hypot(end[0]-u.x,end[1]-u.z);
 if(d<80)return false;
 const task=routeRecord(u).task;
 const rejected=h.blockedExit;
 const near=!!(rejected&&rejected.until>=now&&rejected.task===task&&rejected.post===task.post&&
  rejected.epoch===a.epoch&&rejected.life===u.entryAt&&rejected.other===other&&rejected.end===end&&
  rejected.first===u.path[0]&&Math.hypot(rejected.x-u.x,rejected.z-u.z)<.5&&Math.abs(rejected.yaw-u.yaw)<.1);
 if(rejected)delete h.blockedExit;
 const f=h.sideSearch??={at:now,x:u.x,z:u.z,yaw:u.yaw,task,post:task.post,epoch:a.epoch,life:u.entryAt,
  first:u.path[0],end,other,cursor:{},near,extended:!!a.openLane,
  mayExtend:other.engage>=0&&(!a.sight||a.sight[other.engage]===1)};
 const pass=aroundQueue(P,nav,u,all,other,equipment,end,true,(path,goal,skip)=>{
  if(goal!==end&&(!u.path[skip]||!P.segment(...goal,...u.path[skip],m.r)))return false;
  if(turnsIntoColumn(P,u,all,equipment,path[0])){f.retreat=true;return false}
  const fleet=all.filter(w=>w&&w!==u&&w.t===u.t&&w.k!==2&&!w.dead&&!w.out&&!w.hidden);
  let budget=820,p=start,yaw=u.yaw,k=0;
  const clear=(x,z,yaw,m,D)=>{
   if(--budget<0)return false;
   if(!hull(x,z,yaw,m,D)){
    // At the next normal retry, rejoin before a blocked distant turn.
    if(!f.near&&!f.extended&&Math.hypot(x-u.x,z-u.z)>72-3*m.length){
     const {x,z,yaw,task,post,epoch,life,first,end,other}=f;
     h.blockedExit={x,z,yaw,task,post,epoch,life,first,end,other,until:now+20}
    }
    return false
   }
   return !fleet.some(w=>Math.abs(x-w.x)<10&&Math.abs(z-w.z)<10&&overlap(x,z,yaw,m,w)>0&&
    !followingBranch(w,u,task,p,path[k],path[k+1],now))
  };
  for(;k<path.length;k++){
   const next=path[k];
   // A short pull into a bay is allowed. A return through the tail is not.
   if(backsIntoQueue(u,next,end)){f.retreat=true;return false}
   yaw=sweep(P,m,clear,damage,p,next,yaw,.06,.35);
   if(yaw===undefined)return false;
   p=next
  }
  return true
 },f,a.sight);
 if(pass===null&&f.cursor.pending){u.v=0;u.waitLine=now+.35;return true}
 delete h.sideSearch;
 h.checkColumn=now+(pass===null?.25:pass?32:12);
 if(!pass)return false;
 if(f.extended)h.branchOpen={at:now,epoch:a.epoch};
 h.corner=f.join.goal;h.clearBy=now+8;h.next=now+5;h.branchAfter=now+24;
 u.wait=u.v=0;u.waitLine=now+3;
 return true
}

// A turn behind the lead vehicle may need the tail to give it room.
// Only react to a short reverse by a friendly facing the same way.
// Both waypoints use the ordinary hull, speed and collision checks.
export function leaveRoom(P,u,m,other,o,history,now,hull,damage){
 if(other.t!==u.t||other.engage>=0||history.backAfter>now||
    Math.cos(u.yaw-other.yaw)<.75)return false;
 const p=other.path[0];if(!p)return false;
 const dx=p[0]-other.x,dz=p[1]-other.z,d=Math.hypot(dx,dz);
 if(d>8||d<.6||dx*Math.sin(other.yaw)+dz*Math.cos(other.yaw)>-.75*d)return false;
 const fx=Math.sin(u.yaw),fz=Math.cos(u.yaw),x=p[0]-u.x,z=p[1]-u.z;
 const gap=x*fx+z*fz,room=(m.length+o.length)*.5+2.5;
 if(gap<0||gap>=room||Math.abs(x*fz-z*fx)>m.r+o.r+.75)return false;
 const back=Math.min(7.5,room-gap+.5),a=u.x-back*fx,b=u.z-back*fz;
 if(!P.segment(u.x,u.z,a,b,m.r)||!P.segment(a,b,...u.path[0],m.r)||!hull(a,b,u.yaw,m,damage))return false;
 if(!reviseRoute(u,now,0,[[a,b]],'give-room'))return false;
 u.v=0;history.backAfter=now+4;
 return true
}

// Let the following driver pass on an open shoulder before asking a
// firing vehicle to leave its position. Check both the approach and exit.
export function shoulder(P,{u,m,waiter}){
 const w=waiter.u,r=waiter.m.r;
 const d=Math.hypot(u.x-w.x,u.z-w.z)||1,fx=(u.x-w.x)/d,fz=(u.z-w.z)/d;
 const across=m.r*Math.abs(fx*Math.sin(u.yaw)+fz*Math.cos(u.yaw))+
  m.length*.5*Math.abs(fx*Math.cos(u.yaw)-fz*Math.sin(u.yaw));
 for(const side of [-1,1]){
  const offset=side*(r+across+1.3),x=u.x+offset*fz,z=u.z-offset*fx;
  const bx=x-fx*5,bz=z-fz*5;
  if(P.segment(w.x,w.z,bx,bz,r)&&P.segment(bx,bz,x+fx*6,z+fz*6,r))return true
 }
 return false
}
function clearance(x,z,legs){
 let free=Infinity;
 for(const l of legs){
  const a=x-l.x,b=z-l.z,d=Math.max(0,Math.min(l.n,a*l.fx+b*l.fz));
  free=Math.min(free,(a-d*l.fx)**2+(b-d*l.fz)**2)
 }
 return Math.sqrt(free)
}
// A delegated vehicle between assignments may pull off the route only
// to a clear recess, never closer to its current visible target.
export function turnout(P,s,{u,m,waiter},target,equipment){
 const range=Math.hypot(u.x-target.x,u.z-target.z);
 const near=s.u.filter(v=>v&&v!==u&&!v.hidden&&!v.dead&&!v.out&&
  (v.t===u.t||!s.sight||s.sight[u.t]?.[v.i]===1)&&Math.hypot(u.x-v.x,u.z-v.z)<16);
 const required=Math.hypot(m.r,m.length*.5)+waiter.m.r+.85;
 let best=0,point;
 for(const length of [required+.15,7.5])for(let i=0;i<32;i++){
  const angle=u.yaw+i*Math.PI/16,fx=Math.sin(angle),fz=Math.cos(angle);
  const x=u.x+length*fx,z=u.z+length*fz,reach=Math.hypot(x-target.x,z-target.z);
  if(reach<range||!P.segment(u.x,u.z,x,z,m.r))continue;
  const space=clearance(x,z,waiter.legs);
  if(space<required)continue;
  const score=space+(reach-range)*.2-length*.24;
  if(score<=best)continue;
  const l=m.length*.32;
  if(!P.segment(x-l*fx,z-l*fz,x+l*fx,z+l*fz,m.r))continue;
  if(near.some(v=>{
   const a=v.x-u.x,b=v.z-u.z,k=Math.max(0,Math.min(length,a*fx+b*fz));
   const other=equipment[v.k];
   return Math.hypot(a-k*fx,b-k*fz)<Math.hypot(m.r,m.length*.5)+Math.hypot(other.r,other.length*.5)+.4
  }))continue;
  best=score;point=[x,z]
 }
 return point
}

// Test the same gear and pivot the driver will use. A failed candidate
// never changes the live route. Bound work even when every exit is blocked.
function limited(hull,left=144){
 return (x,z,yaw,m,damage)=>left-->0&&hull(x,z,yaw,m,damage)
}
export function sweep(P,m,hull,damage,from,to,yaw,angle=.04,step=.2){
 if(!P.segment(...from,...to,m.r))return;
 const x=to[0]-from[0],z=to[1]-from[1],length=Math.hypot(x,z);
 if(length<1e-6)return yaw;
 let delta=diff(Math.atan2(x,z),yaw);
 if(length<8&&Math.abs(delta)>2.4)delta=diff(delta,Math.PI);
 const n=Math.ceil(Math.abs(delta)/angle),steps=Math.ceil(length/step);
 for(let j=1;j<=n;j++)if(!hull(...from,yaw+delta*j/n,m,damage))return;
 yaw+=delta;
 for(let j=1;j<=steps;j++)if(!hull(from[0]+x*j/steps,from[1]+z*j/steps,yaw,m,damage))return;
 return yaw
}
function follow(P,m,hull,damage,u,path){
 let p=[u.x,u.z],yaw=u.yaw;
 for(const q of path){
  yaw=sweep(P,m,hull,damage,p,q,yaw);
  if(yaw===undefined)return false;
  p=q
 }
 return true
}

// Two opposite turns sometimes lie less than a chassis length apart.
// Try a diagonal before reaching the wall. Never skip a queued order.
export function easeBend(P,nav,u,all,m,hull,damage,end,{history:h,now}){
 const path=u.path,entry=path[0];
 if(!h||path.length<3||h.bend===entry||entry===end)return;
 const dx=entry[0]-u.x,dz=entry[1]-u.z,d=Math.hypot(dx,dz);
 if(d>m.length*1.6||d<.04)return;
 // On the last straight of a checked manoeuvre the next short kink
 // might already need room. Keep every other reserved waypoint intact.
 const adjoining=h.corner===entry;
 if(h.corner&&path.includes(h.corner)&&(!adjoining||!(h.parkAfter>now)||u.mode!=='push'||
   u.stance!=='assault'||u.manualOrder||u.pending||u.engage>=0||
   Math.abs(diff(Math.atan2(dx,dz),u.yaw))>.015))return;
 const fx=dx/d,fz=dz/d;
 for(let i=1;i<Math.min(6,path.length-1);i++){
  const bend=path[i],exit=path[i+1];
  if(bend===end)break;
  const a=bend[0]-entry[0],b=bend[1]-entry[1],span=Math.hypot(a,b);
  if(span>m.length||adjoining&&(i!==1||span>=m.r||d<=Math.min(m.length/3,span*2)+.1))break;
  if(span<.35||Math.abs(a*fx+b*fz)>.68*span)continue;
  const ex=exit[0]-bend[0],ez=exit[1]-bend[1],length=Math.hypot(ex,ez);
  if(length<2||fx*ex+fz*ez<.65*length)continue;
  const inbound=Math.atan2(dx,dz),turn=diff(Math.atan2(a,b),inbound);
  if(hull(...entry,inbound,m,damage)&&hull(...entry,inbound+turn,m,damage)&&
     hull(...entry,inbound+turn*.5,m,damage)&&hull(...entry,inbound+turn*.25,m,damage))break;
  if(!nav.local(all))return;
  const checked=limited(hull);
  const outX=ex/length,outZ=ez/length,stop=Math.min(m.length+1,length);
  const onto=stop===length?exit:[bend[0]+outX*stop,bend[1]+outZ*stop];
  if(onto!==exit&&!P.segment(...onto,...exit,m.r))break;
  const base=Math.min(m.length/3,span*2);
  const broad=span<m.r&&d>base+.1&&length>base+.1;
  // A one-cell lateral offset can be shorter than the vehicle's
  // half width. Start the diagonal early enough for the rear corner.
  for(const scale of broad?[0,.475,.5,.375]:[.475,.5,.375]){
   const shift=scale?Math.min(span*scale,length-.1):base,lead=scale?Math.min(span*.5,length-.1):base;
   const p=[entry[0]-fx*shift,entry[1]-fz*shift],q=[bend[0]+outX*lead,bend[1]+outZ*lead];
   if(!P.segment(...p,...q,m.r)||!follow(P,m,checked,damage,u,[p,q,onto]))continue;
   if(!reviseRoute(u,now,i+1,onto===exit?[p,q]:[p,q,onto],'bend'))break;
   h.corner=onto;h.clearBy=now+8;return
  }
  break
 }
 h.bend=entry
}

// The nose may already be against a wall. Find room in the current
// orientation, using a short shunt or a three-point turn. Each stroke
// ends at the first failed sweep. Never rotate in place through an obstacle.
// Pairs are maximum steering (radians) and travel (metres). First try
// reversing, then opening space by nudging the nose away from the turn.
const steering=[
 [[0,-.28],[.12,-.24],[.12,-.8]],
 [[-.12,.24],[.12,-.8]]
];
const release=[[-.42,.8],[-.28,1.24],[-.4,-1.4],[-.68,-4]];
export function stroke(P,m,hull,damage,q,angle,distance){
 const [x,z]=q.path.at(-1)||q.start;
 const n=Math.ceil(Math.abs(angle)/.025);
 let yaw=q.yaw;
 for(let i=1;i<=n;i++){
  const a=q.yaw+angle*i/n;
  if(!hull(x,z,a,m,damage))break;
  yaw=a
 }
 const fx=Math.sin(yaw),fz=Math.cos(yaw),steps=Math.ceil(Math.abs(distance)/.068);
 let reached=0;
 function check(i){
  const d=distance*i/steps,a=x+fx*d,b=z+fz*d;
  if(!P.segment(x,z,a,b,m.r)||!hull(a,b,yaw,m,damage))return false;
  reached=d;return true
 }
 for(let i=1;i<=steps;i++)if(!check(i)){
  for(let j=1;j<4;j++)if(!check(i-1+j*.25))break;
  break
 }
 if(Math.abs(reached)<.02)return false;
 q.path.push([x+fx*reached,z+fz*reached]);q.yaw=yaw;
 return true
}
function shunt(P,nav,u,all,m,hull,damage,end,{history:h,now}){
 const path=u.path,p=path[0];
 if(!h||h.parkAfter>now||path.length<2||p===end||
    Math.hypot(p[0]-u.x,p[1]-u.z)>m.length*.75)return false;
 let q=h.parking;
 const fail=()=>{h.parking=null;h.parkAfter=now+8;return false};
 if(!q||q.first!==p||q.start[0]!==u.x||q.start[1]!==u.z||q.angle!==u.yaw){
  // Rejoin at the first point beyond the hull, within the current order.
  let i=0;
  while(i<Math.min(path.length,6)&&path[i]!==end&&Math.hypot(path[i][0]-u.x,path[i][1]-u.z)<m.length)i++;
  if(!i||i===path.length||i>=6)return fail();
  const goal=path[i],d=Math.hypot(goal[0]-u.x,goal[1]-u.z);
  if(d<m.length||d>m.length*3)return fail();
  const side=Math.sign(diff(Math.atan2(goal[0]-u.x,goal[1]-u.z),u.yaw))||1;
  h.parking=q={first:p,start:[u.x,u.z],angle:u.yaw,goal,i,side,at:now,trial:-1,n:0,path:[],yaw:u.yaw}
 }
 if(now-q.at>1.6||path[q.i]!==q.goal||path.indexOf(end)<q.i)return fail();
 if(!nav.local(all))return null;
 // A pending search uses a single shared slot and one stroke per tick.
 const accept=()=>{
  if(!reviseRoute(u,now,q.i,q.path,'shunt'))return fail();
  h.parking=h.probe=null;h.corner=q.goal;h.parkAfter=now+8;h.clearBy=now+8;
  // Stalled columns can already be near their route timeout.
  u.waitLine=Math.max(u.waitLine||0,h.clearBy);
  return true
 };
 if(q.trial<0){
  q.trial=0;
  if(q.i<2)return null;
  const f=Math.atan2(p[0]-u.x,p[1]-u.z),b=path[1],g=Math.atan2(b[0]-p[0],b[1]-p[1]);
  const side=Math.sign(diff(g,f)),step=m.r/7;
  const shift=(a,angle,d)=>[a[0]+Math.sin(angle)*d,a[1]+Math.cos(angle)*d];
  const back=shift(q.start,u.yaw+side*.04,-step);
  const push=shift(back,f+side*.1,2*step);
  const turn=shift(shift(b,f,3*step),g,-step);
  if(follow(P,m,limited(hull),damage,u,[back,push,turn,q.goal])){
   q.path=[back,push,turn];return accept()
  }
  return null
 }
 const setup=steering[q.trial],leg=setup[q.n]||release[q.n-setup.length];
 if(leg){
  q.n++;
  if(stroke(P,m,hull,damage,q,leg[0]*q.side,leg[1]))return null
 }else if(sweep(P,m,limited(hull),damage,q.path.at(-1),q.goal,q.yaw)!==undefined)return accept();
 if(++q.trial===steering.length){
  // If the rear is against a wall, turning further towards the next
  // waypoint only closes the gap. Reverse in two short arcs, then
  // straighten while moving ahead. Keep the original route intact.
  if(q.i===1&&u.mode==='push'&&u.stance==='assault'&&!u.manualOrder&&!u.pending&&
     !u.lostLinkAt&&u.lock<0&&u.contact<0&&u.engage<0){
   const turn=diff(Math.atan2(p[0]-u.x,p[1]-u.z),u.yaw),a=Math.abs(turn);
   if(a>.45&&a<1.45&&Math.hypot(p[0]-u.x,p[1]-u.z)>m.r*.9){
    const side=Math.sign(turn),move=([x,z],angle,step)=>[x+Math.sin(angle)*step,z+Math.cos(angle)*step];
    const tail=move(q.start,u.yaw-side*.62,-m.r*.15);
    const tuck=move(tail,u.yaw-side*.94,-m.r*.36);
    const lead=move(tuck,u.yaw+side*.06,m.r*.68);
    if(follow(P,m,limited(hull,200),damage,u,[tail,tuck,lead,p,q.goal])){
     q.path=[tail,tuck,lead,p];return accept()
    }
   }
  }
  return fail()
 }
 q.n=0;q.path=[];q.yaw=u.yaw;return null
}

// A firing pause can leave a stale string of temporary avoidance turns
// in front of a now-clear straight. Recheck only on an automatic restart.
export function rejoin(P,nav,u,all,m,hull,damage,end,h,equipment){
 const points=u.path,start=[u.x,u.z];
 if(h.corner&&points.includes(h.corner))return;
 let walked=0,p=start,at=-1;
 for(let j=0;j<Math.min(6,points.length);j++){
  const q=points[j];
  walked+=Math.hypot(q[0]-p[0],q[1]-p[1]);
  if(walked>m.length*3.5)break;
  const len=Math.hypot(q[0]-u.x,q[1]-u.z);
  if(j>0&&len>=m.length&&len<walked*.94&&P.segment(...start,...q,m.r))at=j;
  if(q===end)break;
  p=q
 }
 if(at<0||!nav.local(all))return;
 const goal=points[at],x=goal[0]-u.x,z=goal[1]-u.z;
 for(const v of all){
  if(!v||v===u||v.t!==u.t||v.k===2||v.out||v.hidden||v.dead)continue;
  const a=v.x-u.x,b=v.z-u.z,t=Math.min(1,(x*a+z*b)/(x*x+z*z));
  const o=equipment[v.k];
  if(t>0&&Math.hypot(a-t*x,b-t*z)<Math.hypot(o.r,o.length*.5)+m.r+1)return
 }
 if(sweep(P,m,limited(hull),damage,start,goal,u.yaw)===undefined)return;
 if(!reviseRoute(u,null,at,[],'rejoin'))return;
 h.corner=goal;h.clearBy=h.go;return true
}

// A safe centre line can still put the outside front corner against a
// barrier. Once the short turns have failed, look from a position behind
// the obstruction, and commit only a checked exit onto this same order.
function backOut(P,nav,u,all,m,hull,damage,end,h,now){
 if(!P.route||h.escapeAfter>now||!(u.wait>=.8)||u.mode!=='push'||u.stance!=='assault'||
    u.pending||u.manualOrder||u.lostLinkAt||u.contact>=0||u.lock>=0||u.engage>=0||
    h.corner&&u.path.includes(h.corner)&&h.clearBy>now)return false;
 const stop=u.path.indexOf(end);
 if(stop<1)return false;
 let i=0;
 while(i<stop&&i<12&&Math.hypot(u.path[i][0]-u.x,u.path[i][1]-u.z)<16)i++;
 const goal=u.path[i],d=Math.hypot(goal[0]-u.x,goal[1]-u.z);
 if(!i||d<12||d>42||!nav.local(all))return false;
 h.escapeAfter=now+8;
 const shift=Math.min(3,m.length*.4);
 const back=[u.x-shift*Math.sin(u.yaw),u.z-shift*Math.cos(u.yaw)];
 if(!P.segment(u.x,u.z,...back,m.r))return false;
 for(const v of all)if(v&&v!==u&&v.t===u.t&&v.k!==2&&!v.dead&&!v.out&&!v.hidden&&
    Math.hypot(v.x-back[0],v.z-back[1])<m.length+1)return false;
 const path=P.route(...back,...goal,m.r,{localBudget:1800,localOnly:true});
 if(!path?.length||path.length>12||Math.hypot(path.at(-1)[0]-goal[0],path.at(-1)[1]-goal[1])>.72)return false;
 path[path.length-1]=goal;
 let p=back,length=shift;
 for(const b of path){
  length+=Math.hypot(b[0]-p[0],b[1]-p[1]);
  if(length>d+18)return false;
  p=b
 }
 // A short sideways step just ahead can put the rear corner against
 // a second wall after the usual long reverse. Leave the tail in its
 // lane and check a half-length diagonal through the bend instead.
 let entry=[back,...path.slice(0,-1)];
 if(!follow(P,m,limited(hull,360),damage,u,[...entry,goal])){
  if(i<2||i>4)return false;
  const bend=u.path[i-1],dx=bend[0]-u.x,dz=bend[1]-u.z;
  const fx=Math.sin(u.yaw),fz=Math.cos(u.yaw),side=dx*fz-dz*fx;
  if(Math.hypot(dx,dz)>m.length*.75||Math.abs(side)<m.r||dx*fx+dz*fz<0||
     Math.abs(diff(Math.atan2(goal[0]-u.x,goal[1]-u.z),u.yaw))>.4)return false;
  const tail=[u.x-fx*m.r/7,u.z-fz*m.r/7],yaw=u.yaw+Math.sign(side)*Math.PI/4;
  const turn=[tail[0]+Math.sin(yaw)*m.length*.55,tail[1]+Math.cos(yaw)*m.length*.55];
  if(!follow(P,m,limited(hull,300),damage,u,[tail,turn,goal]))return false;
  entry=[tail,turn]
 }
 if(!reviseRoute(u,now,i,entry,'back-out'))return false;
 h.corner=goal;h.clearBy=now+10;h.escapeAfter=now+18;
 u.waitLine=Math.max(u.waitLine||0,h.clearBy);
 return true
}

// Move a delegated parked ally within its current post. No new duty or
// waypoint for the waiting vehicle, and no change to the original post.
export function easePost(P,nav,a,all,equipment,hull,damage){
 const {other:v,bay:{post,zone,radius},now,queue:q}=a;
 if(v.path.length||v.pending||v.manualOrder||v.engage>=0||v.contact>=0||!a.legs.length)return false;
 q.postAfter=now+.25;
 if(!nav.local(all))return false;
 q.postAfter=now+12;
 const m=equipment[v.k],reach=Math.hypot(m.length*.5,m.r),gap=reach+a.m.r+.55;
 const near=all.filter(w=>w&&w!==v&&w.t===v.t&&w.k!==2&&!w.dead&&!w.hidden&&!w.out&&
   Math.hypot(w.x-v.x,w.z-v.z)<16);
 const legal=limited(hull,220);
 for(let i=0;i<48;i++){
  const dir=v.yaw+((i%2?1:-1)*Math.ceil(i*.5))*Math.PI/24,fx=Math.sin(dir),fz=Math.cos(dir);
  const x=v.x+5.85*fx,z=v.z+5.85*fz;
  if(Math.hypot(x-post.x,z-post.z)>5.95||Math.hypot(x-zone.x,z-zone.z)>radius||
     clearance(x,z,a.legs)<gap)continue;
  if(near.some(w=>{
   const dx=w.x-v.x,dz=w.z-v.z,k=Math.max(0,Math.min(5.85,dx*fx+dz*fz)),o=equipment[w.k];
   return Math.hypot(dx-k*fx,dz-k*fz)<reach+Math.hypot(o.length*.5,o.r)+.35
  }))continue;
  if(sweep(P,m,legal,damage,[v.x,v.z],[x,z],v.yaw)===undefined)continue;
  if(!reviseRoute(v,now,0,[[x,z]],'vacate'))return false;
  a.u.waitLine=now+6;return true
 }
 return false
}

// One checked stroke. The ordinary driver retains the original hull,
// gearbox, speed and engagement checks on each subsequent step.
export function advanceFile(P,nav,a,all,equipment,hull,damage,overlap){
 const {relief:{heads,zone,radius,state:s,memory},queue:q,now}=a;
 q.reliefAfter=now+.25;
 if(!nav.local(all))return false;
 q.reliefAfter=now+3;
 const legal=limited(hull,220);
 let checks=440;
 return heads.some(tryOne);
 function tryOne(v){

  if(v!==a.other&&!P.segment(a.other.x,a.other.z,v.x,v.z,.4))return false;
  if(!memory||v.path.length||v.pending||v.manualOrder||v.dead||v.hidden||v.out||v.contact>=0)return false;
  const foe=v.engage>=0&&s.sight?.[v.t]?.[v.engage]===1?s.u[v.engage]:null;
  const limit=foe?(foe.k===2?38:48)+20*(v.maxHp>0?Math.max(0,1-v.hp/v.maxHp):0)+1:0;
  if(v.engage>=0&&(!foe||foe.t===v.t||foe.dead||foe.hidden||foe.out||Math.hypot(foe.x-v.x,foe.z-v.z)<limit))return false;

  const m=equipment[v.k],gap=Math.hypot(m.length*.5,m.r)+.35;
  const x=zone.x-v.x,z=zone.z-v.z,d=Math.hypot(x,z),angle=Math.atan2(x,z);
  const near=all.filter(w=>w&&w!==v&&w.t===v.t&&w.k!==2&&!w.dead&&!w.hidden&&!w.out&&
    Math.hypot(w.x-v.x,w.z-v.z)<17);
  // A stalled support vehicle may stay in the outer ring. Check that
  // there is no second waiting file before offering the shoulder.
  const support=a.m&&a.legs?.length&&v===a.other&&v.k===3&&v.engage<0&&v.routeFailed&&d>radius-2&&now-q.since>=28&&
   !all.some(w=>w&&w!==a.u&&w!==v&&w.t===v.t&&w.k!==2&&!w.out&&!w.hidden&&!w.dead&&w.path?.length&&
    Math.hypot(w.x-a.u.x,w.z-a.u.z)<18);
  // After one successful stroke the adjacent stationary hulls may be
  // parallel and too close for their circumscribed circles. Test the
  // oriented chassis with 20 cm extra clearance, including the pivot.
  const tight=overlap&&!v.routeFailed&&now-q.since>=12&&near.every(w=>w.v<.2);
  const padded=tight&&{...m,r:m.r+.2,length:m.length+.4};
  const exact=(x,z,yaw,m,D)=>checks-->0&&hull(x,z,yaw,m,D)&&
   !near.some(w=>overlap(x,z,yaw,padded,w)>0);
  const angles=[0,.14,-.14,.3,-.3,.5,-.5,.72,-.72];
  if(support)angles.push(1.1,-1.1,1,-1,.92,-.92,1.14,-1.14);
  if(tight)angles.push(.45,-.45,.9,-.9);
  for(const len of [7.5,6,5,4,3,2.5,2])for(const turn of angles){
   const sideBay=!tight&&Math.abs(turn)>.72;
   const dir=angle+turn,fx=Math.sin(dir),fz=Math.cos(dir),p=[v.x+len*fx,v.z+len*fz];
   const yaw=Math.abs(diff(dir,v.yaw));
   if(yaw>1.15&&(sideBay||yaw<=2.4))continue;
   const end=Math.hypot(p[0]-zone.x,p[1]-zone.z);
   if(sideBay?(end<radius-1.8||end>d-.55||clearance(...p,a.legs)<gap+a.m.r):end>Math.min(radius-2,d-(tight?1:2)))continue;
   if(foe){
    const dx=foe.x-v.x,dz=foe.z-v.z,k=Math.max(0,Math.min(len,dx*fx+dz*fz));
    if(Math.hypot(dx-k*fx,dz-k*fz)<limit)continue
   }
   const close=near.some(w=>{
    const dx=w.x-v.x,dz=w.z-v.z,k=Math.max(0,Math.min(len,dx*fx+dz*fz)),o=equipment[w.k];
    const radius=gap+Math.hypot(o.length*.5,o.r);
    if(Math.hypot(dx-k*fx,dz-k*fz)>=radius)return false;
    // A circle still protects the pivot. Once facing the checked straight
    // stroke, the adjacent stationary hull needs only its projected span.
    if(!sideBay||w.path.length||w.v>.1||
       Math.hypot(dx,dz)<radius)return true;
    const side=Math.abs(dx*fz-dz*fx),angle=dir-w.yaw;
    return side<m.r+o.r*Math.abs(Math.cos(angle))+.5*o.length*Math.abs(Math.sin(angle))+.45
   });
   if(close&&!tight)continue;
   if(sweep(P,m,close?exact:legal,damage,[v.x,v.z],p,v.yaw)===undefined)continue;
   if(!reviseRoute(v,now,0,[p],'advance'))return false;
   memory.set(v.path,{next:0,tries:0,by:-1,corner:p,clearBy:now+9,file:p,go:now+9});
   a.u.waitLine=now+5;a.history.at=now;return true
  }
  return false
 }
}

// A parked hull can catch the side of a turning follower outside the
// forward forecast. Ask the real blocker to continue its own current leg.
export function nudgeCrossing(P,nav,u,a,all,m,hull,damage,overlap){
 const {u:v,history:h,now}=a;
 if(!h||h.rest>now||h.go>now||h.crossAfter>now||v.v>.15||v.pending||!v.path.length||
    v.mode!=='push'||v.manualOrder||v.lostLinkAt||v.routeFailed||v.lock>=0||v.contact>=0||
    u.pending||u.engage>=0||u.manualOrder||u.lostLinkAt||u.lock>=0||u.contact>=0||u.mode!=='push')return;
 const p=v.path[0],d=Math.hypot(p[0]-v.x,p[1]-v.z),r=Math.min(d,3);
 if(r<1)return;
 const q=[v.x+(p[0]-v.x)*r/d,v.z+(p[1]-v.z)*r/d];
 h.crossAfter=now+.25;
 if(!nav.local(all))return;
 h.crossAfter=now+2;
 const near=all.filter(w=>w&&w!==v&&w.t===v.t&&w.k!==2&&!w.dead&&!w.hidden&&!w.out&&
   Math.hypot(w.x-v.x,w.z-v.z)<13);
 const clear=(x,z,y,m,D)=>hull(x,z,y,m,D)&&!near.some(w=>overlap(x,z,y,m,w)>0);
 if(sweep(P,m,limited(clear,72),damage,[v.x,v.z],q,v.yaw)===undefined)return;
 h.crossBy=u.i;h.crossLife=u.entryAt;h.crossUntil=now+.3;
 if(d<8||Math.abs(diff(Math.atan2(p[0]-v.x,p[1]-v.z),v.yaw))<=2.4)
  h.crossCheck={first:p,x:v.x,z:v.z,reach:r,epoch:a.epoch,at:now,bx:u.x,bz:u.z,yaw:u.yaw,peer:u.path.at(-1)};
 else delete h.crossCheck
}

// On a long march a failed shooter may be pointing into a wall. Check a
// short straight reverse and a new forward pocket before moving either end.
export function freePocket(P,nav,a,all,equipment,hull,damage){
 const {other:v,now,pocket:{s,h,zone,foe}}=a;
 if(v.path.length||v.dead||v.out||v.hidden||v.pending||v.manualOrder||v.lock>=0||
    v.contact>=0||v.engage!==foe||s.sight?.[v.t]?.[foe]!==1||!v.routeFailed)return;
 const e=s.u[foe],m=equipment[v.k];
 if(!e||e.t===v.t||e.dead||e.hidden||e.out)return;
 const range=Math.hypot(v.x-e.x,v.z-e.z),stand=(e.k===2?38:48)+20*(v.maxHp>0?Math.max(0,1-v.hp/v.maxHp):0);
 if(range<stand+1)return;
 h.pocketAfter=now+.25;
 if(!nav.local(all))return;
 h.pocketAfter=now+6;
 const legal=limited(hull,220),r=Math.hypot(m.r,m.length*.5);
 const near=all.filter(w=>w&&w!==v&&w.k!==2&&w.t===v.t&&!w.dead&&!w.out&&!w.hidden&&Math.hypot(w.x-v.x,w.z-v.z)<23);
 const start=[v.x,v.z],distance=Math.hypot(v.x-zone.x,v.z-zone.z);
 function clear(p,fx,fz,len){
  function margin(w){
   const dx=w.x-p[0],dz=w.z-p[1],k=Math.max(0,Math.min(len,dx*fx+dz*fz));
   return Math.hypot(dx-k*fx,dz-k*fz)
  }
  return margin(e)>=range-.001&&!near.some(w=>margin(w)<r+Math.hypot(equipment[w.k].length*.5,equipment[w.k].r)+.35)
 }
 const bx=-Math.sin(v.yaw),bz=-Math.cos(v.yaw);
 for(const length of [1,1.5,.75,2.25]){
  const back=[v.x+length*bx,v.z+length*bz];
  if(!clear(start,bx,bz,length)||sweep(P,m,legal,damage,start,back,v.yaw)===undefined)continue;
  for(const len of [6,7.5])for(const side of [8,-8,7,-7,9,-9,6,-6,10,-10,11,-11,12,-12]){
   const dir=v.yaw+side*Math.PI/24,fx=Math.sin(dir),fz=Math.cos(dir);
   const x=back[0]+len*fx,z=back[1]+len*fz,p=[x,z];
   if(Math.hypot(x-zone.x,z-zone.z)>distance-.5||clearance(x,z,a.legs)<r+a.m.r+.85||
      !clear(back,fx,fz,len)||sweep(P,m,legal,damage,back,p,v.yaw)===undefined)continue;
   if(!reviseRoute(v,now,0,[back,p],'pocket'))return false;
   h.apron=back;h.file=h.corner=p;h.clearBy=h.go=now+9;
   a.history.at=now;return true
  }
 }
}

// A stopped flank can sit just beyond the driver's short centre line.
// After two failed reverses, check a different street to this same post.
export function leaveBend(P,nav,a,other,all,equipment,end,hull,damage,overlap,backs){
 const {u,m,history:h,now,postTurn:post}=a;
 if(!post||other.v>.15||!P.bounds||!P.route||end!==u.path.at(-1)||
    end[0]!==post.x||end[1]!==post.z||h.corner&&u.path.includes(h.corner))return false;
 const d=Math.hypot(u.x-end[0],u.z-end[1]);
 if(d<18||d>=60||h.exitTried)return false;
 let q=h.caught;
 if(!q||q.by!==other.i||q.life!==other.entryAt||Math.hypot(other.x-q.x,other.z-q.z)>1||
    Math.hypot(u.x-q.ux,u.z-q.uz)>2){
  h.caught={by:other.i,life:other.entryAt,x:other.x,z:other.z,ux:u.x,uz:u.z,at:now};return false
 }
 if(backs<2||now-q.at<10||!nav.local(all))return false;
 h.exitTried=true;
 const [x0,z0,x1]=P.bounds,w=x1-x0+1,near=[];
 for(const v of all){
  if(!v||v===u||v.t!==u.t||v.k===2||v.dead||v.out||v.hidden)continue;
  const gap=Math.hypot(u.x-v.x,u.z-v.z);
  if(gap>d+34)continue;
  const o=equipment[v.k],r=Math.min(gap-.8,Math.hypot(o.r,o.length*.5)+m.r+.75);
  near.push({v,r2:r*r})
 }
 const xMin=Math.min(u.x,end[0])-12,xMax=Math.max(u.x,end[0])+12;
 const zMin=Math.min(u.z,end[1])-12,zMax=Math.max(u.z,end[1])+12;
 const blocked={has:k=>{
  const x=x0+k%w,z=z0+(k/w|0);
  return x<xMin||x>xMax||z<zMin||z>zMax||near.some(({v,r2})=>(v.x-x)**2+(v.z-z)**2<r2)
 }};
 const path=P.route(u.x,u.z,...end,m.r,{blocked,localBudget:4200,localOnly:true});
 if(!path?.length||path.length>14||Math.hypot(path.at(-1)[0]-end[0],path.at(-1)[1]-end[1])>.72)return false;
 path[path.length-1]=end;
 const len=points=>{
  let x=u.x,z=u.z,sum=0;
  for(const [a,b] of points){sum+=Math.hypot(a-x,b-z);x=a;z=b}
  return sum
 };
 // Leave room to pivot without leaning on the crew at the junction.
 const step=m.r*.85;
 path.unshift([u.x-step*Math.sin(u.yaw),u.z-step*Math.cos(u.yaw)]);
 // Refuse a new detour if it adds distance or leaves this neighbourhood.
 if(len(path)>Math.min(96,d*1.65+6,len(u.path))||
    path.some(p=>Math.hypot(p[0]-end[0],p[1]-end[1])>d+2))return false;
 const clear=(x,z,y,m,D)=>hull(x,z,y,m,D)&&!near.some(({v})=>overlap(x,z,y,m,v)>0);
 if(!follow(P,m,limited(clear,720),damage,u,path))return false;
 if(!reviseRoute(u,now,u.path.length-1,path.slice(0,-1),'leave-bend'))return false;
 h.corner=end;h.clearBy=now+18;h.branchAfter=now+24;
 u.v=u.wait=0;u.waitLine=now+5;
 return true
}
