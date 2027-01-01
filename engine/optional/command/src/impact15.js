// SPDX-License-Identifier: MIT
// React only to the countdown and circle visible to both seats. No access
// to the route of the aircraft, its actual obstruction or its eventual hit.
import {postGap,claim} from './shelter.js';
import {blastHeight} from './areaEffects.js';
import {fits} from './squadMotion.js';

const sq=(x,z)=>x*x+z*z;
export function alertAt(s,h){
 return {raid:true,id:h.n,x:h.end[0],z:h.end[2],y:h.end[1],radius:s.rules.radius,impactAt:h.until}
}
export function warningFor(alerts,m,now){
 let next;
 for(const a of alerts){
  if(!a.raid||a.impactAt<now||next&&next.impactAt<=a.impactAt)continue;
  if(sq(m.x-a.x,m.z-a.z)<=a.radius*a.radius)next=a
 }
 return next
}
export function evade(P,s,u,m,a,now,ctx){
 const book=ctx.claims[u.t],requested=m.avoid;
 if(requested?.raid===a.id&&!requested.braced&&requested.next>now&&P.segment(m.x,m.z,requested.x,requested.z,.32)){
  claim(book,m,requested);
  return requested
 }
 const left=Math.max(0,a.impactAt-now);
 const x=m.x,z=m.z;
 const shield=(tx,tz,y)=>!!P.hit(a.x,a.y,a.z,tx,P.height(tx,tz)+y,tz,s.damage);
 const safeHere=shield(x,z,blastHeight(1))?1:shield(x,z,blastHeight(2))&&fits(P,m,a)?2:0;
 const stay=pose=>({x,z,pose});
 let best=safeHere?stay(safeHere):null,high=-Infinity;
 // Plant only a stopped, already sheltered body. A running soldier
 // keeps the chosen path. Recheck the actual screen on the next review.
 if(best&&m.pose===safeHere&&m.speed<=.28)best.braced=true;
 if(!best&&left>.42){
  const heading=Math.atan2(x-a.x,z-a.z),side=m.id%2?-1:1;
  const reach=Math.min(11.5,left*(s.rules.pace==='realism'?2.06:3.25));
  for(const offset of [0,.56,-.56,1.28,-1.28,1.86,-1.86]){
   const angle=heading+side*offset;
   const dx=Math.sin(angle),dz=Math.cos(angle);
   for(const k of [1,.56]){
    const d=k*reach,X=x+d*dx,Z=z+d*dz;
    if(d<.66||!P.segment(x,z,X,Z,.32))continue;
    const g=postGap(book,ctx.bins,m,X,Z);
    if(g<1.32**2)continue;
    const r=Math.hypot(X-a.x,Z-a.z);
    const outside=r>a.radius+.38;
    const shielded=!outside&&shield(X,Z,.8);
    const rank=(outside?45:shielded?31:0)+Math.min(r,a.radius)+Math.min(2.8,g*.31)-d*.12-Math.abs(offset)*.35;
    if(rank<=high||!shielded&&!outside&&Math.abs(offset)>1.3)continue;
    high=rank;
    best={x:X,z:Z,pose:0}
   }
  }
 }
 if(!best)best=stay(fits(P,m,a)?2:1);
 const v={...best,raid:a.id,until:a.impactAt+.4,next:now+(best.pose ? .72 : Math.min(1.6,left*.8)),spread:!best.pose};
 claim(book,m,v);
 return v
}
