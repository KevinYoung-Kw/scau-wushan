// SPDX-License-Identifier: MIT
import type {ContactPage,ContactRow,SurfaceData} from './surface'
import type {Vec} from './schema'
import type {XZ} from './roads'

// OSM amenity=shelter nodes, game +Z south. Eight posts, palette and
// double eaves adapted from src/scau-campus/src/architecture.py:pavilion.
// The points identify the sites, not surveyed roof plans. At the lake the
// centre is 1.71 m inland of node 8067848298 to keep the plinth on dry land.
export const gardenSites=[
  {node:7967862898,name:'赏樱亭',x:-339.231,z:-2.968,r:2.1,entry:-Math.PI/4,bench:false},
  {node:8067848298,name:'爱心亭',x:-319.65,z:168,r:2.26,entry:-7*Math.PI/8,bench:true}
]
type Site=typeof gardenSites[number]
type Piece={name:string;plan:XZ[];top:number;points:number[];ink:number[]}
type Mount=(bounds:ContactRow,row:ContactPage)=>void
const surfaces=new WeakMap<SurfaceData,Piece[]>()
const contacts=new WeakMap<ContactPage,Float32Array>()
export const gardenFaces=(row:ContactPage)=>contacts.get(row)
export const gardenParts=(s:SurfaceData)=>surfaces.get(s)??[]
export const gardenFoundation=(id:string)=>id.startsWith('surface.garden-floor-')
const stone=0xdad1bb,post=0x8c4830
const angle=Math.PI/4
function build(s:SurfaceData,site:Site,attach:Mount):Piece{
  const {name,x,z,r,entry,node}=site
  const at=(i:number,d:number,y:number,cx=x,cz=z):Vec=>[
    cx+Math.cos(entry+(i-.5)*angle)*d,y,cz+Math.sin(entry+(i-.5)*angle)*d]
  const points:number[]=[],ink:number[]=[],floor:number[]=[],wall:number[]=[]
  function tri(a:Vec,b:Vec,c:Vec,col:number,contact?:number[]){
    points.push(...a,...b,...c)
    contact?.push(...a,...b,...c)
    for(let i=0;i<3;i++)ink.push(col>>16,col>>8&255,col&255,0)
  }
  function quad(a:Vec,b:Vec,c:Vec,d:Vec,col:number,contact?:number[]){
    tri(a,b,c,col,contact);tri(a,c,d,col,contact)
  }
  function drum(cx:number,cz:number,rad:number,low:number,high:number,col:number,physical=true){
    const v=physical?wall:undefined
    for(let i=0;i<8;i++){
      const a=at(i,rad,high,cx,cz),b=at(i+1,rad,high,cx,cz)
      quad(at(i,rad,low,cx,cz),a,b,at(i+1,rad,low,cx,cz),col,v)
      tri(a,[cx,high,cz],b,col,v)
    }
  }
  // Orient a clear bay towards the uphill path. The three treads rise
  // from the high side. The lower masonry continues below the whole bank.
  const edge=r*1.13
  const plan:XZ[]=Array.from({length:8},(_,i)=>{const [u,,v]=at(i,edge,0);return [u,v]})
  const rim=plan.flatMap(([u,v],i)=>{
    const [a,b]=plan[(i+1)%8]
    return Array.from({length:16},(_,j)=>s.height(u+(a-u)*j/16,v+(b-v)*j/16))
  })
  const foot=Math.min(...rim)-.5,first=Math.max(...rim)+.035,rise=.105,top=first+2*rise
  for(let i=0;i<8;i++){
    for(let j=0;j<3;j++){
      const y=first+rise*j,d=edge-.2*j,low=j?y-rise:foot
      const a=at(i,d,y),b=at(i+1,d,y)
      quad(at(i,d,low),a,b,at(i+1,d,low),j?0xb9af98:0xa99f8c,wall)
      if(j<2)quad(a,at(i,d-.2,y),at(i+1,d-.2,y),b,stone,floor)
      else tri(a,[x,y,z],b,stone,floor)
    }
    const [u,,v]=at(i,r*.8,top)
    drum(u,v,.2,top,top+.33,0xeee4d0)
    drum(u,v,.13,top+.33,top+3.29,post)
    drum(u,v,.19,top+3.02,top+3.23,0xb37843,false)
  }
  // Only the lake node records a bench. Keep the entry and centre clear.
  if(site.bench){
    const a=entry+2*angle,d=r*.8*Math.cos(angle/2)
    const p=(w:number,h:number,t:number):Vec=>[x+(d+t)*Math.cos(a)-w*Math.sin(a),
      top+h,z+(d+t)*Math.sin(a)+w*Math.cos(a)]
    const L=.67
    for(const h of [.29,.43]){
      quad(p(-L,h,-.26),p(-L,h,.06),p(L,h,.06),p(L,h,-.26),0x986040,wall)
    }
    for(const t of [-.26,.06])quad(p(-L,.29,t),p(-L,.43,t),p(L,.43,t),p(L,.29,t),post,wall)
    for(const w of [-L,L])quad(p(w,.29,-.26),p(w,.43,-.26),p(w,.43,.06),p(w,.29,.06),post,wall)
  }
  for(let tier=0;tier<2;tier++){
    const y=top+3.29+tier*1.34,d=r*(1.27-.57*tier)
    // The lower roof meets the lantern. Avoid a second hidden cone.
    const v=(i:number,t:number)=>at(i,d*(1-t),y+t*t*2.11)
    for(let i=0;i<8;i++){
      const a=at(i,d,y-.17),b=at(i+1,d,y-.17)
      tri(a,b,[x,y-.17,z],0xddc387,wall)
      quad(a,v(i,0),v(i+1,0),b,0xb48451,wall)
      const n=tier?5:4
      for(let k=0;k<n;k++){
        const t=k/5,u=(k+1)/5,col=k%2?0x286558:0x38766a
        if(u===1)tri(v(i,t),v(i,u),v(i+1,t),col,wall)
        else quad(v(i,t),v(i,u),v(i+1,u),v(i+1,t),col,wall)
      }
    }
  }
  drum(x,z,.135,top+6.56,top+7.19,0xc79b57)
  // Both controllers consume these same faces through ContactStream.
  const extent=r*1.27,t=s.shape.tile,u=Math.floor((x-extent)/t),v=Math.floor((z-extent)/t)
  for(const group of [floor,wall]){
    const support=group===floor,kind='garden-'+(support?'floor-':'shell-')+node
    const row={key:'surface.'+kind+'.'+u+'.'+v,x:u*t,z:v*t,kind,
      offset:0,length:group.length/9,support}
    contacts.set(row,Float32Array.from(group))
    attach([u,v,kind,row.length,x-extent,z-extent,x+extent,z+extent],row)
  }
  return {name,plan,top,points,ink}
}
export function mountGardens(s:SurfaceData,attach:Mount){
  if(s.datum?.source==='d6991615be2ba2b407329827e34f15ae2f6de513')
    surfaces.set(s,gardenSites.map(q=>build(s,q,attach)))
}
