// SPDX-License-Identifier: MIT
import type {SurfaceData} from './surface'
import type {Vec} from './schema'

// On the assembled campus two former press-yard roots intersect the north
// offset shell. The third goes through the low roof in Qilin North. Keep
// the survey row, seed, dimensions and all addresses. Targets are on turf
// outside the active roofs, foot traffic and sports grounds.
const sites=[
  [477,-1080.67,-206.77,-1071,-203.3],
  [8525,-1110.72,-207.78,-1123.2,-209.3],
  [3635,1207.9,-617.5,1203.9,-622.5]
]
const history=new WeakMap<SurfaceData,Map<number,Vec>>()
export const roofTreeOrigins=(s:SurfaceData)=>history.get(s)
export function moveRoofTrees(s:SurfaceData){
  if(!s.datum||!s.west?.court)return
  const before=new Map<number,Vec>(),t=s.trees
  for(const [row,a,b] of archivedFrontage){
    const i=row*6,k=s.cell(a,b),bin=s.forest.get(k)
    if(!bin?.includes(i)||Math.abs(t[i]-a)>.005||Math.abs(t[i+2]-b)>.005)continue
    s.forest.set(k,bin.filter(j=>j!==i))
  }
  for(const [row,a,b,x,z] of [...sites,...doorVerge]){
    const i=row*6
    if(Math.abs(t[i]-a)>.005||Math.abs(t[i+2]-b)>.005)continue
    const from=s.forest.get(s.cell(a,b)),to=s.cell(x,z)
    if(!from?.includes(i)||s.isWet(x,z))continue
    before.set(row,[t[i],t[i+1],t[i+2]])
    if(s.cell(a,b)!==to){
      // WestGrade.survey preserves the old Map, sharing individual bins.
      // Replace both arrays so its signed soil fans retain their ordinal.
      s.forest.set(s.cell(a,b),from.filter(k=>k!==i))
      s.forest.set(to,[...(s.forest.get(to)??[]),i])
    }
    t[i]=x;t[i+2]=z
    t[i+1]=s.height(t[i],t[i+2])
  }
  history.set(s,before)
}

// Campus family of signed tree addresses. Dormitory lanes 621, 643 and 46
// do not support the large speculative crowns on their landing lines.
// The centre of the Chaohu / Zhujiang junction is a low planted bed.
// Keep all survey records searchable without leaving their trunk colliders.
export const archivedFrontage=[
  [13152,-392.7,71.8],
  [1153,-567.7,-643.3],
  [5908,-143.1,-279],
  [15016,853.1,602.4]
] as const
export const doorVerge=[
  [1926,-95.6,-65.5,-98.05,-65],
  [12208,-986.9,-679.3,-985.88,-675.36],
  [13174,-405,-292,-408.23,-291.64]
] as const
