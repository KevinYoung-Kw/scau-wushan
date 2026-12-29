// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const T=require('three')
const {sportsSurface}=require('./sportsSurface.js')

// One horizontal rubber face, one angled rubber face and one unrelated
// grass face in the same stream. Native near geometry must remain intact.
function batch(){
 const g=new T.BufferGeometry()
 const p=new Int16Array([0,0,0,11,0,0,0,0,11,0,0,0,0,4,0,5,0,2,0,1,0,3,1,0,1,1,2])
 const c=new Uint8Array(36)
 for(let i=0;i<9;i++)c.set([0xab,0x57,0x46,i<6?0:4],4*i)
 g.setAttribute('position',new T.BufferAttribute(p,3))
 g.setAttribute('ink',new T.BufferAttribute(c,4,true))
 return {mesh:new T.Mesh(g,new T.MeshBasicMaterial()),level:1,material:0,course:false}
}
for(const range of [90,132])for(const evict of [false,true]){
 const part=batch(),other=batch(),row=[1],g=part.mesh.geometry,m=part.mesh.material
 row[11]='example'
 const e={row,resident:[part,other]},land={index:{near:()=>[e]},groundRevision:1,
   loaded:new Set([e]),bytes:3,uploaded:3,peakUploaded:3}
 let released=0,mat=0,drop=0
 g.addEventListener('dispose',()=>released++)
 m.addEventListener('dispose',()=>mat++)
 const fit=sportsSurface(land,{track:{example:[0]}})
 assert(e.course)
 fit.update()
 const view=part.approach
 assert(view&&part.course&&!other.approach&&!other.course)
 view.select(range+8,range,true)
 const far=part.mesh.geometry
 assert(view.active&&far!==g&&view.count===1)
 assert.deepEqual([...far.index.array],[0,1,2])
 assert.equal(far.attributes.position,g.attributes.position)
 assert.equal(far.attributes.ink,g.attributes.ink)
 assert.equal(part.mesh.material,m)
 far.addEventListener('dispose',()=>drop++)
 far.index.onUploadCallback()
 far.index.onUploadCallback()
 land.groundRevision++
 fit.update()
 assert.equal(land.bytes,9)
 assert.equal(land.uploaded,9)
 view.select(range-1,range,true)
 assert.equal(part.mesh.geometry,g)
 view.select(range+10,range,false)
 if(evict){
  view.dispose()
  land.bytes-=view.bytes
  if(view.uploaded)land.uploaded-=view.bytes
  land.loaded.clear()
 }
 fit.dispose();fit.dispose()
 assert.equal(e.course,undefined)
 assert.equal(land.bytes,3);assert.equal(land.uploaded,3)
 assert.equal(released,+evict);assert.equal(drop,1);assert.equal(mat,0)
 if(!evict){
  assert.equal(part.mesh.geometry,g)
  assert.equal(part.mesh.material,m)
  assert.equal(part.approach,undefined)
  assert.equal(g.index,null)
  assert(!part.course)
 }
}
