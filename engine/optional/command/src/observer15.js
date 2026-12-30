// SPDX-License-Identifier: MIT
import {AT_QUEUE,MAKING_ROOM,AT_WATCH} from './marchSignals15.js';
import {fieldPitch} from './zoom.js';

// Live observer. Evaluate the *local seat's published poses only*. Even the
// scoring pass never opens a world checkpoint or reads an opposing route.
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
export function subjectAt(s,team,i,j){
 const u=s.u[i];
 if(!u||u.t!==team||u.dead||u.hidden||u.out)return;
 if(j==null&&u.k!==2)return {i,x:u.x,z:u.z,yaw:u.yaw,flags:0,speed:u.v||0};
 for(let k=0;k<u.foot?.length;k+=7){
  if(u.foot[k]!==j)continue;
  return {i,j,x:u.foot[k+1]*.01,z:u.foot[k+2]*.01,yaw:u.foot[k+3]*.01,
   speed:u.foot[k+4]*.1,flags:u.foot[k+6]}
 }
}
export function candidates(s,team,previous=[],kind='all',preference){
 const ranking=[];
 for(const u of s.u){
  if(u.t!==team||u.dead||u.out||u.hidden)continue;
  if(kind==='man'&&u.k!==2||kind==='vehicle'&&u.k===2)continue;
  const base=(u.occupying?15:0)+(u.engage>=0?18:0)+(previous.includes(u.i)?-125:0);
  function consider(a){
   if(!a||!Number.isFinite(a.x+a.z+a.yaw))return;
   const shooting=u.k===2?a.flags&1:u.flash>0,working=a.flags&4,crawling=a.flags&8192;
   const moving=a.speed>.28,contact=u.engage>=0||a.flags&64;
   const chosen=preference?.i===u.i&&preference?.j===a.j;
   const score=base+(shooting?60:0)+(contact?20:0)+(working?34:0)+
    (crawling&&moving?34:0)+(moving?20:0)+(chosen?240:0)-(u.routeFailed?17:0)-
    (a.flags&AT_QUEUE&&!shooting&&!moving?42:0)-(a.flags&AT_WATCH&&!shooting&&!moving?24:0)+
    (a.flags&MAKING_ROOM&&moving?8:0);
   const label=shooting?'交火':working?'施工':crawling&&moving?'匍匐':contact?'接触':a.flags&MAKING_ROOM?'让行':a.flags&AT_QUEUE?'等候通行':u.occupying?'控制目标':moving?'机动':a.flags&AT_WATCH?'定点警戒':'警戒';
   if(!best||score>best.score)best={...a,label,score,slot:u.slot,k:u.k}
  }
  let best;
  if(u.k===2){
   for(let k=0;k<u.foot?.length;k+=7)consider(subjectAt(s,team,u.i,u.foot[k]))
  }else consider(subjectAt(s,team,u.i));
  if(best)ranking.push(best)
 }
 return ranking.sort((a,b)=>b.score-a.score||a.i-b.i)
}
// Survey the *camera* approach at several arm lengths, not just the last
// frame. A short unobstructed street is better than crossing a wall and
// snapping to a one-metre boom. The normal collision solver remains active.
export function frameSubject(P,s,a,preferred=a.yaw+.55){
 const foot=a.j!=null;
 const low=!!(a.flags&(1024|8192)),h=P.height(a.x,a.z)+(low?.48:foot?1.1:1.45);
 const distance=foot?6.9:13.6,pitch=foot?.205:.236;
 let best=null;
 for(const offset of [0,-1.1,.62,-1.85,1.4,-2.58,2.45,Math.PI]){
  const angle=preferred+offset;
  let cost=.9*Math.abs(offset);
  for(const d of [distance,17,25,36,53]){
   const y=clamp(pitch+fieldPitch(d,true),.12,1.52);
   const x=a.x-Math.sin(angle)*Math.cos(y)*d,z=a.z-Math.cos(angle)*Math.cos(y)*d;
   const top=h+Math.sin(y)*d;
   if(top<P.height(x,z)+.9||P.hit(a.x,h,a.z,x,top,z,s.damage))
    cost+=d===distance?80:d<=25?15:4;
   if(best&&cost>=best.cost)break
  }
  if(!best||cost<best.cost)best={angle,d:distance,tilt:pitch,cost};
  if(!cost)break
 }
 return best
}
export function selectShot(P,s,team,last,kind,preferred){
 const rows=candidates(s,team,last,kind,preferred);
 let top=null;
 for(const a of rows.slice(0,8)){
  const lens=frameSubject(P,s,a),score=a.score-1.8*lens.cost;
  if(!top||score>top.score)top={...a,lens,score};
  if(top.score>=rows[0].score-1.65)break
 }
 return top
}
