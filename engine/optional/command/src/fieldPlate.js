// SPDX-License-Identifier: MIT
// The two game editions use the same verified campus survey. Retain the
// full aerial everywhere except for the covered samples of the sport sites.
import {unzlibSync} from 'three/addons/libs/fflate.module.js'
import {terrain} from './terrainRevision.js'

// One atlas owns its tile and composite. Other surveys and incomplete
// image requests cannot populate its cache.
export function createFieldAtlas(survey,dom=globalThis.document){
 const info=survey.sports?.fields
 const active=!!info&&survey.aerial&&survey.host?.split('/')[0]===info.campus&&
  new URLSearchParams(globalThis.location?.search).get('commandFields')!=='0'
 const cache=new WeakMap()
 let sheet,shared
 function fieldPatch(){
  if(!active||sheet!==undefined)return sheet
  sheet=null
  const {width,height,left,top,w,h,rgba}=info
  if(![width,height,left,top,w,h].every(Number.isSafeInteger)||w<=0||h<=0||w*h>180000||
      left<0||top<0||left+w>width||top+h>height||typeof rgba!=='string'||rgba.length>65536)return
  try{
   const buf=Uint8Array.from(atob(rgba),s=>s.charCodeAt(0))
   const pixels=unzlibSync(buf,{out:new Uint8Array(4*w*h)})
   if(pixels.length!==4*w*h)return
   const tile=dom.createElement('canvas')
   tile.width=w;tile.height=h
   const ctx=tile.getContext('2d'),img=ctx.createImageData(w,h)
   img.data.set(pixels);ctx.putImageData(img,0,0)
   sheet=tile
  }catch{/* A reduced build may omit local imagery. Keep the host aerial. */}
  return sheet
 }

 function fieldPlate(image){
  // A browser can report the WebP dimensions before its pixels arrive.
  // Caching that blank canvas also hides the base map on later screens.
  if(!active||!image||image.complete===false||image.naturalWidth!==info.width||image.naturalHeight!==info.height)return image
  const existing=cache.get(image)||shared?.deref()
  if(existing){cache.set(image,existing);return existing}
  const tile=fieldPatch()
  if(!tile)return image
  const canvas=dom.createElement('canvas')
  canvas.width=info.width;canvas.height=info.height
  const ctx=canvas.getContext('2d')
  if(!ctx)return image
  ctx.drawImage(image,0,0)
  ctx.drawImage(tile,info.left,info.top)
  cache.set(image,canvas)
  if(typeof WeakRef==='function')shared=new WeakRef(canvas)
  return canvas
 }

 // The order editor pans one CSS rectangle. Keep its two images inside
 // that same rectangle, so zoom never changes the relative projection.
 function fieldPreview(image){
  const tile=fieldPatch()
  if(!tile)return image
  const wrap=dom.createElement('div'),small=dom.createElement('canvas')
  small.width=tile.width;small.height=tile.height
  const ctx=small.getContext('2d')
  if(!ctx)return image
  ctx.drawImage(tile,0,0)
  const {width,height,left,top,w,h}=info
  Object.assign(wrap.style,{position:'absolute',pointerEvents:'none',opacity:'.79'})
  Object.assign(image.style,{inset:'0',width:'100%',height:'100%',opacity:'1'})
  Object.assign(small.style,{position:'absolute',left:left*100/width+'%',top:top*100/height+'%',
   width:w*100/width+'%',height:h*100/height+'%'})
  image.replaceWith(wrap);wrap.append(image,small)
  return wrap
 }
 return {fieldPlate,fieldPatch,fieldPreview}
}
export const {fieldPlate,fieldPatch,fieldPreview}=createFieldAtlas(terrain)
