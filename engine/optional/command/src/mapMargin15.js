// SPDX-License-Identifier: MIT
// The surveyed world stops at the edge of the aerial plate. Continue its
// elevation into a muted relief chart. No landmarks or roads are invented,
// and this visual margin is excluded from picking and the movement grid.
import * as T from 'three';

const span=[0,6,18,46,98,184,324,11600];
export function rimGeometry(terrain){
 const {widthSegments:w,heightSegments:h}=terrain.parameters;
 const v=terrain.attributes.position,stride=w+1,edge=[];
 for(let a=0;a<w;a++)edge.push(a);
 for(let a=0;a<h;a++)edge.push(a*stride+w);
 for(let a=w;a>0;a--)edge.push(h*stride+a);
 for(let a=h;a>0;a--)edge.push(a*stride);
 const n=edge.length,xyz=[],coord=[],indices=[];
 for(let k=0;k<span.length;k++){
  const d=span[k],smooth=Math.min(1,d/324);
  const blend=smooth*smooth*(3-2*smooth);
  for(let i=0;i<n;i++){
   const id=edge[i],x=v.getX(id),y=v.getY(id),z=v.getZ(id);
   const height=y+(-32-y)*blend;
   xyz.push(x*(1+d/1600),height,(z+160)*(1+d/992)-160);
   coord.push(d,height);
   if(!k)continue;
   const a=(k-1)*n+i,b=(k-1)*n+(i+1)%n;
   indices.push(a,b,b+n,b+n,a+n,a)
  }
 }
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
 geometry.setAttribute('uv',new T.Float32BufferAttribute(coord,2));
 geometry.setIndex(indices);
 return geometry
}
export function mapMargin(terrain,uniforms){
 const m=new T.ShaderMaterial({uniforms,depthWrite:false,side:T.DoubleSide,
  vertexShader:`
   uniform float high;
   varying vec2 xy,relief;
   void main(){
     vec3 pos=position;
     xy=position.xz;
     relief=uv;
     pos.y-=mix(2.5,.42,high);
     gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
   }`,
  fragmentShader:`
   varying vec2 xy,relief;
   uniform float day,span;
   uniform vec3 haze;
   uniform sampler2D aerial;
   void main(){
     float d=relief.x;
     vec2 qq=xy/200.;
     vec2 grid=abs(fract(qq+.5)-.5)/max(fwidth(qq),vec2(.0001));
     float rule=1.-smoothstep(.22,.88,min(grid.x,grid.y));
     float line=relief.y/4.;
     float band=abs(fract(line+.5)-.5)/max(fwidth(line),.001);
     float contours=(1.-smoothstep(.04,.8,band))*(1.-smoothstep(165.,316.,d));
     vec2 st=clamp((xy+vec2(1600.,1152.))/vec2(3200.,1984.),.002,.998);
     vec3 edge=texture2D(aerial,vec2(st.x,1.-st.y),3.).rgb;
     float paper=clamp(dot(edge,vec3(.24,.66,.1)),.04,.39);
     vec3 tint=mix(vec3(.047,.085,.078),vec3(.06,.089,.083)+paper*vec3(.27,.39,.25),1.-smoothstep(.5,84.,d));
     tint=mix(tint,vec3(.015,.036,.039),smoothstep(18.,340.,d));
     tint+=vec3(.023,.029,.026)*(rule+.55*contours+.6*(1.-smoothstep(0.,4.,d)));
     tint*=mix(vec3(.31,.46,.62),vec3(1.),day);
     tint=mix(tint,haze,.42*(1.-smoothstep(165.,365.,span))*smoothstep(149.,426.,length(cameraPosition.xz-xy)));
     gl_FragColor=vec4(tint,1.);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
   }`
 });
 return new T.Mesh(rimGeometry(terrain),m)
}
