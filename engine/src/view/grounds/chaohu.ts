// SPDX-License-Identifier: GPL-3.0-only
import * as T from 'three'
import type {SurfaceData} from '../../content/surface'
import {chaohuAt} from '../../content/chaohu'
import {streetAsphalt} from '../../content/landscape'

// Remove two automatic roundabout lamps before the emissive pass. Retain
// the first two lane-marking triangles in the mixed close-up block.
export function chaohuLamps(s:SurfaceData,page:string,chunk:number,p:Int16Array){
  if(!chaohuAt(s))return
  if(page==='7882552c447f6a11'&&chunk===7&&p.length===40*9)p.fill(0)
  if(page!=='058cda94653d8feb')return
  if((chunk===3||chunk===4||chunk===9)&&p.length===14*9)p.fill(0)
  if(chunk===8&&p.length===16*9)p.fill(0,18)
}

// Keep the old clipped fan and shoulder vertices exactly coincident with
// the adjoining carriageway. Only replace the original turf/kerb pigment.
export function chaohuPaving(s:SurfaceData,page:string,chunk:number,ink:Uint8Array,parents?:Uint32Array){
  if(page!=='d7276bd282ea2425'||chunk!==13||!chaohuAt(s))return
  const source=(j:number)=>j>=4&&j<10||j>=219&&j<235
  const col=streetAsphalt[0]
  for(let j=0;j<ink.length/12;j++){
    const k=j<475?j:parents?.[(j-475)>>1]
    if(k===undefined||!source(k))continue
    for(let i=12*j;i<12*j+12;i+=4){
      ink[i]=col>>16;ink[i+1]=col>>8;ink[i+2]=col;ink[i+3]=5
    }
  }
}

export function addChaohu(s:SurfaceData,stage:T.Group,material:T.Material){
  const site=chaohuAt(s)
  if(!site)return
  for(const {points,ink,name} of site.parts){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
    geometry.setAttribute('ink',new T.Uint8BufferAttribute(ink,4,true))
    geometry.computeVertexNormals()
    const mesh=new T.Mesh(geometry,material)
    mesh.name=name
    mesh.castShadow=mesh.receiveShadow=true
    stage.add(mesh)
  }
}
