// SPDX-License-Identifier: GPL-3.0-only
// NQ-016, west of the competition hall. Registered facade and ramp piers
// from src/campus/arena/gym.py, lower level from indoor/circulation.py.
// This is an exterior installation. See docs/pool-section.md.
import type {SurfaceData,ContactPage,ContactRow} from './surface'
import type {Vec} from './schema'
import type {Way,XZ} from './roads'
import {updateCosts} from './roadCrossing'

export const poolLower=-4.81
// The campus imports the competition hall at +.10 m, including the end
// nearest the pool. The separate raised canopy walk is not this datum.
export const poolUpper=.10
// The existing glazing is set in 1.60 m from these OSM edges.
// Carry the peripheral columns at .77 m on the rim of the upper slab.
export const poolOutline:XZ[]=[[-66.45,502.2],[17.7,503.5],[46.85,552.5],[46.75,555.35],[-38,555]]
const westPiers=[[-68.52,509.16],[-65.48,521.2],[-60.88,530.02],[-56.85,539],[-51.65,548.11]]
const piers=westPiers.concat(Array.from({length:11},(_,i)=>[-41+i*8,556.69]))
const edges=poolOutline.map(([x,z],i)=>{
  const [a,b]=poolOutline[(i+1)%poolOutline.length],d=Math.hypot(a-x,b-z)
  return {x,z,c:(a-x)/d,s:(b-z)/d,d}
})
const rim=.23
const contour=edges.map(({x,z,c,s},i):XZ=>{
  const prev=edges[(i+edges.length-1)%edges.length]
  const f=rim/(1+prev.c*c+prev.s*s)
  return [x-f*(s+prev.s),z+f*(c+prev.c)]
})
export function poolInside(x:number,z:number,inset=rim){
  return edges.every(a=>(z-a.z)*a.c-(x-a.x)*a.s>=inset)
}
type Vestibule={name:string,points:number[],ink:number[],excavated:number,piers:number[][]}
const geom=new WeakMap<SurfaceData,Vestibule>()
const solids=new WeakMap<ContactPage,Float32Array>()
export const poolSection=(s:SurfaceData)=>geom.get(s)
export const poolFaces=(p:ContactPage)=>solids.get(p)
export const poolDeck='surface.pool-upper.'
export function installPool(s:SurfaceData,attach:(bounds:ContactRow,row:ContactPage)=>void){
  if(!s.datum||s.layers?.geometryHash!=='e74b7c7ef72a54c369af5f9863853078583037fc7ad347261bf22000b94cd5f2'||geom.has(s))return
  const {shape:h}=s
  if(h.step!==2||!s.pages.get(s.cell(-52,520))?.some(r=>r.kind==='wall-built'))return
  const points:number[]=[],ink:number[]=[],base:number[]=[],upper:number[]=[],wall:number[]=[],foot:number[]=[]
  function tri(a:Vec,b:Vec,c:Vec,color:number,hit?:number[]){
    points.push(...a,...b,...c)
    hit?.push(...a,...b,...c)
    for(let i=0;i<3;i++)ink.push(color>>16,color>>8&255,color&255,0)
  }
  function quad(a:Vec,b:Vec,c:Vec,d:Vec,color:number,hit?:number[]){
    tri(a,b,c,color,hit);tri(a,c,d,color,hit)
  }
  const top=poolUpper,low=poolLower,beam=top-.46
  for(const [i,[x,z]] of contour.entries()){
    const [u,w]=contour[(i+1)%contour.length]
    const run=Math.hypot(u-x,w-z),c=(u-x)/run,sn=(w-z)/run
    const at=(t:number,y:number,out=0):Vec=>[x+t*c+sn*out,y,z+t*sn-c*out]
    // Retaining walls continue behind the grade. Horizontal joints remain
    // level as the campus slopes up the north edge from west to east.
    tri([-9,low,529],at(run,low),at(0,low),0xb3b5ae,base)
    tri([-9,top,529],at(run,top),at(0,top),0xbcb9af,upper)
    tri([-9,beam,529],at(0,beam),at(run,beam),0x767a79)
    const n=Math.max(1,Math.round(run/3.05))
    for(let j=0;j<n;j++){
      const a=run*j/n,b=run*(j+1)/n
      const face=(l:number,r:number,y:number,q:number,col:number,t=0,contact?:number[])=>{
        quad(at(l,y,t),at(l,q,t),at(r,q,t),at(r,y,t),col,contact)
      }
      face(a,b,low-.22,beam,([0x999991,0xa4a39b,0x9e9e96])[j%3],0,wall)
      face(a,b,beam,top-.19,0x757875,0,wall)
      face(a,b,top-.19,top,0xd7d4c9,0,wall)
      face(a+.012,a+.035,low,beam,0x70726f,.005)
      // Thin recess in the edge beam and the flashing at the window sill.
      face(a,b,beam+.06,beam+.11,0x535957,.008)
      if(i===4||i===0&&a<38){
        const l=a+.28,r=b-.28
        face(l,r,-1.15,-.56,0x414e53,.014)
        for(let k=0;k<6;k++)face(l,r,-1.12+.094*k,-1.092+.094*k,0x879499,.025)
      }
    }
  }
  // Cut each 2 m cell along the oblique perimeter, keeping the two
  // original terrain triangles outside the facade. A rectangular mask
  // would otherwise leave an invisible shelf through the lower level.
  let excavated=0
  const skirt:number[]=[]
  function keepTerrain(poly:Vec[]){
    const result:number[]=[]
    for(const {x,z,c,s:sn} of edges){
      const dist=(a:Vec)=>(a[2]-z)*c-(a[0]-x)*sn-rim
      const next:Vec[]=[],rest:Vec[]=[]
      let a=poly.at(-1)!
      for(const b of poly){
        const u=dist(a),v=dist(b)
        if(u*v<0){
          const t=u/(u-v)
          const hit:Vec=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]
          next.push(hit);rest.push(hit)
        }
        if(v>=0)next.push(b)
        if(v<=0)rest.push(b)
        a=b
      }
      for(let j=2;j<rest.length;j++){
        const [x,,z]=rest[0],[u,,w]=rest[j-1],[v,,t]=rest[j]
        if(Math.abs((u-x)*(t-z)-(v-x)*(w-z))>1e-7)
          result.push(...rest[0],...rest[j-1],...rest[j])
      }
      poly=next
      if(poly.length<3)return
    }
    return result
  }
  for(let x=-68;x<=46;x+=2)for(let z=502;z<556;z+=2){
    const at=(u:number,v:number):Vec=>[u,s.height(u,v),v]
    const a=at(x,z),b=at(x,z+2),c=at(x+2,z),d=at(x+2,z+2)
    const first=keepTerrain([a,b,c]),second=keepTerrain([c,b,d])
    if(!first&&!second)continue
    const k=(z-h.z)/2*(s.cols-1)+(x-h.x)/2
    if(s.omitted(k))throw Error('Unexpected opening below pool '+k)
    s.gaps[k>>3]|=1<<(k&7)
    skirt.push(...(first??[...a,...b,...c]),...(second??[...c,...b,...d]))
    excavated++
  }
  // Surveyed centres of the separate south and west gallery. Its western
  // legs follow the historic approach, not the main level terrace.
  const foundations=piers.map(([x,z],j)=>{
    const west=j<westPiers.length,r=west?.377:.319
    const at=(k:number,y:number):Vec=>[x+r*Math.cos(Math.PI*k/8),y,z+r*Math.sin(Math.PI*k/8)]
    const a=Array.from({length:16},(_,k)=>at(k,0)).map(([u,,w])=>s.height(u,w))
    const bottom=Math.min(...a)-.22,cap=Math.max(...a,west?-10:.13)+.145
    for(let k=0;k<16;k++){
      quad(at(k,bottom),at(k,cap),at(k+1,cap),at(k+1,bottom),0xb6b6af,foot)
      tri([x,cap,z],at(k+1,cap),at(k,cap),0xd4d0c6,foot)
    }
    return [x,z,bottom,cap]
  })
  for(const [kind,group,support] of [['pool-upper',upper,true],['pool-lower',base,true],
    ['pool-grade',skirt,true],['pool-retaining',wall,false],['pool-piers',foot,false]] as const){
    const row={key:'surface.'+kind+'.-1.16',x:-h.tile,z:16*h.tile,kind,length:group.length/9,offset:0,support}
    solids.set(row,Float32Array.from(group))
    attach([-1,16,kind,row.length,-70,502,48,558],row)
  }
  walkGallery(s)
  geom.set(s,{name:'南区 · 游泳馆半地下层与外廊',points,ink,excavated,piers:foundations})
}

// The former polyline runs along the line of posts at z=501.44 and
// crosses its return railing at x=39.94. Keep the east junction and
// the two western approaches. Only unpack this on the matching atlas.
const northWalk:XZ[]=[[-86.02,499.91],[-67.92,499.99],[-18.26,500.21],[-16.91,501.66],
  [10,501.66],[14.5,502.24],[15,502.24],[17.85,502.24],[19.38,501.69],
  [19.38,499.24],[42.38,499.24],[48.75,499.24],[50.94,497.71]]
const turn:XZ[]=[[14.5,502.24],[14.5,494.3],[12.51,490.05]]
function corridor(way:Way){
  const [id,,,,line]=way
  if(id==='1492101754.0'&&line.join('/')==='-86.02,499.91/-67.92,499.99/-18.26,500.21/-16.91,501.66/19.38,501.69/42.38,501.82/50.94,497.71')return northWalk
  if(id==='1492101765.0'&&line.join('/')==='19.38,501.69/12.51,490.05')return turn
}
export function poolWay(s:SurfaceData,way:Way):Way{
  const path=geom.has(s)&&corridor(way)
  return path?[way[0],way[1],way[2],way[3],path.map(([x,z]):XZ=>[x,z])]:way
}

function walkGallery(s:SurfaceData){
  const g=s.roads
  if(!g?.walk||g.meta.roads.filter(corridor).length!==2)return
  // The central path goes THROUGH the canopy, not across its guard
  // rail. Do not set a vehicle cost or modify the original road atlas.
  const {cells,centres}=g.walk
  for(const axis of [northWalk.slice(4),turn]){
    for(let j=1;j<axis.length;j++){
      const [x,z]=axis[j-1],[a,b]=axis[j],n=Math.ceil(Math.hypot(a-x,b-z)*4)
      for(let i=0;i<=n;i++){
        const u=x+(a-x)*i/n,v=z+(b-z)*i/n,k=g.cell(u,v)
        if(k<0||g.cost[k]&63||s.isWet(u,v))continue
        if(!s.levels(u,v).some(p=>p.id.startsWith('surface.ground.')&&Math.abs(p.y-s.height(u,v))<.03))continue
        cells.set(k,17)
        if(v===499.24||v===502.24)centres.set(k,v)
      }
    }
  }
  g.walk.portals=updateCosts(g,cells,true)
}
