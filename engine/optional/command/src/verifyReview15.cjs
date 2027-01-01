// SPDX-License-Identifier: MIT
// Run with Node 24. Only the presentation test needs a no-op stylesheet loader.
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {reviewTrack,reviewTick,reviewTime,lossWindow}=require('./review15.js')
const {rules,startMatch}=require('./rules.js')
const {pointsFor}=require('./battlefield.js')
const {initSiege}=require('./siege.js')
const {chapterRules}=require('./organization.js')
const hook=registerHooks({load(url,c,next){
 return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,c)
}})
const {report}=require('./lobbyReview.js')
hook.deregister()
function game(cfg){
 const r=rules(cfg),s=startMatch(r,pointsFor(r))
 s.u=[];initSiege(s);return s
}
const siege=()=>game({field:'campus',operation:'siege',pace:'realism'})
assert.equal(reviewTime(59.9999999),'01:00.00')
assert.equal(reviewTime(6000),'100:00.00')
assert.equal(reviewTime(2755.75),'45:55.75')
{
 const s=siege(),b=s.battle,t=reviewTrack(s)
 const step=(seconds)=>{s.time=seconds;reviewTick(t,s)}
 Object.assign(s.zones[0],{bar:1,held:44.95,team:0})
 step(.05)
 s.zones[0].contest=true;step(.10)
 assert.equal(t.phases[0].flags[0].pause.why,'争夺')
 const closing=reviewTrack(s)
 reviewTick(closing,{...s,time:.15,win:1})
 assert.equal(closing.phases[0].flags[0].pause,null,'the terminal tick can stop before the hold check')
 assert.equal(t.phases[0].flags[0].reset,null)
 Object.assign(s.zones[0],{team:-1,bar:-.1,held:0,contest:false});step(.15)
 s.win=1;s.reason='test <script>'
 Object.assign(b,{spent:b.capacity+7,tickets:0});step(.20)
 const prev=structuredClone(t);reviewTick(t,s)
 assert.deepEqual(t,prev,'publishing the final view twice must not append a duplicate')
 const orders=[{at:.05,t:0,o:{mode:'artillery',kind:'smoke'}},{at:.1,t:1,o:{mode:'deploy'}},{at:.15,t:0,auto:true},{at:0,t:0,pump:true},{at:.1,t:0,o:{mode:'front',front:1,ids:[3,5]}}]
 const html=report(s,0,{track:t,replay:true,retry:[0],orders})
 for(const token of ['推进记录','44.95 / 45 秒','差 0.05 秒','00:00.15 计时归零','data-review-at="0.05" data-review-zone="0"',
   'data-review-retry="0"','超出余票的 7 人','实扣 '+b.capacity+' 票','我方支援令','开启协同','战线调度 · B · 选中 2 队','data-review-at="0.1" data-review-zone="1"','&lt;script&gt;'])assert(html.includes(token),token)
 assert(!html.includes('部署'))
 assert(!html.includes('<script>'))
 assert(!html.includes('NaN'))
 assert(html.includes('全程采样 · 在场人数'))
 const defense=report(s,1,{track:t})
 assert(defense.includes('防线压力'))
 assert(!defense.includes('data-review-'))
 assert(!report(s,1).includes('分区账本'))
}
{
 const s=siege(),b=s.battle,t=reviewTrack(s)
 s.time=.05;b.spent=35;b.tickets-=35;reviewTick(t,s)
 for(const z of s.zones.slice(0,2))Object.assign(z,{secured:true,team:0,bar:1,held:45})
 Object.assign(b,{phase:1,spent:40,tickets:b.capacity,deadline:1440.1,carried:240})
 s.time=.1;reviewTick(t,s)
 const [a,c]=t.phases
 assert.equal(a.credit,40,'do not print the full 300 if the balance was capped')
 assert.equal(a.losses,40);assert.equal(a.deadline,1200);assert.equal(a.end,.1)
 assert.equal(a.flags[1].securedAt,.1);assert.equal(c.startTickets,b.capacity)
 assert.equal(c.deadline,1440.1);assert.equal(c.carried,240)
 const copy=JSON.parse(JSON.stringify(t))
 for(let n=3;n<=805;n++){
  s.time=n*.05
  if(n===600){b.spent+=9;b.tickets-=9}
  if(n===770){b.spent+=50;b.tickets-=50}
  if(n===805)s.win=1
  reviewTick(t,s)
 }
 assert.deepEqual(lossWindow(t),{start:8.5,end:38.5,losses:59})
 assert.equal(copy.phases[1].losses,0)
 assert(t.field.length<14)
 assert.equal(t.sampled,false)
 assert(!report(s,0,{track:copy}).includes('分区账本'),'stale branch must not be used')
}
{
 const s=siege(),b=s.battle
 s.time=2365;Object.assign(b,{phase:4,deadline:2400,arrived:850,ledger:{field:60}})
 const tr=reviewTrack(s)
 s.time=2400;Object.assign(b,{overtimeAt:2400,deadline:2460});reviewTick(tr,s)
 s.time=2445.95;s.win=0;Object.assign(s.zones[8],{secured:true,bar:1,held:45});reviewTick(tr,s)
 const html=report(s,1,{track:tr,replay:true,retry:[2]})
 assert(!html.includes('data-review-retry'))
 assert(html.includes('记录片段采样 · 我方在场人数'))
 assert(html.includes('40:00.00 起加时'))
 assert(html.includes('41:00.00'))
 assert(html.includes('记录片段'))
 assert(!html.includes('全程 ·'))
 assert.equal(tr.field[0].length,2)
 assert.equal(lossWindow(tr),undefined)
}
for(const cfg of [{mode:'control'},{mode:'rotate'},{mode:'eliminate'},chapterRules(0),chapterRules(1),chapterRules(2)]){
 const s=game(cfg),tr=reviewTrack(s)
 s.time=.05;s.score[0]=.05;s.kills[0]=1;s.wg.holdClock[0]=.05;reviewTick(tr,s)
 s.time=.1;s.win=1;s.score[1]=.1;s.wg.holdClock[0]=0;reviewTick(tr,s)
 const html=report(s,0,{track:tr,replay:true,retry:[0]})
 assert(html.includes('00:00.10'))
 assert(!html.includes('分区账本')&&!html.includes('data-review-retry'))
 assert(!html.includes('NaN')&&!html.includes('undefined'))
 if(cfg.chapter!=null)assert(html.includes('最长 0.05'))
}
console.log('PASS R15 debrief: two seats, capped credits, tail debit, sectors, overtime, archived branch, support, six fallback modes')
