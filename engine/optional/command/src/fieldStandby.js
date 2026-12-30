// SPDX-License-Identifier: MIT
import {laneDraws} from './fieldLanes.js'
import * as T from 'three'
import {fieldPatch} from './fieldPlate.js'

// The host owns all render cuts and contact. A legacy field can sit below
// the current lawn while its site streams. Use just the surveyed surfaces
// during that gap, with the same projected texels as the aerial and radar.
function surface({width,height,left,top,w,h},bands){
 const positions=[],uv=[],indices=[]
 for(const b of bands){
  const [x,z,u,v,y]=b.map(n=>n/1000),i=positions.length/3
  for(const [a,c] of [[x,z],[x,v],[u,v],[u,z]]){
   positions.push(a,y,c)
   uv.push(((a+1600)/3200*width-left)/w,1-((c+1152)/1984*height-top)/h)
  }
  indices.push(i,i+1,i+2,i,i+2,i+3)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.BufferAttribute(new Float32Array(positions),3))
 g.setAttribute('uv',new T.BufferAttribute(new Float32Array(uv),2))
 g.setIndex(indices)
 return g
}
export function fieldStandby(view,sheet,fade){
 const {scene,landscape:land,sky}=view
 if(!sheet?.sites||!land?.models?.slots||
    new URLSearchParams(globalThis.location?.search).get('commandStandby')==='0')return
 const sites=[]
 for(const slot of land.models.slots){
  const spec=sheet.sites[slot.record.asset]
  if(!spec?.sha256||spec.sha256!==slot.record.sha256||!Array.isArray(spec.bands)||!spec.bands.length)continue
  if(!spec.bands.every(b=>Array.isArray(b)&&b.length===5&&b.every(Number.isSafeInteger)&&b[0]<b[2]&&b[1]<b[3]))continue
  sites.push({slot,spec})
 }
 if(!sites.length)return
 const tile=fieldPatch()
 if(!tile)return
 const map=new T.Texture(tile)
 map.needsUpdate=true
 map.colorSpace=T.SRGBColorSpace
 map.minFilter=T.LinearFilter
 map.generateMipmaps=false
 const mat=new T.MeshBasicMaterial({map,alphaTest:.5})
 fade?.use?.(mat)
 for(const site of sites){
  const mesh=site.mesh=new T.Mesh(surface(sheet,site.spec.bands),mat)
  mesh.name='Wushan / field standby / '+site.slot.record.asset
  mesh.matrixAutoUpdate=false
  mesh.visible=false
  mesh.raycast=()=>{}
  scene.add(mesh)
 }
 const lanes=laneDraws(view,sites)
 return {
  sync(active){
   const show=active&&land.stage?.visible!==false
   for(const {slot,mesh} of sites)mesh.visible=!!show&&!slot.visible&&!slot.shell?.visible
   lanes?.sync(show)
   const t=sky?.day??1
   mat.color.setRGB(.24+.78*t,.34+.667*t,.49+.492*t)
  },
  dispose(){
   lanes?.dispose()
   for(const {mesh} of sites){mesh.removeFromParent();mesh.geometry.dispose()}
   mat.dispose();map.dispose()
  }
 }
}
