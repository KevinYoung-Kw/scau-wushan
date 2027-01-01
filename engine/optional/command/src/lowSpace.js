// SPDX-License-Identifier: MIT
import {fits} from './squadMotion.js';
import {cell,neighbours} from './memberGrid16.js';

// A prone teammate occupies a strip, from the splayed boots to the elbows.
// Keep space in front of those elbows for equipment during the next pull.
function risk(x,z,a,b,X,Z){
 let n=0;
 for(let j=-2;j<=1;j++){
  const dx=a+j*.425*X,dz=b+j*.425*Z;
  const t=Math.min(1.38,Math.max(.25,dx*x+dz*z));
  const u=dx-x*t,v=dz-z*t;
  n+=Math.max(0,(j<0?.66:.56)**2-u*u-v*v)
 }
 return n
}
const offsets=[-.56,.56,-.79,.79];
export function opening(P,m,bins,nx,nz){
 const key=cell(m.x,m.z);
 for(const k of neighbours)for(let q=bins.get(key+k);q;q=q.nextInBin){
  if(q===m||q.team!==m.team||q.pose!==2)continue;
  // Only simultaneous drops compete for the same strip. First down owns
  // it, with a stable order for members whose decision ticks coincide.
  const dt=m.poseReady-q.poseReady;
  if(dt<0||dt>=.58||dt===0&&m.id<q.id)continue;
  const a=q.x-m.x,b=q.z-m.z;
  if(a*a+b*b>1.96**2||a*nx+b*nz<.58)continue;
  const X=Math.sin(q.yaw),Z=Math.cos(q.yaw);
  let score=risk(nx,nz,a,b,X,Z),turn=0;
  if(score<.14||!P.segment(m.x,m.z,q.x,q.z,.32))continue;
  for(const t of offsets){
   const c=Math.cos(t),s=Math.sin(t),x=nx*c+nz*s,z=nz*c-nx*s;
   const penalty=.14*t*t+.20*(1-Math.sin(m.yaw)*x-Math.cos(m.yaw)*z);
   const cost=risk(x,z,a,b,X,Z)+penalty;
   if(cost<score-.04&&fits(P,m,{x:m.x+x,z:m.z+z})){
    score=cost;turn=t
   }
  }
  return turn
 }
 return 0
}
