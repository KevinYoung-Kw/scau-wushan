// SPDX-License-Identifier: MIT
'use strict'
const assert=require('node:assert/strict')
const {foregroundTime}=require('./foreground15.js')
for(const hz of [15,20,30,60,120,144]){
 const clock=foregroundTime()
 let wall=0,ticks=0
 for(let i=0;i<16*hz;i++){
  const dt=i===2*hz?.35:i===9*hz?.41:1/hz
  const busy=i>=6*hz&&i<6.22*hz
  const n=clock.advance(dt,busy)
  assert(Number.isInteger(n)&&n>=0&&n<=2)
  if(busy)assert.equal(n,0)
  wall+=dt;ticks+=n
  assert(ticks/20<=wall+1e-8)
 }
 assert(wall-ticks/20<.07)
}
const c=foregroundTime()
assert.equal(c.advance(.04,false),0)
assert.equal(c.advance(.5,true),0)
assert.equal(c.advance(.05,false),2)
let recovered=0
for(let i=0;i<60;i++)recovered+=c.advance(1/60,false)
assert.equal(recovered,24)
for(const dt of [4,0,NaN,-1,.0001]){
 c.reset()
 assert(c.advance(dt,false)<=1)
}
c.advance(.57,true);c.reset()
assert.equal(c.advance(1/60,false),0)
assert.equal(c.advance(2/60,false),1)
assert.equal(c.advance(15,false),1)
console.log('PASS 1x time budget, worker stalls, input priority and pause boundaries')
