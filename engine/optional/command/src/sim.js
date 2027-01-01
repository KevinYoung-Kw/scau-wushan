// SPDX-License-Identifier: MIT
import {opponentSeat16} from './seatDifficulty16.js';
import {enlist,wound} from './members.js';
import {initTerrain} from './matchTerrain.js';
import {layered} from './earthworks.js';
import {hasRole} from './specialty.js';
import {gateHeading} from './breakthrough.js';
import {canEnter} from './sectorSpace.js';
import {applyCampaign} from './campaign13State.js';
import {initSiege,arrive} from './siege.js';
import {expanded,complement,typeAt,attrition} from './organization.js';
import {workEnabled,protect} from './fieldworks.js';
import {initAir} from './aviation.js';
import {isCampus,pointsFor,lakePoints,nearPoint,campusSpawns,boundsFor} from './battlefield.js';
import {rules,startMatch,loseUnit} from './rules.js';
import {deployment} from './deployment.js';
import {commandGateway16} from './commandGateway16.js';
import {tactical,perspective,seenBy,sightStats} from './logic.js';
import {localDecisions,stance} from './operations.js';
import {validDoctrine,doctrineOf,unitMaxHp,unitVision,awardKill} from './tactics.js';
import {simulation16} from './simulation16.js';
import {groundTick16} from './groundTick16.js';
export {rules};
export {perspective};
// Simplified, fictional game rules. All coordinates are in the Wushan world.
export const equipment=[
 {name:'侦察车',vision:127,name2:'轻型轮式',hp:140,r:1.15,length:4.4,v:9.6,range:55,damage:7,reload:.68,barrel:2.21,aim:1.36},
 {name:'主战坦克',vision:100,name2:'履带装甲',hp:320,r:1.65,length:6.3,v:7.4,range:95,damage:48,reload:3.8,barrel:1.95,aim:1.52},
 {name:'步兵班',vision:70,name2:'徒步小组',hp:116,r:.4,length:.6,v:3.6,range:41,damage:5,reload:.52,barrel:1.35,aim:1.08},
 {name:'支援车',vision:87,name2:'轮式装甲',hp:185,r:1.4,length:5.86,v:6.3,range:76,damage:23,reload:2.1,barrel:2.41,aim:1.45}
]
export const bases=[[-655,-131],[-669,-131],[-677,-128],[-688,-131],[-534,-193],[-520,-197],[-513,-200],[-498,-202]];
export const points=lakePoints;
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z), diff=(x,y)=>Math.atan2(Math.sin(x-y),Math.cos(x-y));
export const names=['侦察','装甲','步兵','支援'];
export const call=u=>(u.t?'红':'蓝')+String((u.slot??u.k)+1).padStart(2,'0');
const rotate=(a,b,by)=>a+clamp(diff(b,a),-by,by);
export function exercise(terrain){
 const P=layered(terrain);
 const {sight,trace,visible,acquire,preview,fire,breachPath,breachTick,strike}=tactical(P,equipment,log,call);
 const {spawns,move,enqueue,cancel,pump,stats,pass,divert,clearLane,routeState,restoreRoutes}=deployment(P,equipment);
 const pendingCount=(s,t)=>stats(s,t).queued;
 const decide=localDecisions(P,equipment,seenBy,visible,hull,log,call,baseOrder);
 function company(i,r,[x,z],doctrines=['balanced','balanced']){
  const size=r.size;
  const t=+(i>=size),slot=i%size,k=typeAt(slot,r);
  const doc=doctrineOf({doctrines,rules:r},t);
  let yaw=gateHeading(t);
  if(isCampus(r)&&!r.operation){
   const [tx,tz]=pointsFor(r)[nearPoint(r,Math.floor(slot/(4*r.brigades)),t)];
   yaw=Math.atan2(tx-x,tz-z)
  }
  const maxHp=unitMaxHp(k,equipment,doc);
  return {i,t,slot,...(expanded(r)?{people:complement(slot,r),cap:complement(slot,r)}:{}),group:r.pace==='realism'?Math.floor(slot/52)*17+Math.min(16,Math.floor(slot%52/3)):slot>>2,army:Math.floor(slot/(4*r.brigades)),k,
    pending:false,regroup:false,contact:-1,stance:'assault',watchAt:0,covered:false,lastReport:-100,
    home:[x,z],x,z,vision:unitVision(k,equipment,doc,0)*(hasRole({slot,k},r,1)?1.2:1),sup:0,smokeCd:0,kills:0,vet:0,maxHp,
    breach:null,wait:0,safe:false,hp:maxHp,cd:0,dead:0,out:false,
    path:[],yaw,gun:yaw,v:0,mode:'hold',lock:-1,engage:-1,flash:0,shots:0};
 }
 function init(config){
  P.use(null);const r=rules(config);
  const team=config?.team===1?1:0;
  const doctrines=Array.isArray(config?.doctrines)?[validDoctrine(config.doctrines[0]),validDoctrine(config.doctrines[1])]:
   team===1?[validDoctrine(config?.enemyDoctrine),validDoctrine(config?.doctrine)]:[validDoctrine(config?.doctrine),validDoctrine(config?.enemyDoctrine)];
  const u=(isCampus(r)?campusSpawns(r):spawns(r.size)).map((pos,i)=>company(i,r,pos,doctrines));
  const s={...startMatch(r,pointsFor(r)),doctrines,opponent16:opponentSeat16(config),setup:config!==undefined,u,air:initAir(r,P),sight:[null,null],damage:[],smokes:[],events:[],fx:[],serial:0,
    brain:[0,0],tasks:Array(2*r.size).fill(null)};
  if(workEnabled(r))s.engineers=[0,1].map(()=>({supply:75,next:60,review:12}));
  if(s.engineers)Object.assign(s,{sites:[],terrainEpoch:0,siteSequence:0});
  applyCampaign(s,config,equipment);initSiege(s,terrain);initTerrain(s,terrain);P.use(s);for(const v of s.u)enlist(P,v,s);sight(s);return s;
 }
 function log(s,text,t=-1){
  s.events.unshift({at:s.time,text,t});s.events.length=Math.min(s.events.length,18);
 }
 const {order,automate,deliver}=commandGateway16({P,equipment,hull,baseOrder,cancel,log,sight,call,
  enlistAt:(s,u)=>enlist(P,u,s)
 });
 function baseOrder(s,t,o,accepted=[]){
  const mode=o.mode,queue=o.queue===true;
  const units=s.u.filter(a=>a.t===t&&!a.dead&&o.ids.includes(a.i));
  const foe=Number.isInteger(o.enemy)&&s.u[o.enemy];
  if(mode==='target'&&(!foe||foe.t===t||foe.dead||foe.hidden||!seenBy(s,t,foe.i)))return 0;
  const isTravel=mode==='push'||mode==='move';
  if(isTravel||mode==='return'){
   const limits=boundsFor(s.rules);
   if(isTravel&&(!Number.isFinite(o.x)||!Number.isFinite(o.z)||o.x<limits[0]||o.z<limits[1]||
      o.x>limits[2]||o.z>limits[3]))return 0;
   const ids=enqueue(s,units,o.x,o.z,o.formation,queue,mode,o.record15===true);
   accepted.push(...ids);return ids.length
  }
  let count=0;
  for(const u of units){
   if(mode==='target'&&u.aa)continue;
   if(mode==='safe'){
    u.safe=!u.safe;
   }else if(mode==='breach'){
    if(u.aa||u.k!==1&&u.k!==3)continue;
    const shot=breachPath(s,u,o);
    if(!shot){
     if(Number.isFinite(o.x)&&Number.isFinite(o.z)&&s.damage.some(d=>!d.hp&&Math.hypot(o.x-d.x,o.z-d.z)<d.r))log(s,'该处已破开',t);
     else if(s.damage.length>=12)log(s,'本局破坏点已达上限',t);
     else log(s,'请选择射程内可见的路障或外墙',t);
     continue;
    }
    cancel(s,u);
    const [x,y,z]=o.fort!=null?[o.x,o.y??shot.end[1],o.z]:shot.end;
    Object.assign(u,{mode,breach:{x,y,z,...(shot.hit.fort?{fort:shot.hit.fort}:{})},lock:-1,engage:-1,v:0,path:[],safe:false,wait:0});
    log(s,call(u)+' 已指定破障点',t);
   }else if(mode==='hold'||mode==='target'){
    cancel(s,u);Object.assign(u,{path:[],breach:null,mode,lock:mode==='target'?foe.i:-1,engage:-1,v:0,wait:0});
    if(u.lock>=0){
     const status=s.battle&&!u.men&&foe.men?
      (acquire(u,foe,s,equipment[u.k].range)?'':' · 暂无射界或超出范围'):
      (trace(u,foe,s).hit?' · 遮挡，暂缓射击':'');
     log(s,call(u)+' 锁定 '+call(foe)+status,t)
    }
   }else continue;
   accepted.push(u.i);count++;
  }
  if(!count&&units.length&&mode!=='breach')log(s,call(units[0])+' 无法通行，保留原令',t);
  return count;
 }
 function hull(x,z,yaw,m,damage){
  if(m.r<.6)return true;
  const sn=Math.sin(yaw),cs=Math.cos(yaw),len=m.length*.46;
  const dx=len*sn,dz=len*cs;
  // Follow the road grade between the front and rear of the chassis.
  // A horizontal sweep on an incline hits the ground under the rear corner.
  // Limit the tilt to a drivable slope and sweep the full length, so a step
  // or a solid between the two probes still blocks the move.
  const y=P.height(x,z)+.9,front=P.height(x+dx,z+dz),back=P.height(x-dx,z-dz);
  const pitch=clamp((front-back)*.5,-.34*len,.34*len);
  for(let i=-1;i<=1;i++){
   const off=i*m.r*.82,a=x+off*cs,b=z-off*sn;
   if(P.hit(a-dx,y-pitch,b-dz,a+dx,y+pitch,b+dz,damage))return false;
  }
  return true
 }
 function recover(s,u,dt){
  if(u.out)return;
  u.dead-=dt;
  if(u.dead>1e-7)return;
  if(!canEnter(s,u)){u.heldBack=true;u.dead=3+u.slot%5*.7;return}
  delete u.heldBack;
  const entry=s.battle?arrive(s,u,P,equipment,hull):u.home;
  if(!entry){u.dead=1;return}
  const fresh=company(u.i,s.rules,entry,s.doctrines);
  delete u.retryOrder;u.recoveries=0;delete u.patient;delete u.medic;delete u.builders;delete u.workHere;delete u.runners;
  if(s.battle){fresh.entryAt=s.time;fresh.home=u.home;s.battle.arrived[u.t]+=fresh.people;delete u.entry;delete u.seeking;delete u.jobSite;delete u.infil;delete u.shelter}
  if(!s.battle&&s.u.some(v=>v!==u&&!v.dead&&dist(v,fresh)<7)){u.dead=1;return}
  const style=u.stance,defense=u.aa;
  cancel(s,u);Object.assign(u,fresh,{aa:defense,flak:undefined,rushed:false});stance(u,style);enlist(P,u,s);
  if(u.later15)deliver(s,u);
  if(s.tasks[u.i])s.tasks[u.i].next=s.time;
  if(!s.battle||u.second)s.stats[u.t].reinforced++;
  if(!s.battle||u.slot%4===0)log(s,call(u)+(s.battle?' 所在梯队进场':' 已重新编入'),u.t);
 }
 function applyDamage(s,v,attacker,amount,attackerUnit=null,j,blast){
    if(blast&&v.men){
     const victims=blast.victims;
     if(!victims?.length)return;
     const dose=amount/Math.max(1,v.cap)*1.7;
     for(const id of victims)wound(v,dose,id);
     amount=0
    }
    const n=amount?protect(s,v,amount,log):0;
    if(!wound(v,n,j)){v.hp=Math.max(0,v.hp-n);attrition(v)}
    if(!v.hp){
     if(attackerUnit)awardKill(s,attackerUnit,v,equipment,log,call);
     if(v.k!==2)s.wrecks.push({id:++s.wreckId,t:v.t,k:v.k,x:v.x,y:P.height(v.x,v.z),z:v.z,yaw:v.yaw,
       at:s.time,seen:seenBy(s,attacker,v.i)?3:2**v.t});
     cancel(s,v);loseUnit(s,v,attacker,log,call);
     if(v.out)s.plans[v.i]=s.tasks[v.i]=null;
     return true
    }
 }
 const {step,profileStep}=simulation16({
  P,equipment,log,call,baseOrder,automate,cancel,pump,sight,applyDamage,strike,
  ground:groundTick16({P,equipment,log,call,baseOrder,move,hull,pass,divert,clearLane,
   recover,acquire,fire,decide,breachTick,rotate,diff,dist})
 });
 const metrics=s=>({navigation:stats(s),vision:sightStats(s),infantry:P.infantryStats});
 return {init,step,profileStep,order,routeState,restoreRoutes,fire:(s,...a)=>{P.use(s);return fire(s,...a)},trace:(u,v,s)=>{P.use(s);return preview(u,v,s)},log,hull,perspective,sight:(s,...a)=>{P.use(s);return sight(s,...a)},rules,pump:(s,...a)=>{P.use(s);return pump(s,...a)},pendingCount,metrics,seenBy};
}
