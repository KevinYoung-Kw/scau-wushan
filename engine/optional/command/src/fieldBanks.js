// SPDX-License-Identifier: MIT
import {banks,geometry} from './fieldBanksData.js';

// K9 is the low-resolution survey soil beneath the campus and along banks.
// K4/K7 have smoothed normals and turf. Blend into the latter only at a
// shared exposed edge, independent of which of the two pages arrived first.
const floor=Math.floor,min=Math.min,max=Math.max;
function corridor(){
 const map=new Map();
 for(const line of banks)for(let i=2;i<line.length;i+=2){
  const x=line[i-2]*.1,z=line[i-1]*.1,a=line[i]*.1,b=line[i+1]*.1;
  const dx=a-x,dz=b-z,inv=1/max(1e-6,dx*dx+dz*dz),side={x,z,dx,dz,inv};
  const right=floor((max(x,a)+16)/32),bottom=floor((max(z,b)+16)/32);
  for(let j=floor((min(x,a)-16)/32);j<=right;j++)for(let h=floor((min(z,b)-16)/32);h<=bottom;h++){
   const key=j+2048*h;
   let list=map.get(key);
   if(!list)map.set(key,list=[]);
   list.push(side)
  }
 }
 return map
}

// As in the native verge, RGB can carry a grade because this swatch is
// constant. B stores a 1–100 crossfade. Untouched soil always has B=111.
// Only the individual render buffer is updated. The collision heightfield,
// index, positions, contact pages and paint tags remain read-only.
function fit(mesh,s,map){
 const {geometry:g,position:o,scale}=mesh;
 const attr=g.attributes.ink,xyz=g.attributes.position?.array,rgb=attr?.array;
 if(!(rgb instanceof Uint8Array)||!attr.normalized||!xyz||xyz.length*4!==rgb.length*3)return;
 const {grid:h,cols:c,rows,shape}=s,r=shape.step,step=scale.x;
 if(step<=0||step!==scale.y||step!==scale.z)return;
 let touched;
 for(let i=0,j=0;i<xyz.length;i+=9,j+=12){
  if(rgb[j+3]!==9||rgb[j]!==137||rgb[j+1]!==147||rgb[j+2]!==111)continue;
  const dx=xyz[i+3]-xyz[i],dz=xyz[i+5]-xyz[i+2],ex=xyz[i+6]-xyz[i],ez=xyz[i+8]-xyz[i+2];
  if(Math.abs(dx*ez-dz*ex)*step*step<.0001||max(Math.abs(dx),Math.abs(dz),Math.abs(ex),Math.abs(ez))*step>20)continue;
  for(let a=i,b=j;a<i+9;a+=3,b+=4){
   if(rgb[b+3]!==9||rgb[b]!==137||rgb[b+1]!==147||rgb[b+2]!==111)continue;
   const x=o.x+step*xyz[a],z=o.z+step*xyz[a+2];
   const cuts=map.get(floor(x/32)+floor(z/32)*2048);
   if(!cuts)continue;
   let dist=256;
   for(const cut of cuts){
    const X=x-cut.x,Z=z-cut.z,t=min(1,max(0,(cut.dx*X+cut.dz*Z)*cut.inv));
    dist=min(dist,(X-cut.dx*t)**2+(Z-cut.dz*t)**2)
   }
   if(dist>=256)continue;
   const u=(x-shape.x)/r,v=(z-shape.z)/r,m=floor(u),n=floor(v);
   if(m<1||m>=c-2||n<1||n>=rows-2)continue;
   const k=m+n*c,l=k+c,f=u-m,d=v-n;
   const w=(1-f)*(1-d),p=f*(1-d),q=(1-f)*d,t=f*d;
   if(Math.abs((h[k]*w+h[k+1]*p+h[l]*q+h[l+1]*t)*.01-o.y-xyz[a+1]*step)>2.12)continue;
   const nx=(h[k-1]-h[k+1])*w+(h[k]-h[k+2])*p+(h[l-1]-h[l+1])*q+(h[l]-h[l+2])*t;
   const nz=(h[k-c]-h[l])*w+(h[k-c+1]-h[l+1])*p+(h[k]-h[l+c])*q+(h[k+1]-h[l+c+1])*t;
   const weight=min(100,Math.round((16-Math.sqrt(dist))*100/14));
   if(weight<=0)continue;
   const gain=127/Math.sqrt(nx*nx+nz*nz+40000*r*r);
   rgb[b]=128+Math.round(nx*gain);rgb[b+1]=128+Math.round(nz*gain);rgb[b+2]=weight;
   (touched??=[]).push(b)
  }
 }
 if(touched){attr.needsUpdate=true;return [attr,Uint32Array.from(touched)]}
}

const pack=/*glsl*/`
    if(kind==9.&&ink.b<.40){
      float verge=ink.b*2.55;
      panel=vec3((ink.rg*255.-128.)*(verge/127.),-verge);
      paint.rgb=mix(vec3(137.,147.,111.),vec3(153.,183.,97.),verge)/255.;
    }
`;
// Two opposing oblique planes include the elevation of each blade. Their
// phase depends on world coordinates, never on a face's dominant normal.
function support(m){
 const edits=[
  ['plantedEdge||k==4.||k==7.', 'plantedEdge||k==4.||k==7.||k==9.'],
  ['bool siteStone=', 'float wsGrass=(k==4.||k==7.)?1.:k==9.?smoothstep(.03,.94,-panel.z):0.;\n    bool siteStone='],
  ['float dry,grain;', 'float dry=0.,grain=0.;'],
  ['if(k==4.||k==7.){','if(wsGrass>0.){'],
  ['axis*1.121+curl','axis*1.121+curl+point.y*vec2(.37,.43)'],
  ['uv.yx*.634+curl.yx','uv.yx*.634+curl.yx+point.y*vec2(-.28,.19)'],
  ['back*back*facing*(1.-.63*wetness)','back*back*facing*(1.-.63*wetness)*wsGrass'],
  ['}else{\n        vec3 strands=', '}\n      if(wsGrass<1.){\n        vec3 strands='],
  ['axis*vec2(.344,.074)+scale.xy*.006','(k==9.?axis*vec2(.276,.181)+point.y*vec2(-.084,.091):axis*vec2(.344,.074))+scale.xy*.006'],
  ['dry=smoothstep(-.38,.43,variation*.91+scale.r*.44+fleck.b*.16);',
   'dry=mix(smoothstep(-.38,.43,variation*.91+scale.r*.44+fleck.b*.16),dry,wsGrass);'],
  ['grain=scale.y*.21+scale.b*.11+fleck.g*.245+close*(strands.r*.28+strands.b*.18);',
   'grain=mix(scale.y*.21+scale.b*.11+fleck.g*.245+close*(strands.r*.28+strands.b*.18),grain,wsGrass);'],
  ['if(k==4.||k==7.)meadow=mix(vec3(.204,.347,.212),vec3(.415,.523,.255),dry);',
   'meadow=mix(meadow,mix(vec3(.204,.347,.212),vec3(.415,.523,.255),dry),wsGrass);'],
  ['vec3(.39,.37,.24),.52);','vec3(.39,.37,.24),.52*(1.-wsGrass));'],
  ['k==4.||k==7.?.826:.77','mix(.77,.826,wsGrass)'],
  ['if((k==4.||k==7.)&&up>.6&&d<65.){','if(wsGrass>0.&&up>.6&&d<65.){'],
  ['float fadeBed=1.-smoothstep(25.,65.,d);','float fadeBed=wsGrass*(1.-smoothstep(25.,65.,d));'],
  ['1.-.34*wsTreads(point','1.-.34*wsGrass*wsTreads(point'],
  ['if(k==4.||k==7.)tint=mix(tint,vec3(.271,.219,.14),min(.71,root+.08*shelter));',
   'if(wsGrass>0.)tint=mix(tint,vec3(.271,.219,.14),wsGrass*min(.71,root+.08*shelter));']
 ];
 const mark='float rank=kind==9.?8.';
 if(!m.vertexShader.includes(mark)||!edits.every(([a])=>m.fragmentShader.includes(a)))return false;
 m.vertexShader=m.vertexShader.replace(mark,pack+mark);
 for(const [a,b]of edits)m.fragmentShader=m.fragmentShader.replace(a,b);
 return true
}

export function fieldBanks(land,m,warm){
 const s=land.contacts,vertex=m.vertexShader;
 // Early linking has a material without geometry. Compile the same program
 // on that explicit host pass without touching or loading any surface.
 const preview=warm===true&&!land.loaded&&!s&&!land.atlas;
 if(!preview&&(land.atlas?.geometry?.sha256!==geometry||!s?.grid||!s.shape||!land.loaded))return;
 if(!support(m))return;
 const map=preview?null:corridor(),seen=new WeakSet(),live=new Set();
 let revision=-1;
 function scan(){
  if(!map||revision===land.groundRevision)return;
  revision=land.groundRevision;
  for(const e of land.loaded){
   if(!e.resident||seen.has(e.resident))continue;
   seen.add(e.resident);
   for(const item of e.resident){
    if(item.level!==0||item.material!==0||item.mesh.material!==m)continue;
    const patch=fit(item.mesh,s,map);
    if(!patch)continue;
    const [attr,touched]=patch;
    const g=item.mesh.geometry;
    const drop=()=>{g.removeEventListener('dispose',drop);live.delete(restore)};
    function restore(){
     const rgb=attr.array;
     for(const j of touched){
      rgb[j]=137;rgb[j+1]=147;rgb[j+2]=111
     }
     attr.needsUpdate=true;drop()
    }
    g.addEventListener('dispose',drop);live.add(restore)
   }
  }
 }
 scan.dispose=()=>{
  for(const restore of live)restore();
  m.vertexShader=vertex
 };
 return scan
}
