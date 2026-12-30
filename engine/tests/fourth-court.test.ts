// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {fourthPlan,fourthPointInSource,fourthWorld,fourthVisual,hasFourth} from '../src/content/fourthCourt'
import {fourthTrees,fourthLamps,fourthFurniture} from '../src/content/fourthFixtures'
import {campusAnnexes} from '../src/content/campusAnnexes'
import {SpatialPages} from '../src/adapters/mapGeometryPages'
import {groundProjection} from '../src/adapters/mapGroundProjection'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {traverse} from '../scripts/inspection/entries/replay'

const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
const prefix='surface.relief-steps-205381523.'
test('Teaching 4 / independent panorama controls, shared mast and corner support',()=>{
  assert(hasFourth(s))
  for(const [x,z,u,v] of [[806.58,572.28,791.53,577.18],[806.58,603.88,791,609.30],
    [798.06,572.28,784.38,577.18],[798.06,603.88,783.85,609.30]]){
    const [a,b]=fourthPlan(x,z)
    assert(Math.hypot(a-u,b-v)<.005)
  }
  for(let x=680;x<=814;x++)for(let z=546;z<=672;z++){
    const [a,b]=fourthPointInSource(...fourthPlan(x,z))
    assert(Math.hypot(a-x,b-z)<.002,'folded plan at '+[x,z,a,b])
  }
  const east=s.levels(792.2,566).find(q=>q.id.startsWith(prefix))
  assert(east&&Math.abs(east.y+.84)<.05)
  const low=s.levels(806.58,566).find(q=>q.id.startsWith(prefix))
  assert(low&&Math.abs(low.y+.84)<.001)
  const court=fourthWorld(def,s)
  const arrival=court.entities.find(e=>e.id==='east.south')!.p
  assert(Math.abs(arrival[1]-s.height(arrival[0],arrival[2]))<.001)
  const main=court.entities.find(e=>e.id==='campus.plot.205495146')!
  assert(main.plot&&main.plot.shape[0][0].every(([x,z])=>x<780||z>628))
  const ring=main.plot!.shape[0][0]
  for(let x=760;x<=795;x++){
    const cross:number[]=[]
    ring.forEach(([u,v],i)=>{
      const [a,b]=ring[(i+1)%ring.length]
      if((x<u)!==(x<a))cross.push(v+(b-v)*(x-u)/(a-u))
    })
    assert.equal(cross.length,2)
    const width=Math.abs(cross[0]-cross[1])
    assert(width>14&&width<18,'narrow classroom wing '+[x,width])
  }
  const hall=campusAnnexes(court)[2]
  assert(Math.max(...hall.map(([x])=>x))<783)
  for(const [x,z] of [[818.12,559.49],[674.88,551.95],[770.07,544.51],[812.12,651.4]])
    assert.deepEqual(fourthPlan(x,z),[x,z])
  // The north return runs from Z 553.03 at the steps to Z 550.16
  // at the road. Check every 25 cm inside the shared rectangular part,
  // then both non-rectangular returns at the surveyed interpolation.
  for(let z=553.25;z<622.8;z+=.25)for(let x=795;x<821.4;x+=.5){
    const levels=s.levels(x,z)
    const deck=levels.find(q=>q.id.startsWith(prefix))
    // Beyond X 814 the signed, unchanged through-road is flush with
    // the deck at the downhill return. levels() coalesces it within 5 mm.
    if(!deck&&x>=814){
      assert(levels.some(l=>Math.abs(l.y+.84)<=.00501),'road joint '+JSON.stringify([x,z,levels]))
    }else assert(deck&&Math.abs(deck.y+.84)<.001,'broken low apron '+JSON.stringify([x,z,levels]))
  }
  for(const v of [550.16,622.84]){
    const [u,b]=fourthPlan(Math.fround(806.76),Math.fround(v))
    for(let x=793;x<814;x+=.25){
      const z=b+(v-b)*(x-u)/(814-u)+(v<600?.02:-.02)
      assert(s.levels(x,z).some(q=>q.id.startsWith(prefix)&&Math.abs(q.y+.84)<.001),'incomplete return '+[x,z])
    }
  }
  for(const [id,,,x,z] of fourthTrees){
    const a=s.trees
    assert(s.forest.get(s.cell(x,z))?.includes(id*6))
    assert(Math.hypot(a[id*6]-x,a[id*6+2]-z)<.001)
    assert(s.levels(x,z).some(q=>q.id.startsWith(prefix)&&Math.abs(q.y-a[id*6+1])<.005))
  }
  for(const [x,z] of fourthLamps){
    assert(s.pages.get(s.cell(x,z))?.some(q=>q.kind==='wall-fourth-lamps'))
    assert(s.levels(x,z).some(q=>q.id.startsWith(prefix)&&Math.abs(q.y+.84)<.005))
  }
  const mesh=fourthFurniture(s)!
  assert(mesh.points.length/3===mesh.ink.length/4&&mesh.points.every(Number.isFinite))
})

test('Teaching 4 / the mounted foreground stones and supports share both new banks',()=>{
  const atlas=def.atlas!,pages=new SpatialPages(atlas,'.')
  for(const [key,chunk,sourceFace] of [['ecf1334e96941ead',25,2916],['13cbf0019aaa2b2e',25,1990]] as const){
    const ref=pages.locate({page:key,chunk,sourceFace})
    const project=groundProjection(atlas,s,ref.bounds)
    for(const b of pages.blocks(ref)){
      if(!(b.ink instanceof Uint8Array))continue
      const {position,installed}=project(b.chunk,b.fragment,b.part,b.position.slice(),b.ink.slice())
      if(b.chunk!==chunk)continue
      const [,x,y,z,q]=b.part
      const i=sourceFace*9
      assert.notEqual(position,installed)
      const a=x+(installed[i]+installed[i+3]+installed[i+6])*q/3
      const c=z+(installed[i+2]+installed[i+5]+installed[i+8])*q/3
      const h=y+(installed[i+1]+installed[i+4]+installed[i+7])*q/3
      assert(a>783&&a<786&&c>553&&c<629)
      const floor=s.levels(a,c).find(q=>q.id.startsWith(prefix))
      assert(floor&&Math.abs(floor.y-h)<.08,'mismatched visible nose '+[a,h,c,floor?.y])
      assert.deepEqual(fourthVisual(s,b.part,position),installed)
      break
    }
  }
})

test('Teaching 4 / live lower apron, twin stairs, bank and landing round trips',async()=>{
  await ready()
  const w=new World(def,true)
  try{
    for(const z of [565,571,593,615.5]){
      const bank=z===593
      const r=traverse(w,[818.6,-.84,z],[bank?783.78:781,2.02,z])
      assert.equal(r.stage,'complete',JSON.stringify([z,r.error,r.blockedBy,r.end]))
      assert.equal(r.air,0)
      assert.deepEqual(r.blockedBy,[])
      assert(r.rise<.055&&r.peak<.066)
      assert(Math.abs(r.landing!.p[1]-2.02)<.03)
    }
    const wall=w.physics.traceWalk([783.78,2.02,593],[782,2.02,593],['player'])
    assert.equal(wall?.id,'surface.wall-urban.24.18')
  }finally{w.dispose()}
})
