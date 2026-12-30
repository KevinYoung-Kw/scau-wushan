// SPDX-License-Identifier: MIT
import {reviewTime} from './review15.js';

// Compare the exact same elapsed time, even if one outcome came earlier.
// These are the public score counters. No orders or units from the other
// seat travel to the UI, and a partially recorded log never supplies deltas.
function row(track,at,team){
 if(track?.version!==15||track.sampled||track.from>at||track.at<at)return;
 const last=track.points.findLast(p=>p[0]<=at);
 if(!last)return;
 if(track.kind==='tickets'){
  const flags=track.phases.flatMap(a=>a.flags);
  const secured=flags.filter(f=>f.securedAt!=null&&f.securedAt<=at).length;
  const out=[['蓝方余票',Math.max(0,last[1])],['已扣兵力',last[2]]];
  if(track.from===0&&!track.phases.some(p=>p.partial))out.unshift(['稳固信标',secured]);
  return out
 }
 // A periodic score sample between ticks is not an exact observation.
 if(track.kind==='score'&&last[0]!==at)return;
 const name=track.kind==='held'?'控制点':track.kind==='kills'?'击毁':'积分';
 return [['我方'+name,last[team+1]],['对方'+name,last[2-team]]]
}
export function forkSummary(at,original,current,team){
 if(!original||!current||original.kind!==current.kind||!Number.isFinite(at))return;
 const t=Math.min(original.at,current.at);
 if(!Number.isFinite(t)||t<at)return;
 const a=row(original,t,team),b=row(current,t,team);
 const stats=[];
 if(a&&b)for(const [name,prev] of a){
  const after=b.find(p=>p[0]===name)?.[1];
  if(Number.isFinite(prev)&&Number.isFinite(after))stats.push({name,prev,after})
 }
 return {at,time:t,stats}
}
export function branchLine(point,track,team){
 if(!point)return '';
 const a=forkSummary(point.at,point.source.track,track,team),when=reviewTime(point.at);
 const delta=a?.stats.length?'同刻 '+reviewTime(a.time)+' · 原局 → 接管后　'+
  a.stats.map(p=>p.name+' '+p.prev+' → '+p.after).join('　'):'没有同刻的完整记录';
 return '<div class="fork15"><div><b>'+when+' 接管</b><span>'+delta+'</span></div>'+
  '<button type="button" data-review-undo aria-label="撤回本次接管，返回原局">'+(point.source.end?'返回原战报':'撤回接管')+'</button></div>'
}
