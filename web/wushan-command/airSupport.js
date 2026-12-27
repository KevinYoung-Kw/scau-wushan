import {exerciseScale} from './airCombat.js';
import {LETTERS,boundsFor} from './battlefield.js';
// Fictional, local game space. A command names a point or a chip. All
// timing, geometry, occupancy and scoring are resolved by the simulation.
export const cooldown=75,warning=4.5,closure=12;
export function mapPoint(r,x,z){
 const [l,b,h,f]=boundsFor(r);
 return Number.isFinite(x)&&Number.isFinite(z)&&x>=l&&x<=h&&z>=b&&z<=f;
}
// A padded turn point keeps the moving model inside the map. Only the
// flight circle uses the inset. The user's actual marker never moves.
export function flightCenter(r,x,z,pad=158){
 const [l,b,h,f]=boundsFor(r);
 return [Math.max(l+pad,Math.min(h-pad,x)),Math.max(b+pad,Math.min(f-pad,z))]
}
export function zoneAt(s,x,z){
 return s.zones.findIndex(v=>(x-v.x)**2+(z-v.z)**2<=s.rules.radius**2)
}
export const where=(s,id)=>id>=0&&s.zones[id]?LETTERS[id]+' · '+s.zones[id].name:'自由落点';
export const canDrop=(a,time)=>a?.k===2&&a.hp>0&&time>=(a.available||0)&&a.mode!=='run';
export function requestDrop(s,a,id,log,x,z){
 if(!canDrop(a,s.time))return 0;
 if(id!==undefined){
  if(!Number.isInteger(id)||!s.zones[id])return 0;
  ({x,z}=s.zones[id]);
 }else{
  if(!mapPoint(s.rules,x,z))return 0;
  id=zoneAt(s,x,z);
 }
 a.zone=id;a.mode='run';a.manual=true;a.goal=[x,z];
 s.stats[a.t].orders++;
 log(s,'F-16C 飞往'+where(s,id)+'，投放前可返航取消',a.t);
 return 1
}
export function autoSupport(s,a,bot,log){
 const t=a.t;
 if(a.k!==2||a.manual||!canDrop(a,s.time)||s.time<(s.rules.difficulty==='easy'?125:58)+t*6||
  !(bot===2||(t===0&&bot===3)||(t===1&&(bot===true||bot===1)))||s.time<(a.check||0))return;
 a.check=s.time+6;
 const contacts=s.u.filter(u=>u.t!==t&&!u.dead&&!u.out&&s.sight[t]?.[u.i]);
 // The AI knows the public objectives and exactly the same live contacts as a player.
 const candidates=s.zones.filter(z=>(z.contest||z.team===1-t||contacts.some(u=>Math.hypot(u.x-z.x,u.z-z.z)<s.rules.radius))&&
   !(z.closed>s.time)&&!s.raids.some(r=>r.zone===z.i&&!r.done));
 const choice=candidates.find(z=>z.i===s.activeZone)||candidates.find(z=>z.contest)||candidates[(t+s.stats[t].drops)%candidates.length];
 const free=contacts.find(v=>contacts.some(u=>u!==v&&Math.hypot(u.x-v.x,u.z-v.z)<s.rules.radius));
 const point=(!choice?.contest&&free)||(!choice&&contacts[0]);
 if(!choice&&!point)return;
 if(requestDrop(s,a,point?undefined:choice.i,log,point?.x,point?.z))a.manual=false
}
export function airEffects(P,s,log,damage){
 if(!s.air?.length)return;
 for(const a of s.air){
  if(a.mode!=='run'||!a.hp)continue;
  const [x,z]=a.goal;
  const [tx,tz]=flightCenter(s.rules,x,z);
  if(Math.hypot(a.x-x,a.z-z)>132&&Math.hypot(a.x-tx,a.z-tz)>88)continue;
  a.available=s.time+cooldown;a.mode='orbit';a.next=a.available;
  const y=P.height(x,z)+.72;
  const h={n:++s.serial,t:a.t,at:s.time,until:s.time+warning,zone:a.zone,done:false,start:[a.x,a.y,a.z],end:[x,y,z]};
  const hit=P.hit(...h.start,...h.end,s.damage);
  if(hit)h.stop=[hit.x,hit.y,hit.z];
  s.raids.push(h);s.stats[a.t].drops++;
  log(s,where(s,h.zone)+' · 投弹预警，离开警示圈可规避')
 }
 for(const h of s.raids){
  if(h.done||s.time+1e-6<h.until)continue;
  h.done=true;
  const z=s.zones[h.zone],ground=h.end;
  if(h.stop){
   h.end=h.stop;h.blocked=true;
   log(s,where(s,h.zone)+' · 建筑或地形挡住了演习弹');continue
  }
  if(z&&s.rules.mode!=='eliminate')z.closed=s.time+closure;
  for(const v of s.u){
   if(v.t===h.t||v.dead||v.out||Math.hypot(v.x-ground[0],v.z-ground[2])>s.rules.radius)continue;
   if(P.hit(...ground,v.x,P.height(v.x,v.z)+1.2,v.z,s.damage))continue;
   damage(v,h.t,Math.round(110*exerciseScale(s.rules)))
  }
  log(s,where(s,h.zone)+(z&&s.rules.mode!=='eliminate'?' · 暂停占领和计分 '+closure+' 秒':' · 演习弹落地'))
 }
 s.raids=s.raids.filter(h=>s.time<h.until+7);
}
export const publicRaids=(s,t)=>(s.raids||[]).map(({start,stop,...v})=>v.t===t?{...v,start:[...start],end:[...(stop||v.end)]}:{...v,end:[...v.end]});
