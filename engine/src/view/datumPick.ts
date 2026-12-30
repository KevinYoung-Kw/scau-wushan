// SPDX-License-Identifier: MIT
import * as T from 'three'
import {campusDatum} from '../content/campusDatum'

export type DatumHit=T.Intersection&{projectedPoint?:number[]}

// Author tools query the actual triangle projected by the vertex shader.
// Use a scratch mesh and borrow only the current draw ranges, primitive
// indices and source attributes. Never edit a live instance or its bounds.
export function datumHits(ray:T.Raycaster,objects:T.Mesh[]):DatumHit[]{
  const hits:DatumHit[]=[],origin=ray.ray.origin,base=campusDatum.offset(origin.x,origin.z)
  const g=new T.BufferGeometry(),matrix=new T.Matrix4(),local=new T.Matrix4()
  const sphere=g.boundingSphere=new T.Sphere(),coarse=new T.Box3(),extent=new T.Box3()
  const v=new T.Vector3(),point=new T.Vector3()
  const proxy=new T.Mesh<T.BufferGeometry,T.Material|T.Material[]>(g,[])
  for(const o of objects){
    const source=o.geometry,pos=source.getAttribute('position')
    const moving=o instanceof T.SkinnedMesh||!!o.morphTargetInfluences?.length
    if(!moving){
      if(source.boundingBox)coarse.copy(source.boundingBox)
      else if(source.boundingSphere)source.boundingSphere.getBoundingBox(coarse)
      else {
        coarse.makeEmpty()
        for(let i=0;i<pos.count;i++)coarse.expandByPoint(v.fromBufferAttribute(pos,i))
      }
    }
    g.setAttribute('position',pos)
    g.index=source.index;g.groups=source.groups;g.drawRange=source.drawRange
    proxy.material=o.material
    const copies=o instanceof T.InstancedMesh?o.count:1
    for(let k=0;k<copies;k++){
      matrix.copy(o.matrixWorld)
      if(o instanceof T.InstancedMesh){o.getMatrixAt(k,local);matrix.multiply(local)}
      if(!moving){
        extent.copy(coarse).applyMatrix4(matrix)
        // Both the eye and vertex offsets lie within +/-5 m.
        extent.min.y-=10;extent.max.y+=10
        if(!ray.ray.intersectsBox(extent)||extent.distanceToPoint(origin)>ray.far)continue
        extent.getBoundingSphere(sphere)
      }else sphere.set(origin,Infinity)
      const flip=matrix.determinant()<0?-1:1
      sphere.center.x*=flip
      proxy.matrixWorld.makeScale(flip,1,1)
      proxy.getVertexPosition=(index,target)=>{
        o.getVertexPosition(index,target).applyMatrix4(matrix)
        target.y+=campusDatum.offset(target.x,target.z)-base
        target.x*=flip
        return target
      }
      const start=hits.length
      proxy.raycast(ray,hits)
      for(let j=start;j<hits.length;j++){
        const hit=hits[j],f=hit.face!,b=hit.barycoord!
        hit.object=o
        if(o instanceof T.InstancedMesh)hit.instanceId=k
        hit.projectedPoint=[hit.point.x,hit.point.y+base,hit.point.z]
        // A long face interpolates three offsets. Subtracting the offset
        // at the hit itself would not recover the authored point.
        point.copy(o.getVertexPosition(f.a,v)).multiplyScalar(b.x)
          .addScaledVector(o.getVertexPosition(f.b,v),b.y)
          .addScaledVector(o.getVertexPosition(f.c,v),b.z)
        hit.point.copy(point.applyMatrix4(matrix))
      }
    }
  }
  return hits.sort((a,b)=>a.distance-b.distance)
}
