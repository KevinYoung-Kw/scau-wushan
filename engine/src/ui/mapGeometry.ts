// SPDX-License-Identifier: MIT
import {labStairCentres} from '../content/hs2Lab'
import {approachWay} from '../content/streetApproach'
import {poolWay} from '../content/poolSection'
import {chaohuAt} from '../content/chaohu'
import type {SurfaceData} from '../content/surface'
import type {Way,XZ} from '../content/roads'
import type {WorldDef} from '../content/schema'
import type {Basin} from '../content/water'

/** Project the installed surface once. Pairing edges irrespective of winding
 * removes the triangles' interior seams. The remaining cycles form one
 * even-odd path per basin, including islands and banks sharing a vertex. */
export function shoreline({faces}:Basin){
  const edges=new Map<string,Map<string,XZ>>()
  function toggle(a:XZ,b:XZ){
    const k=a.join(),q=b.join()
    let next=edges.get(k)
    if(!next)edges.set(k,next=new Map())
    if(!next.delete(q))next.set(q,b)
    if(!next.size)edges.delete(k)
  }
  for(const face of faces){
    const p=face.map(([x,,z]):XZ=>[x,z])
    for(let i=0;i<3;i++){
      const a=p[i],b=p[(i+1)%3]
      toggle(a,b);toggle(b,a)
    }
  }
  const rings:XZ[][]=[]
  while(edges.size){
    const start=edges.keys().next().value!
    let here=start
    const ring:XZ[]=[]
    do{
      const next=edges.get(here)!,[key,p]=next.entries().next().value!
      next.delete(key)
      if(!next.size)edges.delete(here)
      const reverse=edges.get(key)!
      reverse.delete(here)
      if(!reverse.size)edges.delete(key)
      ring.push(p)
      here=key
    }while(here!==start)
    rings.push(ring)
  }
  return rings
}

/** The low walk in districts/ruting_walk.py leaves the surveyed approaches
 * intact. Draw its diversion around the pavilion from the compiled route,
 * without moving the navigation grid or the intersections on either bank. */
export function mapWay(way:Way,paths:WorldDef['paths'],surface?:SurfaceData):Way{
  const [id,name,width,kind,line]=way
  // At Huashan 45 the old driveway centre crossed the south retaining
  // wall, a flight of steps and a four-metre drop. Terminate it at the
  // east end of the bank (inspection/huashan/walk.ts). Both stairs are
  // fitted to the actual turns, never a chord between OSM endpoints.
  if(surface?.west?.court){
    const pool=poolWay(surface,way)
    if(pool!==way)return pool
    if(chaohuAt(surface)){
      const adjusted=approachWay(way)
      if(adjusted!==way)return adjusted
    }
    const installed=(x:number,z:number,prefix:string)=>
      surface.pages.get(surface.cell(x,z))?.some(r=>r.kind.startsWith(prefix))
    if(id==='755197934.0'&&line.join('/')==='-976.37,-346.44/-923.41,-357.83/-904.61,-358.33/-841.26,-369.76/-834,-369.17'&&
      installed(-983,-345,'hs2-lab-stair-deck'))
      return [id,name,width,kind,[[-957.3,-350.54],...line.slice(1)]]
    if(id==='1062376773.0'&&line.join('/')==='-976.37,-346.44/-988.77,-344.34'&&
        installed(-983,-345,'hs2-lab-stair-deck')){
      const upper=labStairCentres().reverse().map(([x,,z]):XZ=>[x,z])
      return [id,name,1.5,kind,[...upper,line[1]]]
    }
    if(id==='693294867.0'&&line.join('/')==='-999.84,-386.57/-984.87,-391.45/-979.5,-397.27'&&
      installed(-988,-392,'hs2-rise45-treads'))
      return [id,name,1.38,kind,[line[0],[-990.33,-389.67],[-988.141505,-391.525859],
        [-987.143232,-391.851359],[-985.408049,-392.768445],line[2]]]
  }
  if(id!=='693481411.0'||line.length!==14)return way
  const path=paths.find(p=>p.id==='walk.district.ruting.east')?.points
  if(!path)return way
  const station=([u,v]:XZ)=>path.findIndex(([x,,z])=>Math.hypot(x-u,z-v)<.02)
  const a=station(line[5]),b=station(line[9])
  if(a<0||b<=a+1)return way
  const deck=path.slice(a+1,b).map(([x,,z]):XZ=>[x,z])
  return [id,name,width,kind,[...line.slice(0,6),...deck,...line.slice(9)]]
}
