// SPDX-License-Identifier: MIT
// Fast local checks of receipt attribution. No terrain, browser or storage needed.
const assert=require('node:assert/strict')
const {chapterStars,chapterResult,muster,newBook,choose,honours,validBook}=require('./campaign13State.js')
const {campaignJournal,configFor}=require('./campaign13Journal.js')
const {practiceChapter,continuePractice,comparePractice}=require('./campaignRoute15.js')
const {evaluateDuty}=require('./campaign13Duty.js')
const {dutyReport}=require('./campaign13Debrief.js')
const {setPanel}=require('./dom.js')
const {registerHooks}=require('node:module')
const hook=registerHooks({load(url,c,next){
 return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,c)
}})
const {campaignEnd}=require('./campaign13.js')
hook.deregister()

const zone=(i,id)=>({t:0,at:12,o:{mode:'assign',ids:[i],kind:'zone',zone:id}})
const create=book=>{
 const cfg=configFor(book),i=cfg.chapter
 const u=muster(book).groups.map(([people,vet],slot)=>({t:0,i:slot,slot,k:slot%16<12?2:0,x:0,z:0,people,vet,
  ...(slot%16<12?{foot:[0,0,0,0,0,100,0]}:{})}))
 const zones=Array.from({length:9},(_,i)=>({i,x:i*100,z:0,team:0}))
 const tasks=u.map(()=>({kind:'zone',zone:0}))
 return {cfg,s:{u,zones,tasks,rules:cfg,time:83.75,win:0,engineers:{supply:51},wg:{holdClock:[[12,15,25][i],0]}}}
}
const book=newBook('r15-duty')
const {s,cfg}=create(book)
const ordered=[zone(12,0)]
const shot=(s,orders)=>({...chapterResult(s),duty15:evaluateDuty(s,orders)})
const qualified=shot(s,ordered)
assert.equal(chapterStars(qualified,0),3)
assert.equal(qualified.duty15.replies[0][3],3)
assert(qualified.duty15.partial)
assert.equal(chapterStars(shot(s,[]),0),2)
assert.equal(chapterStars(chapterResult(s),0),3)
assert(!honours[0].earned(shot(s,[zone(12,1)])))
assert(!honours[0].earned(shot(s,[{...zone(12,0),t:1}])))
assert(!honours[0].earned(shot(s,[{...zone(12,0),at:75}])))
assert(!honours[0].earned(shot(s,[{...zone(12,0),o:{...zone(12,0).o,ids:[0,1,2,3,12]}}])))
assert(!honours[0].earned(shot(s,[...ordered,{at:13,t:0,auto:true}])))
for(const mode of ['front','hold','cancel','push','line','itinerary','return']){
 assert(!honours[0].earned(shot(s,[...ordered,{at:13,t:0,o:{mode,ids:[12]}}])))
}
for(const mutate of [s=>s.u[12].dead=1,s=>s.u[12].infil=true,s=>s.u[12].x=48,
 s=>s.u[12].out=true,s=>s.u[12].people=0,s=>s.tasks[12].front=0,s=>s.tasks[12].until=99,
 s=>s.tasks[12].zone=1,s=>s.zones[0].contest=true,s=>s.zones[0].closed=90]){
 const b=structuredClone(s);mutate(b)
 assert(!honours[0].earned(shot(b,ordered)))
}
const foot=structuredClone(s)
foot.u[0].foot=[0,6000,0,0,0,100,0,1,0,0,0,0,0,0]
assert(!honours[0].earned(shot(foot,[zone(0,0)])))
foot.u[0].foot[12]=100
assert(honours[0].earned(shot(foot,[zone(0,0)])))
const time=dutyReport(qualified,0,s,true,0)
assert(time.includes('data-review-at="12"')&&time.includes('蓝13')&&time.includes('记录不全'))
assert(!dutyReport(qualified,0,s,true,15).includes('data-review-at'))
const second=choose({...book,rows:[qualified]},'bus')
assert.equal(muster(second).promoted.length,3)
assert.equal(muster(choose({...book,rows:[shot(s,[])]},'bus')).promoted.length,2)
const bad=structuredClone(second);bad.rows[0].duty15.replies[0][4]='<img>'
assert(!validBook(bad))
const mid=create(second).s
mid.zones[0].work={built:true,hp:90,kind:'cover',team:0}
const build=[{at:14,t:0,o:{mode:'work',kind:'cover',zone:0,ids:[0]}}]
const linked=shot(mid,build)
assert(honours[1].earned(linked))
assert(!honours[1].earned(shot(mid,[])))
assert(!honours[1].earned(shot(mid,[...build,{at:15,t:0,o:{mode:'work',kind:'remove',zone:0}}])))
const strip=structuredClone(mid)
for(const u of strip.u)delete u.foot
assert(!honours[1].earned(shot(strip,build)))
const free=structuredClone(mid)
delete free.zones[0].work
free.sites=[{team:0,built:true,hp:50,x:2.5,z:4,kind:'sand'}]
const open=[{t:0,at:12,o:{mode:'build',kind:'sand',x:2.45,z:4.02,ids:[1]}}]
assert(honours[1].earned(shot(free,open)))
free.sites[0].x=2
assert(!honours[1].earned(shot(free,open)))
const final=choose({...second,rows:[...second.rows,linked]},'relay')
const end=create(final).s
end.tasks[16].zone=1;end.u[16].foot[1]=10000
const posts=[zone(0,0),zone(16,1)]
assert(honours[2].earned(shot(end,posts)))
assert(!honours[2].earned(shot(end,[zone(0,0),zone(1,0)])))
end.tasks[16].zone=0;end.u[16].foot[1]=0
assert(!honours[2].earned(shot(end,[zone(0,0),zone(16,0)])))
const stored=JSON.stringify(second),branch=practiceChapter(second,0)
const journal=campaignJournal(()=>{throw Error('practice must not access storage')})
const replay=journal.settle(branch,s,false,{orders:ordered})
assert(!replay.active&&replay.practice&&replay.valid)
assert(continuePractice(branch,replay.book,'relay').campaignPractice15)
assert.equal(JSON.stringify(second),stored)
assert(comparePractice(branch,replay.row).includes('有效回执'))
const panel={modal:{querySelectorAll:()=>[]}}
setPanel({getElementById:id=>panel[id]??={}})
try{
 let markup='',launched=null
 const io={modal:(_,html)=>markup=html,reset:config=>launched=config,report:()=>'',orders:ordered,replayFrom:0}
 assert(campaignEnd(branch,s,io))
 assert(markup.includes('不改档')&&markup.includes('回看 00:12.00'))
 panel.campaign15Retry.onclick()
 assert(launched.campaignPractice15)
 assert(campaignEnd(branch,s,{...io,wasReplay:true}))
 assert(!markup.includes('id="campaign15Retry"')&&!markup.includes('data-review-at'))
}finally{setPanel(null)}
console.log('PASS campaign receipts, timing, reassignment, live crews and members, signed works, split companies, retained books, practice, replay and review links')
