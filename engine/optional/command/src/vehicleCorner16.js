// SPDX-License-Identifier: MIT
import {routeRecord,reviseRoute} from './routeTransaction.js';
import {stroke,sweep} from './vehicleTurnout.js';

const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);

// When even a straight reverse hits the wall, try to shift sideways
// by alternately reversing and advancing at opposite steering limits.
// Store only plain data. No point goes live until there is a full exit.
function rock(P,m,clear,damage,r){
 const stop=Math.min(r.path.length+4,36);
 while(r.path.length<stop){
  const back=r.path.length%2===0;
  const side=Math.sign(Math.sin(r.bearing-r.yaw));
  if(!stroke(P,m,clear,damage,r,(back?1:-1)*side*.24,back?-.7:.5))return false;
  const p=r.path.at(-1);
  if(!back||dist(p,r.start)<m.length*.35)continue;
  // Test whether a full forward stroke now leaves room to pivot.
  const lead={start:p,path:[],yaw:r.yaw};
  if(!stroke(P,m,clear,damage,lead,-side*.68,4))continue;
  const q=lead.path[0];
  if(dist(q,r.start)<m.length*.65||dist(p,q)<3.9)continue;
  r.pivot=q;r.yaw=lead.yaw;return true
 }
 return stop<36
}

// A trapped rear corner may leave too little room for the ordinary
// reverse. Turn while backing, then unwind as the front clears the wall.
// Stroke finds the room available. Sweep proves the exact gears, pivots
// and path back to an original waypoint before a single live change.
function releaseCorner(P,a,end,wall,clear,damage){
 const {u,m,history:h,now}=a,start=[u.x,u.z];
 if(wall.trialAfter>now)return false;
 // A departing leader may still cover a distant waypoint. Prove the
 // escape to the original lane, then resume ordinary following there.
 let at=0,left=2*m.length,goal=start;
 for(const next of u.path){
  const span=dist(goal,next);
  if(span>left){
   const t=left/span;
   goal=[goal[0]+t*(next[0]-goal[0]),goal[1]+t*(next[1]-goal[1])];
   if(!P.segment(...goal,...next,m.r))return false;
   break
  }
  goal=next;left-=span;
  if(next===end||left<.02)break;
  if(++at===8)return false
 }
 if(!at||at>u.path.indexOf(end)||dist(start,goal)<m.length)return false;
 const toward=Math.sign(Math.sin(Math.atan2(goal[0]-u.x,goal[1]-u.z)-u.yaw))||1;
 // An updated leg can change the preferred steering side. Check both
 // senses against this pose under the same hull and navigation budget.
 wall.trialAfter=now+8;
 for(const side of [toward,-toward]){
  const q={start,yaw:u.yaw,path:[]};
  if(!stroke(P,m,clear,damage,q,side*.62,-m.r*.4)||
     !stroke(P,m,clear,damage,q,-side,m.length))continue;
  if(dist(start,q.path[1])<m.length*.75)continue;
  let p=start,yaw=u.yaw;
  for(const next of [...q.path,goal]){
   yaw=sweep(P,m,clear,damage,p,next,yaw,.035,.18);
   if(yaw===undefined)break;
   p=next
  }
  if(yaw===undefined)continue;
  if(goal!==u.path[at])q.path.push(goal);
  if(!reviseRoute(u,now,at,q.path,'shunt'))return false;
  h.corner=goal;h.clearBy=now+15;h.cornerNext=now+30;
  u.waitLine=Math.max(u.waitLine||0,h.clearBy);u.v=0;return true
 }
 return false
}

// A gap between walls may fit the centre grid but not the pivoting
// chassis. If ordinary steering has stalled on a long march, reverse to
// a checked pivot and exclude this turn from one bounded local search.
export function avoidCorner(P,nav,a,all,end,hull,damage,overlap){
 const {u,m,history:h,now}=a;
 if(!h)return false;
 const rec=routeRecord(u),retry=rec?.recovery;
 const tight=retry?.failures>=2&&!retry.attempts&&!(retry.retry>now);
 const r=h.tight;
 if(!a.march||!P.route||!P.bounds||u.manualOrder||u.pending||u.engage>=0||
    h.corner&&u.path.includes(h.corner)&&h.clearBy>now){
  if(r)delete h.tight;
  return false
 }
 if(!r&&(h.cornerNext>now||!(u.wait>=(tight?.2:1.1))))return false;
 const origin=[u.x,u.z],stop=u.path.indexOf(end);
 let at=0;
 while(at<Math.min(stop,10)&&dist(origin,u.path[at])<4*m.length)at++;
 let goal=u.path[at],direct=at?dist(origin,goal):0;
 const fail=()=>{delete h.tight;h.cornerNext=now+8;return false};
 const hold=()=>{u.v=0;return true};
 if(r&&(!tight||r.first!==u.path[0]||r.goal!==goal||r.end!==end||r.task!==rec.task||
    r.order!==a.march||r.epoch!==a.epoch||r.changes!==rec.changes||now<r.at||now-r.at>2.5||
    r.start[0]!==u.x||r.start[1]!==u.z||r.angle!==u.yaw))return fail();
 if(!at||direct<m.length*3||direct>m.length*11)return false;
 if(!nav.local(all,true))return r?hold():false;
 const fleet=all.filter(v=>v&&v!==u&&!v.dead&&!v.out&&!v.hidden&&v.k!==2&&v.t===u.t&&
                          Math.hypot(v.x-u.x,v.z-u.z)<direct+m.length*7+10);
 const occupied=()=>fleet.some(v=>Math.hypot(v.x-u.x,v.z-u.z)<m.length*3);
 let left=600;
 const clear=(x,z,y,m,D)=>left-->0&&hull(x,z,y,m,D)&&!fleet.some(v=>
  Math.abs(v.x-x)<9&&Math.abs(v.z-z)<9&&overlap(x,z,y,m,v)>0);
 let pivot,yaw,lateral=false;
 if(r){
  if(occupied())return fail();
  if(!r.pivot)return rock(P,m,clear,damage,r)?hold():fail();
  pivot=r.pivot;yaw=r.yaw;delete h.tight
 }else{
  pivot=[u.x-m.length*.8*Math.sin(u.yaw),u.z-m.length*.8*Math.cos(u.yaw)];
  yaw=sweep(P,m,clear,damage,origin,pivot,u.yaw);
  if(yaw===undefined){
   if(occupied())return fail();
   const wall=retry?.wall;
   if(wall?.observed===now&&wall.epoch===a.epoch&&retry.failures>0&&
      !a.passage&&!a.crossing&&u.contact<0&&u.lock<0&&!u.lostLinkAt&&rec.end===end&&u.path.at(-1)===end&&
      releaseCorner(P,a,end,wall,clear,damage))return true;
   if(tight){
    h.tight={start:origin,angle:u.yaw,yaw:u.yaw,at:now,epoch:a.epoch,goal,first:u.path[0],
     end,order:a.march,task:rec.task,changes:rec.changes,path:[],bearing:Math.atan2(goal[0]-u.x,goal[1]-u.z)};
    return hold()
   }
   // A clear centre line can hide a wall on the turning side. Try the
   // perpendicular grid lane on the open side before repeating the turn.
   // No backwards exit into a following queue, no change to a crossing.
   if(a.passage||a.crossing||!rec||rec.end!==end||!rec.task||rec.zone!==rec.task.zone||
      u.contact>=0||u.lock>=0||u.lostLinkAt||u.path.at(-1)!==end)return fail();
   let j=0;
   while(j<at&&dist(origin,u.path[j])<2*m.length)j++;
   if(!j)return fail();
   const q=u.path[j],bearing=Math.atan2(q[0]-u.x,q[1]-u.z);
   const right=Math.PI*.5,side=Math.sign(Math.sin(bearing-u.yaw));
   const axis=(Math.round(u.yaw/right)-side)*right;
   if(!side||Math.cos(axis-u.yaw)<-.001)return fail();
   pivot=[u.x+m.length*Math.sin(axis),u.z+m.length*Math.cos(axis)];
   yaw=sweep(P,m,clear,damage,origin,pivot,u.yaw);
   if(yaw===undefined)return fail();
   lateral=true;at=j;goal=q;direct=dist(origin,goal)
  }
 }
 const [x0,z0,x1]=P.bounds,w=x1-x0+1;
 const radius=Math.min(m.length*.6,dist(origin,pivot)-.78);
 const blocked={has:i=>(x0+i%w-u.x)**2+(z0+Math.floor(i/w)-u.z)**2<radius*radius};
 const path=P.route(...pivot,...goal,m.r,{blocked,localBudget:4200,localOnly:true});
 if(!path?.length||path.length>14||dist(path.at(-1),goal)>.72)return fail();
 path[path.length-1]=goal;
 const approach=r?[...r.path,pivot]:[pivot];
 let p=origin,d=0;
 for(const q of approach){d+=dist(p,q);p=q}
 for(const q of path){
  d+=dist(p,q);
  if(d>direct+m.length*7)return fail();
  yaw=sweep(P,m,clear,damage,p,q,yaw,.04,.24);
  if(yaw===undefined)return fail();
  p=q
 }
 if(!reviseRoute(u,now,at,[...approach,...path.slice(0,-1)],r?'shunt':lateral?'turn':'back-out'))return fail();
 h.corner=goal;h.clearBy=now+18+Math.min(24,(approach.length-1)*.75);h.cornerNext=now+30;
 u.waitLine=Math.max(u.waitLine||0,h.clearBy);u.v=0;return true
}
