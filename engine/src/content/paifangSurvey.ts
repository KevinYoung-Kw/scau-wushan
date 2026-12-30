// SPDX-License-Identifier: GPL-3.0-only
// The two lift_gate nodes at z=540 describe barriers, not the six-column
// arch. The gate roof, flanking trees, exterior pot rows, zebra crossing
// and the 2019-09-30 ground panorama agree on the earlier street section.
import type {ContactPage,SurfaceData} from './surface'
import type {WorldDef,Entity} from './schema'
import {gateSurvey} from './gateIsland'
import {updateCosts} from './roadCrossing'
import survey from './paifang.json'

export const archShift=-22,coachShift=-8
const bodies=survey.bodies as [string,number,number,number][]
const index=survey.pages as unknown as Record<string,[number,number,number[][]][]>
const fits=new WeakMap<SurfaceData,number[]>()
const solids=new WeakMap<ContactPage,Float32Array>()
export const paifangFaces=(r:ContactPage)=>solids.get(r)
export const paifangAt=(s:SurfaceData)=>fits.has(s)
export const archPage=(key:string)=>Object.hasOwn(index,key)

function masonry(y:number,x:number,z:number,s:SurfaceData){
  // Keep all beams, roofs, posts and letters rigid above the plinth.
  // Taper the last 45 cm of the buried shoe to meet the sloping asphalt.
  const u=Math.min(1,Math.max(0,(-4.59-y)/.43))
  return y+.123+u*(s.height(x,z+archShift)+5.009-.123)
}

export function mountPaifang(s:SurfaceData){
  const g=s.roads
  if(!s.datum||!g||s.layers?.geometryHash!==gateSurvey)return
  const processed=new Set<ContactPage>()
  let count=0
  for(const x of [-134,-121])for(const z of [539,545]){
    for(const row of s.pages.get(s.cell(x,z))??[]){
      if(processed.has(row)||!/^surface\.wall-(built|fine)\.-[45]\.1[67]$/.test(row.key))continue
      processed.add(row)
      const v=s.triangles(row).slice()
      let faces=0
      for(let i=0;i<v.length;i+=9){
        const x=(v[i]+v[i+3]+v[i+6])/3,z=(v[i+2]+v[i+5]+v[i+8])/3
        if(Math.abs(x+134.44)>16.1||Math.abs(z-540.1)>6.4)continue
        for(let j=i;j<i+9;j+=3){
          v[j+1]=masonry(v[j+1],v[j],v[j+2],s)
          v[j+2]+=archShift
        }
        faces++
      }
      if(faces){
        count+=faces;solids.set(row,v)
        // Decorative side rails can straddle the old 544 m page line.
        const k=s.cell(x,518),list=s.pages.get(k)!
        if(!list.includes(row))s.pages.set(k,[...list,row])
      }
    }
  }
  if(count!==1266)throw Error('Changed south entrance collision survey '+count)
  const offsets=[.123,...bodies.map(([,x,z,y])=>s.height(x,z+archShift)+.003-y)]
  fits.set(s,offsets)
  // Keep both old and new lanes on dry asphalt. Transfer the clearance
  // mask, then remove the superseded wall, bowl and parked coach holes.
  const changes=new Map<number,number>()
  for(let x=-149;x<=-120;x++){
    const lane=Math.min(Math.abs(x+139),Math.abs(x+129))
    for(let z=508;z<=558;z++){
      if(s.isWet(x,z))throw Error('Wet entrance apron')
      const prev=z-archShift
      const c=lane<2?10:lane<=3?12:16
      if(prev>=535&&prev<=558){
        const src=g.at(x,prev)
        changes.set(g.cell(x,z),src)
      }else if(z<521||z>=536)changes.set(g.cell(x,z),c)
    }
  }
  // The northbound bus stops short of the masonry, beyond the zebra bars.
  for(let z=502;z<=510;z++)for(let x=-123;x<=-121;x++)changes.set(g.cell(x,z),0)
  // The two narrow wickets and the pavement beyond their outer piers
  // are pedestrian approaches. Keep vehicle routing in the three wider
  // portals, away from the coach standing just inside the east wicket.
  const walking=new Map(changes)
  if(g.walk)for(let x=-151;x<=-117;x++)for(let z=514;z<=522;z++){
    if(x> -144&&x< -124)continue
    const k=g.cell(x,z),cost=walking.get(k)??g.cost[k]
    if(!(cost&63))continue
    changes.set(k,128);walking.set(k,cost);g.walk.cells.set(k,cost&63)
  }
  updateCosts(g,changes)
  if(g.walk)g.walk.portals=updateCosts(g,walking,true)
}

// Source signatures, original entity coordinates and authoring references
// stay valid. Only the mounted world and its matching fixture instances move.
export function paifangWorld(def:WorldDef,s?:SurfaceData){
  if(!s||!fits.has(s)||def.atlas?.geometry.sha256!==gateSurvey)return def
  const offsets=fits.get(s)!
  const entities=def.entities.map((e):Entity=>{
    const [x,y,z]=e.p
    if(e.id==='campus.gate'&&e.anchor&&Math.abs(z-556.65)<.01)
      return {...e,p:[x,s.height(x,z+archShift),z+archShift],anchor:{...e.anchor,target:[-133.2257,-3.96,522.7157]}}
    if(!e.id.startsWith('gate.'))return e
    const i=bodies.findIndex(([id])=>id===e.id)
    if(i<0||Math.abs(z-bodies[i][2])>.003||Math.abs(x-bodies[i][1])>.003)return e
    return {...e,p:[x,y+offsets[i+1],z+archShift]}
  })
  return {...def,entities}
}

export function paifangBox<T extends {groups:{bounds:number[]}[]}>(p:T,s:SurfaceData){
  if(!fits.has(s))return p
  return {...p,groups:p.groups.map(g=>({...g,bounds:g.bounds.map((a,i)=>a+(i%3===2?archShift:i%3===1?.123:0))}))}
}

type Points=Int16Array|Float32Array
// Kind 0 is the original arch. 1–24 are the six stone globes and
// eighteen pots, including soil and every leaf. 25 is superseded paint,
// 26 is the exterior road paint, and 27 is the separate parked bus.
// A 0.5 mm chunk cannot store 22 m in a signed 16-bit local offset.
export function seatPaifang(s:SurfaceData,page:string,chunk:number,part:number[],p:Points,
  parents?:Uint32Array,foot?:Points,baked=false):Points{
  const offsets=fits.get(s)
  if(!offsets||!archPage(page))return p
  const row=index[page].find(r=>r[0]===chunk)
  if(!row)return p
  const [count,ox,oy,oz,q]=part
  if(count!==row[1])throw Error('Changed south entrance WSP faces')
  const out=new Float32Array(p),tags=parents?new Int8Array(count).fill(-1):undefined
  const move=(i:number,kind:number)=>{
    if(kind===27&&!baked)return
    const k=i*9
    if(kind===25){out.copyWithin(k+3,k,k+3);out.copyWithin(k+6,k,k+3);return}
    const dz=kind===27?coachShift:archShift
    for(let j=k;j<k+9;j+=3){
      const x=ox+p[j]*q,y=oy+p[j+1]*q,z=oz+p[j+2]*q
      const h=kind===0?masonry(y,x,z,s):
        kind===26?s.height(x,z+dz)+.027:kind===27?y+s.height(x,z+dz)-s.height(x,z):y+offsets[kind]
      out[j+1]=Math.round((h-oy)/q);out[j+2]+=Math.round(dz/q)
    }
  }
  for(const [start,n,kind] of row[2]){
    if(tags)tags.fill(kind,start,start+n)
    for(let i=start;i<start+n;i++)move(i,kind)
  }
  if(parents&&tags)for(let j=0;j<parents.length;j++){
    const kind=tags[parents[j]]
    if(kind<0)continue
    for(let i=0;i<2;i++)move(count+2*j+i,kind)
  }
  if(foot)for(let j=0;j<foot.length;j+=3){
    const x=ox+foot[j]*q,z=oz+foot[j+2]*q
    const i=bodies.findIndex(([,a,b])=>Math.hypot(a-x,b-z)<.53)
    if(i<0||i>5)throw Error('Unregistered south gate plinth')
    foot[j+1]+=Math.round(offsets[i+1]/q);foot[j+2]+=Math.round(archShift/q)
  }
  return out
}
