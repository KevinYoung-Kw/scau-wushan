// SPDX-License-Identifier: MIT
// Node 24, no browser, download or full match. Use the real simulation and
// a flat test surface to isolate the match rules from navigation and assets.
const assert=require('node:assert/strict')
const {equipment,exercise}=require('./sim.js')
const {terrain}=require('./terrainRevision.js')
const {rules,sizes,startMatch,settleMatch}=require('./rules.js')
const {headcount,chapters,chapterRules}=require('./organization.js')
const {siegeConfig,battleResult}=require('./siege.js')
const {hasLines}=require('./fronts.js')
const {adjudicateRealExercise}=require('./wargame.js')
const {combatDamage,doctrineOf,unitSpeed,validDoctrine}=require('./tactics.js')
const {checkpoint,resumeCheckpoint}=require('./match13.js')
const {encoder,decoder}=require('./protocol.js')
const noop=()=>{}
const P={bounds:[-2500,-2500,2500,2500],height:()=>0,hit:()=>null,
 clear:()=>true,segment:()=>true,connected:()=>true,route:(x,z,X,Z)=>[[X,Z]]}
terrain.breakthrough??=[]
terrain.conquest??=[]
const B=exercise(P)
const area={field:'campus',size:16,roster:'battalion',mode:'control',exercise:'real'}
const race={...area,exercise:'standard'}
const spoof={rulesVersion:15,victory:'chapter',limit:1,holdTime:1,sectorTime:1,target:1,
 stock:900,capacity:900,tickets:900,cycles:99,defence:[9999],grants:[9999],rotation:1}
for(const field of ['campus','lake'])for(const mode of ['control','rotate','eliminate'])
 for(const exercise of ['real','standard'])for(const size of sizes){
  const cfg={field,mode,exercise,size,roster:'battalion'},r=rules(cfg)
  assert.deepEqual(rules({...cfg,...spoof}),r)
  assert.deepEqual(rules(JSON.parse(JSON.stringify(r))),r)
  const timed=field==='campus'&&mode==='control'&&exercise==='real'
  assert.equal(r.victory,timed?'area':mode==='eliminate'?'eliminate':'points')
  assert.equal(r.limit,field==='campus'?900:240)
  assert.equal(r.stock,exercise==='real'||mode==='eliminate'?0:size)
  assert.equal('rotation' in r,mode==='rotate')
  assert.equal('target' in r,!timed)
  for(const key of ['tickets','capacity','defence','grants','cycles','sectorTime','holdTime','pace'])assert(!(key in r))
 }
assert.equal(rules({...chapterRules(1),size:16}).victory,'area')
assert.equal(rules({...chapterRules(0),field:'lake'}).victory,'points')
assert.equal(rules({...chapterRules(0),mode:'eliminate'}).victory,'eliminate')
assert.equal(rules({...chapterRules(2),exercise:'standard'}).victory,'points')
for(const id of [null,'0',-1,.1,99])assert.equal(rules({...area,chapter:id}).victory,'area')
for(const d of ['constructor','toString','__proto__',['armor'],undefined])assert.equal(validDoctrine(d),'balanced')
console.log('PASS 84 mode/roster combinations, canonical terms and invalid choices')

function shot(s,t,army){
 const a={x:0,z:80,k:1,t:1-t},v={x:0,z:0,yaw:0,k:1,t,army}
 return combatDamage(a,v,equipment[1].damage,P,s)
}
function legacy(s){
 delete s.rules.rulesVersion
 delete s.rules.victory
 Object.assign(s.rules,{rotation:90,target:s.battle?2000:1400})
 return s
}
function rush(s){
 s.time=2
 Object.assign(s.air[0],{available:72,next:72})
 return B.order(s,0,{mode:'rush',action:'air',round:0,ids:[0],air:s.air[0].k})
}
for(const [pace,size,capacity,sector,hold] of [['quick',60,420,480,10],['realism',156,1260,1200,45]]){
 const cfg=siegeConfig(0,pace),s=B.init({...cfg,...spoof,chapter:0}),r=s.rules
 assert.deepEqual(r,rules(cfg))
 assert.equal(r.victory,'siege')
 assert.equal(r.rulesVersion,16)
 assert.equal(r.chapter,undefined)
 assert.equal(r.target,undefined)
 assert.deepEqual([r.size,r.sectorTime,r.holdTime,r.limit,s.battle.tickets],[size,sector,hold,sector*5,capacity])
 assert.equal(s.zones.filter(z=>z.team===1).length,9)
 const credit=pace==='quick'?315:240
 assert.deepEqual(s.battle.grants,Array(4).fill(credit))
 assert.equal(adjudicateRealExercise(s,.05,assert.fail),false)
 const old=legacy(structuredClone(s))
 for(const t of [0,1]){
  for(const z of s.zones)z.team=1-t
  for(const z of old.zones)z.team=1-t
  for(let lane=0;lane<3;lane++){
   assert.deepEqual(shot(s,t,lane),{amount:28,tag:'',mult:.58})
   assert.equal(shot(old,t,lane).amount,31)
   assert.equal(shot(old,t,lane).tag,'encircle')
  }
 }
 assert(hasLines(r),'full-force command must stay available')
 assert.equal(rush(s),0)
 assert.equal(s.air[0].available,72)
 assert.equal(B.perspective(s,0).logistics,undefined)
 assert.equal(rush(old),1)
 assert.equal(old.air[0].available,52)
 const view=B.perspective(s,1)
 view.battle.defence[0]=-1
 view.battle.grants[0]=-1
 assert(s.battle.defence[0]>0)
 assert.equal(s.battle.grants[0],credit)
 for(const doctrines of [['aircav','armor'],['armor','aircav']]){
  const board=B.init({...cfg,doctrines})
  for(const t of [0,1]){
   const doc=doctrineOf(board,t),air=doctrines[t]==='aircav',scale=air?1.06:1
   assert.deepEqual([doc.speed,doc.reconSpeed,doc.vision],[scale,scale,scale])
   for(const k of [0,1,2,3]){
    const u=board.u.find(v=>v.t===t&&v.k===k)
    assert.equal(u.vision,Math.round(equipment[k].vision*scale))
    assert.equal(unitSpeed(k,equipment,doc,board),equipment[k].v*scale*(pace==='quick'?.76:k===2?.46:.64))
    if(k===1)assert.equal(u.maxHp,air?304:368)
   }
   assert.equal(shot(board,1-t,0).amount,air?28:31)
   const prior=doctrineOf({...old,doctrines},t)
   assert.equal(prior.reconSpeed,air?1.1:.92)
   assert.equal(prior.vision,air?1.12:1)
  }
 }
}
for(const cfg of [area,race,chapterRules(0)]){
 const s=B.init({...cfg,doctrines:['aircav','armor']})
 assert.equal(doctrineOf(s,0).vision,1.12)
 assert.equal(doctrineOf(s,1).reconSpeed,.92)
 assert.equal(rush(s),1)
 assert.equal(rush(s),0,'each window has one resupply allowance')
 for(const z of s.zones)z.team=1
 assert.equal(shot(s,0,0).tag,'encircle','rear areas remain active on the simultaneous fronts')
}
console.log('PASS neutral siege opening on both sides, old modifiers, doctrine scope and resupply')

// Terminal fixtures use remote squads with exact head counts. A real step
// still processes the beacons, line scoring, grace period and time limit.
function match(cfg){
 const r=rules(cfg),s=startMatch(r,Array.from({length:9},(_,i)=>[100*i,0,'ABCDEFGHI'[i]]))
 s.u=[0,1].map(t=>({t,x:-500,z:0,k:1,people:headcount(r)}))
 s.sites=[]
 return s
}
function claim(s,n,t=0,offset=0){
 for(const z of s.zones.slice(offset,offset+n))Object.assign(z,{team:t,bar:t?-1:1})
}
function tick(s,time){
 s.time=time
 settleMatch(s,.05,P,noop)
 return s.win
}
{
 const s=match(area)
 claim(s,7)
 s.wg.holdClock[0]=19.95
 s.zones[6].closed=71
 assert.equal(tick(s,70.05),-1)
 assert.equal(s.wg.holdClock[0],0)
 assert.deepEqual(s.score,[0,0])
 assert.equal(s.links,undefined)
 assert.equal(s.stats[0].bonus,0)
 s.wg.holdClock[0]=19.95
 assert.equal(tick(s,71),0)
 const end=structuredClone(s)
 settleMatch(s,.05,P,noop)
 assert.deepEqual(s,end,'a finished match must not award a second result')
}
for(const t of [0,1]){
 const s=match(area)
 s.u[t].people=49
 assert.equal(tick(s,14.95),-1)
 s.u[t].people=48
 assert.equal(tick(s,15),-1)
 assert.equal(tick(s,15.05),1-t)
 const final=match(area)
 claim(final,2,t)
 claim(final,1,1-t,4)
 final.u[t].people=49
 assert.equal(tick(final,900),1-t,'strength breaks a one-point lead at expiry')
}
{
 const s=match(area)
 s.u.forEach(u=>u.people=48)
 assert.equal(tick(s,15.05),2)
 assert.equal(tick(match(area),900),2)
 const p=match(race)
 claim(p,3)
 assert.equal(tick(p,70.05),-1)
 assert.equal(p.score[0],.3)
 p.score[0]=p.rules.target-.01
 assert.equal(tick(p,71),0)
 const old=legacy(match(area))
 claim(old,3)
 tick(old,70.05)
 assert.equal(old.score[0],.3)
}
for(const [i,c] of chapters.entries()){
 const pass=match(chapterRules(i)),fail=match(chapterRules(i))
 assert.equal(pass.rules.victory,'chapter')
 assert.equal(pass.rules.limit,c.limit)
 claim(pass,[1,2,4][i])
 if(i===1)pass.sites.push({team:0,built:true})
 pass.wg.holdClock[0]=c.seconds-.05
 assert.equal(tick(pass,c.limit),0,'chapter completion wins on its last tick')
 assert.deepEqual(pass.score,[0,0])
 claim(fail,i===2?3:7,0,1)
 fail.u[1].dead=1
 fail.wg.holdClock[0]=24.95
 assert.equal(tick(fail,c.limit-.05),-1,'the opponent exiting cannot complete a chapter')
 assert.equal(fail.wg.holdClock[0],0)
 assert.equal(tick(fail,c.limit),1)
}
console.log('PASS area time, hold, joint losses, score race, legacy points and all chapter endings')

function settleSiege(s){
 battleResult(s,.05,(_,win,reason)=>Object.assign(s,{win,reason}),noop)
}
{
 const s=B.init(siegeConfig()),b=s.battle
 for(let phase=0;phase<4;phase++){
  s.time=240*(phase+1)
  b.tickets=20
  s.zones[phase*2].secured=s.zones[phase*2+1].secured=true
  settleSiege(s)
  assert.equal(b.tickets,335)
  assert.equal(b.bonus,phase===3?0:315)
 }
}
{
 const s=B.init(siegeConfig(0,'realism')),b=s.battle
 const old=legacy(structuredClone(s))
 Object.assign(old.battle,{capacity:1125,bonus:300,tickets:50,grants:[300,330,360,390]})
 const saved=structuredClone(checkpoint(B,old,0,false))
 const restored=resumeCheckpoint(B,saved)
 for(const z of restored.zones.slice(0,2))z.secured=true
 restored.time=900
 settleSiege(restored)
 assert.deepEqual([restored.battle.tickets,restored.battle.bonus,restored.battle.capacity],[350,330,1125])
 assert.deepEqual([b.tickets,b.bonus,b.capacity],[1260,240,1260])
 b.phase=4
 b.tickets=1
 s.u.find(u=>!u.t&&!u.dead).people--
 Object.assign(s.zones[8],{team:0,present:true,bar:1,held:44.95})
 s.time=b.deadline
 settleSiege(s)
 assert.equal(s.win,1,'loss of last ticket precedes simultaneous final hold')
 assert.match(s.reason,/票耗尽/)
}
for(const pace of ['realism','quick']){
 const s=B.init(siegeConfig(0,pace)),b=s.battle,z=s.zones[8]
 b.phase=4
 s.time=b.deadline=s.rules.limit
 Object.assign(z,{team:0,present:true,bar:1})
 const u=s.u.find(v=>!v.t&&!v.dead)
 Object.assign(u,{claimZone:8,occupying:1})
 settleSiege(s)
 if(pace==='realism'){assert.equal(s.win,1);assert.equal(b.overtimeAt,undefined);continue}
 assert.equal(s.win,-1)
 assert.equal(b.deadline,s.time+60)
 u.occupying=0
 z.present=false
 s.time+=.05
 settleSiege(s)
 s.time+=3
 settleSiege(s)
 assert.equal(s.win,1)
}
for(const cfg of [siegeConfig(),area,race,chapterRules(1)]){
 const s=B.init({...cfg,doctrines:['armor','aircav']})
 const copy=resumeCheckpoint(B,structuredClone(checkpoint(B,s,1,false)))
 const send=encoder(),receive=decoder(assert.fail)
 for(let n=0;n<2;n++){
  const frame={team:1,s:B.perspective(s,1)}
  const msg=send(frame)
  assert.equal(msg.type,n?'delta':'full')
  const read=receive(JSON.parse(JSON.stringify(msg))).s
  assert.deepEqual(read.rules,s.rules)
  assert.equal(read.battle?.tickets,s.battle?.tickets)
  B.step(s,.05,0)
  B.step(copy,.05,0)
  assert.deepEqual(copy,s,'resume must reproduce the next simulation tick')
 }
}
console.log('PASS legacy credits, simultaneous ticket/hold expiry, overtime, checkpoint and full/delta wire')
