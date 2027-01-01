// SPDX-License-Identifier: MIT
import {subjectAt} from './observer15.js';
import {AT_QUEUE,AT_WATCH,MAKING_ROOM} from './marchSignals15.js';

// This is a camera policy. It can read only the current seat's published
// poses. It does not modify a selection, issue an order or steer a soldier.
function closestMember(u,p){
 let best=Infinity,j;
 for(let k=0;k<u.foot?.length;k+=7){
  const d=(u.foot[k+1]*.01-p.x)**2+(u.foot[k+2]*.01-p.z)**2;
  if(d<best){best=d;j=u.foot[k]}
 }
 return j
}

// Keep framing when a soldier sidesteps, queues or pivots in place. Use a
// chord of the actual path rather than accumulated steps or weapon yaw.
// A short change of direction has to persist before it can turn the rig.
export function course16(){
 let anchor,heading,turn;
 return function course(p,reset,initial,pace){
  if(!p||reset||!anchor||anchor.i!==p.i||anchor.j!==p.j){
   anchor=p;heading=initial;turn=null;
   return heading
  }
  if(p.flags&(AT_QUEUE|MAKING_ROOM|AT_WATCH)||pace==='Q'||pace==='q'||pace==='y'){
   anchor=p;turn=null;return heading
  }
  const x=p.x-anchor.x,z=p.z-anchor.z;
  // Wait for a stride and its recovery. A step around one teammate
  // should not rotate the whole view while the subject takes a post.
  if(x*x+z*z<2.25**2)return heading;
  const next=Math.atan2(x,z);
  const gap=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
  if(gap(next,heading)<.85||turn!=null&&gap(turn,next)<.56){
   heading=next;turn=null
  }else turn=next;
  anchor=p;
  return heading
 }
}

export function followTarget16(g,f,toast){
 const r=f.rig,course=course16();
 let old,lastTime;
 function release(message){
  f.stopZoom();r.follow=-1;r.tracking=false;
  g.watchMan=null;g.viewSubject16=null;old=null;
  toast(message,2600)
 }
 return function present(){
  g.followAngle16=undefined;
  if(g.big||g.lab||g.observer15||r.flight>=0||r.follow<0){
   old=null;g.viewSubject16=null;return
  }
  const u=g.s.u[r.follow],watch=g.watchMan;
  if(!u||u.hidden||u.dead||u.out||u.t!==g.team){
   g.viewSubject16=null;old=null;
   if(watch?.i===r.follow)release('跟随对象已离场 · 镜头留在原处');
   return
  }
  const j=watch?.i===u.i&&u.k===2?watch.j:null;
  if(g.viewSubject16?.i!==u.i||g.viewSubject16?.j!==j)g.viewSubject16={i:u.i,j};
  if(j==null){old=null;return}
  let p=subjectAt(g.s,g.team,u.i,j);
  const backwards=lastTime!=null&&g.s.time<lastTime;
  lastTime=g.s.time;
  if(!p){
   // Explicit roster follows never silently switch identities. F and J
   // request a continuing shot, so glide to the nearest *live squadmate*.
   if(!watch.quick)return release((j+1)+' 号已离场 · 在班内选择其他队员');
   const origin=!backwards&&old?.i===u.i&&old.j===j?old:r;
   const k=closestMember(u,origin);
   if(k==null)return release('跟随对象已离场 · 镜头留在原处');
   p=subjectAt(g.s,g.team,u.i,k);
   if(!p)return release('当前没有可跟随的队员');
   g.watchMan={i:u.i,j:k,quick:true};
   g.viewSubject16={i:u.i,j:k};
   const d=Math.hypot(p.x-origin.x,p.z-origin.z);
   f.glide(p.x,p.z,Math.max(7,r.desired||r.d),r.angle,r.tilt,u.i,
    Math.max(.38,Math.min(1.35,.32+Math.sqrt(d)*.13)),{...g.watchMan,damage:g.s.damage});
   toast((j+1)+' 号离场 · 转看同班 '+(k+1)+' 号',2400);
   old=null
  }
  const reset=!old||old.i!==p.i||old.j!==p.j||backwards||!r.tracking||f.travelling;
  // While a flight or a manual turn is active the rig itself defines the
  // initial bearing. Do not feed its movement back into the unit heading.
  g.followAngle16=course(p,reset,r.angle-.49,u.intent16?.[p.j])+.49;
  old=p
 }
}
