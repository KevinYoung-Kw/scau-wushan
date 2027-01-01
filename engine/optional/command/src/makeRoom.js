// SPDX-License-Identifier: MIT
import {cell,neighbours,postGap,claim} from './shelter.js';
import {clearPassingLeg} from './vehiclePeople16.js';

const sq=(x,z)=>x*x+z*z;

// A post placed beyond a bend need not have a direct line to its marker.
// When the file is pinned against the other wall, keep the guard on this
// same shoulder. Test the whole stride as well as the new waiting place.
function edgePost(P,u,m,q,now,ctx,nx,nz,w){
 const progress=q.progress16;
 if(!progress||now-progress.since<6||now-progress.last>.6||q.stuck<1.1||
    !q.rejoining||q.work||q.runner||q.help||q.threat||q.role||q.crawling||q.stepAside||
    !m.tight||!q.tight||m.post.until>now||!Math.sign(w)||Math.abs(w)>.87||
    m.speed>.1||q.speed>.16||sq(m.x-q.x,m.z-q.z)>1.08**2||
    u.path.length||u.jobSite||u.infil||u.pending||u.heldBack||u.claimZone>=0||
    u.mode!=='hold'||u.stance!=='assault'||u.safe||u.occupying||
    sq(q.tx-q.x,q.tz-q.z)<4**2||P.segment(u.x,u.z,m.x,m.z,.32))return null;
 const side=Math.sign(w);
 if(P.segment(q.x,q.z,q.x-nz*side*.3,q.z+nx*side*.3,.32)||
    !P.segment(q.x,q.z,q.x+nx*2,q.z+nz*2,.32))return null;
 const book=ctx.claims[u.t],key=cell(m.x,m.z);
 let best=null,top=-Infinity;
 for(const width of [1.38,1.68,2.04])for(const step of [.6,1.1,1.6,2]){
  const shift=side*width-w,x=m.x+nz*shift+nx*step,z=m.z-nx*shift+nz*step;
  const dx=x-m.x,dz=z-m.z,D=dx*dx+dz*dz;
  if(D>2.4**2||sq(x-u.x,z-u.z)>16**2||!P.segment(m.x,m.z,x,z,.32))continue;
  const gap=postGap(book,ctx.bins,m,x,z);
  if(gap<1.35**2)continue;
  let open=true;
  scan:for(const k of neighbours)for(let p=ctx.bins.get(key+k);p;p=p.nextInBin){
   if(p===m||p.team!==m.team)continue;
   const a=p.x-m.x,b=p.z-m.z,t=Math.min(1,(a*dx+b*dz)/D);
   if(t>0&&sq(a-t*dx,b-t*dz)<.84**2){open=false;break scan}
  }
  if(open){
   const score=Math.min(gap,5)-D*.58;
   if(score>top){
    top=score;best={x,z,ax:u.x,az:u.z,until:now+9,arrived:false,givingWay:true,settleAt:now+1.65}
   }
  }
 }
 return best
}

// A settled guard may vacate a shoulder for someone trying to pass.
// No attraction to a common point and no displacement of people in cover.
export function shareLane(P,u,m,now,ctx){
 if(!m.post?.arrived||u.manualOrder||m.avoid||m.aiming||m.cover||m.work||m.help||m.runner||
    m.role||m.threat||m.track||m.rejoining||m.yieldAfter>now||u.engage>=0)return;
 const key=cell(m.x,m.z);
 let lead=null,highest=.42;
 for(const off of neighbours)for(let q=ctx.bins.get(key+off);q;q=q.nextInBin){
  if(m===q||q.team!==m.team||q.aiming||q.cover||q.avoid||q.post?.arrived||
    !(q.rejoining||q.track||q.stuck>.6))continue;
  const dx=q.tx-q.x,dz=q.tz-q.z,dist=dx*dx+dz*dz;
  const rx=m.x-q.x,rz=m.z-q.z;
  if(dist<1.15**2||rx*rx+rz*rz>3.35**2)continue;
  const len=Math.sqrt(dist),nx=dx/len,nz=dz/len;
  const f=nx*rx+nz*rz,w=nz*rx-nx*rz;
  // A walker pressed against a rail can meet a stationary shoulder
  // almost abreast. Keep an established post until the wait persists.
  const shoulder=f>0&&f<.35&&Math.abs(w)>.65&&Math.abs(w)<.9&&rx*rx+rz*rz<.9**2&&
   q.roomWait&&now-q.roomWait.since>=15&&now-q.roomWait.last<.6&&q.stuck>1.1&&
   q.rejoining&&!q.stepAside&&!q.threat&&!q.role&&!q.crawling&&!q.work&&!q.help&&!q.runner&&
   q.tight&&m.tight&&m.post.until<now-15&&len>8&&
   !u.path.length&&!u.jobSite&&!u.infil&&!u.pending&&u.stance==='assault'&&u.mode==='hold'&&!u.safe;
  const rim=shoulder&&sq(m.x-u.x,m.z-u.z)>15**2&&(u.x-m.x)*nx+(u.z-m.z)*nz>14;
  // A corner can already separate a settled post from its marker.
  // A walker with no room on the other side can ask for one step
  // from that post toward its own unit, without crossing the file.
  const offset=Math.sign(w)*.18;
  const pocket=shoulder&&!rim&&!u.occupying&&!u.heldBack&&u.claimZone<0&&
   q.fileWait&&now-q.fileWait.since>=15&&now-q.fileWait.last<.1&&
   q.speed<.1&&m.speed<.1&&sq(m.x-u.x,m.z-u.z)<14**2&&
   !P.segment(q.x,q.z,q.x-nz*offset,q.z+nx*offset,.32)&&
   P.segment(q.x,q.z,q.x+nx*4,q.z+nz*4,.32)&&!P.segment(u.x,u.z,m.x,m.z,.32);
  if(f<.35&&!rim&&!pocket||f>len+.15||Math.abs(w)>1.34)continue;
  const pressure=Math.min(3,q.stuck)+(q.rejoining?.65:.16)-Math.abs(w)*.3;
  if(pressure<=highest||!P.segment(q.x,q.z,m.x,m.z,.32))continue;
  lead={nx,nz,w,q,rim,pocket};highest=pressure
 }
 if(!lead)return;
 const {nx,nz,w,q}=lead,book=ctx.claims[u.t];
 const sign=Math.abs(w)<.1?(m.id&1?1:-1):Math.sign(w);
 let best=null,top=0;
 function search(widths,offsets,forward,sides=[sign,-sign]){
  for(const side of sides)for(const d of widths)for(const k of offsets){
   const shift=side*d-w;
   const x=m.x+nz*shift+nx*k,z=m.z-nx*shift+nz*k;
   if(!P.segment(m.x,m.z,x,z,.32))continue;
   const d2=sq(u.x-x,u.z-z);
   if(lead.pocket?d2>=sq(u.x-m.x,u.z-m.z):d2>16**2||!P.segment(u.x,u.z,x,z,.32))continue;
   const gap=postGap(book,ctx.bins,m,x,z);
   if(gap<1.65**2)continue;
   const score=forward?Math.min(gap,13)-.18*Math.abs(shift)-k*.2:
    Math.min(gap,13)-.39*Math.abs(shift)-Math.abs(k)*.18+(side===sign?1.9:0);
   if(score>top){top=score;best={x,z,ax:u.x,az:u.z,until:now+9,arrived:false}}
  }
 }
 if(lead.pocket){
  search([1.7,1.9,2.1],[0,.3,-.3],false,[sign]);
  if(best){best.givingWay=true;best.settleAt=now+1.25}
 }else if(lead.rim){
  search([.97,.9,.86],[1.25,1.5,1.7],false,[sign]);
  if(best)best.givingWay=true
 }else search([2.1,3.6],[0,1.4,-1.4],false);
 // A wall or a second file can occupy both shoulders. An idle guard
 // may walk ahead to the next free bay, still within its current post.
 if(!best&&!lead.rim&&!lead.pocket&&q.rejoining&&q.stuck>2&&!q.threat&&!q.role&&!q.crawling&&
    !q.work&&!q.help&&!q.runner&&!u.path.length&&!u.jobSite&&!u.infil&&
    sq(q.tx-q.x,q.tz-q.z)>8**2&&P.segment(q.x,q.z,q.x+nx*8,q.z+nz*8,.32)){
  search([2.1,3.4,4],[2.5,4.5,6.5,7.8],true);
  if(best)best.givingWay=true
 }
 // Both larger searches failed. An established guard at arm's length
 // can take a smaller step after repeated attempts to make room.
 const wait=q.roomWait;
 if(!best&&!lead.rim&&!lead.pocket&&wait&&now-wait.since>=15&&now-wait.last<.6&&q.rejoining&&!q.stepAside&&
    Math.abs(w)<1.06&&sq(m.x-q.x,m.z-q.z)<1.65**2&&sq(q.x-wait.x,q.z-wait.z)<=3**2&&
    m.tight&&q.tight&&m.post.until<now-15&&m.yieldAfter>now-3&&
    !q.threat&&!q.role&&!q.crawling&&!q.work&&!q.help&&!q.runner&&
    !u.path.length&&!u.jobSite&&!u.infil&&!u.pending&&u.stance==='assault'&&
    u.mode==='hold'&&!u.safe&&sq(q.tx-q.x,q.tz-q.z)>16**2&&
    P.segment(q.x,q.z,q.x+nx*4,q.z+nz*4,.32)){
  search([1.38,1.2],[.6,1.1],false);
  // At the outer edge of a post, a forward step can be outside the post.
  // Back into a clear bay on the same shoulder without crossing the file.
  if(!best&&q.stuck>1.1&&Math.abs(w)>.1&&sq(m.x-q.x,m.z-q.z)<.95**2&&
     sq(m.x-u.x,m.z-u.z)>14**2&&
     (m.x-u.x)*nx+(m.z-u.z)*nz>12)search([1.65,1.9],[-.85,-1.3,-1.7],false,[sign]);
  if(best)best.givingWay=true
 }
 // A post beside a bend can block the same short return leg while
 // the walker repeatedly reaches the previous corner. Allow the
 // guard one connected step toward its marker after failed passes.
 if(!best&&!lead.rim&&!lead.pocket&&wait&&now-wait.since>=4&&now-wait.last<.6&&
    m.yieldAfter>now-3&&m.post.until<now-15&&q.rejoining&&q.returnPath?.[1]&&
    !q.stepAside&&!q.threat&&!q.role&&!q.crawling&&!q.work&&!q.help&&!q.runner&&
    q.tight&&m.tight&&Math.abs(w)<.55&&sq(q.x-m.x,q.z-m.z)<1.4**2&&
    sq(q.tx-q.x,q.tz-q.z)<3.75**2&&!u.path.length&&!u.pending&&!u.jobSite&&!u.infil&&
    u.stance==='assault'&&u.mode==='hold'&&!u.safe&&!u.occupying&&!u.heldBack&&u.claimZone<0&&
    (u.x-m.x)*nx+(u.z-m.z)*nz>5&&!P.segment(m.x,m.z,u.x,u.z,.32)){
  search([1.2,.9,.65],[1.6,2.1,2.6],false);
  if(best){best.givingWay=true;best.settleAt=now+1.65}
 }
 if(!best)best=edgePost(P,u,m,q,now,ctx,nx,nz,w);
 m.yieldAfter=now+(best?8:1.6);
 if(best){
  m.post=best;m.tx=best.x;m.tz=best.z;
  claim(book,m,best)
 }
}

// A short bend can be blocked by a settled neighbour for several route
// refreshes. Time the same two people at the same place through the
// next lookup. The person on duty keeps their post.
function heldBend(P,m,now,ctx,nx,nz,D){
 if(m.speed>=.1||!m.returnPath?.[1]||
    m.returnPath[0][0]!==m.tx||m.returnPath[0][1]!==m.tz)return false;
 const key=cell(m.x,m.z);
 for(const k of neighbours)for(let q=ctx.bins.get(key+k);q;q=q.nextInBin){
  if(q===m||q.team!==m.team||!q.tight||!q.post?.arrived||q.speed>.1||q.aiming||q.cover||
     q.threat||q.work||q.runner||q.help||q.avoid||q.crawling||q.rejoining)continue;
  const x=q.x-m.x,z=q.z-m.z,a=x*nx+z*nz;
  if(a<=.35||a>=D||sq(x,z)>=1.65**2||Math.abs(x*nz-z*nx)>=1.06||
     !P.segment(m.x,m.z,q.x,q.z,.32))continue;
  const w=m.bendWait;
  if(!w||w.id!==q.id||now-w.last>1.2||sq(m.x-w.x,m.z-w.z)>.5**2){
   m.bendWait={id:q.id,x:m.x,z:m.z,since:now,last:now};return false
  }
  w.last=now;
  return now-w.since>=15
 }
 return false
}

// A person behind a stationary file can go around it. Rejoin the same
// verified leg, without skipping an occluded bend, order or destination.
export function bypassFile(P,u,m,now,ctx){
 if(!m.rejoining||m.avoid||m.aiming||m.cover||m.work||m.help||m.runner||m.crawling){
  if(m.bendWait)m.bendWait=null;
  if(m.roomWait)m.roomWait=null;
  m.stepAside=null;return
 }
 // Time a detached walker at a fixed location. Store only numbers on
 // that walker so restoring a saved march preserves the elapsed wait.
 const free=!m.threat&&!m.role&&!u.manualOrder&&!u.pending&&!u.safe&&u.stance==='assault'&&
  u.engage<0&&!u.jobSite&&!u.infil;
 if(m.tight&&free&&sq(m.x-u.x,m.z-u.z)>40**2){
  const p=m.roomWait;
  if(!p||now-p.last>.75||sq(p.x-m.x,p.z-m.z)>3**2)m.roomWait={x:m.x,z:m.z,since:now,last:now};
  else p.last=now
 }else if(m.roomWait)m.roomWait=null;
 const allowed=free&&u.path.length;
 if(m.bendWait&&(!allowed||now-m.bendWait.last>1.2))m.bendWait=null;
 let step=m.stepAside;
 if(step?.short&&!allowed){m.stepAside=null;return}
 if(step){
  if(now<step.until&&sq(m.x-step.x,m.z-step.z)>.5**2&&P.segment(m.x,m.z,step.x,step.z,.32)&&
     clearPassingLeg(ctx.hulls?.[u.t],m,step.x,step.z)){
   m.tx=step.x;m.tz=step.z;claim(ctx.claims[u.t],m,step);return
  }
  m.stepAside=null
 }
 if(m.passAfter>now||m.stuck<1.1&&!(m.tight&&allowed&&m.speed<.1&&m.returnPath?.[1]))return;
 const dx=m.tx-m.x,dz=m.tz-m.z,D=Math.sqrt(dx*dx+dz*dz);
 if(D<1.35)return;
 const nx=dx/D,nz=dz/D,k=Math.min(6.4,D),book=ctx.claims[u.t];
 const short=D<3.75;
 if(short){
  if(!m.tight||!allowed||sq(u.x-m.x,u.z-m.z)<=22**2||!heldBend(P,m,now,ctx,nx,nz,D))return
 }else{
  if(m.stuck<1.1)return;
  m.passAfter=now+1.5
 }
 const lx=m.x+k*nx,lz=m.z+k*nz;
 let best=0;
 const widths=short?[1.45,1.8]:[2.3,3.95,5.25];
 for(const side of [1,-1])for(const reach of widths)for(const along of short?[.25]:[1.8,.25]){
  const x=m.x+side*nz*reach+along*nx,z=m.z-side*nx*reach+along*nz;
  if(!P.segment(m.x,m.z,x,z,.32)||!P.segment(x,z,lx,lz,.32)||
     !clearPassingLeg(ctx.hulls?.[u.t],m,x,z))continue;
  const gap=postGap(book,ctx.bins,m,x,z);
  if(gap<1.58**2)continue;
  const score=Math.min(14,gap)-.7*reach+along+(side===1?1.25:0);
  if(score>best){best=score;step={x,z,until:now+3.5}}
 }
 if(best>0){
  if(short){step.short=true;m.bendWait=null}
  m.tx=step.x;m.tz=step.z;m.stepAside=step;
  claim(book,m,step);m.passAfter=now+4.2
 }
}
