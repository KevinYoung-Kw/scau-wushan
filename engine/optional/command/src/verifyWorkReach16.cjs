// SPDX-License-Identifier: MIT
// Exercise real orders, queue resumes and construction ticks on a small flat map.
const assert=require('node:assert/strict')
const {routeQueue}=require('./routeQueue.js')
const {buildOrder,buildTick,shape}=require('./earthworks.js')
const {assignedHands}=require('./exposure.js')
const {gap,workReach}=require('./workAccess16.js')
const {nearbyCrew}=require('./fieldEngineering.js')

function setup({side=0,wall=false,reject=0,vehicle=false}={}){
 const calls=[]
 const P={
  use(){},clear:()=>true,height:()=>0,
  hit:(x,y,z,X,Y,Z)=>wall&&x>=30&&X===30&&Math.abs(z)>1,
  route:(x,z,X,Z)=>{
   calls.push([X,Z])
   return calls.length<=reject?[[90,50]]:[[X,Z]]
  }
 }
 const unit=(i,x)=>({i,k:2,slot:i,t:side,x,z:0,path:[],v:0,yaw:0,group:i,mode:'hold',pending:false,wait:0,engage:-1,people:7})
 const u=unit(0,0),friend=unit(1,vehicle?23:25)
 if(vehicle)friend.k=0
 const s={u:[u,friend],time:1,battle:{},rules:{field:'campus',operation:'siege',pace:'realism',brigades:3},
  zones:[],plans:[],tasks:[],sites:[],siteSequence:0,engineers:[{supply:120},{supply:120}]}
 const queue=routeQueue(P,[{r:1.65},{r:1.4},{r:.4}])
 function order(s,t,o){
  assert.deepEqual(o.ids,[0]);assert.equal(t,side)
  if(o.mode==='hold'){queue.cancel(s,u);u.path=[];return 1}
  assert.equal(o.mode,'move')
  return queue.enqueue(s,[u],o.x,o.z).length
 }
 const start=()=>buildOrder(P,s,side,{ids:[0],mode:'build',kind:'sand',x:30,z:0},order,()=>{},()=>{})
 return {s,u,friend,P,queue,start,order,calls}
}

for(const side of [0,1])for(const vehicle of [false,true]){
 const {P,s,u,friend,queue,start,order}=setup({side,vehicle,wall:true})
 assert.equal(start(),1)
 const b=s.sites[0]
 assert.equal(u.jobSite,b.id)
 assert.equal(s.engineers[side].supply,100)
 queue.pump(s)
 assert.ok(u.path.length)
 const [x,z]=u.path.at(-1)
 assert.ok(workReach(P,s,b,x,z))
 assert.ok(Math.hypot(x-friend.x,z-friend.z)>=(vehicle?7.3:4))
 assert.equal(u.routeFailed,false)
 // A crew can commence work in place, but only after a real member arrives.
 Object.assign(u,{x,z,path:[]})
 buildTick(P,s,.05,order,()=>{})
 assert.equal(b.progress,0)
 assert.equal(b.state,'施工员就位中')
 u.builders=[{x:27,z:1,hp:1,work:true}]
 buildTick(P,s,.05,order,()=>{})
 assert.equal(b.state,'施工')
 assert.ok(b.progress>0)
 const hand=u.builders[0],escort={hp:1}
 assert.equal(assignedHands(u,escort),true) // travelling, no local work detail yet
 u.workHere=b
 assert.equal(assignedHands(u,hand),true)
 assert.equal(assignedHands(u,escort),false)
 const clock=b.progress
 u.engage=0
 assert.equal(assignedHands(u,hand),false)
 buildTick(P,s,.05,order,()=>{})
 assert.equal(b.state,'交战暂停')
 assert.equal(b.progress,clock)
 assert.equal(u.jobSite,b.id)
 assert.equal(u.builders[0],hand)
 // Unrelated specialist details remain active on contact.
 assert.equal(assignedHands({infil:1,runners:[hand],engage:0},hand),true)
 u.engage=-1
 assert.equal(assignedHands(u,hand),true)
 hand.work=false
 buildTick(P,s,.05,order,()=>{})
 assert.equal(b.state,'施工员就位中')
 assert.equal(b.progress,clock)
 hand.work=true
 buildTick(P,s,.05,order,()=>{})
 assert.equal(b.state,'施工')
 assert.ok(b.progress>clock)
}
{
 // A routing backend can return a prefix on its own. Such a result must
 // never silently replace a construction destination.
 const {P,s,u,queue,calls,start}=setup({reject:2})
 assert.equal(start(),1)
 queue.pump(s)
 assert.equal(calls.length,3)
 assert.ok(workReach(P,s,s.sites[0],...u.path.at(-1)))
 assert.equal(queue.stats(s).peak,3)
}
{
 const {s,u,queue,start}=setup({reject:3})
 start();queue.pump(s)
 assert.equal(u.routeFailed,true)
 assert.equal(u.path.length,0)
 assert.equal(queue.stats(s).failed,1)
}
{
 // The grid half of a suspended search must still respect its site after
 // restoring a checkpoint. Refuse the first off-site result, then continue.
 const {P,s,u,queue,start}=setup({reject:1})
 P.footRoute=()=>null
 start()
 queue.pump(s)
 assert.equal(u.pending,true)
 const saved=structuredClone({s,routes:queue.routeState(s)})
 const restored=routeQueue({...P,route:(x,z,a,b)=>[[a,b]]},[{r:1.65},{r:1.4},{r:.4}])
 restored.restoreRoutes(saved.s,saved.routes)
 s.time=saved.s.time=1.05
 queue.pump(s)
 restored.pump(saved.s)
 assert.deepEqual(saved.s.u[0].path,u.path)
 assert.ok(workReach(P,s,s.sites[0],...u.path.at(-1)))
}
{
 // New non-construction orders do not inherit the former site's rules.
 const {s,u,queue,start}=setup()
 start();delete u.jobSite
 queue.enqueue(s,[u],70,24)
 queue.pump(s)
 assert.deepEqual(u.path.at(-1),[70,24])
 assert.equal(queue.stats(s).completed,1)
}
{
 const p={segment:(x,z,X,Z,r)=>x>0&&r===.32}
 const s={operation:'siege',pace:'realism',brigades:3}
 const u={slot:2,k:2,men:Array.from({length:8},(_,j)=>({x:j===1?2:-2,z:0,hp:1,j}))}
 // A nearby radio operator cannot stand in for the three active builders.
 assert.equal(nearbyCrew(p,u,s,10,0),false)
 u.men[3].x=2
 assert.equal(nearbyCrew(p,u,s,10,0),true)
 u.men[3].hp=0
 assert.equal(nearbyCrew(p,u,s,10,0),false)
 const b={...shape('sand',30,0,1),y:0}
 assert.equal(gap(b,30,3),.5)
 for(const x of [30,30.9,37.2])assert.equal(workReach({hit:()=>false,height:()=>0},s,b,x,0),false)
}
console.log('Construction, queue and crew agree on reach, occupancy, supersession and failure')
