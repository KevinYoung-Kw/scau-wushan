// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {enterWorld} from '../src/app/entry'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {dist,plane} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {Playback} from '../src/kernel/replay'
import {World} from '../src/kernel/world'
import {buildingParents} from './fixtures/preArt'

await ready()
const def=compile(loadSources('campus'),'campus')
const south='campus.library'
const under:Vec=[-505.196,4.006,-14.741],wing:Vec=[-450.881,4.006,30.665]
const lobby:Vec=[-505.196,8.746,-14.741]

test('614119184 / reject terrain under the closed shell and restore old links to a supported floor',()=>{
  const w=new World(def,true)
  try{
    for(const id of ['campus.library-north',south]){
      assert(w.run({type:'travel',id}).some(e=>e.type==='actor.travelled'))
      w.advance(20)
      assert(dist(w.actor.p,w.position(id))<.04)
    }
    const base=w.save()
    for(const p of [under,wing]){
      base.state.lastSafe.p=[...p]
      base.state.actor.returnPoint={p:[...p],yaw:0,pitch:0}
      w.load(base)
      for(const cmd of [{type:'visit',p,yaw:0},{type:'back'},{type:'recover'}] as const){
        assert(w.run(cmd).some(e=>e.type==='command.rejected'&&e.data?.reason==='landing-blocked'))
        assert(dist(w.actor.p,w.position(south))<.04)
      }
    }
    enterWorld(w,'here_-5052_147_0_0_720')
    assert(plane(w.actor.p,lobby)<.08&&w.actor.p[1]>8.7)
    enterWorld(w,'here_-4509_-307_0_0_720')
    assert(dist(w.actor.p,w.position(south))<.04)
  }finally{w.dispose()}
})

test('614119184 / repair stranded feet only on player resume and keep independent return points',()=>{
  const w=new World(def,true)
  try{
    w.run({type:'travel',id:south})
    w.advance(20)
    const from=buildingParents.at(-1)!
    for(const p of [under,wing]){
      const base=w.save()
      base.state.actor.p=[...p]
      base.state.actor.stance={low:true,phase:1}
      base.state.lastSafe.p=[p[0],p[1],p[2]-.05]
      new Playback(w,{version:def.version,ticks:0,steps:[],base})
      assert.deepEqual(w.actor.p,p)
      for(const save of [base,{...base,version:from,compatibility:from}]){
        const input=structuredClone(save)
        assert.equal(w.resume(save),save===base?'exact':'upgrade')
        assert.deepEqual(input,save)
        assert.deepEqual(w.actor.returnPoint,base.state.actor.returnPoint)
        assert.deepEqual(w.actor.stance,base.state.actor.stance)
        assert.deepEqual(w.state.lastSafe.p,w.actor.p)
        if(p===under)assert(plane(w.actor.p,lobby)<.001&&w.actor.p[1]>8.7)
        else assert(dist(w.actor.p,w.position(south))<.04)
        assert(!w.physics.standBlocker(w.actor.p,['player']))
        assert(w.run({type:'recover'}).some(e=>e.type==='actor.travelled'))
      }
    }
  }finally{w.dispose()}
})

test('614119184 / preserve exterior passage, side gallery, rear notch, doorstep, foyer and roof',()=>{
  const w=new World(def,true)
  try{
    const clear:Vec[]=[[-513.76,4.066,.825],[-485.283,4.006,-7.131],[-518.171,4.006,-52.39],
      [-497.252,4.166,18.845],lobby,[-450.881,21.896,30.665]]
    for(const p of clear){
      assert(w.run({type:'visit',p,yaw:0}).some(e=>e.type==='actor.travelled'),String(p))
      w.advance(20)
      const saved=w.save()
      assert(w.actor.grounded&&dist(w.actor.p,p)<.07)
      assert.equal(w.resume(saved),'exact')
      assert.deepEqual(w.actor.p,saved.state.actor.p)
    }
  }finally{w.dispose()}
})

test('614119184 / a new pier or card reader clears locally without moving the open foyer',()=>{
  const w=new World(def,true)
  try{
    w.run({type:'travel',id:south})
    w.advance(20)
    const base=w.save(),from=buildingParents.at(-1)!
    // This old safe point predates the next few centimetres of a step.
    // Both capsules intersect the new reader, but both centres miss it.
    const edge=structuredClone(base)
    edge.state.actor.p=[-502.608032,8.742847,-5.293202]
    edge.state.lastSafe.p=[-502.592529,8.742097,-5.252452]
    assert.equal(w.resume(edge),'exact')
    assert.deepEqual(w.state.lastSafe.p,w.actor.p)
    assert(w.run({type:'recover'}).some(e=>e.type==='actor.travelled'))
    const added:Vec[]=[[-515.855,8.742,-3.755],[-502.764,8.742,-6.08]]
    for(const p of added){
      assert(w.run({type:'visit',p,yaw:0}).some(e=>e.type==='command.rejected'&&e.data?.reason==='landing-blocked'))
      const save=structuredClone(base)
      save.state.actor.p=p
      for(const input of [save,{...save,version:from,compatibility:from}]){
        assert.equal(w.resume(input),input===save?'exact':'upgrade')
        const at=w.actor.p
        assert(dist(p,at)>.3&&dist(p,at)<1.6&&Math.abs(p[1]-at[1])<.03)
        assert(!w.physics.standBlocker(at,['player']))
        assert.deepEqual(w.state.lastSafe,base.state.lastSafe)
        w.advance(24)
        assert(w.actor.grounded&&dist(w.actor.p,at)<.02)
      }
    }
  }finally{w.dispose()}
})
