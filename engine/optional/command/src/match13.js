import {reviewTick,reviewTrack} from './review15.js';
// Fixed-step authority. Its request clock is the game clock, never a wall timer.
export function setAutonomy(s,team,enabled){
 if(!enabled)return;
 s.brain[team]=0;
 // Toggling delegation is independent of hand-authored orders. Release
 // selected units explicitly with a front order instead of clearing every
 // manual hold on this side, including unspawned reserve squads.
 if(s.battle)s.battle.review[team]=0;
}
export function checkpoint(B,s,team,auto,review15){
 // Clone state and scheduler together. A job references a unit in s.u.
 return {version:13,s,team,auto,routes:B.routeState(s),...(review15?{review15}:{})}
}
export function resumeCheckpoint(B,save){
 if(!save||save.version!==13||![0,1].includes(save.team)||!Array.isArray(save.s?.u)||
    save.s.u.length!==2*save.s.rules.size||!Number.isFinite(save.s.time))throw Error('无法读取此版本存档');
 B.restoreRoutes(save.s,save.routes);
 return save.s
}
// Main thread and worker share one entry point for the authority and
// its journal. The checkpoint owns both, even for a partial review.
export function openMatch(B,config,save){
 const team=save?.team??config.team??0,s=save?resumeCheckpoint(B,save):B.init(config);
 return {s,team,track:save?.review15||reviewTrack(s)}
}
export function matchEngine(B,config,save){
 const {s,team,track}=openMatch(B,config,save);
 let auto=!!save?.auto,lastBackup=s.time;
 function perform(op,catchup=false){
  const at=s.time,times=[];
  let count=0,gate=null;
  if(op.kind==='advance'){
   const mode=auto?2:team?3:1;
   for(let i=0;i<op.n&&s.win<0;i++){
    const phase=s.battle?.phase,a=performance.now();
    B.step(s,.05,mode);reviewTick(track,s);times.push(performance.now()-a);
    if(!catchup&&phase!==s.battle?.phase&&s.win<0){
     const cut=checkpoint(B,s,team,auto,track);
     gate=i+1===op.n?cut:structuredClone(cut)
    }
   }
  }else if(op.kind==='pump')B.pump(s);
  else if(op.kind==='auto'){auto=op.enabled;setAutonomy(s,team,auto)}
  else if(op.kind==='order')count=B.order(s,team,op.order);
  if(catchup)return;
  const snapshot=!!gate||op.kind==='save'||s.time-lastBackup>=45&&s.win<0;
  if(snapshot)lastBackup=s.time;
  const save=snapshot?checkpoint(B,s,team,auto,track):undefined;
  const view=op.kind!=='save'?B.perspective(s,team):undefined;
  return {view,count,auto,at,times,save,gate,finalReview:s.win>=0?track:undefined,metrics:B.metrics(s),pending:B.pendingCount(s)}
 }
 return {perform,s,track,get auto(){return auto}}
}
