// SPDX-License-Identifier: MIT
import * as T from 'three';

// Fixed slots. The effects pass supplies public flashes only. Changing
// their strength must never re-link all shaders or allocate shadow maps.
export const wsBurst={value:[new T.Vector4(0,0,0,0),new T.Vector4(0,0,0,0)]};
export function clearBursts(){
 for(const light of wsBurst.value)light.w=0
}
export const burstLight=/* glsl */`
uniform vec4 wsBurst[2];
float wsBounce(vec3 p,vec3 normalWS){
 float energy=0.;
 for(int j=0;j<2;j++){
  vec4 flash=wsBurst[j];
  if(flash.w<=0.)continue;
  vec3 ray=flash.xyz-p;
  float rr=dot(ray,ray);
  if(rr>=64.)continue;
  float cut=max(0.,1.-rr*(1./64.));
  float incidence=max(0.,dot(ray,normalWS))*inversesqrt(max(.01,rr));
  energy+=flash.w*cut*cut*incidence/(1.+rr);
 }
 return min(energy,6.);
}
vec3 wsFireLight(vec3 p,vec3 normalWS,vec3 color){
 return color*vec3(1.,.492,.176)*wsBounce(p,normalWS);
}
`
