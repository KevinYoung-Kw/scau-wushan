// SPDX-License-Identifier: MIT
// The standalone browser stages detached, static sites on the campus work
// queue. Each yield is a cancellation boundary, before the site can be seen.
import * as T from 'three';

export function* siteBounds(g){
 const p=g.getAttribute('position');
 if(!p||p.count<2048||p.isGLBufferAttribute||g.morphAttributes.position?.length){
  g.computeBoundingBox();g.computeBoundingSphere();return
 }
 const point=new T.Vector3(),box=g.boundingBox??=new T.Box3(),sphere=g.boundingSphere??=new T.Sphere();
 box.makeEmpty();
 for(let i=0;i<p.count;i++){
  if((i&2047)===0)yield;
  box.expandByPoint(point.fromBufferAttribute(p,i))
 }
 box.getCenter(sphere.center);
 let r2=0;
 for(let i=0;i<p.count;i++){
  if((i&2047)===0)yield;
  r2=Math.max(r2,sphere.center.distanceToSquared(point.fromBufferAttribute(p,i)))
 }
 sphere.radius=Math.sqrt(r2)
}

// Preserve Three's face order, per-face attribute rounding and final unit
// vectors. In particular a shared normal is read before any corner is
// written, including repeated indices in a collapsed face.
export function* siteNormals(g){
 const p=g.getAttribute('position'),n=g.getAttribute('normal'),ix=g.index;
 if(!p||p.count<2048||!ix||ix.count%3||!n||n.count!==p.count||
    p.isGLBufferAttribute||n.isGLBufferAttribute||ix.isGLBufferAttribute){
  g.computeVertexNormals();return
 }
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),face=new T.Vector3();
 for(let j=0;j<n.count;j++){
  if((j&2047)===0)yield;
  n.setXYZ(j,0,0,0)
 }
 for(let i=0;i<ix.count;i+=3){
  if((i&1023)===0)yield;
  const x=ix.getX(i),y=ix.getX(i+1),z=ix.getX(i+2);
  a.fromBufferAttribute(p,x);b.fromBufferAttribute(p,y);c.fromBufferAttribute(p,z);
  face.subVectors(c,b).cross(a.sub(b));
  a.fromBufferAttribute(n,x).add(face);
  b.fromBufferAttribute(n,y).add(face);
  c.fromBufferAttribute(n,z).add(face);
  n.setXYZ(x,a.x,a.y,a.z);n.setXYZ(y,b.x,b.y,b.z);n.setXYZ(z,c.x,c.y,c.z)
 }
 for(let j=0;j<n.count;j++){
  if((j&2047)===0)yield;
  a.fromBufferAttribute(n,j).normalize();
  n.setXYZ(j,a.x,a.y,a.z)
 }
 n.needsUpdate=true
}
