// SPDX-License-Identifier: MIT
// The outer walkway of the two halls has 25 ceiling units in the original
// model. The mostly solid painted door leaves and small existing panes are
// distinct surfaces. Only light the covered passage below those fittings.
const archive='d836ee0058899b3a2c79d7109b8839342442a5c46af11b556b8c315f2c9e10a6';

function fixtures(g){
 const p=g?.attributes?.position,c=g?.attributes?.color;
 if(p?.count!==20610||!c?.normalized||c.count!==p.count)return;
 const lamps=new Map();
 for(let j=0;j<p.count;j++){
  const x=p.getX(j),y=p.getY(j),z=p.getZ(j);
  if(z< -19.76||z> -19.48||x< -60||x> -16||y<.57||y>13.84)continue;
  const r=Math.round(c.getX(j)*255),b=Math.round(c.getZ(j)*255);
  const warm=r===255&&b===138;
  if(!warm&&!(r===214&&b===255))continue;
  const level=Math.round((y-.585)/3.3),east=x> -38;
  const k=Math.round((x+(east?30.70:59.55))/7.07);
  if(k<0||k>2||Math.abs(y-.585-3.3*level)>.028)return;
  const i=4*(2*level+Number(east))+k;
  let a=lamps.get(i);
  if(!a)lamps.set(i,a={x:0,z:0,y:Infinity,n:0,warm});
  if(a.warm!==warm)return;
  a.x+=x;a.z+=z;a.y=Math.min(y,a.y);a.n++
 }
 if(lamps.size!==25)return;
 const data=new Float32Array(40).fill(1000);
 for(const [i,a]of lamps){
  if(a.n!==162||Math.abs(a.z/a.n+19.62)>.025)return;
  data[i]=a.x/a.n;
  data[i-i%4+3]=a.warm?a.y:-a.y
 }
 return data
}

const preamble=/*glsl*/`
uniform mat4 wsGalleryFrame;
uniform vec4 wsSockets[10];
uniform float wsGalleryGain;
`;
const response=/*glsl*/`
 if(wsGalleryGain>.001){
  vec3 rayWS=vViewPosition*mat3(viewMatrix);
  vec3 q=(wsGalleryFrame*vec4(cameraPosition-rayWS,1.)).xyz;
  if(q.z< -17.54&&q.z> -21.06&&q.y> -2.53&&q.y<13.97&&q.x> -62.4&&q.x< -12.6){
   int floorID=clamp(int(floor((q.y+2.49)/3.3)),0,4);
   vec4 sockets=wsSockets[2*floorID+int(q.x> -38.)];
   vec3 dx=sockets.xyz-vec3(q.x);
   float span=abs(dx.x)<abs(dx.y)?dx.x:dx.y;
   if(abs(dx.z)<abs(span))span=dx.z;
   float band=wsGalleryGain*(1.-smoothstep(3.55,5.38,abs(span)));
   if(band>.001){
    vec3 n=mat3(wsGalleryFrame)*(normal*mat3(viewMatrix));
    vec3 l=vec3(span,abs(sockets.w)-q.y,-19.62-q.z);
    float d2=dot(l,l);
    vec3 dir=l*inversesqrt(max(.008,d2));
    float face=max(0.,dot(n,dir));
    float shelter=smoothstep(-20.95,-18.04,q.z);
    float edge=1.-smoothstep(-17.68,-17.54,q.z);
    float direct=band*edge*(.21+.95*face)*smoothstep(-.17,.28,l.y)/(1.+.39*d2);
    vec3 hue=sockets.w>0.?vec3(1.,.728,.404):vec3(.768,.88,1.);
    outgoingLight*=1.-band*edge*shelter*(.62+.17*(1.-smoothstep(.15,1.4,l.y)));
    outgoingLight+=1.68*direct*hue*diffuseColor.rgb;
   }
  }
 }
`;

export function gallery(slot,gain){
 const root=slot.visible?.root;
 if(!root||slot.record.sha256!==archive)return;
 const lamp=root.getObjectByName('hs17-part-9-lamp');
 const data=fixtures(lamp?.geometry);
 if(!data)return;
 lamp.updateWorldMatrix(true,false);
 const uniforms={wsGalleryFrame:{value:lamp.matrixWorld.clone().invert()},wsGalleryGain:gain,wsSockets:{value:data}};
 const copies=new Map(),swaps=[];
 root.traverse(o=>{
  if(!o.isMesh||!/^hs17-part-(4|5|6|7|8|11|12)-/.test(o.name))return;
  const source=o.material;
  if(!source?.isMeshStandardMaterial)return;
  let m=copies.get(source);
  if(!m){
   m=source.clone();
   const code=source.customProgramCacheKey()+'-walkway-1';
   const before=source.onBeforeCompile;
   m.customProgramCacheKey=()=>code;
   m.onBeforeCompile=function(s,r){
    before.call(this,s,r);
    const out='#include <opaque_fragment>';
    if(!s.fragmentShader.includes(out))return;
    Object.assign(s.uniforms,uniforms);
    s.fragmentShader=preamble+s.fragmentShader.replace(out,response+out)
   };
   copies.set(source,m)
  }
  o.material=m;swaps.push([o,source,m])
 });
 function restore(){
  root.removeEventListener('removed',restore);
  for(const [o,source,m]of swaps)if(o.material===m)o.material=source;
  for(const m of copies.values())m.dispose();
  copies.clear();swaps.length=0
 }
 root.addEventListener('removed',restore);
 return restore
}
