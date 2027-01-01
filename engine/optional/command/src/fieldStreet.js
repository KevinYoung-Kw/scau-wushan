// SPDX-License-Identifier: MIT
import {gallery} from './fieldGallery.js';

// Huashan uses indexed 360-vertex streetlights. The host already owns
// the WL44 pavement, building, wet reflection, falloff and glare passes.
// Use the same receiver grid for the actual diffusers on these posts.
const survey='e74b7c7ef72a54c369af5f9863853078583037fc7ad347261bf22000b94cd5f2';

function sockets(mesh,emit){
 const g=mesh.geometry,p=g?.attributes?.position,c=g?.attributes?.color,index=g?.index;
 if(!p||!c||!index||p.count!==c.count||p.count%360||!c.normalized)return;
 // Grade and fixture edits can retire a whole assembly or recolour a
 // relocated mast. Only use supported warm diffuser faces still indexed.
 const live=new Uint8Array(p.count/360);
 for(let i=0;i<index.count;i++){
  const a=index.getX(i);
  if(a%360>=336)live[Math.floor(a/360)]=1
 }
 mesh.updateWorldMatrix(true,false);
 const e=mesh.matrixWorld.elements;
 function center(i){
  let x=0,z=0,y=Infinity;
  for(let j=i;j<i+24;j++){
   const a=p.getX(j),b=p.getY(j),d=p.getZ(j);
   x+=e[0]*a+e[4]*b+e[8]*d+e[12];
   z+=e[2]*a+e[6]*b+e[10]*d+e[14];
   y=Math.min(y,e[1]*a+e[5]*b+e[9]*d+e[13])
  }
  return [x/24,y,z/24]
 }
 for(let i=0;i<live.length;i++){
  if(!live[i])continue;
  const j=i*360+336;
  if(Math.abs(c.getX(j)*255-237)>1||Math.abs(c.getY(j)*255-208)>1||Math.abs(c.getZ(j)*255-152)>1)continue;
  const [x,y,z]=center(j),[a,b,d]=center(i*360);
  const dx=x-a,dz=z-d,arm=Math.hypot(dx,dz);
  if(!(arm>.58&&arm<2.86&&y-b>3.6&&y-b<8.6))continue;
  emit({x,y,z,source:'road',role:(2+dx/arm)*(dz<0?-1:1),ref:'command/'+mesh.name+'/'+i})
 }
}


// The Avenue pass relocates the sixth post and overwrites the whole
// fixture, including its LED, with one flat grey. In this exact archive
// its five siblings carry byte-identical colours in the same order.
// Retain the graded positions and all authored daytime colours.
function avenue(slot,emit){
 if(slot?.record.sha256!=='5c6bef4414d7e6fae567da79cd884f176d7b2d016864d2a5c33394d733d98a19')return;
 const root=slot.visible.root,mesh=root.getObjectByName('hsyard-lamp-0');
 const g=mesh?.geometry,p=g?.attributes.position,c=g?.attributes.color;
 if(p?.count!==2160||!c?.normalized||c.count!==2160||g.index?.count!==2400)return;
 if(Math.hypot(p.getX(1800)+1097.69,p.getY(1800)-2.336,p.getZ(1800)+458.398)>.12)return;
 for(let i=1800;i<2160;i++){
  if(Math.round(c.getX(i)*255)!==200||Math.round(c.getY(i)*255)!==200||Math.round(c.getZ(i)*255)!==194||
     c.getX(i-360)!==c.getX(i-720)||c.getY(i-360)!==c.getY(i-720)||c.getZ(i-360)!==c.getZ(i-720))return;
 }
 if(Math.round(c.getX(1776)*255)!==237||Math.round(c.getZ(1776)*255)!==152)return;
 const clone=g.clone(),out=clone.attributes.color;
 let last=-1,closed=false;
 function fade(gain){
  if(last===gain||closed)return;
  last=gain;
  const a=1-gain;
  for(let i=1800;i<2160;i++)out.setXYZ(i,a*c.getX(i)+gain*c.getX(i-360),
   a*c.getY(i)+gain*c.getY(i-360),a*c.getZ(i)+gain*c.getZ(i-360));
  out.needsUpdate=true
 }
 function dispose(){
  if(closed)return;
  closed=true;root.removeEventListener('removed',dispose);
  if(mesh.geometry===clone)mesh.geometry=g;
  clone.dispose()
 }
 root.addEventListener('removed',dispose);
 mesh.geometry=clone;fade(1);sockets(mesh,emit);
 return {fade,dispose}
}

// Host actors and the scene already share streetGrid. Reuse the host's
// moving-object version for the command's own squad and armour materials.
// Do not bind building shadow or cutout hooks to transient unit meshes.
function receivers(scene,street,program,renderer){
 const from=program.indexOf('uniform highp sampler2D streetGrid;');
 const to=program.indexOf('\n}',program.indexOf('return total*streetGain*smoothstep('));
 if(from<0||to<from||!program.includes('return total*streetGain*smoothstep('))return;
 const light='#define STREET_MOVING\n'+program.slice(from,to+2)+'\n';
 const before='#include <opaque_fragment>',owned=new Map();
 function bind(m){
  if(!m?.isMeshStandardMaterial||m.transparent||owned.has(m))return;
  const original=m.onBeforeCompile,oldKey=m.customProgramCacheKey;
  const label=oldKey.call(m)+'-field-street-1';
  const key=m.customProgramCacheKey=()=>label;
  const props=renderer?.properties?.get(m);
  const {streetCell,streetGrid,streetGain}=street.uniforms;
  const grid={streetCell,streetGrid,streetGain};
  // A cached night program may return after the day shader ran.
  if(props?.uniforms){Object.assign(props.uniforms,grid);props.uniformsList=null}
  const hook=m.onBeforeCompile=function(s,r){
   original.call(this,s,r);
   if(s.fragmentShader.includes('uniform highp sampler2D streetGrid;')||!s.fragmentShader.includes(before))return;
   Object.assign(s.uniforms,grid);
   s.fragmentShader=light+s.fragmentShader.replace(before,`
    if(streetGain>.001){
     vec3 wsEye=vViewPosition*mat3(viewMatrix);
     vec3 wsLight=streetLight(cameraPosition-wsEye,normal*mat3(viewMatrix),normalize(wsEye),diffuseColor.rgb,0.);
     outgoingLight+=wsLight*(.78-.31*metalnessFactor);
    }
    #include <opaque_fragment>
   `)
  };
  function restore(){
   if(m.onBeforeCompile===hook)m.onBeforeCompile=original;
   if(m.customProgramCacheKey===key)m.customProgramCacheKey=oldKey;
   m.removeEventListener('dispose',restore);owned.delete(m);m.needsUpdate=true
  }
  owned.set(m,restore);m.addEventListener('dispose',restore);m.needsUpdate=true
 }
 function add(o){
  if(o.name.startsWith('Patrol '))bind(o.getObjectByName('Infantry')?.material);
  else if(o.name.startsWith('Field / infantry '))bind(o.material);
  else if(/^Field \/ [01] \/ /.test(o.name))o.traverse(t=>{if(t.isMesh)bind(t.material)})
 }
 for(const o of scene.children)add(o);
 const listen=e=>add(e.child);
 scene.addEventListener('childadded',listen);
 return ()=>{
  scene.removeEventListener('childadded',listen);
  for(const release of owned.values())release()
 }
}

export function fieldStreet(view){
 const land=view?.landscape,street=land?.street,scene=view?.scene;
 if(land?.atlas?.geometry?.sha256!==survey||!land.models?.slots||!scene||
    !street?.add||!street.uniforms?.streetCell||!Array.isArray(street.sources)||!(street.refs instanceof Set))return;
 const own=new Set(),seen=new WeakSet();
 let release,revision=-1,hall,releaseHall,block,post;
 function emit(s){
  if(street.refs.has(s.ref)||street.sources.some(q=>Math.abs(q.role)<3.5&&
     Math.abs(q.x-s.x)<.3&&Math.abs(q.z-s.z)<.3&&Math.abs(q.y-s.y)<.4))return;
  street.add(s);own.add(s)
 }
 function update(){
  if(!release)release=receivers(scene,street,land.paints[0].fragmentShader,view.renderer);
  const gain=street.uniforms.streetGain.value;
  if(revision===land.groundRevision){post?.fade(gain);return}
  revision=land.groundRevision;
  let active,yard;
  for(const slot of land.models.slots){
   const root=slot.visible?.root;
   if(root&&slot.record.asset==='hs17')active=slot;
   if(root&&slot.record.asset==='hsyard')yard=slot;
   if(!root||seen.has(root))continue;
   seen.add(root);
   const asset=slot.record.asset;
   if(!asset?.startsWith('hs'))continue;
   const mesh=root.getObjectByName(asset+'-lamp-0');
   if(mesh?.isMesh)sockets(mesh,emit)
  }
  if(block!==yard?.visible?.root){
   post?.dispose();block=yard?.visible?.root;post=avenue(yard,emit)
  }
  post?.fade(gain);
  if(hall!==active?.visible?.root){
   releaseHall?.();hall=active?.visible?.root;
   releaseHall=hall?gallery(active,street.uniforms.streetGain):null
  }
 }
 function day(){
  post?.dispose();post=block=null;
  release?.();release=null;releaseHall?.();releaseHall=hall=null;revision=-1
 }
 return {update,day,dispose(){
  day();
  if(!own.size)return;
  // Keep the host's growing source list and donor order intact. Invalidate
  // the cell origin so the next night reindexes after this app is released.
  for(let i=street.sources.length-1;i>=0;i--)if(own.has(street.sources[i])){
   street.refs.delete(street.sources[i].ref);street.sources.splice(i,1)
  }
  street.uniforms.streetCell.value.set(1e8,1e8,0);own.clear()
 }}
}
