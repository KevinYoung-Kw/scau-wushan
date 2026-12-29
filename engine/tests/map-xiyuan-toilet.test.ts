// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {traverse} from '../scripts/inspection/entries/replay'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'

// XY11. Both upstairs doors are centred on u=-15.81.
// Keep the checks in the surveyed frame, independent of the repair mesh.
const a=.0251947253565,c=Math.cos(a),s=Math.sin(a)
const point=(v:number,h=2.19,u=-15.81):Vec=>[-1177.56111616+c*u-s*v,h,-421.53458015-s*u-c*v]

test('Xiyuan / both upstairs toilets, their thresholds and the passages below',async t=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'),true)
  try{
    const surface=w.physics.stream!.data
    // XY11 male WC, rear edge, door and seam in front of the corridor.
    // Keep the adjoining flight, room below and return wall outside this patch.
    const xyWash='surface.xiyuan-washroom.-38.-14'
    for(const [x,z] of [[-1193.416,-423.136],[-1193.453,-424.585],[-1193.491,-426.107],[-1193.494,-426.225]]){
      const levels=surface.levels(x,z)
      assert(levels.some(q=>q.id===xyWash&&Math.abs(q.y-2.15)<.005),'missing XY11 slab '+[x,z])
      assert(levels.some(q=>q.y< -2.5&&q.y> -2.9),'lost ground floor '+[x,z])
    }
    for(const [x,z] of [[-1194.40,-424.58],[-1191.32,-424.63],[-1193.40,-422.58],[-1193.68,-433.69]]){
      assert(!surface.levels(x,z).some(q=>q.id===xyWash),'XY11 slab extends beyond walls '+[x,z])
    }
    const walk=(name:string,from:Vec,to:Vec)=>t.test(name,()=>{
      // No reset from the first step through the return. The actor brakes
      // at both ends, including the narrow threshold on the shorter runs.
      const r=traverse(w,from,to,true)
      assert.equal(r.stage,'complete',JSON.stringify({error:r.error,end:r.end,hits:r.blockedBy}))
      assert.equal(r.air,0)
      assert.deepEqual(r.blockedBy,[])
      assert(r.frames!.every(({grounded,p,support})=>grounded&&support&&
        p[1]>Math.min(from[1],to[1])-.06&&p[1]<Math.max(from[1],to[1])+.08))
      for(const [at,target] of [[r.landing!,to],[r.end,from]] as const){
        assert(at.grounded&&at.support)
        assert(Math.hypot(at.p[0]-target[0],at.p[2]-target[2])<.09)
        assert(Math.abs(at.p[1]-target[1])<.06)
      }
    })
    // The men's floor is 4 cm lower than the corridor finish.
    for(const [label,hall,door,room,y] of [
      ['men',6.70,4.972,3.45,2.15],['women',10.4,12.56,14.2,2.19]
    ] as const){
      await walk(label+' / corridor to room and back',point(hall),point(room,y))
      await walk(label+' / stop on threshold from outside',point(hall),point(door,y))
      await walk(label+' / stop on threshold from inside',point(room,y),point(door,y))
    }
    await walk('upstairs corridor',point(6.70),point(10.4))
    await walk('under the repaired floor',point(5.87,-2.55),point(3.45,-2.599))
    await walk('ground-floor passage',point(11.77,-2.55),point(11.77,-2.55,-11.5))
  }finally{w.dispose()}
})
