// SPDX-License-Identifier: MIT
import {available} from './sectorCommand.js';
import {reviseRoute} from './routeTransaction.js';

const d2=(x,z)=>x*x+z*z;
const eligible=(s,u,a)=>a?.task&&a.path===u.path&&!a.link&&!a.side&&
 s.tasks?.[u.i]===a.task&&a.zone===a.task.zone&&a.assigned===a.task.since&&
 a.shoulder!==u.path[0]&&u.path.length&&u.mode==='push'&&available(s,u)&&
 !u.hidden&&!u.march15&&!u.paused15&&!u.serial15&&!u.bound&&
 !(u.passUntil>s.time||a.retryDoor>s.time||a.merge?.exiting)&&
 !u.men.some(m=>m.hp&&(m.aiming||m.cover||m.avoid||m.crawling));

// A doorway can lie entirely between consecutive route samples. Refine
// only a short overlap of two oncoming routes. Both approaches must be
// on the same walkable surface and have an open side near the pinch.
function sharedDoor(P,a,b){
 for(const p of a.samples){
  if(p.d<6||p.d>30)continue;
  for(const q of b.samples){
   if(q.d<6||q.d>30||Math.abs(p.d-q.d)>12||
      d2(p.x-q.x,p.z-q.z)>7**2||p.fx*q.fx+p.fz*q.fz>-.65)continue;
   for(let j=-3;j<=3;j+=.5){
    const x=p.x+j*p.fx,z=p.z+j*p.fz,to=(x-q.x)*q.fx+(z-q.z)*q.fz;
    if(Math.abs(to)>4||Math.abs((x-q.x)*q.fz-(z-q.z)*q.fx)>1.2||P.clear(x,z,1.15))continue;
    if(!P.segment(p.x,p.z,x,z,.4)||!P.segment(q.x,q.z,x,z,.4))continue;
    const side=(d,k)=>P.segment(x+d*p.fx,z+d*p.fz,x+d*p.fx+k*p.fz,z+d*p.fz-k*p.fx,.4);
    if(side(0,1.35)||side(0,-1.35))continue;
    if(!(side(-3,2)||side(-3,-2))||!(side(3,2)||side(3,-2)))continue;
    const first=p.d+j,second=q.d+to;
    if(Math.abs(first-second)<=12&&Math.min(first,second)>=6&&Math.max(first,second)<=30)
     return {x,z,first,second}
   }
  }
 }
}

// A turn back onto the original course can make the next route point
// a poor destination for a bypass. Search to an existing point farther
// beyond the opening and keep its identity, even on a queued march.
function anchor(u,a,d){
 if(!u.path.includes(a.end))return;
 let len=0,x=u.x,z=u.z;
 for(let j=0;j<Math.min(32,u.path.length);j++){
  const p=u.path[j];
  len+=Math.hypot(x-p[0],z-p[1]);[x,z]=p;
  if(len>d+94)return;
  if(len>=d+50||p===a.end){
   const slack=len-Math.hypot(x-u.x,z-u.z);
   if(len>=d+14&&slack>4)return {u,a,p,len,slack,skip:j+1};
   return
  }
 }
}
function bypass(P,s,door,{u,a,p,len,skip},localBudget){
 const [x0,z0,x1]=P.bounds,W=x1-x0+1;
 const sq=(x,z)=>d2(x-door.x,z-door.z);
 const blocked={has:k=>sq(k%W+x0,Math.floor(k/W)+z0)<4.72**2};
 // A single disposable cursor forces local A* even beyond 84 m. Limit
 // this call to one slice, without a graph retry or a saved frontier.
 const path=P.route(u.x,u.z,...p,.4,{blocked,localOnly:true,localBudget,cursor16:{}});
 if(!path?.length||Math.hypot(path.at(-1)[0]-p[0],path.at(-1)[1]-p[1])>.01)return false;
 path[path.length-1]=p;
 let x=u.x,z=u.z,total=0;
 for(const [X,Z] of path){
  const dx=X-x,dz=Z-z,L=d2(dx,dz);
  const t=L?Math.max(0,Math.min(1,((door.x-x)*dx+(door.z-z)*dz)/L)):0;
  total+=Math.sqrt(L);
  if(total>len+Math.min(14,len*.16)||sq(x+t*dx,z+t*dz)<16||!P.segment(x,z,X,Z,.4))return false;
  x=X;z=Z
 }
 if(!reviseRoute(u,s.time,skip,path,'foot-relief'))return false;
 a.shortGate={x:door.x,z:door.z,at:s.time,len,total};
 a.until=0;a.link=a.slot=a.merge=a.tail=null;a.cap=Infinity;
 u.flowing=u.corridor16=u.counter16=false;
 u.passUntil=s.time+5;u.waitLine=u.wait=u.queueStart=0;
 u.reroutedAt=s.time;u.nextArc=s.time+28;u.detours=(u.detours||0)+1;
 return true
}

export function separate(P,nav,s,u,a,records){
 if(!P.route||!P.clear||!P.bounds||!nav.local||!eligible(s,u,a))return;
 for(const v of s.u){
  if(!v||!v.men||v.i<=u.i||v.t!==u.t||v.dead||v.out||!v.path.length||
     d2(v.x-u.x,v.z-u.z)>56**2)continue;
  const b=records.get(v);
  if(!eligible(s,v,b))continue;
  const door=sharedDoor(P,a,b);
  if(!door)continue;
  // A file settling beside the opening will still occupy its approach.
  // Only plan two through routes if both have room to clear the mouth.
  if(d2(a.end[0]-door.x,a.end[1]-door.z)<(4+u.people)**2||
     d2(b.end[0]-door.x,b.end[1]-door.z)<(4+v.people)**2)continue;
  const x=anchor(u,a,door.first),y=anchor(v,b,door.second);
  // A failure disqualifies that search, not the opposing approach. Try
  // at most one side this refresh. Give the older miss priority on retry
  // and share the 4800-cell allowance when both sides can divert.
  const untilA=a.missedDoor||0,untilB=b.missedDoor||0;
  const left=x&&untilA<=s.time,right=y&&untilB<=s.time;
  if(!left&&!right)continue;
  const best=!right||left&&(untilA===untilB?x.slack>=y.slack:untilA<untilB)?x:y;
  const shared=x&&y||untilA>s.time||untilB>s.time;
  if(!nav.local(s.u))return;
  if(bypass(P,s,door,best,shared?2400:3072))best.a.retryDoor=s.time+30;
  else best.a.missedDoor=s.time+6;
  return
 }
}
