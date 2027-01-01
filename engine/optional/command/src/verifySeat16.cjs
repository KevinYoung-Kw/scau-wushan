// SPDX-License-Identifier: MIT
// Run with Node 24. A flat, clear surface isolates the authority clocks
// and automatic order gates from terrain, drawing and network setup.
const assert=require('node:assert/strict')
const {exercise}=require('./sim.js')
const {terrain}=require('./terrainRevision.js')
const {chapterRules}=require('./organization.js')
const {difficultyFor16,opponentSeat16}=require('./seatDifficulty16.js')
const {matchEngine,checkpoint,resumeCheckpoint}=require('./match13.js')
const {autoSupport}=require('./airSupport.js')
const {tickWorks}=require('./fieldworks.js')
const {tickWargame}=require('./wargame.js')
const {settleMatch}=require('./rules.js')
const {roomSetup16}=require('./roomSetup16.js')
const {encoder,decoder}=require('./protocol.js')
const noop=()=>{}
const P={bounds:[-2500,-2500,2500,2500],height:()=>0,hit:()=>null,
 clear:()=>true,segment:()=>true,connected:()=>true,route:(x,z,X,Z)=>[[X,Z]]}
terrain.breakthrough??=[]
terrain.conquest??=[]
const B=exercise(P)
const area={field:'campus',size:16,roster:'battalion',mode:'control',exercise:'real'}
const race={...area,exercise:'standard'},siege={...area,operation:'siege'}
const fixtures=[{field:'lake',size:4},area,race,{...race,mode:'rotate'},{...race,mode:'eliminate'},
 chapterRules(0),chapterRules(1),chapterRules(2),{...siege,pace:'quick'},{...siege,pace:'realism'}]
const clocks=s=>s.battle?s.battle.review:s.brain
const period=(s,d)=>s.battle?(d==='easy'?10:d==='hard'&&s.opponent16!=null?3:5):{easy:4.8,normal:2.6,hard:1.55}[d]
const levels=s=>[0,1].map(t=>difficultyFor16(s,t))
const near=(a,b)=>assert(Math.abs(a-b)<1e-6)
const forged={opponent16:0,opponentReview16:.01,setup:false,playerSeat:1,bot:2,rulesVersion:15}
for(const team of [undefined,null,'1',false,2,-1])assert.equal(opponentSeat16({team,...forged}),null)
assert.equal(opponentSeat16(Object.create({team:0})),null)
for(const cfg of fixtures){
 for(const difficulty of ['easy','normal','hard'])for(const team of [0,1]){
  const config={...cfg,...forged,team,difficulty}
  const s=B.init(config)
  assert.equal(s.opponent16,1-team)
  assert.equal(s.setup,true)
  assert.deepEqual(levels(s),team?[difficulty,'normal']:['normal',difficulty])
  const next=structuredClone(checkpoint(B,s,team,true))
  B.step(s,.05,2)
  for(const t of [0,1])near(clocks(s)[t],.05+period(s,t===team?'normal':difficulty))
  if(s.battle&&difficulty==='hard'){
   // A new challenge round has its own clock, including after handoff.
   const saved=resumeCheckpoint(B,structuredClone(next))
   assert.equal(saved.battle.opponentReview16,3)
   B.step(saved,.05,2)
   assert.deepEqual(saved.battle.review,s.battle.review)
   const previous=resumeCheckpoint(B,structuredClone(next))
   delete previous.battle.opponentReview16
   B.step(previous,.05,2)
   assert.deepEqual(previous.battle.review,[5.05,5.05])
   for(let k=0;k<60;k++)B.step(saved,.05,2)
   near(saved.battle.review[1-team],6.05)
   near(saved.battle.review[team],5.05)
  }
  const old=resumeCheckpoint(B,next)
  delete old.opponent16
  assert.deepEqual(levels(old),[difficulty,difficulty])
  B.step(old,.05,2)
  for(const t of [0,1])near(clocks(old)[t],.05+period(old,difficulty))
  if(difficulty==='normal'){
   const {opponent16,...current}=s
   assert.deepEqual(current,old)
  }
 }
 const source=B.init({...cfg,...forged,team:1,difficulty:'hard'})
 const request=roomSetup16(source.rules).request
 assert(!Object.hasOwn(request.config,'team')&&!Object.hasOwn(request.config,'opponent16'))
 const room=B.init({...request.config,...forged})
 assert.equal(room.opponent16,null)
 assert.deepEqual(levels(room),['normal','normal'])
 B.step(room,.05,false)
 assert.deepEqual(clocks(room),[0,0])
 B.step(room,.05,2)
 for(const t of [0,1])near(clocks(room)[t],.1+period(room,'normal'))
}
for(const team of [0,1]){
 const worker=matchEngine(B,{...race,team,difficulty:'easy'})
 worker.perform({kind:'advance',n:1})
 assert.equal(worker.s.brain[team],0)
 near(worker.s.brain[1-team],4.85)
 worker.perform({kind:'auto',enabled:true})
 worker.perform({kind:'advance',n:1})
 near(worker.s.brain[team],2.7)
 const copy=resumeCheckpoint(B,structuredClone(worker.perform({kind:'save'}).save))
 assert.equal(copy.opponent16,1-team)
 const encode=encoder(),decode=decoder(assert.fail)
 for(let i=0;i<2;i++){
  const msg=encode({team,s:B.perspective(copy,team)})
  const view=decode(JSON.parse(JSON.stringify(msg)))
  assert.equal(msg.type,i?'delta':'full')
  assert(!Object.hasOwn(view.s,'opponent16')&&!Object.hasOwn(view.s.rules,'opponent16'))
  assert.equal(view.s.rules.difficulty,'easy')
  B.step(copy,.05,2)
 }
 // Both sides meet identical prerequisites. Only the computer opponent's
 // easy level delays reviews or declines discretionary support.
 const s=B.init({...race,team,difficulty:'easy'})
 s.time=12
 tickWorks(s,.05,2,noop)
 assert.equal(s.engineers[team].review,21)
 assert.equal(s.engineers[1-team].review,33)
 s.time=58
 for(const t of [0,1]){
  const a={t,k:2,hp:10,mode:'ready'}
  autoSupport(s,a,2,noop)
  assert.equal(a.check,t===team?64:undefined)
 }
 for(const u of s.u){u.x=0;u.z=0}
 s.sight=[s.u.map(()=>1),s.u.map(()=>1)]
 tickWargame(s,.05,P,noop,noop,noop,2)
 assert.equal(s.wg.stats[team].artillery,1)
 assert.equal(s.wg.stats[1-team].artillery,0)
 const supplies=B.init({...race,team,difficulty:'easy'})
 supplies.time=1.95
 for(const u of supplies.u)if(u.slot<2)u.dead=30
 B.step(supplies,.05,2)
 assert.equal(supplies.stats[team].supplies,1)
 assert.equal(supplies.stats[1-team].supplies,0)
}
for(const win of [0,1,2]){
 const s=B.init({...race,mode:'eliminate',team:0})
 s.time=s.rules.limit
 s.kills=s.score=[Number(win===0),Number(win===1)]
 settleMatch(s,0,P,noop)
 assert.equal(s.win,win)
 assert.match(s.reason,/击退数/)
 assert.doesNotMatch(s.reason,/积分/)
}
console.log('PASS seat clocks, legacy saves, room parity, delegated support, wire replay and elimination labels')
