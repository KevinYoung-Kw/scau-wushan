// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {librarySolid} from '../content/libraryContactShape'
import {actorHeight} from '../systems/stance'
import type {World} from './world'

type Floor={id:string,y:number}
const near=(x:number,z:number)=>x>=-573&&x<=-420&&z>=-86&&z<=47

function inside(ring:[number,number][],x:number,z:number){
  let hit=false
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[j],[c,d]=ring[i]
    if((b>z)!==(d>z)&&x<a+(c-a)*(z-b)/(d-b))hit=!hit
  }
  return hit
}

const deck=(id:string)=>id.startsWith('surface.ascent-library.')||id.startsWith('surface.library-slab.')
const added=(id:string)=>id.startsWith('surface.library-wall.')||id.startsWith('surface.library-slab.')

// The lower passage and the rear notch also have overhead slabs. Only
// the terrain inside this footprint is sealed off. A player may also
// fit entirely inside a hollow pier without touching any triangle.
export function libraryBlocked(w:World,foot:Vec,hit:Floor|undefined){
  const [x,,z]=foot,s=w.physics.stream?.data
  if(!s||!near(x,z))return false
  if(librarySolid(s,foot))return true
  // A stored safe point may graze a new gate even with its centre clear.
  if(hit&&deck(hit.id)){
    const a=w.actor
    const block=w.physics.standBlocker(foot,['player',a.held??'',a.device?.offhand?.id??''])
    return !!block&&added(block)
  }
  if(!hit?.id.startsWith('surface.ground.'))return false
  const plot=w.defs.get('campus.plot.614119184')?.plot
  return plot?.shape.some(([outer,...holes])=>inside(outer,x,z)&&!holes.some(r=>inside(r,x,z)))&&
    s.levels(x,z).some(t=>t.id.startsWith('surface.architecture-roof-614119184.'))
}

export function libraryArrival(w:World,foot:Vec,held:string[]){
  const [x,y,z]=foot,p=w.physics,s=p.stream?.data
  if(!s||!near(x,z))return
  const ignore=['player',...held],hit=p.support(foot,.04,.07,ignore)
  if(!hit)return
  const clear=(at:Vec)=>!librarySolid(s,at)&&!p.waterAt(at)&&!p.standBlocker(at,ignore,0,.01)
  if(deck(hit.id)){
    // Only an old stance displaced by one of the new fixtures can move.
    // Preserve the same slab and test the sweep against all prior walls.
    const height=actorHeight(w.actor),block=p.standBlocker(foot,ignore,0,0,height)
    if(!(block&&added(block))&&!librarySolid(s,foot))return
    const prior=[...ignore,...(s.pages.get(s.cell(x,z))??[]).map(row=>row.key).filter(added)]
    if(p.standBlocker(foot,prior,0,0,height))return
    for(let i=1;i<=15;i++)for(let j=0;j<16;j++){
      const angle=j*Math.PI/8
      const at:Vec=[x+.1*i*Math.cos(angle),y,z+.1*i*Math.sin(angle)]
      const live=p.support(at,.05,.07,ignore)
      if(!live||!deck(live.id)||Math.abs(live.y-hit.y)>.025)continue
      at[1]=live.y+.015
      if(clear(at)&&p.clearStandingSegment(foot,at,prior,height))return at
    }
  }else{
    if(!hit.id.startsWith('surface.ground.')||!libraryBlocked(w,foot,hit))return
    // A heightless link may target a valid foyer rather than the terrain
    // buried below it. Verify the actual support, not just the atlas.
    for(const t of s.levels(x,z)){
      if(t.y<8.72||t.y>9.22||!deck(t.id))continue
      const at:Vec=[x,t.y+.015,z],live=p.support(at,.05,.07,ignore)
      if(live&&deck(live.id)&&Math.abs(live.y-t.y)<.01&&clear(at))return at
    }
  }
  const south=w.defs.get('campus.library')
  if(!south?.anchor?.travel)return
  const at=w.landing(south).p
  p.ensure(at)
  const live=p.support(at,.05,.07,ignore)
  if(live?.id.startsWith('surface.ground.')&&Math.abs(live.y+.015-at[1])<.01&&clear(at))return at
}
