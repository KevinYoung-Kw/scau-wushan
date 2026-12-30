// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {SurfaceData} from '../../content/surface'
import {islandAt,gateIsland} from '../../content/gateIsland'

// Full-page keys include the compressed source digest. These four
// ranges contain the old soil, kerb, foliage and flowers at all three
// levels of detail. Keep page offsets and original face IDs stable.
export function retireGateIsland(s:SurfaceData,page:string,chunk:number,p:Int16Array,parents?:Uint32Array){
  if(!islandAt(s))return
  let first=0,end=0
  if(page==='954e7bfadafd651a'&&chunk===20){first=39;end=51}
  else if(page==='9b9464fd4c95b1cb'&&chunk===13){first=1926;end=2310}
  else if(page==='68e420c3e92f2cb0'&&chunk===15)end=26
  else if(page==='68e420c3e92f2cb0'&&chunk===22)end=720
  else return
  const collapse=(face:number)=>{
    const j=face*9
    p.copyWithin(j+3,j,j+3)
    p.copyWithin(j+6,j,j+3)
  }
  for(let i=first;i<end;i++)collapse(i)
  if(parents){
    const base=p.length/9-parents.length*2
    for(let i=0;i<parents.length;i++)if(parents[i]>=first&&parents[i]<end){
      collapse(base+i*2);collapse(base+i*2+1)
    }
  }
}

export function gateFlowers(s:SurfaceData){
  const site=islandAt(s)
  if(!site)return
  const {x,z}=gateIsland,points=site.points.slice(),ink=site.ink.slice()
  // Stagger low clumps on the slope. The centre stays clear of the lamp.
  const tone=[0x637f36,0x79954b,0x506b2d,0x85984a,0x4d713b]
  for(let band=0;band<6;band++){
    const d=.525+band*.332,count=10+band*6
    for(let i=0;i<count;i++){
      const a=(i+band*.5)*2*Math.PI/count,u=x+Math.cos(a)*d,v=z+Math.sin(a)*d
      const h=site.top-.03+.148*(2.39-d)/2.07
      const peak=h+.145+.046*Math.sin(19*a+d)
      const leaf=(j:number)=>[u+.243*Math.cos(j*1.0472+a),h-.026,v+.243*Math.sin(j*1.0472+a)]
      for(let j=0;j<6;j++){
        const c=band===3&&i%3!==1?0xd9c79c:tone[(i+band+(j>>1))%tone.length]
        points.push(...leaf(j),u,peak,v,...leaf(j+1))
        for(let k=0;k<3;k++)ink.push(c>>16,c>>8&255,c&255,0)
      }
    }
  }
  return {points,ink}
}

export function addGateIsland(s:SurfaceData,stage:T.Group,material:T.Material){
  const meshData=gateFlowers(s)
  if(!meshData)return
  const {points,ink}=meshData
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geometry.setAttribute('ink',new T.Uint8BufferAttribute(ink,4,true))
  geometry.computeVertexNormals()
  const mesh=new T.Mesh(geometry,material)
  mesh.name='校门内 · 岳洲路花台'
  mesh.castShadow=mesh.receiveShadow=true
  stage.add(mesh)
}
