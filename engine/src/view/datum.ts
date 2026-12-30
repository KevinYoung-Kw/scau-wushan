// SPDX-License-Identifier: MIT
// All world assets share the same continuous coordinate transform. Apply it
// AFTER instancing, skinning, local road fitting and the camera transform.
// Quantized source positions, original face IDs, light/shadow lookups and
// displacement animations then keep their local reference frame.
import * as T from 'three'
import {campusDatum as grid} from '../content/campusDatum'

type Program=Parameters<T.Material['onBeforeCompile']>[0]
type Hooks={project:(p:Program,m:T.Material)=>void;expand:(f:T.Frustum,c:T.Camera,s:T.Object3D)=>void}
type Renderer=T.WebGLRenderer&{wushanDatum?:Hooks}
const fields=new WeakMap<T.WebGLRenderer,T.DataTexture>()
const cameras=new WeakSet<T.Camera>()
const mirrors=new WeakMap<T.Camera,number>()
let limits:[number,number]|undefined
export function datumField(renderer:T.WebGLRenderer){return fields.get(renderer)}
export function mirrorDatum(camera:T.Camera,y:number){mirrors.set(camera,y)}
function reference(camera:T.Camera){
  return mirrors.get(camera)??grid.offset(camera.position.x,camera.position.z)
}

// A projected vertex moves only vertically in world space. Expand each
// separating plane by the largest possible offset towards its positive side.
export function expandDatum(f:T.Frustum,c:T.Camera){
  if(!cameras.has(c)&&!mirrors.has(c))return
  if(!limits){
    let lo=Infinity,hi=-Infinity
    for(const y of grid.values){lo=Math.min(lo,y);hi=Math.max(hi,y)}
    limits=[lo,hi]
  }
  const center=reference(c)
  for(const p of f.planes){
    const y=p.normal.y
    p.constant+=Math.max(0,y*((y>0?limits[1]:limits[0])-center))
  }
}

// R32F needs no optional linear filtering extension. Interpolate actual
// grid nodes, including the final row/column, exactly as on the CPU.
export function datumGLSL(){
  return `
uniform highp sampler2D wsDatum;
float wsOffset(vec2 xz){
  ivec2 last=textureSize(wsDatum,0)-ivec2(1);
  vec2 at=clamp((xz-vec2(${grid.x},${grid.z}))/float(${grid.step}),vec2(0.),vec2(last));
  ivec2 p=min(ivec2(at),last-ivec2(1));
  vec2 f=at-vec2(p);
  return mix(mix(texelFetch(wsDatum,p,0).r,texelFetch(wsDatum,p+ivec2(1,0),0).r,f.x),
             mix(texelFetch(wsDatum,p+ivec2(0,1),0).r,texelFetch(wsDatum,p+ivec2(1,1),0).r,f.x),f.y);
}
`
}

// Recover view-space XYZ from clip XYW only. The depth coordinate can
// contain a decal bias, or an oblique water mirror's clipping plane.
// This also respects off-centre projections used by the phone and camera.
export function datumVertex(source:string,rigid=false){
  const main=/\bvoid\s+main\s*\(\s*(?:void\s*)?\)/
  if(!main.test(source))return source
  return source.replace(main,'void wsSourceVertex()')+datumGLSL()+`
uniform vec2 wsDatumEye;
void main(){
  wsSourceVertex();
  if(wsDatumEye.x>0.5 && projectionMatrix[2].w<-.5){
    vec2 xy=(gl_Position.xy+gl_Position.w*projectionMatrix[2].xy-projectionMatrix[3].xy)
              /vec2(projectionMatrix[0].x,projectionMatrix[1].y);
    vec3 rel=vec3(xy,-gl_Position.w)*mat3(viewMatrix);
    vec2 sampleAt=${rigid?'modelMatrix[3].xz':'cameraPosition.xz+rel.xz'};
    gl_Position+=projectionMatrix*viewMatrix[1]*(wsOffset(sampleAt)-wsDatumEye.y);
  }
}
`
}

export function installDatum(renderer:Renderer,scene:T.Scene,camera:T.PerspectiveCamera){
  if(fields.has(renderer))throw Error('Duplicate campus elevation projection')
  const tex=new T.DataTexture(grid.values,grid.cols,grid.rows,T.RedFormat,T.FloatType)
  tex.name='Campus elevation offsets'
  tex.minFilter=tex.magFilter=T.NearestFilter
  tex.generateMipmaps=false;tex.needsUpdate=true
  const field={value:tex},eye={value:new T.Vector2()}
  cameras.add(camera)
  fields.set(renderer,tex)
  renderer.wushanDatum={
    project(p,m){
      // Orthographic shadow passes and full-screen post-processing retain
      // their native matrices. Sky directions have no terrain elevation.
      if(m instanceof T.RawShaderMaterial||m instanceof T.MeshDepthMaterial||m instanceof T.MeshDistanceMaterial||
        m.name==='Campus sky'||!/(?:project_vertex|projectionMatrix)/.test(p.vertexShader))return
      p.vertexShader=datumVertex(p.vertexShader,!!p.uniforms.wakeMap)
      p.uniforms.wsDatum=field
      p.uniforms.wsDatumEye=eye
    },
    expand(f,c,s){
      if(s===scene&&c instanceof T.PerspectiveCamera)expandDatum(f,c)
    }
  }
  const render=renderer.render,dispose=renderer.dispose
  // A mirror or in-phone fitting room may render during an outer pass.
  // Restore the active datum even if a nested pass is interrupted.
  renderer.render=function(s,c){
    const prev=eye.value.x,origin=eye.value.y
    if(s===scene&&c instanceof T.PerspectiveCamera){
      cameras.add(c);eye.value.set(1,reference(c))
    }else eye.value.set(0,0)
    try{return render.call(this,s,c)}
    finally{eye.value.set(prev,origin)}
  }
  renderer.dispose=function(){
    renderer.render=render;renderer.dispose=dispose
    fields.delete(renderer);cameras.delete(camera)
    delete renderer.wushanDatum
    tex.dispose()
    dispose.call(this)
  }
}
