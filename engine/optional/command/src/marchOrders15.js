// SPDX-License-Identifier: MIT
import {mapPoint} from './battlefield.js';
import {validForm} from './operations.js';

// Player waypoints, distinct from the hundreds of vertices the local
// pathfinder can add between them. The server uses the same bounds.
export const maxLegs=8;
const movement=mode=>mode==='move'||mode==='push';
const available=u=>u&&!u.out&&!u.hidden&&!u.jobSite&&!u.infil;
function validate(rules,legs){
 if(!Array.isArray(legs)||!legs.length||legs.length>maxLegs)return;
 const route=[];
 for(const a of legs){
  if(!a||!movement(a.mode)||!Number.isFinite(a.x)||!Number.isFinite(a.z)||
   !mapPoint(rules,a.x,a.z))return;
  route.push({x:a.x,z:a.z,mode:a.mode,formation:validForm(a.formation)})
 }
 return route
}
export function legDone(u,tag){
 if(!tag||!u.march15)return;
 const n=u.march15.indexOf(tag);
 if(n<0)return;
 u.march15.splice(n,1);
 if(!u.march15.length){delete u.march15;delete u.serial15}
}
const clearFor=(P,u,route,eq)=>route.every(a=>P.clear(a.x,a.z,eq[u.k].r));
function send(steps,units,dispatch,serial){
 const ids=units.map(u=>u.i);
 // New and held groups have no pending waypoints. Reserve each leg
 // against the same membership. The first accepted order owns the count.
 let n=0;
 for(let j=0;j<steps.length;j++){
  const ok=dispatch({...steps[j],ids,queue:j!==0});
  if(!j)n=ok;
  if(!ok)break
 }
 if(n)for(const u of units){
  if(!u.march15?.length)continue;
  u.serial15=serial;
  delete u.blocked15
 }
 return n
}

// A second echelon gets the same written intention, never an instant
// movement or a reserved route through another unit. Check clearance
// again at admission because a player could have built something there.
export function receiveMarch(P,s,u,eq,dispatch,log,call){
 const promise=u.later15;
 if(!promise)return;
 delete u.later15;
 const {serial,steps,paused}=promise;
 const tag='令 '+serial+' · '+call(u);
 if(!paused&&clearFor(P,u,steps,eq)&&send(steps,[u],dispatch,serial)){
  log(s,tag+' 入场接令',u.t);return
 }
 u.paused15=steps;u.serial15=serial;u.manualOrder=true;u.mode='hold';
 if(!paused){u.blocked15=true;u.routeFailed=true}
 log(s,tag+(paused?' 入场待命':' 入场后路线受阻，保留原令'),u.t)
}

export function itinerary(P,s,team,o,eq,dispatch,acceptWaiting){
 const scope=[...new Set(o.ids)].map(i=>s.u[i]).filter(u=>u?.t===team&&available(u));
 const units=scope.filter(u=>!u.dead);
 const later=s.battle?scope.filter(u=>u.dead):[];
 const planned=later.filter(u=>u.later15);
 if(o.action==='pause'){
  const active=units.filter(u=>u.march15?.length);
  const plans=active.map(u=>[u.march15,u.serial15]);
  let count=active.length?dispatch({mode:'hold',ids:active.map(u=>u.i)}):0;
  active.forEach((u,i)=>{
   if(!u.path.length&&!u.pending&&u.mode==='hold'){
    const [plan,n]=plans[i];u.paused15=plan;if(n)u.serial15=n
   }
  });
  for(const u of planned)if(!u.later15.paused){u.later15.paused=true;acceptWaiting?.(u);count++}
  return count
 }
 const replace=o.action==='replace';
 if(!replace&&o.action!=='resume')return 0;
 const shared=replace?validate(s.rules,o.steps):null;
 if(replace&&!shared)return 0;
 const groups=new Map(),clear=new Map();
 for(const u of units){
  const steps=shared||validate(s.rules,u.paused15);
  if(!steps)continue;
  const serial=replace?0:u.serial15||0;
  const key=serial+'-'+JSON.stringify(steps),grade=key+'-'+u.k;
  if(!clear.has(grade))clear.set(grade,clearFor(P,u,steps,eq));
  if(!clear.get(grade))continue;
  if(!groups.has(key))groups.set(key,{steps,units:[],serial});
  groups.get(key).units.push(u)
 }
 const pending=[];
 if(replace&&o.includeWaiting===true){
  for(const u of later)if(clearFor(P,u,shared,eq))pending.push(u)
 }
 const serial=(s.book15?.[team]||0)+1;
 let accepted=0,newCode=false;
 for(const group of groups.values()){
  const n=send(group.steps,group.units,dispatch,group.serial||serial);
  if(n&&!group.serial)newCode=true;
  accepted+=n
 }
 if(replace){
  // Opt-in only. A waiting team may otherwise keep its sector order,
  // including its timing and the automatic assignment at the next gate.
  for(const u of pending){
   u.later15={steps:shared.map(a=>({...a})),serial,paused:false};
   u.manualOrder=true;delete u.changeLine;acceptWaiting?.(u);
   s.tasks[u.i]=s.plans[u.i]=null
  }
  accepted+=pending.length;newCode||=pending.length>0
 }else{
  for(const u of planned)if(u.later15.paused){
   u.later15.paused=false;acceptWaiting?.(u);accepted++
  }
 }
 if(newCode)(s.book15??=[0,0])[team]=serial;
 return accepted
}
