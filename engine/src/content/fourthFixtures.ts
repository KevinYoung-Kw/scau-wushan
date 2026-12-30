// SPDX-License-Identifier: GPL-3.0-only
import type {ContactPage,SurfaceData} from './surface'
import type {Vec} from './schema'

// Paired east-side records within 0.22–0.91 m. Keep a trunk at each
// original east verge station. Restore the missing WEST pavement tree line
// at the 2019-10-05 panorama intersections. The partly hidden T07 return
// (809.23,605.12) has no spare donor, so leave its unconfirmed pit open.
export const fourthTrees=[
  [7169,823.8,548.7,811.65,554.30],[14934,824,566.1,811.09,561.59],
  [3127,824.1,574.8,811.23,568.28],[14931,823.8,583.4,810.95,574.18],
  [7167,823.8,592.5,811.13,580.86],[14935,824.2,592.2,811.11,587.22],
  [14932,823.8,601.1,809.98,612.59],[14933,823.8,609.7,810.87,619.36],
] as const
export const fourthLamps=[[796.44,577.49],[796.08,590.04],[795.77,609.23]] as const
const mounted=new WeakMap<SurfaceData,{points:number[],ink:number[]}>()
export const fourthFurniture=(s:SurfaceData)=>mounted.get(s)
export function mountFourthFurniture(s:SurfaceData,pages:Map<ContactPage,Float32Array>){
  const points:number[]=[],ink:number[]=[],wall:number[]=[]
  const face=(a:Vec,b:Vec,c:Vec,colour:number,solid=false)=>{
    points.push(...a,...b,...c)
    if(solid)wall.push(...a,...b,...c)
    for(let i=0;i<3;i++)ink.push(colour>>16,colour>>8&255,colour&255,0)
  }
  const panel=(x:number,z:number,w:number,d:number,h:number,c:number)=>{
    const a:Vec=[x-w,h,z-d],b:Vec=[x+w,h,z-d],r:Vec=[x+w,h,z+d],t:Vec=[x-w,h,z+d]
    face(a,r,b,c);face(a,t,r,c)
  }
  for(const [id,srcX,srcZ,x,z] of fourthTrees){
    const k=id*6,v=s.trees,from=s.cell(srcX,srcZ),to=s.cell(x,z)
    if(Math.abs(v[k]-srcX)>.01||Math.abs(v[k+2]-srcZ)>.01||!s.forest.get(from)?.includes(k))throw Error('Stale teaching tree '+id)
    s.forest.set(from,s.forest.get(from)!.filter(j=>j!==k))
    s.forest.set(to,[...s.forest.get(to)??[],k])
    v[k]=x;v[k+1]=-.84;v[k+2]=z
    // Shallow flush tree grates. Do not put false kerbs across the apron.
    panel(x,z,.77,.77,-.830,0x7e7b71)
    panel(x,z,.69,.69,-.827,0x4d4437)
    for(let i=-6;i<=6;i++)if(Math.abs(i)>2)panel(x+.10*i,z,.026,.68,-.824,0x636664)
  }
  for(const [x,z] of fourthLamps){
    // Use the old 4.46 m luminaire level as a size reference. The
    // pillar, base and lantern are a simplified profile of the street view.
    const p=(i:number,d:number,h:number):Vec=>[x+d*Math.cos(Math.PI*i/6),h,z+d*Math.sin(Math.PI*i/6)]
    const strip=(a:number,b:number,u:number,v:number,ink:number,solid=false)=>{
      for(let j=0;j<12;j++){
        const A=p(j,a,u),B=p(j+1,a,u),C=p(j+1,b,v),D=p(j,b,v)
        face(A,D,B,ink,solid)
        if(b>0)face(B,D,C,ink,solid)
      }
    }
    strip(.16,.16,-.90,-.73,0xb7b8b0,true)
    strip(.14,.085,-.73,-.23,0xcecec7,true)
    strip(.082,.060,-.23,3.18,0xe4e4db,true)
    strip(.08,.28,3.18,3.57,0xf2f1da)
    strip(.31,.31,3.57,3.63,0xcbcec9)
    strip(.31,0,3.63,3.69,0xd8d8cb)
  }
  const kind='wall-fourth-lamps'
  const row:ContactPage={kind,x:768,z:576,key:'surface.'+kind+'.24.18',length:wall.length/9,offset:0}
  pages.set(row,new Float32Array(wall))
  for(const z of [577,609]){
    const k=s.cell(796,z)
    s.pages.set(k,[...s.pages.get(k)??[],row])
  }
  mounted.set(s,{points,ink})
}
