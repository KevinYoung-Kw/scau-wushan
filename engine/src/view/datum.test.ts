// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {campusDatum} from '../content/campusDatum'
import {datumField,datumVertex,expandDatum,installDatum} from './datum'
import {mirrorView} from './reflection'

test('perspective terrain transform agrees with a direct world-space lift, including biased depth and asymmetric films',()=>{
  for(const pitch of [-1.54,-.25,.08])for(const shift of [0,-.64,.12]){
    const c=new T.PerspectiveCamera(64,1.8,.065,530)
    c.position.set(-557.3,1.86,301)
    c.rotation.set(pitch,1.15,.03,'YXZ')
    c.filmOffset=shift*c.getFilmWidth()
    c.updateProjectionMatrix();c.updateMatrixWorld()
    const m=c.projectionMatrix.elements,v=c.matrixWorldInverse.elements
    for(const r of [1,15,160]){
      const original=new T.Vector4(r*.17,-.04*r,-r,1).applyMatrix4(c.matrixWorld)
      const clip=original.clone().applyMatrix4(c.matrixWorldInverse).applyMatrix4(c.projectionMatrix)
      const x=(clip.x+clip.w*m[8]-m[12])/m[0],y=(clip.y+clip.w*m[9]-m[13])/m[5]
      const X=c.position.x+x*v[0]+y*v[1]-clip.w*v[2],Z=c.position.z+x*v[8]+y*v[9]-clip.w*v[10]
      assert.ok(Math.hypot(X-original.x,Z-original.z)<1e-8)
      const dy=campusDatum.offset(X,Z)-campusDatum.offset(c.position.x,c.position.z)
      const delta=new T.Vector4(v[4],v[5],v[6],v[7]).applyMatrix4(c.projectionMatrix).multiplyScalar(dy)
      const bias=1e-6
      clip.z+=bias
      clip.add(delta)
      original.y+=dy
      original.applyMatrix4(c.matrixWorldInverse).applyMatrix4(c.projectionMatrix)
      original.z+=bias
      assert.ok(clip.sub(original).length()<1e-8)
    }
  }
})

test('shared grid, camera-relative offsets and offscreen pass state survive interrupted nested renders',()=>{
  const c=new T.PerspectiveCamera(),scene=new T.Scene(),other=new T.Scene()
  c.position.set(180,2,410)
  let retired=0
  const raw={dispose(){retired++},render(s:T.Object3D){
    if(s===other){assert.equal(eye.x,0);throw Error('nested')}
    assert.equal(eye.x,1)
    assert.equal(eye.y,campusDatum.offset(c.position.x,c.position.z))
    assert.throws(()=>renderer.render(other,c),/nested/)
    assert.equal(eye.x,1)
  }}
  const renderer=raw as unknown as Parameters<typeof installDatum>[0]
  installDatum(renderer,scene,c)
  const t=datumField(renderer)!
  assert.equal(t.image.data,campusDatum.values)
  assert.equal(t.image.width,campusDatum.cols)
  assert.equal(t.image.height,campusDatum.rows)
  t.addEventListener('dispose',()=>retired++)
  const shader={vertexShader:T.ShaderLib.standard.vertexShader,uniforms:{}} as Parameters<T.Material['onBeforeCompile']>[0]
  renderer.wushanDatum!.project(shader,new T.MeshStandardMaterial())
  assert.match(shader.vertexShader,/wsSourceVertex/)
  const eye=shader.uniforms.wsDatumEye.value as T.Vector2
  assert.equal(shader.uniforms.wsDatum.value,t)
  renderer.render(scene,c)
  assert.equal(eye.x,0)
  const f=new T.Frustum().setFromProjectionMatrix(c.projectionMatrix),before=f.clone()
  expandDatum(f,c)
  assert.ok(f.planes.every((p,i)=>p.constant>=before.planes[i].constant))
  renderer.dispose()
  assert.equal(datumField(renderer),undefined)
  assert.equal(retired,2)
  const v=datumVertex('void main(void){gl_Position=projectionMatrix*vec4(position,1.);}')
  assert.equal(v.match(/void main\(/g)?.length,1)
  assert.match(v,/texelFetch/)
})

test('a viewer above a differently elevated shoreline preserves reflection UV and the original camera',()=>{
  const c=new T.PerspectiveCamera(70,1.6,.06,220),mirror=new T.PerspectiveCamera()
  c.position.set(7,3,4);c.lookAt(0,0,-5);c.updateMatrixWorld()
  const original=c.matrixWorld.clone(),uv=new T.Matrix4()
  assert.ok(mirrorView(c,mirror,1,uv,new T.Vector3(0,1,0),1.4))
  assert.ok(c.matrixWorld.equals(original))
  assert.ok(Math.abs(mirror.position.y+2.4)<1e-9)
  const point=new T.Vector3(3,1,-8)
  const view=c.clone();view.position.y+=1.4;view.updateMatrixWorld()
  const expected=point.clone().project(view),sample=point.applyMatrix4(uv)
  assert.ok(Math.abs(sample.x-.5+expected.x*.5)<1e-8)
  assert.ok(Math.abs(sample.y-.5-expected.y*.5)<1e-8)
})

import {datumHits} from './datumPick'
test('terrain-aware picks retain original instance, face and unmodified source point',()=>{
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial(),2)
  const center=new T.Vector3(-725,3.15,312)
  mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(22,0,0))
  mesh.setMatrixAt(1,new T.Matrix4().setPosition(center))
  const eye=new T.Vector3(-725,4,358)
  const target=center.clone();target.y+=campusDatum.offset(center.x,center.z)-campusDatum.offset(eye.x,eye.z)
  const hits=datumHits(new T.Raycaster(eye,target.sub(eye).normalize()),[mesh])
  assert.ok(hits.length>=1)
  assert.equal(hits[0].object,mesh);assert.equal(hits[0].instanceId,1)
  assert.ok(hits[0].faceIndex===0||hits[0].faceIndex===1)
  assert.ok(Math.abs(hits[0].point.y-center.y)<1e-5)
  assert.ok(Math.abs(hits[0].projectedPoint![1]-center.y-campusDatum.offset(center.x,center.z))<.01)
  assert.equal(mesh.boundingSphere,null);assert.equal(mesh.geometry.boundingSphere,null)
  assert.equal(mesh.geometry.boundingBox,null)
})
