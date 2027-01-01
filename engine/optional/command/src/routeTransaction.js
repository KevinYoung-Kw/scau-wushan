// SPDX-License-Identifier: MIT
// One ledger per live unit. The queue serialises its plain record beside the
// command links, so the endpoint reference survives a structured clone.
const motion=new WeakMap();
const sq=(x,z)=>x*x+z*z;
const near=(p,q)=>p&&q&&sq(p[0]-q[0],p[1]-q[1])<.01**2;
const point=p=>Array.isArray(p)&&p.length===2&&Number.isFinite(p[0])&&Number.isFinite(p[1]);
export const validPath=points=>Array.isArray(points)&&points.length>0&&points.every(point);
export const routeRecord=u=>motion.get(u);
export function bindRoute(u,record){
 if(record)motion.set(u,record);
 else motion.delete(u)
}
function fresh(u,now){
 return {x:u.x,z:u.z,time:now,stalled:false}
}
// A new proposal may restart the immediate stall timer. Only measured
// displacement earns another full set of retries in this neighbourhood.
export function trackRoute(u,now,end){
 let r=motion.get(u);
 if(!r||now<r.time||r.end&&end&&r.end!==end){
  motion.set(u,r=fresh(u,now))
 }
 r.end=end;r.now=now;
 if(!u.path.length||sq(u.x-r.x,u.z-r.z)>1){
  r.x=u.x;r.z=u.z;r.time=now;r.stalled=false
 }else r.stalled=now-r.time>1.65;
 const q=r.recovery;
 if(q&&sq(u.x-q.x,u.z-q.z)>4){
  delete r.recovery
 }
 if(r.change&&!r.change.effective&&sq(u.x-r.change.x,u.z-r.change.z)>4)r.change.effective=true;
 return r
}
export function renewTrial(r){
 // Restart steering only after an explicit retry has paid its backoff.
 // Preserve the total failed attempts, duration and last successful turn.
 if(!r.recovery)return;
 r.recovery.attempts=r.recovery.next=0;delete r.recovery.until
}
// This is the only operation that can introduce a new leg. Appending a
// command does not interrupt a driver who is already taking a checked turn.
export function installRoute(u,now,path,mode,append,task){
 if(append)u.path.push(...path);
 else{
  const old=routeRecord(u);
  if(!old?.recovery||old.task!==task||old.zone!==task?.zone)bindRoute(u);
  else renewTrial(old);
  u.path=path;u.mode=mode;u.wait=0;
  const r=trackRoute(u,now,path.at(-1));
  if(task){r.task=task;r.zone=task.zone}
 }
 u.lock=-1;u.breach=null
}
function episode(r){
 return r.recovery??={x:r.x,z:r.z,since:r.time,attempts:0,next:0}
}
// The convoy can persist across a change of local path. An old save
// may already have spent several full retry intervals in the same queue.
export function recordQueue(u,since){
 const r=motion.get(u);
 if(!r||r.now-since<1.65)return;
 const q=episode(r);
 q.since=Math.min(q.since,since)
}
// A failed search and a committed route change are distinct outcomes.
// Repeated automatic orders at the same location keep this clock.
export function retryRoute(u,now,delay){
 let r=motion.get(u);
 if(!r)motion.set(u,r=fresh(u,now));
 const q=episode(r);
 q.failures=(q.failures||0)+1;
 q.retry=now+(delay??Math.min(12,.25*2**Math.min(6,q.failures-1)));
 return q.retry
}
// A centre route and a failed physical turn are different observations.
// Keep a small set of rejected first steps with the recovery episode,
// across route retries at this spot. Only an actual static obstruction
// observed this tick can veto a repeat. Motion or a map change releases it.
function sameTurn(u,p,b){
 return sq(u.x-b.x,u.z-b.z)<.01**2&&Math.abs(u.yaw-b.yaw)<.01&&near(p,b.point)
}
export function blockedTurn(u,epoch){
 const r=motion.get(u),q=r?.recovery,p=u.path[0];
 if(!q||!p||!r.task||r.zone!==r.task.zone||u.k===2||!Number.isFinite(epoch))return;
 if(q.wall?.epoch!==epoch)q.wall={epoch,steps:[]};
 const w=q.wall;
 w.observed=r.now;
 if(!w.steps.some(b=>sameTurn(u,p,b))){
  if(w.steps.length===6)w.steps.shift();
  w.steps.push({x:u.x,z:u.z,yaw:u.yaw,point:[p[0],p[1]]})
 }
 return w
}

// Replace only a prefix of this leg. Retain the array identity (steering
// state) and the endpoint identity (march orders), including equal-coordinate
// successive stops. Invalid or unchanged proposals have no side effects.
export function reviseRoute(u,now,skip,points,reason){
 const path=u.path,r=motion.get(u);
 now??=r?.now??0;
 if(!Number.isFinite(now)||now<r?.now||!Number.isInteger(skip)||skip<0||skip>path.length||
    !Array.isArray(points)||!points.every(point)||!points.length&&!skip)return false;
 const end=r?.end??path.at(-1);
 if(end){
  const last=path.indexOf(end);
  if(last<0||skip>last+1||skip===last+1&&points.at(-1)!==end)return false;
  const item=points.indexOf(end);
  if(item!==-1&&(skip!==last+1||item!==points.length-1))return false;
  if(last+1<path.length&&points.some(p=>path.indexOf(p)>last))return false
 }
 if(skip===points.length&&points.every((p,i)=>near(p,path[i])))return false;
 const prev=r?.recovery;
 // Once a trial expires, refuse further churn instead of committing a
 // change with an already-expired timestamp. A new command, a budgeted
 // retry or two metres of net movement opens a fresh trial.
 if(prev&&(prev.next>now||now>=prev.until)&&sq(u.x-prev.x,u.z-prev.z)<=4)return false;
 const first=points[0]??path[skip];
 if(!first||!skip&&near(first,path[0]))return false;
 if(prev?.wall?.observed===now&&prev.wall.steps.some(b=>sameTurn(u,first,b)))return false;
 const rec=r||fresh(u,now),q=episode(rec);
 path.splice(0,skip,...points);
 if(!r)motion.set(u,rec);
 q.attempts++;
 q.next=now+(q.attempts<3?0:Math.min(12,.5*2**Math.min(5,q.attempts-3)));
 q.until??=now+(u.k===2?14:8);
 rec.change={reason,at:now,x:u.x,z:u.z,effective:false};
 rec.changes=(rec.changes||0)+1;
 rec.now=now;rec.x=u.x;rec.z=u.z;
 rec.time=now;rec.stalled=false;
 u.wait=0;
 return true
}
// Called by the owner-only perspective. Return values, never command links,
// snapshots of the opposing side, or references into mutable route state.
export function routeStatus(u,now){
 const r=motion.get(u);
 if(!r)return;
 const q=r.recovery,c=r.change,stall=Math.max(0,Math.floor(now-r.time));
 if(!u.path.length&&!u.routeFailed&&!u.pending)return;
 if(!q&&!r.stalled&&(!c||c.effective&&now-c.at>12))return;
 return {stall,elapsed:q?Math.max(0,Math.floor(now-q.since)):stall,
  changes:r.changes||0,reason:c?.reason||'',age:c?Math.max(0,Math.floor(now-c.at)):0,
  effective:!!c?.effective,retryIn:Math.max(0,Math.ceil(Math.max(q?.next||0,q?.retry||0)-now))}
}
