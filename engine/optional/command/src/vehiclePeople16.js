// SPDX-License-Identifier: MIT
import {cell,neighbours} from './memberGrid16.js';
// Ground contact in vehicle-local metres (+Z forward). Rounded out from
// the union of the detailed and distant body meshes, including running
// gear and mirrors, excluding the ground decal and elevated gun.
const shape=[
 {width:1.34,front:2.33,rear:2.24},
 {width:1.70,front:3.16,rear:3.27},
 null,
 {width:1.46,front:2.94,rear:3.08}
];
const body=.44;
function gap(h,dx,dz,s,c){
 const x=Math.abs(dx*c-dz*s)-h.width,z=dx*s+dz*c;
 const a=z<0?-z-h.rear:z-h.front;
 return x>0&&a>0?Math.sqrt(x*x+a*a):Math.max(x,a)
}

// The same contour works for both kinds of arrival. A replacement
// has no previous pose for the swept contact test to start from.
export function insideVehicle(k,x,z,yaw,X,Z){
 const dx=X-x,dz=Z-z;
 if(!shape[k]||dx*dx+dz*dz>25)return false;
 return gap(shape[k],dx,dz,Math.sin(yaw),Math.cos(yaw))<body
}

// Check an entire proposed passing leg against friendly vehicles. For
// a straight segment and an oriented rectangle, the minimum separation
// occurs at a crossing, an endpoint or the projection of a corner.
// This is a claim only. The live hull brake still checks every footstep.
export function clearPassingLeg(all,m,x,z){
 if(!all?.length)return true;
 const dx=x-m.x,dz=z-m.z,n=dx*dx+dz*dz;
 for(const v of all){
  const h=shape[v.k],px=m.x-v.x,pz=m.z-v.z;
  const t=n?Math.max(0,Math.min(1,-(px*dx+pz*dz)/n)):0;
  if(!h||(px+t*dx)**2+(pz+t*dz)**2>25)continue;
  const s=Math.sin(v.yaw),c=Math.cos(v.yaw);
  const start=gap(h,px,pz,s,c);
  if(gap(h,x-v.x,z-v.z,s,c)<body-1e-7)return false;
  if(!n)continue;
  if(start<0){
   if(gap(h,px+dx*.001,pz+dz*.001,s,c)<=start)return false;
   continue
  }
  const a=px*c-pz*s,b=px*s+pz*c,u=dx*c-dz*s,w=dx*s+dz*c;
  const low=-h.rear,high=h.front,r=h.width;
  const mid=(low+high)/2,zr=(high-low)/2;
  if(Math.min(a,a+u)<=r&&Math.max(a,a+u)>=-r&&
     Math.min(b,b+w)<=high&&Math.max(b,b+w)>=low&&
     Math.abs(a*w-(b-mid)*u)<=r*Math.abs(w)+zr*Math.abs(u))return false;
  const margin=Math.min(body,start)-1e-7;
  if(margin<=0)continue;
  for(let k=0;k<4;k++){
   const X=a+(k&1?r:-r),Z=b-(k&2?high:low);
   const proj=-(X*u+Z*w);
   if(proj>0&&proj<n&&(X*w-Z*u)**2<margin*margin*n)return false
  }
 }
 return true
}

// Query actual bodies, not the squad's route cursor. The previous
// spread was sampled before the last step. Allow room for both steps
// and the full radius of the rotating bumper. A missing spread in an
// older save falls back to testing all members of the group.
export function footContact(v,all,x,z,yaw){
 const h=shape[v.k];
 if(!h)return;
 const s=Math.sin(yaw),c=Math.cos(yaw),a=Math.sin(v.yaw),b=Math.cos(v.yaw);
 const tx=(x-v.x)*.5,tz=(z-v.z)*.5;
 const turn=Math.abs(yaw-v.yaw)>.001;
 const p=turn?Math.sin((yaw+v.yaw)*.5):s,q=turn?Math.cos((yaw+v.yaw)*.5):c;
 for(const u of all){
  if(!u.men||u.dead||u.out||u.hidden)continue;
  const r=(u.spreadBound??Infinity)+7;
  if(Math.abs(u.x-x)>r||Math.abs(u.z-z)>r)continue;
  for(const m of u.men)if(m.hp){
   const dx=m.x-v.x,dz=m.z-v.z;
   if(dx*dx+dz*dz>36)continue;
   // A legacy overlap can only improve, never deepen on a turn.
   const allowed=Math.min(body,gap(h,dx,dz,a,b))-1e-7;
   if(gap(h,dx-tx,dz-tz,p,q)<allowed||gap(h,m.x-x,m.z-z,s,c)<allowed)return u
  }
 }
}

// A vehicle can keep a route while stationary in contact. A returning
// walker may take its free tangent without learning an enemy order.
const stopped=v=>!v.v&&!v.wait;
const canSlide=(v,m)=>!v.path?.length||stopped(v)&&v.t===m.team&&v.engage!=null&&v.engage>=0&&(m.rejoining||m.track);

// A parked hull can offer a tangent before terrain and crowd checks.
// The final pass against all hulls only shortens the resulting step.
// Neither pass ever displaces the other participant.
function contact(m,near,dx,dz,glide){
 let f=1,slide;
 for(const v of near){
  const x=m.x-v.x,z=m.z-v.z;
  if(x*x+z*z>25||glide&&!canSlide(v,m))continue;
  const s=Math.sin(v.yaw),c=Math.cos(v.yaw),h=shape[v.k];
  const a=x*c-z*s,b=x*s+z*c;
  const u=Math.abs(a)-h.width,w=b<0?-b-h.rear:b-h.front;
  const U=(a<0?-1:1)*(dx*c-dz*s),W=(b<0?-1:1)*(dx*s+dz*c);
  let D=Math.max(u,w),out=u>w?U:W;
  if(u>0&&w>0){D=Math.sqrt(u*u+w*w);out=(u*U+w*W)/D}
  if(out>=-1e-12)continue;
  const hit=Math.max(0,D-body)/-out;
  if(hit>=f)continue;
  f=hit;
  if(glide){
   // The hull normal changes continuously around the rounded corner.
   const side=(a<0?-1:1)*(u>0&&w>0?u/D:u>w?1:0);
   const end=(b<0?-1:1)*(u>0&&w>0?w/D:u>w?0:1);
   const trim=(1-f)*out;
   slide={x:dx-trim*(side*c+end*s),z:dz-trim*(end*c-side*s)}
  }
 }
 return glide?slide:f
}
export const walkingFraction=(m,near,dx,dz)=>contact(m,near,dx,dz,false);
export const hullTangent=(m,near,dx,dz)=>contact(m,near,dx,dz,true);

// In a tight lane the nominal shoulder may be outside the walkable
// floor. Keep the requested direction along a stopped vehicle. This
// only supplies a velocity, still subject to the crowd and hull brakes.
function narrowPass(P,m,near,v,s,c,a,b,w,d,bins,h){
 if(v.v||v.t!==m.team||!v.path?.length||w>1.42||d>1.78||
   !m.track&&!m.rejoining||m.pose||m.avoid||m.aiming||m.cover||m.work||m.runner||m.help)return;
 const x=m.tx-m.x,z=m.tz-m.z,along=x*s+z*c,L=Math.hypot(x,z);
 if(L<.55||Math.abs(along)<.35*L)return;
 const sign=a<0?-1:1,dir=along<0?-1:1;
 if(w<0){
  if(!v.wait||dir*b>=0||d<body-1e-6||d>.61||!(m.stuck>.35))return;
  // A stalled car can block the centre of a lane where one shoulder
  // is legal but the usual 3.65 m sidestep ends behind a wall. Check
  // both the crossing and the first lengthwise stride before turning.
  const prefer=Math.abs(a)>.24?sign:x*c-z*s<0?-1:1;
  sides:for(const side of [prefer,-prefer]){
   const shift=side*(h.width+body+.04)-a;
   const X=m.x+shift*c,Z=m.z-shift*s;
   if(!P.segment(m.x,m.z,X,Z,.32)||!clearPassingLeg(near,m,X,Z))continue;
   const U=X+dir*s*.72,V=Z+dir*c*.72;
   if(!P.segment(X,Z,U,V,.32)||!clearPassingLeg(near,{x:X,z:Z},U,V))continue;
   if(P.segment(m.x,m.z,m.x+(side*3.65-a)*c,m.z-(side*3.65-a)*s,.32))return;
   if(bins){
    const key=cell(m.x,m.z);
    for(const offset of neighbours)for(let q=bins.get(key+offset);q;q=q.nextInBin){
     if(q===m||q.team!==m.team)continue;
     const dx=q.x-m.x,dz=q.z-m.z;
     const t=Math.min(1,(dx*c-dz*s)/shift);
     if(t>0&&(dx-t*shift*c)**2+(dz+t*shift*s)**2<.84**2&&
        P.segment(m.x,m.z,q.x,q.z,.32))continue sides
    }
   }
   return {nx:side*c,nz:-side*s}
  }
  return
 }
 const expect=sign*Math.max(.72,3.65-Math.abs(a));
 if(P.segment(m.x,m.z,m.x+expect*c,m.z-expect*s,.32))return;
 const step=(side,forward)=>{
  const len=Math.hypot(side,forward)||1;
  const nx=(sign*side*c+dir*forward*s)/len,nz=(dir*forward*c-sign*side*s)/len;
  const x=m.x+nx*.72,z=m.z+nz*.72;
  if(P.segment(m.x,m.z,x,z,.32)&&clearPassingLeg(near,m,x,z))return {nx,nz}
 };
 // A second walker right at the wall can pinch the first one against
 // the rounded end. Yield just enough room for the inside shoulder.
 if(bins&&dir*b<0&&w>body&&d>0){
  const key=cell(m.x,m.z);
  for(const delta of neighbours)for(let q=bins.get(key+delta);q;q=q.nextInBin){
   if(q===m||q.team!==m.team||q.pose||q.avoid||!q.track&&!q.rejoining||
      (q.x-m.x)**2+(q.z-m.z)**2>1.72**2)continue;
   const A=(q.x-v.x)*c-(q.z-v.z)*s,B=(q.x-v.x)*s+(q.z-v.z)*c;
   const u=sign*A-h.width,y=-dir*B-(dir>0?h.rear:h.front);
   if(u<=0||y<=0||u*u+y*y>.53**2||dir*(B-b)<=0||u>=w||
      dir*((q.tx-q.x)*s+(q.tz-q.z)*c)<=0||!P.segment(m.x,m.z,q.x,q.z,.32))continue;
   const back=step(0,-1);
   if(back)return back
  }
 }
 if(w<body-1e-6&&d>0&&dir*b<0)return step(d,w);
 if(w<body-1e-6)return;
 const side=sign*(x*c-z*s),reach=Math.min(Math.abs(along),1.5);
 const drift=Math.max(body-w,Math.min(.26,side*reach/Math.abs(along)));
 return step(drift,reach)||step(0,1)||w>body+.04&&step(body-w,1.5)
}

// Select a feasible shoulder before a moving end reaches a walker.
// An old overlap at rest always uses the nearest exit. This is an
// intent, subject to the same speed, stance, terrain and crowd checks.
export function leaveHull(P,m,near,bins){
 let best=Infinity,step;
 const lip=m.hullLip16;
 if(lip&&!near.some(v=>v.i===lip.i&&(m.x-v.x)**2+(m.z-v.z)**2<64))delete m.hullLip16;
 for(const v of near){
  const x=m.x-v.x,z=m.z-v.z;
  if(x*x+z*z>64)continue;
  const s=Math.sin(v.yaw),c=Math.cos(v.yaw),h=shape[v.k];
  const a=x*c-z*s,b=x*s+z*c;
  const w=Math.abs(a)-h.width,d=b<0?-b-h.rear:b-h.front;
  const D=gap(h,x,z,s,c);
  if(D>=best)continue;
  const trapped=D<body-1e-5;
  if(!trapped){
   const slip=narrowPass(P,m,near,v,s,c,a,b,w,d,bins,h);
   if(slip){best=D;step=slip;continue}
   if(m.team!==v.t||!v.path?.length||stopped(v)||m.avoid)continue;
   const [X,Z]=v.path[0],dx=X-v.x,dz=Z-v.z;
   const ahead=dx*x+dz*z;
   const soon=ahead>0&&w<.83&&d>-.88&&d<1.23+Math.abs(v.v)*.65;
   if(!soon&&D>.61)continue;
   if(!soon&&ahead<=0&&Math.abs(dx*z-dz*x)<Math.abs(ahead)*.55)continue;
   if(!v.v&&D>.72)continue
  }
  const side=a<0?-1:1,along=b<0?-1:1;
  const exit=trapped&&d>w;
  const lateral=exit?0:side,forward=exit?along:d>w?.20*along:0;
  let nx=lateral*c+forward*s,nz=forward*c-lateral*s;
  // If a wall closes the near shoulder, test the other one while
  // the actor can still cross in front. The car waits if neither
  // shoulder can be reached.
  const across=!exit&&d>=body-1e-6;
  const reach=across?Math.max(.72,h.width+.83-Math.abs(a)):.72;
  if(!P.segment(m.x,m.z,m.x+nx*reach,m.z+nz*reach,.32)){
   if(!across){
    // At the rounded end an inward side step would cross the bumper.
    // First clear its end plane, then reassess the other shoulder.
    if(exit||w<0||w>=body||d<=0||!P.segment(m.x,m.z,m.x+along*s*.72,m.z+along*c*.72,.32))continue;
    best=D;step={nx:along*s,nz:along*c};continue
   }
   // At the outer corner, finish a short stride along the edge if
   // the walker is already abreast of the side. Never chase a vehicle
   // for longer than its half length. Store no reference to the car.
   const same=lip&&lip.i===v.i;
   const room=!same||(m.x-lip.x)**2+(m.z-lip.z)**2<h.front*h.front;
   const lipWidth=side*Math.max(0,body-w);
   if(room&&w>=0&&d>.86&&d>w&&
      P.segment(m.x,m.z,m.x+lipWidth*c,m.z-lipWidth*s,.32)&&
      P.segment(m.x,m.z,m.x+along*s*.72,m.z+along*c*.72,.32)){
    best=D;step={nx:along*s,nz:along*c,alongside:v.i};continue
   }
   nx-=2*side*c;nz+=2*side*s;
   const far=h.width+.83+Math.abs(a);
   if(!P.segment(m.x,m.z,m.x+nx*far,m.z+nz*far,.32))continue
  }
  best=D;step={nx,nz}
 }
 if(step?.alongside!=null&&lip?.i!==step.alongside)m.hullLip16={i:step.alongside,x:m.x,z:m.z};
 return step
}
