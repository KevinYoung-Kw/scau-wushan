// SPDX-License-Identifier: MIT
// Deterministic state and UI contract tests. These are not played matches.
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {campaignJournal,configFor}=require('./campaign13Journal.js')
const {muster,validBook,phase,chapterCapacity,linked,strength}=require('./campaign13State.js')
const {practiceChapter,continuePractice,archivePanel,comparePractice,handover}=require('./campaignRoute15.js')
const {setPanel}=require('./dom.js')
const hook=registerHooks({load(url,c,next){
 return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,c)
}})
const {campaignEnd,campaignBrief}=require('./campaign13.js')
hook.deregister()

function fixture(c,win=0,supply=53){
 const start=muster(c.campaign13),i=c.campaign13.rows.length
 const u=start.groups.map(([people,vet],slot)=>({slot,t:0,people,vet}))
 u[1].people=0;u[1].out=true;u[2].vet=1
 const zones=Array.from({length:9},(_,id)=>({team:id<[1,2,4][i]?0:-1}))
 return {rules:c,win,time:83.75,u,zones,engineers:{supply},reason:'测试'}
}

let reads=0,writes=0,raw=null
const log=campaignJournal(()=>({
 getItem(){reads++;return raw},
 setItem(k,data){writes++;raw=data}
}))
const original=log.start()
const first=log.settle(original,fixture(original))
assert(first.active);assert.equal(phase(first.book),'choice')
const firstWrites=writes
assert(!log.settle(original,fixture(original),true).active)
assert.equal(writes,firstWrites)
const next=log.decide(first.book,'relay')
assert.equal(next.chapter,1);assert.equal(muster(next.campaign13).supply,113)
const second=log.settle(next,fixture(next))
const last=log.decide(second.book,'bus')
const complete=log.settle(last,fixture(last))
assert(complete.active)
assert.equal(phase(complete.book),'complete')
assert(validBook(complete.book))
const book=structuredClone(complete.book),backup=JSON.stringify(book)
const html=archivePanel(book)
assert.equal((html.match(/data-campaign15-practice=/g)||[]).length,5)
assert(!html.includes('data-campaign13-choice'))
for(const index of [-1,.5,3])assert.equal(practiceChapter(book,index),null)
assert.equal(practiceChapter(book,0,'bus'),null)
assert.equal(practiceChapter(book,1,'unknown'),null)
assert.equal(practiceChapter({rows:[]},0),null)
assert.equal(practiceChapter(first.book,1),null)
assert.equal(configFor(book),null)
const started=log.restart(log.read())
assert.notEqual(started.campaign13.id,book.id)
const before=[reads,writes,raw]
const branch=practiceChapter(book,1),alt=practiceChapter(book,1,'bus')
assert.equal(branch.campaignPractice15,true)
assert.deepEqual(muster(branch.campaign13),muster(next.campaign13))
assert.equal(muster(alt.campaign13).supply,75)
assert.equal(strength(muster(alt.campaign13)),chapterCapacity(1))
assert(strength(muster(branch.campaign13))<chapterCapacity(1))
assert.equal(muster(branch.campaign13).groups[1][1],0)
assert(handover(first.row,muster(branch.campaign13)).includes('新连报到 138 人'))
assert.equal(JSON.stringify(book),backup)
assert(linked(alt,alt))
for(const won of [0,1,2])for(const replay of [false,true]){
 const outcome=log.settle(alt,fixture(alt,won),replay)
 assert(!outcome.active&&outcome.practice)
 assert.equal(outcome.replay,replay)
 assert.equal(outcome.book.rows.length,won===0?2:1)
}
const trial=log.settle(alt,fixture(alt,0,36))
assert(comparePractice(alt,trial.row).includes('53 → 36'))
const fork=continuePractice(alt,trial.book,'relay')
assert.equal(fork.chapter,2);assert.equal(fork.campaignPractice15,true)
assert.equal(muster(fork.campaign13).supply,109)
assert.deepEqual(fork.campaignBaseline15,book)
const final=log.settle(JSON.parse(JSON.stringify(fork)),fixture(fork))
assert.equal(phase(final.book),'complete')
assert.equal(continuePractice(fork,final.book,'bus'),null)
assert.equal(continuePractice(next,trial.book,'relay'),null)
assert.deepEqual([reads,writes,raw],before,'branch must not even read a live slot')
assert(!log.settle(next,fixture(next)).active)
assert.equal(raw,before[2],'older tab must not overwrite a newer book')

// Exercise actual callbacks and resulting markup for a practice session.
const panel={},buttons=['bus','relay'].map(campaign13Choice=>({dataset:{campaign13Choice}}))
panel.modal={querySelectorAll:()=>buttons}
setPanel({getElementById(id){return panel[id]??={}}})
let body='',launched=null
const io={modal:(type,html)=>{body=html},report:()=>'<p>review</p>',reset:c=>{launched=c}}
try{
 const state=fixture(alt)
 assert(campaignBrief(alt,state,io))
 assert(body.includes('分支推演')&&!body.includes('本机自动存档'))
 assert(campaignEnd(alt,state,io))
 assert(body.includes('01:23.75')&&body.includes('继续推演，不写入值班簿'))
 assert(!body.includes('已记录')&&!body.includes('签字后即保存'))
 buttons[1].onclick()
 assert(launched.campaignPractice15);assert.equal(launched.chapter,2)
 assert(campaignEnd(alt,state,{...io,wasReplay:true}))
 assert(body.includes('录像只读')&&!body.includes('data-campaign13-choice'))
 assert(campaignEnd(alt,state,io));assert(!body.includes('data-campaign13-choice'))
 assert(campaignEnd(alt,fixture(alt,1),io))
 assert(body.includes('重试本章'));panel.again.onclick();assert.equal(launched,alt)
}finally{setPanel(null)}
console.log('PASS campaign R15: signed plans, archival choices, chapter carry, alternate route, closed book isolation, retry, replay and UI')
