// This worker only drives the map mask. Authoritative movement, detection and
// fire stay in the shared simulation on both the host and the game client.
import {BufferAttribute,BufferGeometry,DoubleSide,Ray} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {unpackContact} from './contactData.js'
import {traceFans} from './fog.js'

// Read the height field and packed collision mesh from the same atlas as physical.js.
// Do not construct another navigation grid or retain the incoming buffer.
export function buildSight(bytes){
 const {x0,z0,x1,z1,w,h,H,faces}=unpackContact(bytes);
 // H is a view over the entire packed contact buffer. Retain just its own
 // samples and share the unpacked Float32 positions with the BVH geometry.
 return sightIndex(x0,z0,x1,z1,w,h,H.slice(),faces)
}
function sightIndex(x0,z0,x1,z1,w,h,H,faces){
 const geometry=new BufferGeometry();
 geometry.setAttribute('position',new BufferAttribute(faces,3));
 const tree=new MeshBVH(geometry,{indirect:true}),ray=new Ray();
 function height(x,z){
  const a=Math.min(w-1,Math.max(0,x-x0)),b=Math.min(h-1,Math.max(0,z-z0));
  const i=Math.min(w-2,Math.floor(a)),j=Math.min(h-2,Math.floor(b));
  const k=i+j*w,y=H[k],u=a-i,v=b-j;
  return (y+(H[k+1]-y)*u+(H[k+w]-y)*v+Math.max(0,u+v-1)*(y+H[k+w+1]-H[k+1]-H[k+w]))*.01
 }
 function hit(x,y,z,tx,ty,tz,damage){
  const vx=tx-x,vy=ty-y,vz=tz-z,len=Math.hypot(vx,vy,vz);
  if(!len||!Number.isFinite(len))return null;
  let entry=0,exit=1,best=Infinity;
  for(const [p,v,a,b] of [[x,vx,x0,x1],[z,vz,z0,z1]]){
   if(!v){if(p<a||p>b)return null;continue}
   entry=Math.max(entry,((v>0?a:b)-p)/v);exit=Math.min(exit,((v>0?b:a)-p)/v)
  }
  if(exit<entry)return null;
  ray.origin.set(x,y,z);ray.direction.set(vx/len,vy/len,vz/len);
  // Skip only contacts inside the actual broken patch, then resume the ray.
  // The next wall or the ground can still be the first surviving obstruction.
  let near=Math.max(1e-6+1e-14,entry)*len,far=(exit+1e-8)*len;
  while(near<=far){
   const q=tree.raycastFirst(ray,DoubleSide,near,far);
   if(!q)break;
   const p=q.point;
   if(damage?.some(d=>!d.hp&&(p.x-d.x)**2+(p.y-d.y)**2+(p.z-d.z)**2<d.r*d.r)){
    near=Math.max(near,q.distance)+1e-6;continue
   }
   best=q.distance/len;break
  }
  // The terrain consists of two linear triangles per square. Step across every
  // x, z and diagonal boundary, exactly as the server does in physical.js.
  const next=(p,v)=>!v?Infinity:v>0?(Math.floor(p+v*entry)+1-p)/v:(Math.ceil(p+v*entry)-1-p)/v;
  let fx=next(x,vx),fz=next(z,vz),fd=next(x+z,vx+vz);
  const gap=t=>y+t*vy-height(x+vx*t,z+vz*t);
  let t=entry,last=gap(entry);
  if(last<-.01)best=t;
  while(t<exit&&t<best){
   const end=Math.min(fx,fz,fd,exit),diff=gap(end);
   if(diff<=0&&last>0)best=Math.min(best,t+(end-t)*last/(last-diff));
   if(end>=exit)break;
   if(fx===end)fx+=1/Math.abs(vx);
   if(fz===end)fz+=1/Math.abs(vz);
   if(fd===end)fd+=1/Math.abs(vx+vz);
   last=diff;t=end
  }
  return Number.isFinite(best)?{x:x+vx*best,z:z+vz*best}:null
 }
 return {height,hit}
}
let index;
if(typeof self!=='undefined')self.onmessage=({data})=>{
 const start=performance.now();
 try{
  if(data.type==='init'){
   index=buildSight(data.bytes);
   self.postMessage({type:'ready',buildMs:performance.now()-start});
  }else if(data.type==='scan'&&index){
   const {id,points,cuts,count}=data;
   const coords=traceFans(index,points,cuts,count);
   self.postMessage({type:'fans',id,coords,queryMs:performance.now()-start},[coords.buffer])
  }
 }catch(err){
  self.postMessage({type:'error',message:err.message||'Worker error'})
 }
};
