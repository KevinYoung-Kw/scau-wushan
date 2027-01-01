// SPDX-License-Identifier: MIT
// A small graded verge over a coarse terrain cell. No campus downloads.
const assert=require('node:assert/strict')
const {visualGround}=require('./visualGround.js')
const {frontageSupport}=require('./frontageSupport16.js')
function row(tag=4,h=.62,gradient=.09,n=1){
 const p=new Int16Array(9*n),ink=new Uint8Array(12*n)
 p.set([-120,-120*gradient,-120,-120,-120*gradient,120,120,120*gradient,-120],(n-1)*9)
 ink[12*(n-1)+3]=tag
 const position={count:3*n,itemSize:3,array:p},color={count:3*n,itemSize:4,array:ink}
 const mesh={geometry:{attributes:{position,ink:color}},scale:{x:.002,y:.002,z:.002}}
 return {area:{min:{x:-7.5,z:2},max:{x:-6.5,z:3}},
   record:{spec:{origin:[-7,h,2.5],faces:n}},group:{children:[mesh]}}
}
const land={aprons:{batches:[]},loaded:[],groundRevision:0},eye={x:-7,z:2.5}
const g=visualGround(land,{height:()=>0})
function see(...items){land.aprons.batches=items;g.prepare(eye)}
const at=()=>g.footHeight(-7.1,2.4)
const grassy=row(4,.62,.1)
try{
 see(grassy)
 assert.ok(Math.abs(at()-.61)<1e-7)
 assert.equal(g.height(-7.1,2.4),0)
 assert.equal(g.footHeight(-6.81,2.6),0)
 g.prepare({x:40,z:2.5})
 assert.ok(at()>.01&&at()<.61)
 g.prepare({x:60,z:2.5})
 assert.equal(at(),0)
 const unknown=row()
 unknown.group.children[0].geometry.attributes.position.count++
 for(const bad of [unknown,row(105),row(4,1.04),row(4,.62,1),row(92,.56),row(107,1.2),row(80,.92)]){
  see(bad);assert.equal(at(),0)
 }
 // Losing the instance, even with an unchanged page revision, removes it.
 grassy.group.visible=false;see(grassy);assert.equal(at(),0)
 grassy.group.visible=true;see(grassy);assert.ok(at()>.6)
 delete grassy.group;g.prepare(eye);assert.equal(at(),0)
 const curb=row(80,.3,.1),road=row(107,.13,.1)
 see(curb,road);assert.ok(Math.abs(at()-.12)<1e-7)
 see(road,curb);assert.ok(Math.abs(at()-.12)<1e-7)
 // A large new record is indexed in bounded slices. Reusing an ID on
 // another tile must never resurrect faces from a discarded instance.
 see(row(4,.62,.1,8193));assert.equal(at(),0)
 g.prepare(eye);assert.ok(at()>.6)
 const old=frontageSupport({})
 old.prepare(eye);assert.equal(old.height(-7,2.5,0,.09,3),.09)
}finally{g.dispose()}
console.log('PASS resident frontages, tiny verge, deck rejection, grading, distance, unload and read budget')
