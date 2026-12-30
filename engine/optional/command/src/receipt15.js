// SPDX-License-Identifier: MIT
// Snapshot the local player's public eligibility at issue time. A room can
// advance before an acknowledgement so always prefer its accepted count.
export function marchReceipt(P,s,team,o,equipment){
 const totals=new Map(),clear=new Map();
 const add=label=>totals.set(label,1+(totals.get(label)||0));
 let expected=0,assignedLater=0;
 const ids=new Set(o.ids);
 for(const i of ids){
  const u=s.u[i];
  if(!u||u.t!==team||u.hidden||u.out){add('不可用');continue}
  const later=u.dead&&s.battle&&(o.action==='replace'?o.includeWaiting===true:u.later15);
  if(u.dead&&!later){add(u.entry||u.heldBack?'待进场':'待进场或补员');continue}
  if(u.jobSite||u.infil){add('正执行专项任务');continue}
  if(o.action==='pause'){
   if(!u.orders15?.length||u.paused15){add('无进行中路线');continue}
  }else{
   const steps=o.action==='resume'?u.paused15&&u.orders15:o.steps;
   if(!steps?.length){add('无暂停路线');continue}
   const key=o.action==='replace'?u.k:'r'+i;
   if(!clear.has(key))clear.set(key,steps.every(a=>P.clear(a.x,a.z,equipment[u.k].r)));
   if(!clear.get(key)){add('途经点净空不足');continue}
  }
  if(later)assignedLater++;
  expected++
 }
 const details=[...totals].map(([label,n])=>n+' 队'+label);
 const verb=o.action==='pause'?'暂停 · 保留余程':o.action==='resume'?'恢复余程':'受令 · '+o.steps.length+' 站';
 return count=>{
  if(count!==expected)return count+' / '+ids.size+' 队'+verb+' · 状态已变化，请复核令簿';
  const admitted=count-assignedLater;
  if(assignedLater){
   const status=o.action==='pause'?'入场待命':'入场接令';
   return [...(admitted?[admitted+' 队'+verb]:[]),assignedLater+' 队'+status,...details].join(' · ')
  }
  return [count?count+' 队'+verb:'没有分队改令',...details].join(' · ')
 }
}
