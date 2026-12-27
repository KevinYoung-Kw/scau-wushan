import {expedite,staff} from './resupply.js';
import {airBattle,setDefense} from './airCombat.js';
import {airEffects} from './airSupport.js';
import {initAir,airOrder,fly} from './aviation.js';
import {isCampus,pointsFor,lakePoints,nearPoint,campusSpawns,boundsFor} from './battlefield.js';
import {rules,startMatch,loseUnit,settleMatch,record} from './rules.js';
import {callArtillery,tickWargame,hqIntact,isJammed} from './wargame.js';
import {deployment} from './deployment.js';
import {commandAI} from './ai.js';
import {dispatch,directives} from './directives.js';
export {rules};
import {tactical,perspective,seenBy,sightStats} from './logic.js';
import {localDecisions,stance} from './operations.js';
import {combatDamage,suppressAmount,applySuppression,decaySuppression,speedScale,deploySmoke,tickSmokes,validDoctrine,doctrineOf,unitMaxHp,unitSpeed,unitVision,awardKill} from './tactics.js';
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
export function exercise(P){
 const {sight,trace,visible,fire,breachPath,breachTick,strike}=tactical(P,equipment,log,call);
 const {spawns,move,enqueue,cancel,pump,stats}=deployment(P,equipment);
 const pendingCount=(s,t)=>stats(s,t).queued;
 const decide=localDecisions(P,equipment,seenBy,visible,hull,log,call,baseOrder);
 function company(i,r,[x,z],doctrines=['balanced','balanced']){
  const size=r.size;
  const k=i%4,t=+(i>=size),slot=i%size;
  const doc=doctrineOf({doctrines},t);
  let yaw=t?-1.34:1.56;
  if(isCampus(r)){
   const [tx,tz]=pointsFor(r)[nearPoint(r,Math.floor(slot/(4*r.brigades)),t)];
   yaw=Math.atan2(tx-x,tz-z)
  }
  const maxHp=unitMaxHp(k,equipment,doc);
  return {i,t,slot,group:slot>>2,army:Math.floor(slot/(4*r.brigades)),k,
    pending:false,regroup:false,contact:-1,stance:'assault',watchAt:0,covered:false,lastReport:-100,
    home:[x,z],x,z,vision:unitVision(k,equipment,doc,0),sup:0,smokeCd:0,kills:0,vet:0,maxHp,
    breach:null,wait:0,safe:false,hp:maxHp,cd:0,dead:0,out:false,
    path:[],yaw,gun:yaw,v:0,mode:'hold',lock:-1,engage:-1,flash:0,shots:0};
 }
 function init(config){
  const r=rules(config);
  const team=config?.team===1?1:0;
  const doctrines=Array.isArray(config?.doctrines)?[validDoctrine(config.doctrines[0]),validDoctrine(config.doctrines[1])]:
   team===1?[validDoctrine(config?.enemyDoctrine),validDoctrine(config?.doctrine)]:[validDoctrine(config?.doctrine),validDoctrine(config?.enemyDoctrine)];
  const u=(isCampus(r)?campusSpawns(r):spawns(r.size)).map((pos,i)=>company(i,r,pos,doctrines));
  const s={...startMatch(r,pointsFor(r)),doctrines,setup:config!==undefined,u,air:initAir(r,P),sight:[null,null],damage:[],smokes:[],events:[],fx:[],serial:0,
    brain:[0,0],tasks:Array(2*r.size).fill(null)};
  sight(s);return s;
 }
 function log(s,text,t=-1){
  s.events.unshift({at:s.time,text,t});s.events.length=Math.min(s.events.length,18);
 }
 // All seats share this gate. Standing orders call baseOrder themselves so their
 // periodic progress does not cancel the assignment or count as another click.
 function order(s,t,o){
  if(!o||s.win>=0||(t!==0&&t!==1)||!Array.isArray(o.ids)||!o.ids.length||
     o.ids.length>s.rules.size||!['move','push','hold','return','target','safe','breach','assign','cancel','deploy','plan','advance','unplan','stance','air','front','defense','op','line','rush','smoke','artillery'].includes(o.mode))return 0;
  const ids=[...new Set(o.ids.filter(i=>Number.isInteger(i)&&s.u[i]?.t===t))];
  if(!ids.length||o.mode==='deploy'&&s.time!==0||o.mode==='target'&&s.setup&&s.time===0)return 0;
  if(o.mode==='rush')return expedite(s,t,o,log);
  if(o.mode==='air')return airOrder(s,t,o,log);
  if(o.mode==='artillery'){const n=callArtillery(s,t,o,P,log,record);if(n>0)s.stats[t].orders++;return n}
  if(o.mode==='smoke'){const n=deploySmoke(s,t,ids,P,log,call);if(n>0){s.stats[t].orders++;sight(s,true)}return n}
  if(o.mode==='defense')return setDefense(s,t,ids,o.action==='guard'?true:o.action==='auto'?false:null,log);
  const n=dispatch(s,t,{...o,ids},baseOrder,P,hull,equipment,cancel,log);
  if(n>0&&o.mode==='deploy'&&s.sight)sight(s);
  if(n>0)s.stats[t].orders++;
  return n;
 }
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
   const ids=enqueue(s,units,o.x,o.z,o.formation,queue,mode);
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
     else log(s,'请选择射程内的可见墙面',t);
     continue;
    }
    cancel(s,u);const [x,y,z]=shot.end;
    Object.assign(u,{mode,breach:{x,y,z},lock:-1,engage:-1,v:0,path:[],safe:false,wait:0});
    log(s,call(u)+' 已指定破障点',t);
   }else if(mode==='hold'||mode==='target'){
    cancel(s,u);Object.assign(u,{path:[],breach:null,mode,lock:mode==='target'?foe.i:-1,engage:-1,v:0,wait:0});
    if(u.lock>=0)log(s,call(u)+' 锁定 '+call(foe)+(trace(u,foe,s).hit?' · 遮挡，暂缓射击':''),t);
   }else continue;
   accepted.push(u.i);count++;
  }
  if(!count&&units.length&&mode!=='breach')log(s,call(units[0])+' 无法通行，保留原令',t);
  return count;
 }
 // Check the chassis at bumper and shoulder height against the original
 // solid triangle surfaces as well as the route clearance mask.
 function hull(x,z,yaw,m,damage){
  if(m.r<.6)return true;
  const sn=Math.sin(yaw),cs=Math.cos(yaw),len=m.length*.46;
  const y=P.height(x,z)+.9;
  for(let off of [-m.r*.82,0,m.r*.82]){
   const a=x+off*cs,b=z-off*sn;
   if(P.hit(a-len*sn,y,b-len*cs,a+len*sn,y,b+len*cs,damage))return false;
  }
  return true
 }
 function recover(s,u,dt){
  if(u.out)return;
  u.dead-=dt;
  if(u.dead>1e-7)return;
  const fresh=company(u.i,s.rules,u.home,s.doctrines);
  if(s.u.some(v=>v!==u&&!v.dead&&dist(v,fresh)<7)){u.dead=1;return}
  const style=u.stance,defense=u.aa;
  cancel(s,u);Object.assign(u,fresh,{aa:defense,flak:undefined,rushed:false});stance(u,style);
  if(s.tasks[u.i])s.tasks[u.i].next=s.time;
  s.stats[u.t].reinforced++;
  log(s,call(u)+' 已重新编入',u.t);
 }
 function applyDamage(s,v,attacker,amount,attackerUnit=null){
    v.hp=Math.max(0,v.hp-amount);
    if(!v.hp){
     if(attackerUnit)awardKill(s,attackerUnit,v,equipment,log,call);
     if(v.k!==2)s.wrecks.push({id:++s.wreckId,t:v.t,k:v.k,x:v.x,y:P.height(v.x,v.z),z:v.z,yaw:v.yaw,
       at:s.time,seen:seenBy(s,attacker,v.i)?3:2**v.t});
     cancel(s,v);loseUnit(s,v,attacker,log,call);
     if(v.out)s.plans[v.i]=s.tasks[v.i]=null;
     return true
    }
 }
 function step(s,dt,bot){
  if(s.win!==-1||!Number.isFinite(dt)||dt<=0)return;
  dt=Math.min(s.rules.limit-s.time,dt);
  s.time=Math.min(s.rules.limit,Math.round((s.time+dt)*1e6)/1e6);
  directives(s,0,baseOrder,log);directives(s,1,baseOrder,log);
  if(bot===true||bot===1||bot===2)commandAI(s,1,order,P,dt);
  if(bot===3||bot===2)commandAI(s,0,order,P,dt);
  if(s.rules.difficulty!=='easy'){
   if(bot===true||bot===1||bot===2)staff(s,1,log);
   if(bot===3||bot===2)staff(s,0,log)
  }
  pump(s);
  tickSmokes(s);
  for(const u of s.u){
   if(u.dead){recover(s,u,dt);continue}
   let m=equipment[u.k],doc=doctrineOf(s,u.t),maxHp=u.maxHp||m.hp;u.cd=Math.max(0,u.cd-dt);u.flash=Math.max(0,u.flash-dt);
   const c2=hqIntact(s,u.t,u.army)&&!isJammed(s,u.t,u.army)?1.3:0.85;
   decaySuppression(u,dt*c2);
   if(Math.hypot(u.x-u.home[0],u.z-u.home[1])<4)u.hp=Math.min(maxHp,u.hp+dt*maxHp*.035);
   if(u.mode==='breach'&&u.breach){breachTick(s,u,dt,rotate,diff);continue}
   const observing=decide(s,u);
   let e=s.u[u.lock];
   if(e&&(e.dead||!seenBy(s,u.t,e.i))){u.lock=-1;u.mode='hold';e=null}
   let active=false;
   if(!u.safe&&!u.aa&&u.stance!=='scout'){
    if(e)active=dist(u,e)<=m.range&&visible(u,e,s)&&!trace(u,e,s).hit;
    else if(u.mode!=='move'&&u.mode!=='return'){
     e=s.u.filter(v=>v.t!==u.t&&!v.dead&&seenBy(s,u.t,v.i)&&dist(v,u)<=m.range)
       .sort((a,b)=>dist(u,a)-dist(u,b)).find(v=>visible(u,v,s)&&!trace(u,v,s).hit);
     active=!!e;
    }
   }
   if(u.engage<0&&active)log(s,call(u)+' 接触 '+call(e),u.t);
   u.engage=active?e.i:-1;
   if(!active&&!observing&&u.path.length){
    if(move(u,s.u,dt,unitSpeed(u.k,equipment,doc,s)*speedScale(u),s.damage,hull)===false)log(s,call(u)+' 前方受阻，停止移动',u.t);
   }else u.v=0;
   const face=e||s.u[u.contact];
   let a=face?Math.atan2(face.x-u.x,face.z-u.z):u.yaw;
   u.gun=rotate(u.gun,a,dt*2.2);
   if(active&&Math.abs(diff(u.gun,a))<.04&&!u.cd)fire(s,u,e)
  }
  for(let h of s.fx)if(!h.done&&s.time-h.t>=h.duration){
    h.done=true;let u=s.u[h.from],v=s.u[h.to];
    if(h.blocked){strike(s,h,u);continue}
    if(!v||v.dead)continue;
    if(P.hit(...h.a,v.x,P.height(v.x,v.z)+equipment[v.k].aim,v.z,s.damage))continue;
    if(Math.hypot(h.b[0]-v.x,h.b[2]-v.z)>equipment[v.k].r+1.55)continue;
    const hit=combatDamage(u,v,equipment[u.k].damage,P,s);
    const suppressed=applySuppression(v,suppressAmount(u.k,v.k,hit.amount));
    h.dmg=hit.amount;
    if(hit.tag)h.tag=hit.tag;
    else if(suppressed)h.tag='suppress';
    if(applyDamage(s,v,u.t,hit.amount,u))h.blast=true;
  }
  s.fx=s.fx.filter(h=>s.time-h.t<h.duration+(h.blast?1.45:.56));
  fly(s,dt,bot,log,P);
  airBattle(P,s,log,(v,t,n)=>applyDamage(s,v,t,n));
  airEffects(P,s,log,(v,t,n)=>applyDamage(s,v,t,n));
  tickWargame(s,dt,P,log,record,(v,t,n,u)=>applyDamage(s,v,t,n,u),bot);
  settleMatch(s,dt,P,log);
  sight(s,false);
 }
 const metrics=s=>({navigation:stats(s),vision:sightStats(s),infantry:P.infantryStats});
 return {init,step,order,fire,trace,log,hull,perspective,sight,rules,pump,pendingCount,metrics,seenBy};
}
