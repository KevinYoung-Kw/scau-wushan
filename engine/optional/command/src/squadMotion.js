import {mix} from './sectorSpace.js';
// Authoritative actor states. These are gameplay values in the campus scene.
export const muzzle=p=>p.pose===2?.41:p.pose===1?1.01:1.33;
export const torso=p=>p.pose===2?.31:p.pose===1?.81:p.k===1?1.48:1.09;
export function changePose(m,pose,now){
 // Finish the last step into a post. Otherwise the crouch animation locks
 // the feet before arrival, so this actor can never take or yield the slot.
 if(pose===1&&m.post&&!m.post.arrived&&!m.aiming&&
    (m.tx-m.x)**2+(m.tz-m.z)**2>=.42**2)pose=0;
 if((m.pose||0)===pose)return;
 // Losing contact for a single decision at a corner is not a move order.
 // Preserve the settled pose, never the target or firing permission.
 if(m.pose&&!m.aiming&&!m.crawling&&!m.cover&&!m.avoid&&!m.role&&
    !m.track&&!m.rejoining&&!m.work&&!m.help&&!m.runner&&m.alertUntil>now&&
    m.speed<.25&&((m.tx-m.x)**2+(m.tz-m.z)**2<.42**2||
     m.post&&!m.post.arrived&&m.threat&&m.focusUntil>now&&m.blockedUntil>now))return;
 if(pose===0&&m.aiming&&!m.relocating)m.highUntil=now+1.12;
 // Feet stay planted for the first part of a rise. The longer ready time
 // also gates shooting, independent of how quickly the aim settles.
 m.riseUntil=pose===0?now+(m.pose===2?.28:.16):0;
 m.pose=pose;
 m.poseReady=now+(pose===2?.58:.38);
 m.nextLow=now+1.35
}
export function fits(P,m,q){
 const a=Math.atan2(q.x-m.x,q.z-m.z),x=Math.sin(a),z=Math.cos(a);
 const X=m.x-1.06*x,Z=m.z-1.06*z;
 return P.segment(X,Z,m.x+.92*x,m.z+.92*z,.32)&&
  Math.abs(P.height(X,Z)-P.height(m.x+.92*x,m.z+.92*z))<.27
}
// Return a clear pose or -1. Keep a raised pose briefly after changing target.
export function firingPose(P,s,m,q,now,clear){
 if(m.cover?.arrived&&clear(P,s,m,q,1.33))return 0;
 if(m.pose===0&&m.highUntil>now&&clear(P,s,m,q,1.33))return 0;
 const prone=!m.cover&&!(m.uprightUntil>now)&&((m.id*7)%5<3||m.pose===2)&&
    (m.pose===2||!(m.nextLow>now))&&fits(P,m,q);
 if(prone&&clear(P,s,m,q,.41))return 2;
 if(clear(P,s,m,q,1.01))return 1;
 return clear(P,s,m,q,1.33)?0:-1
}
const group=m=>(m.j^(m.j>>1))&1;
export function coordinate(s,u,now){
 if(!s.battle||!u.path.length||u.mode!=='push'||u.stance!=='assault'||u.safe||u.aa||u.jobSite||
    u.infil||u.people<4||u.sup>=55||u.waitLine>now||!(u.engage>=0||u.brakeUntil>now||u.contactAt>now)){
  u.bound=null;return
 }
 let team=u.bound;
 if(team?.go&&team.until>now&&team.people===u.people&&team.review>now)return;
 if(team&&team.people!==u.people){
  // A casualty can remove the only ready member of the supporting half.
  // Keep the current turn, but require a living replacement before release.
  team.go=false;team.people=u.people
 }
 let mask=0,ready=0;
 for(const m of u.men)if(m.hp&&!m.avoid){
  mask|=1<<group(m);
  if(m.aiming&&!m.relocating&&!m.crawling&&m.speed<.4&&!(m.poseReady>now))ready|=1<<group(m)
 }
 if(mask!==3){u.bound=null;return}
 if(!team||team.until<=now){
  const lead=team?1-team.lead:ready===1?1:ready===2?0:u.i%2;
  team=u.bound={lead,people:u.people,start:now,until:now+3.9+(u.i%4)*.24,go:false}
 }
 // An unready group cannot release its partner simply because time elapsed.
 team.go=!!(ready&(1<<(1-team.lead)));
 team.review=now+.28;
 if(team.go)team.released??=now
}
export function assignment(u,m,now){
 const b=u.bound;
 if(!b||m.avoid||m.shiftUntil>now)return 0;
 if(group(m)!==b.lead)return 1;
 // Finish a committed stride even if the last supporting member has to
 // move. The remaining actors wait for living support before setting off.
 if(m.boundStart===b.start&&m.step)return 2;
 if(!b.go)return 0;
 const delay=m.j<2?0:.12+mix(m.id*53+Math.floor(b.start*20))*1.18;
 return now>=(b.released??b.start)+delay?2:0
}

// Ignore tiny, already reached path samples when choosing a short step,
// but do not cut through a wall or shortcut a turn on a real route.
function nextAnchor(P,u){
 let point=u.path[0],dx=point[0]-u.x,dz=point[1]-u.z;
 for(let i=1;i<Math.min(5,u.path.length)&&dx*dx+dz*dz<6.5**2;i++){
  const p=u.path[i],x=p[0]-u.x,z=p[1]-u.z;
  const a=dx*dx+dz*dz,b=x*x+z*z;
  if(a>1&&(dx*x+dz*z<.74*Math.sqrt(a*b)||b<a))break;
  const k=Math.min(1,8/Math.sqrt(b||1));
  if(!P.segment(u.x,u.z,u.x+x*k,u.z+z*k,.32))break;
  point=p;dx=x;dz=z
 }
 return point
}
function available(u,m,x,z){
 for(const p of u.men)if(p!==m&&p.hp){
  const q=p.boundStart===m.boundStart&&p.step||p.reposition||p.cover||p;
  if((q.x-x)**2+(q.z-z)**2<1.72**2)return false
 }
 return true
}
export function progress(P,u,m,e,now){
 const b=u.bound;
 if(!b||!u.path.length||m.cover||m.avoid||m.shiftUntil>now)return false;
 if(m.boundStart!==b.start){
  m.boundStart=b.start;m.step=null;
  const [x,z]=nextAnchor(P,u),heading=Math.atan2(x-u.x,z-u.z);
  const dx=Math.sin(heading),dz=Math.cos(heading);
  const forward=(m.x-u.x)*dx+(m.z-u.z)*dz;
  const length=Math.min(4.2+m.id%4*.56,9-forward,Math.hypot(x-u.x,z-u.z)-forward);
  if(length<1.4)return false;
  const offset=.23+mix(m.id*7+b.lead)*.66;
  for(const n of [0,1,-1,2,-2]){
   const side=(n*1.7+offset)*(m.side<0?-1:1);
   const X=m.x+dx*length+dz*side,Z=m.z+dz*length-dx*side;
   if((X-e.x)**2+(Z-e.z)**2<23**2||(X-u.x)**2+(Z-u.z)**2>17**2)continue;
   if(available(u,m,X,Z)&&P.segment(m.x,m.z,X,Z,.32)){m.step={x:X,z:Z};m.stuck=0;break}
  }
 }
 const p=m.step;
 if(!p||m.stuck>1.1||(m.x-p.x)**2+(m.z-p.z)**2<.6**2){m.step=null;return false}
 if(!P.segment(m.x,m.z,p.x,p.z,.32)){m.step=null;return false}
 m.tx=p.x;m.tz=p.z;m.track=false;m.role=2;m.lookUntil=now;
 return true
}
