// SPDX-License-Identifier: MIT
import {cell,neighbours} from './memberGrid16.js';

const sq=(x,z)=>x*x+z*z;
const available=(u,m)=>m.tight&&m.recover16&&!m.avoid&&!m.threat&&!m.stepAside&&!m.aiming&&
 !m.cover&&!m.work&&!m.help&&!m.runner&&!m.crawling&&!m.role&&u.engage<0&&
 u.path.length&&!u.pending&&!u.safe&&!u.manualOrder&&!u.jobSite&&!u.infil;

// Check the entire step, including its closest approach to a posted
// body. A person already at the brake distance must be free to back out.
function clearLeg(P,bins,m,a,b){
 if(!P.segment(a.x,a.z,b.x,b.z,.32))return false;
 const x=b.x-a.x,z=b.z-a.z,d=sq(x,z)||1,key=cell(a.x,a.z);
 for(const k of neighbours)for(let q=bins.get(key+k);q;q=q.nextInBin){
  if(q===m||q.team!==m.team)continue;
  const h=q.x-a.x,j=q.z-a.z,t=Math.min(1,(h*x+j*z)/d);
  if(t>0&&sq(h-x*t,j-z*t)<.84**2)return false
 }
 return true
}

// A sentry can legally hold a corner while a returning squad member
// is pinned between that sentry and the wall. Check room to back out,
// pass on the far shoulder and return to the same verified leg.
export function passSentry(P,u,m,bins){
 if(!available(u,m)||!m.progress16||m.progress16.last-m.progress16.since<3.6)return;
 const dx=m.tx-m.x,dz=m.tz-m.z,d=Math.hypot(dx,dz);
 if(d<4)return;
 const nx=dx/d,nz=dz/d,key=cell(m.x,m.z);
 for(const k of neighbours)for(let q=bins.get(key+k);q;q=q.nextInBin){
  if(q===m||q.team!==m.team||!q.post?.arrived)continue;
  const h=q.x-m.x,j=q.z-m.z,along=h*nx+j*nz;
  if(along<=0||sq(h,j)>1.3**2||Math.abs(h*nz-j*nx)>.88||!P.segment(m.x,m.z,q.x,q.z,.32))continue;
  const exit={x:m.x+nx*(along+2.5),z:m.z+nz*(along+2.5)};
  if(!P.segment(exit.x,exit.z,m.tx,m.tz,.32))continue;
  for(const side of [1.04,-1.04]){
   const a={x:q.x-nx*2+nz*side,z:q.z-nz*2-nx*side};
   const b={x:q.x+nx*1.25+nz*side,z:q.z+nz*1.25-nx*side};
   if(!clearLeg(P,bins,m,a,b)||!clearLeg(P,bins,m,b,exit))continue;
   const legs=[a,b,exit];
   if(!clearLeg(P,bins,m,m,a)){
    // A diagonal can graze the guard even when both endpoints are
    // clear. Step back along the file before crossing to the shoulder.
    const back={x:q.x-nx*1.6,z:q.z-nz*1.6};
    if(!clearLeg(P,bins,m,m,back)||!clearLeg(P,bins,m,back,a))continue;
    legs.unshift(back)
   }
   const end=u.path.at(-1);
   m.sentry16={id:q.id,x:q.x,z:q.z,until:m.progress16.last+5.5,endX:end[0],endZ:end[1],legs};
   m.tx=legs[0].x;m.tz=legs[0].z;return
  }
 }
}

// Retain only a short local course and a friendly slot id. A changed
// order, departing sentry or newly blocked step hands control back.
export function sentryLeg(P,u,m,now,bins){
 const a=m.sentry16;
 m.sentry16=null;
 if(!a||!available(u,m)||now>a.until||now-(m.progress16?.last??0)>.75)return;
 const end=u.path.at(-1);
 if(end[0]!==a.endX||end[1]!==a.endZ)return;
 let p=a.legs[0];
 if(sq(m.x-p.x,m.z-p.z)<.42**2){a.legs.shift();p=a.legs[0]}
 if(!p)return;
 for(let q=bins.get(cell(a.x,a.z));q;q=q.nextInBin){
  if(q.id===a.id&&q.team===m.team&&q.post?.arrived&&sq(q.x-a.x,q.z-a.z)<.1**2&&clearLeg(P,bins,m,m,p)){
   m.sentry16=a;return p
  }
 }
}
