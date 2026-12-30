// SPDX-License-Identifier: MIT
import type {Vec} from './schema'
import type {SurfaceData} from './surface'

/** Keep the four approach routes on the same decks as the live arrivals.
 * The surveyed path has a short approach on bare earth, a timber walk and
 * (for the pavilion) a stepped stone floor. Never snap to the lake shelf
 * or to a lower face of the steps where several levels share one XZ. */
export function rutingWalk(surface:SurfaceData,points:Vec[]):Vec[]{
  if(!surface.datum)return points
  return points.map(([x,y,z],i):Vec=>{
    const levels=surface.levels(x,z)
    const allowed=i<3?'surface.ground.':'surface.districts-ruting-'
    const floor=levels.filter(l=>l.id.startsWith(allowed)&&Math.abs(l.y-y)<.24)
      .sort((a,b)=>Math.abs(a.y-y)-Math.abs(b.y-y))[0]
    return [x,floor?.y??y,z]
  })
}
