// SPDX-License-Identifier: MIT
// A signed command, the queue which acts on it and a seat's live view
// have different lifetimes. Exercise those boundaries on the same state.
const assert=require('node:assert/strict')
const {exercise}=require('./sim.js')
const {siegeConfig}=require('./siege.js')
const {encoder,decoder}=require('./protocol.js')
const {staffMayOrder,authorize16,describeOrder16}=require('./orderAuthority16.js')
const {terrain}=require('./terrainRevision.js')
const {checkpoint,resumeCheckpoint}=require('./match13.js')
const P={bounds:[-2500,-2500,2500,2500],height:()=>0,hit:()=>null,clear:()=>true,
 segment:()=>true,connected:()=>true,route:(x,z,X,Z)=>[[X,Z]]}
terrain.breakthrough??=[]
terrain.conquest??=[]
const B=exercise(P)
for(const team of [0,1]){
 const s=B.init(siegeConfig(team,'realism'))
 const [a,b]=s.u.filter(u=>u.t===team&&!u.dead&&u.k===2)
 const later=s.u.find(u=>u.t===team&&u.dead&&!u.out)
 const stranger=s.u.find(u=>u.t!==team&&!u.dead)
 const ids=[a.i,b.i],base=s.stats[team].orders
 const cmd=(mode,more={})=>B.order(s,team,{mode,ids,...more})
 const point=(x=12)=>({x:a.x+(team?-x:x),z:a.z})
 assert.equal(B.order(s,2,{ids,mode:'hold'}),0)
 assert.equal(cmd('hold',{ids:[stranger.i,'0',NaN,-1]}),0)
 assert.equal(cmd('front',{front:20}),0)
 assert.equal(cmd('line',{x:NaN,z:1}),0)
 assert.equal(s.commandSeq16,undefined)
 const steps=Array.from({length:8},(_,i)=>({mode:i%2?'push':'move',...point(10+i*5)}))
 const first={ids:[a.i,later.i],mode:'itinerary',action:'replace',includeWaiting:true,
   steps,automatic:true,assigned:true,record15:false}
 // Even the old fourth argument on the public entry point is untrusted.
 assert.equal(B.order(s,team,first,true),2)
 assert.equal(s.stats[team].orders,base+1)
 assert.equal(s.commandSeq16[team],1)
 assert.equal(s.commandLog[team].length,1)
 assert.deepEqual(s.commandLog[team][0].ids,[a.i,later.i])
 assert.equal(s.commandLog[1-team].length,0)
 assert.equal(a.command16.id,later.command16.id)
 assert.equal(a.march15.length,8)
 assert.ok(a.manualOrder&&a.command16.manual&&later.later15)
 assert.equal(staffMayOrder(s,a),false)
 assert.equal(staffMayOrder(s,later),false)
 assert.equal(authorize16(s,team,{mode:'hold',ids:first.ids},true),undefined)
 assert.equal(cmd('move',{ids:[a.i],queue:true,...point(65)}),0)
 const saved=a.command16
 // A ninth leg is rejected for A, but B is free. Neither the old
 // recovery nor A's signed route is to be touched by B's acceptance.
 a.retryOrder={at:100,issuer:saved.id,command:'move',goal:[a.x,a.z]}
 b.retryOrder={at:100,command:'move',goal:[b.x,b.z]}
 assert.equal(cmd('move',{queue:true,...point(70)}),1)
 assert.equal(a.retryOrder.at,100)
 assert.equal(a.command16,saved)
 assert.equal(a.march15.length,8)
 assert.equal(b.retryOrder,undefined)
 assert.equal(b.command16.id,2)
 assert.deepEqual(s.commandLog[team][0].ids,[b.i])
 assert.equal(cmd('safe'),2)
 assert.equal(a.command16,saved)
 assert.equal(cmd('itinerary',{ids:first.ids,action:'pause'}),2)
 assert.equal(a.paused15.length,8)
 assert.equal(a.retryOrder,undefined)
 assert.equal(later.later15.paused,true)
 assert.equal(later.command16.id,a.command16.id)
 const send=encoder(),receive=decoder(assert.fail)
 function checkView(state,first){
  const view=B.perspective(state,team),r=view.u[a.i]
  const message=send({team,s:view})
  assert.equal(message.type,first?'full':'delta')
  const read=receive(JSON.parse(JSON.stringify(message))).s.u[a.i]
  assert.deepEqual(read.command16,r.command16)
  assert.equal(read.intent16,r.intent16)
  assert.equal(r.command16.source,'hand')
  assert.equal(describeOrder16(r,1-team),'')
  assert.ok(describeOrder16(r,team))
  const enemy=B.perspective(state,1-team).u[a.i]
  for(const k of ['route16','command16','intent16','orders15'])assert.ok(!(k in enemy))
  return read
 }
 assert.equal(checkView(s,true).command16.state,'paused')
 assert.equal(cmd('itinerary',{ids:first.ids,action:'resume'}),2)
 assert.equal(a.march15.length,8)
 assert.equal(later.later15.paused,false)
 assert.equal(later.command16.id,a.command16.id)
 assert.equal(s.commandSeq16[team],4)
 assert.match(s.commandLog[team][0].text,/继续行军/)
 assert.match(s.commandLog[team][1].text,/暂停/)
 assert.equal(s.commandLog[team].length,4)
 assert.equal(cmd('hold',{ids:[a.i,a.i,stranger.i]}),1)
 assert.equal(a.march15,undefined)
 assert.equal(checkView(s,false).command16.state,'hold')
 assert.equal(staffMayOrder(s,a),false)
 assert.equal(cmd('front',{ids:[a.i],front:-1}),1)
 assert.equal(staffMayOrder(s,a),true)
 assert.equal(B.perspective(s,team).u[a.i].command16.source,'staff')
 const copy=resumeCheckpoint(B,structuredClone(checkpoint(B,s,team,false)))
 for(let n=0;n<3;n++){
  B.step(s,.05,0)
  const costs=B.profileStep(copy,.05,0)
  assert.equal(Object.keys(costs).length,8)
  assert.ok(Object.values(costs).every(v=>Number.isFinite(v)&&v>=0))
  assert.deepEqual(copy,s,'observation and saving must not alter the next tick')
 }
 const time=s.time;B.step(s,NaN,2);B.step(s,-1,2)
 assert.equal(s.time,time)
}
// A rear column moving right at a phase handoff should not turn through
// itself just because its point marker is a little closer to the left lane.
{
 const {distribution}=require('./sectorCommand.js')
 const pick=(body,autoSector=true,phase=1,path=[[130,0]])=>{
  const u={i:0,k:2,t:0,x:-10,z:0,group:0,slot:0,army:0,path,
   men:[{x:body,z:-3,hp:1},{x:body,z:3,hp:1},{x:1000,z:0,hp:0}]}
  const s={time:50,battle:{phase},zones:[0,1,2,3].map(i=>({x:i%2?120:-120,z:0,i})),
   u:[u],tasks:[{autoSector}],rules:{pace:'realism'}}
  return distribution(s,0,s.u).get(u)
 }
 assert.equal(pick(-40),3)
 assert.equal(pick(20),2)
 assert.equal(pick(-40,false),2)
 assert.equal(pick(-40,true,0),0)
 assert.equal(pick(-40,true,1,[]),2)
 assert.equal(pick(-11),2)
}
console.log('PASS command ownership, eight legs, partial commit, cancellation, autonomy, wire, measured resume')
