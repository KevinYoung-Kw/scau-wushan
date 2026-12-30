// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {account15}=require('./account15.js')
const {ticketLine,deadlineLine}=require('./frontStatus13.js')
const s={time:5969.2,win:1,reason:'进攻方兵力票耗尽',rules:{pace:'realism',holdTime:45},
 battle:{tickets:0,capacity:1260,spent:2642,bonus:0,phase:4,deadline:5985.1,
 ledger:{field:433,losses:2642,arrived:3075,reserve:540,due:120}},
 zones:[]}
s.zones[8]={i:8,team:0,held:19.3499999999999}
const line=t=>ticketLine(s,[8],t),b=s.battle
assert.match(line(0),/损失 2642 人/)
assert.match(line(0),/仍有 433 人/)
assert.match(line(0),/稳固 19\.35 \/ 45 秒，还差 25\.65 秒/)
assert(!line(1).includes('433'))
assert(!line().includes('433'))
assert.equal(deadlineLine(s,[8]),'')
assert.equal(account15(s).sums,'蓝方累计损失 2642 人')
assert.equal(account15(s).own[0][1],433)
assert(account15(s).low)
s.zones[8].team=1
assert(!line(0).includes('已控制'))
b.tickets=29;b.spent=2611
assert.equal(line(0),'')
assert.equal(account15(s).sums,'初始 1260 ＋ 实补 1380 − 损失 2611 ＝ 29 票')
assert.match(account15(s).next,/不再补票/)
b.phase=2;b.bonus=360;b.spent=234;b.tickets=1226
assert.match(account15(s).next,/最多补 360 票/)
assert.match(account15(s).sums,/实补 200/)
assert(!account15(s).low)
delete b.ledger
assert.deepEqual(account15(s).own,[])
delete b.spent
assert(!account15(s).sums.includes('NaN'))
s.battle=null
assert.equal(account15(s),null)
assert.equal(line(1),'')
console.log('PASS ticket exhaustion, field privacy, simultaneous loss, hold progress and real credits')
