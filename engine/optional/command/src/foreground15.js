// SPDX-License-Identifier: MIT
// Wall time for visible, local, 1x worker games only. The camera still
// uses its much shorter damping interval. Work is always whole 50 ms
// steps and each dispatch competes with orders, saves and planning.
export function foregroundTime(){
 let queued=0,credit=0,wasLive=false;
 const reset=()=>{queued=credit=0;wasLive=false};
 function advance(elapsed,busy){
  if(!Number.isFinite(elapsed)||elapsed<0){reset();return 0}
  // Do not replay time spent on a different page, loading a checkpoint
  // or in a menu. A complete machine suspension is not a catch-up order.
  const dt=!wasLive||elapsed>1?Math.min(elapsed,.05):Math.min(elapsed,.55);
  wasLive=true;
  queued=Math.min(.65,queued+dt);
  // Keep two ticks of scheduling slack. After a hitch recover at most
  // one extra step per five, without ever advancing past elapsed time.
  credit=Math.min(.1,credit+dt*1.2);
  if(busy)return 0;
  const steps=Math.floor(Math.min(queued,credit)*20+1e-8);
  if(steps){
   queued=Math.max(0,queued-.05*steps);
   credit=Math.max(0,credit-.05*steps)
  }
  return steps
 }
 return {advance,reset}
}
