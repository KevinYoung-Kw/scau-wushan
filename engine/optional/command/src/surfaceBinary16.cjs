// SPDX-License-Identifier: MIT
// The adapter serializes the worker functions into the existing regional
// decompressor. The host's hash check and original bytes remain intact.
'use strict'
// Optional preparation inside the existing regional gzip worker. Only
// plain, internal GLB 2 buffer views have the loader's simple slice rule.
function splitSiteGlb(bytes){
 if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<16*1024*1024)return
 const dv=new DataView(bytes),word=at=>dv.getUint32(at,true)
 if(word(0)!==0x46546c67||word(4)!==2||word(8)!==bytes.byteLength||word(16)!==0x4e4f534a)return
 const end=20+word(12),start=end+8
 if(end%4||start>bytes.byteLength||word(end+4)!==0x004e4942||word(end)+start!==bytes.byteLength)return
 const json=new TextDecoder().decode(new Uint8Array(bytes,20,word(12)))
 const data=JSON.parse(json),buffer=data.buffers?.[0],list=data.bufferViews
 if(data.asset?.version!=='2.0'||data.buffers?.length!==1||buffer?.uri!=null||
    buffer?.byteLength!==word(end)||!Array.isArray(list)||!list.length||list.length>4096)return
 if(data.extensionsUsed?.some(k=>k!=='KHR_mesh_quantization'&&k!=='EXT_mesh_gpu_instancing'))return
 let total=0
 for(const v of list){
  const offset=v.byteOffset??0,length=v.byteLength
  if(v.buffer!==0||v.extensions||!Number.isSafeInteger(offset)||offset<0||
     !Number.isSafeInteger(length)||length<1||offset+length>buffer.byteLength)return
  if((total+=length)>buffer.byteLength)return
 }
 const parts=list.map(v=>{const at=start+(v.byteOffset??0);return bytes.slice(at,at+v.byteLength)})
 return {json,parts}
}
function sendSite(bytes){
 try{
  const batch=splitSiteGlb(bytes)
  if(batch){self.postMessage({bytes,batch},[bytes,...batch.parts]);return}
 }catch{}
 self.postMessage(bytes,[bytes])
}
function receiveSite(data){
 if(data instanceof ArrayBuffer)return data
 if(!(data?.bytes instanceof ArrayBuffer))return
 const {bytes,batch}=data
 if(typeof batch?.json==='string'&&Array.isArray(batch.parts)&&batch.parts.every(p=>p instanceof ArrayBuffer))siteBatches.set(bytes,batch)
 return bytes
}
async function parseSite(loader,bytes,signal){
 const batch=siteBatches.get(bytes)
 if(!batch||!signal||typeof loader.register!=='function'||typeof loader.unregister!=='function')return loader.parseAsync(bytes,'')
 siteBatches.delete(bytes)
 const plugin=()=>({name:'WushanSiteViews',loadBufferView:i=>Promise.resolve(batch.parts[i])})
 try{
  loader.register(plugin)
  return await loader.parseAsync(batch.json,'')
 }catch{
  signal.throwIfAborted()
 }finally{loader.unregister(plugin)}
 return loader.parseAsync(bytes,'')
}
function stageSiteBinary(read,write,once){
 const file='app/siteInflate'
 let worker=read(file)
 worker=once(worker,'self.onmessage=async event=>{',splitSiteGlb.toString()+'\n'+sendSite.toString()+'\nself.onmessage=async event=>{')
 worker=once(worker,'    self.postMessage(bytes,[bytes])','    sendSite(bytes)')
 worker=once(worker,'done(data instanceof ArrayBuffer?data:undefined)','done(receiveSite(data))')
 const functions='\nconst siteBatches=new WeakMap()\n'+receiveSite.toString()+'\nexport '+parseSite.toString()+'\n'
 const app=once(read('app/assets'),"const glb=await loader.parseAsync(bytes,'')",'const glb=await parseSite(loader,bytes,signal)')
 write(file,worker+functions)
 write('app/assets',"import {parseSite} from './siteInflate'\n"+app)
}
module.exports={splitSiteGlb,stageSiteBinary}
