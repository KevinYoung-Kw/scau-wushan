// Aerial LOD for the original Wushan world. Ground follows the contact grid,
// roofs use the original overflight colour projection and measured silhouette.
// Never replaces or alters collision, native geometry or camera controls.
import * as T from 'three';
import {campusLOD,profileRGB} from './campusLODData.js';

const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
const step=(n,a,b)=>{const t=clamp((n-a)/(b-a),0,1);return t*t*(3-2*t)};
const W=1600,H=992;
const common=`
 varying vec3 point;
 varying vec3 norm;
 varying float wall;
 varying vec2 profile;
 uniform sampler2D facadeInk;
 uniform vec3 sun;
 uniform float high,day,cloud;
 uniform sampler2D aerial,shade;
`;
const vertexShader=common+`
 uniform vec3 focus;
 uniform float cut;
 attribute float height;
 void main(){
   point=position;
   norm=normal;
   wall=height;
   profile=uv;
   #ifdef CAMPUS_BLOCKS
     // Yield to the original street-scale meshes while streaming is active.
     float ring=length(position.xz-focus.xz);
     point.y-=max(height,0.)*(1.-smoothstep(cut,cut+52.,ring))*(1.-high);
   #else
     point.y-=mix(2.5,.42,high);
   #endif
   gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
 }`;
const fragmentShader=common+`
 uniform float span;
 uniform vec3 haze;
 uniform float flying;
 void main(){
   vec2 st=(point.xz+vec2(1600.,1152.))/vec2(3200.,1984.);
   vec3 c=texture2D(aerial,vec2(st.x,1.-st.y)).rgb;
   vec3 n=normalize(norm);
   float projection=dot(n,sun);
   float shadow=texture2D(shade,st).r;
   float direct=(1.-.72*cloud)*day;
   #ifdef CAMPUS_BLOCKS
     if(norm.y<.5){
       if(!gl_FrontFacing)projection=-projection;
       float uplight=mix(.73,1.,smoothstep(0.,9.,wall));
       vec3 facade=texture2D(facadeInk,profile).rgb;
       facade=mix(facade,c,.079)+vec3(.017,.018,.019);
       c=facade*uplight*(.67+.78*max(0.,projection)*direct);
     }else{
       c=c*(1.04+direct*.17)+vec3(.018,.015,.009);
     }
   #else
     c*=1.-.49*shadow*direct;
     c*=1.+clamp((projection-sun.y)*1.54,-.32,.29)*direct;
   #endif
   c*=mix(vec3(.24,.34,.49),vec3(1.02,1.007,.982),day);
   float air=(1.-smoothstep(165.,370.,span))*smoothstep(172.,485.,length(cameraPosition-point));
   float horizon=flying*smoothstep(215.,670.,length(cameraPosition-point));
   c=mix(c,haze,max(horizon*.97,air*.17));
   gl_FragColor=vec4(c,1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
 }`;

// Project the coarse triangles toward the ground on the CPU, once per change
// of sun angle. A single-channel, filtered mask also preserves enclosed courts.
function shadowSheet(points,indices){
 const pixels=new Uint8Array(W*H);
 const map=new T.DataTexture(pixels,W,H,T.RedFormat);
 map.minFilter=map.magFilter=T.LinearFilter;
 const prev=new T.Vector3(0,-2,0),screen=new Float32Array(points.length/3*2);
 function draw(sun){
   if(prev.distanceToSquared(sun)<.0016)return;
   prev.copy(sun);pixels.fill(0);
   const sx=sun.x/Math.max(.28,sun.y),sz=sun.z/Math.max(.28,sun.y);
   for(let j=0,i=0;j<points.length;j+=3){
     const h=points[j+1];
     screen[i++]=(points[j]-sx*h+1600)*.5;
     screen[i++]=(points[j+2]-sz*h+1152)*.5;
   }
   for(let t=0;t<indices.length;t+=3){
     const a=2*indices[t],b=2*indices[t+1],c=2*indices[t+2];
     const x=screen[a],y=screen[a+1],u=screen[b],v=screen[b+1],q=screen[c],r=screen[c+1];
     const lo=Math.max(0,Math.ceil(Math.min(y,v,r)-.5)),hi=Math.min(H,Math.ceil(Math.max(y,v,r)-.5));
     for(let row=lo;row<hi;row++){
       const z=row+.5;
       const xy=(z<y)!==(z<v),uv=(z<v)!==(z<r);
       const p=xy?x+(u-x)*(z-y)/(v-y):q+(x-q)*(z-r)/(y-r);
       const s=uv?u+(q-u)*(z-v)/(r-v):q+(x-q)*(z-r)/(y-r);
       const left=Math.max(0,Math.ceil(Math.min(p,s)-.5)),right=Math.min(W,Math.ceil(Math.max(p,s)-.5));
       if(right>left)pixels.fill(255,row*W+left,row*W+right)
     }
   }
   map.needsUpdate=true
 }
 return {map,draw}
}
function buildings(P){
 const a=campusLOD,verts=[],normal=[],heights=[],profiles=[],indices=[],shadow=[];
 function vertex(x,y,z,nx,ny,nz,base){
   verts.push(x,y,z);normal.push(nx,ny,nz);heights.push(y-base);
   shadow.push(x,Math.max(0,y-base-3),z);
   profiles.push((.5+31*(y-base-3)/floorSpan)/32,(count-.5)/records)
 }
 const pixels=atob(profileRGB),records=pixels.length/(32*3);
 const rgba=new Uint8Array(pixels.length/3*4);
 for(let i=0,j=0;i<pixels.length;){
   rgba[j++]=pixels.charCodeAt(i++);rgba[j++]=pixels.charCodeAt(i++);rgba[j++]=pixels.charCodeAt(i++);rgba[j++]=255
 }
 const facadeInk=new T.DataTexture(rgba,32,records);
 facadeInk.colorSpace=T.SRGBColorSpace;facadeInk.minFilter=facadeInk.magFilter=T.LinearFilter;facadeInk.needsUpdate=true;
 let k=0,count=0,floorSpan=0;
 while(k<a.length){
   const y=a[k++]/10,base=a[k++]/10,n=a[k++],faces=a[k++],rings=a.slice(k,k+n);
   k+=n;count++;floorSpan=Math.max(1,y-base);
   const start=verts.length/3;
   const first=k;
   for(const size of rings)for(let i=0;i<size;i++)vertex(a[k++]/10,y,a[k++]/10,0,1,0,base-3);
   for(let j=0;j<faces;j++)indices.push(start+a[k++],start+a[k++],start+a[k++]);
   let q=first;
   for(const size of rings){
     for(let i=0;i<size;i++){
       const r=q+2*i,t=q+2*((i+1)%size);
       const x=a[r]/10,z=a[r+1]/10,u=a[t]/10,v=a[t+1]/10;
       const d=Math.hypot(u-x,v-z);if(d<.01)continue;
       const nx=(z-v)/d,nz=(u-x)/d;
       const bottom=Math.min(P.height(x,z),P.height(u,v),base)-3;
       const b=verts.length/3;
       vertex(x,bottom,z,nx,0,nz,base-3);
       vertex(u,bottom,v,nx,0,nz,base-3);
       vertex(x,y,z,nx,0,nz,base-3);
       vertex(u,y,v,nx,0,nz,base-3);
       indices.push(b,b+1,b+2,b+2,b+1,b+3)
     }
     q+=2*size
   }
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(verts,3));
 g.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
 g.setAttribute('uv',new T.Float32BufferAttribute(profiles,2));
 g.setAttribute('height',new T.Float32BufferAttribute(heights,1));
 g.setIndex(indices);
 return {g,count,facadeInk,shadows:shadowSheet(shadow,indices)}
}
function relief(P,coarse){
 const g=new T.PlaneGeometry(3200,1984,coarse?250:400,coarse?155:248);
 g.rotateX(-Math.PI/2);g.translate(0,0,-160);
 const a=g.attributes.position;
 for(let i=0;i<a.count;i++)a.setY(i,P.height(a.getX(i),a.getZ(i)));
 g.computeVertexNormals();return g
}

// The atlas has a fixed extent. Space beyond that rectangle is clearly marked
// as off-map, instead of extending the last strip of real roads indefinitely.
function margin(){
 const m=new T.ShaderMaterial({toneMapped:false,depthWrite:false,
  vertexShader:`varying vec2 xy;void main(){xy=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`
   varying vec2 xy;
   void main(){
     vec2 grid=abs(fract(xy/128.+.5)-.5)/max(fwidth(xy/128.),vec2(.0001));
     float rule=1.-smoothstep(.25,.8,min(grid.x,grid.y));
     vec2 q=abs(xy-vec2(0.,-160.))-vec2(1600.,992.);
     float edge=length(max(q,vec2(0.)));
     vec3 c=vec3(.007,.017,.025)+vec3(.007,.016,.019)*rule;
     c*=.44+.56*smoothstep(0.,92.,edge);
     gl_FragColor=vec4(c,1.);
     #include <colorspace_fragment>
   }`});
 const g=new T.PlaneGeometry(24000,24000);
 g.rotateX(-Math.PI/2);g.translate(0,-38,-160);
 return new T.Mesh(g,m)
}

export function campusTerrain(view,P,image){
 const {scene,sky,camera,landscape:land}=view;
 const buildingsLOD=buildings(P),terrain=relief(P,view.compact||view.software);
 const {shadows}=buildingsLOD,sun=new T.Vector3(.45,.81,-.3).normalize();
 const uniforms={
   sun:{value:sun},day:{value:1},cloud:{value:0},high:{value:0},span:{value:0},
   aerial:{value:image},facadeInk:{value:buildingsLOD.facadeInk},shade:{value:shadows.map},haze:{value:sky.fog.color},flying:{value:0},
   focus:{value:new T.Vector3()},cut:{value:170}
 };
 const layer=(g,block)=>new T.Mesh(g,new T.ShaderMaterial({
   uniforms,vertexShader,fragmentShader,defines:block?{CAMPUS_BLOCKS:1}:{},side:T.DoubleSide
 }));
 const ground=layer(terrain,false),blocks=layer(buildingsLOD.g,true),edge=margin();
 const items=[ground,blocks,edge];
 for(const [i,o] of items.entries()){
   o.name=['Wushan / campus relief','Wushan / aerial buildings','Wushan / extent'][i];
   o.visible=false;o.renderOrder=i===2?1000:16;
   scene.add(o)
 }
 const before={far:camera.far,near:camera.near,sky:sky.update,land:land?.update};
 let enabled=false,span=0,remote=false;
 const stats={polygons:buildingsLOD.count,triangles:(terrain.index.count+buildingsLOD.g.index.count)/3,remote:false,visible:false};
 // After native camera setup and the photographic grade, extend the dome,
 // relax distance fog and preserve depth precision on the long aerial lens.
 sky.update=function(...args){
   const value=before.sky.apply(this,args);
   if(enabled){
     const normal=1+.4*clamp((camera.position.y-32)/65,0,1);
     sky.globe?.scale.setScalar(Math.max(normal,camera.far*.975/284));
     const fade=step(span,105,225);
     sky.fog.density*=1-fade*.973;
     sky.outdoorFog*=1-fade*.973;
     sun.copy(sky.sun.position).sub(sky.sun.target.position).normalize();
     uniforms.day.value=clamp(sky.day??1,0,1);uniforms.cloud.value=clamp(sky.overcast??0,0,1);
     shadows.draw(sun);
     camera.near=Math.max(.055,span*.017*fade);
     camera.updateProjectionMatrix()
   }
   return value
 };
 if(before.land)land.update=function(eye,v,time,indoors){
   // The native stream accepts an off-stage hint. This stops all-campus
   // requests from the long lens and re-plans on return to a street view.
   const result=before.land.call(this,eye,v,time,indoors||remote);
   if(enabled&&!remote&&land.colors?.veil){
     const a=land.colors.veil.value,f=step(span,94,202);
     a.x*=1-f*.79;a.y*=1-f*.77;a.z*=1-f*.93
   }
   return result
 };
 function update(active,rig,plane){
   const {x,z}=rig,d=plane?Math.max(rig.d,158+plane.y*.18):rig.d;
   const was=enabled;
   span=d;enabled=active&&d>82;
   if(enabled||was){
     if(!enabled)camera.near=before.near;
     const far=enabled?Math.max(before.far,Math.min(10000,430+3.2*(d-82))):before.far;
     if(far!==camera.far){camera.far=far;camera.updateProjectionMatrix()}
   }
   const visible=enabled&&!!image.image;
   remote=visible&&span>=272;
   ground.visible=blocks.visible=visible;edge.visible=visible&&span>136&&!plane;
   uniforms.flying.value=plane?1:0;
   stats.visible=visible;stats.remote=remote;
   if(!visible)return;
   uniforms.span.value=span;uniforms.focus.value.set(x,0,z);
   uniforms.high.value=step(d,184,271);
   uniforms.cut.value=(view.software||view.compact?187:235)*(1-step(d,174,261))
 }
 function dispose(){
   for(const o of items){o.removeFromParent();o.material.dispose();o.geometry.dispose()}
   buildingsLOD.facadeInk.dispose();shadows.map.dispose();sky.update=before.sky;
   if(before.land)land.update=before.land;
   camera.far=before.far;camera.near=before.near;camera.updateProjectionMatrix()
 }
 return {update,dispose,stats}
}
