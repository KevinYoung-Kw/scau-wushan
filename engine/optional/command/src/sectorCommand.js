import {frontIds,laneFor} from './breakthrough.js';

// Shared by "全军协同" and the computer seat. Never promote a fixed-point
// order into permission to switch objectives on the same line.
export const distance=(u,z)=>Math.hypot(u.x-z.x,u.z-z.z);
export const delegated=(s,u)=>!u.manualOrder&&!u.safe&&!u.aa&&!u.jobSite&&!u.infil&&
 !u.evading&&!s.plans?.[u.i]&&(!u.stance||u.stance==='assault');
export const available=(s,u)=>delegated(s,u)&&!u.dead&&!u.out&&!u.pending&&
 !(u.engage>=0||u.contact>=0||u.contactAt>s.time||u.brakeUntil>s.time);
export const claiming=(s,u,z)=>u.occupying!=null?u.occupying>0&&u.claimZone===z.i:
 distance(u,z)<s.rules.radius-2;
const weight=u=>u.k===2?(u.people??1)/Math.max(1,u.cap??1):.48;
// An assigned vehicle or a squad whose last path failed cannot replace a
// working infantry section. A group already scoring still counts, even if a
// retry to a different spot failed. Count a long, progressing march in full.
function effective(s,u,z,a,d){
 if(u.k!==2)return 0;
 const w=weight(u);
 if(claiming(s,u,z))return w;
 if(u.routeFailed||w<.25)return 0;
 if(d>120&&s.time-a.progressAt>=40&&!u.pending&&a.handoff==null)return 0;
 return w
}

// Position-dependent data belongs to a single objective and a single life.
export function resetDuty(a){
 delete a.duty;delete a.seat;delete a.life;delete a.forZone;delete a.held;
 delete a.rotateAt;delete a.progressAt;delete a.lastDistance;delete a.lastRoute;
 delete a.post;delete a.arrivedAt;delete a.since;delete a.alternate;
 delete a.relayPost;delete a.directPost;
 delete a.openPost;delete a.fieldKey;delete a.fieldSite;delete a.coverDue;
 a.retries=0
}
export function changeSector(s,u,zone,reason,delay=0,cancel,continueMarch=false){
 const a=s.tasks[u.i];resetDuty(a);
 a.sector=frontIds(s.battle.phase).indexOf(zone);a.zone=zone;
 a.next=s.time+delay;a.reason=reason;delete a.handoff;
 // Keep following a legal route until this group gets its slot. This flag
 // belongs to the current assignment, so a replacement order cancels it.
 if(continueMarch&&!u.dead&&!u.out&&!u.manualOrder&&!u.jobSite&&!u.infil&&
    u.mode==='push'&&u.path.length&&!u.changeLine){
  a.handoff=a.next;
  return
 }
 if(!u.dead){
  if(cancel)cancel(s,u);else u.changeLine=true;
  u.path=[];u.v=0;u.wait=0;u.mode='hold'
 }
}

// Public control bars and our own live strength. The enemy side of the
// calculation stops at the observer's bit in the simulation sight table.
export function laneReport(s,t,exclude){
 return frontIds(s.battle.phase).filter(i=>!s.zones[i].secured).map(i=>{
  const z=s.zones[i],closed=z.closed>s.time;
  let load=0,near=0,seen=0,foot=0,ready=0;
  for(const v of s.u){
   if(v.t!==t){
    if(s.sight?.[t]?.[v.i]===1&&!v.dead&&!v.out&&distance(v,z)<95)seen+=weight(v);
    continue
   }
   if(v.dead||v.out||v.infil||v.jobSite||exclude?.has(v))continue;
   const a=s.tasks[v.i],assigned=a?.sector!=null&&a.zone===i&&a.held==null;
   const d=distance(v,z),w=weight(v);
   if(assigned){
    if(v.k===2){foot++;ready+=effective(s,v,z,a,d)}
    load+=w*(v.routeFailed?.25:d<120?1:d<280?.8:.55)
   }
   if(d<92)near+=w*(claiming(s,v,z)?1:.6)
  }
  const pressure=(z.team===t?0:1.2)+(z.contest?1.25:0)+Math.min(3,seen*.62);
  return {z,load,foot,ready,near,seen,closed,need:pressure+(near<1?1.25:0)-(closed?2:0)}
 })
}
function groupsOf(units){
 const groups=new Map();
 for(const u of units){
  if(!groups.has(u.group))groups.set(u.group,[]);
  groups.get(u.group).push(u)
 }
 return [...groups.values()]
}
// Estimate distance from the actual body of the platoon. Retargeting a
// leading marker across its own column is expensive in a narrow passage.
// The committed column has priority, without changing the number of
// assigned squads or revealing opposing routes.
function scoreApproach(u,z){
 const ahead=distance(u,z);
 if(!u.men||!u.path?.length)return ahead;
 let x=0,y=0,n=0;
 for(const m of u.men)if(m.hp>0){n++;x+=m.x;y+=m.z}
 if(!n)return ahead;
 x/=n;y/=n;
 const dx=u.x-x,dy=u.z-y,span=Math.hypot(dx,dy);
 if(span<8)return ahead;
 const centre=Math.hypot(z.x-x,z.z-y);
 const alignment=((z.x-x)*dx+(z.z-y)*dy)/(Math.max(1,centre)*span);
 return centre+Math.min(76,span*2.4)*(1-alignment)
}
// Keep a platoon together. Give units near one end priority over centrally
// placed formations that could cover either end. Waiting waves have no
// physical position yet and keep their original balanced entry assignments.
export function distribution(s,t,units){
 const lanes=laneReport(s,t,new Set(units)),result=new Map();
 if(!lanes.length)return result;
 const groups=groupsOf(units).map(group=>{
  const live=group.filter(u=>!u.dead&&!u.out),home=laneFor(group[0],s.rules)%lanes.length;
  const mean=z=>live.reduce((n,u)=>n+(s.battle.phase&&s.tasks?.[u.i]?.autoSector?scoreApproach(u,z):distance(u,z)),0)/Math.max(1,live.length);
  const distances=lanes.map(l=>mean(l.z));
  const foot=live.reduce((n,u)=>n+(u.k===2?weight(u):0),0);
  return {group,live,home,distances,foot,priority:Math.abs(distances[0]-(distances[1]??0))}
 });
 groups.sort((a,b)=>b.priority-a.priority||a.group[0].i-b.group[0].i);
 // A whole column may leave a single secured objective. Beyond the capped
 // distance penalty a lone vehicle used to be the only group sent to the
 // other end. Reserve up to nine effective squads per open approach,
 // crediting existing assignments before choosing the least costly groups.
 const field=groups.filter(g=>g.live.length),anchors=new Map();
 if(lanes.length===2&&field.length>1){
  const staffed=lanes.map(l=>l.ready),foot=field.reduce((n,g)=>n+g.foot,0);
  const floor=Math.min(9,(staffed[0]+staffed[1]+foot)*.3);
  const choices=field.filter(g=>g.foot>0);
  while(choices.length){
   const need=lanes.map((l,i)=>l.closed?0:floor-staffed[i]);
   if(Math.max(...need)<.25)break;
   // An indivisible last platoon takes the lower-cost route on a tie.
   if(choices.length===1&&Math.abs(need[0]-need[1])<.25)break;
   const i=+(need[1]>need[0]);
   const cost=g=>g.distances[i]-.55*g.distances[1-i]+(g.home===i?0:28);
   let best=0;
   for(let j=1;j<choices.length;j++)if(cost(choices[j])<cost(choices[best]))best=j;
   const [g]=choices.splice(best,1);
   anchors.set(g.group,i);staffed[i]+=g.foot
  }
  // Vehicle-only orders still cover an empty approach when possible.
  if(!foot)for(let i=0;i<2;i++){
   if(lanes[i].closed||lanes[i].load>=.5)continue;
   const g=field.filter(v=>!anchors.has(v.group)).sort((a,b)=>a.distances[i]-b.distances[i])[0];
   if(g)anchors.set(g.group,i)
  }
 }
 for(const {group,live,home,distances} of groups){
  let idx=anchors.get(group)??home;
  if(live.length&&lanes.length===2&&!anchors.has(group)){
   const cost=k=>distances[k]+Math.min(255,lanes[k].load*38)-lanes[k].need*23+(home===k?0:28);
   idx=+(cost(1)<cost(0))
  }
  for(const u of group)result.set(u,lanes[idx].z.i);
  lanes[idx].load+=live.reduce((n,u)=>n+weight(u),0)
 }
 return result
}

// One reserve group per review window. The old point must retain a screen,
// and an occupied slot cannot be stripped to balance a head-count chart.
export function rebalance(s,t,cancel,P){
 const b=s.battle,now=s.time;
 if(frontIds(b.phase).length!==2||now<(b.moveAt?.[t]||0))return;
 const lanes=laneReport(s,t);
 if(lanes.length===1){
  const lane=lanes[0];
  if(lane.closed||lane.foot>=4&&lane.ready>=2.5)return;
  const guard=s.u.filter(u=>{
   const a=s.tasks[u.i];
   return u.t===t&&a?.held!=null&&a.zone===lane.z.i&&now-(a.since??0)>=30&&available(s,u)
  }).sort((a,b)=>b.people-a.people||distance(a,lane.z)-distance(b,lane.z))[0];
  if(guard){
   changeSector(s,guard,lane.z.i,'留守队补位',0,cancel);
   b.moveAt??=[0,0];b.moveAt[t]=now+15
  }
  return
 }
 if(lanes.length!==2)return;
 const eligible=s.u.filter(u=>{
  const a=s.tasks[u.i];
  return u.t===t&&u.k===2&&a?.autoSector&&a.held==null&&available(s,u)&&
   !(a.rotateAt>now||a.transferAt>now)&&u.people>=Math.min(4,u.cap)&&
   !claiming(s,u,s.zones[a.zone])
 });
 let best=null;
 for(const src of lanes){
  const dst=lanes.find(l=>l!==src);
  if(dst.closed||src.foot<3||src.ready<2)continue;
  const shortage=dst.need-src.need+(src.load-dst.load);
  const depleted=dst.ready<2&&src.ready>=dst.ready+2;
  if(shortage<2.4&&!depleted)continue;
  const reserve=eligible.filter(u=>s.tasks[u.i].zone===src.z.i&&
   (s.tasks[u.i].duty!=='入点'||u.routeFailed||distance(u,src.z)>210));
  for(const group of groupsOf(reserve)){
   if(src.foot-group.length<2)continue;
   const candidates=group.filter(u=>{
    const old=distance(u,src.z),d=distance(u,dst.z);
    if(old<76&&!src.closed)return false;
    if(d>old+Math.min(315,70+35*shortage)&&!depleted&&!u.routeFailed)return false;
    return !P?.connected||P.connected(u.x,u.z,dst.z.x,dst.z.z,.4)
   });
   if(!candidates.length)continue;
   const leaving=candidates.reduce((n,u)=>n+effective(s,u,src.z,s.tasks[u.i],distance(u,src.z)),0);
   if(src.ready-leaving<2)continue;
   const strength=candidates.reduce((sum,u)=>sum+weight(u),0);
   // Moving a full group across a tiny imbalance would simply create a
   // reciprocal request at the next review.
   if(!depleted&&shortage<strength*1.25+.5)continue;
   const score=candidates.reduce((n,u)=>n+distance(u,dst.z)-distance(u,src.z)*.48
    -(s.tasks[u.i].duty==='接替'?45:0)-weight(u)*30,0)/candidates.length;
   if(!best||score<best.score)best={group:candidates,zone:dst.z.i,score}
  }
 }
 if(!best)return;
 for(const u of best.group){
  changeSector(s,u,best.zone,'转援空缺',0,cancel);
  s.tasks[u.i].transferAt=now+95
 }
 b.moveAt??=[0,0];b.moveAt[t]=now+15
}
