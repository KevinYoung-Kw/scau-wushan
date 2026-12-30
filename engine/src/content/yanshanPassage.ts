// SPDX-License-Identifier: MIT
import type {Vec} from './schema'
import type {XZ} from './roads'
import type {ContactPage,ContactRow,SurfaceData} from './surface'
import {updateCosts} from './roadCrossing'

// OSM way 914297533, service / tunnel=yes / layer=-1, crosses building
// 914297532 (YS-009). The asphalt and 6.8% grade are already in the survey.
// Use its estimated 5 m width and keep the soffit below the floor band at
// y=4.56. The opening and lining are modelled, not measured clearance.
const left=68.7,right=73.7,top=4.44,north=-499.04,south=-475.38
export const passageDashes=Array.from({length:6},(_,i):XZ[]=>{
  const x=(left+right)/2,z=north+(south-north)*(i+.5)/6
  return [[x,z-1],[x,z+1]]
})
export const lining:Vec[][]=[
  [[left,-1,north],[left,top,north],[left,top,south],[left,-1,south]],
  [[right,-1,south],[right,top,south],[right,top,north],[right,-1,north]],
  [[left,top,north],[right,top,north],[right,top,south],[left,top,south]]
]
export const panel=([a,b,c,d]:Vec[])=>[a,b,c,a,c,d]

// Split a wall triangle into the exterior pieces of three half-planes.
// Vertical wall/window faces only. Do not touch the road, roof or columns.
export function clipPortal(face:Vec[]){
  if(!face.every(p=>Math.abs(p[2]+498.93)<.21)&&!face.every(p=>Math.abs(p[2]+475.45)<.1))return
  if(face.every(p=>p[0]<=left)||face.every(p=>p[0]>=right)||face.every(p=>p[1]>=top))return
  const keep:Vec[][]=[]
  let poly=face
  for(const [axis,plane,sign] of [[1,top,1],[0,left,-1],[0,right,1]]){
    const outside:Vec[]=[],inside:Vec[]=[]
    let a=poly.at(-1)!
    for(const b of poly){
      const u=sign*(a[axis]-plane),v=sign*(b[axis]-plane)
      if(u*v<0){
        const q=a.map((n,i)=>n+(b[i]-n)*u/(u-v)) as Vec
        outside.push(q);inside.push(q)
      }
      if(v>=0)outside.push(b)
      if(v<=0)inside.push(b)
      a=b
    }
    for(let i=2;i<outside.length;i++)keep.push([outside[0],outside[i-1],outside[i]])
    poly=inside
    if(poly.length<3)break
  }
  return keep
}

const walls=new Set(['wall-ground.1.-16','wall-ground.4.-16','wall-ground.2.-15',
  'wall-walls.1.-16','wall-walls.2.-16','wall-walls.4.-16','wall-walls.2.-15'].map(k=>'surface.'+k))
export function mountPassage(s:SurfaceData,attach:(bounds:ContactRow,row:ContactPage)=>void){
  const g=s.roads
  if(!g||s.layers?.contactHash!=='ace3d87bafe448da4038c346078cdb255c5dc60791b66d6b9aea1290c7592236'||
    s.layers.geometryHash!=='e74b7c7ef72a54c369af5f9863853078583037fc7ad347261bf22000b94cd5f2'||
    !s.layers.elevation||s.layers.roadbed?.spec.navigation!=='7d68f7bccc605239c4c990b42240f300e2a6eee16757534102873a6aa8c32ef0')return
  const way=g.meta.roads.find(r=>r[0]==='914297533.0')
  if(way?.[2]!==5||way[4].join('/')!=='71.53,-423.74/71.03,-521.37')return
  const changes=new Map<number,number>(),pages=new Map<ContactPage,Float32Array>()
  // The three full metre cells leave over a metre to either jamb. Retain
  // both shoulders and every neighbouring building, stair and garden cell.
  for(let z=-500;z<=-475;z++)for(let x=70;x<=72;x++){
    if(s.isWet(x,z)||Math.abs(s.height(x,z)-s.height(x,z-1))>.1)return
    changes.set(g.cell(x,z),x===71?10:12)
  }
  for(const z of [north,south])for(const row of s.pages.get(s.cell(71,z))??[]){
    if(!walls.has(row.key)||pages.has(row))continue
    const v=s.triangles(row),out:number[]=[]
    for(let i=0;i<v.length;i+=9){
      const face=[i,i+3,i+6].map((j):Vec=>[v[j],v[j+1],v[j+2]])
      for(const t of clipPortal(face)??[face])for(const p of t)out.push(...p)
    }
    if(!out.length)return
    pages.set(row,new Float32Array(out))
  }
  if(pages.size!==walls.size)return
  const kind='yanshan-passage',length=lining.length*2
  const row={kind,key:'surface.'+kind+'.2.-16',x:64,z:-512,offset:0,length}
  pages.set(row,new Float32Array(lining.flatMap(panel).flat()))
  attach([2,-16,kind,length,left,north,right,south],row)
  updateCosts(g,changes)
  return pages
}
