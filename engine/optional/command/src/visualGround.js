// SPDX-License-Identifier: MIT
import {sportsSurface} from './sportsSurface.js'
import {frontageSupport} from './frontageSupport16.js'
import {terrain} from './terrainRevision.js'
// Match the visible ground on loaded campus tiles. The navigation grid
// can sit several centimetres above the rubber, turf or paving. Index
// broad upward-facing triangles once per shared geometry and keep all
// corrections local to rendering. Unloaded tiles use physical heights.
const {abs,min,max,floor}=Math;
const cell=(x,z)=>floor(x/4)+floor(z/4)*2048;
function indexMesh(mesh){
 const cells=new Map(),{position,ink}=mesh.geometry.attributes;
 if(!ink||!position||position.itemSize!==3||ink.itemSize!==4)return cells;
 const xyz=position.array,colors=ink.array,origin=mesh.position,s=mesh.scale.x;
 // The native chunks use an independent vertex triple per source face.
 for(let i=0,j=0;i<xyz.length-8;i+=9,j+=12){
  const tag=colors[j+3];
  if(tag!==0&&tag!==4&&tag!==5&&tag!==7&&tag!==9)continue;
  // Exclude floating line pigment and tiny fittings. They have no bearing
  // on the height of the supporting slab below the boot.
  if(colors[j]>211&&colors[j+1]>211&&colors[j+2]>183)continue;
  const ax=origin.x+xyz[i]*s,ay=origin.y+xyz[i+1]*s,az=origin.z+xyz[i+2]*s;
  const bx=(xyz[i+3]-xyz[i])*s,by=(xyz[i+4]-xyz[i+1])*s,bz=(xyz[i+5]-xyz[i+2])*s;
  const cx=(xyz[i+6]-xyz[i])*s,cy=(xyz[i+7]-xyz[i+1])*s,cz=(xyz[i+8]-xyz[i+2])*s;
  const det=bx*cz-bz*cx;
  if(abs(det)<.16)continue;
  const dx=(by*cz-cy*bz)/det,dz=(cy*bx-by*cx)/det;
  if(dx*dx+dz*dz>.24)continue;
  const left=floor((ax+min(0,bx,cx))/4),right=floor((ax+max(0,bx,cx))/4);
  const top=floor((az+min(0,bz,cz))/4),bottom=floor((az+max(0,bz,cz))/4);
  if((1+right-left)*(1+bottom-top)>1800)continue;
  // A broad upward-facing lawn or neutral paving face can bridge a
  // navigation-grid ripple. Exclude walls, risers and narrow ledges.
  const ground=tag===4||tag===0&&max(colors[j],colors[j+1],colors[j+2])-min(colors[j],colors[j+1],colors[j+2])<48;
  const wide=ground&&det< -1.5&&dx*dx+dz*dz<.145&&
   max(bx*bx+bz*bz,cx*cx+cz*cz,(bx-cx)**2+(bz-cz)**2)<100;
  const tri={ax,ay,az,dx,dz,u:cz/det,v:-cx/det,w:-bz/det,q:bx/det,walk:wide?0:-1};
  for(let x=left;x<=right;x++)for(let z=top;z<=bottom;z++){
   const key=x+z*2048;
   let list=cells.get(key);if(!list)cells.set(key,list=[]);
   list.push(tri)
  }
 }
 return cells
}
export function visualGround(land,P){
 const sports=sportsSurface(land,terrain.sports),frontage=frontageSupport(land)
 const nearby=[],cache=new WeakMap();
 let px=Infinity,pz=Infinity,eyeX=Infinity,eyeZ=Infinity,revision=-1,budget=0;
 function prepare(eye){
  if(!land?.loaded)return;
  budget=18000;eyeX=eye.x;eyeZ=eye.z;
  frontage.prepare(eye);
  if(land.groundRevision===revision&&(eye.x-px)**2+(eye.z-pz)**2<36)return;
  sports.update();
  px=eye.x;pz=eye.z;revision=land.groundRevision;nearby.length=0;
  for(const e of land.loaded)for(const part of e.resident||[]){
   if(part.level!==0||part.material!==0)continue;
   const {min:a,max:b}=part.box;
   if(px<a.x-71||px>b.x+71||pz<a.z-71||pz>b.z+71)continue;
   nearby.push(part)
  }
 }
 // Check all three source corners only once, on the first outlier.
 // A roof or separate storey must never pull a soldier off his level.
 function connected(f){
  if(f.walk)return f.walk>0;
  const d=1/(f.u*f.q-f.v*f.w),bx=f.q*d,bz=-f.w*d,cx=-f.v*d,cz=f.u*d;
  const a=abs(P.height(f.ax,f.az)-f.ay);
  const b=abs(P.height(f.ax+bx,f.az+bz)-f.ay-bx*f.dx-bz*f.dz);
  const c=abs(P.height(f.ax+cx,f.az+cz)-f.ay-cx*f.dx-cz*f.dz);
  f.walk=max(a,b,c)<.28&&min(a,b,c)<.156&&a+b+c<.6?1:-1;
  return f.walk>0
 }
 function height(x,z,boots=false,base=P.height(x,z)){
  if(!nearby.length||(x-px)**2+(z-pz)**2>65**2)return base;
  const dist=boots?(x-eyeX)**2+(z-eyeZ)**2:Infinity;
  let value=base,error=dist<58**2?.74:.156;
  const key=cell(x,z);
  for(const part of nearby){
   const {min:a,max:b}=part.box;
   if(x<a.x||x>b.x||z<a.z||z>b.z||base<a.y-error||base>b.y+error)continue;
   const mesh=part.mesh,g=mesh.geometry;
   let cells=cache.get(g);
   if(!cells){
    if(budget<=0)continue;
    budget-=part.count;
    cells=indexMesh(mesh);cache.set(g,cells)
   }
   const list=cells.get(key);
   if(!list)continue;
   for(const f of list){
    const X=x-f.ax,Z=z-f.az,u=X*f.u+Z*f.v,v=X*f.w+Z*f.q;
    if(u<0||v<0||u+v>1)continue;
    const y=f.ay+X*f.dx+Z*f.dz,d=abs(y-base);
    if(d<error&&(d<.156||connected(f))){value=y;error=d}
   }
  }
  if(error<=.156||value===base)return value;
  // Fade corrections outside the rig band and across the vertical limit.
  const blend=max(0,min(1,(58**2-dist)/(58**2-38**2),(.74-error)/.16));
  return base+(value-base)*blend*blend*(3-2*blend)
 }
 function footHeight(x,z){
  const base=P.height(x,z),y=height(x,z,true,base),d=(x-eyeX)**2+(z-eyeZ)**2;
  return d<58**2?frontage.height(x,z,base,y,d):y
 }
 return {prepare,height,footHeight,dispose:sports.dispose}
}
