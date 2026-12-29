// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {packView,unpackView}=require('./simulationChannel.js')
const {presentationClock,sampleView}=require('./sample13.js')

const send=[],receive=[]
const reserve={i:0,t:0,k:2,dead:45,entry:90,path:[],home:[13,-0]}
const hidden={i:1,t:1,k:2,slot:1,group:0,hidden:true,dead:1}
const squad={i:0,t:0,k:2,dead:0,x:1,z:0,yaw:3.1,gun:-3.1,
 path:[[30.125,-0],[Math.PI,13]],foot:[0,100,-100,330,14,97,2048,5,123,98,30,19,100,8192]}
const enemy={i:1,t:1,k:2,dead:0,x:2,z:0,yaw:0,gun:0,foot:[3,-19,11,-7,0,100,512]}
function roundtrip(rows,compressed){
 const input={time:5,u:rows}
 const view=structuredClone(input)
 const data=packView(view,send)
 assert.deepEqual(view.u.map(a=>typeof a==='number'),compressed)
 const save={s:{u:[squad]},routes:[squad.path]}
 const m=structuredClone({view,save,data},{transfer:[data.buffer]})
 assert.equal(data.buffer.byteLength,0)
 unpackView(m.view,m.data,receive)
 assert.deepEqual(m.view,input)
 assert.deepEqual(m.save,save)
 return m.view
}
const full=[false,false]
const first=roundtrip([reserve,hidden],full)
// A consumer changing its copy must not change a later reserve or reveal
// stale fields after a sight transition.
first.u[0].home[0]=7
first.u[0].path.push([9,8])
first.u[1].x=8
roundtrip([{...reserve,dead:44.95},hidden],[true,true])
roundtrip([{...reserve,heldBack:true},hidden],[false,true])
roundtrip([reserve,enemy],full)
roundtrip([squad,hidden],full)
roundtrip([{...squad,path:[],foot:[]},hidden],[false,true])
roundtrip([reserve,enemy],full)
roundtrip([reserve,hidden],[true,false])
assert.throws(()=>unpackView({u:[1]},new Float64Array(),[]))
assert.throws(()=>unpackView({u:[squad]},new Float64Array(1),[]))

const before={u:[squad,enemy],time:1}
const next={u:[{...squad,x:2,yaw:-3.1},hidden],time:1.05}
const half=sampleView(before,next,.5)
assert.equal(half.u[0].x,1.5)
assert(Math.abs(Math.abs(half.u[0].yaw)-Math.PI)<1e-6)
assert.equal(half.u[0].priorFoot,squad.foot)
assert.deepEqual(half.u[1],hidden)
for(const change of [{i:2},{t:1},{k:1},{out:true},{dead:1},{x:100}]){
 const b={...squad,...change}
 assert.equal(sampleView(before,{time:1.1,u:[b]},.5).u[0],b)
}

// 60 Hz display, 20 Hz simulation and repeatable worker delay. The cursor
// must stay between real poses and reduce the error in distance per frame.
const clock=presentationClock(),lag=[16,12,7,10,25,14,8,10,20,15,5,13,11,10]
let tick=0,last=0,oldLast=0,error=0,oldError=0
for(let i=0;i<240;i++){
 const now=i*1000/60
 while(now>=(tick+1)*50+lag[tick%lag.length])tick++
 const arrival=tick*50+lag[(tick+lag.length-1)%lag.length]
 const to=tick*.05,from=Math.max(0,to-.05)
 const t=clock(from,to,now,arrival,1)
 const shown=from+(to-from)*t,old=Math.min(to,from+Math.max(0,now-arrival)*.001)
 assert(t>=0&&t<=1&&shown>=last)
 if(i>=60){
  error+=(shown-last-1/60)**2
  oldError+=(old-oldLast-1/60)**2
 }
 last=shown;oldLast=old
}
assert(error<oldError*.5)
const rate=presentationClock()
const fast=rate(4,4.1,1018,1000,4)
assert(rate(4,4.1,1020,1000,1)>=fast)
assert.equal(rate(4.1,4.1,1025,1000,1),1)
assert.equal(rate(4,4.1,1030,1000,1),1)
