// SPDX-License-Identifier: MIT
import {passSentry,sentryLeg} from './actorSentry16.js';
import {Intent} from './actorIntent16.js';
import {cell,claim,neighbours,postGap} from './shelter.js';
// Short-lived paths are private to each actor. They never replace the squad
// order or the endpoint object used by the command queue.
const sq=(x,z)=>x*x+z*z;
const sees=(P,m,x,z)=>P.segment(m.x,m.z,x,z,.32);
const distance=(m,p)=>sq(m.x-p[0],m.z-p[1]);

// Track progress against ground, independent of changing waypoints and
// momentary sideways steps. Keep no references to other actors or routes.
export function reviewReturn(u,m,now){
 const a=m.progress16;
 if(m.sentry16&&(!m.rejoining||m.avoid||m.sentry16.until<now))m.sentry16=null;
 if(m.avoid&&a){
  // Leave the safety action in control. Resume the return after the alarm
  // if it ends near the original obstruction.
  a.last=now;m.recover16=false;return
 }
 // A squad can be in contact on the far side of a passage while a
 // returning member has neither a target nor a combat assignment.
 const detached=!m.threat&&u.engage<0||m.target<0&&m.foe<0&&m.rejoining&&
  (m.intent16===Intent.route||m.intent16===Intent.trail||m.intent16===Intent.return)&&sq(m.x-u.x,m.z-u.z)>36**2;
 const free=m.rejoining&&detached&&!m.role&&!m.aiming&&!m.cover&&!m.avoid&&!m.work&&!m.runner&&!m.help&&
  !m.crawling&&!u.jobSite&&!u.infil&&!u.pending&&
  sq(m.x-u.x,m.z-u.z)>22**2;
 if(!free){
  if(a)m.progress16=null;
  m.recover16=false;return
 }
 // Stay on the checked leg through short alert-driven lane changes.
 if(!a||now-a.last>.75||sq(m.x-a.x,m.z-a.z)>(m.recover16&&m.threat?6:3.6)**2){
  m.progress16={x:m.x,z:m.z,since:now,last:now};m.recover16=false;return
 }
 a.last=now;
 m.recover16=now-a.since>=1.8;
 // An intact group waiting for its turn keeps normal spacing. Only a
 // genuinely separated walker can close up to pass a different file.
 if(m.recover16)for(const q of u.men)if(q!==m&&q.hp&&sq(q.x-m.x,q.z-m.z)<9**2){
  m.recover16=false;break
 }
}

// Another file may have nudged us past the turn. Project onto the
// outgoing leg and verify both connections before retiring the bend.
// Only the first entry of this private list changes. Coordinate pairs
// shared with a squadmate and the command route remain untouched.
function liftBend(P,m){
 const a=m.returnPath,p=a?.[0],q=a?.[1];
 if(!q||p[0]!==m.tx||p[1]!==m.tz||m.stepAside)return;
 const x=m.x-p[0],z=m.z-p[1];
 const h=q[0]-p[0],k=q[1]-p[1],d=h*h+k*k;
 const t=h*x+k*z;
 if(d<2.25||t<=0||t*t<.15*d*(x*x+z*z))return;
 // A turn remains necessary. If a short step along the next leg
 // is reachable, keep the verified waypoint beyond it.
 const L=Math.sqrt(d);
 for(const t1 of [Math.min(.88,(t/L+1.6)/L), Math.min(.76,t/d),Math.min(.62,t*.58/d)]){
  const X=p[0]+h*t1,Z=p[1]+k*t1;
  if(sq(m.x-X,m.z-Z)<.20**2||!P.segment(m.x,m.z,X,Z,.32)||!P.segment(X,Z,q[0],q[1],.32))continue;
  m.tx=X;m.tz=Z;a[0]=[X,Z];break
 }
}

// A friendly sentry can stand between a wall and the grid's first
// waypoint. Check the swept distance to the sentry before choosing a
// new, connected shoulder. The normal body brake still applies.
function routeAround(P,m,bins){
 const route=m.returnPath,p=route?.[1];
 if(!p||m.stepAside||m.tx!==route[0][0]||m.tz!==route[0][1]||
    sq(m.tx-m.x,m.tz-m.z)>2.4**2)return;
 const key=cell(m.x,m.z);
 let guard=null;
 for(const k of neighbours)for(let q=bins.get(key+k);q;q=q.nextInBin){
  if(m.team===q.team&&q!==m&&q.post?.arrived&&sq(m.tx-q.x,m.tz-q.z)<1.18**2)guard=q
 }
 if(!guard)return;
 const goal=Math.atan2(p[1]-m.z,p[0]-m.x);
 const gx=guard.x-m.x,gz=guard.z-m.z;
 for(const radius of [2.8,1.45,3.9]){
  for(const slice of [0,1,-1,2,-2,3,-3,4,-4,5,-5,6]){
   const a=goal+slice*Math.PI/6;
   const dx=radius*Math.cos(a),dz=radius*Math.sin(a);
   const t=Math.max(0,Math.min(1,(dx*gx+dz*gz)/(radius*radius)));
   if(t>0&&sq(gx-dx*t,gz-dz*t)<.86**2)continue;
   const x=m.x+dx,z=m.z+dz;
   if(!P.segment(m.x,m.z,x,z,.32)||!P.segment(x,z,p[0],p[1],.32))continue;
   m.tx=x;m.tz=z;route[0]=[x,z];return
  }
 }
}

// At a halt even a visible trail can aim through a posted friend.
// Approach that friend's shoulder on a checked two-leg line. The
// sentry and the underlying trail both keep their place.
function walkAroundPost(P,m,bins){
 const dx=m.tx-m.x,dz=m.tz-m.z,L=Math.hypot(dx,dz);
 if(L<.7||L>8)return;
 const nx=dx/L,nz=dz/L,id=cell(m.x,m.z);
 let nearest=null,r=2.4;
 for(const k of neighbours)for(let q=bins.get(id+k);q;q=q.nextInBin){
  if(q===m||q.team!==m.team||!q.post?.arrived)continue;
  const x=q.x-m.x,z=q.z-m.z,t=x*nx+z*nz;
  if(t<.1||t>r||Math.abs(x*nz-z*nx)>.91)continue;
  nearest=q;r=t
 }
 if(!nearest)return;
 const side=(nearest.x-m.x)*nz-(nearest.z-m.z)*nx>0?-1:1;
 for(const w of [1.03,1.25,.90])for(const s of [side,-side]){
  const x=nearest.x+nz*w*s+nx*.25,z=nearest.z-nx*w*s+nz*.25;
  if(!P.segment(m.x,m.z,x,z,.32)||!P.segment(x,z,m.tx,m.tz,.32))continue;
  m.tx=x;m.tz=z;return
 }
}

export function adjustBend(P,u,m,bins){
 if(!m.rejoining||m.avoid||m.stepAside||m.sentry16)return;
 if(m.recover16){
  if(u.path.length)passSentry(P,u,m,bins);
  if(m.returnPath&&!m.sentry16)routeAround(P,m,bins);
  if(m.tight&&!u.path.length&&!m.threat)walkAroundPost(P,m,bins)
 }else if(m.returnPath&&!m.threat&&u.path.length&&!u.manualOrder)liftBend(P,m)
}

function follow(m,x,z,goal=Intent.return){
 m.intent16=goal;
 m.track=false;m.rejoining=true;
 m.tx=x;m.tz=z;m.post=null;m.requestAt=0;
 return true
}

function nextBend(P,m,path,now){
 // Take a visible shortcut, but never step through the inside of a bend.
 // Near the last centimetres, shorten the stopping radius instead of throwing
 // away the only point from which the next segment can be seen.
 for(let j=Math.min(path.length-1,5);j>=0;j--){
  const p=path[j];
  if(!sees(P,m,p[0],p[1]))continue;
  const d=distance(m,p);
  if(j)path.splice(0,j);
  if(m.bend?.[0]!==p[0]||m.bend?.[1]!==p[1]||d<m.bendD-.025){
   m.bend=p;m.bendD=d;m.bendAt=now
  }
  if(now-m.bendAt>5||d<.025**2)return false;
  m.returnPath=path;
  return follow(m,p[0],p[1],Intent.route)
 }
 return false
}

// A squadmate rounding the same corner can share the rest of a route.
// Copy only the remaining list. Coordinate pairs are never modified.
function joinPath(P,u,m,now){
 for(const q of u.men){
  const a=q.returnPath;
  if(!q.hp||q===m||!a?.length||!q.rejoining||sq(m.x-q.x,m.z-q.z)>14**2||
     distance(u,a.at(-1))>25**2||now-q.bendAt>3)continue;
  for(let j=Math.min(a.length-1,3);j>=0;j--){
   const p=a[j];
   if(distance(m,p)<.5**2||!sees(P,m,p[0],p[1]))continue;
   return nextBend(P,m,a.slice(j),now)
  }
 }
 return false
}

function visibleTrail(P,u,m,now){
 const trail=u.trail;
 for(let i=trail.length-1;i>=0;i-=i>trail.length-12?1:3){
  const p=trail[i];
  if(!sees(P,m,p.x,p.z))continue;
  const d=sq(m.x-p.x,m.z-p.z);
  if(d<.36**2||sq(p.x-u.x,p.z-u.z)>sq(m.x-u.x,m.z-u.z)+36)return false;
  if(p.x!==m.trailX||p.z!==m.trailZ||d<m.trailD-.12){
   m.trailX=p.x;m.trailZ=p.z;m.trailD=d;m.trailAt=now
  }
  if(now-m.trailAt>4)return false;
  return follow(m,p.x,p.z,Intent.trail)
 }
 return false
}

function routeTarget(P,u,m,now,budget){
 const d=sq(u.x-m.x,u.z-m.z);
 if(d<14**2&&!m.returnPath&&!(u.path.length&&m.stuck>2.6))return false;
 if(sees(P,m,u.x,u.z)){
  m.returnPath=null;m.bend=null;m.requestAt=0;
  // At a halt, approach a personal slot on the last leg. Keeping it inside
  // the 17 m handoff lets restPlace finish the move without a U-turn.
  if(d>(u.path.length?20:17)**2){
   if(!u.path.length&&!m.tight){
    const cs=Math.cos(u.heading),sn=Math.sin(u.heading);
    const depth=Math.max(-4,Math.min(5,m.behind)),side=Math.max(-12,Math.min(12,m.lateral*1.18));
    const x=u.x+cs*side+sn*depth,z=u.z-sn*side+cs*depth;
    if(sees(P,m,x,z)&&P.segment(x,z,u.x,u.z,.32))return follow(m,x,z)
   }
   return follow(m,u.x,u.z)
  }
  return false
 }
 if(m.returnPath?.length&&nextBend(P,m,m.returnPath,now))return true;
 m.returnPath=null;m.bend=null;
 if(visibleTrail(P,u,m,now)||joinPath(P,u,m,now))return true;
 // Keep the oldest request, independent of squad iteration order. Defer the
 // search until after steering, using that actor's actual final position.
 if(!P.route)return false;
 m.requestAt ||= now;
 if(now>=(m.searchAfter||0)&&(!budget.route||m.requestAt<budget.route.m.requestAt)){
  budget.route={u,m}
 }
 m.tx=m.x;m.tz=m.z;m.post=null;m.rejoining=true;m.track=false;m.intent16=Intent.search;
 return true
}

// A body can stand 32 cm away from a wall. A routed column needs more
// space and the centre of its first grid cell may lie in a fortification.
// Walk to a checked, connected departure point on the same side first.
export function departEdge(P,m,x,z){
 if(!P.clear||P.clear(m.x,m.z,.4)&&P.clear(Math.round(m.x),Math.round(m.z),.4))return;
 const direct=Math.atan2(z-m.z,x-m.x);
 let point=null,best=-Infinity;
 for(const r of [2.4,1.25,3.8])for(let j=0;j<12;j++){
  const a=direct+j*Math.PI/6;
  const X=Math.round(m.x+Math.cos(a)*r),Z=Math.round(m.z+Math.sin(a)*r);
  if(!P.clear(X,Z,.4)||!P.segment(m.x,m.z,X,Z,.32))continue;
  const d=sq(X-m.x,Z-m.z);
  if(d<1)continue;
  const score=(P.walkRoom?.(X,Z)?5:0)+Math.cos(a-direct)-.11*d;
  if(score>best){point=[X,Z];best=score}
 }
 // Beside a crate the only legal departure can be a sliver between
 // rounded cells. Keep the actor's transverse coordinate along the wall.
 if(!point)for(const [dx,dz] of [[2.4,0],[-2.4,0],[0,2.4],[0,-2.4]]){
  const X=m.x+dx,Z=m.z+dz;
  if(P.clear(X,Z,.4)&&P.clear(Math.round(X),Math.round(Z),.4)&&
     P.segment(m.x,m.z,X,Z,.32))return [X,Z]
 }
 // A short wall slide can still round back into the blocked cell.
 // Try the outer probe distance along the same axes. Require a
 // continuous walk to the exit and a free link to its grid centre.
 if(!point&&m.rejoining&&!P.clear(m.x,m.z,.4)&&P.clear(m.x,m.z,.32)){
  for(const [dx,dz] of [[3.8,0],[-3.8,0],[0,3.8],[0,-3.8]]){
   const X=m.x+dx,Z=m.z+dz,i=Math.round(X),j=Math.round(Z);
   if(!P.clear(X,Z,.4)||!P.clear(i,j,.4)||!P.segment(m.x,m.z,X,Z,.32)||
      !P.segment(X,Z,i,j,.32))continue;
   const score=(x-m.x)*dx+(z-m.z)*dz;
   if(score>best){point=[X,Z];best=score}
  }
 }
 return point
}

export function routeOne(P,request,now){
 if(!request)return;
 const {u,m}=request;
 const next=u.path[0];
 const moving=next&&sq(next[0]-u.x,next[1]-u.z)<17**2&&Math.abs(u.v)>.1;
 const x=moving?next[0]:u.x,z=moving?next[1]:u.z;
 m.requestAt=0;m.searchAfter=now+1.45+m.j*.082;
 const d=sq(x-m.x,z-m.z);
 // Long returns can use the pedestrian graph. Alternate on failure so that
 // a missing graph attachment cannot leave a member behind indefinitely.
 const out=departEdge(P,m,x,z);
 // A crate can split the conservative grid while the pedestrian graph
 // still has a legal approach. Use the next scheduled request, never a
 // second search on this tick, and only for this local return.
 const local=!out&&P.footRoute&&d>16**2&&d<=95**2;
 const wait=m.roomWait;
 const delayed=local&&next&&wait&&now-wait.since>=15&&now-wait.last<.6&&
  !u.manualOrder&&u.engage<0&&sq(m.x-wait.x,m.z-wait.z)<1.5**2;
 const failed=m.localMiss,end=local?u.path.at(-1):null;
 const retry=local&&failed&&(!failed.turn||delayed)&&now<failed.until&&failed.gx===end?.[0]&&failed.gz===end?.[1]&&
  sq(m.x-failed.x,m.z-failed.z)<3**2&&sq(x-failed.tx,z-failed.tz)<16**2;
 const graph=!out&&P.footRoute&&(d>95**2&&!m.useGrid||retry&&now>=failed.at);
 // A rounded clearance test can pass at the corner of a fieldwork even
 // though the .4 m column would clip it. A nearby returning individual
 // has the same .32 m envelope as nextBend and normal personal movement.
 const radius=!out&&!graph&&d<48**2&&!P.segment(m.x,m.z,m.x,m.z,.4)&&
  P.segment(m.x,m.z,m.x,m.z,.32) ? .32 : .4;
 let route=out?[out]:graph?P.footRoute(m.x,m.z,x,z,.4,{partial:true}):
  P.route(m.x,m.z,x,z,radius,{localBudget:m.useGrid?6400:2400});
 // A long divider can route a trailing walker hundreds of metres backwards
 // to reach a position that the leader has already left.
 if(!graph&&next&&P.footRoute&&u.v>.7&&u.engage<0&&route?.length>=3&&d<45**2&&
    (u.x-m.x)*(route[0][0]-m.x)+(u.z-m.z)*(route[0][1]-m.z)<0){
  const cost=a=>{
   let l=0,X=m.x,Z=m.z;
   for(const [p,q] of a){l+=Math.hypot(p-X,q-Z);X=p;Z=q}
   return l
  };
  const old=cost(route);
  if(old>120&&old>3*Math.sqrt(d)){
   let p=null,X=u.x,Z=u.z,left=80;
   for(let j=0;j<Math.min(12,u.path.length);j++){
    const q=u.path[j];
    const leg=Math.hypot(q[0]-X,q[1]-Z);
    if(leg>left)break;
    p=q;left-=leg;[X,Z]=q
   }
   const alt=p&&P.footRoute(m.x,m.z,p[0],p[1],.4);
   // Compare both routes to the same future waypoint. Keep the current
   // path for a small saving, since new orders can cancel the remaining leg.
   const onward=80-left-(moving?Math.hypot(next[0]-u.x,next[1]-u.z):0);
   if(alt?.length&&cost(alt)+12<old+onward&&sees(P,m,alt[0][0],alt[0][1])&&
      (u.x-m.x)*(alt[0][0]-m.x)+(u.z-m.z)*(alt[0][1]-m.z)>0)route=alt
  }
 }
 m.useGrid=!!graph&&!local&&!route?.length;
 // The grid can keep returning the same one-step corner. If the next
 // leg never sticks, let the next scheduled search try the foot graph.
 const turn=delayed&&!graph&&route?.length>1&&distance(m,route[0])<1.35**2&&distance(m,route[1])>8**2;
 if(local&&(!route?.length||turn)){
  if(graph){failed.at=now+6;failed.until=now+12}
  else if(!retry)m.localMiss={x:m.x,z:m.z,tx:x,tz:z,gx:end?.[0],gz:end?.[1],at:m.searchAfter,until:now+6,turn:!!turn}
 }else if(failed)m.localMiss=null;
 if(route?.length&&nextBend(P,m,route,now)){
  m.searchAfter=now+.7;
  m.next=Math.min(m.next,now+.08)
 }
}

// Rounding a bend does not require touching the same point as every other
// walker. Steer towards a free shoulder with a verified continuation. Leave
// the true path and its progress watchdog alone so a closing lane cannot
// move a waypoint or strand the group.
function shoulder(P,u,m,now,ctx){
 const tx=m.tx,tz=m.tz,dx=tx-m.x,dz=tz-m.z,d=dx*dx+dz*dz;
 if(d<6.25||u.inFile||m.stepAside)return;
 // A live moving trail keeps changing. Only branch from a fixed bend or
 // the stationary squad's last visible breadcrumb.
 if(!m.returnPath&&(u.path.length||m.trailX!==tx||m.trailZ!==tz))return;
 const dest=m.returnPath?.[1];
 const endX=dest?dest[0]:u.x,endZ=dest?dest[1]:u.z;
 const bx=endX-tx,bz=endZ-tz;
 if(bx*bx+bz*bz<4||P.clear&&!P.clear(tx,tz,.95))return;
 const book=ctx.claims[u.t],lane=m.shoulder;
 const connected=(x,z)=>sees(P,m,x,z)&&P.segment(x,z,tx,tz,.32)&&P.segment(x,z,endX,endZ,.32);
 if(lane&&now<lane.until&&lane.tx===tx&&lane.tz===tz&&m.stuck<.87&&connected(lane.x,lane.z)){
  m.tx=lane.x;m.tz=lane.z;claim(book,m,lane);return
 }
 const L=Math.sqrt(d),D=Math.hypot(bx,bz);
 const nx=dx/L,nz=dz/L,fx=bx/D,fz=bz/D;
 const lx=nz+fz,lz=-nx-fx,h=Math.sqrt(lx*lx+lz*lz);
 if(h<.68||Math.abs(nx*fz-nz*fx)<.24)return;
 const sign=Math.sign(nx*fz-nz*fx);
 const span=Math.min(11,L*.75,1.45+Math.max(0,dx*fx+dz*fz)*.67+Math.abs(m.lateral)*.27);
 const rx=sign*lx/h,rz=sign*lz/h;
 let best=postGap(book,ctx.bins,m,tx,tz)*.44,chosen=null;
 for(const width of [span,span*.44]){
  const x=tx+rx*width,z=tz+rz*width;
  if(!connected(x,z))continue;
  const score=postGap(book,ctx.bins,m,x,z);
  if(score<=best)continue;
  chosen={tx,tz,x,z,until:now+5.1};best=score;
  if(score>13)break
 }
 if(chosen){m.shoulder=chosen;m.tx=chosen.x;m.tz=chosen.z}
 claim(book,m,chosen||{x:tx,z:tz})
}

// The guide can have left a doorway while the tail is still approaching.
// Check once per new trail point, looking only at the last ~26 m. A long
// corridor has no exit here and keeps the existing file and right of way.
const mouths=new WeakMap();
function findGap(P,u){
 const t=u.trail,n=t.length-1,tip=t[n];
 if(n<4)return;
 const old=mouths.get(tip);
 if(old!==undefined)return old;
 let gate=null;
 for(let j=n-2;j>Math.max(0,n-23);j--){
  const p=t[j];
  if(P.clear?.(p.x,p.z,1.1))continue;
  const a=t[j-1],b=t[j+1];
  const dx=b.x-a.x,dz=b.z-a.z,h=Math.hypot(dx,dz);
  if(h<.8)continue;
  const nx=dx/h,nz=dz/h;
  const open=(q,d)=>P.segment(q.x,q.z,q.x+nz*d,q.z-nx*d,.32);
  if(open(p,1.2)||open(p,-1.2))continue;
  if(!open(t[j+2],1.2)&&!open(t[j+2],-1.2))continue;
  gate={x:p.x,z:p.z,nx,nz};break
 }
 mouths.set(tip,gate);
 return gate
}

function passGap(P,u,m){
 if(!u.path.length||u.engage>=0||u.inFile||u.flowing||u.jobSite||u.infil||m.returnPath)return false;
 const g=findGap(P,u);
 if(!g||(u.x-g.x)*g.nx+(u.z-g.z)*g.nz<1.75)return false;
 const x=m.x-g.x,z=m.z-g.z,along=x*g.nx+z*g.nz;
 if(along>4||sq(x,z)>8**2)return false;
 // Find a connected point beyond the opening before falling back to the
 // entrance. Short steering targets keep the turn radius through the
 // door, even when the leader's regular slot is already behind a wall.
 for(const offset of [7.5,4.5,1.5,0,-1.35]){
  if(offset<=along+.1)continue;
  const a=g.x+g.nx*offset,b=g.z+g.nz*offset;
  if(!sees(P,m,a,b)||!P.segment(g.x,g.z,a,b,.32))continue;
  const d=Math.hypot(a-m.x,b-m.z);
  // At a bend the projected step can be inside the gait's stopping radius.
  // Let the visible trail take over once reached or stalled at the entrance.
  if(d<.42||offset<=1.5&&m.stuck>2.6)return false;
  const k=Math.min(1,2.9/d);
  m.stepAside=null;
  return follow(m,m.x+(a-m.x)*k,m.z+(b-m.z)*k,Intent.gap)
 }
 return false
}

// A returning soldier in a wider alley can pass a queue before reaching
// the shared target. Check both legs, then claim the better side for this
// decision. A dead end or another person's position leaves the line intact.
function passQueue(P,u,m,ctx){
 if(!u.path.length||m.returnPath||m.stepAside||!m.tight)return false;
 const dx=m.tx-m.x,dz=m.tz-m.z,d=dx*dx+dz*dz;
 if(d<9**2)return false;
 const D=Math.sqrt(d),nx=dx/D,nz=dz/D,L=Math.min(8,D*.52);
 const x=m.x+nx*L,z=m.z+nz*L,book=ctx.claims[u.t];
 const center=postGap(book,ctx.bins,m,x,z);
 if(center>2.4**2)return false;
 const width=Math.min(3.75,1.8+Math.abs(m.lateral)*.22)*(m.lateral<0?-1:1);
 let chosen=null,top=center+2.6;
 for(const r of [width,-width]){
  const a=x+nz*r,b=z-nx*r;
  if(!sees(P,m,a,b)||!P.segment(a,b,m.tx,m.tz,.32))continue;
  const score=postGap(book,ctx.bins,m,a,b);
  if(score>top){top=score;chosen={x:a,z:b}}
 }
 if(!chosen)return false;
 m.tx=chosen.x;m.tz=chosen.z;claim(book,m,chosen);
 return true
}

export function rejoin(P,u,m,now,budget){
 if(m.sentry16){
  const leg=sentryLeg(P,u,m,now,budget.bins);
  if(leg)return follow(m,leg.x,leg.z,Intent.route)
 }
 if(passGap(P,u,m))return true;
 if(!routeTarget(P,u,m,now,budget))return false;
 if(!passQueue(P,u,m,budget))shoulder(P,u,m,now,budget);
 return true
}

// A moving formation records a bend before the last member reaches it.
// At a halt, a trailing member may repeatedly choose the same point less
// than one step away. Advance through the actual connected bend instead.
export function turnBend(P,u,m,now){
 if(!u.path?.length||u.engage<0||u.mode!=='push'||u.stance!=='assault'||u.sup>=42||
    u.infil||u.jobSite||u.safe||m.post||m.cover||m.avoid||m.reposition||m.returnPath||m.stepAside||
    m.focusUntil>now||m.shiftUntil>now||!(m.blockedUntil>now)||!(m.retry>=3)||u.bound?.go===false||
    m.nextTurn>now||u.turnAfter>now||Math.abs(u.v)>.14||sq(u.x-m.x,u.z-m.z)>14**2||
    sees(P,m,u.x,u.z))return false;
 const trail=u.trail;
 for(let j=trail.length-1;j>=Math.max(0,trail.length-12);j--){
  const t=trail[j];
  if(!sees(P,m,t.x,t.z))continue;
  if(sq(m.x-t.x,m.z-t.z)>3.2**2)return false;
  const path=[];
  let last=t;
  for(let i=j+1;i<=trail.length&&i<j+8;i++){
   const p=trail[i]||u;
   if(!sees(P,last,p.x,p.z))break;
   path.push([p.x,p.z]);last=p
  }
  if(!path.length||m.stuck>1.1)return false;
  if(sq(m.x-t.x,m.z-t.z)>.055**2)path.unshift([t.x,t.z]);
  if(!nextBend(P,m,path,now))return false;
  m.nextTurn=now+5.5;u.turnAfter=now+1.2;
  m.rest=Math.max(m.rest||0,now+1.3);
  return true
 }
 return false
}
