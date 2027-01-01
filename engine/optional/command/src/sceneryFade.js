// SPDX-License-Identifier: MIT
import * as T from 'three';
import {fixtureFade16} from './fixtureFade16.js';

// The aerial pass draws first, from the very same lens. Copy its colour only
// in the transition band. Native terrain, walls and trees can then blend at
// the matching pixel without a second scene render or touching combat units.
export function sceneryFade(view,blend,ground,damage){
 const {landscape:land,renderer}=view,owned=new Map();
 const fixtures=fixtureFade16(view);
 // An 8 m or 12.8 m triangulation can bridge a ditch or a hillside
 // switchback. Reserve depth for the real road while both layers draw.
 // This is the perspective depth delta between w and w+reserve. Never
 // move a projected vertex or bias the depth of a native surface.
 const mat=ground.material,vertex=mat?.vertexShader;
 const clip='gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);';
 const shifted=vertex?.includes('point.y-=mix(2.5,.42,high);')&&vertex.includes(clip);
 if(shifted){
  mat.vertexShader=vertex.replace(clip,clip+`
   if(gl_Position.w>0.){
    float q=high*high;
    float reserve=3.6*(1.-q*q);
    gl_Position.z-=projectionMatrix[3][2]*reserve/(gl_Position.w+reserve);
   }`);
  mat.needsUpdate=true
 }
 const plate={value:null},size=new T.Vector2(),gl=renderer.getContext();
 let buffer;
 renderer.domElement.addEventListener('webglcontextrestored',release);
 function release(){
  if(buffer)gl.deleteFramebuffer(buffer);
  buffer=null;plate.value?.dispose();plate.value=null
 }
 ground.onAfterRender=(r,scene,camera)=>{
  if(camera!==view.camera||blend.value<=0||blend.value>=1)return;
  const target=r.getRenderTarget();
  if(target)size.set(target.width,target.height);
  else r.getDrawingBufferSize(size);
  const current=plate.value?.image;
  if(!current||current.width!==size.x||current.height!==size.y){
   release();
   const texture=plate.value=new T.DataTexture(null,size.x,size.y,T.RGBAFormat,target?.texture.type);
   // Allocate storage without an upload. Resolve MSAA directly into it.
   texture.source.dataReady=false;
   if(target)texture.colorSpace=target.texture.colorSpace;
   texture.name='Wushan / aerial transition';
   texture.needsUpdate=true;
   r.initTexture(texture)
  }
  const previous=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
  try{
   if(!buffer){
    buffer=gl.createFramebuffer();
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,buffer);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,
      r.properties.get(plate.value).__webglTexture,0)
   }else gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,buffer);
   gl.blitFramebuffer(0,0,size.x,size.y,0,0,size.x,size.y,gl.COLOR_BUFFER_BIT,gl.NEAREST)
  }finally{gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,previous)}
 };
 // Chain the host's leaf animation and the battle's wall cutouts. A cached
 // program may survive a second visit to the app, so refresh both tables.
 function use(mat){
  if(!mat||owned.has(mat))return;
  const previous=mat.onBeforeCompile,oldKey=mat.customProgramCacheKey;
  const bark=mat===land?.woods?.paint?.bark;
  const transparent=mat.transparent;
  if(bark)mat.transparent=true;
  const post=fixtures.setup(mat);
  const id=oldKey.call(mat)+(bark?'-ws-stem-4':post?'-ws-post-16':'-ws-fade-2');
  const props=renderer.properties?.get(mat);
  function bind(u){if(u){u.wsFar=blend;u.wsPlate=plate;post?.bind(u)}}
  bind(mat.uniforms);bind(props?.uniforms);
  if(props)props.uniformsList=null;
  const key=mat.customProgramCacheKey=()=>id;
  const hook=mat.onBeforeCompile=function(shader,r){
   previous.call(this,shader,r);bind(shader.uniforms);
   post?.patch(shader);
   // Keep the host's cone and native shadows. Only the bark colour pass
   // blends over the opaque background. Avoid screen-door noise on windows
   // and ground, and a hard stump where the cone cuts a trunk.
   if(bark)shader.fragmentShader=shader.fragmentShader.replace(
    'if(visibility(.53)<dither)discard;',`
     float stemCover=smoothstep(.18,.93,visibility(.53));
     if(stemCover<=.004)discard;
     diffuseColor.a*=stemCover;
    `);
   const body=shader.fragmentShader.replace(/void\s+main\s*\(\s*(?:void)?\s*\)\s*\{/,'void wsLocal(){');
   if(body!==shader.fragmentShader)shader.fragmentShader=body+`
    uniform float wsFar;
    uniform sampler2D wsPlate;
    void main(){
     if(wsFar>=1.)discard;
     wsLocal();
     if(wsFar>0.&&wsFar<1.){
      vec3 plate=texelFetch(wsPlate,ivec2(gl_FragCoord.xy),0).rgb;
      gl_FragColor.rgb=mix(gl_FragColor.rgb,plate,wsFar);
     }
    }
   `
  };
  function undo(){
   if(mat.onBeforeCompile===hook)mat.onBeforeCompile=previous;
   if(bark)mat.transparent=transparent;
   post?.restore();
   if(mat.customProgramCacheKey===key)mat.customProgramCacheKey=oldKey;
   for(const table of [mat.uniforms,props?.uniforms]){
    post?.unbind(table);
    if(table?.wsFar===blend)delete table.wsFar;
    if(table?.wsPlate===plate)delete table.wsPlate
   }
   if(props)props.uniformsList=null;
   mat.removeEventListener('dispose',undo);owned.delete(mat);mat.needsUpdate=true
  }
  owned.set(mat,undo);mat.addEventListener('dispose',undo);mat.needsUpdate=true
 }
 // Individual streamed buildings replace native page spans as a group.
 // Enrol them before the site budget links shaders, not on their first
 // visible frame. The cutout hook must precede ours for reverse disposal.
 const attached=new WeakSet(),sites=land?.sites,prepare=sites?.prepare;
 function attach(root){
  if(!root||attached.has(root))return;
  attached.add(root);
  fixtures.register(root);
  root.traverse(o=>{
   if(!o.isMesh)return;
   for(const m of Array.isArray(o.material)?o.material:[o.material]){
    if(m?.isMeshStandardMaterial&&!owned.has(m)){damage.bindSite(m);use(m)}
   }
  })
 }
 function stage(root,...args){
  attach(root);
  return prepare.call(this,root,...args)
 }
 if(prepare)sites.prepare=stage;
 function connect(){
  fixtures.frame();
  for(const slot of land?.models?.slots??[]){
   const root=slot.visible?.root;
   attach(root);fixtures.nearby(root)
  }
  for(const m of land?.paints??[])use(m);
  use(land?.lanes);use(land?.woods?.paint?.canopy);use(land?.woods?.paint?.bark)
 }
 connect();
 return {connect,use,dispose(){
  if(shifted){mat.vertexShader=vertex;mat.needsUpdate=true}
  if(prepare&&sites.prepare===stage)sites.prepare=prepare;
  renderer.domElement.removeEventListener('webglcontextrestored',release);
  for(const undo of owned.values())undo();
  fixtures.dispose();
  release()
 }}
}
