// SPDX-License-Identifier: MIT
import {difficultyFor16} from './seatDifficulty16.js';
import {torso} from './squadMotion.js';
import {service} from './sentries.js';
import {individuals} from './members.js';
import {observeTerrain} from './matchTerrain.js';
import {buildTick,dent} from './earthworks.js';
import {revealTrees} from './timber.js';
import {relieve} from './sectorSpace.js';
import {battleAI,tickRelay} from './siege.js';
import {tickWorks} from './fieldworks.js';
import {staff} from './resupply.js';
import {airBattle} from './airCombat.js';
import {airEffects} from './airSupport.js';
import {fly} from './aviation.js';
import {settleMatch,record} from './rules.js';
import {tickWargame} from './wargame.js';
import {commandAI} from './ai.js';
import {directives} from './directives.js';
import {seenBy} from './logic.js';
import {combatDamage,suppressAmount,applySuppression,tickSmokes} from './tactics.js';

// A single deterministic scheduler for the embedded worker, direct play,
// room authority and replay. Each stage is bound once per exercise, never
// per frame. Local drivers and AI do not own clocks. Observation is last
// so a seat can never see a mixture of two ticks.
export function simulation16({P,equipment,log,call,baseOrder,automate,cancel,pump,
 sight,applyDamage,strike,ground}){
 function command(s,dt,bot){
  if(s.battle)for(const u of s.u)if(u.changeLine){cancel(s,u);delete u.changeLine}
  if(s.battle){relieve(s,0,cancel,P);relieve(s,1,cancel,P)}
  directives(s,0,baseOrder,log,P);directives(s,1,baseOrder,log,P);
  if(bot===true||bot===1||bot===2)(s.battle?battleAI:commandAI)(s,1,automate,P,dt);
  if(bot===3||bot===2)(s.battle?battleAI:commandAI)(s,0,automate,P,dt);
  if(!s.battle){
   if((bot===true||bot===1||bot===2)&&difficultyFor16(s,1)!=='easy')staff(s,1,log);
   if((bot===3||bot===2)&&difficultyFor16(s,0)!=='easy')staff(s,0,log)
  }
 }
 function navigation(s){
  pump(s);tickSmokes(s)
 }
 function infantry(s,dt){
  individuals(P,s,dt);service(P,s)
 }
 function impacts(s){
  for(let h of s.fx)if(!h.done&&s.time-h.t>=h.duration){
    h.done=true;let u=s.u[h.from],v=s.u[h.to];
    if(h.blocked){strike(s,h,u);continue}
    if(!v||v.dead||h.nLife!=null&&h.nLife!==(v.cycles||0))continue;
    const person=h.toMan!=null?v.men?.[h.toMan]:v.men?.filter(m=>m.hp).sort((a,b)=>(a.x-h.b[0])**2+(a.z-h.b[2])**2-(b.x-h.b[0])**2-(b.z-h.b[2])**2)[0];
    if(h.toMan!=null&&!person?.hp)continue;
    const goal=person||v;
    const ground=P.height(goal.x,goal.z);
    if(h.toMan!=null&&person?.pose&&h.b[1]-ground>(person.pose===2?.61:1.28))continue;
    const obstruction=P.hit(...h.a,goal.x,ground+(person?torso(person):equipment[v.k].aim),goal.z,s.damage,h.station);
    if(obstruction){
     if(obstruction.fort){dent(s,obstruction.fort,equipment[u.k].damage,log);P.use(s)}
     continue
    }
    if(Math.hypot(h.b[0]-goal.x,h.b[2]-goal.z)>equipment[v.k].r+1.55)continue;
    const hit=combatDamage(u,person?{...v,x:person.x,z:person.z,shelter:s.battle?!!person.cover?.arrived:!!person.cover}:v,equipment[u.k].damage,P,s);
    if(h.station!=null)hit.amount=3;
    else if(h.man!=null)hit.amount=Math.max(1,Math.round(hit.amount*(s.rules.pace==='realism'?.35:.55)));
    const suppressed=applySuppression(v,suppressAmount(u.k,v.k,hit.amount));
    h.dmg=hit.amount;
    if(hit.tag)h.tag=hit.tag;
    else if(suppressed)h.tag='suppress';
    if(applyDamage(s,v,u.t,hit.amount,u,person?.j))h.blast=true;
  }
  s.fx=s.fx.filter(h=>s.time-h.t<h.duration+(h.blast?1.45:.56));
 }
 function support(s,dt,bot){
  fly(s,dt,bot,log,P);
  airBattle(P,s,log,(v,t,n,j)=>applyDamage(s,v,t,n,null,j));
  airEffects(P,s,log,(v,t,n,b)=>applyDamage(s,v,t,n,null,undefined,b));
  tickWargame(s,dt,P,log,record,(v,t,n,u,b)=>applyDamage(s,v,t,n,u,undefined,b),bot);
  tickWorks(s,dt,bot,log);buildTick(P,s,dt,baseOrder,log);tickRelay(s,dt,seenBy,log);
 }
 function settle(s,dt){
  settleMatch(s,dt,P,log)
 }
 function observe(s){
  sight(s,false);revealTrees(s);observeTerrain(s,P,log)
 }
 // The last valid tick ends exactly at the time limit. Diagnostics
 // never become save data, never change the number or order of steps
 // and are opt-in: normal play reads no wall clock here.
 const stages=[command,navigation,ground,infantry,impacts,support,settle,observe];
 function run(s,dt,bot,times){
  if(s.win!==-1||!Number.isFinite(dt)||dt<=0)return;
  P.use(s);
  dt=Math.min(s.rules.limit-s.time,dt);
  s.time=Math.min(s.rules.limit,Math.round((s.time+dt)*1e6)/1e6);
  let start=times?performance.now():0;
  for(let i=0;i<stages.length;i++){
   stages[i](s,dt,bot);
   if(times){
    const now=performance.now();
    times[i]=now-start;start=now
   }
  }
 }
 function step(s,dt,bot){run(s,dt,bot)}
 function profileStep(s,dt,bot){
  const times=new Float64Array(stages.length);
  run(s,dt,bot,times);
  return {command:times[0],navigation:times[1],ground:times[2],infantry:times[3],
    impacts:times[4],support:times[5],settle:times[6],observe:times[7]}
 }
 return {step,profileStep}
}
