// SPDX-License-Identifier: MIT
import type {WorldDef,Entity} from './schema'
import type {SurfaceData} from './surface'
import {gateSurvey} from './gateIsland'

// Songshan approaches 244 and 299. Six fixed stones with no state, triggers or actions.
// Bind these to the installed site with the other local geometry. Keep
// the authored packs and all historical checkpoint parents unchanged.
const stones:Entity[]=[
  {"id":"porch.ss.244.1","name":"嵩山 SS-029 楼外梯脚 · 衔接第1级（模型估配）","p":[-113.477764,4.7045,-18.760078],"body":{"mode":"fixed","shape":"box","size":[1.34,0.509,0.31],"rotation":[0,-1.36289754,0],"surface":"stone"},"view":{"kind":"box","color":"#c9c1b5"}},
  {"id":"porch.ss.244.2","name":"嵩山 SS-029 楼外梯脚 · 衔接第2级（模型估配）","p":[-113.781089,4.629,-18.696093],"body":{"mode":"fixed","shape":"box","size":[1.34,0.358,0.31],"rotation":[0,-1.36289754,0],"surface":"stone"},"view":{"kind":"box","color":"#c9c1b5"}},
  {"id":"porch.ss.299.1","name":"嵩山 SS-055 楼外梯脚 · 衔接第1级（模型估配）","p":[-44.806368,1.051,-49.262742],"body":{"mode":"fixed","shape":"box","size":[1.34,0.822,0.31],"rotation":[0,1.79030663,0],"surface":"stone"},"view":{"kind":"box","color":"#c9c1b5"}},
  {"id":"porch.ss.299.2","name":"嵩山 SS-055 楼外梯脚 · 衔接第2级（模型估配）","p":[-44.503806,0.962,-49.330245],"body":{"mode":"fixed","shape":"box","size":[1.34,0.644,0.31],"rotation":[0,1.79030663,0],"surface":"stone"},"view":{"kind":"box","color":"#c9c1b5"}},
  {"id":"porch.ss.299.3","name":"嵩山 SS-055 楼外梯脚 · 衔接第3级（模型估配）","p":[-44.201245,0.873,-49.397748],"body":{"mode":"fixed","shape":"box","size":[1.34,0.466,0.31],"rotation":[0,1.79030663,0],"surface":"stone"},"view":{"kind":"box","color":"#c9c1b5"}},
  {"id":"porch.ss.299.4","name":"嵩山 SS-055 楼外梯脚 · 衔接第4级（模型估配）","p":[-43.898684,0.784,-49.465251],"body":{"mode":"fixed","shape":"box","size":[1.34,0.288,0.31],"rotation":[0,1.79030663,0],"surface":"stone"},"view":{"kind":"box","color":"#c9c1b5"}},
]

export function mountPorchSteps(def:WorldDef,s?:SurfaceData):WorldDef{
  if(!s?.datum||def.id!=='campus'||def.atlas?.geometry.sha256!==gateSurvey||!s.west?.court)return def
  if(def.entities.some(e=>e.id.startsWith('porch.ss.')))return def
  const at=def.entities.findIndex(e=>e.id==='district.qilin31.south')
  if(at<0||!def.entities.some(e=>e.id==='campus.plot.966503340'))return def
  // Preserve body creation order across the browser and the offline build.
  const entities=def.entities.slice()
  entities.splice(at,0,...structuredClone(stones))
  return {...def,entities}
}
