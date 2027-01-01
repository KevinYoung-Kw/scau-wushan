// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {relieve}=require('./sectorSpace.js')
const {fieldDemand}=require('./fieldPosts.js')

// A squad with two survivors has arrived ahead of two fresh groups. The
// closer replacement is on the same busy approach as a pair of squads.
// The other can take the seat without sending a further platoon that way.
function row(t,options={}){
 const n=t?3:6,now=110
 const s={time:now,battle:{phase:0,approaches:[9,7],review:[0,0],moveAt:[500,500]},
  rules:{pace:'realism',radius:32},plans:[],tasks:[],u:[],
  zones:[{i:0,x:0,z:0,team:1-t,bar:t?1:-1},{i:1,x:300,z:0,team:1,secured:true}]}
 const add=(x,z,people=15)=>{
  const i=s.u.length
  const u={t,i,k:2,slot:i,army:0,group:Math.floor(i/3),people,cap:15,x,z,
   stance:'assault',engage:-1,contact:-1,path:[],occupying:0,claimZone:-1}
  s.u.push(u)
  s.tasks.push({zone:0,forZone:0,sector:0,kind:'zone',seat:i,autoSector:true,
   duty:i<n?'入点':'侧翼',life:0,since:0,next:0,formation:'auto'})
  return u
 }
 const holder=add(15,0,2)
 Object.assign(holder,{claimZone:0,occupying:2,engage:99})
 for(let i=1;i<n;i++)add(i===1?35:46,i>2?34:-3)
 const busy=add(56,0),free=add(0,95)
 if(options.narrow)s.battle.approaches[0]=3
 if(options.manual)s.tasks[0].autoSector=false
 if(options.player)free.manualOrder=true
 if(options.owned)s.zones[0].team=t
 if(options.reserved)s.tasks[free.i].autoSector=false
 if(options.handoff)s.tasks[free.i].handoff=150
 const calls=[]
 relieve(s,t,(_,u)=>calls.push(u.i))
 assert.equal(new Set(s.tasks.map(a=>a.seat)).size,s.tasks.length)
 assert.equal(s.tasks[busy.i].duty,'侧翼')
 assert.equal(s.tasks.filter(a=>a.duty==='入点').length,n)
 return {n,s,calls,holder,free}
}
for(const team of [0,1]){
 const {s,holder,free,calls}=row(team)
 assert.deepEqual(calls,[holder.i,free.i])
 assert.equal(s.tasks[free.i].seat,0)
 assert.equal(s.tasks[free.i].reason,'接防补位')
 assert.equal(holder.engage,99)
 s.time+=3
 relieve(s,team,(_,u)=>calls.push(u.i))
 assert.equal(calls.length,2,'repeated handover on the next review')
 for(const option of ['narrow','manual','player','owned','reserved','handoff'])
  assert.deepEqual(row(team,{[option]:true}).calls,[],option)
}
// Public signal + sustained own observation. A hidden enemy cannot be
// queried. A short glimpse or a friendly majority cannot call a reserve.
for(const t of [0,1]){
 const z={i:0,x:0,z:0,team:1-t,bar:t?1:-1}
 const s={rules:{radius:32},battle:{},time:100,sight:[[1],[1]],u:[{i:0,t:1-t,x:4,z:3}]}
 for(let i=0;i<=24;i+=3){
  s.time=100+i
  assert.equal(fieldDemand(s,t,z),i===24?4:3)
 }
 s.u[0]={i:0,t:1-t,get x(){throw Error('hidden coordinate')},get dead(){throw Error('hidden casualty')}}
 s.sight[t][0]=0
 s.time+=18
 assert.equal(fieldDemand(s,t,z),3)
 s.time+=6
 assert.equal(fieldDemand(s,t,z),2)
 z.bar=t?-.9:.9;z.team=t;s.time+=4
 assert.equal(fieldDemand(s,t,z),1)
}
console.log('PASS delegated relief, clear approach, fixed seat cap, old tasks, per-seat observation')
