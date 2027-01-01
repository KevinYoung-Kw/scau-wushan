// SPDX-License-Identifier: MIT
import * as T from 'three';
import {makeUnit} from './units.js';
// Standalone game only. The host keeps its original avatar and interactive
// equipment in the scene even in witness mode. Leave their update and
// ownership alone; skip them during this game's draw calls and warmup.
export function exerciseView(view){
 const {scene,player,shade,bindings}=view;
 const omit=new Set([player.root,shade]);
 for(const {mesh,shadow} of bindings.values()){
  if(mesh?.parent===scene)omit.add(mesh);
  if(shadow)omit.add(shadow)
 }
 const watch=o=>{if(o.name.startsWith('participant:'))omit.add(o)};
 scene.children.forEach(watch);
 scene.addEventListener('childadded',e=>watch(e.child));
 scene.addEventListener('childremoved',e=>omit.delete(e.child));
 const render=view.renderScene,hidden=[];
 view.renderScene=function(...args){
  const first=hidden.length;
  try{
   for(const o of omit)if(o?.visible){o.visible=false;hidden.push(o)}
   return render.apply(this,args)
  }finally{while(hidden.length>first)hidden.pop().visible=true}
 };
 return omit
}
// Repeated field models share both geometry and material. Keep distinct
// buffers, material arrays and per-instance layouts eligible for linking.
// Lead with the real HDR map. Three's first PMREM conversion renders now,
// so placing this after the campus queue can block the main thread.
function submissions(objects){
 const seen=new Map(),hdr=[],rest=[];
 for(const o of objects){
  const m=o.material;
  if(!m)continue;
  if(!Array.isArray(m)&&o.isMesh&&!o.isBatchedMesh){
   let layouts=seen.get(m);
   if(!layouts)seen.set(m,layouts=new Map());
   const key=(o.isInstancedMesh?1:0)|(o.instanceColor?2:0)|(o.morphTexture?4:0)|(o.isSkinnedMesh?8:0);
   const mask=1<<key,prior=layouts.get(o.geometry)||0;
   if(prior&mask)continue;
   layouts.set(o.geometry,prior|mask)
  }
  const light=m.envMap;
  if(m.isMeshStandardMaterial&&light?.mapping===T.EquirectangularReflectionMapping)hdr.push(o);
  else rest.push(o)
 }
 return hdr.concat(rest)
}
// Prepare the actual command camera, its visible meshes and the native HDR
// finish. Keep all WebGL state, scene ownership and shader checks intact.
export async function warm(view,draw,status,mark,omit=new Set(),airMaterial,prepareDetails){
 const {renderer,scene,camera,finish}=view;
 const extension=renderer.getContext().getExtension('KHR_parallel_shader_compile');
 if(!extension||!view.renderScene||view.software){draw();return}
 const own=Object.hasOwn(view,'renderScene'),renderScene=view.renderScene;
 let drawn=false;
 // Let the normal scene update its culling, sun and terrain once. Defer just
 // this first GPU submission until the visible shader variants are linked.
 view.renderScene=()=>{drawn=true};
 try{draw()}finally{
  if(own)view.renderScene=renderScene;else delete view.renderScene
 }
 if(!drawn)return;
 mark('cameraPrepared');
 prepareDetails?.();
 let plants;
 const prev=renderer.getRenderTarget(),jobs=[];
 try{
  scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const objects=new Set();
  const collect=obj=>{
   if(!(obj.isMesh||obj.isLine||obj.isPoints||obj.isSprite)||!obj.layers.test(camera.layers))return;
   if(obj.frustumCulled&&!(obj.isSprite?frustum.intersectsSprite(obj):frustum.intersectsObject(obj)))return;
   if(obj.material?.visible===false)return;
   objects.add(obj)
  };
  const prepared=new Set();
  // Aircraft downloads may still be pending. Compile the shared variant
  // using the same material without loading or submitting any geometry.
  if(airMaterial){
   const attributes=new T.BufferGeometry();
   for(const name of ['position','normal','color'])attributes.setAttribute(name,new T.Float32BufferAttribute([],3));
   const sample=new T.Mesh(attributes,airMaterial);
   sample.castShadow=sample.receiveShadow=true;
   objects.add(sample);prepared.add(airMaterial)
  }
  // A building can enter the wide view for the first time far from spawn.
  // Link one copy of each resident material, including named campus sites
  // outside the initial frustum. First zoom must not compile a whole building.
  for(const root of scene.children){
   if(omit.has(root))continue;
   if((root.isGroup&&(!root.name&&root.visible||/^五山[_\s]*·/.test(root.name)))||/^(campus\.crossing\.|Wushan \/ (campus relief|extent|skyline)|Z-20$|UH-1H$|F-16C$)/.test(root.name)){
    root.traverse(o=>{
     if(!o.isMesh||!o.material||prepared.has(o.material))return;
     prepared.add(o.material);objects.add(o)
    })
   }else root.traverseVisible(collect)
  }
  // Include one friendly brigade's hidden high-detail meshes. Switching to
  // the follow camera can then reuse the armour, track and infantry programs.
  for(const group of scene.children)if(/^(Field \/ (?:[01] \/ [0-3]$|dust|firing|wreck|infantry)|WS · (?:rebar|rubble|precut|fallen trunks)|黄河路 · 路缘草簇)/.test(group.name)){
   group.traverse(o=>{if(o.isMesh&&o.material)objects.add(o)})
  }
  // The campus shares the same paint between ordinary pavement and planted
  // borders. Three selects a different program for instanced geometry.
  // Compile both layouts against a real page, without attaching or drawing it.
  const ordered=[...objects];
  const [street,glass,label]=view.landscape?.paints??[];
  const basis=street?.defines?.SITE_FINISH&&ordered.find(m=>m.material===street&&
   !m.isInstancedMesh&&m.geometry?.attributes?.position&&!m.geometry.attributes.normal);
  if(basis){
   // Street labels use a separate shader even when the sign itself is
   // outside the spawn camera. A later jump may expose one immediately.
   if(label?.defines?.LABEL&&!ordered.some(m=>m.material===label)){
    const sign=new T.Mesh(basis.geometry,label);
    sign.receiveShadow=true;
    ordered.unshift(sign)
   }
   if(glass?.defines?.SITE_FINISH&&!ordered.some(m=>m.material===glass)){
    const pane=new T.Mesh(basis.geometry,glass);
    pane.receiveShadow=true;
    ordered.unshift(pane)
   }
   if(view.landscape.aprons&&!ordered.some(m=>m.isInstancedMesh&&m.material===street)){
    plants=new T.InstancedMesh(basis.geometry,street,1);
    plants.receiveShadow=true;plants.castShadow=!view.compact;
    ordered.unshift(plants)
   }
  }
  // A streamed street deck can use the same pavement paint with a
  // normal attribute. Its program is distinct from the flat page and the
  // instanced apron. Submitting it only at first sight stalls a camera cut.
  if(street?.defines?.SITE_FINISH&&!ordered.some(o=>o.material===street&&
    !o.isInstancedMesh&&o.geometry?.attributes?.normal)){
   const layout=new T.BufferGeometry();
   for(const key of ['position','normal'])layout.setAttribute(key,new T.Float32BufferAttribute([],3));
   const deck=new T.Mesh(layout,street);
   deck.receiveShadow=true;
   ordered.push(deck)
  }
  // The first wave in breakthrough is infantry. A tank kept off-scene
  // warms both mesh and instanced-track shaders, including the HDR conversion.
  const example=makeUnit(1,0,1);
  example.root.traverse(o=>{if(o.isMesh)ordered.push(o)});
  // A read-only traversal avoids attaching the meshes to a second scene.
  const batch=new T.Group(),unique=submissions(ordered);
  batch.traverse=cb=>unique.forEach(cb);
  mark('materialsPrepared');
  if(finish)renderer.setRenderTarget(finish.target);
  jobs.push(renderer.compileAsync(batch,camera,scene));
  mark('worldSubmitted');
  if(finish){
    for(const key of ['occlusion','threshold','spread','finish']){
     if(!finish[key])continue;
     if(key==='finish')renderer.setRenderTarget(null);
     jobs.push(renderer.compileAsync(finish[key],finish.camera))
    }
  }
 }finally{renderer.setRenderTarget(prev);plants?.dispose()}
 mark('compiled');
 let finished=0;
 let timer,cancelled=false;
 try{
  await Promise.race([
   Promise.all(jobs.map(async op=>{await op;if(!cancelled)status(90+Math.round(++finished*7/jobs.length),'准备光影与材质')})),
   new Promise(resolve=>timer=setTimeout(()=>{mark('linkTimeout');resolve()},18000))
  ]);
 }finally{clearTimeout(timer);cancelled=true}
 mark('linked');
 draw();
}

// Three checks the status of each material's current program during
// compileAsync. Reflect all linked variants before publishing the site.
// Warm the real programs through Three's ordinary first-use checks.
async function preparePrograms(view,root,signal,active){
 const {renderer,landscape}=view;
 if(!landscape.jobs?.run||!renderer.properties?.get)return;
 const pending=new Set(),seen=new Set();
 function collect(material){
  if(!material||seen.has(material))return;
  seen.add(material);
  const programs=renderer.properties.get(material)?.programs;
  for(const p of programs?.values()??[]){
   if(p.program&&p.getUniforms&&p.isReady)pending.add(p)
  }
 }
 root.traverse(o=>{
  if(Array.isArray(o.material))o.material.forEach(collect);
  else collect(o.material)
 });
 if(!pending.size)return;
 const start=performance.now();
 function* staged(){
  for(const p of pending){
   if(!active())return;
   if(!p.program){pending.delete(p);continue}
   if(!p.isReady())continue;
   p.getUniforms();pending.delete(p);
   yield
  }
 }
 do{
  await landscape.jobs.run(staged(),signal);
  if(!active()||!pending.size||performance.now()-start>=1100)return;
  await new Promise(done=>setTimeout(done,8));
  signal.throwIfAborted()
 }while(active())
}

// In either edition link once, after the detached geometry is finalized.
// The campus keeps drawing the earlier representation until prepare ends.
export function guardSiteLinks(view){
 const sites=view.landscape?.sites;
 if(!sites?.prime||view.software)return;
 const {renderer,camera,scene,finish}=view;
 const {prime,prepare}=sites;
 const ownPrepare=Object.hasOwn(sites,'prepare'),ownPrime=Object.hasOwn(sites,'prime');
 let released=false;
 const active=()=>!released;
 async function stage(root,work,signal){
  const result=await prepare.apply(this,arguments);
  signal.throwIfAborted();
  if(!active())return result;
  const target=renderer.getRenderTarget();
  const face=renderer.getActiveCubeFace?.(),level=renderer.getActiveMipmapLevel?.();
  let linked;
  try{
   if(finish)renderer.setRenderTarget(finish.target);
   linked=renderer.compileAsync(root,camera,scene)
  }finally{renderer.setRenderTarget(target,face,level)}
  await linked;
  signal.throwIfAborted();
  if(active())await preparePrograms(view,root,signal,active);
  signal.throwIfAborted();
  return result
 }
 if(prepare&&renderer?.compileAsync&&renderer.getContext().getExtension('KHR_parallel_shader_compile')){
  sites.prepare=stage
 }
 sites.prime=undefined;
 return ()=>{
  if(released)return;
  released=true;
  if(sites.prepare===stage){if(ownPrepare)sites.prepare=prepare;else delete sites.prepare}
  if(sites.prime===undefined){if(ownPrime)sites.prime=prime;else delete sites.prime}
 }
}
