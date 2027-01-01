// SPDX-License-Identifier: MIT
// Extend the standalone command renderer's in-memory staging adapter.
// The optional app's host, terrain build, server and worker keep the original
// sources. Unknown engine layouts fall back to the supplied adapter as a unit.
'use strict'
const fs=require('node:fs'),path=require('node:path')
const geometry=JSON.stringify(path.resolve(__dirname,'surfaceGeometry16.js'))
const helpers='import {siteBounds,siteNormals} from '+geometry+'\n'
const sections=['Outer','Teaching','Canopy','Hall','Inner','Pool','Engineering',
 'Bays','Lab','Food','Origin','Rise45','Vet']

// Only change the known radial cover kernel. To the right of the centre,
// squared distance can only grow. Outside the trunk, the old root weight
// was exactly zero. Keep the crown's accumulation and tie order intact.
function shadeSource(source){
 const replacements=[
  ['if(q<=0)continue','if(q<=0){if(u>x)break;continue}'],
  ['if(shade*255>b[p]){','const previous=b[p]\n        if(shade*255>previous){'],
  ['b[p]+=Math.round((255-b[p])*shade)','b[p]=previous+Math.round((255-previous)*shade)'],
  ['const weight=Math.max(0,1-d/(trunk*trunk))',
   'if(d>=trunk*trunk)continue\n        const weight=1-d/(trunk*trunk)']
 ]
 if(!source.includes('for(let u=low;u<=end;u++){')||
    !source.includes('const d=(u-x)*(u-x)+(v-z)*(v-z),q=1-d*rr')||
    !source.includes('b[p+1]=Math.max(b[p+1],Math.round(255*weight*weight*weight))'))return
 for(const [from,to] of replacements){
  if(source.split(from).length!==2)return
  source=source.replace(from,to)
 }
 return source
}

function siteSources(engine,base){
 if(!base?.size)return base
 const files=new Map(base),unsupported=new Error('Unsupported site layout')
 const key=file=>path.join(engine,'src',file+'.ts')
 const read=file=>files.get(key(file))??fs.readFileSync(key(file),'utf8').replace(/\r\n/g,'\n')
 const write=(file,code)=>files.set(key(file),code)
 function once(src,before,after){
  if(src.split(before).length!==2)throw unsupported
  return src.replace(before,()=>after)
 }
 function calculations(src){
  return src.replace(/\b(\w+(?:\.geometry)?)\.computeVertexNormals\(\)/g,'yield* siteNormals($1)')
   .replace(/\b(\w+(?:\.geometry)?)\.computeBoundingBox\(\);?\s*\1\.computeBoundingSphere\(\)/g,'yield* siteBounds($1)')
 }
 // Keep the section's own mesh filters, early returns and preorder. Call
 // each generator only on a detached, unpublished source; never split a
 // render mask or the atomic swap between a shell and its finished model.
 function prepare(file,name){
  const src=read(file),start='export function '+name+'('
  const i=src.indexOf(start),j=src.indexOf('\n}',i)
  if(i<0||j<0||i!==src.lastIndexOf(start))throw unsupported
  let body=src.slice(i,j+2)
  const visit=body.match(/  root\.traverse\((\w+)=>\{/)
  if(!visit||body.match(/=>\{/g)?.length!==1||!body.endsWith('\n  })\n}'))throw unsupported
  body=once(body,start,'export function* stage_'+name+'(')
  body=once(body,visit[0],'  const ordered=[];root.traverse(node=>ordered.push(node))\n  function* adjust('+visit[1]+'){')
  body=once(body,'\n  })\n}','\n  }\n  for(const node of ordered)yield* adjust(node)\n}')
  const loop=/for\(let (\w+)=0;\1<\w+\.count;\1(?:\+\+|\+=3)\)\{/g
  if(!body.match(loop))throw unsupported
  const mask=name==='spurMeshes'?31:511
  body=body.replace(loop,'$&\n      if(($1&'+mask+')===0)yield;')
  write(file,helpers+src+'\n'+calculations(body)+'\n')
 }
 function amend(file,fn){
  const src=read(file),i=src.indexOf('function* '+fn+'(')
  if(i<0)throw unsupported
  write(file,helpers+src.slice(0,i)+calculations(src.slice(i)))
 }
 try{
  for(const section of sections)prepare('content/hs2'+section,'meshes')
  const west='view/xiyuanWest'
  amend(west,'stage_gradeFurnishings')
  amend('content/huashanFourteen','stage_hall14Meshes')
  amend('view/huashanEastMeshes','stage_shift')
  let text=read(west),start=text.indexOf('function* stage_gradeFurnishings(')
  let staging=text.slice(start)
  text=text.slice(0,start)
  for(const [file,name] of [['view/huashanSpurView','spurMeshes'],['content/huashanLakeside','lakesideMeshes']]){
   prepare(file,name)
   text="import {stage_"+name+"} from '../"+file+"'\n"+text
   staging=once(staging,name+'(root,grade)','yield* stage_'+name+'(root,grade)')
  }
  staging=once(staging,'part.meshes?.(root,grade);yield',
   'if(part.stage_meshes)yield* part.stage_meshes(root,grade);else part.meshes?.(root,grade);yield')
  write(west,text+staging)
  // Keep decoded fragments private between independent presentation steps.
  // Parking transforms can move a large batch across the signed Int16 limit.
  // Preserve the existing promotion and the original corner order.
  const stock='view/stockMask',campus='view/campus',mask=read(stock)
  const align=mask.match(/^  align\(page:string,chunk:number,points:Int16Array,.*?\n  }/ms)?.[0]
  if(!align)throw unsupported
  const stage=once(align,'  align(','  *stageAlign(').replace('):Points{','){')
  const loop='for(let i=span.start;i<span.end;i+=3){'
  write(stock,once(mask,align,align+'\n'+once(stage,loop,loop+'\n        if(((i-span.start)&2047)===0)yield;')))
  let campusText=once(read(campus),'const parked=this.stock.align(','const parked=yield* this.stock.stageAlign(')
  for(const line of ['      if(material===0)alignJoints(','      const turf=seatTurf(',
    '      const joined=settleGrade(','      const panes=ink instanceof Uint8Array?paneCorners(']){
   campusText=once(campusText,line,'      if(count>=512)yield\n'+line)
  }
  // Drape the same private, already decoded page, still in survey order.
  // Keep the synchronous functions in place for all other callers.
  const district='content/xiyuanWest',original=read(district)
  const drape=original.match(/^  drape\(p:Int16Array,.*?\n  }/ms)?.[0]
  if(!drape)throw unsupported
  const section='part.drape?.(this.surface,p,ink,ox,oy,oz,q,band)'
  let sliced=once(drape,'  drape(','  *stageDrape(')
  sliced=once(sliced,section,'{if(part.drape){'+section+';if(p.length>=4096)yield;}}')
  sliced=sliced.replace(/for\(let k=0,j=0;k<p.length;k\+=3,j\+=4\)\{/g,
   '$&\n      if((k&511)===0)yield;')
  write(district,once(original,drape,drape+'\n'+sliced))
  const page='view/grounds/gradeFragment',module=read(page)
  const grade=module.match(/^export function gradeFragment\(.*?\n}/ms)?.[0]
  if(!grade)throw unsupported
  const chunk=once(grade,'function gradeFragment(','function* stageFragment(')
  write(page,module+'\n'+once(chunk,'west.drape(','yield* west.stageDrape(')+'\n')
  campusText=once(campusText,'import {gradeFragment}','import {stageFragment}')
  campusText=once(campusText,'      gradeFragment(this.contacts.west,','      yield* stageFragment(this.contacts.west,')
  write(campus,campusText)
  require('./surfaceBinary16.cjs').stageSiteBinary(read,write,once)
  const shade='view/botany/shade'
  if(files.has(key(shade))||fs.existsSync(key(shade))){
   const next=shadeSource(read(shade))
   if(next)write(shade,next)
  }
  return files
 }catch(error){
  if(error!==unsupported&&error.code!=='ENOENT')throw error
  console.warn('Using the original campus staging adapter for this engine.')
  return base
 }
}
module.exports={siteSources,shadeSource}
