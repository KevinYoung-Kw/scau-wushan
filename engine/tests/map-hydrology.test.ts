// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {gunzipSync} from 'node:zlib'
import {Roads,type XZ} from '../src/content/roads'
import type {WorldDef} from '../src/content/schema'
import {WaterField} from '../src/content/water'
import {mapWay,shoreline} from '../src/ui/mapGeometry'

// Same even-odd rule as the phone map and radar, independent of WebGL.
function filled(rings:XZ[][],x:number,z:number){
  let wet=false
  for(const ring of rings){
    let [u,v]=ring.at(-1)!
    for(const [a,b] of ring){
      if((v>z)!==(b>z)&&x<u+(z-v)*(a-u)/(b-v))wet=!wet
      u=a;v=b
    }
  }
  return wet
}
const water=new WaterField(JSON.parse(readFileSync('content/campus/hydrology.json','utf8')))
const roads=new Roads(gunzipSync(readFileSync('public/campus/navigation.bin.gz'))).meta

test('Cartography / closed banks match physical basins including the creek and small ponds',()=>{
  assert.equal(water.bodies.length,11)
  for(const body of water.bodies){
    const rings=shoreline(body),p=body.faces.flat(),xs=p.map(a=>a[0]),zs=p.map(a=>a[2])
    const right=Math.max(...xs),bottom=Math.max(...zs)
    assert.ok(rings.length&&rings.every(r=>r.length>=3))
    let hits=0
    for(let x=Math.min(...xs)-.231;x<right+.3;x+=3.13){
      for(let z=Math.min(...zs)-.347;z<bottom+.4;z+=2.71){
        const inside=filled(rings,x,z)
        assert.equal(inside,water.at(x,z)?.body===body,body.id+' at '+x+','+z)
        if(inside)hits++
      }
    }
    assert.ok(hits,body.id)
  }
})

test('Cartography / the Ruting island stays dry and the timber walk follows the installed diversion',()=>{
  const rings=shoreline(water.bodies.find(b=>b.id==='campus.water.m304.p276')!)
  assert.equal(rings.length,2)
  assert.equal(filled(rings,-360.92,454.79),false)
  assert.equal(filled(rings,-360.92,438),true)
  const paths:WorldDef['paths']=JSON.parse(readFileSync('content/packs/campus.district.paths.json','utf8')).paths
  const raw=roads.roads.find(r=>r[0]==='693481411.0')!
  const before=structuredClone(raw),drawn=mapWay(raw,paths)
  assert.deepEqual(raw,before)
  assert.deepEqual(drawn[4].slice(0,6),raw[4].slice(0,6))
  assert.deepEqual(drawn[4].slice(-5),raw[4].slice(-5))
  assert.deepEqual(drawn[4].slice(6,-5),paths.find(p=>p.id==='walk.district.ruting.east')!.points
    .slice(10,15).map(([x,,z])=>[x,z]))
  assert.equal(mapWay(raw,[]),raw)
  for(const way of roads.roads)if(way!==raw)assert.equal(mapWay(way,paths),way)
})
