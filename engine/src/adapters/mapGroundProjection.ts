// SPDX-License-Identifier: MIT
import {fourthBounds,fourthVisual} from '../content/fourthCourt'
// Offline map readers only. Keep the same tape as the streamed ground
// through the final soil/entrance/edge pass, including earlier road and
// track splits. A post-drape ordinal alone is NOT a Blender face ID.
import type {Atlas,Page,SurfaceData} from '../content/surface'
import {openGarageApron} from '../view/grounds/terrain'
import {alignJoints} from '../view/joints'
import {fitPitch} from '../view/grounds/pitchFit'
import {trackCurb} from '../view/grounds/curb'
import {groundBackdrop} from '../view/groundBackdrop'
import {pavingUnder} from '../view/botany/paving'
import {allowance,drape} from '../view/botany/ground'
import {trackBed} from '../view/botany/trackBed'
import {roadSurfaces} from '../view/roads'
import {soilFans} from '../view/grounds/soilFans'
import {plantingFor} from './sitePlantings'
import {seatTurf} from '../view/grounds/xiyuanTurf'
import {gradeFragment} from '../view/grounds/gradeFragment'
import {bedJiaosanTurf} from '../view/grounds/hs2Turf'
import {settleGrade} from '../view/grounds/gradeJoins'
import {seatPaifang} from '../content/paifangSurvey'
import {chaohuLamps,chaohuPaving} from '../view/grounds/chaohu'
import {retireGateIsland} from '../view/grounds/gateIsland'
import {fitPassage} from '../view/grounds/yanshanPassage'
import {seatInlays} from '../view/grounds/inlays'
import {channelBanks} from '../view/grounds/channel'
import type {Fragment} from '../view/pageGeometry'

const overlays=new WeakMap<SurfaceData,{atlas:Atlas;overlay:ReturnType<typeof roadSurfaces>}>()

/** Process a whole page in chunk order. The per-page tree budget and
 * source pair table are shared with the browser. Only pass owned buffers. */
export function groundProjection(atlas:Atlas,s:SurfaceData,box:Page,trial?:ReturnType<typeof roadSurfaces>){
  const key=box[11],band=box[0],layers=s.layers,survey=s.west?.survey??s
  let budget=allowance(box[3])
  const planting=plantingFor(atlas)
  const cached=overlays.get(s)
  const overlay=trial??(cached?.atlas===atlas?cached.overlay:roadSurfaces(atlas,true,s))
  if(!trial&&cached?.overlay!==overlay)overlays.set(s,{atlas,overlay})
  return (chunk:number,fragment:number,part:Fragment,position:Int16Array,ink:Uint8Array,
          inspectGrade?:(positions:Readonly<Int16Array>)=>void)=>{
    const [,x,y,z,q]=part
    let parents:Uint32Array|undefined,backdrop=false
    openGarageApron(key,chunk,part,position)
    layers?.elevation?.adjust(key,fragment,position)
    layers?.cuts?.render(key,chunk,fragment,position)
    layers?.roadbed?.render(key,chunk,fragment,position)
    alignJoints(s.shape.joins,position,x,y,z,q)
    layers?.fit?.render(key,chunk,fragment,position,ink)
    fitPitch(key,chunk,part,position,ink)
    if(band===0){
      overlay.stitch(key,chunk,part,position)
      s.alignRoad?.(position,x,y,z,q)
      const relief=layers?.relief
      if(relief?.touches(box[4],box[6],box[7],box[9]))relief.render(survey,position,ink,x,y,z,q)
      const base=groundBackdrop(key,chunk,part,position,ink)
      const covered=pavingUnder(atlas,key,chunk)
      const mesh=base??drape(survey,position,ink,x,y,z,q,budget,layers?.roadbed?.protect(key,chunk,covered)??covered)
      if(!base)budget-=mesh.added
      backdrop=!!base
      const track=trackBed(key,chunk,part,mesh)
      position=track.position;ink=track.ink;parents=track.parents
    }
    const rim=trackCurb(key,chunk,part,position,ink,parents)
    if(rim){position=rim.position;ink=rim.ink;parents=rim.parents}
    const road=overlay.fit(key,chunk,part,position,ink,parents)
    if(road){position=road.position;ink=road.ink;parents=road.parents}
    const source=parents
    if(band<=1||layers?.relief?.entries?.at(key,chunk)){
      const finish=soilFans(survey,key,chunk,fragment,part,position,ink,parents)
      if(finish){position=finish.position;ink=finish.ink;parents=finish.parents}
    }
    seatInlays(atlas,key,chunk,fragment,part,position,ink)
    if(band===0){
      const bank=channelBanks(atlas,key,chunk,fragment,part,position,ink,parents)
      if(bank){position=bank.position;ink=bank.ink;parents=bank.parents}
    }
    seatTurf(atlas,planting,key,chunk,part,position,ink)
    gradeFragment(s.west,part,band,position,ink)
    const seated=settleGrade(atlas,s,key,chunk,fragment,part,position,ink,parents)
    if(seated){position=seated.position;ink=seated.ink;parents=seated.parents}
    // The grade bake signs the unbedded mesh. Inspect that stage before
    // the turf pass updates shared corners in place, as in sitefit capture.
    inspectGrade?.(position)
    if(s.west?.court)bedJiaosanTurf(key,chunk,fragment,part,position,ink,band)
    const passage=s.yanshanPassage&&fitPassage(key,chunk,part,position,ink,parents)
    if(passage){position=passage.position;ink=passage.ink;parents=passage.parents}
    chaohuLamps(s,key,chunk,position)
    chaohuPaving(s,key,chunk,ink,parents)
    retireGateIsland(s,key,chunk,position,parents)
    // Keep the signed local frame available for source-addressed tools.
    // The mounted arch exceeds its 16-bit range, so expose it separately.
    const aligned=seatPaifang(s,key,chunk,part,position,parents,undefined,true)
    const installed=fourthBounds(box[4],box[6],box[7],box[9])?fourthVisual(s,part,aligned):aligned
    return {position,installed,ink,parents,backdrop,source}
  }
}

export const originalFace=(index:number,n:number,parents?:Uint32Array)=>
  index<n?index:parents![(index-n)>>1]
