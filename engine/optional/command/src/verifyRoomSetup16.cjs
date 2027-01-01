// SPDX-License-Identifier: MIT
// Run with Node 24. No browser, network, storage or simulation required.
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {rules,sizes}=require('./matchRules16.js')
const {chapters,chapterRules}=require('./organization.js')
const {roomSetup16,matchGuide16,clearChapterView16}=require('./roomSetup16.js')
const {siegeConfig}=require('./siege.js')
const {setPanel,roomsEnabled}=require('./dom.js')
const hook=registerHooks({load(url,ctx,next){
 if(url.endsWith('.css'))return {format:'module',source:'',shortCircuit:true}
 if(url.endsWith('/lobbyMap.js'))return {format:'module',source:'export const briefingMap=()=>{}',shortCircuit:true}
 return next(url,ctx)
}})
const {initial}=require('./commanders.js')
hook.deregister()
function enter(search){
 globalThis.location={search}
 try{return initial()}finally{delete globalThis.location}
}
assert.equal(roomsEnabled(),true)
setPanel({},false)
assert.equal(roomsEnabled(),false)
setPanel(null)
assert.equal(roomsEnabled(),true)
assert.equal(enter('?siege'),null)
assert.equal(enter('?siege&brief').entry,'siege')
assert.equal(enter('?siege&front').entry,'front')
assert.equal(enter('?siege&join=123456').entry,'join')
const host=enter('?siege&host&pace=realism&doctrine=armor')
assert.equal(host.entry,'host')
assert.equal(host.doctrine,'armor')
assert.equal(host.size,156)
assert.equal(enter('?join=123456').entry,'join')
assert.equal(enter('?host&field=lake').field,'lake')
assert.equal(enter('?campaign=2').chapter,1)
assert.equal(enter('?play&menu'),null)

for(const [chapter] of chapters.entries()){
 const s={rules:rules(chapterRules(chapter))}
 for(const linked of [true,false]){
  const weather=(linked?['watchStorm','watchRain','watchFirst']:['afterrain','rain','dawn'])[chapter]
  const g={s,weather,storyWatch15:linked?chapter:null,room:null}
  roomSetup16(s.rules)
  assert.equal(g.weather,weather)
  const reconnect={...g,room:{phase:'paused'}},before=structuredClone(reconnect)
  clearChapterView16(reconnect)
  assert.deepEqual(reconnect,before)
  const manual={...g,weather:'overcast'}
  clearChapterView16(manual)
  assert.equal(manual.weather,'overcast')
  assert.equal(manual.storyWatch15,null)
  clearChapterView16(g)
  assert.equal(g.storyWatch15,null)
  assert.equal(g.weather,'clear')
 }
}
const ordinary={s:{rules:rules({field:'campus'})},weather:'rain',storyWatch15:null}
clearChapterView16(ordinary)
assert.equal(ordinary.weather,'rain')

function check(r){
 const original=Object.freeze({...r,team:1,doctrine:'infantry',limit:1,stock:1,sectorTime:1,
  tickets:999,capacity:999,grants:[900],campaign13:{step:3},rulesVersion:15})
 const {request,summary}=roomSetup16(original)
 assert.equal(request.type,'create')
 assert.deepEqual(Object.keys(request).sort(),['config','type'])
 const allowed=['field','mode','exercise','difficulty','size','roster','operation','pace']
 assert(Object.keys(request.config).every(k=>allowed.includes(k)))
 assert.deepEqual(rules(request.config),rules({...r,chapter:undefined}))
 for(const touch of [false,true]){
  const guide=matchGuide16({rules:r,battle:r.operation==='siege',zones:Array(9)},touch)
  assert.doesNotMatch(guide.mission+summary,/undefined|NaN/)
  if(r.victory==='siege'){
   assert(summary.includes(r.holdTime+' 秒'))
   assert(summary.includes(r.sectorTime/60+' 分钟'))
   assert.equal(guide.mission.includes('加时'),r.pace==='quick')
   assert(!guide.order&&!guide.support)
  }else{
   assert(guide.mission.includes('时限 '+r.limit/60+' 分钟'))
   assert.equal(!!guide.order,r.field==='campus'&&r.mode==='control')
   assert.equal(!!guide.support,!!guide.order)
   if(r.victory==='area'||r.victory==='chapter'){
    assert.match(summary,/全图实兵占点/)
    assert.doesNotMatch(guide.mission+guide.order+guide.support,/积分|额外|待补|轮换/)
   }else if(r.victory==='points'){
    assert(guide.mission.includes(r.target+' 分'))
    assert(summary.includes(r.target+' 分'))
   }else assert.doesNotMatch(guide.mission,/据点|积分|稳控/)
   if(r.chapter!=null){
    assert(guide.mission.includes(chapters[r.chapter].goal))
    assert.match(summary,/单人章节进度不带入房间.*时限 15 分钟/)
   }
  }
 }
}
for(const field of ['campus','lake'])for(const mode of ['control','rotate','eliminate'])
 for(const exercise of ['real','standard'])for(const size of sizes)
  check(rules({field,mode,exercise,size,roster:'battalion'}))
for(const [i] of chapters.entries())check(rules(chapterRules(i)))
for(const pace of ['quick','realism'])check(rules(siegeConfig(0,pace)))
console.log('Room setup and manual passed for 84 public configurations, 3 chapters, both sieges and direct links.')
