// SPDX-License-Identifier: MIT
import {walkingFraction,hullTangent,leaveHull} from './vehiclePeople16.js';
import {changePose} from './squadMotion.js';
import {Intent} from './actorIntent16.js';
import {adjustBend} from './actorRoute.js';
import {opening} from './lowSpace.js';
import {mix} from './sectorSpace.js';
import {blocksApproach,exert} from './spacing.js';
import {cell,neighbours} from './memberGrid16.js';

const sq=(x,z)=>x*x+z*z;
const delta=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const limit=(v,k)=>Math.max(-k,Math.min(k,v));

// A rising walking surface can intersect the waist ray at a grid seam.
// Use the existing brake only. Neither steering pressure nor walkability
// transfers across the obstruction.
export function bodyBrake(P,m,q,h,y,close){
 const rise=Math.abs(h-y);
 if(rise>=.64||rise>=.32&&!close)return false;
 const hit=P.hit(m.x,h+.78,m.z,q.x,y+.78,q.z);
 if(!hit)return rise<.32;
 if(!close||!hit.solid||!(Math.abs(hit.ny)>.96))return false;
 const back=P.hit(q.x,y+.78,q.z,m.x,h+.78,m.z);
 if(!back?.solid||!(hit.ny*back.ny<-.92)||Math.abs(hit.y-back.y)>.015)return false;
 if(P.hit(m.x,h+1.06,m.z,q.x,y+1.06,q.z)||P.hit(m.x,h+.20,m.z,q.x,y+.20,q.z))return false;
 const a=P.hit(m.x,h+1.06,m.z,m.x,h,m.z),b=P.hit(q.x,y+1.06,q.z,q.x,y,q.z);
 return !!(a?.solid&&b?.solid&&a.ny>.96&&b.ny>.96&&Math.abs(a.y-b.y)<.20)
}

// A waist ray can just clip the end of a wall. Check each side of
// its midpoint for a clear two-leg bend shorter than one braking
// gap plus one step. A solid divider still blocks at least one leg.
// This test only affects braking. It grants no new walking surface.
function shareCorner(P,m,q,h,y,d2){
 if(d2<=0||d2>=.93**2||Math.abs(h-y)>=.32)return false;
 const x=(m.x+q.x)*.5,z=(m.z+q.z)*.5,k=(h+y)*.5+.78;
 const r=.5*Math.sqrt((.93**2-d2)/d2);
 const dx=(m.z-q.z)*r,dz=(q.x-m.x)*r;
 for(let i=-1;i<=1;i+=2){
  const a=x+i*dx,b=z+i*dz;
  if(!P.hit(m.x,h+.78,m.z,a,k,b)&&!P.hit(q.x,y+.78,q.z,a,k,b))return true
 }
 return false
}

// Sample the footprint ahead only at the actor's own decision cadence.
// Steering is local to reachable ground. A person in the next parallel
// lane must not shove this actor backwards through a railing.
export function sampleSpace(P,u,m,bins){
 m.flowX=m.flowZ=0;m.entering=false;
 // Keep the close-range brake and gait. A broad crowd push can send a
 // guard straight back into the very person they are making room for.
 const p=m.post;
 if(p?.givingWay&&!p.arrived&&m.tx===p.x&&m.tz===p.z){
  if(u.manualOrder||u.engage>=0||m.threat||m.stuck>2.25||!P.segment(m.x,m.z,p.x,p.z,.32)){
   takePost(m,p,m.next)
  }
  return
 }
 // Recovery follows the checked leg. Crowd pressure cannot repeatedly
 // cancel it. The close body brake remains active during every step.
 if(m.progress16)adjustBend(P,u,m,bins);
 if(m.recover16||m.post?.arrived||m.aiming||m.work||m.help||m.runner||m.avoid||m.cover||m.crawling||
    m.rejoining&&sq(m.tx-m.x,m.tz-m.z)<3.3**2)return;
 const key=cell(m.x,m.z);
 const dx=m.tx-m.x,dz=m.tz-m.z,D=Math.hypot(dx,dz)||1;
 const nx=dx/D,nz=dz/D;
 // If the only walkable exit is straight ahead, preserve that direction.
 // Steering toward the shoulders here can put a member on a separate deck.
 if(m.tight&&D>5&&(u.inFile||u.flowing||m.rejoining)){
  const x=m.x+nx*5,z=m.z+nz*5;
  if(P.segment(m.x,m.z,x,z,.32)&&!P.segment(m.x,m.z,x+nz*1.45,z-nx*1.45,.32)&&
    !P.segment(m.x,m.z,x-nz*1.45,z+nx*1.45,.32)){
   m.entering=true;return
  }
 }
 // In a narrow return corridor the private path already uses a verified
 // bend. A broad crowd nudge can hide that bend behind the same wall on
 // every decision. Keep the local spacing and body brake in advance().
 if(m.tight&&m.rejoining&&m.returnPath?.length)return;
 // A detached walker crossing another formation should follow the
 // checked return leg. Keep ordinary separation from nearby bodies.
 if(m.rejoining&&u.path.length&&!u.manualOrder&&u.engage<0&&!m.threat&&
    sq(m.x-u.x,m.z-u.z)>40**2)return;
 let x=0,z=0,count=0;
 for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
  for(let p=bins.get(key+i*4096+j);p;p=p.nextInBin){
   if(p===m||p.team!==u.t)continue;
   const a=m.x-p.x,b=m.z-p.z,d=a*a+b*b;
   if(d>=77)continue;
   const weight=(77-d)/77;
   x+=a*weight;z+=b*weight;
   count++
  }
 }
 if(count<9)return;
 const out=Math.hypot(x,z);
 if(out<.2)return;
 const transit=u.path.length>0||m.rejoining;
 const force=Math.min(5.6,(count-8)*.77);
 let high=0;
 for(let k=0;k<10;k++){
  const a=m.id*.17+k*.62831853;
  const A=Math.cos(a),B=Math.sin(a);
  const ahead=nx*A+nz*B;
  const score=(x*A+z*B)/out+(transit?.35:.12)*ahead;
  if(score<=high||!P.segment(m.x,m.z,m.x+A*4.2,m.z+B*4.2,.32))continue;
  high=score;
  const reverse=transit?Math.min(0,ahead)*(count>=14?.50:.81):0;
  m.flowX=(A-nx*reverse)*force;m.flowZ=(B-nz*reverse)*force
 }
}

function lookAround(u,m,now,dt){
 // In a slow queue, lateral corrections can alternate every few steps.
 // Follow net travel over a stride before turning the body around. Never
 // delay a look, a shot, an evasive run or a deliberately chosen sidestep.
 const file=(u.corridor16||m.progress16)&&(m.rejoining||m.track)&&
  !m.aiming&&!m.avoid&&!m.cover&&!m.stepAside&&!m.passing16&&!(now<m.lookUntil);
 if(file){
  if(m.courseX16==null){m.courseX16=m.x;m.courseZ16=m.z}
  const x=m.x-m.courseX16,z=m.z-m.courseZ16;
  const reverse=x*m.faceX+z*m.faceZ<0;
  if(sq(x,z)>(reverse?1.18:.9)**2){
   m.courseX16=m.x;m.courseZ16=m.z;m.faceX=x;m.faceZ=z
  }
 }else{
  if(m.courseX16!=null)m.courseX16=m.courseZ16=null;
  if(m.speed>.50){
   const w=m.speed<1.2?.15:.28;
   m.faceX=(m.faceX||0)*(1-w)+m.vx*w;m.faceZ=(m.faceZ||0)*(1-w)+m.vz*w
  }
 }
 if(!m.aiming&&m.post?.arrived&&now>=m.lookUntil){
  // Independent glances with a pause, without a continuously sweeping torso.
  const seed=m.id*331+(m.glance||0)*17;
  m.glance=(m.glance||0)+1;
  m.look=u.heading+Math.sin(m.id*1.85)*.82+(mix(seed)-.5)*1.07;
  m.lookUntil=now+2.6+mix(seed+2)*4.8
 }
 if(now<m.lookUntil){
  m.yaw+=limit(delta(m.look,m.yaw),dt*3.9);
  return
 }
 if(m.speed<=.50||sq(m.faceX,m.faceZ)<=.085)return;
 // Terrain sliding produces short lateral corrections on narrow paths.
 // Dampen ordinary gait only. Explicit looks and aim turn at full rate.
 const turn=delta(Math.atan2(m.faceX,m.faceZ),m.yaw);
 if(Math.abs(turn)>.025)m.yaw+=limit(turn*Math.min(1,dt*(m.speed<1.2?4.8:7.8)),dt*3.9)
}

// A lateral step can meet a wall even if the original route is clear.
// Prefer the legal route tangent, then slide on a free axis. The actual
// accepted displacement, including the slide, determines gait and fatigue.
function integrate(P,m,dt,vx,vz,cap,nx,nz,forward,nearest,others,corners,near){
 const scale=Math.min(1,cap/(Math.sqrt(vx*vx+vz*vz)||1));
 const ease=Math.min(1,dt*7.8);
 let X=m.vx+(vx*scale-m.vx)*ease,Z=m.vz+(vz*scale-m.vz)*ease;
 if(X*X+Z*Z<.005){m.speed=m.vx=m.vz=0;return}
 const x=m.x,z=m.z;
 if(!P.segment(x,z,x+X*dt,z+Z*dt,.32)){
  const v=Math.min(cap,Math.max(0,forward),Math.sqrt(X*X+Z*Z));
  // A glancing touch against a long wall should keep its tangent.
  // Steering straight back toward the slot on every other frame causes
  // repeated wall impacts, stops and abrupt direction changes.
  const glide=m.track&&m.tight&&!m.crawling;
  if(glide&&Math.abs(nx)>.82&&nx*X>.13&&Math.abs(X)>Math.abs(Z)&&P.segment(x,z,x+X*dt,z,.32))Z=0;
  else if(glide&&Math.abs(nz)>.82&&nz*Z>.13&&Math.abs(Z)>Math.abs(X)&&P.segment(x,z,x,z+Z*dt,.32))X=0;
  else if(v>.10&&P.segment(x,z,x+nx*v*dt,z+nz*v*dt,.32)){
   X=nx*v;Z=nz*v
  }else if(m.crawling)X=Z=0;
  else if(Math.abs(X)>.07&&P.segment(x,z,x+X*dt,z,.32))Z=0;
  else if(Math.abs(Z)>.07&&P.segment(x,z,x,z+Z*dt,.32))X=0;
  else X=Z=0
 }
 // Salvage a legal tangent before checking neighbouring shoulders.
 // The final hull clip below still checks every accepted step.
 if(near.length&&!m.crawling){
  const slide=hullTangent(m,near,X*dt,Z*dt);
  if(slide&&P.segment(x,z,x+slide.x,z+slide.z,.32)){
   X=slide.x/dt;Z=slide.z/dt
  }
 }
 if(nearest){
  // Apply the brake after terrain sliding as well. Turning a blocked lateral
  // step into a head-on move would let a follower walk into a stationary body.
  const a=x-nearest.x,b=z-nearest.z;
  const L=Math.sqrt(a*a+b*b),approach=-(a*X+b*Z);
  if(approach>0&&L>0){
   const allowed=Math.max(0,L-.80)*L/dt;
   if(approach>allowed){
    const amount=(approach-allowed)/(L*L);
    const A=X+a*amount,B=Z+b*amount;
    if(!m.crawling&&P.segment(x,z,x+A*dt,z+B*dt,.32)){
     X=A;Z=B
    }else{
     X*=allowed/approach;Z*=allowed/approach
    }
   }
  }
 }
 // The tangent chosen around the closest neighbour can face a second
 // shoulder. Only shorten this legal step. Never displace a neighbour,
 // and allow free motion away from an old overlap.
 if(others){
  let fraction=1;
  for(const q of others){
   const a=x-q.x,b=z-q.z,approach=-(a*X+b*Z);
   if(approach<=0)continue;
   const L=Math.sqrt(a*a+b*b);
   fraction=Math.min(fraction,Math.max(0,L-.80)*L/(dt*approach))
  }
  if(fraction<1){
   X*=fraction;Z*=fraction;
   if(!P.segment(x,z,x+X*dt,z+Z*dt,.32))X=Z=0
  }
 }
 // The last step past a wall can bring a previously screened shoulder
 // into reach. Stop that step only if it would reveal a closer overlap.
 if(corners){
  const a=x+X*dt,b=z+Z*dt;
  for(const q of corners){
   const d=sq(a-q.x,b-q.z);
   if(d>=.64**2||d>=sq(x-q.x,z-q.z))continue;
   if(bodyBrake(P,{x:a,z:b},q,P.height(a,b),P.height(q.x,q.z),false)){X=Z=0;break}
  }
 }
 if(near.length){
  const f=walkingFraction(m,near,X*dt,Z*dt);
  if(f<1){
   X*=f;Z*=f;
   if(!P.segment(x,z,x+X*dt,z+Z*dt,.32))X=Z=0
  }
 }
 // Come to rest before a sharp turn, including a forced wall slide.
 if(m.vx*X+m.vz*Z<-.06||X*X+Z*Z<.002)X=Z=0;
 m.vx=X;m.vz=Z;m.x=x+X*dt;m.z=z+Z*dt;m.speed=Math.sqrt(X*X+Z*Z)
}

// A stationary vehicle centred on an approach can exactly cancel forward
// movement. Commit briefly to a reachable shoulder before entering its
// footprint. No vehicle references survive the decision or enter a save.
function shoulder(P,m,near,v,now,nx,nz,offset){
 const p=m.vehicleSide;
 const passing=p&&p.i===v.i&&p.until>now-.6&&p.nx*nx+p.nz*nz>.62;
 if(passing&&p.until>now)return p;
 const preferred=passing&&p.sign?p.sign:Math.abs(offset)>.24?Math.sign(offset):m.id%2?1:-1;
 let sign=0,outer=0;
 for(const dir of [preferred,-preferred]){
  const x=v.x+nz*dir*3.65,z=v.z-nx*dir*3.65;
  if(!P.segment(m.x,m.z,x,z,.32))continue;
  let other=null;
  for(const b of near)if(b!==v&&sq(b.x-x,b.z-z)<3.3**2){other=b;break}
  if(!other){sign=dir;break}
  // One additional shoulder can clear a row of parked vehicles. Get
  // sideways first, then reassess the nearest obstacle on the new line.
  if(outer||Math.abs(other.v)>.9)continue;
  const X=other.x+nz*dir*3.65,Z=other.z-nx*dir*3.65;
  if(!P.segment(m.x,m.z,X-nx*4,Z-nz*4,.32)||!P.segment(X-nx*4,Z-nz*4,X,Z,.32))continue;
  if(!near.some(b=>b!==other&&sq(b.x-X,b.z-Z)<3.3**2))outer=dir
 }
 return m.vehicleSide={i:v.i,sign:sign||outer,wide:!sign&&!!outer,nx,nz,until:now+(sign?1.4:.68)}
}

function takePost(m,post,now){
 post.x=m.tx=m.x;post.z=m.tz=m.z;post.arrived=true;
 m.stuck=0;m.lookUntil=now
}

// The person in the doorway can start following a trail while the rest
// of the file is still coming through. Check the reachable group in
// the ordinary neighbourhood. Nothing persists past this step.
function returningFile(P,m,bins){
 const key=cell(m.x,m.z);
 for(const k of neighbours)for(let q=bins.get(key+k);q;q=q.nextInBin){
  if(q.team!==m.team||(q.id>>4)===(m.id>>4)||!q.rejoining||q.intent16!==Intent.gap||
     sq(q.x-m.x,q.z-m.z)>4.5**2)continue;
  if(P.segment(m.x,m.z,q.x,q.z,.32))return true
 }
 return false
}

// Check both the shoulder and the first step out of it. Avoid steering
// into a third walker. Only reachable allies can occupy this lane.
function freeShoulder(P,m,q,bins,x,z,nx,nz){
 const X=x+nx*.65,Z=z+nz*.65;
 if(!P.segment(m.x,m.z,x,z,.32)||!P.segment(x,z,X,Z,.32))return false;
 const dx=x-m.x,dz=z-m.z,D=dx*dx+dz*dz||1;
 const key=cell(x,z);
 for(const k of neighbours)for(let p=bins.get(key+k);p;p=p.nextInBin){
  if(p===m||p===q||p.team!==m.team)continue;
  const a=p.x-m.x,b=p.z-m.z;
  if(a*a+b*b>=2.2**2)continue;
  const t=Math.max(0,Math.min(1,(a*dx+b*dz)/D));
  const r=p.x-x,s=p.z-z,h=Math.max(0,Math.min(.65,r*nx+s*nz));
  if((sq(a-t*dx,b-t*dz)<.80**2||sq(r-h*nx,s-h*nz)<.80**2)&&
     P.segment(m.x,m.z,p.x,p.z,.32))return false
 }
 return true
}

// Yield only to a detached walker unable to advance along a checked
// return leg. Follow the side already taken if there is still room.
function meet(P,m,q,nx,nz,a,b,bins){
 const cross=a*nz-b*nx,dx=q.tx-q.x,dz=q.tz-q.z;
 const along=nx*dx+nz*dz;
 if(-a*nx-b*nz<.10||Math.abs(cross)>1.22||along>-.65||
    along*along<.5*(dx*dx+dz*dz))return 0;
 const first=Math.abs(cross)>.22?Math.sign(cross):1;
 for(let j=0;j<2;j++){
  const side=j?-first:first,shift=side*.92-cross;
  if(Math.abs(shift)<=1.20&&freeShoulder(P,m,q,bins,m.x+nz*shift,m.z-nx*shift,nx,nz))return side
 }
 return 0
}

export function advance(P,u,m,now,dt,bins,near,works,march,cs,sn,d2){
 const post=m.post;
 m.passing16=false;
 if(m.crawling&&m.courseX16!=null)m.courseX16=m.courseZ16=null;
 let dx=m.tx-m.x,dz=m.tz-m.z;
 if(m.track&&d2<225){
  dx+=u.x-m.ax+sn*u.v*.46;
  dz+=u.z-m.az+cs*u.v*.46
 }
 const d=Math.sqrt(dx*dx+dz*dz);
 const nx=d?dx/d:0,nz=d?dz/d:0;
 const aside=near.length?leaveHull(P,m,near,bins):null;
 if(aside&&m.pose){
  m.crawling=false;m.strideUntil=now+1;
  changePose(m,0,now)
 }
 const fixed=(!aside||m.pose)&&(!m.avoid||m.avoid.braced&&now<m.avoid.until)&&!m.crawling&&(m.pose!==0||m.cover?.arrived||m.aiming&&!m.relocating);
 const resting=!aside&&post?.arrived&&!m.avoid&&!m.track&&!m.aiming&&!m.cover&&!m.role&&!m.rejoining&&
  !m.work&&!m.help&&!m.runner;
 // Turn into a selected run as the actor rises. A stale firing direction
 // must not send the first steps backwards while the torso catches up.
 const approach=!m.crawling&&d>.48&&(m.reposition||m.cover&&!m.cover.arrived&&!m.cover.peek);
 if(approach){m.look=Math.atan2(dx,dz);m.lookUntil=now+dt}
 const pivot=approach&&m.speed<.35&&Math.abs(delta(m.look,m.yaw))>1;
 // The elbows can pull obliquely during a crowded drop. Reserve space
 // with the actual body bearing, but keep braking along the legal crawl.
 if(!m.crawling&&m.pullYaw!=null)m.pullYaw=null;
 const lean=m.crawling&&d>.25&&(m.poseReady>now||m.pullYaw!=null&&d>1.14)?opening(P,m,bins,nx,nz):0;
 if(lean&&m.pullYaw==null)m.pullYaw=m.yaw;
 const paused=pivot||m.crawling&&m.poseReady>now||!m.avoid&&m.riseUntil>now;
 if(fixed||paused||resting&&!near.length&&!works?.length){
  m.speed=m.vx=m.vz=0;
  // A post selected under the actor's feet still needs to be confirmed
  // when the current posture prevents the integration step below.
  if(fixed&&post&&!post.arrived&&d<.42&&d2<17**2&&!m.aiming&&!m.cover&&!m.role&&
     !m.rejoining&&!m.work&&!m.runner&&!m.help)takePost(m,post,now);
  if(!m.crawling)lookAround(u,m,now,dt);
  else if(lean)m.yaw+=limit(delta(Math.atan2(dx,dz)+lean,m.yaw),dt*1.86);
  exert(m,dt,march);
  return
 }
 const catchup=d2>22**2&&!m.aiming&&!m.avoid;
 const fit=m.energy*(.89+.11*(m.stamina??1));
 const pace=m.crawling?.78*fit:Math.min(march*1.10,march*fit*(catchup?1.22:1));
 const bend=m.rejoining&&m.returnPath;
 const drive=resting?0:Math.min(pace,bend?Math.max(.16,d*5):Math.max(0,(d-.16)*2.28));
 const job=m.work||m.help||m.runner;
 const transit=!m.aiming&&!job&&!m.crawling&&!m.cover&&!m.avoid&&
  (m.rejoining||d>1.05&&(u.path.length>0||d2>14**2));
 // A far straggler can circle behind another file or a work crew.
 // Time real displacement without retaining references to other people.
 const old=m.fileWait;
 let delayed=false;
 if(m.rejoining&&transit&&d2>40**2&&!m.threat&&!m.role&&!u.manualOrder&&u.engage<0&&
    u.path.length&&!u.pending&&!u.safe&&!u.infil&&!u.jobSite&&u.stance==='assault'){
  if(!old||now-old.last>dt*1.5||sq(old.x-m.x,old.z-m.z)>5**2){
   m.fileWait={x:m.x,z:m.z,last:now,since:now}
  }else{old.last=now;delayed=now-old.since>=15}
 }else if(old)m.fileWait=null;
 const file=transit&&(u.inFile||u.flowing||m.tight);
 // Crossing a constrained link. Keep the separate doorway behaviour
 // when the guide is on open ground but a few walkers are still in transit.
 const crossing=u.path.length&&(u.inFile||u.flowing);
 // A returning file can meet a different file in a one-body bend.
 // Share only the soft spacing after stalled progress. No change to
 // the brake, same-squad right of way or normal traffic at the gate.
 const split=m.tight&&m.rejoining&&m.progress16&&m.returnPath&&!m.threat&&
  u.path.length&&!u.manualOrder&&now-m.progress16.since>2.5&&(!m.recover16||returningFile(P,m,bins));
 // Opposite files can still meet at the previous door after both
 // markers have left it. Use normal passing space for the two
 // returning walkers. Same-file spacing and braking stay unchanged.
 const atGate=m.tight&&m.rejoining&&!m.threat&&!u.manualOrder&&
  u.path.length&&!u.inFile&&!u.flowing&&u.engage<0;
 const turning=transit&&!m.track&&d<3.3;
 const single=file&&u.inFile&&u.leftWidth+u.rightWidth<.20;
 const gap=job?1.34:m.avoid?.spread?4.18:turning||m.avoid||m.cover||m.crawling||m.relocating?1.74:
  single?2.76:file?3.9:transit?4.28:post?3.82:4.18;
 let forward=drive,side=0,rx=0,rz=0,clearance=Infinity,blocked=false,nearest=null,others=null,corners=null;
 if(!resting){
  const key=cell(m.x,m.z);
  for(const k of neighbours)for(let q=bins.get(key+k);q;q=q.nextInBin){
   if(q===m)continue;
   let a=m.x-q.x,b=m.z-q.z;
   const len=a*a+b*b;
   if(len>20.25)continue;
   const own=q.team===m.team;
   const shoulderSign=q.recover16&&q.rejoining&&q.intent16===Intent.route&&q.stuck>.35&&q.returnPath?.length&&
     own&&m.tight&&q.tight&&len<2.8**2&&(q.id>>4)!==(m.id>>4)&&
     !m.rejoining&&m.intent16===Intent.follow&&!u.manualOrder&&!post&&!job&&
     !m.aiming&&!m.avoid&&!m.cover&&!m.role&&!m.crawling&&!m.relocating&&!m.reposition&&!m.stepAside&&
     !q.post&&!q.aiming&&!q.avoid&&!q.cover&&!q.role&&!q.work&&!q.crawling&&
     !q.help&&!q.runner&&!q.relocating&&!q.reposition&&!q.stepAside&&
     meet(P,m,q,nx,nz,a,b,bins);
   const passLane=shoulderSign||own&&q.rejoining&&q.tight&&(q.id>>4)!==(m.id>>4)&&
     (split||atGate&&(m.intent16===Intent.gap||q.intent16===Intent.gap)&&
      nx*(q.tx-q.x)+nz*(q.tz-q.z)<-.35);
   // A separated walker can briefly close the usual following distance.
   // Keep the same personal pace, terrain tests and minimum body gap.
   const space=!own?1.12:passLane||m.recover16?(m.threat?1.52:1.60):
    !file&&!job&&!m.cover&&!m.crawling&&gap>=3?
    (m.id>>4)===(q.id>>4)&&m.cluster===q.cluster?(m.interval+q.interval)*.5:
    Math.min(4.5,gap+(m.interval+q.interval-6)*.32):gap;
   if(len>=space*space)continue;
   // Adjacent railings, floors and parallel corridors do not share pressure.
   if((m.tight||q.tight||len>9)&&!P.segment(m.x,m.z,q.x,q.z,.32)){
    // Crossing a grid corner can toggle walkability each tick. At arm's
    // length keep the physical brake if both bodies share the same floor
    // and no actual wall separates them. Do not add cross-wall pressure.
    // At an inside corner a grid cell can hide a guard's body or
    // an incoming file from steering, even on one unobstructed floor.
    const overlapping=crossing&&len<.8**2;
    // A blocked grid edge keeps steering on its own side of a bend.
    // The squad marker may already be outside the opening. Check the
    // two actual bodies here, even if both are on separate return legs.
    const approaching=len<1.06**2&&(own||!m.rejoining&&!q.rejoining&&!u.inFile);
    if((overlapping||approaching)&&(len<clearance*clearance||len<.93**2)){
     const h=P.height(m.x,m.z),y=P.height(q.x,q.z);
     const close=overlapping&&own&&!u.manualOrder&&u.engage<0&&!m.pose&&!q.pose&&
      !m.work&&!q.work&&!m.aiming&&!q.aiming&&!m.cover&&!q.cover&&!m.avoid&&!q.avoid;
     if(bodyBrake(P,m,q,h,y,close)||own&&shareCorner(P,m,q,h,y,len)){
      const L=Math.sqrt(len);
      if(nearest&&L<.93&&clearance<.93)(others||=[]).push(L<clearance?nearest:q);
      if(L<clearance){nearest=q;clearance=L}
     }else if(own&&len<.8**2&&Math.abs(h-y)<.32){
      (corners||=[]).push(q)
     }
    }
    continue
   }
   if(len<1e-6){a=m.id<q.id?-.01:.01;b=0}
   const L=Math.sqrt(a*a+b*b);
   // Only a second body within one capped step of the brake needs
   // a further check. Ordinary movement allocates no list.
   if(nearest&&L<.93&&clearance<.93)(others||=[]).push(L<clearance?nearest:q);
   if(L<clearance){
    clearance=L;if(L<1.06)nearest=q
   }
   // Two shoulders may converge on the same door from opposite sides.
   // The nearer actor finishes the turn while the other makes room. Keep
   // the physical brake active even for the actor with right of way.
   if(!passLane&&turning&&m.rejoining&&q.rejoining&&sq(q.tx-m.tx,q.tz-m.tz)<1.15**2){
    const other=sq(q.x-q.tx,q.z-q.tz);
    if(d*d<other||d*d===other&&m.id<q.id)continue;
    forward=0;
    if(L<1.65){
     const f=(1.65-L)*2.8/L;
     rx+=a*f;rz+=b*f
    }
    continue
   }
   const ahead=-a*nx-b*nz,cross=a*nz-b*nx;
   if(m.entering&&!q.entering&&ahead<.85)continue;
   const along=q.vx*nx+q.vz*nz;
   const headOn=along<-.3||((q.tx-q.x)*nx+(q.tz-q.z)*nz<-.7&&along<.12);
   const obstacle=q.aiming&&!q.relocating||q.cover?.arrived||q.post?.arrived||q.pose&&!q.crawling;
   // Let the returning walker use the existing pass. Keep the worker or
   // neighbouring file on task and keep the body brake after sliding.
   const alternate=delayed&&m.tight&&own&&q.work&&(m.id>>4)!==(q.id>>4)&&
    !q.cover&&!q.aiming&&!q.avoid&&!q.post?.arrived&&ahead>0&&Math.abs(cross)<1.5;
   const pass=passLane||m.recover16||headOn||obstacle||alternate||!file&&m.stuck>1.1;
   if(ahead>0&&Math.abs(cross)<(passLane?.83:pass?.86:1.09)&&!job){
    // Match the person in front. The following actor never pushes the
    // leading actor backwards. Opposite flows each keep to their right.
    const wanted=passLane?.94:pass?1.14:turning?1.28:single?2.10:file?2.91:Math.min(3.2,space*.84);
    const closure=(ahead-wanted)*1.65;
    const following=headOn?0:Math.max(0,along);
    const allowance=Math.max(0,following+closure);
    forward=Math.min(forward,allowance+Math.max(0,Math.abs(cross)-.55)*2.9);
    if(pass||(!file&&ahead<2.75)){
     // Keep the side already taken. A late crossover in a confined lane
     // can turn a glancing encounter into a head-on collision.
     const threshold=passLane&&headOn?1.0:headOn?(crossing?.16:.48):.22;
     const sign=shoulderSign||(Math.abs(cross)>threshold?Math.sign(cross):headOn?1:m.id%2?1:-1);
     side+=sign*Math.min(1.65,(space-L)*1.35)*(1-.45*Math.abs(cross))
    }
   }
   // A soft lateral preference makes room for the next person. Reserve
   // radial separation for very close contact, especially on narrow links.
   const radius=passLane?.92:pass&&file?(headOn&&crossing?1.28:.93):1.34;
   if(L<radius){
    const f=(radius-L)*5.4/L;
    rx+=a*f;rz+=b*f
   }
   if(!transit&&!m.crawling&&!m.relocating&&!m.cover&&!job&&!m.avoid){
    const f=Math.min(1.28,(space-L)*.94)/L;
    rx+=a*f;rz+=b*f
   }else if(!job&&!m.crawling){
    const radial=Math.min(2.5,(space-L)*(file?.78:1.38));
    if(!file||Math.abs(cross)>.20)side+=cross/L*radial;
    // In a file, avoid braking against a parallel stream at shoulder level.
    if(ahead>0&&Math.abs(cross)<(crossing?1.15:1.7)&&!pass&&L<space*.82){
     // A short bend is a weak indication of shared travel. Look for
     // a straight queue on a longer leg. Under fire, avoid backing
     // up even on the short bounds between cover positions.
     // The radial separation at arm’s length remains active.
     const follow=Math.max(0,along)+(L-space*.8)*.74;
     const queue=own&&m.tight&&q.tight&&m.rejoining&&q.rejoining&&
      m.intent16!==Intent.gap&&q.intent16!==Intent.gap&&
      (m.threat||d>5)&&nx*(q.tx-q.x)+nz*(q.tz-q.z)>(m.threat?2:5);
     forward=Math.min(forward,queue?Math.max(0,follow):follow)
    }
   }
  }
 }
 side=limit(side,pace*(m.threat&&m.recover16?.19:m.entering?.22:.84));
 let vx=nx*forward+nz*side+rx,vz=nz*forward-nx*side+rz;
 if(!resting&&!m.aiming&&!m.cover&&!m.crawling&&!job&&!m.avoid){
  // A moving slot can briefly fall inside the arrival radius. Do not
  // double the crowd force there and push the walker past the same slot
  // on each update. Close separation and the body brake stay active.
  const scale=turning?0:m.track&&m.tight&&d<4.2?Math.min(.5,Math.max(0,(d-.45)*.33)):
   transit&&d<4.2?.50:1;
  vx+=(m.flowX||0)*scale;vz+=(m.flowZ||0)*scale
 }
 let vehicle=null,ahead=Math.min(d,6.4),offset=0;
 for(const v of near){
  const a=m.x-v.x,b=m.z-v.z,D=a*a+b*b;
  if(D>54)continue;
  if(D<3.3**2){
   const L=Math.sqrt(D)||.01;
   vx+=a*(3.3-L)*4/L;vz+=b*(3.3-L)*4/L;blocked=true
  }
  if((!transit&&!post||resting||m.aiming||m.cover||m.crawling||m.avoid||job)||Math.abs(v.v)>.9)continue;
  const along=-a*nx-b*nz,cross=a*nz-b*nx;
  if(along>.06&&along<ahead&&Math.abs(cross)<3.5){
   vehicle=v;ahead=along;offset=cross
  }
 }
 if(vehicle){
  const {sign,wide}=shoulder(P,m,near,vehicle,now,nx,nz,offset);
  if(sign){
   m.passing16=true;
   const turn=sign*Math.min(pace*1.35,((wide?7.3:3.65)-sign*offset)*1.2);
   const brake=Math.max(0,forward)*(wide?Math.min(1,Math.max(0,5.6-ahead)):
    Math.max(0,1-ahead/5.4)*Math.max(0,1-Math.abs(offset)/3.3));
   vx+=nz*turn-nx*brake;vz-=nx*turn+nz*brake
  }
  // An oblique approach may still point into a neighbouring hull.
  // Retain the tangent and brake the inward part of the velocity.
  const a=m.x-vehicle.x,b=m.z-vehicle.z,L=Math.sqrt(a*a+b*b);
  const excess=-(a*vx+b*vz)-Math.max(0,L-3.44)*2.3*L;
  if(excess>0){vx+=a*excess/(L*L);vz+=b*excess/(L*L)}
 }
 for(const b of works||[]){
  const a=m.x-b.x,c=m.z-b.z;
  if(Math.abs(a)<b.dx+.84&&Math.abs(c)<b.dz+.84){
   if(b.dx-Math.abs(a)<b.dz-Math.abs(c))vx=(a<0?-1:1)*2;
   else vz=(c<0?-1:1)*2;
   blocked=true
  }
 }
 if(aside&&!m.crawling){
  vx=aside.nx*pace;vz=aside.nz*pace;blocked=m.passing16=true
 }
 if(m.crawling){
  m.lookUntil=0;
  if(d>.25){
   const to=Math.atan2(dx,dz),last=m.pullYaw??m.yaw;
   const pull=last+limit(delta(to,last),dt*2.25);
   if(m.pullYaw!=null){
    m.yaw+=limit(delta(pull+lean,m.yaw),dt*2.25);
    m.pullYaw=lean||Math.abs(delta(pull,m.yaw))>.001?pull:null
   }else m.yaw=pull;
   const scale=Math.max(0,Math.min(1,(Math.cos(delta(to,pull))-.58)*2.4));
   const along=Math.max(0,vx*nx+vz*nz)*scale;
   vx=Math.sin(pull)*along;vz=Math.cos(pull)*along
  }else vx=vz=0
 }
 integrate(P,m,dt,vx,vz,pace,nx,nz,m.crawling?0:Math.min(forward,vx*nx+vz*nz),nearest,others,corners,near);
 const progress=m.vx*nx+m.vz*nz;
 m.stuck=d>.37&&progress<.22?(m.stuck||0)+dt:0;
 if(post&&!m.aiming&&!job&&!m.avoid&&!m.role&&!m.cover&&!m.rejoining){
  if(blocked)m.post=null;
  // Settle a short shoulder step where the guard actually reached.
  // Do not chase the same spot through the following file.
  else if(!post.arrived&&d2<17**2&&
          (m.speed<.36&&(d<.42||m.stuck>1.55&&clearance>1.65&&
             (post.givingWay||!blocksApproach(P,u,m,m.x,m.z)))||
           post.settleAt!=null&&now>=post.settleAt&&clearance>=.80)){
   takePost(m,post,now)
  }
 }
 if(!m.crawling)lookAround(u,m,now,dt);
 exert(m,dt,march)
}
