// SPDX-License-Identifier: GPL-3.0-only
import * as T from 'three'
import type {SurfaceData} from '../../content/surface'
import {fourthFurniture,fourthLamps} from '../../content/fourthFixtures'
import type {StreetLights} from '../lighting/street'

export function addFourthFixtures(s:SurfaceData,stage:T.Group,paint:T.Material,light:StreetLights){
  const data=fourthFurniture(s)
  if(!data)return
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(data.points,3))
  g.setAttribute('ink',new T.Uint8BufferAttribute(data.ink,4,true))
  g.computeBoundingSphere()
  const mesh=new T.Mesh(g,paint)
  mesh.name='教四东坪 · 灯柱和树池'
  mesh.receiveShadow=mesh.castShadow=true
  stage.add(mesh)
  fourthLamps.forEach(([x,z],i)=>light.add({x,y:3.47,z,source:'promenade',ref:'fourth-court/'+i,role:2}))
}

// The L0 page carries an older lawn and a short path buried by the new
// terrace. After horizontal relocation a few long edges interpolate above
// its -0.85 m backing slab. Recess only the underlay's covered ends, never
// the visible bank vertices, surveyed grade, landing or collision mesh.
// All heights are in the same local frame, before the campus datum pass.
export function seatFourthUnderlay(page:string,frame:number[],p:Float32Array,ink:Uint8Array){
  if(page!=='595642edea0d8482')return
  const [,ox,oy,oz,q]=frame
  for(let i=0,k=0;i<p.length;i+=3,k+=4){
    const grass=ink[k]===153&&ink[k+1]===183&&ink[k+2]===97&&ink[k+3]===4
    const oldPath=ink[k]===170&&ink[k+1]===148&&ink[k+2]===122&&ink[k+3]===0
    if(!grass&&!oldPath)continue
    const z=oz+q*p[i+2]
    if(z<552.65||z>628.68)continue
    const x=ox+q*p[i],y=oy+q*p[i+1]
    const east=x-(791.53-(z-577.18)*(.53/32.12))
    if(east<0||east>7.7||y>-.82||y < -2.1)continue
    // A supporting line below the slab. The setback is measured from
    // the two inner toe controls and applies only behind the stonework.
    const limit=-.88-.445*east
    if(y>limit)p[i+1]=(limit-oy)/q
  }
}
