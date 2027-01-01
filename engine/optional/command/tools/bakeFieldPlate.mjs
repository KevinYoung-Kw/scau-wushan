// SPDX-License-Identifier: MIT
// Project only the exposed match surfaces from the same verified GLBs used
// by the host. Never alter the underlying overflight, roads or contact data.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {deflateSync,gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Matrix4} from 'three'
import {modelOwner} from '../../../src/content/modelRegions.ts'
import {sportsLanding} from '../../../src/content/huashanSports.ts'
import {sportsMesh} from '../../../src/view/huashanSportsView.ts'
import {plateHeader} from '../../../src/view/flightPlate.ts'

const sum=b=>createHash('sha256').update(b).digest('hex')
const limit=16<<20,aa=16
const ink=x=>Math.round(255*Math.min(1,Math.max(0,x<=.0031308?x*12.92:1.055*x**(1/2.4)-.055)))
const allow=/^(?:hstrack-(?:track|court\d+)|hspool-(?:921932536|court\d+))-0$/
async function collect(def,asset,surface,root,emit){
 const owner=modelOwner(def,asset),spec=def.models[asset]
 if(!owner||owner.yaw||owner.p.some(v=>v!==0)||owner.body?.rotation||!spec||
    spec.path!=='models/'+asset+'.glb.gz'||spec.rawBytes>limit)return
 const b=readFileSync(resolve(root,'public',spec.path))
 if(b.length!==spec.bytes||sum(b)!==spec.sha256)throw Error('Unverified sports model '+asset)
 const raw=gunzipSync(b,{maxOutputLength:limit})
 if(raw.length!==spec.rawBytes)throw Error('Invalid model length '+asset)
 const header=JSON.parse(raw.subarray(20,20+raw.readUInt32LE(12)))
 // An updated, textured model must receive a separate review. No external IO.
 if(header.images?.length||header.buffers?.some(a=>a.uri))return
 const {scene}=await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),'')
 scene.updateMatrixWorld(true)
 const rigid=new WeakSet(),identity=new Matrix4()
 scene.traverse(o=>{
  if(!o.isMesh||!allow.test(o.name)||!o.name.startsWith(asset+'-')||!o.matrixWorld.equals(identity))return
  const g=o.geometry,{position:p,color:c}=g.attributes
  if(!c?.normalized||!p||c.count!==p.count||!g.index||!sportsMesh(o,surface.west,rigid))return
  const index=g.index.array
  for(let i=0;i<index.length;i+=3){
   const a=index[i],d=index[i+1],e=index[i+2],y=p.getY(a)
   // The surveyed courses, line paint and pool lining share one datum.
   // Exclude underside, lamps, posts, frames, seats and any pitched faces.
   if(y<sportsLanding-.045||y>sportsLanding+.115||
      Math.abs(y-p.getY(d))>.001||Math.abs(y-p.getY(e))>.001)continue
   const xy=j=>[p.getX(j),p.getZ(j)]
   const rgb=[ink(c.getX(a)),ink(c.getY(a)),ink(c.getZ(a))]
   emit(o.name,y,xy(a),xy(d),xy(e),rgb)
  }
 })
}

// Sample at 1/16 of an aerial pixel, with a per-sample height buffer.
// Area-average the original linework and round RGB to six bits per channel.
function bake(header,triangles){
 const {width,height,box:[x,z,u,v]}=header
 const sx=width/(u-x),sy=height/(v-z)
 let left=width,top=height,right=0,bottom=0
 for(const t of triangles)for(const p of t.pts){
  const a=p[0]=(p[0]-x)*sx,b=p[1]=(p[1]-z)*sy
  left=Math.min(left,Math.floor(a));right=Math.max(right,Math.ceil(a))
  top=Math.min(top,Math.floor(b));bottom=Math.max(bottom,Math.ceil(b))
 }
 const w=right-left,h=bottom-top
 if(left<0||top<0||right>width||bottom>height||w<=0||h<=0||w*h>180000)return
 const span=w*aa,rows=12,depth=new Float32Array(span*aa*rows),tone=new Uint32Array(depth.length)
 const pixels=Buffer.alloc(w*h*4)
 let offset=0,painted=0
 const shade=v=>Math.min(255,Math.round(v/4)*4)
 for(const t of triangles)for(const p of t.pts){p[0]=(p[0]-left)*aa;p[1]=(p[1]-top)*aa}
 for(let row=0;row<h;row+=rows){
  const first=row*aa,end=Math.min((row+rows)*aa,h*aa)
  depth.fill(-Infinity)
  for(const {pts:[[a,b],[c,d],[e,f]],y,rgb:[r,g,k]} of triangles){
   const j0=Math.max(first,Math.ceil(Math.min(b,d,f)-.5)),j1=Math.min(end,Math.ceil(Math.max(b,d,f)-.5))
   if(j0>=j1)continue
   const col=r|g<<8|k<<16
   for(let j=j0;j<j1;j++){
    const q=j+.5,ab=(q<b)!==(q<d),bc=(q<d)!==(q<f)
    const l=ab?a+(q-b)*(c-a)/(d-b):e+(q-f)*(a-e)/(b-f)
    const r=bc?c+(q-d)*(e-c)/(f-d):e+(q-f)*(a-e)/(b-f)
    const begin=Math.ceil(Math.min(l,r)-.5),stop=Math.ceil(Math.max(l,r)-.5)
    const offset=(j-first)*span
    for(let i=offset+begin;i<offset+stop;i++)if(y>=depth[i]){depth[i]=y;tone[i]=col}
   }
  }
  for(let j=0;j<end-first;j+=aa)for(let i=0;i<span;i+=aa){
   let count=0,r=0,g=0,b=0
   for(let q=0;q<aa;q++)for(let p=(j+q)*span+i,end=p+aa;p<end;p++)if(depth[p]!==-Infinity){
    const v=tone[p];count++;r+=v&255;g+=v>>>8&255;b+=v>>>16&255
   }
   if(count){
    painted++
    pixels[offset]=shade(r/count);pixels[offset+1]=shade(g/count);pixels[offset+2]=shade(b/count)
    pixels[offset+3]=Math.round(255*count/(aa*aa))
   }
   offset+=4
  }
 }
 if(!painted||offset!==pixels.length)return
 const rgba=deflateSync(pixels,{level:9}).toString('base64')
 if(rgba.length>65536)return
 return {width,height,left,top,w,h,painted,rgba}
}
export async function bakeFieldPlate(def,surface,ref,root='.'){
 if(!ref||!surface?.west||!def?.atlas?.geometry)return
 const bytes=readFileSync(resolve(root,'public/campus/overflight.bin.gz'))
 if(bytes.length!==ref.bytes||sum(bytes)!==ref.sha256)throw Error('Aerial version changed before field projection')
 const raw=gunzipSync(bytes,{maxOutputLength:36<<20})
 const head=plateHeader(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length))
 const atlas=JSON.parse(raw.subarray(4,4+raw.readUInt32LE(0)))
 if(atlas.geometry!==def.atlas.geometry.sha256)return
 const triangles=[],parts={},supports=new Map()
 for(const id of ['hstrack','hspool'])await collect(def,id,surface,root,(name,y,a,b,c,rgb)=>{
  if(Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))<.00001)return
  parts[name]=(parts[name]||0)+1
  triangles.push({y,pts:[a,b,c],rgb})
  // Reuse only a verified upper surface when the streamed site is absent.
  // Keep distinct bounds for the running course, pool and court groups.
  const id=name.split('-')[0],key=id+(name.includes('-court')?'Courts':'Main')
  const band=supports.get(key)??{id,x:Infinity,z:Infinity,u:-Infinity,v:-Infinity,best:0}
  for(const [x,z] of [a,b,c]){
   band.x=Math.min(x,band.x);band.u=Math.max(x,band.u)
   band.z=Math.min(z,band.z);band.v=Math.max(z,band.v)
  }
  const area=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))
  if(y>=sportsLanding&&area>band.best){band.best=area;band.y=y}
  supports.set(key,band)
 })
 if(!parts['hstrack-track-0'])return
 const plate=bake(head,triangles)
 if(!plate)return
 const sites={}
 for(const {id,x,z,u,v,y,best}of supports.values()){
  if(!best)continue
  const site=sites[id]??={sha256:def.models[id].sha256,bands:[]}
  site.bands.push([x,z,u,v,y].map(n=>Math.round(n*1000)))
 }
 return {...plate,campus:def.version,aerial:ref.sha256,parts,sites}
}
