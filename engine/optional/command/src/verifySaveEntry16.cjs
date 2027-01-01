// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {resumeConfig}=require('./save13.js')
const {rules}=require('./matchRules16.js')
const {campusSpawns}=require('./battlefield.js')
const {chapterRules}=require('./organization.js')
for(const team of [0,1])for(const launch of [
 {field:'campus',operation:'siege',pace:'realism',difficulty:'easy'},
 {field:'campus',operation:'siege',pace:'quick'},
 {field:'campus',size:16,mode:'control',roster:'battalion'},
 chapterRules(1),{field:'lake',size:12}
]){
 const saved=rules(launch)
 delete saved.rulesVersion
 saved.limit=1781
 // A short R15 record can omit all derived formation sizes. A record
 // from a previous menu can also contain options for a different size.
 for(const config of [{...launch,team},{...launch,team,armies:12,size:4,doctrine:'infantry',entry:'campaign13'}]){
  const rec={version:13,config,orders:[{at:523,kind:'pump'}]}
  const s={rules:saved,u:Array.from({length:saved.size*2},(_,i)=>({i})),time:773}
  const game={rec,world:{version:13,s,team},ui:{camera:{x:12,z:27}}}
  const copy=structuredClone(game)
  const c=resumeConfig(game)
  assert.equal(c.entry,'resume13')
  assert.equal(c.resume,game)
  assert.equal(c.team,team)
  assert.equal(c.doctrine,config.doctrine)
  assert.equal(c.limit,1781)
  assert.equal(c.rulesVersion,undefined)
  assert.equal(c.size,saved.size)
  assert.equal(c.armies,saved.armies)
  assert.equal(c.brigades,saved.brigades)
  if(saved.field==='campus'){
   const positions=campusSpawns(c)
   assert.equal(positions.length,s.u.length)
   assert.ok(positions[c.team*c.size+1].every(Number.isFinite))
  }
  assert.deepEqual(game,copy)
 }
}
console.log('Loaded 20 compact and mismatched journals from the original match rules on both seats.')
// Use the real simulation on a clear field. The main view must see its
// own seat only. Resuming neither creates fresh units nor resets the review.
const {openSession}=require('./session16.js')
const {checkpoint,matchEngine}=require('./match13.js')
const {exercise}=require('./sim.js')
const {terrain}=require('./terrainRevision.js')
terrain.breakthrough??=[]
terrain.conquest??=[]
const B=exercise({bounds:[-2500,-2500,2500,2500],height:()=>0,hit:()=>null,
 clear:()=>true,segment:()=>true,connected:()=>true,route:(x,z,X,Z)=>[[X,Z]]})
let starts=0,restores=0,views=0
const host={...B,init(c){starts++;return B.init(c)},
 restoreRoutes(...args){restores++;B.restoreRoutes(...args)},
 perspective(...args){views++;return B.perspective(...args)}}
const config={field:'campus',team:1,operation:'siege',pace:'realism'}
const live=openSession(host,config,{doctrine:'infantry'})
assert.deepEqual([starts,restores,views],[1,0,1])
assert.equal(live.rec.config.doctrine,'infantry')
assert.equal(config.doctrine,undefined)
live.s.time=773
const {rec}=live
const world=structuredClone(checkpoint(host,live.s,1,true,live.track))
const saved=openSession(host,resumeConfig({world,rec}))
assert.deepEqual([starts,restores,views],[1,1,2])
assert.equal(saved.team,1)
assert.equal(saved.s,world.s)
assert.equal(saved.track,world.review15)
assert.equal(saved.rec,rec)
assert.equal(saved.view.time,773)
assert.deepEqual(saved.view,B.perspective(world.s,1))
assert.ok(saved.view.u.some(u=>u.hidden))
const worker=matchEngine(host,config,structuredClone(world))
assert.equal(worker.s.time,773)
assert.deepEqual(worker.track,live.track)
assert.equal(worker.auto,true)
assert.throws(()=>openSession(host,{entry:'resume13'}))
assert.deepEqual([starts,restores,views],[1,2,2])
console.log('One new world, two independent checkpoint restores and no startup draft on resume.')
