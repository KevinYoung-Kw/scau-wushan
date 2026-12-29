// SPDX-License-Identifier: MIT
// A level-1 WSP batch can contain both a strip of the red running track
// and a floodlight. Keep only the horizontal rubber in the ground range.
const rubber=new Set([0xab5746,0xbb5842,0xaf4937,0xc6634b])
export function trackFaces(p,c){
 if(!(p instanceof Int16Array)||!(c instanceof Uint8Array)||p.length>3*65535)return
 const ids=[]
 for(let i=0,j=0;i<p.length;i+=9,j+=12){
  if(c[j+3]||p[i+1]!==p[i+4]||p[i+1]!==p[i+7])continue
  if(!rubber.has((c[j]<<16)|(c[j+1]<<8)|c[j+2]))continue
  ids.push(i/3,i/3+1,i/3+2)
 }
 if(ids.length)return Uint16Array.from(ids)
}

export function trackDetails(land,pages){
 const live=new Map(),marked=new Map(),seen=new WeakSet()
 // Page eligibility is checked before fetching. No triangle is promoted
 // here. The actual resident still has to match its ink and surface.
 const o={x:0,y:0,z:0}
 if(pages&&land?.index?.near)for(const e of land.index.near(o,o,Infinity)){
  if(e.row[0]!==1||e.course||!pages[e.row[11]])continue
  marked.set(e,e.course);e.course=[]
 }
 function update(e){
  if(e.row?.[0]!==1||!e.resident||seen.has(e.resident))return
  const ids=pages?.[e.row[11]]
  if(pages&&!ids)return
  seen.add(e.resident)
  for(const k of ids??e.resident.keys()){
   const part=e.resident[k],mesh=part?.mesh,g=mesh?.geometry
   if(!g||part.material!==0||part.level!==1||part.course||part.approach||part.title||
      part.foot||part.span||mesh.children.length||g.index)continue
   const {position,ink}=g.attributes
   const faces=trackFaces(position?.array,ink?.array)
   if(!faces)continue
   if(!e.course){marked.set(e,e.course);e.course=[]}
   // The existing distance selector swaps one mesh's index. No extra draw
   // of the same face, duplicate vertex allocation or new scene object.
   const far=new g.constructor(),course=part.course,approach=part.approach
   for(const [key,a] of Object.entries(g.attributes))far.setAttribute(key,a)
   far.boundingBox=g.boundingBox;far.boundingSphere=g.boundingSphere
   const index=new position.constructor(faces,1)
   far.setIndex(index)
   const view={count:faces.length/3,bytes:faces.byteLength,uploaded:false,
    get active(){return mesh.geometry===far},
    select(d,range,shown){mesh.geometry=d>range+(!this.active&&shown?2:0)?far:g},
    dispose(){live.delete(part);far.dispose();g.dispose()}
   }
   index.onUpload(()=>{
    if(view.uploaded)return
    view.uploaded=true;land.uploaded+=view.bytes
    land.peakUploaded=Math.max(land.peakUploaded,land.uploaded)
   })
   land.bytes+=view.bytes
   live.set(part,{g,far,view,course,approach})
   part.course=true;part.approach=view
  }
 }
 function dispose(){
  for(const [part,{g,far,view,course,approach}] of live){
   if(part.mesh.geometry===far)part.mesh.geometry=g
   part.course=course;part.approach=approach
   land.bytes-=view.bytes
   if(view.uploaded)land.uploaded-=view.bytes
   // Keep shared vertex buffers resident when releasing the special index.
   far.attributes={};far.dispose()
  }
  for(const [e,course] of marked)e.course=course
  live.clear();marked.clear()
 }
 return {update,dispose}
}
