// SPDX-License-Identifier: GPL-3.0-only
// Compare the continuous displacement and the GPU triangle interpolant,
// not the old (pre-existing) display/physics residual. Filter to ordinary
// near-ground WSP soil and pavement, excluding walls and distant backdrops.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages'
import {groundProjection} from '../../../src/adapters/mapGroundProjection'
import type {Vec} from '../../../src/content/schema'

const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!,chart=s.datum!
assert(chart)
const atlas=def.atlas!,pages=new SpatialPages(atlas,'.')
const histogram=new Uint32Array(10001),worst:{page:string;chunk:number;face:number;x:number;z:number;error:number}[]=[]
const long:number[][]=[]
let max=0,blocks=0,faces=0,checks=0,columns=0,roundtrip=0
function check(p:Vec){
  assert(p.every(Number.isFinite))
  const q=chart.local(chart.project(p))
  roundtrip=Math.max(roundtrip,Math.abs(q[1]-p[1]))
  columns++
}
for(const e of def.entities)check(e.p)
for(const p of def.paths)for(const v of p.points)check(v)
for(let i=0;i<s.trees.length;i+=6)check([s.trees[i],s.trees[i+1],s.trees[i+2]])
const unique=new Set([...s.pages.values()].flat())
let contacts=0
for(const p of unique){
  const mesh=s.triangles(p)
  for(let i=0;i<mesh.length;i+=3){
    check([mesh[i],mesh[i+1],mesh[i+2]]);contacts++
  }
}
assert(roundtrip<1e-9)
console.log({columns,contacts,roundtrip})
const offset=chart.offset
for(const ref of pages.near(0,0,3000)){
  if(ref.level!==0)continue
  const project=groundProjection(atlas,s,ref.bounds)
  let peak=0
  for(const b of pages.blocks(ref)){
    if(!(b.ink instanceof Uint8Array))continue
    const {installed:p,ink,backdrop}=project(b.chunk,b.fragment,b.part,b.position.slice(),b.ink.slice())
    if(backdrop)continue
    const [,u,v,w,q]=b.part
    blocks++
    for(let k=0;k<p.length;k+=9){
      const kind=ink[k/9*12+3]
      if(kind!==4&&kind!==7&&kind!==5&&kind!==8&&kind!==9)continue
      const a=u+p[k]*q,bx=u+p[k+3]*q,c=u+p[k+6]*q
      const d=w+p[k+2]*q,e=w+p[k+5]*q,f=w+p[k+8]*q
      const x=(a+bx+c)/3,z=(d+e+f)/3,y=v+(p[k+1]+p[k+4]+p[k+7])*q/3
      if(!s.inBounds(x,z)||Math.abs((bx-a)*(f-d)-(e-d)*(c-a))<.0001||
        Math.abs(y-s.height(x,z))>.6)continue
      if(process.argv[3]&&Math.max((a-bx)**2+(d-e)**2,(a-c)**2+(d-f)**2,(bx-c)**2+(e-f)**2)>49)
        long.push([a,d,bx,e,c,f].map(x=>Math.round(x*1e4)/1e4))
      const A=offset(a,d),B=offset(bx,e),C=offset(c,f)
      const error=Math.max(Math.abs((A+B+C)/3-offset(x,z)),Math.abs((A+B)/2-offset((a+bx)/2,(d+e)/2)),
        Math.abs((A+C)/2-offset((a+c)/2,(d+f)/2)),Math.abs((B+C)/2-offset((bx+c)/2,(e+f)/2)))
      histogram[Math.min(10000,Math.ceil(error*1000))]++
      if(error>peak){
        if(peak>0)worst.pop()
        worst.push({page:ref.page,chunk:b.chunk,face:k/9,x,z,error})
        peak=error;max=Math.max(max,peak)
      }
      faces++;checks+=4
    }
  }
}
function count(mm:number){return histogram.subarray(0,mm+1).reduce((a,b)=>a+b,0)}
const summary={version:def.version,entities:def.entities.length,paths:def.paths.length,trees:s.trees.length/6,
  contactPages:unique.size,contacts,columns,roundtrip,blocks,faces,checks,within2mm:count(2),within10mm:count(10),
  within30mm:count(30),within50mm:count(50),within100mm:count(100),max}
assert(faces>1000)
console.log(summary)
if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify({source:atlas.source,xz:long})+'\n')
writeFileSync(process.argv[2],JSON.stringify({summary,worst:worst.sort((a,b)=>b.error-a.error).slice(0,40)},null,2))
