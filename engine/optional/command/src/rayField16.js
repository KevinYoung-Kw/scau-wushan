// SPDX-License-Identifier: MIT
import {intersectFace} from './rayTriangle.js';

// Static campus geometry only. Callers supply the current room's cuts on
// each query. Simulation, rendering and camera probes use the same solver.
export function rayField16({x0,z0,x1,z1,w,h,faces},height){
 const clamp=(t,lo,hi)=>Math.max(lo,Math.min(hi,t));
 // Spatial index for exact, double-sided triangle casts, independent of render LOD.
 const size=5,cols=Math.ceil(w/size),rows=Math.ceil(h/size);
 // Compact offsets and triangle references. Two ascending passes preserve
 // the original ordering for tied hit distances without per-cell arrays.
 const offsets=new Uint32Array(cols*rows+1);
 // A few tall meshes rise above the lower transit band. Accumulate their
 // conservative footprint in the existing assembly pass. The smooth skirt
 // keeps the visual aircraft clear even when cutting across a cell corner.
 const towers=new Map();
 function airRise(x,z){
  let high=0;
  for(const tile of towers.values()){
   const dx=Math.max(0,Math.abs(x-tile.x)-35),dz=Math.max(0,Math.abs(z-tile.z)-35);
   if(dx>=120||dz>=120)continue;
   const q=Math.max(0,1-Math.sqrt(dx*dx+dz*dz)/120);
   high=Math.max(high,tile.rise*q*q*(3-2*q))
  }
  return high
 }
 let cells;
 for(let pass=0;pass<2;pass++){
  for(let i=0;i<faces.length;i+=9){
   const x=faces[i],z=faces[i+2],bx=faces[i+3],bz=faces[i+5],cx=faces[i+6],cz=faces[i+8];
   const a=Math.max(0,Math.floor((Math.min(x,bx,cx)-x0-.001)/size)),b=Math.min(cols-1,Math.floor((Math.max(x,bx,cx)-x0+.001)/size));
   const c=Math.max(0,Math.floor((Math.min(z,bz,cz)-z0-.001)/size)),d=Math.min(rows-1,Math.floor((Math.max(z,bz,cz)-z0+.001)/size));
   if(!pass){
    const top=Math.max(faces[i+1],faces[i+4],faces[i+7]);
    if(top>68)for(let iz=c>>3;iz<=(d>>3);iz++)for(let ix=a>>3;ix<=(b>>3);ix++){
     const key=ix+1024*iz,old=towers.get(key);
     if(!old||old.rise<top-68)towers.set(key,{x:x0+40*ix+20,z:z0+40*iz+20,rise:top-68})
    }
   }
   for(let iz=c;iz<=d;iz++)for(let ix=a;ix<=b;ix++){
    const k=ix+iz*cols;
    if(!pass)offsets[k+1]++;
    else cells[offsets[k]++]=i;
   }
  }

  if(!pass){
   for(let i=1;i<offsets.length;i++)offsets[i]+=offsets[i-1];
   cells=new Uint32Array(offsets[offsets.length-1]);
  }
 }
 offsets.copyWithin(1,0,offsets.length-1);offsets[0]=0;

 // Bound consecutive references instead of sorting the triangles. Keep the
 // original ordering for coincident hits and let rooms share the index.
 // A group may straddle cells. Its box always includes all 16 references,
 // but traversal visits only the slice belonging to the current cell. Build
 // the box on first use, so entering the campus has no extra geometry pass.
 const shift=4,batchSize=1<<shift;
 const boxes=new Float32Array(6*Math.ceil(cells.length/batchSize));
 const ready=new Uint8Array(boxes.length/6);
 function prepareBox(block,b){
  const at=block*batchSize;
  let x=Infinity,y=Infinity,z=Infinity,X=-Infinity,Y=-Infinity,Z=-Infinity;
  for(let j=at,end=Math.min(at+batchSize,cells.length);j<end;j++){
   const f=cells[j];
   for(let v=f;v<f+9;v+=3){
    const a=faces[v],q=faces[v+1],c=faces[v+2];
    x=Math.min(x,a); X=Math.max(X,a);
    y=Math.min(y,q); Y=Math.max(Y,q);
    z=Math.min(z,c); Z=Math.max(Z,c);
   }
  }
  boxes[b]=x; boxes[b+1]=X;
  boxes[b+2]=y; boxes[b+3]=Y;
  boxes[b+4]=z; boxes[b+5]=Z;
  ready[block]=1;
 }
 // Keep cuts on the match state: rooms share the same static index, never holes.
 const visited=new Uint32Array(faces.length/9);
 let stamp=0;
 function hit(x,y,z,tx,ty,tz,damage){
  const vx=tx-x,vy=ty-y,vz=tz-z;
  if(!Number.isFinite(vx+vy+vz))return null;
  let entry=0,exit=1,best=Infinity;
  if(vx===0){if(x<x0||x>x1)return null}
  else{
   entry=Math.max(entry,((vx>0?x0:x1)-x)/vx);
   exit=Math.min(exit,((vx>0?x1:x0)-x)/vx);
  }
  if(vz===0){if(z<z0||z>z1)return null}
  else{
   entry=Math.max(entry,((vz>0?z0:z1)-z)/vz);
   exit=Math.min(exit,((vz>0?z1:z0)-z)/vz);
  }
  if(exit<entry)return null;
  const v=faces;
  if(++stamp>=4294967295){visited.fill(0);stamp=1}
  let face=-1,prev=-1;
  // The near face depends on travel direction, its partner is index ^ 1.
  // Expand each slab by 1 cm. The on-disk vertices of a triangle share an
  // origin and span at most 1,311 m. This covers the shared edge tolerance
  // in intersectFace. A parallel ray uses a finite, very large reciprocal
  // to avoid 0 * Infinity at an expanded boundary.
  const sx=+(vx<0),sy=2+(vy<0),sz=4+(vz<0);
  const qx=1/(vx||1e-30),qy=1/(vy||1e-30),qz=1/(vz||1e-30);
  const ex=vx<0?-.01:.01,ey=vy<0?-.01:.01,ez=vz<0?-.01:.01;
  const ax=x+ex,ay=y+ey,az=z+ez,bx=x-ex,by=y-ey,bz=z-ez;
  // Packed vertex heights span <656 m. A centimetre covers the face
  // solver's barycentric tolerance, plus its allowed exit overrun below.
  const pad=.01+Math.abs(vy)*1e-8,lo=Math.min(y,ty)-pad,hi=Math.max(y,ty)+pad;
  // A ground patch is triangular on each side of its diagonal. Check every
  // crossing of integer X, Z and X+Z, then solve the linear height difference.
  const next=(p,v)=>!v?Infinity:v>0?(Math.floor(p+v*entry)+1-p)/v:(Math.ceil(p+v*entry)-1-p)/v;
  let fx=next(x,vx),fz=next(z,vz),fd=next(x+z,vx+vz);
  const dx=1/Math.abs(vx),dz=1/Math.abs(vz),dd=1/Math.abs(vx+vz);
  const gap=t=>y+t*vy-height(x+vx*t,z+vz*t);
  let t=entry,last=gap(entry);
  if(last<-.01)best=t;
  while(t<exit&&t<best){
   let end=Math.min(fx,fz,fd,exit),mid=(t+end)*.5;
   const i=clamp(Math.floor((x+vx*mid-x0)/size),0,cols-1),j=clamp(Math.floor((z+vz*mid-z0)/size),0,rows-1);
   const k=i+j*cols;
   if(k!==prev){
    prev=k;
    for(let at=offsets[k],limit=offsets[k+1];at<limit;){
     const block=at>>>shift,b=6*block,endCell=Math.min((block+1)*batchSize,limit);
     if(!ready[block])prepareBox(block,b);
     if(boxes[b+2]>hi||boxes[b+3]<lo){at=endCell;continue}
     const near=Math.max(entry,(boxes[b+sx]-ax)*qx,(boxes[b+sy]-ay)*qy,(boxes[b+sz]-az)*qz);
     const far=Math.min(exit+1e-8,best,(boxes[b+(sx^1)]-bx)*qx,(boxes[b+(sy^1)]-by)*qy,(boxes[b+(sz^1)]-bz)*qz);
     if(near>far){at=endCell;continue}
     for(;at<endCell;at++){
      const f=cells[at],id=f/9;
      if(visited[id]===stamp)continue;
      visited[id]=stamp;
      if(v[f+1]>hi&&v[f+4]>hi&&v[f+7]>hi||v[f+1]<lo&&v[f+4]<lo&&v[f+7]<lo)continue;
      const q=intersectFace(v,f,x,y,z,vx,vy,vz,entry,exit,best,damage);
      if(q<best){best=q;face=f}
     }
    }
   }
   const diff=gap(end);
   if(diff<=0&&last>0){
    const floor=t+(end-t)*last/(last-diff);
    if(floor<best){best=floor;face=-1}
   }
   if(end>=exit)break;
   if(fx===end)fx+=dx;
   if(fz===end)fz+=dz;
   if(fd===end)fd+=dd;
   last=diff;t=end;
  }
  if(!Number.isFinite(best))return null;
  const result={x:x+vx*best,y:y+vy*best,z:z+vz*best,nx:0,ny:1,nz:0,solid:face>=0};
  if(face>=0){
   const i=face;
   const ax=v[i+3]-v[i],ay=v[i+4]-v[i+1],az=v[i+5]-v[i+2];
   const bx=v[i+6]-v[i],by=v[i+7]-v[i+1],bz=v[i+8]-v[i+2];
   let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
   const k=(nx*vx+ny*vy+nz*vz>0?-1:1)/Math.hypot(nx,ny,nz);
   result.nx=nx*k;result.ny=ny*k;result.nz=nz*k;
  }
  return result;
 }
 return {hit,airRise};
}
