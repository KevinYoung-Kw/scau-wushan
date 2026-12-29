// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {flightCourses} from '../scripts/inspection/ascent/flights'
import {traverse} from '../scripts/inspection/entries/replay'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'

// Local x is measured east from the middle of the south entrance.
// Positive d points back towards the stairs.
const angle=11.73*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle)
const at=(x:number,d:number,y=8.75):Vec=>[-496+c*(x-9.92)+s*d,y,-19-s*(x-9.92)+c*d]

test('Library / walk through the main hall and reading room 1B',async t=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'),true)
  try{
    const entry=flightCourses().find(r=>r.id==='lib1')!.points
    const hall=entry.at(-1)!
    const through=(from:Vec,to:Vec,via:Vec[],min:number)=>{
      const r=traverse(w,from,to,true,via)
      assert.equal(r.stage,'complete',JSON.stringify({from,to,error:r.error,end:r.end,hits:r.blockedBy}))
      assert.equal(r.air,0)
      assert.deepEqual(r.blockedBy,[])
      assert(r.frames!.every(f=>f.grounded&&f.support&&f.p[1]>min))
      assert(r.landing?.support?.startsWith('surface.library-slab.'))
      return r.frames!
    }
    await t.test('walk the south stairs to the archived stacks endpoint and back',()=>{
      // Retain the XZ endpoint of the archived R60 south-door-to-stacks
      // route. Pass through the 1B opening and turn between the shelves.
      const stacks:Vec=[-471.323547,8.75,-7.65173]
      const east=through(entry[0],stacks,[...entry.slice(1),at(39.73,1.5),at(39.73,16.128)],3.95)
      // Through the original middle turnstile the signed entrance remains
      // the support. The east gallery and 1B stay on the same level.
      assert(east.some(({p,support})=>Math.hypot(p[0]-hall[0],p[2]-hall[2])<.33&&
        support?.startsWith('surface.ascent-library.')))
      for(const {p} of east)if((p[0]+496)*c-(p[2]+19)*s+9.92>16.8)
        assert(Math.abs(p[1]-8.752)<.06)
    })
    await t.test('use all three north steps on the way up and down',()=>{
      // Turn before the central exhibit and take the three north steps.
      const north=through(hall,at(4,-10,9.208),[at(4,2.3)],8.69)
      const turn=north.findIndex(f=>Math.abs(f.p[1]-9.208)<.05)
      assert(turn>0)
      for(const h of [8.904,9.056])for(const leg of [north.slice(0,turn),north.slice(turn)])
        assert(leg.some(({p,support})=>Math.abs(p[1]-h)<.05&&support?.startsWith('surface.library-slab.')),
          'missing north tread at '+h)
    })
    await t.test('stop on the near side of the shelves',()=>{
      // The aisle must be open but the shelving along it must be solid.
      const stop=traverse(w,at(34,16.128),at(34,14.3),true)
      assert.equal(stop.error,'blocked')
      assert(stop.blockedBy.some(b=>b.id.startsWith('surface.library-')))
      assert.equal(stop.air,0)
      assert(stop.end.grounded&&Math.abs(stop.end.p[1]-8.75)<.06)
      const [x,,z]=stop.end.p,depth=(x+496)*s+(z+19)*c
      assert(depth>15.50&&depth<15.68,'stop on the aisle side of the shelf')
    })
  }finally{w.dispose()}
})
