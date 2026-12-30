// SPDX-License-Identifier: GPL-3.0-only
import {fourthWorldActive,fourthPlan} from './fourthCourt'
import type {XZ} from './roads'
import type {WorldDef} from './schema'
import profiles from './campusAnnexes.json'

// Building 4 is one registered plot. The three detached auditoria and
// tower are already in the 3D assembly, outside its one mapped wing.
// Retain the signed plot, its single destination and the existing solids.
export function campusAnnexes(def:WorldDef){
  if(def.id!=='campus'||def.atlas?.source!=='d6991615be2ba2b407329827e34f15ae2f6de513')return []
  const byId=new Map(def.entities.filter(e=>e.plot).map(e=>[e.id,e.plot!]))
  const rings:XZ[][]=[]
  for(const a of profiles){
    const plot=byId.get(a.host)
    if(plot?.shape.length===1&&!byId.has('campus.plot.'+a.key))rings.push(fourthWorldActive(def)?a.ring.map(([x,z])=>fourthPlan(x,z)):a.ring as XZ[])
  }
  return rings
}
