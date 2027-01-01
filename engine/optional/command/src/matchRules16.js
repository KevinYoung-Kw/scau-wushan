// SPDX-License-Identifier: MIT
import {chapters,expanded} from './organization.js';

// Only new games pass through rules(). A checkpoint already contains its
// authoritative rules and its own live balances, including older schedules.
export const rulesVersion=16;
export const sizes=Object.freeze([4,8,12,16,24,32,48]);
export const ROTATION=45,REINFORCE=17;
const campusPoints={4:480,8:900,12:1250,16:1400,24:1500,32:1700,48:2000};

// Seconds and people are simulation units. The five cumulative defender
// limits include replacements. A ticket credit never releases a unit.
const quick=Object.freeze({
 pace:'quick',size:60,groupsPerWing:5,sectorTime:480,holdTime:10,
 capacity:420,grants:Object.freeze([315,315,315,315]),defence:Object.freeze([179,358,448,626,1074]),
 carryFirst:180,overtime:60,interruption:3
});
const realism=Object.freeze({
 pace:'realism',size:156,groupsPerWing:17,sectorTime:1200,holdTime:45,
 // Keep the opening budget. Each captured sector can return up to sixteen
 // squad equivalents. Balances are copied into the match, never recomputed on load.
 capacity:1260,grants:Object.freeze([240,240,240,240]),defence:Object.freeze([510,930,1350,1770,2205]),
 carryFirst:240,carryLater:240,overtime:0,interruption:0
});
export const siegeTerms=pace=>pace==='realism'?realism:quick;
export const areaTerms=Object.freeze({minimumPercent:35,grace:15,points:7,holdTime:20,pointWeight:100,strengthWeight:2});

export const isSiege16=r=>r?.rulesVersion===rulesVersion&&r.victory==='siege';
// Earlier saves also tracked incidental scores in a timed match, and sent
// line bonus messages. These were never part of the timed victory check.
export const scoresZones=r=>r.rulesVersion!==rulesVersion||r.victory==='points';
export const usesAreaClock=r=>r?.rulesVersion===rulesVersion?
 r.victory==='area'||r.victory==='chapter':
 r?.field==='campus'&&r.mode==='control'&&r.exercise==='real'&&r.operation!=='siege';

// The lobby, simulation worker and room authority all rebuild public terms
// from allowed choices. Never spread client-supplied clocks, budgets or flags.
export function rules(config){
 const difficulty=['easy','hard'].includes(config?.difficulty)?config.difficulty:'normal';
 const campus=config?.field==='campus',field=campus?'campus':'lake';
 if(campus&&config.operation==='siege'){
  const {pace,size,groupsPerWing,sectorTime,holdTime,defence}=siegeTerms(config.pace);
  return {rulesVersion,victory:'siege',operation:'siege',pace,field,mode:'control',exercise:'real',
   roster:'battalion',difficulty,size,brigades:size/12,groupsPerWing,armies:3,radius:32,
   limit:sectorTime*defence.length,sectorTime,holdTime,cycles:1,stock:size}
 }

 const size=sizes.includes(config?.size)?config.size:4;
 const line=campus&&expanded(config)&&[16,32,48].includes(size);
 const brigades=line||size>=32?4:size>=16?2:1,armies=size/(4*brigades);
 const mode=['rotate','eliminate'].includes(config?.mode)?config.mode:'control';
 const real=config?.exercise==='real';
 const base={rulesVersion,field,mode,size,difficulty,exercise:real?'real':'standard',
  ...(line?{roster:'battalion'}:{}),brigades,armies,radius:campus?32:20,
  limit:campus?900:240,stock:mode==='eliminate'||real?0:size};
 if(campus&&mode==='control'&&real){
  const id=config.chapter;
  if(line&&Number.isInteger(id)&&chapters[id]?.size===size)
   return {...base,victory:'chapter',chapter:id,limit:chapters[id].limit};
  return {...base,victory:'area'}
 }
 if(mode==='eliminate')return {...base,victory:'eliminate',target:size};
 if(mode==='rotate')return {...base,victory:'points',rotation:campus?90:ROTATION,target:campus?300:90};
 return {...base,victory:'points',target:campus?campusPoints[size]:150}
}
