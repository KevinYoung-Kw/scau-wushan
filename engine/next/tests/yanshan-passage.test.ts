// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import type {Vec} from '../../src/content/schema'
import {surfaceFor} from '../../src/content/surface'
import {ready} from '../../src/kernel/physics'
import {World} from '../../src/kernel/world'
import {Navigation} from '../../src/systems/route'
import {traverse} from '../../scripts/inspection/entries/replay'
import {Ground,type Box} from '../src/ground'
import {Game,blank} from '../src/sim'

await ready()
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
const start:Vec=[71,s.height(71,-463),-463],end:Vec=[71,s.height(71,-511),-511]
const read=(name:string)=>JSON.parse(readFileSync('local/v15/web/'+name+'.json','utf8'))

test('YS-009 / both controllers climb and descend the original service road without losing contact',()=>{
  const w=new World(def,true)
  try{
    const nav=new Navigation(w)
    for(const [a,b] of [[start,end],[end,start]]){
      for(const opt of [{walkClearance:true},{riding:true},{riding:true,wide:true}]){
        const route=nav.outdoor!.route(a,b,opt)
        assert.ok(route&&route.distance<49&&route.points.every(([x])=>Math.abs(x-71)<1.01))
      }
    }
    for(const [from,to] of [['west','east'],['east','west']]){
      const path=nav.to('district.ruting.'+to,w.position('district.ruting.'+from),'walk')
      assert.ok(path.reachable&&path.distance<69&&path.via.includes('walk.district.ruting.east'))
      assert.deepEqual(path.points.at(-1),w.position('district.ruting.'+to))
    }
    const route=traverse(w,start,end)
    assert.equal(route.stage,'complete',route.error)
    assert.equal(route.air,0)
    assert.deepEqual(route.blockedBy,[])
  }finally{w.dispose()}
  const fixed:Box[]=[]
  for(const e of def.entities){
    const b=e.body
    if(b?.mode==='fixed'&&b.shape==='box')fixed.push([e.id,...e.p,...b.size,b.rotation??e.yaw??0])
  }
  const g=new Ground(s,fixed,read('apron'),false,read('clearance'))
  try{
    const game=new Game(g,undefined,undefined,false),q=game.p
    q.x=start[0];q.z=start[2];q.yaw=Math.PI;game.refresh()
    q.y=g.floor(q.x,q.z,start[1]+.38,1);q.last=q.point()
    for(const [yaw,target] of [[Math.PI,end],[0,start]] as const){
      const input={...blank(),move:1,yaw}
      let air=0
      for(let t=0;t<2900&&Math.abs(q.z-target[2])>.23;t++){
        game.step(input)
        if(!q.grounded)air++
      }
      assert.equal(air,0)
      assert.ok(Math.hypot(q.x-target[0],q.z-target[2])<.24,JSON.stringify(q.point()))
      assert.ok(Math.abs(q.y-target[1])<.06)
    }
  }finally{g.world.free()}
})
