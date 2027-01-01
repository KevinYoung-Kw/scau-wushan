// SPDX-License-Identifier: MIT
import * as T from 'three';

// A streetlight and its fittings can live in different draw calls. The
// latter share an opaque batch with the pavement. Tag triangles, never a
// material or a whole street. Keep the host's shadow and collision meshes.
export function fixtureFade16(view){
 const land=view.landscape,posts=new WeakMap(),paints=new WeakSet(),tags=new Map();
 const focus={value:new T.Vector4(0,0,0,0)},eye={value:new T.Vector3()};
 function tag(g){
  const item=tags.get(g);
  if(item)return item.attr;
  const attr=new T.BufferAttribute(new Uint8Array(g.attributes.position.count),1);
  function forget(){g.removeEventListener('dispose',forget);tags.delete(g)}
  function undo(){
   forget();
   if(g.attributes.wsFitting16===attr)g.deleteAttribute('wsFitting16')
  }
  g.setAttribute('wsFitting16',attr);
  g.addEventListener('dispose',forget);
  tags.set(g,{attr,undo});
  return attr
 }
 function register(root){
  const rows=[];
  root.traverse(mesh=>{
   if(!mesh.isMesh||!/-lamp-\d+$/.test(mesh.name))return;
   const g=mesh.geometry,p=g?.attributes.position,c=g?.attributes.color;
   // Same indexed assemblies as fieldStreet. Regraded lamps may no
   // longer have their original LED colour. Ignore retired index spans.
   if(!g?.index||!p||!c?.normalized||p.count!==c.count||p.count%360)return;
   const active=new Uint8Array(p.count/360);
   for(let i=0;i<g.index.count;i++)active[Math.floor(g.index.getX(i)/360)]=1;
   if(!active.includes(1))return;
   mesh.updateWorldMatrix(true,false);
   const q=new T.Vector3();
   for(let i=0;i<active.length;i++)if(active[i]){
    const at=new T.Vector3(0,Infinity,0),start=i*360;
    for(let j=start;j<start+24;j++){
     q.fromBufferAttribute(p,j).applyMatrix4(mesh.matrixWorld);
     at.x+=q.x/24;at.z+=q.z/24;at.y=Math.min(at.y,q.y)
    }
    rows.push({at,checked:new WeakSet()})
    tag(g).array.fill(255,start,start+360)
   }
   for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(mat)paints.add(mat)
  });
  if(rows.length)posts.set(root,rows)
 }
 // Require a box, not just a matching paint code. A packed box starts
 // with twelve triangles over all eight corners of a small volume.
 function fitting(v,start){
  const xs=new Set(),ys=new Set(),zs=new Set(),corners=new Set();
  for(let j=start*3;j<start*3+108;j+=3){
   const x=v[j],y=v[j+1],z=v[j+2];
   xs.add(x);ys.add(y);zs.add(z);corners.add((x*65536+y)*65536+z)
  }
  return xs.size===2&&ys.size===2&&zs.size===2&&corners.size===8&&Math.max(...ys)-Math.min(...ys)<300
 }
 // Only elevated, compact, isolated runs of metal triangles physically
 // attached to a live mast qualify. Leaving the envelope cancels the
 // entire match, including e.g. a railing continuing along the street.
 function inspect(mesh,at){
  const g=mesh.geometry,p=g?.attributes.position,ink=g?.attributes.ink;
  if(g?.index||!(p?.array instanceof Int16Array)||!ink?.normalized||p.count!==ink.count||
     mesh.scale.x!==.002||mesh.scale.y!==.002||mesh.scale.z!==.002)return;
  const v=p.array,a=ink.array,o=mesh.parent.position;
  // Two millimetres per packed coordinate. Keep the elevated fittings
  // within 52 cm of the post and exclude bollards, kerbs and lamps above.
  const x=(at.x-o.x)*500,y=(at.y-o.y)*500,z=(at.z-o.z)*500;
  let first=-1,end=-1;
  for(let i=0;i<p.count;i+=3){
   if(a[4*i+3]!==105)continue;
   let hits=0;
   for(let j=3*i;j<3*i+9;j+=3){
    const u=v[j]-x,h=v[j+1]-y,w=v[j+2]-z;
    if(h>650&&h<3000&&u*u+w*w<260*260)hits++
   }
   if(!hits)continue;
   if(hits!==3||end!==-1&&end!==i)return;
   if(first<0)first=i;
   end=i+3
  }
  if(first<0||end-first<36||end-first>384||!fitting(v,first))return;
  const m=tag(g);m.array.fill(255,first,end);m.needsUpdate=true
 }
 function frame(){
  const f=view.commandFocus;
  if(!f||!(f[3]>0)){focus.value.w=0;return}
  focus.value.fromArray(f);eye.value.copy(view.camera.position);
 }
 function nearby(root){
   if(!focus.value.w||!root)return;
   const list=posts.get(root);
   if(!list)return;
   for(const {at,checked} of list){
    const dx=at.x-eye.value.x,dz=at.z-eye.value.z;
    if(dx*dx+dz*dz>36)continue;
    for(const row of land.aprons?.batches??[]){
     const mesh=row.group?.children[0];
     if(!mesh?.isMesh||checked.has(mesh))continue;
     checked.add(mesh);
     const box=row.area;
     if(at.x>=box.min.x-.52&&at.x<=box.max.x+.52&&at.z>=box.min.z-.52&&at.z<=box.max.z+.52)inspect(mesh,at)
    }
   }
 }
 function setup(mat){
  if(mat!==land?.paints?.[0]&&!paints.has(mat))return;
  const defaults=mat.defaultAttributeValues;
  mat.defaultAttributeValues={...defaults,wsFitting16:[0]};
  function bind(u){if(u){u.wsPostFocus16=focus;u.wsPostEye16=eye}}
  function unbind(u){
   if(u?.wsPostFocus16===focus)delete u.wsPostFocus16;
   if(u?.wsPostEye16===eye)delete u.wsPostEye16
  }
  function patch(shader){
   const head=/void\s+main\s*\(\s*(?:void)?\s*\)\s*\{/;
   if(!head.test(shader.vertexShader)||!head.test(shader.fragmentShader))return;
   shader.vertexShader=shader.vertexShader.replace(head,`
    attribute float wsFitting16;
    varying float wsPost16;
    void main(){
     wsPost16=wsFitting16;`);
   const relative=mat.isMeshStandardMaterial?'-vViewPosition*mat3(viewMatrix)':'relative';
   shader.fragmentShader=shader.fragmentShader.replace(head,`
    varying float wsPost16;
    uniform vec4 wsPostFocus16;
    uniform vec3 wsPostEye16;
    void main(){
     if(wsPost16>254.5&&wsPostFocus16.w>0.&&distance(wsPostEye16,cameraPosition)<.035){
      vec3 ray16=wsPostFocus16.xyz-wsPostEye16,rel16=${relative};
      float span16=max(.01,dot(ray16,ray16)),t16=dot(ray16,rel16)/span16;
      float depth16=t16*sqrt(span16);
      // Match the follow cone at the eye, then restore even a centred
      // post beyond four metres. Keep everything behind the subject.
      if(t16>=0.&&t16<1.&&depth16<4.){
       float radius16=.62+wsPostFocus16.w*min(1.,1.28*t16);
       float side16=length(rel16-t16*ray16);
       float cover16=max(smoothstep(.72,1.,t16),smoothstep(2.2,4.,depth16));
       cover16=max(cover16,smoothstep(radius16*.76,radius16+.48,side16)*smoothstep(.31,1.18,depth16));
       if(cover16<1.&&cover16<=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))))discard;
      }
     }`)
  }
  function restore(){
   if(defaults)mat.defaultAttributeValues=defaults;else delete mat.defaultAttributeValues
  }
  return {bind,unbind,patch,restore}
 }
 return {register,setup,frame,nearby,dispose(){for(const item of tags.values())item.undo()}}
}
