// SPDX-License-Identifier: MIT
import {trackDetails} from './trackDetails.js'
// Page keys and integer coordinates are generated alongside this terrain.
// Only patch a copy if the resident, projected corner still matches the bake.
const mm2=x=>Math.round(x*2000)
function corrected(mesh,count,groups){
 const g=mesh.geometry,{position:p,ink}=g.attributes,s=mesh.scale.x,o=mesh.position
 if(p?.count!==count||p.itemSize!==3||ink?.itemSize!==4||ink.count!==count||
    !(p.array instanceof Int16Array)||!(ink.array instanceof Uint8Array)||g.index||
    !(s>0)||mesh.scale.y!==s||mesh.scale.z!==s)return
 const edits=[]
 for(const [x,z,from,to,...ids] of groups){
  const dst=Math.round((to/2000-o.y)/s)
  if(dst< -32768||dst>32767||to>=from||from-to>4800)return
  for(const i of ids){
   const k=3*i,a=p.array
   if(ink.array[4*i+3]!==4||mm2(o.x+s*a[k])!==x||mm2(o.z+s*a[k+2])!==z||
      mm2(o.y+s*a[k+1])!==from||a[k+1]<=dst)return
   edits.push(k+1,dst)
  }
 }
 if(!edits.length)return
 const copy=g.clone(),attr=copy.attributes.position
 let lo=Infinity
 for(let i=0;i<edits.length;i+=2){attr.array[edits[i]]=edits[i+1];lo=Math.min(lo,edits[i+1])}
 attr.onUpload(p.onUploadCallback)
 if(copy.boundingBox&&lo<copy.boundingBox.min.y){
  copy.boundingBox.min.y=lo
  if(copy.boundingSphere)copy.boundingBox.getBoundingSphere(copy.boundingSphere)
 }else if(!copy.boundingBox)copy.boundingSphere=null
 return copy
}
export function sportsSurface(land,table){
 const detail=trackDetails(land,table?.track)
 const live=new Map()
 let revision=-1
 function update(){
  if(!table||!land?.loaded||revision===land.groundRevision)return
  revision=land.groundRevision
  for(const e of land.loaded){
   detail.update(e)
   const list=table[e.row?.[11]]
   if(!list)continue
   for(const [id,count,groups] of list){
    const part=e.resident?.[id],mesh=part?.mesh
    if(!mesh||part.level!==0||part.material!==0||part.approach||live.has(mesh))continue
    const g=mesh.geometry,copy=corrected(mesh,count,groups)
    if(!copy)continue
    // Campus eviction disposes the displayed geometry. In that case its
    // parked original can be freed as well, with no stale live reference.
    const release=()=>{live.delete(mesh);g.dispose()}
    copy.addEventListener('dispose',release)
    mesh.geometry=copy
    live.set(mesh,{g,copy,release})
   }
  }
 }
 function dispose(){
  detail.dispose()
  for(const [mesh,{g,copy,release}] of live){
   copy.removeEventListener('dispose',release)
   if(mesh.geometry===copy)mesh.geometry=g
   copy.dispose()
  }
  live.clear()
 }
 return {update,dispose}
}
