import {seenBy} from './visibility.js';
import {changePose,firingPose,muzzle} from './squadMotion.js';
import {exposed} from './exposure.js';
import {heldZone,stays} from './shelter.js';
// Breakthrough only. Numbers here tune the on-screen spacing of the game actors.
export const footReach=59;
export const gameReach=(s,u,eq)=>s.battle&&u.k===2?footReach:eq[u.k].range;
const sq=(a,b)=>a*a+b*b;
const dist2=(a,b)=>sq(a.x-b.x,a.z-b.z);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));

// Check the segment, not an infinite line. The unit bound includes stragglers.
// No references to actors are retained in serialized simulation state.
export function obstructed(s,unit,m,q){
 const dx=q.x-m.x,dz=q.z-m.z,L=Math.sqrt(dx*dx+dz*dz);
 if(L<.01)return true;
 const X=dx/L,Z=dz/L;
 for(const u of s.u){
  if(u.dead||u.t!==unit.t)continue;
  const x=u.x-m.x,z=u.z-m.z,d=x*X+z*Z;
  if(!u.men){
   if(d>0&&d<L&&Math.abs(x*Z-z*X)<1.55)return true;
   continue
  }
  const r=(u.spreadBound||0)+.75;
  if(d< -r||d>L+r||Math.abs(x*Z-z*X)>r)continue;
  for(const a of u.men)if(a!==m&&a.hp){
   const ax=a.x-m.x,az=a.z-m.z,k=ax*X+az*Z;
   if(k>0&&k<L&&Math.abs(ax*Z-az*X)<.47)return true
  }
 }
 return false
}
function settle(m,x,z){
 m.tx=x;m.tz=z;m.track=false
}
function offset(P,s,u,m,q,back){
 const zone=heldZone(s,u,m);
 const a=Math.atan2(q.x-m.x,q.z-m.z),X=Math.sin(a),Z=Math.cos(a),dir=m.id%2?1:-1;
 for(const side of [dir,-dir,0]){
  const length=back?3.8:.55,step=side*(back?1.35:1.65);
  const x=m.x-X*length+Z*step,z=m.z-Z*length-X*step;
  if(stays(s,zone,x,z)&&P.segment(m.x,m.z,x,z,.32))return {x,z}
 }
}
// Prefer a previously seen member while the same contact remains available.
// Retain the exact id on adjacent updates, even when another soldier is nearer.
function pick(m,v,now){
 if(!v.men)return dist2(m,v)<=footReach**2?v:null;
 const lock=m.foe===v.i&&v.men[m.victim];
 if(lock?.hp&&dist2(m,lock)<=footReach**2&&now>=(m.skipUntil||0))return lock;
 const n=v.men.length,first=(m.id*7+(m.retry||0)*5+Math.floor(now/5))%n;
 let target=null,D=footReach**2;
 for(let i=0;i<n;i++){
  const p=v.men[(i+first)%n];if(!p.hp||p===lock&&now<m.skipUntil)continue;
  const d=dist2(m,p);
  if(d<D){target=p;D=d;if(d<48**2)break}
 }
 return target
}
// A revealed marker can be in reach while every member is outside it.
// Review at most two other bodies. The team budget is local to this tick.
function secondLook(P,s,u,m,primary,rejected,enemies,now,clear,ctx){
 if(!ctx||!enemies||!s.sight||!s.battle||m.cover||m.crawling||m.avoid||
  m.relocating||m.speed>.28||u.infil||u.jobSite||!primary.men)return;
 const counts=ctx.contactRays??=[0,0],t=u.t;
 if(counts[t]>=12)return;
 let left=2;
 const test=(v,q)=>{
  if(!q?.hp||q.hidden||q===rejected||q.j===m.victim&&m.foe===v.i&&m.skipUntil>now||
     dist2(m,q)>footReach**2)return;
  left--;
  counts[t]++;
  if(!clear(P,s,m,q)||obstructed(s,u,m,q))return;
  const h=muzzle(m);
  const pose=firingPose(P,s,m,q,now,(P,s,m,q,y)=>{
   if(y===h)return true;
   if(counts[t]>=12)return false;
   counts[t]++;
   return clear(P,s,m,q,y)
  });
  if(pose>=0)return {v,q,pose}
 };
 // When a body is obscured, look inside its squad. Crossing to a
 // different marker requires an empty range and no retained focus.
 const focus=now<m.focusUntil?m.foe:-1;
 const only=u.lock>=0?u.lock:rejected?primary.i:focus;
 for(const e of enemies){
  if(only>=0&&e.i!==only||e===primary&&!rejected||
     !seenBy(s,t,e.i)||s.u[e.i]!==e||!e.men)continue;
  const a=e.men,n=a.length;
  const start=e.i===focus&&m.life===(e.cycles||0)?m.victim:(m.id*7+Math.floor(now/5))%n;
  for(let k=0;k<n;k++){
   const chosen=test(e,a[(k+start)%n]);
   if(chosen)return chosen;
   if(!left||counts[t]>=12)return
  }
 }
}

export function attend(P,s,u,m,v,now,clear,fire,ctx,role,enemies){
 if(u.lock>=0&&u.lock!==v.i||s.battle&&s.sight&&!seenBy(s,u.t,v.i))return false;
 let q=pick(m,v,now);
 // A long-lived focus should not hide a much closer visible contact.
 // Only inspect this already revealed squad, and respect explicit locks.
 const free=u.lock<0&&!u.jobSite&&!u.infil&&!m.cover;
 if(q&&free&&v.men&&dist2(m,v)<((v.spreadBound??25)+7)**2){
  let close=q,best=Math.min(7**2,dist2(m,q)*.64);
  for(const w of v.men)if(w.hp&&!(m.foe===v.i&&m.victim===w.j&&now<m.skipUntil)){
   const d=dist2(m,w);
   if(d<best){best=d;close=w}
  }
  if(close!==q&&clear(P,s,m,close))q=close
 }
 let pose=q?firingPose(P,s,m,q,now,clear):-1;
 if(pose<0){
  const other=secondLook(P,s,u,m,v,q,enemies,now,clear,ctx);
  if(other)({v,q,pose}=other);
  else if(!q)return false
 }
 const d=dist2(m,q);
 if(pose<0){
  m.retry=(m.retry||0)+1;m.blocked=v.i;m.blockedUntil=now+1.05;
  m.skipUntil=now+.87;return false
 }
 const changed=m.foe!==v.i||m.victim!==q.j||m.life!==(v.cycles||0)||now>(m.focusUntil||0);
 if(changed){
  m.foe=v.i;m.victim=q.j;m.life=v.cycles||0;m.steadyAt=now+.24+.045*(m.id%5);
 }
 // The marker can lose its view one update before individual contact ends.
 if(s.battle&&u.mode==='push'&&u.path.length&&d<12**2)u.closeUntil=now+2;
 u.contactAt=now+1;m.focusUntil=now+.95;m.aiming=true;m.look=Math.atan2(q.x-m.x,q.z-m.z);m.lookUntil=now+.85;
 if(d<36**2&&u.mode==='push')u.brakeUntil=now+.68;
 if(!m.cover&&m.shiftUntil>now&&m.shiftTo&&
    !(free&&d<5**2&&dist2(m.shiftTo,q)+1<d)){
  settle(m,m.shiftTo.x,m.shiftTo.z);m.relocating=true;return true
 }
 // A meeting in a doorway should separate the actors before they resume.
 // A trapped actor may still react if there is no reachable space.
 const back=!m.cover&&d<12**2&&dist2(m,u)<(free&&d<6**2?18:14)**2;
 if(back){
  const p=offset(P,s,u,m,q,true);
  if(p){
   m.shiftTo=p;m.shiftUntil=now+1.38;m.relocating=true;settle(m,p.x,p.z);return true
  }
 }
 if(ctx&&exposed(P,s,u,m,q,now,ctx,role))return true;
 settle(m,m.x,m.z);
 if(m.speed<.55)changePose(m,pose,now);
 if(m.crawling)return true;
 if(now<m.steadyAt||m.speed>.28||Math.abs(wrap(m.look-m.yaw))>.13||now<m.ready)return true;
 if(obstructed(s,u,m,q)){
  m.retry=(m.retry||0)+1;m.skipUntil=now+.8;m.blocked=v.i;m.blockedUntil=now+.7;
  const p=!m.cover&&now>=(m.trySide||0)&&dist2(m,u)<11**2&&offset(P,s,u,m,q,false);
  if(p){
   m.trySide=now+3+(m.id%3)*.38;m.shiftTo=p;m.shiftUntil=now+1.05;
   m.relocating=true;settle(m,p.x,p.z)
  }
  return true
 }
 if(!(now<m.poseReady)&&(m.pose||0)===pose)fire(P,s,u,m,v,q,true);
 return true
}

// Let incoming squads keep an interval behind a group already in contact.
// Stop only for an actual engagement ahead, never recursively for other queues.
export function waitForSpace(s,u,pass){
 if(!s.battle||!u.men||u.mode!=='push'||!u.path.length||u.infil||u.jobSite||u.stance!=='assault')return false;
 if(u.passUntil>s.time)return false;
 if(s.time<u.lineAt)return s.time<u.waitLine;
 u.lineAt=s.time+.35+u.i%4*.05;
 const [x,z]=u.path[0],dx=x-u.x,dz=z-u.z,L=Math.hypot(dx,dz);
 if(L<.1)return false;
 let ahead=0;
 for(const v of s.u){
  if(u.flowing&&v.engage<0)continue;
  if(v===u||v.t!==u.t||v.dead||!v.men||v.people<3||v.out)continue;
  const a=v.x-u.x,b=v.z-u.z;
  if(a*a+b*b>17**2||a*dx+b*dz<=L*1.5||Math.abs(a*dz-b*dx)>L*8.5)continue;
  if((v.engage<0||v.v>.2)&&++ahead<2)continue;
  if(!u.queueStart||s.time-u.waitLine>1.1){u.queueStart=s.time||.001;u.retriesHere=0;u.nextTry=0}
  const age=s.time-u.queueStart;
  if(pass&&age>=1.1&&s.time>=u.nextTry&&u.retriesHere<2){
   const found=pass(s,u,v,u.retriesHere);
   if(found!=null){u.retriesHere++;u.nextTry=s.time+1}
   if(found){
    u.passUntil=s.time+6;u.queueStart=u.waitLine=0;return false
   }
  }
  // A single narrow entrance can have no alternative. Resume walking along
  // the legal original path under personal separation instead of deadlocking.
  if(age>=4.2){
   u.passUntil=s.time+6;u.queueStart=u.waitLine=0;return false
  }
  u.waitLine=u.lineAt;return true
 }
 u.queueStart=u.waitLine=0;
 return false
}

// A squad can reach a bend across the lane from a contact. Its route
// marker has a view before its members do. Let a supported group pass
// the bend when the existing leg runs beside, not into, that contact.
export function passContact(s,u,e){
 if(!s.battle||!u.men||!u.path.length||u.mode!=='push'||u.stance!=='assault'||u.sup>=36||
    u.people<4||u.lock>=0||u.safe||u.aa||u.infil||u.jobSite||u.waitLine>s.time||
    s.tasks?.[u.i]?.duty!=='入点')return false;
 const dx=e.x-u.x,dz=e.z-u.z,D=dx*dx+dz*dz;
 if(D>22**2||D<14**2)return false;
 const b=u.bound,covered=b?.go&&s.time-b.start>1.4;
 if(!covered&&!(u.contactAt<s.time-1.25))return false;
 const [x,z]=u.path[0],ax=x-u.x,az=z-u.z,v=ax*ax+az*az;
 return v>.01&&(ax*dz-az*dx)**2>=12**2*v
}
