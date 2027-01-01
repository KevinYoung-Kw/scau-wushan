// SPDX-License-Identifier: MIT
import {gameReach,waitForSpace,passContact} from './contact.js';
import {hasRole} from './specialty.js';
import {strikeTrees} from './timber.js';
import {react} from './dispersion.js';
import {recoverCap} from './organization.js';
import {hqIntact,isJammed} from './wargame.js';
import {routeRecord} from './routeTransaction.js';
import {seenBy} from './logic.js';
import {decaySuppression,speedScale,doctrineOf,unitSpeed} from './tactics.js';

// One stable pass in roster order. The broad phase observes admission
// at the top of the tick. Narrow-phase collisions use current positions,
// so a later mover cannot occupy space already taken in this pass.
export function groundTick16({P,equipment,log,call,baseOrder,move,hull,pass,divert,clearLane,
 recover,acquire,fire,decide,breachTick,rotate,diff,dist}){
 return function advanceUnits(s,dt){
  // Keep roster order for equal distances and right of way. Include anyone
  // due to arrive mid-tick. Collision tests still read the live positions.
  const present=[],observed=[[],[]];
  for(const v of s.u){
   if(v.dead&&(v.out||v.dead-dt>1e-7))continue;
   present.push(v);
   if(!s.sight||s.sight[1-v.t]?.[v.i]===1)observed[1-v.t].push(v)
  }
  for(const u of s.u){
   if(u.dead){recover(s,u,dt);continue}
   if(u.retryOrder&&s.time>=u.retryOrder.at){
    const {goal:[x,z],command,issuer}=u.retryOrder;delete u.retryOrder;
    if((issuer==null||issuer===u.command16?.id)&&!u.pending&&!u.path.length&&!s.tasks[u.i]&&!u.paused15){
     u.recoveries=(u.recoveries||0)+1;
     baseOrder(s,u.t,{mode:command,x,z,ids:[u.i]})
    }
   }
   let m=equipment[u.k],rangeLimit=gameReach(s,u,equipment),doc=doctrineOf(s,u.t),maxHp=u.maxHp||m.hp;u.cd=Math.max(0,u.cd-dt);u.flash=Math.max(0,u.flash-dt);
   const c2=hqIntact(s,u.t,u.army)&&!isJammed(s,u.t,u.army)?1.3:0.85;
   decaySuppression(u,dt*c2*(hasRole(u,s.rules,4)?1.5:1));
   if(Math.hypot(u.x-u.home[0],u.z-u.home[1])<4)u.hp=Math.min(recoverCap(u)??maxHp,u.hp+dt*maxHp*.035);
   if(u.mode==='breach'&&u.breach){breachTick(s,u,dt,rotate,diff);continue}
   const observing=decide(s,u);
   let e=s.u[u.lock];
   if(e&&(e.dead||!seenBy(s,u.t,e.i))){u.lock=-1;u.mode='hold';e=null}
   let target;
   if(!u.safe&&!u.aa&&u.stance!=='scout'){
    if(e)target=acquire(u,e,s,rangeLimit,true);
    else if(u.mode!=='move'&&u.mode!=='return'){
     const recent=s.u[u.engage];
     if(u.men&&s.time<(u.checkAt||0)&&(!recent||recent.dead||!seenBy(s,u.t,recent.i))){
      e=null;
     }else{
      u.checkAt=s.time+.15+(u.i%4)*.05;
      let range=rangeLimit*rangeLimit;
      for(const v of observed[u.t]){
       if(v.t===u.t||v.dead)continue;
       const d=(v.x-u.x)**2+(v.z-u.z)**2;
       if(d>range){
        // A marker may be behind the last exposed member. This is only
        // a broad-phase rejection. A missing old bound costs a scan.
        if(!s.battle||u.men||!v.men||d>(rangeLimit+(v.spreadBound??Infinity)+1)**2)continue
       }
       const point=acquire(u,v,s,rangeLimit);
       if(!point)continue;
       const actual=point===v?d:(point.x-u.x)**2+(point.z-u.z)**2;
       if(actual>range)continue;
       target=point;e=v;range=actual
      }
     }
    }
   }
   const active=!!target;
   if(u.engage<0&&active)log(s,call(u)+' 接触 '+call(e),u.t);
   u.engage=active?e.i:-1;
   if(!u.men&&react(s,u,active?e:null,P,dt))continue;
   const passing=active&&passContact(s,u,e);
   const pressing=passing||!!(s.battle&&u.men&&active&&u.mode==='push'&&u.path.length&&u.stance==='assault'&&u.sup<46&&s.tasks[u.i]?.duty==='入点'&&u.bound?.go&&dist(u,e)>22);
   const brake=s.battle&&u.men&&u.mode==='push'&&(!pressing&&u.brakeUntil>s.time||!passing&&u.closeUntil>s.time);
   const closing=active&&u.men&&s.battle&&u.mode==='push'&&e&&(dist(u,e)>46||u.contactAt<s.time&&dist(u,e)>22)&&u.stance==='assault'&&u.sup<55;
   if(s.battle&&u.men&&!active&&!observing)divert(s,u);
   const rolling=active&&!u.men&&clearLane(s,u,e);
   if((!active||closing||pressing||rolling)&&!brake&&!observing&&!u.lostLinkAt&&u.path.length&&!waitForSpace(s,u,pass)){
    const oldX=u.x,oldZ=u.z,goal=u.path.at(-1),command=u.mode;
    if(move(u,s.u,dt,unitSpeed(u.k,equipment,doc,s)*speedScale(u)*(rolling?.38:pressing?.30:closing?.67:1)*(u.delayed?.24:1),s.damage,hull,present,!!s.battle)===false){
     const a=s.tasks[u.i];
     if(a){delete a.post;a.next=Math.max(s.time+.2,routeRecord(u)?.recovery?.retry??0);a.retries=(a.retries||0)+1}
     else if(goal&&['move','push'].includes(command)&&!u.infil&&!u.jobSite&&(u.recoveries||0)<3){
      u.retryOrder={goal,command,issuer:u.command16?.id,at:s.time+.45+u.i%5*.15}
     }
     if(!u.reportAt||u.reportAt<s.time){
      log(s,call(u)+(a||u.retryOrder?' 前路不通，正在另选路线':' 无可用路径，请改派'),u.t);u.reportAt=s.time+12
     }
    }
    if(!u.men)strikeTrees(P,s,u,m,oldX,oldZ);
   }else u.v=0;
   const face=target||(!u.men&&s.battle&&e?.men?null:e)||s.u[u.contact];
   let a=face?Math.atan2(face.x-u.x,face.z-u.z):u.yaw;
   u.gun=rotate(u.gun,a,dt*2.2);
   if(!u.men&&active&&Math.abs(diff(u.gun,a))<.04&&!u.cd)fire(s,u,e)
  }
 }
}
