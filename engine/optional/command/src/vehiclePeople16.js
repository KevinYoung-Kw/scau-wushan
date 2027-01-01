// SPDX-License-Identifier: MIT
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

// Clip a legal step against a supporting plane of each rounded hull.
// This can only shorten the walk. It never moves either participant.
export function walkingFraction(m,near,dx,dz){
 let f=1;
 for(const v of near){
  const x=m.x-v.x,z=m.z-v.z;
  if(x*x+z*z>25)continue;
  const s=Math.sin(v.yaw),c=Math.cos(v.yaw),h=shape[v.k];
  const a=x*c-z*s,b=x*s+z*c;
  const u=Math.abs(a)-h.width,w=b<0?-b-h.rear:b-h.front;
  const U=(a<0?-1:1)*(dx*c-dz*s),W=(b<0?-1:1)*(dx*s+dz*c);
  let D=Math.max(u,w),out=u>w?U:W;
  if(u>0&&w>0){D=Math.sqrt(u*u+w*w);out=(u*U+w*W)/D}
  if(out<0)f=Math.min(f,Math.max(0,D-body)/-out)
 }
 return f
}

// Select a feasible shoulder before a moving end reaches a walker.
// An old overlap at rest always uses the nearest exit. This is an
// intent, subject to the same speed, stance, terrain and crowd checks.
export function leaveHull(P,m,near){
 let best=Infinity,step;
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
   if(m.team!==v.t||!v.path?.length||!v.v&&!v.wait||m.avoid)continue;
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
  if(!P.segment(m.x,m.z,m.x+nx*.72,m.z+nz*.72,.32)){
   if(!exit&&d>w){nx=along*s;nz=along*c}
   else continue
  }
  best=D;step={nx,nz}
 }
 return step
}
