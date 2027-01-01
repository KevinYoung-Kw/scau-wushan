// SPDX-License-Identifier: MIT
import {authorize16,receipt16} from './orderAuthority16.js';
import {note} from './operations.js';
import {dispatch} from './directives.js';
import {itinerary,receiveMarch} from './marchOrders15.js';
import {sectorOrders,infiltrate} from './siege.js';
import {buildOrder} from './earthworks.js';
import {construct} from './fieldworks.js';
import {expedite} from './resupply.js';
import {airOrder} from './aviation.js';
import {callArtillery} from './wargame.js';
import {record} from './rules.js';
import {deploySmoke} from './tactics.js';
import {setDefense} from './airCombat.js';

const entryNames={
 move:'机动',push:'推进',return:'返回',hold:'驻守',target:'指定目标',breach:'破障',
 deploy:'调整部署',build:'工程任务',infil:'信标任务'
};

// All paths (worker, offline replay, room and computer) use this gateway.
// The two callers are capabilities. Passing "assigned" or "automatic" in
// a wire message never makes it a staff request. Local movement/steering
// continues the existing intent and cannot mint a new player receipt.
export function commandGateway16({P,equipment,hull,baseOrder,cancel,log,sight,call,enlistAt}){
 const order=(s,t,o)=>issue(s,t,o,false);
 const automate=(s,t,o)=>issue(s,t,o,true);
 // Reinforcements receive the original signature. Neither joins nor
 // route corrections are counted as a new decision by the commander.
 function deliver(s,u){
  const before=s.stats[u.t].orders;
  const signature={id:u.command16?.id,issued:u.command16?.issued};
  receiveMarch(P,s,u,equipment,cmd=>issue(s,u.t,cmd,false,signature),log,call);
  s.stats[u.t].orders=before
 }
 function issue(s,t,raw,automatic,signature){
  const o=authorize16(s,t,raw,automatic);
  if(!o)return 0;
  P.use(s);
  const {ids}=o;
  if(o.mode==='itinerary'){
   const before=s.stats[t].orders;
   const shared={units:new Set()},waitingUnits=receipt16(s,t,o,false,shared);
   const count=itinerary(P,s,t,o,equipment,cmd=>issue(s,t,cmd,false,shared),waitingUnits.accept);
   waitingUnits.commit();
   // A single signature is one player decision even for eight legs.
   s.stats[t].orders=before+Number(count>0);
   if(count){
    const num=o.action==='replace'?('令 '+s.book15[t]):'令簿';
    const units=[...shared.units];
    const waiting=o.action==='replace'?units.filter(u=>u.later15?.serial===s.book15[t]).length:0;
    const detail=o.action==='pause'?'暂停，保留余程':o.action==='resume'?'继续行军':waiting?'接收路线，含 '+waiting+' 队入场接令':'接收新路线';
    note(s,t,num+' · '+count+' 队'+detail,log,units)
   }
   return count
  }
  if(o.mode==='work'){const ok=construct(s,t,o,log);s.stats[t].orders+=ok;return ok}
  if(o.mode==='rush')return expedite(s,t,o,log);
  if(o.mode==='air')return airOrder(s,t,o,log);
  if(o.mode==='artillery'){const n=callArtillery(s,t,o,P,log,record);if(n>0)s.stats[t].orders++;return n}
  if(o.mode==='smoke'){const n=deploySmoke(s,t,ids,P,log,call);if(n>0){s.stats[t].orders++;sight(s,true)}return n}
  if(o.mode==='defense')return setDefense(s,t,ids,o.action==='guard'?true:o.action==='auto'?false:null,log);
  const receipt=receipt16(s,t,o,automatic,signature);
  const task=job=>dispatch(s,t,job,baseOrder,P,hull,equipment,cancel,log,receipt.accept);
  let n;
  if(o.mode==='build'||o.mode==='infil'){
   // An automatically chosen engineer may not be the placeholder ID in
   // the request. Only record the actual worker accepted by the simulator.
   const send=(state,side,job)=>{
    const selected=[];
    const count=baseOrder(state,side,job,selected);
    for(const id of selected)receipt.accept(state.u[id]);
    return count
   };
   n=o.mode==='build'?buildOrder(P,s,t,o,send,cancel,log):infiltrate(s,t,o,send,log)
  }else if(s.battle&&o.mode==='front')n=sectorOrders(s,t,o,task,log);
  else n=task(o);
  if(n>0){
   receipt.commit();
   // Drawn lines, standing tasks and stance changes already record their
   // own summaries. A waypoint edit is recorded exactly once by its owner.
   if(!automatic&&!signature&&entryNames[o.mode]&&receipt.accepted.size){
    const action=(o.queue===true?'追加':'')+entryNames[o.mode];
    const units=[...receipt.accepted];
    note(s,t,(units.length===1?call(units[0]):units.length+' 队')+' · '+action,null,units)
   }
   if(o.mode==='deploy'&&s.sight){for(const u of receipt.accepted)enlistAt(s,u);sight(s)}
   s.stats[t].orders++
  }
  return n
 }
 return {order,automate,deliver}
}
