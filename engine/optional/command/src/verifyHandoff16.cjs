// SPDX-License-Identifier: MIT
// Compare the two command seats at a fixed tick on the compiled school.
// Both the worker and the local fallback enter through matchEngine.
const assert=require('node:assert/strict')
const {matchEngine}=require('./match13.js')
const {siegeConfig}=require('./siege.js')
const {openSession}=require('./session16.js')
const {serialize,deserialize}=require('node:v8')
const {isDeepStrictEqual}=require('node:util')
const wall=['ms','maximum','astarMs','astarPeak','astarStep']

// A snapshot can outlive an advance or a worker handoff. Mutations may
// flow in neither direction, even in the in-process implementation.
function assertSeparated(s,view){
 const world=new WeakSet(),seen=new WeakSet()
 const scan=(value,path,owner)=>{
  if(!value||typeof value!=='object')return
  const visits=owner?world:seen
  if(visits.has(value))return
  visits.add(value)
  if(!owner)assert.ok(!world.has(value),'live reference in '+path)
  if(ArrayBuffer.isView(value))return scan(value.buffer,path+'.buffer',owner)
  for(const k of Object.keys(value))scan(value[k],owner?'':path+'.'+k,owner)
 }
 scan(s,'',true)
 scan(view,'view',false)
}

module.exports=function verifyHandoff16(B){
 const savedClock=Object.getOwnPropertyDescriptor(performance,'now')
 let now=0,increment=1
 // Reading the cost of a scan must never spend a simulation budget.
 Object.defineProperty(performance,'now',{configurable:true,value:()=>now+=increment})
 try{
  for(const team of [0,1]){
   const config=siegeConfig(team,'realism')
   const main=matchEngine(B,config)
   main.perform({kind:'auto',enabled:true})
   const members=main.s.u.filter(u=>!u.out&&!u.dead&&u.t===team&&u.k===2)
   assert.ok(members.length>1)
   const id=members[0].i
   const hold={kind:'order',order:{mode:'hold',ids:[id,id]}}
   const into=main.perform({kind:'advance',n:5})
   assert.ok(into.view.time>0)
   assertSeparated(main.s,into.view)
   const original=structuredClone(into.view)
   // The whole checkpoint must cross one serialization boundary so the
   // pending scheduler keeps references to the exact same unit instances.
   const intoSave=main.perform({kind:'save'})
   for(const k of wall){
    assert.equal(typeof intoSave.metrics.navigation[k],'number')
    assert.equal(Object.hasOwn(intoSave.save.routes.queue,k),false)
   }
   const checkpoint=serialize(intoSave.save)
   const run=(engine,batches)=>{
    assert.equal(engine.perform(structuredClone(hold)).count,1)
    for(const n of batches)engine.perform({kind:'advance',n})
    const {s,track,auto}=engine
    const saved=structuredClone(engine.perform({kind:'save'}).save)
    return {auto,saved,track:structuredClone(track),views:[0,1].map(t=>structuredClone(B.perspective(s,t)))}
   }
   increment=.01
   const expected=run(main,[33])
   assert.deepEqual(into.view,original)
   assertSeparated(main.s,B.perspective(main.s,team))
   increment=317
   const game={world:deserialize(Buffer.from(checkpoint)),rec:{version:13,config,orders:[]}}
   // Real R15 checkpoints had profiling fields in the pending queue.
   for(const k of wall)game.world.routes.queue[k]=12345
   const seat=openSession(B,{entry:'resume13',resume:game})
   assert.equal(seat.team,team)
   assert.equal(seat.s.time,into.view.time)
   assert.deepEqual(seat.view,into.view)
   const copy=matchEngine(B,config,game.world)
   for(const k of wall)assert.equal(B.metrics(copy.s).navigation[k],0)
   const actual=run(copy,[2,5,4,1,16,5])
   assert.ok(isDeepStrictEqual(actual.saved,expected.saved),'a complete save must not depend on host timing')
   assert.deepEqual(actual.views,expected.views)
   assert.deepEqual(actual.track,expected.track)
   assert.equal(actual.auto,expected.auto)
  }
 }finally{
  if(savedClock)Object.defineProperty(performance,'now',savedClock)
  else delete performance.now
 }
 console.log('Restored both seats with identical commands, observations and review on different clocks and frame batches.')
}
