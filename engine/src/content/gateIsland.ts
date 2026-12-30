// SPDX-License-Identifier: MIT
import type {ContactPage,ContactRow,SurfaceData} from './surface'
import type {Vec} from './schema'

// The small planted island is inside the gate junction, not on the
// paved apron. Retain the existing lamp, foundation and its contact.
export const gateIsland={x:-133.80,z:486.48,r:2.787}
export const gateSurvey='e74b7c7ef72a54c369af5f9863853078583037fc7ad347261bf22000b94cd5f2'
const sites=new WeakMap<SurfaceData,{points:number[],ink:number[],top:number}>()
const faces=new WeakMap<ContactPage,Float32Array>()
export const islandAt=(s:SurfaceData)=>sites.get(s)
export const islandFaces=(row:ContactPage)=>faces.get(row)
export const islandFloor='surface.gate-island-top.'

export function mountGateIsland(s:SurfaceData,attach:(bounds:ContactRow,row:ContactPage)=>void){
  if(!s.datum||s.layers?.geometryHash!==gateSurvey)return
  const {x,z,r}=gateIsland,n=44
  const points:number[]=[],ink:number[]=[],floor:number[]=[],wall:number[]=[]
  const ray=(i:number,d:number,y:number):Vec=>[
    x+d*Math.cos(i*2*Math.PI/n),y,z+d*Math.sin(i*2*Math.PI/n)]
  const heights=Array.from({length:n},(_,i)=>{
    const [u,,v]=ray(i,r,0)
    return s.height(u,v)
  })
  const base=Math.min(...heights)-.12,top=Math.max(...heights)+.275
  const tri=(a:Vec,b:Vec,c:Vec,colour:number,contact?:number[])=>{
    points.push(...a,...b,...c)
    contact?.push(...a,...b,...c)
    for(let i=0;i<3;i++)ink.push(colour>>16,colour>>8&255,colour&255,0)
  }
  function quad(a:Vec,b:Vec,c:Vec,d:Vec,colour:number,contact?:number[]){
    tri(a,b,c,colour,contact);tri(a,c,d,colour,contact)
  }
  // Mortared granite courses with a narrow bevel, continuous soil
  // against the inner edge and a central collar around the pole.
  const ring=(i:number,outer:number,y:number,inner:number,v:number,c:number,contact:number[])=>{
    quad(ray(i,outer,y),ray(i,inner,v),ray(i+1,inner,v),ray(i+1,outer,y),c,contact)
  }
  for(let i=0;i<n;i++){
    ring(i,r,base,r,top-.038,i%7?0xb8b2a2:0xa59f91,wall)
    ring(i,r,top-.038,r-.04,top,0xe8e3d3,floor)
    ring(i,r-.04,top,2.46,top,i%5?0xdad4c2:0xc7c1b2,floor)
    ring(i,2.46,top,2.39,top-.031,0x92886e,floor)
    ring(i,2.39,top-.031,.32,top+.117,0x536335,floor)
    ring(i,.32,top+.117,.25,top+.196,0x9e998d,floor)
    tri(ray(i,.25,top+.196),[x,top+.196,z],ray(i+1,.25,top+.196),0xbfb9a9,floor)
  }
  for(const v of [floor,wall]){
    const support=v===floor,kind='gate-island-'+(support?'top':'edge')
    const size=s.shape.tile,u=Math.floor(x/size),w=Math.floor(z/size)
    const row={key:'surface.'+kind+'.'+u+'.'+w,kind,x:u*size,z:w*size,
      offset:0,length:v.length/9,support}
    faces.set(row,Float32Array.from(v))
    attach([u,w,kind,row.length,x-r,z-r,x+r,z+r],row)
  }
  sites.set(s,{points,ink,top})
}

// Reserve the planter on both the walk and drive lattices. Its low
// curb is below the normal wall test at knee height.
export function reserveGateIsland(s:SurfaceData,close:(cell:number)=>void){
  if(!sites.has(s)||!s.roads)return
  const {x,z,r}=gateIsland
  for(let a=Math.ceil(x-r-1);a<x+r+1;a++)for(let b=Math.ceil(z-r-1);b<z+r+1;b++)
    if(Math.hypot(a-x,b-z)<r+.72)close(s.roads.cell(a,b))
}
