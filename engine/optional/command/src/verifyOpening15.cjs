// SPDX-License-Identifier: MIT
// Bounded, deterministic unit tests. Full-map equivalence is checked
// separately by running an ordinary, unaccelerated, delegated match.
const assert=require('node:assert/strict')
const {makeRecord,chronicle,rebuild}=require('./chronicle15.js')
const {checkpoint}=require('./match13.js')
const {firstSkirmish15}=require('./opening15.js')
const {ownShot15}=require('./seek15.js')
const {startMatch,rules}=require('./rules.js')
const {pointsFor}=require('./battlefield.js')
const {initSiege}=require('./siege.js')
function start(team,limit=6){
 const config={field:'campus',operation:'siege',pace:'realism',team}
 const r=rules(config)
 const s=startMatch(r,pointsFor(r))
 const unit=t=>({t,i:t,k:2,group:2,men:[{hp:0,j:1},{hp:10,j:9,flash:-1}]})
 s.u=[unit(0),unit(1)];r.size=1;s.brain=[0,0];initSiege(s)
 function pulse(s,u){
  u.men[1].flash=s.time+.13;u.flash=.14
 }
 const B={
  step(s,dt,bot){
   assert.equal(bot,2)
   s.time=Math.round((s.time+dt)*20)/20
   if(s.time===.05)pulse(s,s.u[1-team])
   if(s.time===.1){s.battle.spent++;s.battle.tickets--}
   if(s.time*20===limit)pulse(s,s.u[team])
  },
  routeState(){return []},restoreRoutes(){},
  perspective:(s,t)=>({u:s.u.map(u=>u.t!==t?{hidden:true}:{...u,foot:[9,349,705,36,2,49,1]})})
 }
 const world=checkpoint(B,s,team,false)
 return {B,world,rec:makeRecord(config)}
}
module.exports=async()=>{
 for(const team of [0,1]){
  const {B,world,rec}=start(team)
  const initial=structuredClone(world)
  const result=await firstSkirmish15({B},world,rec,()=>{},new AbortController().signal)
  assert.deepEqual(world,initial)
  assert.equal(rec.orders.length,0)
  const {s,review15}=result.world
  assert.equal(s.time,.3)
  assert.equal(result.world.auto,true)
  assert.equal(s.battle.spent,1)
  assert.equal(review15.points.at(-1)[2],1)
  assert.equal(review15.sampled,false)
  assert.deepEqual(result.ui.watchMan,{i:team,j:9,quick:true})
  assert.deepEqual(result.ui.selected,[team])
  assert.equal(result.ui.camera.follow,team)
  assert.equal(result.ui.camera.x,3.49)
  assert.deepEqual(result.rec.orders,[{auto:true,t:team,at:0}])
  assert.equal(ownShot15({u:[{...s.u[team],out:true}]},team),undefined)
  assert.equal(ownShot15({u:[{...s.u[team],dead:1}]},team),undefined)
  assert.equal(ownShot15({u:[{...s.u[team],hidden:true}]},team),undefined)
  const book=chronicle()
  book.remember(world,rec,{})
  const hot=book.remember(result.world,result.rec,result.ui,'contact')
  for(let i=1;i<=20;i++){
   const snapshot={...result.world,s:{...s,time:i*21}}
   book.remember(snapshot,result.rec,{},i%4?'auto':'pin')
  }
  assert(book.visible().includes(hot))
  assert.equal(book.visible().filter(m=>m.kind==='pin').length,3)
  const reused=book.remember(result.world,result.rec,result.ui,'branch')
  assert.equal(reused.id,hot.id)
  assert(reused.adopted)
  assert.equal(book.visible().filter(m=>m.at===hot.at).length,1)
  const other=book.remember({...result.world,s:{...s,time:421}},result.rec,result.ui,'branch')
  assert(book.visible().includes(other))
  assert.equal(book.visible().filter(m=>m.kind==='pin').length,3)
  book.fork(hot.at-1,1)
  assert.equal(book.visible().length,1)
  assert.equal(book.before(1000).at,0)
  const clone=structuredClone(world)
  const play=rebuild(B,clone,result.rec.orders,0,11,()=>{})
  assert(play.advance(Infinity))
  assert.equal(play.time,11)
  const takeover=new AbortController()
  takeover.abort()
  const early=await firstSkirmish15({B},world,rec,()=>{},new AbortController().signal,takeover.signal)
  assert(early.handed)
  assert.deepEqual(early.ui,{big:true})
  assert.equal(early.world.s.time,.05)
  assert.equal(early.world.review15.at,.05)
  const cancel=new AbortController()
  cancel.abort()
  await assert.rejects(()=>firstSkirmish15({B},world,rec,()=>{},cancel.signal),/取消/)
  await assert.rejects(()=>firstSkirmish15({B},world,result.rec,()=>{},cancel.signal),/新的单人/)
 }
 const {B,world,rec}=start(1,-1)
 const done=await firstSkirmish15({B},world,rec,()=>{},new AbortController().signal)
 assert.deepEqual(done.ui,{big:true})
 assert.equal(done.world.s.time,300)
 console.log('PASS independent opening, own shooter, casualties, cancel, bounded wait, anchors and regular replay')
}
