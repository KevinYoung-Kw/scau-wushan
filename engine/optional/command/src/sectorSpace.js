// SPDX-License-Identifier: MIT
import {available,claiming,delegated,distance,rebalance,resetDuty} from './sectorCommand.js';
import {admissionLimit} from './forceLedger.js';
import {routeRecord} from './routeTransaction.js';
import {postRoom,footCost} from './footTraffic.js';
import {limits} from './breakthrough.js';
import {openObjective} from './openField.js';
import {fieldOrder,fieldDemand,fieldPost,fieldCover,noteFieldPost} from './fieldPosts.js';
// Limits apply only to breakthrough. The rest of the roster remains available
// for later waves; slot IDs, squad composition and replacements do not change.
export function canEnter(s,u){
 if(!s.battle)return true;
 // Defensive reinforcements use a cumulative personnel allocation. Unused
 // places carry forward. A sector change never removes deployed units.
 if(u.t&&s.battle.defence&&s.battle.arrived[1]+u.cap>admissionLimit(s,1))return false;
 if(u.k!==2)return true;
 let count=0,n=0,exiting=0;
 // Most of the western assembly area shares one narrow exit. Reserve room
 // for people actually passing through it. Units that have already cleared
 // the gate, are guarding or have been stopped by the player do not count.
 const west=!u.t&&s.battle.phase===0;
 for(const v of s.u)if(v!==u&&v.t===u.t&&v.k===2&&!v.dead&&!v.out){
  count++;n+=v.people;
  if(west&&v.x< -1342&&v.engage<0&&(v.pending||v.path?.length||v.entryAt>s.time-3))exiting+=v.people
 }
 if(west&&exiting>=(s.rules.pace==='realism'?146:86))return false;
 const max=s.rules.pace==='realism'?(u.t?29+Math.min(2,s.battle.phase):39):u.t?18:21;
 return count<max+6&&n<max*(s.rules.pace==='realism'?15:10)
}
export const mix=n=>{n=Math.imul(n^(n>>>16),0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);return ((n^(n>>>16))>>>0)/4294967296};
// A narrow objective with only two clear ways in cannot hold six full
// squads abreast. Cap simultaneous posts on both sides. The other squads
// remain in the rotation and can take over a vacant position.
export function frontCapacity(s,t,z){
 const limit=t?3:s.rules.pace==='realism'?6:4;
 const room=s.battle?.approaches?.[z?.i];
 return room<6?Math.min(4,limit):limit
}
// Capacity limits the peak during a contest. On a quiet owned objective
// keep a pair in the circle and distribute the rest among outer posts.
// The same sight, control bar and hysteresis apply to both commanders.
function demand(s,t,z,n){
 if(openObjective(s,z))return Math.min(n,fieldDemand(s,t,z));
 return z.team===t&&Number.isFinite(z.bar)&&fieldDemand(s,t,z)===1?Math.min(2,n):n
}
function takenSeats(s,t,zone,exclude){
 const used=new Set();
 for(const v of s.u){
  if(v.t!==t||v.dead||v.out||v.k!==2||exclude.has(v))continue;
  const task=s.tasks[v.i];if(task?.forZone===zone&&task.seat!=null)used.add(task.seat)
 }
 return used
}
// Position is distinct from seniority. A replacement inherits the order
// but competes for a fresh, unoccupied seat on the current objective.
export function seatFor(s,u,a,used){
 if(a.duty&&a.forZone===a.zone&&(a.life??0)===(u.cycles||0))return;
 used??=takenSeats(s,u.t,a.zone,new Set([u]));
 const z=s.zones[a.zone],n=frontCapacity(s,u.t,z);
 let i=z&&distance(u,z)>1200?n+12:0;
 if(!i&&z&&a.autoSector&&delegated(s,u)){
  let filled=0;
  for(const seat of used)if(seat<n)filled++;
  if(filled>=demand(s,u.t,z,n))i=n
 }
 while(used.has(i))i++;
 used.add(i);
 resetDuty(a);
 a.seat=i;a.forZone=a.zone;a.life=u.cycles||0;a.since=s.time;
 a.duty=i<n?'入点':i<n+6?'侧翼':i<n+12?'支援':'接替';
 if(!a.reason||a.reason==='梯队待命'||a.reason==='补员归建'||a.reason==='两翼分流')
  a.reason=i<n?'就近入点':i<n+6?'分侧接应':i<n+12?'分散支援':'梯队待命'
}

// A marker may have crossed a junction while most of its actual members
// are still following a bend. One straggler alone must not hold up a squad.
function memberDistance(u,z){
 if(!u.men?.length)return distance(u,z);
 const d=[];
 for(const m of u.men)if(m.hp)d.push((m.x-z.x)**2+(m.z-z.z)**2);
 if(!d.length)return distance(u,z);
 d.sort((a,b)=>a-b);
 return Math.sqrt(d[d.length>>1])
}

// Rank a newly assigned group before the first route job can claim its
// seats. Merely being the lowest roster index confers no priority.
export function initialSeats(s,units,z){
 const fresh=[];
 for(const u of units){
  const a=s.tasks[u.i];
  if(a.duty&&a.forZone===a.zone&&(a.life??0)===(u.cycles||0))continue;
  const depleted=u.people<=Math.max(3,Math.floor(u.cap*.35));
  const rank=memberDistance(u,z)+(u.cap-u.people)*4+(u.sup||0)*.45+
   (depleted?108:0)-(claiming(s,u,z)?170:0)+(delegated(s,u)?0:240);
  fresh.push({u,rank})
 }
 if(!fresh.length)return;
 fresh.sort((a,b)=>a.rank-b.rank||a.u.i-b.u.i);
 // A cross-sector order may release the whole column at once. Scan the
 // roster once per side and reserve each new seat as it is handed out.
 const incoming=new Set(fresh.map(q=>q.u)),seats=[];
 for(const {u} of fresh){
  seats[u.t]??=takenSeats(s,u.t,z.i,incoming);
  seatFor(s,u,s.tasks[u.i],seats[u.t])
 }
}

// A bridge or passage is a poor waiting area. Sample the friendly approach
// until there is room for multiple distinct posts. A unit already well
// inside the passage must be able to clear it without marching back into
// teammates coming the other way.
function stagingDepth(P,z,side){
 if(!P.segment||postRoom(P,z.x,z.z)>=6)return 0;
 for(let d=42;d<=162;d+=30){
  let width=0;
  for(let i=-2;i<=2;i++){
   const x=z.x+side*d,y=z.z+i*22;
   if(P.clear(x,y,.4)&&postRoom(P,x,y)>=6&&++width>=3)return d
  }
 }
 return 174
}

export function destination(P,s,u,a,z,r){
 seatFor(s,u,a);
 const side=u.t?1:-1,seed=173*u.i+31*a.zone+113*(a.retries||0)+457*(a.alternate||0);
 const [l,t,h,b]=limits(u.t,s.battle.phase);
 const entry=a.duty==='入点',wing=a.duty==='侧翼',reserve=a.duty==='接替';
 delete a.relayPost;delete a.directPost;
 if(fieldOrder(s,u,a,z)){
  const p=fieldPost(P,s,u,a,z,r);
  if(p){noteFieldPost(a,p);return p.point}
 }
 const count=frontCapacity(s,u.t,z),relay=wing&&a.seat>=count&&a.seat<count+2;
 // A visually close point can belong to a parallel path separated by
 // railings, or to the ground below a bridge. Give the entry group and
 // just two follow-on squads posts on a continuous walkable surface.
 if((entry||relay)&&P.segment&&postRoom(P,z.x,z.z)<6&&!(a.retries>=4)){
  const along=relay?54+32*(a.seat-count):(2*a.seat/(count-1)-1)*(s.rules.radius-6);
  // A retry must test a new part of the passage, even when the only
  // walkable strip is one cell wide. Keep the original seat order.
  const trial=((a.alternate||0)+(a.retries||0))%5;
  const shift=[0,-4,4,-2,2][trial]*(along>0?1:-1);
  const offsets=[2,1,0,-1,3,-2,4,-4,7,-7];
  for(let j=0;j<offsets.length;j++){
   const off=offsets[(j+2*trial)%offsets.length];
   const x=Math.round(z.x+side*(along+shift)),y=z.z+off;
   if(entry&&(x-z.x)**2+off**2>(s.rules.radius-2)**2)continue;
   if(x<l||x>h||y<t||y>b||!P.clear(x,y,r)||!P.segment(x,y,z.x,z.z,r))continue;
   if(P.connected&&!P.connected(u.x,u.z,x,y,r))continue;
   if(entry&&P.hit(x,P.height(x,y)+1.7,y,z.x,P.height(z.x,z.z)+1.7,z.z,s.damage))continue;
   a.directPost=true;
   if(relay){a.relayPost=true;a.reason='前队接应'}
   return [x,y]
  }
 }
 const depth=entry?0:stagingDepth(P,z,side),past=depth&&
   side*(u.x-z.x)<depth-18&&distance(u,z)<Math.max(90,depth)&&postRoom(P,u.x,u.z)<6;
 let best=-Infinity,result=null;
 const occupied=[];
 for(const v of s.u)if(v!==u&&!v.dead&&v.t===u.t){
  const p=s.tasks[v.i]?.post;
  occupied.push(p?[p.x,p.z]:v.path.at(-1)||[v.x,v.z])
 }
 // At a narrow crossing, a good post in plan view can sit across a rail.
 // Keep the ordinary candidates. Also check a few places on the current
 // approach that have both a clear connection and room for this file.
 const nearby=depth&&!relay&&a.autoSector&&delegated(s,u)&&distance(u,z)<depth+150&&!past;
 const traffic=nearby?footCost(s,u,P):null;
 // A change to reserve duty can catch the last ranks in a single-file
 // passage. Try a few clear posts along the current heading as well,
 // so the outgoing file can finish passing instead of reversing into
 // its relief. They obey the same bounds, spacing and occupancy checks.
 const onward=nearby&&reserve&&u.inFile&&Number.isFinite(u.yaw);
 for(let j=0;j<(onward?72:nearby?60:depth?36:28);j++){
  const k=seed+j*13,rx=mix(k),rz=mix(k+1);
  let x,y;
  if(entry){
   x=z.x+side*(rx*47-21);y=z.z+(rz-.5)*(j%3===0?15:50);
  }else if(j>=36){
   const ang=rx*Math.PI*2,d=16+rz*48;
   if(j>=60){
    const dx=Math.sin(u.yaw),dy=Math.cos(u.yaw),along=(1+j%4)*15,cross=[0,-4,4][(j-60)>>2];
    x=u.x+dx*along+dy*cross;y=u.z+dy*along-dx*cross
   }else{x=u.x+Math.cos(ang)*d;y=u.z+Math.sin(ang)*d}
   if(side*(x-z.x)<depth-8||side*(x-z.x)>depth+130||Math.abs(y-z.z)>119)continue;
   if(wing&&(y-z.z)*(a.seat%2?1:-1)<15)continue;
  }else if(depth){
   const offset=reserve?64:wing?0:30;
   x=z.x+side*(past?-(32+rx*48):depth+offset+rx*45);
   y=z.z+(wing?(a.seat%2?1:-1)*(22+rz*65):(rz-.5)*(reserve?232:178))
  }else if(wing){
   x=z.x+side*(rx*48-5);y=z.z+(a.seat%2?1:-1)*(34+34*rz)
  }else{
   x=z.x+side*((reserve?87:44)+rx*(reserve?65:40));y=z.z+(rz-.5)*(reserve?193:139)
  }
  x=Math.round(x);y=Math.round(y);
  const gapToZone=(x-z.x)**2+(y-z.z)**2;
  if(entry?gapToZone>(s.rules.radius-4)**2:gapToZone<(s.rules.radius+1)**2)continue;
  if(x<l||x>h||y<t||y>b||!P.clear(x,y,r)||P.connected&&!P.connected(u.x,u.z,x,y,r))continue;
  if(entry&&P.hit(x,P.height(x,y)+1.7,y,z.x,P.height(z.x,z.z)+1.7,z.z,s.damage))continue;
  let gap=32**2;
  for(const [px,pz] of occupied)gap=Math.min(gap,(x-px)**2+(y-pz)**2);
  const edge=!P.clear(x,y,1.95),score=Math.sqrt(gap)+(edge?6:0)-Math.hypot(x-u.x,y-u.z)*.052;
  if(score<=best)continue;
  const room=entry||!P.segment?6:postRoom(P,x,y);
  const direct=nearby&&P.segment(u.x,u.z,x,y,.4);
  if(j>=36&&(!direct||room<6||gap<13**2))continue;
  const busy=reserve&&a.autoSector&&delegated(s,u)&&P.segment&&approachLoad(P,s,u,x,y,true);
  const cost=score-Math.max(0,6-room)*5-(nearby&&!direct?30:0)-(traffic?traffic(x,y):0)-(busy?36:0);
  if(cost>best){best=cost;result=[x,y]}
  if(edge&&gap>23**2&&room>=6&&!nearby&&!busy)break
 }
 return result
}

// Compare the whole remaining route as well as straight-line distance.
// Progress along a detour counts, simply ordering a new route does not.
function progress(s,u,z){
 const a=s.tasks[u.i],d=memberDistance(u,z),inside=claiming(s,u,z),now=s.time;
 let x=u.x,y=u.z,route=0;
 for(const [X,Y] of u.path){route+=Math.hypot(x-X,y-Y);x=X;y=Y}
 if(a.lastDistance==null||d<a.lastDistance-3||inside){
  a.lastDistance=d;a.progressAt=now
 }
 if(route&&a.post){
  // A different crossing can start by taking this group farther from
  // the objective. Measure progress along the authorised alternative,
  // without credit for replacing the route or just moving the marker.
  const change=routeRecord(u)?.change;
  if(change?.reason==='foot-crossing'&&a.lastRoute?.via!==change.at){
   a.lastRoute={post:a.post,left:route,via:change.at}
  }
  if(a.lastRoute?.post===a.post&&route<a.lastRoute.left-4){
   if(d<distance(u,z)+28)a.progressAt=now;
   a.lastRoute.left=route
  }else if(a.lastRoute?.post!==a.post)a.lastRoute={post:a.post,left:route}
 }
 const age=now-(a.progressAt??now),weak=u.people<=Math.max(3,Math.floor(u.cap*.35));
 const moving=available(s,u),jam=!inside&&(age>=(moving?24:40)||a.retries>=3);
 const frozen=!delegated(s,u)||u.pending||a.handoff!=null||a.rotateAt>now||
   a.next>now&&!u.path.length&&!a.post&&!a.retries;
 const merit=d+Math.min(100,Math.max(0,route-d)*.4)+(u.cap-u.people)*4+(u.sup||0)*.45+(u.routeFailed?95:0)
   -Math.min(28,(now-(a.since??now))*.16);
 // Someone entering a single-file passage cannot exchange places with a
 // fresh squad on the opposite bank. Leave its route intact while advancing.
 const entering=s.battle?.approaches?.[z.i]<=3&&d<152&&moving&&!jam&&u.path.length>0;
 // Avoid swapping a moving file back through a bottleneck while it is
 // making progress. After a genuine stall the ordinary rotation resumes.
 const crossing=a.autoSector&&s.battle?.approaches?.[z.i]<=3&&d<330&&u.flowing&&u.path.length>0&&age<35;
 return {u,a,d,inside,age,weak,jam,merit,frozen,moving,entering,crossing}
}
function place(s,q,seat,duty,reason,cancel){
 const {u,a}=q;
 cancel(s,u);u.path=[];u.v=0;u.wait=0;
 Object.assign(a,{seat,duty,reason,since:s.time,next:0,retries:0,
  rotateAt:s.time+(duty==='入点'?25:42),alternate:((a.alternate||0)+1)%11});
 delete a.post;delete a.arrivedAt;delete a.relayPost;delete a.directPost;delete a.lastDistance;delete a.lastRoute;delete a.progressAt;
 delete a.openPost;delete a.fieldKey;delete a.fieldSite;delete a.coverDue;
 q.frozen=true
}
function swap(s,from,to,reason,cancel){
 const {seat,duty}=from.a;
 place(s,from,to.a.seat,to.a.duty,from.weak?'减员轮休':from.jam?'调整位置':'就近换班',cancel);
 place(s,to,seat,duty,reason,cancel)
}

function reliefPriority(lead,other,rows,z){
 const dx=other.u.x-z.x,dy=other.u.z-z.z,d=Math.hypot(dx,dy);
 // Test the last stretch of this particular approach. A relieved squad
 // must not turn through a column of its own arriving team. Only friendly
 // positions and the objective centre enter this estimate.
 let waiting=0;
 for(const q of rows){
  if(q===other||q===lead||q.d>d+6||q.d<25)continue;
  const x=q.u.x-z.x,y=q.u.z-z.z;
  if(dx*x+dy*y>0&&Math.abs(x*dy-y*dx)<d*16)waiting+=q.u.people;
  if(waiting>22)return
 }
 return 320+(other.u.people-lead.u.people)*5+(lead.d-other.d)-waiting*4
}

// Score actual *pairs*. A far-away squad with no suitable replacement
// should never block another unit that could hand over immediately.
function exchange(lead,other,rows,z,press){
 if(lead.frozen||other.frozen||other.weak||
   !other.moving||other.u.routeFailed||other.u.sup>65)return;
 const delta=lead.d-other.d,gain=other.u.people-lead.u.people;
 // A lone member cannot reserve a full entry seat indefinitely. Keep
 // the objective and offer the assignment to a ready squad nearby.
 if(press&&lead.a.autoSector&&other.a.autoSector&&lead.weak&&lead.u.people<=3&&
    lead.d<58&&other.d<130&&gain>=6&&!other.crossing&&
    (lead.inside||lead.age>=14||lead.u.people<=2)){
  const value=reliefPriority(lead,other,rows,z);
  if(value!=null)return {value,reason:'接防补位'};
  return
 }
 if(lead.inside||lead.entering||other.crossing||lead.d<45&&!lead.jam&&lead.u.path.length)return;
 if(lead.weak&&gain>=3&&delta>=-(lead.jam||lead.u.people<=3?230:115))
  return {value:185+gain*5+Math.max(-125,delta),reason:'接替减员班'};
 if(lead.jam&&delta>=-(lead.age>=50?185:80)&&(!other.jam||!other.u.path.length||delta>=35))
  return {value:112+Math.min(65,lead.age*.55)+Math.max(-105,delta),reason:'前队受阻'};
 if(!lead.moving||delta<48||other.merit+25>=lead.merit)return;
 return {value:delta,reason:'就近补位'}
}
// Free excess posts from the outside in. A unit that is the only actual
// contributor stays, even if another squad marker is nearer the centre.
function drawBack(s,rows,n,excess,cancel){
 const used=new Set(rows.map(q=>q.a.seat));
 const front=rows.filter(q=>q.a.duty==='入点');
 let holding=front.filter(q=>q.inside).length,changed=0;
 const priority=q=>q.inside?10000+(q.u.occupying||1)*50:-q.d;
 front.sort((a,b)=>priority(a)-priority(b)||a.u.i-b.u.i);
 let seat=n;
 for(const q of front){
  if(q.frozen||!q.moving||q.entering||q.inside&&holding<=1)continue;
  while(used.has(seat))seat++;
  const duty=seat<n+6?'侧翼':seat<n+12?'支援':'接替';
  place(s,q,seat++,duty,'外围待命',cancel);
  // The last few squads may be the only reserves left. Keep the short
  // observation window, rather than locking them out for a full rotation.
  q.a.rotateAt=s.time+12;changed++;
  if(q.inside)holding--;
  if(--excess===0)break
 }
 return changed
}

// Reconsider one stationary outer post per review. A newly built shelter
// can be used without recalling every unit still making its approach.
function refreshPost(P,s,t,z,rows,cancel){
 if(!P?.hit||!P.height)return;
 const cover=fieldCover(s,t,z);
 const candidates=rows.filter(q=>{
  const {u,a}=q;
  if(q.frozen||!q.moving||q.inside||u.path.length||a.duty==='入点'||!a.post||a.coverDue>s.time)return false;
  if(a.openPost&&a.fieldKey===cover.key)return false;
  if(a.fieldSite!=null&&cover.list.some(b=>b.id===a.fieldSite))return false;
  return true
 }).sort((a,b)=>a.d-b.d||a.u.i-b.u.i);
 const q=candidates[0];if(!q)return;
 const {a,u}=q,p=fieldPost(P,s,u,a,z,.4,cover);
 a.coverDue=s.time+36;
 if(!p||p.kind==='space'||Math.hypot(u.x-p.point[0],u.z-p.point[1])>105){
  noteFieldPost(a,{kind:'space',key:cover.key});return
 }
 const [x,y]=p.point,dist=Math.hypot(u.x-x,u.z-y);
 if(dist<6){noteFieldPost(a,p);return}
 place(s,q,a.seat,a.duty,'外围分散',cancel);
 a.rotateAt=s.time+12;
 noteFieldPost(a,p);
 a.post={zone:z.i,x,z:y}
}

// Do not park a reserve on the shared approach to a busy passage.
// Read only this side's current orders. A stopped file still owns a path.
function approachLoad(P,s,u,x,z,settled=false){
 let files=0,near=0,channel=false;
 for(const v of s.u){
  if(v===u||v.t!==u.t||v.dead||v.out||v.hidden||!v.men||v.infil||v.jobSite||!v.path?.length||
     v.march15||v.paused15||
     (v.x-x)**2+(v.z-z)**2>(settled?68:46)**2)continue;
  const end=v.path.at(-1);
  if((end[0]-x)**2+(end[1]-z)**2<16**2)continue;
  let X=v.x,Z=v.z,left=settled?56:36;
  for(const [a,b] of v.path){
   const dx=a-X,dz=b-Z,L=Math.hypot(dx,dz)||.001;
   const t=Math.max(0,Math.min(1,left/L,((x-X)*dx+(z-Z)*dz)/(L*L)));
   const px=X+t*dx,pz=Z+t*dz;
   if((x-px)**2+(z-pz)**2<11**2&&P.segment(x,z,px,pz,.32)){
    files++;channel||=v.corridor16||v.inFile||v.flowing;
    for(const m of v.men)if(m.hp&&(x-m.x)**2+(z-m.z)**2<16**2)near++;
    break
   }
   left-=L;if(left<=0)break;
   X=a;Z=b
  }
 }
 return files>=2&&(near>=8||settled&&channel)
}
function clearReserve(P,s,z,q){
 const {u,a}=q,post=a.post;
 const settled=!u.path.length&&u.mode==='hold';
 const opposite=u.counter16&&u.path.length&&u.mode==='push';
 if(q.inside||q.d>300||!post||post.zone!==z.i||!a.autoSector||!u.men?.length||
    u.hidden||u.serial15||u.march15||u.paused15||
    s.time-(a.since??s.time)<45||
    u.men.some(m=>m.hp&&(m.aiming||m.cover||m.avoid||m.threat||m.work))||
    !opposite&&(!settled&&(!u.path.length||u.mode!=='push'||u.inFile)||distance(u,post)>42||
     !approachLoad(P,s,u,post.x,post.z,settled)))return;
 const [l,t,h,b]=limits(u.t,s.battle.phase);
 const taken=[];
 for(const v of s.u)if(v!==u&&v.t===u.t&&!v.dead&&!v.out&&!v.hidden){
  const old=s.tasks[v.i]?.post;
  const pt=old?[old.x,old.z]:v.path?.at(-1)||[v.x,v.z];
  taken.push(pt,[v.x,v.z])
 }
 let high=-Infinity,result;
 const sectors=settled||opposite?24:12;
 const bends=[];
 if(settled||opposite)for(let k=0;k<16;k++){
  const a=k*Math.PI/8,x=u.x+12*Math.cos(a),y=u.z+12*Math.sin(a);
  if(P.segment(u.x,u.z,x,y,.4))bends.push([x,y])
 }
 for(const radius of settled||opposite?[17,25,33,41,49]:[17,25,33])for(let j=0;j<sectors;j++){
  const angle=2*j*Math.PI/sectors;
  const x=Math.round(u.x+radius*Math.cos(angle)),y=Math.round(u.z+radius*Math.sin(angle));
  if(opposite&&(x-u.x)*Math.sin(u.yaw)+(y-u.z)*Math.cos(u.yaw)>radius*.45)continue;
  if(x<l||x>h||y<t||y>b||(x-z.x)*(u.x-z.x)<=0||
     (x-z.x)**2+(y-z.z)**2<(s.rules.radius+12)**2||
     Math.hypot(x-z.x,y-z.z)>q.d+32||(x-post.x)**2+(y-post.z)**2<15**2||
     !P.clear(x,y,.4))continue;
  let gap=25**2;
  for(const [X,Y] of taken)gap=Math.min(gap,(x-X)**2+(y-Y)**2);
  if(gap<14**2||P.connected&&!P.connected(u.x,u.z,x,y,.4))continue;
  const room=postRoom(P,x,y);
  if(room<6)continue;
  const direct=P.segment(u.x,u.z,x,y,.4);
  if(!direct&&!bends.some(([bx,by])=>Math.hypot(x-bx,y-by)<radius&&P.segment(bx,by,x,y,.4)))continue;
  const score=Math.sqrt(gap)+room-.22*radius-(direct?0:3);
  if(score>high&&!approachLoad(P,s,u,x,y,true)){result=[x,y];high=score}
 }
 return result
}

function rotateRow(s,t,z,units,cancel,P){
 const n=frontCapacity(s,t,z),rows=units.map(u=>progress(s,u,z));
 const front=rows.filter(q=>q.a.duty==='入点');
 const open=openObjective(s,z);
 const wanted=demand(s,t,z,n);
 if(open||wanted<n){
  for(const q of rows)if(!q.a.autoSector||!delegated(s,q.u))q.frozen=true;
  if(front.length>wanted){
   if(!drawBack(s,rows,n,Math.min(2,front.length-wanted),cancel)&&open)
    refreshPost(P,s,t,z,rows,cancel);
   return
  }
 }
 const used=new Set(front.map(q=>q.a.seat));
 const waiting=rows.filter(q=>q.a.duty!=='入点'&&q.moving&&!q.frozen)
   .sort((a,b)=>a.merit-b.merit||a.u.i-b.u.i);
 // Bounded reassignments prevent route-queue spikes, even after a cohort
 // is lost. Fill actual vacancies before considering a position exchange.
 let budget=2;
 for(let i=0;i<n&&budget&&used.size<wanted;i++){
  if(used.has(i))continue;
  const v=waiting.find(q=>!q.frozen&&!q.weak&&!q.u.routeFailed)||
   waiting.find(q=>!q.frozen&&q.u.people>=3)||waiting.find(q=>!q.frozen);
  if(!v)break;
  place(s,v,i,'入点',open&&z.contest?'争夺增援':'补上空位',cancel);used.add(i);budget--
 }
 const pairs=[];
 for(const lead of front)for(const other of waiting){
  const pick=exchange(lead,other,rows,z,z.team!==t&&s.battle.approaches?.[z.i]>=6);
  if(pick)pairs.push({...pick,lead,other})
 }
 pairs.sort((a,b)=>b.value-a.value||a.lead.u.i-b.lead.u.i||a.other.u.i-b.other.u.i);
 for(const {lead,other,reason} of pairs){
  if(!budget)break;
  if(lead.frozen||other.frozen)continue;
  swap(s,lead,other,reason,cancel);budget--
 }
 if(!budget)return;
 // Advance ready reserves to a vacant or ineffective outer position. No
 // moving screen is exchanged purely because another group has been idle.
 const screen=rows.filter(q=>q.a.duty==='侧翼'||q.a.duty==='支援');
 const reserves=waiting.filter(q=>!q.frozen&&q.a.duty==='接替'&&!q.weak&&!q.u.routeFailed);
 if(P?.segment&&P.clear)for(const q of reserves){
  const p=clearReserve(P,s,z,q);if(!p)continue;
  place(s,q,q.a.seat,q.a.duty,'避让通道',cancel);
  q.a.post={zone:z.i,x:p[0],z:p[1]};return
 }
 // A settled reserve can occupy the only path out. If a guard has tried
 // to make space but found no personal step, move at most one reserve
 // to a directly reachable post on this bank. Keep its seat and duty.
 if(s.battle.approaches?.[z.i]<=3&&P?.segment&&P.clear)for(const q of reserves){
  const {u,a}=q;
  if(q.inside||q.d>330||!a.autoSector||!a.post||u.path.length||u.mode!=='hold'||s.time-a.since<45||
     !u.men?.some(m=>m.hp&&m.post?.arrived&&m.post.until<s.time-12&&m.yieldAfter>s.time&&
      !m.cover&&!m.aiming&&!m.avoid&&postRoom(P,m.x,m.z)<=4))continue;
  const p=destination(P,s,u,{...a,alternate:(a.alternate||0)+1},z,.4);
  if(!p||(p[0]-z.x)*(u.x-z.x)<=0||!P.segment(u.x,u.z,...p,.4))continue;
  const d=Math.hypot(p[0]-u.x,p[1]-u.z);
  if(d<15||d>58||postRoom(P,...p)<6)continue;
  place(s,q,a.seat,a.duty,'避让通道',cancel);
  a.post={zone:z.i,x:p[0],z:p[1]};return
 }
 const seat=new Set(screen.map(q=>q.a.seat));
 for(let i=n;i<n+12&&reserves.length;i++)if(!seat.has(i)){
  place(s,reserves[0],i,i<n+6?'侧翼':'支援','接应补位',cancel);return
 }
 for(const q of screen){
  if(q.frozen||q.inside||!q.moving||q.crossing&&!q.weak)continue;
  // Swapping neighboring files while both are taking a distant approach
  // can send them back through a junction. Allow a second progress
  // window, unless relief is urgent or the route has failed.
  const queued=q.a.autoSector&&q.u.flowing&&(q.d>330||q.u.corridor16)&&q.age<48&&!q.u.routeFailed&&!(q.a.retries>=3);
  const v=reserves.find(r=>q.weak&&r.d<q.d+72||r.d+95<q.d&&q.age>=18||
    q.jam&&q.u.path.length&&r.d<q.d+30&&!(queued&&r.a.autoSector&&r.u.flowing&&
     r.u.path.length&&distance(q.u,r.u)<54));
  if(v){swap(s,q,v,'接应换班',cancel);return}
 }
 // No appropriate hand-off. Try a fresh legal endpoint with a cooldown,
 // without cancelling a local engagement or a route request in progress.
 const blocked=front.find(q=>!q.frozen&&q.jam&&q.moving&&q.age>=32&&(q.u.path.length||q.u.routeFailed));
 if(blocked)place(s,blocked,blocked.a.seat,'入点','改换入口',cancel);
 else if(open)refreshPost(P,s,t,z,rows,cancel)
}

export function relieve(s,t,cancel,P){
 const b=s.battle;if(!b)return;
 b.rotate??=[0,0];if(s.time<b.rotate[t])return;
 b.rotate[t]=s.time+3;
 rebalance(s,t,cancel,P);
 const rows=new Map();
 for(const u of s.u){
  if(u.t!==t||u.k!==2||u.dead||u.out||u.infil||u.jobSite)continue;
  const a=s.tasks[u.i];
  if(a?.sector==null||a.held!=null||s.plans?.[u.i])continue;
  if(!rows.has(a.zone))rows.set(a.zone,[]);
  rows.get(a.zone).push(u)
 }
 for(const [id,units] of rows){
  const z=s.zones[id];if(!z||z.secured)continue;
  initialSeats(s,units,z);
  if(!(z.closed>s.time))rotateRow(s,t,z,units,cancel,P)
 }
}
