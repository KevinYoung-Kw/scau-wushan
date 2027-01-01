// SPDX-License-Identifier: MIT
// The campus engine renders HDR light, contact occlusion, MSAA and atmospheric
// scattering into a shared target. Grade in the same final pass, avoiding a
// second full-resolution buffer. Low-end WebGL retains its native direct path.
import * as T from 'three';
import {clamp} from './sim.js';
// Screen targets have one level and equal min/mag filters. Request that
// level explicitly inside fragment loops, even on divergent wet surfaces.
function screenTap(source,pass,key,uv,filter){
 const t=pass.uniforms?.[key]?.value;
 if(t?.generateMipmaps!==false||t.minFilter!==filter||t.magFilter!==filter)return source;
 return source.replace('texture2D('+key+','+uv+')','textureLod('+key+','+uv+',0.)')
}
export function photographic(view){
 const material=view.finish?.finish?.material;
 const contact=view.finish?.occlusion?.material,raw=contact?.fragmentShader;
 let patched;
 if(raw){
  patched=screenTap(raw,contact,'sceneDepth','uv',T.NearestFilter);
  patched=screenTap(patched,contact,'sceneColor','uv',T.LinearFilter);
  if(patched!==raw){contact.fragmentShader=patched;contact.needsUpdate=true}
 }
 const {renderer,sky}=view;
 const point={shader:material?.fragmentShader,land:view.landscape?.update,range:view.landscape?.range?.[0],
   sky:sky.update,scale:view.scale,detail:view.detail,exposure:renderer.toneMappingExposure,globe:sky.globe?.scale.clone()};
 if(material){
  const screen=screenTap(point.shader,material,'rayLight','base+pos*rayStep',T.NearestFilter);
  material.fragmentShader=screen.replace('#include <colorspace_fragment>',`
   float intensity=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
   vec3 c=mix(vec3(intensity),gl_FragColor.rgb,0.817);
   float fade=smoothstep(.012,.52,intensity);
   c=mix(c*(vec3(.913,1.015,1.086))+vec3(.003,.005,.007),c*vec3(1.041,1.017,.978),fade);
   float green=max(c.g-max(c.r,c.b),0.);
   c+=vec3(.15,-.11,.05)*green;
   c=clamp(c*(1.+.052*fade)-.0035,0.,1.);
   gl_FragColor.rgb=c;
   #include <colorspace_fragment>
  `);
  material.needsUpdate=true;
 }
 // At command altitude, the camera-to-ground offset alone used to turn
 // the entire play area into the distant horizon. Move the fade to the
 // perimeter of the loaded campus while leaving street-level fog intact.
 const land=view.landscape;
 const releaseCanopy=canopyGround(view);
 if(land?.colors?.veil){
  const terrainFrame=land.update.bind(land),baseRange=land.range[0];
  // go()/glide() ask for a synchronous plan at the destination floor.
  // The preceding camera can still be kilometres overhead. Its expanded
  // slant range only belongs to eye-space draws, never to a ground plan.
  const prepare=land.prepareArrival,own=Object.hasOwn(land,'prepareArrival');
  if(typeof prepare==='function'){
   const ground=land.prepareArrival=function(...args){
    const range=land.range[0];
    if(args.length!==1||!view.commandFocus||range<=baseRange)return prepare.apply(this,args);
    land.range[0]=baseRange;
    try{return prepare.apply(this,args)}
    finally{land.range[0]=range}
   };
   point.restoreArrival=()=>{
    if(land.prepareArrival!==ground)return;
    if(own)land.prepareArrival=prepare;else delete land.prepareArrival
   }
  }
  land.update=(eye,...args)=>{
   // Preserve the horizontal streaming radius as the camera rises.
   land.range[0]=Math.hypot(baseRange,Math.max(0,eye.position.y-10));
   const result=terrainFrame(eye,...args);
   const w=clamp((eye.position.y-65)/100,0,1);
   if(w){
    const v=land.colors.veil.value;
    v.set(v.x*(1-w)+.00057*w,v.y*(1-w)+.0005*w,v.z*(1-w)+.0044*w,v.w*(1-w)+w/410)
   }
   return result
  }
 }
 const update=sky.update.bind(sky),focus=new T.Vector3(),cool=new T.Color(0x9eacb5);
 // Move and widen one existing light grid. Keep it stable when aiming or
 // walking, and release the host's projection when leaving the exercise.
 const lens=sky.sun?.shadow?.camera,originalZoom=lens?.zoom;
 let span=0;
 function setLightSpan(zoom){
  if(lens&&originalZoom>0&&lens.zoom!==zoom){
   lens.zoom=zoom;
   lens.updateProjectionMatrix()
  }
 }
 // At street level the native grid is centred on the camera. Move it
 // toward the subject before a low, long lens can outrun its footprint.
 sky.update=(t,h,eye,...rest)=>{
  update(t,h,eye,...rest);
  const high=clamp((eye.y-32)/65,0,1);
  // Keep the sky dome beyond the ground even in the screen corners.
  sky.globe?.scale.setScalar(1+.4*high);
  sky.fog.density=Math.min(sky.fog.density,.0022-.00155*high);
  sky.outdoorFog=Math.min(sky.outdoorFog,.0026-.00146*high);
  sky.sky.intensity*=1.124;
  sky.sky.groundColor.lerp(cool,.42);
  sky.fill.intensity+=.19;
  if(view.commandFocus&&sky.shadowGrid){
   const [x,y,z]=view.commandFocus;
   const up=clamp((span-13)/54,0,1);
   const w=up*up*(3-2*up);
   const wide=view.detail&&!view.software&&!view.compact;
   setLightSpan(wide?originalZoom/(1+1.09*w):originalZoom);
   const pivot=clamp((span-11)/42,0,1);
   const blend=wide?pivot*pivot*(3-2*pivot):high;
   if(blend>0){
    focus.set(x,y,z).lerp(eye,1-blend);
    sky.shadowGrid.follow(sky.sun,focus,sky.light)
   }
  }
 };
 renderer.toneMappingExposure=1.13;
 let last='',budget=0,count=0,frames=0,energy=1,wait=0,scale=-1;
 function configure(mode){
  const q=mode==='high'?1.24:mode==='low'?.71:energy;
  const s=view.software?Math.min(q,mode==='high'?1:.7):q;
  if(s!==scale){scale=s;view.scale=s;view.resize()}
  view.detail=mode!=='low';
 }
 const draw=(game,dt)=>{
   if(game.quality!==last){
    last=game.quality;energy=1;wait=2;count=budget=0;configure(last);
   }
   frames++;
   if(last!=='auto'||game.big||document.hidden||frames<65)return;
   if(wait>0){wait-=dt;return}
   budget+=dt;count++;
   if(budget<1.65)return;
   const ms=budget*1000/count;
   const prev=energy;
   if(ms>24)energy=clamp(Math.round((energy-.1)*10)/10,.7,1);
   else if(ms<16.9)energy=clamp(Math.round((energy+.1)*10)/10,.7,1);
   if(prev!==energy){configure(last);wait=2.4}
   budget=count=0
 };

 draw.subject=d=>{span=d};
 draw.dispose=()=>{
  releaseCanopy?.();setLightSpan(originalZoom);
  point.restoreArrival?.();
  if(patched!==raw&&contact.fragmentShader===patched){contact.fragmentShader=raw;contact.needsUpdate=true}
  if(material){material.fragmentShader=point.shader;material.needsUpdate=true}
  if(land){land.update=point.land;if(land.range)land.range[0]=point.range}
  sky.update=point.sky;
  if(point.globe)sky.globe.scale.copy(point.globe);
  renderer.toneMappingExposure=point.exposure;view.scale=point.scale;view.detail=point.detail;view.resize()
 };
 return draw
}

// A high director shot travels over unrelated sites for a few seconds.
// Keep the last local set through the overview. During descent let the
// native stream choose its normal bounded set around the moving subject.
// This only replaces the focus point, not the camera passed to site.frame.
export function shotDistrict(stream){
 let focus,own,aim;
 function follow(x,z){
  if(aim===true)return;
  return focus.call(this,aim.x,aim.z)
 }
 return function stage(point){
  if(!point){
   if(focus&&stream.focus===follow){
    if(own)stream.focus=focus;else delete stream.focus
   }
   focus=aim=null;
   return
  }
  if(point!==true&&(!Number.isFinite(point.x)||!Number.isFinite(point.z)))return stage();
  if(!focus){
   if(typeof stream?.focus!=='function')return;
   own=Object.hasOwn(stream,'focus');focus=stream.focus;stream.focus=follow
  }
  aim=point
 }
}

// The campus encodes the vertical offset of roots in one byte at 25 cm
// intervals. With an aerial lens the camera may be tens of metres above
// them. Keep horizontal locality, but centre this field on the ground.
// Leave the real eye intact for stream priority, billboards and fog.
export function canopyGround(view){
 const shade=view.landscape?.woods?.shade;
 if(typeof shade?.update!=='function')return;
 const base=shade.update,own=Object.hasOwn(shade,'update'),point=new T.Vector3();
 const sample=shade.update=function(eye,...args){
  const height=view.commandFocus?.[1];
  const at=Number.isFinite(height)?point.set(eye.x,height,eye.z):eye;
  return base.call(this,at,...args)
 };
 return ()=>{
  if(shade.update!==sample)return;
  if(own)shade.update=base;else delete shade.update
 }
}
