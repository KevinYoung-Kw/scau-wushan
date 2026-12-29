// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {distribution,laneReport,rebalance}=require('./sectorCommand.js')
const {destination,initialSeats,relieve}=require('./sectorSpace.js')
const {arrive,battleAI,tickRelay}=require('./siege.js')
const {directives}=require('./directives.js')
const noop=()=>{}

function line(t,n){
 const s={time:100,rules:{operation:'siege',pace:'realism',radius:32,difficulty:'normal'},
  battle:{phase:0,review:[0,0],intel:[0,0],ops:[null,null],openGround:[false,false]},
  zones:[{i:0,x:0,z:0,team:1},{i:1,x:850,z:0,team:1}],u:[],plans:[],tasks:[],
  sight:[new Uint8Array(n+1),new Uint8Array(n+1)]}
 for(let i=0;i<n;i++){
  s.u.push({i,t,k:2,slot:i,army:0,group:Math.floor(i/3),people:15,cap:15,x:-150,z:0,
   stance:'assault',mode:'push',path:[],occupying:0,claimZone:-1,engage:-1,contact:-1})
  s.tasks.push({kind:'zone',sector:0,zone:0,forZone:0,seat:i,duty:'侧翼',autoSector:true,formation:'auto'})
 }
 return s
}
for(const t of [0,1]){
 const s=line(t,36),units=s.u.slice()
 for(const u of units.slice(30,33))Object.assign(u,{k:1,x:845})
 for(const u of units.slice(33))Object.assign(u,{dead:45,people:0,x:850})
 const hidden={i:36,t:1-t}
 for(const key of ['x','z','people','cap','dead'])Object.defineProperty(hidden,key,{get(){throw Error('hidden '+key)}})
 s.u.push(hidden)
 const dest=distribution(s,t,units)
 for(let i=0;i<units.length;i+=3)assert.equal(new Set(units.slice(i,i+3).map(u=>dest.get(u))).size,1)
 const groups=[0,1].map(id=>units.filter(u=>u.k===2&&!u.dead&&dest.get(u)===id).length)
 assert.deepEqual(groups,[21,9])
 s.zones[1].secured=true
 assert.deepEqual([...new Set(distribution(s,t,units).values())],[0])
 const lone=line(t,6)
 for(const u of lone.u.slice(0,3))u.x=850
 for(const u of lone.u.slice(3))u.k=1
 assert.equal(distribution(lone,t,lone.u).get(lone.u[0]),1)
}
console.log('PASS both commanders split a long crossing by effective infantry, excluding hidden units and waiting waves')
for(const t of [0,1]){
 const s=line(t,9)
 for(const a of s.tasks.slice(0,3))a.autoSector=false
 for(const a of s.tasks.slice(6))Object.assign(a,{sector:1,zone:1,forZone:1})
 for(const u of s.u.slice(6))Object.assign(u,{x:700,routeFailed:true})
 const q=laneReport(s,t)[1]
 assert.equal(q.foot,3);assert.equal(q.ready,0)
 const moved=[]
 for(const u of s.u.slice(0,3))u.routeFailed=true
 rebalance(s,t,()=>assert.fail('stripped last working platoon'))
 for(const u of s.u.slice(0,3))u.routeFailed=false
 rebalance(s,t,()=>assert.fail('disconnected'),{connected:()=>false})
 rebalance(s,t,(_,u)=>moved.push(u.i),{connected:()=>true})
 assert.deepEqual(moved,[3,4,5]);assert.equal(laneReport(s,t)[1].ready,3)
 s.time+=3;rebalance(s,t,()=>assert.fail('immediate reversal'))
}
console.log('PASS failed routes cannot mask a vacant front, fixed orders and connectivity preserved')
for(const t of [0,1]){
 const s=line(t,8),z=s.zones[0]
 s.zones[1].secured=true;Object.assign(z,{team:t,bar:t?-1:1})
 for(const a of s.tasks){delete a.seat;delete a.duty}
 const count=()=>s.tasks.filter(a=>a.duty==='入点').length
 initialSeats(s,s.u,z);assert.equal(count(),2)
 z.contest=true;s.time+=3;relieve(s,t,noop)
 assert.equal(count(),t?3:4)
 const q=line(t,1),a=q.tasks[0],u=q.u[0]
 q.zones[1].secured=true
 Object.assign(a,{duty:'入点',progressAt:5,lastDistance:150,retries:4})
 u.routeFailed=true;relieve(q,t,noop)
 assert.equal(a.reason,'改换入口');assert.equal(a.alternate,1)
 const P={clear:()=>true,connected:()=>true,hit:()=>null,height:()=>0,segment:(x,y,X,Y)=>Math.abs(y-Y)<1}
 const bridge=q.zones[7]={i:7,x:510,z:480};q.battle.phase=3
 Object.assign(a,{zone:7,forZone:7,alternate:0})
 const first=destination(P,q,u,a,bridge,.4);a.alternate=1
 const next=destination(P,q,u,a,bridge,.4)
 assert(first&&next&&a.directPost);assert.notDeepEqual(next,first)
}
console.log('PASS quiet garrison, bounded contest relief and distinct retry posts on a one-cell passage')
for(const t of [0,1]){
 const s=line(t,4),u=s.u[0]
 s.zones[0].secured=true;s.tasks[0]=null;s.battle.review[t]=150
 Object.assign(u,{infil:true,safe:true,mode:'move',path:[[0,0]]})
 s.battle.ops[t]={id:0,zone:0,automatic:true}
 s.tasks[2].autoSector=false;s.u[3].manualOrder=true
 tickRelay(s,.05,()=>assert.fail('obsolete mission'),noop)
 assert(u.changeLine&&!u.infil&&!u.safe&&!u.path.length)
 const orders=[]
 battleAI(s,t,(_,team,o)=>orders.push([team,o.mode,o.ids]))
 assert.deepEqual(orders,[[t,'front',[0,1]]])
 Object.assign(u,{manualOrder:true,infil:true,mode:'move',path:[[35,20]]})
 s.battle.ops[t]={id:0,zone:0}
 tickRelay(s,.05,noop,noop);assert.deepEqual(u.path,[[35,20]])
 const q=line(t,1)
 q.tasks[0].handoff=q.time;q.u[0].path=[[6,0]]
 let requests=0
 for(let i=0;i<20;i++){directives(q,t,()=>{requests++;return 0},noop);q.time+=.05}
 assert.equal(requests,1);assert.equal(q.tasks[0].handoff,undefined);assert(!q.u[0].path.length)
}
console.log('PASS stale automated targets released, manual paths preserved, no per-tick retry loop')
{
 const s=line(0,12),tried=[]
 for(const u of s.u)Object.assign(u,{home:[-180,10],dead:5})
 const P={clear:(x,z)=>{tried.push([x,z].join(','));return false}}
 assert.equal(arrive(s,s.u[0],P,[null,null,{r:.4}],noop),undefined)
 assert(tried.length>1);assert.equal(new Set(tried).size,tried.length)
 for(const u of s.u)Object.assign(u,{dead:0,cycles:+(u.i!==0)})
 initialSeats(s,s.u.slice(1),s.zones[0])
 assert.equal(s.tasks[0].seat,0)
 assert.equal(new Set(s.tasks.map(a=>a.seat)).size,s.u.length)
}
console.log('PASS repeated reinforcement pads checked once, fresh seats preserve existing assignments')
{
 const {frontIds,linePoints,entryPoint,gateHeading}=require('./breakthrough.js')
 const {typeAt,complement}=require('./organization.js')
 const {enlist}=require('./members.js')
 const eq=[{r:1.6},{r:2},{r:.4},{r:1.8}],ok=()=>true
 const clear={clear:ok,connected:ok,segment:ok}
 let slots=0,actors=0,checked=0
 // Use the mounted scenario's real gate coordinates with an unobstructed
 // surface. This isolates placement and the actual per-soldier layout.
 for(const pace of ['quick','realism'])for(let phase=0;phase<5;phase++)for(const t of [0,1]){
  const size=pace==='realism'?156:60,brigades=size/12
  const rules={operation:'siege',roster:'battalion',pace,size,brigades,radius:32}
  const zones=linePoints.map(([x,z],i)=>({i,x,z}))
  const s={rules,battle:{phase,approaches:zones.map(()=>2)},zones,u:[],tasks:[]}
  const ids=frontIds(phase),distance=([x,z])=>Math.min(...ids.map(i=>Math.hypot(x-zones[i].x,z-zones[i].z)))
  // Reject every option in turn so even the last fallback is exercised.
  const blocked={clear:(x,z)=>{checked++;assert(distance([x,z])>rules.radius+18);return false}}
  for(let slot=0;slot<size;slot++){
   const i=t*size+slot,k=typeAt(slot,rules),army=Math.floor(slot/(brigades*4))
   s.u.push({i,t,slot,k,army,cap:complement(slot,rules),home:entryPoint(rules,slot,t,phase),dead:1})
   s.tasks[i]={zone:ids[slot%ids.length]}
  }
  for(const u of s.u){
   assert.equal(arrive(s,u,blocked,eq,ok),undefined)
   const p=arrive(s,u,clear,eq,ok)
   assert(p&&distance(p)>rules.radius+18,'unsafe '+pace+' entry '+[phase,t,u.slot])
   slots++
   if(u.k!==2)continue
   const v={...u,x:p[0],z:p[1],dead:0,people:u.cap,yaw:gateHeading(t),maxHp:100,hp:100}
   enlist(clear,v,s)
   for(const m of v.men){assert(distance([m.x,m.z])>rules.radius+3);actors++}
  }
 }
 // Simulate a jam where the only clear cells are inside the exclusion
 // margin at either flag. No fallback may admit a unit into those cells.
 for(const t of [0,1])for(const k of [1,2]){
  const s=line(t,2),u=s.u[0]
  Object.assign(u,{k,home:[65,0],dead:1})
  Object.assign(s.u[1],{home:[900,0],dead:1})
  s.zones[1].secured=true
  const unsafe=(x,z)=>s.zones.some(g=>Math.hypot(x-g.x,z-g.z)<=50)
  assert.equal(arrive(s,u,{...clear,clear:unsafe},eq,ok),undefined)
  assert.equal(arrive(s,u,{...clear,connected:()=>false},eq,ok),undefined)
  assert.equal(arrive(s,u,clear,eq,()=>false),undefined)
  assert(arrive(s,u,clear,eq,ok))
 }
 console.log('PASS reinforcement clearance, both sides, all five phases, tested pads',checked,'slots',slots,'individuals',actors)
}
{
 const {rules}=require('./rules.js')
 const {frontIds,linePoints}=require('./breakthrough.js')
 const {initSiege,siegeConfig,battleResult,siegeView}=require('./siege.js')
 const {ledger,mayReplace,admissionLimit}=require('./forceLedger.js')
 const {canEnter}=require('./sectorSpace.js')
 function match(pace){
  const r=rules(siegeConfig(0,pace))
  const u=[0,1,1].map((t,i)=>({t,i,slot:i?i-1:0,k:2,army:0,group:0,cap:15,people:15,
   x:0,z:0,path:[[12,25]],manualOrder:i!==2,stance:'assault',mode:'move'}))
  const s={rules:r,u,time:0,timeline:[{}],zones:linePoints.map(([x,z],i)=>({i,x,z})),
   tasks:[null,null,{zone:0,sector:0,kind:'zone',autoSector:true}],plans:[],events:[],engineers:[{supply:0},{supply:0}]}
  initSiege(s)
  Object.assign(u[2],{dead:6,heldBack:true,entry:300,cycles:1,people:0,path:[]})
  return s
 }
 function advance(s,at){
  s.time=at
  for(const i of frontIds(s.battle.phase))s.zones[i].secured=true
  battleResult(s,.05,()=>assert.fail('early finish'),noop)
 }
 const s=match('realism'),b=s.battle,red=s.u[1],queued=s.u[2]
 assert.equal(admissionLimit(s,1),510)
 for(let p=1;p<=4;p++){
  const at=804.7*p,prior=b.defence[p-1],cap=b.defence[p]
  b.arrived[1]=prior-15
  advance(s,at)
  assert.equal(b.phase,p);assert.equal(b.phaseStartedAt,at)
  assert.equal(b.arrived[1],prior-15);assert.equal(ledger(s,1).admission,135)
  assert.deepEqual(red.path,[[12,25]]);assert.deepEqual(s.u[0].path,[[12,25]])
  assert(queued.heldBack&&queued.dead===6&&queued.entry===300&&queued.cycles===1)
  assert(frontIds(p).includes(s.tasks[2].zone))
  for(const [dt,opened] of [[0,120],[4.999999,120],[5,150],[49.95,390],[50,420],[55,435]]){
   s.time=at+dt
   const available=Math.min(prior+opened,cap)
   assert.equal(admissionLimit(s,1),available)
   b.arrived[1]=available-15
   assert(canEnter(s,queued));b.arrived[1]++
   assert(!canEnter(s,queued));assert(canEnter(s,{...queued,k:1,cap:4}))
   const l=siegeView(s,1).ledger
   assert.equal(l.admission,14);assert.equal(l.admissionPending||0,cap-available)
   assert.equal(l.field+l.losses+l.due+l.reserve,l.limit)
   assert.equal(siegeView(s,0).ledger.admissionPending,undefined)
   if(dt===4.999999){
    assert.equal(l.nextReleaseIn,1)
    const saved=structuredClone(s)
    assert.deepEqual(ledger(saved,1),l)
    saved.time=at+5
    assert.equal(ledger(saved,1).admission,44)
    assert(canEnter(saved,saved.u[2]))
    assert.equal(ledger(s,1).admission,14)
   }
   if(available<cap){
    b.arrived[1]=available
    assert(mayReplace(s,red),'temporary gate must not cancel a future replacement')
    assert(!canEnter(s,queued));assert.equal(ledger(s,1).admission,0)
   }else assert.equal(l.nextReleaseIn,undefined)
  }
 }
 const old=match('realism')
 advance(old,810);delete old.battle.phaseStartedAt
 old.battle.arrived[1]=903
 assert.equal(ledger(old,1).admission,27)
 advance(old,1500)
 assert.equal(ledger(old,1).admission,147)
 const quick=match('quick')
 advance(quick,240)
 assert.equal(admissionLimit(quick,1),quick.battle.defence[1])
 assert.equal(ledger(quick,1).admissionPending,undefined)
 console.log('PASS gradual defender admission, carryover, live orders, waitlist, simulation clock, saved game and legacy limits')
}

// A stationary marker can have moving members. Never show a hidden unit.
{
 const {decision,trafficStatus}=require('./directorData.js')
 const s=line(0,2),u=s.u[0]
 Object.assign(u,{v:0,wait:.55,path:[[2,3]],paceHold:'queue',
  foot:[0,0,0,0,0,80,0,1,0,0,0,13,80,0,2,0,0,0,8,80,0]})
 const seen=decision(s,u,0)
 assert.equal(seen.state,'等待让行')
 assert.match(seen.why,/2 人移动/)
 assert.equal(decision(s,u,1),undefined)
 assert.equal(trafficStatus({...u,v:1}),'跟队缓行')
 assert.equal(trafficStatus({...u,paceHold:'bypass'}),'绕行')
 assert.equal(trafficStatus({...u,paceHold:'contact'}),'')
 assert.equal(trafficStatus({...u,engage:1}),'')
 assert.equal(trafficStatus({...u,hidden:true}),'')
 assert.equal(trafficStatus({...u,pending:true}),'')
 assert.equal(trafficStatus({...u,routeFailed:true,replanning:true}),'重选路线')
 assert.equal(trafficStatus({...u,routeFailed:true}),'前路受阻')
 const vehicle={...u,foot:undefined,k:3}
 assert.equal(decision(s,vehicle,0).state,'等待让行')
 assert.equal(trafficStatus({...vehicle,path:[]}),'')
 console.log('PASS traffic status distinguishes waiting, moving, fighting and failed orders')
}
