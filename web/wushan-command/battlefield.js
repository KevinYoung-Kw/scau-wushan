import {layout} from './campusLayout.js';
export const LETTERS='ABCDEFGHI';
export const lakePoints=[[-596,-192,'湖西环岛'],[-600,-130,'三教路口'],[-594,-65,'图书馆西']];
export const lakeSectors=[[-759,-241,-641,-95],[-552,-236,-426,-73]];
export const provinces=['西线','中线','东线'];
export const isCampus=r=>r?.field==='campus';
export const pointsFor=r=>isCampus(r)?layout.points:lakePoints;
export const frontFor=(r,army)=>r.armies===2&&army===1?2:army;
export const boundsFor=r=>isCampus(r)?[-1600,-1152,1600,832]:[-880,-470,-160,180];
export const sectorsFor=(r,t)=>isCampus(r)?Array.from({length:r.armies},(_,i)=>layout.sectors[t][frontFor(r,i)]):[lakeSectors[t]];
export const centerPoint=(r,army)=>isCampus(r)?3*frontFor(r,army)+1:army%3;
export const nearPoint=(r,army,team)=>isCampus(r)?centerPoint(r,army)+(team?1:-1):army%3;
export function campusSpawns(r){
 const positions=[];
 for(let t=0;t<2;t++)for(let a=0;a<r.armies;a++){
  const base=frontFor(r,a)*16;
  for(let j=0;j<r.brigades*4;j++)positions.push([...layout.spawns[t][base+j]])
 }
 return positions
}
