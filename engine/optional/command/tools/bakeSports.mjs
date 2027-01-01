// SPDX-License-Identifier: MIT
// Bake against the exact mounted terrain. No scene coordinates or page stamps
// are kept in source. Only use signed WSP corners raised through sports slabs.
import {trackFaces} from '../src/trackDetails.js'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages.ts'
import {groundProjection} from '../../../src/adapters/mapGroundProjection.ts'

const {abs,round,min,max,floor}=Math
const paint=new Set([0x326c61,0xbb5842,0xaf4937,0xc6634b])
const inkAt=(c,j)=>(c[j]<<16)|(c[j+1]<<8)|c[j+2]
function sports(c){
 for(let j=0;j<c.length;j+=12)if(!c[j+3]&&paint.has(inkAt(c,j)))return true
 return false
}
function corners(p,i,[,x,y,z,q]){
 const at=k=>[x+p[k]*q,y+p[k+1]*q,z+p[k+2]*q]
 return [at(i),at(i+3),at(i+6)]
}
function cells([a,b,c],put){
 const l=min(a[0],b[0],c[0]),r=max(a[0],b[0],c[0])
 const t=min(a[2],b[2],c[2]),u=max(a[2],b[2],c[2])
 if(r-l>24||u-t>24)return
 for(let x=floor(l/4);x<=r/4;x++)for(let z=floor(t/4);z<=u/4;z++)put(x*65536+z)
}
// Clip the lawn against the three sides of a horizontal slab. Its highest
// point in the actual intersection may be on an edge, not a survey corner.
function crosses(poly,bed){
 for(let i=0;i<3;i++){
  const [x,,z]=bed[i],b=bed[(i+1)%3],dx=b[0]-x,dz=b[2]-z
  const side=p=>(p[0]-x)*dz-(p[2]-z)*dx
  const out=[]
  let p=poly.at(-1),u=side(p)
  for(const q of poly){
   const v=side(q)
   if(u*v<0){
    const t=u/(u-v)
    out.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1]),p[2]+t*(q[2]-p[2])])
   }
   if(v<=0)out.push(q)
   p=q;u=v
  }
  if(out.length<3)return false
  poly=out
 }
 let area=0,top=-Infinity
 for(let i=0;i<poly.length;i++){
  const p=poly[i],q=poly[(i+1)%poly.length]
  area+=p[0]*q[2]-q[0]*p[2]
  top=max(top,p[1])
 }
 return abs(area)>.00001&&top>bed[0][1]-.026
}

export function bakeSports(atlas,surface,root='.'){
 if(!atlas?.pages?.length)return {}
 const pages=new SpatialPages(atlas,root),refs=pages.near(0,0,Infinity).filter(r=>r.level<=1)
 const grid=new Map(),near=new Set(),turf=[],wanted=new Map()
 function project(ref,visit){
  const apply=groundProjection(atlas,surface,ref.bounds)
  for(const b of pages.blocks(ref)){
   if(b.part[5]!==0)continue
   // The reader caches the original unprojected block. Never modify it.
   const {position,ink}=apply(b.chunk,b.fragment,b.part,b.position.slice(),b.ink.slice())
   visit(b,position,ink)
  }
 }
 const track={}
 for(const ref of refs){
  const blocks=pages.blocks(ref)
  if(ref.level===1)for(const b of blocks)if(b.part[5]===0&&trackFaces(b.position,b.ink))
   (track[ref.page]??=[]).push(b.chunk)
  if(!blocks.some(b=>b.part[5]===0&&sports(b.ink)))continue
  project(ref,(b,p,c)=>{
   let touched=false
   for(let i=0,j=0;i<p.length;i+=9,j+=12){
    if(c[j+3]||!paint.has(inkAt(c,j))||p[i+1]!==p[i+4]||p[i+1]!==p[i+7])continue
    const [a,d,e]=corners(p,i,b.part)
    const area=(d[0]-a[0])*(e[2]-a[2])-(e[0]-a[0])*(d[2]-a[2])
    if(abs(area)<.001)continue
    const bed=area>0?[a,d,e]:[a,e,d]
    cells(bed,k=>{
     let set=grid.get(k)
     if(!set)grid.set(k,set=[])
     set.push(bed);touched=true
    })
   }
   if(touched)for(const r of pages.near(b.part[1],b.part[3],32768*b.part[4]+12))if(!r.level)near.add(r)
  })
 }
 // Use the same half-millimetre key on both sides of a page seam.
 const point=(p,i,[,x,y,z,q])=>[round((x+p[i]*q)*2000),round((z+p[i+2]*q)*2000),round((y+p[i+1]*q)*2000)]
 for(const ref of near)project(ref,(b,p,c)=>{
  if(!c.includes(4))return
  turf.push({page:ref.page,chunk:b.chunk,part:b.part,p,c})
  for(let i=0,j=0;i<p.length;i+=9,j+=12){
   if(c[j+3]!==4)continue
   const tri=corners(p,i,b.part),heights=tri.map(v=>v[1]),hi=max(...heights),lo=min(...heights)
   let cap=Infinity
   cells(tri,k=>{
    for(const bed of grid.get(k)||[]){
     const y=bed[0][1]
     if(y<cap&&hi>=y-.026&&lo<=y+.24&&hi<y+2.4&&crosses(tri,bed))cap=y
    }
   })
   if(!Number.isFinite(cap))continue
   for(let k=i;k<i+9;k+=3){
    if(k>=b.position.length||b.ink[k/3*4+3]!==4||b.position[k]!==p[k]||b.position[k+2]!==p[k+2])continue
    const [x,z,from]=point(p,k,b.part),to=point(b.position,k,b.part)[2]
    // Never excavate a bank or infer a height. The original lawn must
    // already be below the wearing course and only the fitted copy above.
    if(from<2000*(cap-.034)||to>2000*(cap-.034)||from-to>4800||from<=to)continue
    const key=[x,z,from].join()
    const limit=Math.min(Math.round(2000*(cap-.034)),wanted.get(key)?.[3]??Infinity)
    if(limit<from)wanted.set(key,[x,z,from,Math.max(to,limit)])
   }
  }
 })
 const out={}
 for(const {page,chunk,part,p,c} of turf){
  const groups=new Map()
  for(let i=0,j=0;i<p.length;i+=3,j+=4){
   if(c[j+3]!==4)continue
   const row=wanted.get(point(p,i,part).join())
   if(!row)continue
   if(!groups.has(row))groups.set(row,[])
   groups.get(row).push(i/3)
  }
  if(groups.size)(out[page]??=[]).push([chunk,p.length/3,
    [...groups].map(([row,indices])=>[...row,...indices])])
 }
 if(JSON.stringify(track).length<=4096)out.track=track
 // A future material change must not turn a cosmetic fix into an unbounded asset.
 return JSON.stringify(out).length<=65536?out:{}
}
