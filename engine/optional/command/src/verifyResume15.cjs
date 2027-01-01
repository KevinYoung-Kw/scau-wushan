// SPDX-License-Identifier: MIT
// Node 24. Does not need campus binaries or a browser.
const assert=require('node:assert/strict')
const {routeQueue}=require('./routeQueue.js')
const {footCost,trafficState,restoreTraffic}=require('./footTraffic.js')
const {observation,sightState,restoreSight}=require('./visibility.js')

function oldOccupancy(){
 const point=(x,z)=>({x,z,hp:1})
 const s={time:1,battle:{},u:[{i:0,t:0,k:2,men:[point(0,0)]},{i:1,t:0,k:2,men:Array.from({length:5},()=>point(6,0))}]}
 const ask=(s,resume)=>footCost(s,s.u[0],null,null,null,resume)(6,0)
 const price=ask(s)
 assert.ok(price>0)
 for(const m of s.u[1].men)m.x=90
 s.time=1.4
 const copy=structuredClone({s,traffic:trafficState(s)})
 const b=copy.s
 assert.equal(ask(b),0)
 restoreTraffic(b,copy.traffic)
 assert.equal(ask(b),price)
 assert.deepEqual(trafficState(s),trafficState(b))
 s.time=b.time=1.5
 assert.equal(ask(b,true),price)
 assert.equal(ask(s),0)
 assert.equal(ask(b),0)
 restoreTraffic(b)
 assert.equal(trafficState(b),undefined)
}
function staggeredSight(){
 const unit=(t,x)=>({i:t,t,x,z:0,k:0,vision:10})
 const a={time:2,u:[unit(0,0),unit(1,20)]}
 const P={hit:()=>null},eye=u=>[u.x,1,u.z]
 const {sight}=observation(P,eye,eye,()=>{},()=>{})
 sight(a,false)
 const {s:b,saved}=structuredClone({s:a,saved:sightState(a)})
 const cold=structuredClone(a)
 restoreSight(P,b,saved)
 for(const s of [a,b,cold]){
  s.time=2.05;s.u[1].x=4;sight(s,false)
 }
 assert.equal(a.sight[0][1],0)
 assert.equal(cold.sight[0][1],1)
 assert.deepEqual(a,b)
 for(const s of [a,b]){s.time=2.2;sight(s,false)}
 assert.deepEqual(a,b)
 assert.equal(b.sight[0][1],1)
 for(const s of [a,b]){s.time=2.25;s.u[1].x=50;sight(s,false)}
 assert.equal(b.sight[0][1],0)
 assert.deepEqual(a,b)
}
const equipment=[{r:1},{r:1},{r:.4}]
const unit=(k,i=0,x=0)=>({i,t:0,k,x,z:0,path:[],v:0,yaw:0,group:i,mode:'hold',pending:false,wait:0,engage:-1})
const normalized=nav=>{
 const {ms,maximum,astarMs,astarPeak,astarStep,...fields}=nav
 return fields
}
function suspended(kind){
 const direct=kind==='direct',lane=kind==='lane',two=kind==='two',column=kind==='column'
 const make=()=>{
  const calls=[]
  const routes=routeQueue({
   clear:()=>true,
   footRoute:(x,z,a,b)=>{calls.push(['foot',x,z,a,b]);return null},
   route:(x,z,a,b,r,options)=>{
    calls.push([options?'grid':'direct',x,z,a,b])
    if(direct&&options||!direct&&!column&&!lane&&a===20)return null
    return [[a,b]]
   }
  },equipment)
  return {calls,routes}
 }
 const A=make(),B=make(),s={time:1,u:column||lane?[unit(0,0,4),unit(2,1,-5)]:[unit(direct?0:2)]}
 A.routes.enqueue(s,s.u,20,0,column||lane?'column':'line')
 if(two||lane){
  // Preserve a pre-existing local credit request, reducing this tick to
  // two global searches. Test both sides of the yield to the grid.
  const save=A.routes.routeState(s)
  save.queue.localMiss=1;A.routes.restoreRoutes(s,save)
 }
 A.routes.pump(s)
 const a=A.routes.routeState(s)
 const job=a.queue.jobs[0][0]
 assert.ok(job?.cursor15,kind)
 assert.ok(!('gen' in job||'next' in job))
 if(direct)assert.equal(job.cursor15.direct,true)
 if(lane)assert.equal(job.cursor15.lane,true)
 if(!column&&!two&&!direct)assert.equal(job.cursor15.grid,true)
 const {world:b,record}=structuredClone({world:s,record:a})
 B.routes.restoreRoutes(b,record)
 A.calls.length=0
 for(const world of [s,b]){
  world.time+=.05
  // Moving the origin must not change an already dispatched search.
  world.u.at(-1).x+=2
 }
 const r1=normalized(A.routes.pump(s)),r2=normalized(B.routes.pump(b))
 assert.deepEqual(A.calls,B.calls,kind)
 assert.deepEqual(s,b,kind)
 assert.deepEqual(r1,r2,kind)
 assert.equal(r2.queued,0)
 assert.equal(r2.failed,0)
 assert.ok(b.u.at(-1).path.length>0)
 if(direct)assert.equal(B.calls[0][0],'direct')
 if(two)assert.equal(B.calls[0][0],'foot')
 if(lane)assert.equal(B.calls[0][0],'grid')
}
oldOccupancy()
staggeredSight()
for(const kind of ['direct','foot','two','lane','column'])suspended(kind)
console.log('PASS occupancy, sight, direct fallback, foot/grid, two slots, column lane and final search')
