// SPDX-License-Identifier: MIT
// Detail coordinates are independent of the metre-scale camouflage. One normal
// atlas and one four-channel surface atlas are shared by both sides and all hulls.
import * as T from 'three';
import {wsBurst,burstLight} from './fieldRadiance.js';

export const useArmorPBR=new URLSearchParams(globalThis.location?.search || '').get('pbr')!=='0';
const width=512,pad=12;
const panels=[
 // origin, extent, fasteners
 [0,0,256,256,true], [256,0,256,256,false],
 [0,256,384,128,true], [0,384,384,128,false]
];
// Base finish of each 64px island. Small fittings use the flat corner.
const finish=[
 [186,18],  // painted steel
 [226,0],   // rubber
 [97,206],  // machined wheel hubs, towing eyes
 [128,145], // darkened hardware
 [42,9],    // optics / glass
 [238,0],   // canvas
 [150,8],   // identification paint
 [96,15]    // lamp lenses
];
let shared;
const materials=new Map();
const sat=x=>Math.min(1,Math.max(0,x));
const ridge=(d,w)=>sat(1-Math.abs(d)/w);
const radius=27;
// Reuse the old swatch area. Slots describe the steel wheel dish, sidewall,
// links, vented wheel dish, lenses, packs, unit paint and rubber flaps.
function fittings(height,surface,normal){
 for(let k=0;k<8;k++){
   const ox=384+64*(k%2),oy=256+64*(k>>1);
   for(let j=0;j<64;j++)for(let i=0;i<64;i++){
     const x=i-31.5,y=j-31.5,a=radius-Math.abs(x),b=radius-Math.abs(y);
     const edge=Math.min(a,b);
     const at=(ox+i)+(oy+j)*width,t=at*4;
     let h=0,oc=0,wear=0,rough=finish[k][0],metal=finish[k][1];
     if(i>3||j>3){
       if(k===0||k===3){
         // The concave lip catches grime just inside the turned rim.
         const rim=radius-Math.sqrt(x*x+y*y);
         const lip=ridge(rim-2,2.2),groove=ridge(rim-5,1.65),bead=ridge(rim-8,2.5);
         h=1.19*lip-.7*groove+.47*bead-.72*sat((rim-7)*.24);
         oc=.44*groove+.18*sat((rim-12)/3);
         wear=.16*lip+.054*bead;
         rough+=35*groove-59*lip;metal+=83*lip;
         if(k===3){
           // Eight pressed recesses replace the small dark cylinders.
           const hi=Math.max(Math.abs(x),Math.abs(y)),lo=Math.min(Math.abs(x),Math.abs(y));
           const u=hi-lo>lo*1.4142?hi:(hi+lo)*.7071,v=hi-lo>lo*1.4142?lo:(hi-lo)*.7071;
           const d=Math.sqrt((u-20.6)**2+v*v),socket=sat(3.8-d),edge=ridge(d-3.94,1.04);
           h=h*.67-1.44*socket+.43*edge;
           oc=oc*.54+.72*socket;wear=wear*(1-socket)+.104*edge;
           rough=179+35*socket-55*edge-41*lip;metal=20+151*socket+66*lip+56*edge;
         }
       }else if(k===1){
         const rim=radius-Math.sqrt(x*x+y*y);
         const rib=ridge(rim-3.3,1.2)+ridge(rim-8.3,1.3);
         const scuff=ridge(rim-1.4,2.1);
         h=.98*sat(rim*.34)+.34*rib-.21*ridge(rim-5.3,1.2);
         wear=.081*scuff+.031*rib;rough-=51*scuff;
         oc=.29*ridge(rim-6.4,1.9);
       }else if(k===2){
         // Two sliding contact strips leave dull oxide between the bright lands.
         const land=ridge(b-7,5),polish=ridge(edge-1,2.8),recess=ridge(a-7,2);
         const bush=ridge(a-13,2.55),rim=ridge(b-2,2.6);
         h=.39*Math.min(3,edge)+.77*land-.57*recess+.39*bush;
         wear=.41*polish+.23*land+.09*rim;oc=.43*recess+.15*sat(1-edge*.4);
         rough=158-59*land-36*polish-23*bush;metal=Math.min(218,99+86*land+65*polish);
       }else if(k===4){
         const seal=sat(1-edge*.36),sky=ridge(y-1+.28*x,12);
         h=.16*Math.min(3,edge)-.0015*(x*x+y*y);
         oc=.51*seal;rough+=80*seal-19*sky;wear=.044*sky;
       }else if(k===5){
         const hem=ridge(edge-2.6,1.8),fold=sat(1-a/14)*Math.cos(.43*y+.15*x);
         h=.44*hem+.61*fold;oc=.22*ridge(edge-4.2,1.5)+.19*sat(-fold);
         wear=.095*hem;rough-=18*hem;
       }else if(k===6){
         // Thin overspray and worn corners let the undercoat read through.
         const chip=sat(.56+.42*Math.sin(.91*x+.28*y)+.37*Math.cos(1.18*y-.47*x));
         const rub=sat(1-edge*.51)*chip,scuff=ridge(y+.14*x-12,.95)*ridge(x-13,7.3);
         const chalk=sat((y+3)/30)*(.46+.39*ridge(x+12,5.6));
         h=.23*Math.min(2,edge)-.22*rub-.12*scuff;oc=.34*sat(1-edge*.55);
         rough=194+23*chalk-57*rub;metal+=102*rub;
         wear=.4*rub+.091*chalk+.19*scuff;
       }else{
         // Dried clay on the free edge, streaked along the splash direction.
         const streak=.52+.28*Math.sin(x*.55+y*.057)+.19*Math.cos(.79*x-.13*y);
         const clay=sat((y+2)/27)*streak;
         h=.32*Math.min(2.4,edge)+.62*clay-.25*ridge(a-4,1.5);
         rough=215+25*clay;metal=0;wear=.235*clay+.038*ridge(edge-1,2);
       }
     }
     height[at]=h;surface[t]=Math.round(255*(1-oc));surface[t+1]=Math.round(rough);
     surface[t+2]=Math.round(metal);surface[t+3]=Math.round(255*wear);
   }
   normals(height,normal,ox,oy,64,64);
 }
}
function normals(height,normal,ox,oy,W,H){
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const i=(y+oy)*width+x+ox,t=i*4;
   const dx=x&&x<W-1?(height[i-1]-height[i+1])*.5:0;
   const dy=y&&y<H-1?(height[i-width]-height[i+width])*.5:0;
   const nz=127.5/Math.sqrt(dx*dx+dy*dy+1);
   normal[t]=Math.round(127.5+nz*dx);normal[t+1]=Math.round(127.5+nz*dy);
   normal[t+2]=Math.round(127.5+nz);normal[t+3]=255;
 }
}
function atlas(){
 if(shared)return shared;
 const n=width*width,normal=new Uint8Array(n*4),surface=new Uint8Array(n*4);
 const height=new Float32Array(n);
 let seed=72830017;
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 fittings(height,surface,normal);
 // Evaluate the two directional brush terms once per row and column.
 const brush=new Float64Array(width*4);
 for(let i=0;i<width;i++){
   const x=i-pad+.5;
   brush[4*i]=Math.sin(x*.53);brush[4*i+1]=Math.cos(x*.53);
   brush[4*i+2]=Math.cos(x*.17);brush[4*i+3]=Math.sin(x*.17);
 }
 for(let [ox,oy,W,H,bolts] of panels){
   const w=W-2*pad,h=H-2*pad;
   // Stamp including the gutters. The gutter preserves bevel colour in mips.
   for(let j=0;j<H;j++){
    const y=j-pad+.5,b=Math.min(y,h-y),c=Math.cos(y*.33),s=Math.sin(y*.33),u=Math.cos(y*.46),v=Math.sin(y*.46);
    for(let i=0;i<W;i++){
     const x=i-pad+.5,a=Math.min(x,w-x);
     const edge=Math.min(a,b),d=Math.max(0,edge);
     const m=ox+i+width*(oy+j),t=m*4;
     const fleck=random(),grain=random()-.5;
     const streak=.5+.28*(brush[4*i]*c+brush[4*i+1]*s)+.22*(brush[4*i+2]*u+brush[4*i+3]*v);
     // Mill scale, bevel and welded seam. Height units are texel widths.
     let rise=.052*grain+.018*streak+Math.min(4.2,d)*.36;
     let cavity=.59*sat(1-d/3.3);
     let wear=sat(1-d/5.1)*sat(1.67*fleck+.67*streak-.59);
     if(bolts){
       const seam=Math.abs(d-7);
       rise-=.49*sat(1-seam/1.78);
       cavity+=.41*sat(1-seam/1.91);
       wear+=sat(1-Math.abs(seam-2.8)/1.6)*sat(fleck*1.55-.99);
       // Recessed washers with hexagonal heads. All in texture space.
       const dx=Math.abs(a-18),dy=Math.abs(b-18);
       if(dx<9&&dy<9){
         const r=Math.sqrt(dx*dx+dy*dy),hex=Math.max(dx,.5*dx+.866*dy);
         rise+=.37*sat(6.7-r)-.62*sat(1-Math.abs(7-r))+1.46*sat(4.74-hex);
         cavity+=.51*sat(1-Math.abs(7.1-r)/1.55)+.38*sat(1-Math.abs(4.92-hex));
         wear+=.52*sat(1-Math.abs(4-hex)/1.07)+.4*sat(1-Math.abs(5.94-r));
       }
     }
     const chip=sat(wear);
     height[m]=rise-.164*chip;
     surface[t]=Math.round(255*(1-sat(cavity)));
     surface[t+1]=Math.round(190+grain*22-10*streak-91*chip);
     surface[t+2]=Math.round(15+199*chip);
     surface[t+3]=Math.round(222*chip);
    }
   }
   // Fine scratches with broken edges. Keep them short so adjacent parts
   // do not acquire identical prominent streaks.
   for(let k=0;k<39;k++){
     const u=pad+1+Math.floor(random()*(w-2)),v=pad+1+Math.floor(random()*(h-2));
     const theta=random()*Math.PI*2,dx=Math.cos(theta),dy=Math.sin(theta),l=3+random()*16;
     for(let j=0;j<l;j++){
       const x=u+Math.round(dx*j),y=v+Math.round(dy*j);
       if(x<pad||x>=W-pad||y<pad||y>=H-pad)break;
       if(random()<.22)continue;
       const m=(x+ox)+(y+oy)*width,t=m*4;
       height[m]-=.12;surface[t+1]=132;surface[t+2]=108;surface[t+3]=57;
     }
   }
   normals(height,normal,ox,oy,W,H);
 }
 function data(bytes,name){
   const t=new T.DataTexture(bytes,width,width);
   t.name=name;t.channel=1;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;
   t.generateMipmaps=true;t.anisotropy=2;t.needsUpdate=true;
   return t
 }
 return shared={normal:data(normal,'Armor / tangent relief'),surface:data(surface,'Armor / recess, roughness, metal, wear')};
}

let light=null;
export function setArmorLight(texture){
 light=texture;
 for(const m of materials.values()){m.envMap=texture;m.needsUpdate=true}
}
export function highFinish(base){
 if(materials.has(base))return materials.get(base);
 const maps=atlas(),m=base.clone();
 m.name='Armor / near';
 m.envMap=light;m.envMapIntensity=.58;
 m.normalMap=maps.normal;m.normalScale.set(.87,.87);
 m.roughnessMap=m.metalnessMap=maps.surface;
 m.roughness=m.metalness=1;
 // Reuse the packed atlas. Cavity reduces diffuse and reflected sky
 // light in the seam without turning exposed metal into black paint.
 m.onBeforeCompile=shader=>{
   const rough='#include <roughnessmap_fragment>',metal='#include <metalnessmap_fragment>';
   const occlusion='#include <aomap_fragment>';
   if(![rough,metal,occlusion].every(s=>shader.fragmentShader.includes(s)))return;
   shader.uniforms.wsBurst=wsBurst;
   // Only the wheel and link batches use instancing on this material.
   // In the vehicle frame, the skirt blocks the upper hemisphere. The
   // outer edge sees more sky, the lower run almost touches the road.
   // Preserve the shadowed sun term and all local flash illumination.
   const point='#include <project_vertex>';
   const maps='#include <lights_fragment_maps>';
   const cover=shader.vertexShader?.includes(point);
   const deck=cover&&shader.vertexShader.includes('#include <uv_vertex>')&&shader.fragmentShader.includes(maps);
   // Three defines USE_INSTANCING in the vertex program only.
   const varying=cover?'varying float wsGearSky;\n'+(deck?'varying float wsDeck;\n':''):'';
   if(cover)shader.vertexShader=varying+shader.vertexShader.replace(point,point+`
     ${deck?`
     // Top-facing steel, machined fittings and bonded identification
     // paint share a finish. Exclude tyres, packs, glazing and all gear.
     wsDeck=0.;
     #if defined(USE_ROUGHNESSMAP) && !defined(USE_INSTANCING)
       vec2 tile=vRoughnessMapUv;
       bool plate=tile.y<.5||tile.x<.75||(tile.x<.875&&(tile.y<.75||tile.y>.875));
       if(plate)wsDeck=smoothstep(.86,.99,normal.y);
     #endif`:''}
     #ifdef USE_INSTANCING
       vec3 wsGear=(instanceMatrix*vec4(transformed,1.)).xyz;
       float wsEdge=smoothstep(-.14,.33,abs(wsGear.x)-abs(instanceMatrix[3].x));
       float wsOpen=.17+.62*wsEdge+.11*smoothstep(2.13,2.92,abs(wsGear.z));
       wsGearSky=wsOpen*(.49+.51*smoothstep(.048,.356,wsGear.y))
          *(1.-.42*smoothstep(.44,.80,wsGear.y));
     #else
       wsGearSky=1.;
     #endif
   `);
   shader.fragmentShader=varying+burstLight+shader.fragmentShader.replace(rough,`
     vec4 armorSurface = texture2D(roughnessMap, vRoughnessMapUv);
     float roughnessFactor = roughness * armorSurface.g;
     ${deck?`
     // A finer finish narrows the reflected lobe. Retain the existing
     // relief of seams and bright scratches in the shared packed atlas.
     float wsPolish=0.;
     #if NUM_DIR_LIGHTS > 0
       wsPolish=wsDeck*armorSurface.r*smoothstep(.65,2.46,directionalLights[0].color.g);
     #endif
     float wsFine=max(.285,.47+1.24*(roughnessFactor-.72));
     roughnessFactor+=wsPolish*(min(wsFine,roughnessFactor)-roughnessFactor);`:''}
     diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.415,0.392,0.337), armorSurface.a);
   `).replace(metal,'float metalnessFactor = metalness * armorSurface.b;')
   .replace(occlusion,occlusion+`
     reflectedLight.indirectDiffuse*=armorSurface.r;
     reflectedLight.indirectSpecular*=mix(.14,1.,armorSurface.r);
     ${cover?`
       reflectedLight.indirectDiffuse*=wsGearSky;
       reflectedLight.indirectSpecular*=mix(.1,1.,wsGearSky);`:''}
     if(wsBurst[0].w>0.||wsBurst[1].w>0.){
       vec3 p=cameraPosition-vViewPosition*mat3(viewMatrix);
       reflectedLight.directDiffuse+=wsFireLight(p,normal*mat3(viewMatrix),
         diffuseColor.rgb*(1.-metalnessFactor));
     }
   `);
   // Recover at most the original probe radiance on exposed tops.
   // Three still computes Fresnel, metalness and the shadowed sun.
   if(deck)shader.fragmentShader=shader.fragmentShader.replace(maps,maps+`
     #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
       radiance*=1.+.72*wsPolish;
     #endif
   `)
 };
 m.customProgramCacheKey=()=>'ws-armor-detail-v5';
 materials.set(base,m);return m
}

export function releaseArmor(){
 for(const m of materials.values())m.dispose();
 materials.clear();
 shared?.normal.dispose();shared?.surface.dispose();shared=undefined
}

// UV1 uses two normalized unsigned shorts per existing vertex. No index,
// position, silhouette or rigid batching changes when detail is enabled.
export function surfaceUV(){
 const list=[];
 function entry(x,y){list.push(Math.round(x*65535/width),Math.round(y*65535/width))}
 function swatch(slot,count){
   const u=386+64*(slot%2),v=258+64*(slot>>1);
   for(let i=0;i<count;i++)entry(u,v)
 }
 function wheel(slot,{position,normal}){
   const u=416+64*(slot%2),v=288+64*(slot>>1);
   for(let i=0;i<position.count;i++){
     if(Math.abs(normal.getY(i))>.5)entry(u+radius*position.getX(i),v+radius*position.getZ(i));
     else entry(u-30,v-30)
   }
 }
 function tile(slot,wrap=false){
   const x=416+64*(slot%2),y=288+64*(slot>>1);
   entry(x-radius,y-radius);entry(x+radius,y-radius);
   entry(x+(wrap?radius:-radius),y+radius);entry(x+(wrap?-radius:radius),y+radius)
 }
 function rect(dx,dy,slot,wrap){
   const a=Math.max(dx,dy),b=Math.min(dx,dy);
   if(b<.074||a<.134){swatch(slot,4);return}
   const slim=a>1.85*b;
   const bolt=slot===0&&a>=.39&&a<1.65&&b>.185;
   const [x,y,w,h]=panels[(slim?2:0)+(bolt?0:1)];
   const u=x+pad,v=y+pad,r=x+w-pad,t=y+h-pad;
   entry(u,v);
   if(dx>=dy){
     entry(r,v);entry(wrap?r:u,t);entry(wrap?u:r,t);
   }else{
     entry(u,t);entry(r,wrap?t:v);entry(r,wrap?v:t);
   }
 }
 function box(slot,w,h,d,moving=false){
   if(moving){
     for(let i=0;i<6;i++)tile(slot===1?7:2);
     return
   }
   // Full-depth marked skirt plates keep the bolts and joints of their
   // neighbours. Thin unit stripes use the worn paint island.
   if(slot===6&&Math.min(w,h,d)>.075&&h>.36)slot=0;
   if(slot===1||slot===4||slot===6){
     const face=(x,y)=>{
       if(Math.min(x,y)>(slot===4?.03:.072)&&Math.max(x,y)>.09)tile(slot===1?7:slot);
       else swatch(slot,4)
     };
     for(let i=0;i<2;i++)face(d,h);
     for(let i=0;i<2;i++)face(w,d);
     for(let i=0;i<2;i++)face(w,h);
     return
   }
   if(slot!==0){swatch(slot,24);return}
   for(let i=0;i<2;i++)rect(d,h,slot,false);
   for(let i=0;i<2;i++)rect(w,d,slot,false);
   for(let i=0;i<2;i++)rect(w,h,slot,false)
 }
 function hull(slot,points){
   if(slot===5&&points.length===4){tile(slot,true);return}
   if(slot!==0){swatch(slot,points.length);return}
   if(points.length===4){
     const a=points[0],b=points[1],c=points[3];
     rect(Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]),Math.hypot(c[0]-a[0],c[1]-a[1],c[2]-a[2]),slot,true);
     return
   }
   let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
   for(const p of points){x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);z0=Math.min(z0,p[2]);z1=Math.max(z1,p[2])}
   const dx=x1-x0,dz=z1-z0;
   if(dx<.1||dz<.1){swatch(slot,points.length);return}
   const [x,y,w,h]=panels[Math.max(dx,dz)>1.85*Math.min(dx,dz)?3:1];
   for(const p of points){
     const a=(p[0]-x0)/dx,b=(p[2]-z0)/dz;
     entry(x+pad+(dx>=dz?a:b)*(w-2*pad),y+pad+(dx>=dz?b:a)*(h-2*pad));
   }
 }
 function attach(geometry){
   if(list.length!==2*geometry.attributes.position.count)throw Error('Mismatched vehicle UVs');
   geometry.setAttribute('uv1',new T.Uint16BufferAttribute(list,2,true))
 }
 return {swatch,box,wheel,hull,attach}
}
