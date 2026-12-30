// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {SurfaceData} from '../../content/surface'
import {poolSection} from '../../content/poolSection'
import {gardenParts} from '../../content/gardenPavilions'

type Part={points:number[],ink:number[],name:string}

function addPart({points,ink,name}:Part,stage:T.Group,paint:T.Material){
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geometry.setAttribute('ink',new T.Uint8BufferAttribute(ink,4,true))
  geometry.computeVertexNormals()
  const mesh=new T.Mesh(geometry,paint)
  mesh.name=name
  mesh.receiveShadow=mesh.castShadow=true
  stage.add(mesh)
}

export function addGardenPavilions(s:SurfaceData,stage:T.Group,paint:T.Material){
  for(const part of gardenParts(s))addPart(part,stage,paint)
}

export function addPoolSection(s:SurfaceData,stage:T.Group,paint:T.Material){
  const part=poolSection(s)
  if(part)addPart(part,stage,paint)
}
