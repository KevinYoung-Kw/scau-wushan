// SPDX-License-Identifier: MIT
// The WebP header can arrive in a separate network packet from the pixels.
const assert=require('node:assert/strict')
const {deflateSync}=require('node:zlib')
module.exports=async()=>{
 const {createFieldAtlas}=await import('./fieldPlate.js')
 const calls=[]
 const fields={campus:'test',width:4,height:3,left:1,top:1,w:1,h:1,
  rgba:deflateSync(Buffer.from([8,42,12,255])).toString('base64')}
 const mock={createElement:tag=>{
  assert.equal(tag,'canvas')
  return {getContext:()=>({
   createImageData:()=>({data:new Uint8Array(4)}),putImageData(){},
   drawImage:(source,x,y)=>calls.push({source,x,y})
  })}
 }}
 const survey={sports:{fields},host:'test/1',aerial:true}
 const {fieldPlate}=createFieldAtlas(survey,mock)
 const img={complete:false,naturalWidth:4,naturalHeight:3}
 assert.equal(fieldPlate(img),img)
 assert.equal(calls.length,0,'never cache a partial campus photo')
 img.complete=true
 const ready=fieldPlate(img)
 assert.notEqual(ready,img)
 assert.equal(calls[0].source,img)
 assert.equal(calls[1].x,1)
 assert.equal(calls[1].y,1)
 assert.equal(fieldPlate(img),ready)
 assert.equal(calls.length,2,'only one full composite')
 const stale=createFieldAtlas({...survey,host:'other/2'},mock)
 assert.equal(stale.fieldPlate(img),img)
 const next=createFieldAtlas({...survey,host:'test/2'},mock)
 assert.notEqual(next.fieldPlate(img),ready,'do not share the previous survey cache')
 assert.equal(calls.length,4)
}
