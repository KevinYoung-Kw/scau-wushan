// SPDX-License-Identifier: MIT
// Only observations after the detail panel opens may appear on its map.
const assert=require('node:assert/strict')
const {memberNotes15}=require('./memberNotes15.js')
for(const team of [0,1]){
 const notes=memberNotes15(),u={i:1,t:team,cap:2,entryAt:5}
 const step=(t,x,z=1)=>notes.sample(u,[{j:0,x,z,action:'归队'},null],team,t)
 // Out and back over the same ground.
 for(let k=0;k<=80;k++)step(k*.1,10-Math.abs(k-40)*.25)
 const get=(t,owner=team,m=u,j=0)=>notes.trail(m,j,owner,t)
 assert.equal(get(8).net,0)
 assert.equal(get(8).total,20)
 assert.match(notes.report(u,0,team,8),/走过约 20.0 米，净移 0.0 米/)
 for(const who of [{dead:1},{hidden:true},{out:true},{i:2},{entryAt:6},{t:1-team}])
  assert.equal(get(8,team,{...u,...who}),null)
 assert.equal(get(8,1-team),null)
 assert.equal(get(8,team,u,1),null)
 assert.equal(get(7.9),null)
 assert.equal(get(10),null)
 const points=[],ctx={globalAlpha:.6,beginPath(){},fill(){},stroke(){},arc(x,y){points.push([x,y])}}
 const draw=(owner,sc,blocks=[])=>notes.paint(ctx,(x,z)=>[x*10+3,z*10],sc,99,97,u,0,owner,8,blocks)
 draw(1-team,10);draw(team,1);draw(team,12,[{x:50,y:10,w:50,h:20}])
 assert.equal(points.length,0)
 draw(team,10);assert(points.length>6&&points.every(([x,y])=>x<=97&&y===10))
 assert.equal(ctx.globalAlpha,.6)
 for(let n=0;n<500;n++)step(8,0)
 assert.equal(get(8).count,41)
 for(let k=1;k<=1000;k++)step(8+k*.02,k*.02)
 assert(get(28).count<=61&&get(28).span<=12)
 assert(Math.abs(get(28).net-get(28).span)<.01)
 // Discontinuous re-entry, same-tick load, observer gap and clock rewind.
 step(28.1,140);assert.equal(get(28.1),null)
 step(28.1,139);assert.equal(get(28.1),null)
 step(32,138);assert.equal(get(32),null)
 step(21,140);assert.equal(get(21),null)
 notes.clear();assert.equal(get(21),null)
}
console.log('PASS private map samples, out-and-back, pause, occlusion, clipping, rollover, respawn and seek')
