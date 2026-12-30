// SPDX-License-Identifier: MIT
import * as T from 'three'
import {trackFaces} from './trackDetails.js'

// Two neighbouring sites also retire pieces of the original running oval.
// Their ink, including the deformed return, is specific to this survey.
const margins={
 hsporch:'daf3ac20abf68d31f87a9a4b2c69dba20786a1d46712b7cdcbd5043e69a701da',
 hsbank:'3e0fd706c61626f3b4a40a4d2afd5d12cc9859cc30a7e77a7b1b421740db6e15'
}
const rubberInk=new Set([0xab5746,0xbb5842,0xaf4937,0xc6634b])
// The legacy line paint is above the lawn even when the rubber is below.
// Exclude only these surveyed faces from the main camera's draw list.
function legacyLanes(mesh,g,rows){
 const {position,ink}=g.attributes,p=position?.array,c=ink?.array
 if(!(p instanceof Int16Array)||!(c instanceof Uint8Array)||position.itemSize!==3||
    ink.itemSize!==4||position.count!==ink.count||g.groups.length||
    g.drawRange.start!==0||g.drawRange.count!==Infinity)return
 // The host only appends child pairs. A split grass or road triangle
 // elsewhere in this chunk must not disqualify the original lane faces.
 // Keep every appended triangle and reject incompatible layouts.
 const faces=position.count/3,parents=mesh.userData.parents
 const original=parents?mesh.userData.originalCount:faces
 if(!Number.isSafeInteger(original)||original<=0||rows.some(r=>r.faces!==original)||
    parents&&(!(parents instanceof Uint32Array)||faces!==original+2*parents.length))return
 const mark=new Uint8Array(faces),rubber=trackFaces(p,c)
 if(rubber)for(let i=0;i<rubber.length;i+=3)mark[rubber[i]/3]=1
 let removed=0
 for(const row of rows)for(const [at,n] of row.drop)for(let t=at;t<at+n;t++){
  const i=9*t,j=12*t
  if(c[j+3])continue
  if(row.returnLane){
   const color=c[j]*65536+c[j+1]*256+c[j+2]
   if(color===0xece9d9||rubberInk.has(color)){mark[t]=2;removed++}
   continue
  }
  if(p[i+1]!==p[i+4]||p[i+1]!==p[i+7])continue
  const y=Math.round((mesh.position.y+p[i+1]*mesh.scale.y)*1000)
  const paint=y===-3970&&c[j]===236&&c[j+1]===233&&c[j+2]===217
  if(!paint&&!(mark[t]===1&&(y===-4150||y===-4080)))continue
  mark[t]=2;removed++
 }
 if(!removed)return
 const index=g.index?.array,count=index?.length??position.count,ids=[]
 for(let i=0;i<count;i+=3){
  const a=index?index[i]:i
  if(a%3||index&&(index[i+1]!==a+1||index[i+2]!==a+2))return
  if(mark[a/3]!==2)ids.push(a,a+1,a+2)
 }
 if(ids.length===count)return
 const copy=new T.BufferGeometry()
 for(const [name,attr] of Object.entries(g.attributes))copy.setAttribute(name,attr)
 copy.boundingBox=g.boundingBox;copy.boundingSphere=g.boundingSphere
 copy.setIndex(ids)
 return copy
}

export function laneDraws({scene,camera,landscape:land},sites){
 if(!land.loaded||!camera||sites.length!==2||sites.some(s=>!s.slot.record.source?.render?.length)||
    new URLSearchParams(globalThis.location?.search).get('commandLanes')==='0')return
 const pages=new Map(),cache=new Map(),queue=[],swapped=[]
 const owners=sites.map(({slot,mesh})=>({slot,needed:()=>mesh.visible}))
 if(land.atlas?.geometry?.sha256==='e74b7c7ef72a54c369af5f9863853078583037fc7ad347261bf22000b94cd5f2'&&
    new URLSearchParams(globalThis.location?.search).get('commandMargins')!=='0'){
  for(const slot of land.models?.slots??[]){
   const {asset,sha256,source}=slot.record
   if(!sha256||margins[asset]!==sha256||source?.sha256!==sha256||!source.render?.length)continue
   owners.push({slot,returnLane:asset==='hsporch',needed:()=>!slot.visible&&!slot.shell?.visible})
  }
 }
 for(const [i,{slot,returnLane}] of owners.entries())for(const row of slot.record.source.render){
  if(!pages.has(row.page))pages.set(row.page,new Map())
  const list=pages.get(row.page)
  if(!list.has(row.chunk))list.set(row.chunk,[])
  list.get(row.chunk).push({row:returnLane?{...row,returnLane}:row,bit:1<<i})
 }
 let revision,enabled=0
 function sync(active=true){
  let mode=0
  if(active)for(let i=0;i<owners.length;i++)if(owners[i].needed())mode|=1<<i
  if(mode!==enabled){
   for(const {release} of cache.values())release()
   queue.length=0;revision=undefined;enabled=mode
  }
  if(!enabled||revision===land.groundRevision&&revision!==undefined)return
  revision=land.groundRevision;queue.length=0
  for(const e of land.loaded){
   const parts=pages.get(e.row[11])
   if(!parts||e.row[0]>1)continue
   for(const [id,sources] of parts){
    const part=e.resident?.[id]
    if(part?.material!==0)continue
    const rows=sources.filter(s=>enabled&s.bit).map(s=>s.row)
    if(rows.length)queue.push({mesh:part.mesh,rows})
   }
  }
 }
 function variant(mesh,g,rows){
  if(cache.has(g))return cache.get(g).copy
  const copy=legacyLanes(mesh,g,rows)
  const release=()=>{
   g.removeEventListener('dispose',release)
   if(copy){copy.attributes={};copy.dispose()}
   cache.delete(g)
  }
  g.addEventListener('dispose',release);cache.set(g,{copy,release})
  return copy
 }
 function restore(){
  for(const item of swapped)if(item.mesh.geometry===item.copy)item.mesh.geometry=item.old
  swapped.length=0
 }
 const start=scene.onBeforeRender,end=scene.onAfterRender
 const begin=scene.onBeforeRender=function(...args){
  start.apply(this,args)
  if(!enabled||args[2]!==camera)return
  for(const item of queue)if(item.mesh.visible){
   const {mesh,rows}=item
   const old=mesh.geometry,copy=variant(mesh,old,rows)
   if(copy){item.old=old;item.copy=copy;swapped.push(item);mesh.geometry=copy}
  }
 }
 const finish=scene.onAfterRender=function(...args){
  if(args[2]===camera)restore()
  end.apply(this,args)
 }
 return {sync,dispose(){
  enabled=false;restore();queue.length=0
  if(scene.onBeforeRender===begin)scene.onBeforeRender=start
  if(scene.onAfterRender===finish)scene.onAfterRender=end
  for(const {release} of cache.values())release()
 }}
}
