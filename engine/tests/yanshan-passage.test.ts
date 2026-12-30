// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {SpatialPages} from '../src/adapters/mapGeometryPages'
import {groundProjection} from '../src/adapters/mapGroundProjection'
import {compileAtlas,freshRoads} from '../src/content/compileAtlas'
import type {Vec} from '../src/content/schema'
import {fitPassage,passageReserve} from '../src/view/grounds/yanshanPassage'
import {remaining} from '../src/ui/cartography'

const {surface:s,meta}=compileAtlas('content/campus/atlas.json'),g=s.roads!,pages=new SpatialPages(meta,'.')
const pin=(x:number,z:number):Vec=>[x,s.height(x,z),z]

// Slice only the two YS-009 facades. An eye-level ray inside the bore
// must hit neither glass nor masonry, unlike the same ray in either pier.
function check(faces:Vec[][]){
  function hits(x:number,y:number,front:number){
    return faces.some(f=>{
      if(!f.every(v=>Math.abs(v[2]-front)<.2))return false
      const [[a,b],[c,d],[e,h]]=f
      const det=(c-a)*(h-b)-(e-a)*(d-b)
      if(Math.abs(det)<1e-7)return false
      const u=((x-a)*(h-b)-(e-a)*(y-b))/det,v=((c-a)*(y-b)-(x-a)*(d-b))/det
      return u>=-1e-6&&v>=-1e-6&&u+v<=1.000001
    })
  }
  for(const front of [-475.5,-498.92]){
    for(const x of [68.84,69,70,71,72,73,73.57]){
      for(const y of [1.29,1.92,2.21,3.6,4.11,4.38])assert.ok(!hits(x,y,front),[x,y,front].join())
      assert.ok(hits(x,4.54,front),'lintel '+x+','+front)
    }
    for(const x of [68.57,73.85])assert.ok(hits(x,2.1,front),'jamb '+x+','+front)
  }
}

test('YS-009 / service road stays under the original roof, with both jambs and soffit solid',()=>{
  const installed=s.yanshanPassage!
  assert.equal(installed.size,8)
  const faces:Vec[][]=[]
  for(const [row,v] of installed){
    assert.deepEqual(s.triangles(row),v)
    for(let j=0;j<v.length;j+=9)faces.push([j,j+3,j+6].map((k):Vec=>[v[k],v[k+1],v[k+2]]))
  }
  check(faces)
  const original=freshRoads(meta)!
  const raw=(k:number)=>(g.cost[k]&63)||255
  for(let z=-500;z<=-475;z++){
    for(let x=69;x<=73;x++){
      if(x===69||x===73)assert.equal(g.at(x,z),original.at(x,z))
      else {
        assert.equal(original.at(x,z)&63,0)
        assert.ok(g.at(x,z)&63)
        assert.ok(Math.abs(s.datum!.project(pin(x,z))[1]-s.datum!.project(pin(x,z-1))[1])<.11)
      }
    }
    if(z>=-498&&z<=-476){
      const levels=s.levels(71,z)
      assert.ok(levels.some(t=>t.id.includes('architecture-roof-914297532')&&t.y>22))
      assert.ok(4.44-s.height(71,z)>3.3)
    }
    if((z-g.meta.z)%8===0){
      const k=g.cell(72,z),width=g.meta.cols
      let cost=255
      for(let i=0;i<8;i++)cost=Math.min(cost,Math.max(raw(k+i),raw(k+i-width)))
      const j=2*((72-g.meta.x)/8+((z-g.meta.z)/8)*(width-1)/8)+1
      assert.equal(g.portals[j],cost)
      assert.equal(g.walk!.portals[j],cost)
    }
  }
  const points=[pin(71,-463),pin(71,-485),pin(71,-511)]
  const route=remaining({points,reachable:true,via:[],distance:0},pin(71,-479),s.datum!.length)!
  assert.equal(route.distance,s.datum!.length(route.points))
})

test('YS-009 / all installed facade and mullion fragments have matching apertures',()=>{
  const faces:Vec[][]=[]
  let edited=0
  for(const ref of pages.near(71,-488,32)){
    const budget=passageReserve(ref.page)
    if(!budget)continue
    const project=groundProjection(meta,s,ref.bounds)
    let added=0
    for(const b of pages.blocks(ref)){
      const [n,cx,cy,cz,q]=b.part,p=b.position
      const installed=b.ink instanceof Uint8Array?project(b.chunk,b.fragment,b.part,p.slice(),b.ink.slice()):undefined
      s.layers!.elevation!.adjust(ref.page,b.fragment,p)
      s.layers!.cuts?.render(ref.page,b.chunk,b.fragment,p)
      s.layers!.roadbed?.render(ref.page,b.chunk,b.fragment,p)
      const extra=b.ink instanceof Uint8Array?fitPassage(ref.page,b.chunk,b.part,p,b.ink):undefined
      const v=installed?.position??p
      if(installed)assert.equal(v.length/9,n+2*(installed.parents?.length??0))
      if(extra){
        assert.equal(extra.ink.length,extra.position.length/9*12)
        assert.equal(extra.parents.length*2,extra.extra)
        assert.ok(extra.parents.every(i=>i<n))
        added+=extra.extra
      }
      for(let j=0;j<v.length;j+=9){
        const f=[j,j+3,j+6].map((k):Vec=>[cx+v[k]*q,cy+v[k+1]*q,cz+v[k+2]*q])
        if(f.some(p=>p[0]>68)&&f.some(p=>p[0]<74))faces.push(f)
      }
    }
    assert.ok(added<=budget)
    edited++
  }
  assert.equal(edited,3)
  check(faces)
})
