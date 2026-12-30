// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {formations15,marchWatch15}=require('./marchWatch15.js')
const {siegeConfig}=require('./siege.js')
const B=require('./testSimulation.cjs')
for(const pace of ['realism','quick']){
 const game=B.init(siegeConfig(0,pace))
 for(const team of [0,1]){
  const s=B.perspective(game,team)
  const groups=formations15(s,team)
  const mine=s.u.filter(u=>u.t===team).map(u=>u.i)
  assert.deepEqual(groups.flatMap(g=>g.units.map(v=>v.i)),mine)
  assert.equal(new Set(groups.map(g=>g.title)).size,groups.length)
  if(pace==='realism'){
   assert.equal(groups.length,51)
   assert.equal(groups.filter(g=>g.units.length===3).length,48)
   assert.equal(groups[50].title,'3营配属车组')
   assert.equal(groups[49].title,'3营4连4排')
  }
  for(const g of groups)assert(g.units.every(u=>u.t===team&&!u.hidden&&u.group===g.units[0].group))
 }
}
function frame(time,changes={}){
 const base={x:20,z:4,mode:'push',path:[[90,0]],slot:0,i:0,k:2,t:0}
 const enemy={...base,i:156,t:1,hidden:true}
 return {time,win:-1,rules:{roster:'battalion',pace:'realism',operation:'siege',brigades:13},
  u:[{...base,army:0,...changes},enemy],battle:{phase:0}}
}
const watch=marchWatch15()
function march(change={},end=15){
 watch.clear()
 for(let j=0;j<end;j++)assert.deepEqual(watch.observe(frame(j,change),0),[])
 return watch.observe(frame(end,change),0)
}
const queue=march({paceHold:'queue',regroup:true})
assert.equal(queue.length,1)
assert.equal(queue[0].reason,'等前队通过')
assert.equal(queue[0].elapsed,15)
assert.equal(watch.observe(frame(15),0)[0].elapsed,15) // paused
assert.equal(watch.observe(frame(16,{x:22}),0).length,0)
for(const mask of [{dead:3},{out:true},{hidden:true},{paused15:true},{occupying:1},{engage:0},{contact:0},
 {jobSite:1},{regroup:true},{sup:22},{infil:true},{breach:{}},{path:[]},{mode:'hold'},{paceHold:'contact'}])
 assert.deepEqual(march(mask),[])
for(const mask of [{serial15:2},{manualOrder:true},{path:[[110,0]]},{mode:'move'}]){
 march()
 assert.deepEqual(watch.observe(frame(16,mask),0),[])
}
assert.equal(march({blocked15:true,path:[]})[0].reason,'入场接令失败')
assert.equal(march({pending:true})[0].reason,'等待选路')
for(const t of [0,20]){march();assert.deepEqual(watch.observe(frame(t),0),[])}
march();assert.deepEqual(watch.observe({...frame(16),battle:{phase:1}},0),[])
march();assert.deepEqual(watch.observe(frame(16),1),[])
assert.deepEqual(watch.observe(frame(17),0),[])
march();watch.clear();assert.deepEqual(watch.observe(frame(16),0),[])
// An automatic queue held by a regroup flag can wait at the very same
// junction through a change of parking offset and a route retry.
watch.clear()
for(let j=0;j<=17;j++){
 const state=frame(j,j===13?{routeFailed:true,replanning:true,mode:'hold',path:[]}:
  {regroup:true,paceHold:'queue',path:[[j>10?137:98,20]]})
 state.tasks=[{zone:0}]
 const notes=watch.observe(state,0)
 assert.equal(notes.length,j<15?0:1)
}
console.log('Roster and local march observations OK')
