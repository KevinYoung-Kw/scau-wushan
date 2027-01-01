// SPDX-License-Identifier: MIT
// Average a complete bay at subpixel scale. These are only the verified
// background walls. The foreground still uses the original campus finish.
export const distantBays=/* glsl */`
   if(tag==1.&&panel.z<0.){
     vec2 size=vec2(.284,.279);
     if(ink.r>.665&&ink.b<.578)size.x+=.061;
     vec2 pixel=fwidth(panel.xy);
     vec2 uv=abs(fract(panel.xy)-vec2(.5,.536));
     vec2 aa=clamp(pixel*.57,vec2(.003),vec2(.34));
     vec2 pane=1.-smoothstep(size-aa,size+aa,uv);
     pane=mix(pane,2.*size,smoothstep(vec2(.32),vec2(.91),pixel));
     float edge=clamp(.5*pixel.y,.012,.45);
     float levels=mod(floor(-panel.z+.5),8.);
     float activeBays=smoothstep(-edge,edge,panel.y)*(1.-smoothstep(levels-edge,levels+edge,panel.y));
     float rim=pow(clamp(1.-abs(dot(n,eye/max(.001,d))),0.,1.),3.);
     vec3 glass=vec3(.067,.108,.143)*(.31+.69*day)+(.015+.096*rim)*haze;
     lit=mix(lit,glass,pane.x*pane.y*activeBays*.84);
   }
`;
