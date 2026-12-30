// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {entranceIds} from '../src/content/installedEntrances'
import {porchWalks} from '../src/content/porchWalks'
import {linkedEntrances} from '../src/content/places'
import type {Vec} from '../src/content/schema'
import {World} from '../src/kernel/world'
import {ready} from '../src/kernel/physics'
import {clamp,dist,look,plane} from '../src/kernel/math'

await ready()
const world=compile(loadSources('campus'),'campus')
const hosts:Record<string,string[]>={
  '205502513':['maker18.north','maker18.south'],
  '205485826':['tianjiabing.entry'],
  '614119183':['archives.entry'],
  '614119185':['infobldg.entry'],
  '1159609634':['qilin37.entry','qilin37.yard'],
  '1159609635':['qilin35.entry'],
  '1159609636':['qilin31.entry'],
  '1159609637':['qilin32.entry'],
  '1159609638':['qilin40.entry'],
  '1159609640':['qilin36.entry'],
  '383469182':['house14.arrival','house14.east'],
  '383469184':['twelve.entry'],
  '857432476':['thirteen.entry'],
  '613936877':['ys8.arrival'],
  '1147537340':['tianhe.arrival'],
  '1154193763':['hospital.entry'],
}
test('entries / mounted parcels reach exterior anchors, unloaded sites keep the base map',()=>{
  const w=new World(world)
  try{
    const errors:string[]=[]
    for(const [key,suffixes] of Object.entries(hosts)){
      const host=w.defs.get('campus.plot.'+key)!
      const links=linkedEntrances(host,w.defs)
      const base=new Map(w.defs)
      for(const suffix of suffixes){
        const id='district.'+suffix
        base.delete(id)
        const target=links.find(e=>e.id===id)
        if(!target){errors.push(key+' missing '+id);continue}
        const route=w.space.route({id:host.id},'walk',target.p)
        if(!route.reachable||!route.arrival||dist(route.arrival,target.p)>.18)errors.push(id+' wrong route')
        if(!w.space.arrived(host.id,target.p))errors.push(id+' wrong arrival')
      }
      assert.deepEqual(entranceIds(host,base),host.plot!.entries)
    }
    assert.deepEqual(errors,[])
  }finally{w.dispose()}
})

test('entries / plot guidance uses the mounted stair, including turns',()=>{
  const w=new World(world)
  try{
    const errors:number[]=[]
    for(const [key,tracks] of porchWalks)for(const {row,points} of tracks){
      const id='campus.plot.'+key,to=points.at(-1)!
      const route=w.space.route({id},'walk',points[0])
      if(!route.reachable||!route.approach||!route.arrival||dist(route.arrival,to)>.08||
          !points.every(p=>route.points.some(q=>dist(q,p)<.08))||!w.space.arrived(id,to))errors.push(row)
    }
    assert.deepEqual(errors,[])
  }finally{w.dispose()}
})

// Use the mounted approaches, including the two 90-degree stair turns.
// Start once outside each foot. Descend the same stair without a reset.
const checks:[number,string,Vec[]][]=[
  [244,'architecture-entry-2-966503340',[[-114.720417,4.614345,-18.497945],[-107.95947,7.13271,-19.77571],[-107.82179,7.12821,-19.12307]]],
  [299,'architecture-entry-1-967559681',[[-42.96172,0.740736,-49.674293],[-52.99706,4.72048,-47.58596],[-53.14231,4.71598,-48.23695]]],
  [445,'architecture-entry-3-693383708',[[-986.7084,1.802863,-679.5575],[-996.5655,7.36148,-678.89258]]],
  [46,'architecture-entry-4-205502461',[[853.49817,-5.164969,602.479606],[853.47464,-4.65,605.0495]]],
  [90,'architecture-entry-2-1575982226',[[-405.245055,4.363917,-292.170403],[-404.89625,5.31467,-288.99799]]],
  [295,'architecture-entry-1-967559679',[[-95.545053,8.048566,-65.72687],[-96.11783,8.91493,-68.55088]]],
  [621,'architecture-entry-1-1147537342',[[-567.353548,-7.388281,-643.564031],[-564.90367,-6.96434,-644.34055]]],
  [643,'architecture-entry-2-1575982223',[[-143.34064,1.327597,-278.917015],[-143.3794,1.91363,-276.34731]]],
]
test('entries / Songshan stair feet and six planted approaches carry the player both ways',()=>{
  const w=new World(world,true)
  try{
    for(const [row,part,points] of checks){
      const actor=w.actor,from=points[0],to=points.at(-1)!
      w.run({type:'debug.pose',p:[from[0],from[1]+.2,from[2]],yaw:look(from,points[1]),pitch:-.18},'debug')
      w.request({type:'move',forward:0,right:0});w.advance(34)
      const surfaces=new Set<string>()
      function check(p:Vec,threshold:number){
        assert.ok(actor.grounded&&plane(actor.p,p)<.18&&Math.abs(actor.p[1]-p[1])<threshold,row+' off landing '+actor.p)
      }
      function advance(n:number){
        for(let i=0;i<n;i++){
          const prev:Vec=[...actor.p]
          for(const ev of w.step())assert.ok(!['actor.recovered','command.rejected','actor.travelled','actor.jumped'].includes(ev.type))
          assert.ok(actor.grounded&&!actor.water&&dist(prev,actor.p)<=.36,row+' discontinuous '+actor.p)
          const support=w.physics.support(actor.p)
          if(support)surfaces.add(support.id)
        }
      }
      function walk(targets:Vec[]){
        for(const p of targets){
          let best=Infinity,jam=0
          for(let i=0;plane(actor.p,p)>=.085;i++){
            const d=plane(actor.p,p)
            if(d<best-.005){best=d;jam=0}
            assert.ok(++jam<=12&&i<1200,row+' blocked '+actor.p)
            w.request({type:'look',yaw:look(actor.p,p),pitch:-.18})
            w.request({type:'move',forward:clamp(2*d,.22,1),right:0})
            advance(3)
          }
        }
        w.request({type:'move',forward:0,right:0});advance(18)
      }
      check(from,.12)
      walk(points.slice(1));check(to,.045)
      assert.ok(w.physics.support(actor.p)?.id.startsWith('surface.'+part+'.'),String(row))
      walk(points.slice(0,-1).reverse());check(from,.12)
      for(let n=row===244?2:row===299?4:0;n>0;n--)assert.ok(surfaces.has('porch.ss.'+row+'.'+n))
    }
  }finally{w.dispose()}
})

test('entries / the two fixed approaches leave the approved save chain intact',()=>{
  const source=world.entities.length
  const prior=world.upgrades?.flatMap(r=>r.from)??[]
  const surveys=world.siteUpgrades?.flatMap(r=>r.from)??[]
  assert(prior.length>=96&&surveys.length>=15)
  assert(!world.entities.some(e=>e.id.startsWith('porch.ss.')))
  const w=new World(world)
  try{
    const stones=w.def.entities.filter(e=>e.id.startsWith('porch.ss.'))
    assert.equal(stones.length,6)
    assert(stones.every(e=>e.body?.mode==='fixed'&&e.body.shape==='box'&&e.view?.kind==='box'))
    assert.equal(world.entities.length,source)
    assert.equal(w.def.compatibility,world.compatibility)
    const saved=w.save()
    assert.equal(w.compatibility(saved),'exact')
    assert(stones.every(e=>!Object.hasOwn(saved.objects,e.id)))
  }finally{w.dispose()}
})
