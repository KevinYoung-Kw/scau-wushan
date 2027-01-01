// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {actorPool16,releaseUnitAssets}=require('./units.js')
module.exports=import('three').then(({Scene})=>{
 const scene=new Scene(),pool=actorPool16(scene)
 function inspect(t,k,n,size=156,compact=false){
  const row={t,k,i:t*size+n-1}
  if(!compact)row.slot=n-1
  const [unit]=pool.actors(row,size,1)
  const plates=[]
  unit.root.traverse(obj=>{
   const geo=obj.geometry
   if(geo?.userData.slotNumber!=null){
    assert.equal(geo.userData.slotNumber,n)
    plates.push(geo)
   }
  })
  assert.ok(plates.length>=(k===1?2:1),'missing plate on '+n)
  return {unit,plates}
 }
 try{
  const jobs=[1,38,49,50,64,65,99,100,101,102,103,104,153,154,155,156]
  const lengths=[6,2,5,5,4,5,6,3,7,6]
  const bars=n=>Array.from(String(n).padStart(2,'0'),d=>lengths[d]).reduce((x,y)=>x+y)
  for(const t of [0,1])for(const k of [0,1,3]){
   const baseline=inspect(t,k,1)
   for(const n of jobs){
    const {plates,unit}=inspect(t,k,n)
    assert.equal(plates.length,baseline.plates.length)
    for(let j=0;j<plates.length;j++){
     const a=plates[j],b=baseline.plates[j]
     assert.equal(a.attributes.position,b.attributes.position)
     // Each activated segment contributes the six faces of a box.
     assert.equal(a.index.count-b.index.count,36*(bars(n)-bars(1)))
    }
    assert.equal(inspect(t,k,n,156,true).unit,unit)
   }
  }
  // The former 64-stride cache aliased these two distinct models.
  assert.notEqual(inspect(0,0,65).unit,inspect(0,1,1).unit)
  assert.equal(inspect(1,1,1,12,true).unit,inspect(1,1,1,156,true).unit)
  assert.equal(scene.children.length,2*3*jobs.length)
  pool.finishFrame(2)
  assert.equal(scene.children.length,0)
  const back=pool.actors({i:101,t:0,slot:101,k:1},156,3)
  pool.finishFrame(3)
  assert.equal(scene.children.length,1)
  assert.equal(back[0].root.parent,scene.children[0])
  console.log('Checked identity, number stencils and pooling for both sides and three vehicle classes.')
 }finally{
  pool.finishFrame(4)
  releaseUnitAssets()
 }
})
