// SPDX-License-Identifier: MIT
import {advanceFile,easePost} from './vehicleTurnout.js';
import {available,delegated} from './sectorCommand.js';
const sq=(x,z)=>x*x+z*z;
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);

// Automatic retries replace the whole route, including its short-term
// steering. A queue belongs to the same crew, location and obstruction.
export function watchQueue(s,a,queues){
 const {u,other}=a,task=s.tasks?.[u.i],now=s.time;
 let q=queues.get(u);
 if(!s.battle||task?.autoSector!==true||task.zone==null||!delegated(s,u)||
    u.lock>=0||u.engage>=0||u.contact>=0||u.lostLinkAt||u.v>.5){
  queues.delete(u);return
 }
 if(q&&(task.zone!==q.zone||task.sector!==q.sector||q.life!==u.entryAt||now-q.last>2||now<q.last||sq(q.x-u.x,q.z-u.z)>4)){
  queues.delete(u);q=null
 }
 if(u.pending||!u.path.length)return;
 if(u.mode!=='push'||a.kind!=='follow'||a.cap>.9||other.v>.5){
  queues.delete(u);return
 }
 if(!q||q.by!==other.i||q.entry!==other.entryAt||sq(q.bx-other.x,q.bz-other.z)>4){
  q={by:other.i,entry:other.entryAt,life:u.entryAt,x:u.x,z:u.z,bx:other.x,bz:other.z,
   since:now,zone:task.zone,sector:task.sector,next:0};
  queues.set(u,q)
 }
 q.last=now;a.following=true;
 // A packed junction gets a short forward branch before the driver
 // tries a close return into the lane. Longer exits still need a full wait.
 const age=now-q.since;
 if(age>=6&&!(q.reliefAfter>now)&&blockedPost(s,a,q))return;
 if(age>=28&&!(q.postAfter>now)&&postBay(s,a,q))return;
 if(age>=28&&now>=q.next)a.queue=q;
 else if(age>=5&&age<28&&now>=q.next&&!(q.check>now)){
  if(!q.search&&!packed(u,s.u)){q.check=now+3;return}
  a.short=true;a.queue=q
 }
}
function firingQueue(a,frames){
 let b=frames.get(a.other);
 for(let i=0;i<6&&b&&b!==a&&b.u.v<.5;i++){
  if(b.history?.go>a.now)return false;
  if(b.u.engage>=0)return true;
  if(b.kind!=='follow'||!b.other||b.cap>.9)return false;
  b=frames.get(b.other)
 }
 return false
}
// On a packed bend, a short recovery can turn back into the same lane.
// Look for an open point beyond the column, inside the active order.
function joinPoint(u,end,list){
 const reach=list?32:54,limit=list?72:74;
 let walked=0,last=[u.x,u.z],skip=0;
 for(const p of u.path){
  const d=distance(last,p);
  if(walked+d>limit){
   const k=(limit-walked)/d;
   return {goal:[last[0]+(p[0]-last[0])*k,last[1]+(p[1]-last[1])*k],walked:limit,skip}
  }
  walked+=d;skip++;last=p;
  if(p===end||walked>=reach&&(!list||freeLine(p,p,list)))return {goal:p,walked,skip}
 }
}
function packed(u,all){
 let n=0;
 for(const v of all){
  if(!v||v.t!==u.t||v.k===2||v.dead||v.out||v.hidden||!(v.engage>=0)||v.v>=.5)continue;
  if(sq(u.x-v.x,u.z-v.z)<24**2&&++n>=4)return true
 }
 return false
}
function parked(all,u,equipment,space){
 const list=[];
 for(const v of all){
  if(!v||v===u||v.t!==u.t||v.k===2||v.out||v.hidden||v.dead||v.v>=.5||
     sq(v.x-u.x,v.z-u.z)>192**2)continue;
  const o=equipment[v.k],r=Math.hypot(o.r,o.length*.5)+equipment[u.k].r+.75;
  // Avoid bunching at another firing position. Keep the bottleneck
  // itself accessible and relax only this extra spacing on later tries.
  const spread=space&&v.engage>=0&&sq(v.x-u.x,v.z-u.z)>28**2;
  list.push({x:v.x,z:v.z,r:spread?Math.max(r,12):r})
 }
 return list
}
function freeLine(p,b,list){
 const dx=b[0]-p[0],dz=b[1]-p[1],n=sq(dx,dz)||1;
 for(const v of list){
  const x=v.x-p[0],z=v.z-p[1],t=Math.max(0,Math.min(1,(x*dx+z*dz)/n));
  if(sq(x-dx*t,z-dz*t)<v.r*v.r)return false
 }
 return true
}
// Verify a complete exit, including the initial pivot, before replacing
// any part of the active leg. The normal driver still checks each tick.
function commit(P,a,path,join,end,list,hull,damage){
 const {m,u,now,queue:q,history:h}=a,{goal,walked,skip}=join;
 if(!path?.length||distance(path.at(-1),goal)>.72)return false;
 path[path.length-1]=goal;
 const start=[u.x,u.z],direct=distance(start,end);
 // Keep the extra distance below both the remaining trip allowance and
 // the distance the crew could have driven while it waited.
 const limit=walked+Math.min(a.short?24:320,1.35*direct,(now-q.since)*m.v);
 let len=0,prev=start;
 for(const p of path){
  len+=distance(prev,p);
  if(len>limit||!freeLine(prev,p,list)||!P.segment(...prev,...p,m.r))return false;
  prev=p
 }
 if(skip<u.path.length&&goal!==end&&!P.segment(...goal,...u.path[skip],m.r))return false;
 const first=path[0],dx=first[0]-u.x,dz=first[1]-u.z;
 if(a.short&&dx*(end[0]-u.x)+dz*(end[1]-u.z)<-.25*Math.hypot(dx,dz)*direct)return false;
 const yaw=Math.atan2(dx,dz)-u.yaw;
 let delta=Math.atan2(Math.sin(yaw),Math.cos(yaw));
 if(sq(dx,dz)<64&&Math.abs(delta)>2.4)delta-=Math.sign(delta)*Math.PI;
 const n=Math.ceil(Math.abs(delta)/.055);
 for(let j=1;j<=n;j++)if(!hull(u.x,u.z,u.yaw+delta*j/n,m,damage))return false;
 u.path.splice(0,skip,...path);
 h.corner=first;h.clearBy=now+8;h.next=now+5;h.branchAfter=now+20;
 u.v=u.wait=0;u.waitLine=now+5;
 return true
}
export function relieveQueue(P,nav,a,frames,all,equipment,hull,damage){
 const {u,now,history:h,queue:q}=a;
 if(a.relief)return advanceFile(P,nav,a,all,equipment,hull,damage);
 if(a.bay)return easePost(P,nav,a,all,equipment,hull,damage);
 if(u.engage>=0||u.pending||u.manualOrder||u.lostLinkAt||u.lock>=0||u.contact>=0||u.mode!=='push'||!P.bounds||!P.route||
    h.corner&&u.path.includes(h.corner)&&h.clearBy>now||!a.short&&!firingQueue(a,frames))return false;
 const end=nav.active(u)?.end||u.path.at(-1),start=[u.x,u.z];
 if(!end||distance(start,end)<60||!u.path.includes(end))return false;
 const list=parked(all,u,equipment,!a.short&&now-q.since<52);
 const join=joinPoint(u,end,a.short?list:null);
 const timer=a.short?'check':'next';
 if(!join||!freeLine(start,start,list)||!freeLine(join.goal,join.goal,list)){q[timer]=now+3;return false}
 if(!nav.local(all)){q[timer]=now+.15;return false}
 const path=search(P,a,join,list);
 if(path===null){u.waitLine=now+1;return true}
 delete q.search;
 q[timer]=now+(a.short?8:12);
 if(!commit(P,a,path,join,end,list,hull,damage))return false;
 q.next=now+45;
 return true
}

// A two-metre flood spans the neighbouring block. Bound work per
// navigation slot and keep the frontier in the save, never in a closure.
const width=129,centre=64*(width+1),steps=[1,-1,width,-width,1+width,1-width,-1+width,-1-width];
function search(P,a,join,list){
 const {u,m,queue:q}=a;
 let f=q.search;
 if(f&&a.now-f.at>(a.short?1:2.5))return false;
 if(!f||distance(f.goal,join.goal)>.1||f.first!==u.path[0]){
  f=q.search={at:f?.at??a.now,first:u.path[0],goal:join.goal,x:Math.round(u.x),z:Math.round(u.z),read:0,write:1,
   queue:new Int16Array(width*width),prev:new Int16Array(width*width)};
  f.queue[0]=centre;f.prev.fill(-1);f.prev[centre]=centre
 }
 const point=i=>[f.x+(i%width-64)*2,f.z+((i/width|0)-64)*2];
 const clear=(p,b)=>P.segment(...p,...b,m.r)&&freeLine(p,b,list);
 const start=[u.x,u.z],goal=join.goal,stop=f.read+(a.short?135:220);
 while(f.read<f.write&&f.read<stop){
  const i=f.queue[f.read++],p=i===centre?start:point(i);
  if(sq(p[0]-goal[0],p[1]-goal[1])<16&&clear(p,goal)){
   const raw=[goal];
   for(let j=i;j!==centre;j=f.prev[j])raw.push(point(j));
   raw.reverse();
   const path=[];
   for(let j=0;j<raw.length;){
    const from=path.at(-1)||start;
    let k=Math.min(j+16,raw.length-1);
    while(k>j&&!clear(from,raw[k]))k--;
    path.push(raw[k]);j=k+1
   }
   return path
  }
  for(const d of steps){
   const j=i+d;
   if(f.prev[j]!==-1||Math.abs(i%width-j%width)>1)continue;
   const b=point(j);
   if(!clear(p,b))continue;
   f.prev[j]=i;f.queue[f.write++]=j
  }
 }
 return f.read<f.write?null:false
}

// Do not turn a whole chassis back into its own advancing file. Project
// only visible friendly movement and leave short reverse strokes alone.
export function turnsIntoColumn(P,u,all,equipment,first){
 const x=first[0]-u.x,z=first[1]-u.z,d=Math.hypot(x,z);
 if(d<8||x*Math.sin(u.yaw)+z*Math.cos(u.yaw)>-.75*d)return false;
 const fx=x/d,fz=z/d;
 for(const v of all){
  if(!v||v===u||v.t!==u.t||v.k===2||v.dead||v.hidden||v.out||v.v<.5)continue;
  const a=v.x-u.x,b=v.z-u.z,along=a*fx+b*fz;
  if(along<0||along>d+4*v.v)continue;
  const dx=Math.sin(v.yaw),dz=Math.cos(v.yaw);
  if(fx*dx+fz*dz>-.75)continue;
  // Check where the follower will enter the new leg, while the driver
  // still needs time to swivel, accelerate and clear the junction.
  const travel=Math.min(4*v.v,along),ox=a+dx*travel,oz=b+dz*travel;
  if(Math.abs(ox*fz-oz*fx)>equipment[u.k].r+equipment[v.k].r+1)continue;
  const t=Math.max(0,Math.min(d,ox*fx+oz*fz));
  if(P.segment(u.x+fx*t,u.z+fz*t,u.x+ox,u.z+oz,.4))return true
 }
 return false
}

// Only an idle crew already at its assigned post can vacate the lane.
// Stay inside both the objective and the commander's arrival tolerance.
function postBay(s,a,q){
 const {u,other:v}=a,b=s.tasks[v.i],post=b?.post,zone=s.zones?.[q.zone];
 if(!zone||!(s.rules?.radius>2)||b?.autoSector!==true||b.zone!==q.zone||post?.zone!==q.zone||
    b.handoff!=null||b.held!=null||b.duty||!available(s,v)||!available(s,u)||
    v.t!==u.t||v.mode!=='hold'||v.path.length||v.v>.01||v.lostLinkAt||v.lock>=0||
    v.routeFailed||v.retryOrder||v.sup>=35||v.serial15||v.march15||v.paused15||
    Math.hypot(v.x-post.x,v.z-post.z)>1||Math.hypot(v.x-zone.x,v.z-zone.z)>s.rules.radius-2)return false;
 a.bay={post,zone,radius:s.rules.radius-2};a.queue=q;return true
}

// A failed automatic arrival can still be inside the objective. It is
// then exempt from another order, even if it blocks the only approach.
export function arrival(s,u){
 const task=s.tasks?.[u.i],zone=s.zones?.[task?.zone],radius=s.rules?.radius;
 if(!s.battle||!zone||!(radius>2)||task?.autoSector!==true||task.kind!=='zone'||
    task.duty||task.held!=null||task.handoff!=null||u.pending||u.lock>=0||u.lostLinkAt||
    u.contact>=0||u.contactAt>s.time||u.brakeUntil>s.time||u.retryOrder||
    u.serial15||u.march15||u.paused15||!delegated(s,u)||
    sq(u.x-zone.x,u.z-zone.z)>(radius+18)**2)return;
 return zone
}
export function stranded(s,u,zone){
 const task=s.tasks[u.i];
 return u.mode==='hold'&&!u.path.length&&u.v<=.01&&u.sup<35&&
  !task.post&&(u.routeFailed||task.retries>0)&&
  sq(u.x-zone.x,u.z-zone.z)<=(s.rules.radius+(u.k===3?12:-2))**2
}
function blockedPost(s,a,q){
 const {u,other:v,arrival:zone}=a;
 if(!zone||!available(s,u)||v.t!==u.t||arrival(s,v)!==zone||!stranded(s,v,zone))return false;
 // First try the next crew inward. Moving it can open a berth for the
 // immediate obstruction. Neither a manual order nor a post may be moved.
 const radius=s.rules.radius;
 let head=v,dist=Math.hypot(v.x-zone.x,v.z-zone.z);
 for(const w of s.u){
  if(!w||w===u||w===v||w.t!==u.t||w.k===2||w.hidden||w.dead||w.out||
     sq(w.x-v.x,w.z-v.z)>13**2||arrival(s,w)!==zone||!stranded(s,w,zone))continue;
  const d=Math.hypot(w.x-zone.x,w.z-zone.z);
  if(d>radius*.26&&d<dist-3){head=w;dist=d}
 }
 a.relief={heads:head===v?[v]:[head,v],zone,radius,state:s};a.queue=q;return true
}
