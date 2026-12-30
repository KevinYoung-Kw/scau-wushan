// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import type {Vec} from '../src/content/schema'
import {RoadPlanner} from '../src/systems/roadPlanner'
import {World} from '../src/kernel/world'
import {ready} from '../src/kernel/physics'
import {traverse} from '../scripts/inspection/entries/replay'
import {mapWay} from '../src/ui/mapGeometry'

const d=compile(loadSources('campus'),'campus'),s=surfaceFor(d)!,g=s.roads!
const planner=new RoadPlanner(s,d.entities)
function trace(id:string){
  const original=g.meta.roads.find(w=>w[0]===id)!
  assert.equal(mapWay(original,d.paths),original)
  const w=mapWay(original,d.paths,s)
  assert.notEqual(w,original)
  return w[4].map(([x,z]):Vec=>[x,planner.surfaceAt(x,z),z])
}
await ready()
test('Huashan 45 / signed stair landings, rail and service driveway use separate grades',()=>{
  const south=trace('1062376773.0').reverse()
  const north=trace('693294867.0')
  const drive=trace('755197934.0')
  const low=south[0],high=south.at(-1)!
  const source:Vec=[-976.37,s.height(-976.37,-346.44),-346.44]
  for(const opt of [{walkClearance:true},{riding:true}]){
    const r=planner.route(source,drive[0],opt)
    assert(!r||r.distance>32)
    assert(!r||r.points.every(([x,,z])=>x<=-974||x>=-966||z<=-350||z>=-343))
  }
  assert.ok(Math.abs(high[1]-10.602)<.005)
  const via=s.walkVia?.(low,high)
  assert.ok(via&&'points' in via&&via.preferred)
  assert.ok(!s.walkVia?.([low[0],low[1]+.5,low[2]],high))
  const w=new World(d,true)
  try{
    w.physics.refresh(low)
    for(const [a,b] of [[low,high],[high,low]]){
      const r=w.space.route({point:b},'walk',a)
      assert.ok(r.reachable)
      for(const turn of [south[3],south[6],south[8],south[11]])
        assert.ok(r.points.some(p=>Math.hypot(p[0]-turn[0],p[2]-turn[2])<.09))
    }
    const ascent=[low,...via.points,high]
    for(const line of [ascent,north,drive]){
      const r=traverse(w,line[0],line.at(-1)!,false,line.slice(1,-1))
      assert.equal(r.stage,'complete')
      assert.equal(r.air,0)
      assert.deepEqual(r.blockedBy,[])
    }
  }finally{w.dispose()}
})
