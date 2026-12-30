// SPDX-License-Identifier: MIT
// A height chart over the signed campus survey. All levels in a vertical
// column move together. Save games, streamed faces and articulated objects
// keep their exact local coordinates. See docs/gedtm12.md for units.
import {unzlibSync} from 'fflate'
import type {Vec} from './schema'
import table from './campusDatumGrid.json'

const {cols,rows,x,z,step}=table
let field:Float32Array|undefined
function decode(){
  if(table.schema!==1||cols!==801||rows!==497||x!==-1600||z!==-1152||step!==4)throw Error('Bad campus elevation frame')
  const bin=atob(table.delta),bytes=new Uint8Array(bin.length)
  for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i)
  const raw=unzlibSync(bytes,{out:new Uint8Array(cols*rows*2)})
  if(raw.length!==cols*rows*2)throw Error('Truncated campus elevations')
  const data=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),out=new Float32Array(cols*rows)
  for(let j=0,k=0;j<rows;j++){
    let mm=0
    for(let i=0;i<cols;i++,k++){
      mm+=data.getInt16(k*2,true)
      if(Math.abs(mm)>5000||i&&Math.abs(mm-out[k-1]*1000)>161.1||j&&Math.abs(mm-out[k-cols]*1000)>161.1)
        throw Error('Invalid campus grade')
      out[k]=mm*.001
    }
  }
  return out
}
function offset(east:number,south:number){
  const v=field??=decode()
  const a=Math.min(cols-1,Math.max(0,(east-x)/step)),b=Math.min(rows-1,Math.max(0,(south-z)/step))
  const i=Math.min(cols-2,a|0),j=Math.min(rows-2,b|0),k=i+j*cols
  const u=a-i,t=b-j
  const l=v[k]+(v[k+1]-v[k])*u,h=v[k+cols]+(v[k+cols+1]-v[k+cols])*u
  return l+(h-l)*t
}
function project([a,y,b]:Vec):Vec{return [a,y+offset(a,b),b]}
function local([a,y,b]:Vec):Vec{return [a,y-offset(a,b),b]}
function length(points:readonly Vec[]){
  let sum=0,prev=0
  for(let i=0;i<points.length;i++){
    const [a,y,b]=points[i],h=y+offset(a,b)
    if(i)sum+=Math.hypot(a-points[i-1][0],h-prev,b-points[i-1][2])
    prev=h
  }
  return sum
}
export const campusDatum={
  x,z,step,cols,rows,zero:36.13,source:table.source,
  get values(){return field??=decode()},
  offset,project,local,length,
  // If q_y = y + f(x,z), covectors transform by the inverse transpose.
  // Centre the finite difference at the sole to handle lattice boundaries.
  normal(a:number,b:number,[nx,ny,nz]:Vec):Vec{
    const dx=(offset(a+.1,b)-offset(a-.1,b))*5,dz=(offset(a,b+.1)-offset(a,b-.1))*5
    const u=nx-ny*dx,w=nz-ny*dz,k=Math.hypot(u,ny,w)||1
    return [u/k,ny/k,w/k]
  },
  // Positive in the direction of increasing height. The legacy chassis
  // faces local -Z. The newer controller reads its actual wheel positions.
  rise(a:number,b:number,yaw:number,base:number){
    const u=-Math.sin(yaw)*base*.5,v=-Math.cos(yaw)*base*.5
    return (offset(a+u,b+v)-offset(a-u,b-v))/base
  },
  describe(p:Vec){
    const point=project(p)
    return {point,offset:point[1]-p[1],metres:point[1]+this.zero,
      longitude:113.353+p[0]/102400,latitude:23.160-p[2]/110750}
  }
}
