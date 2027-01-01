// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const T=require('three');
const {warm}=require('./warm.js');
const {releaseUnitAssets}=require('./units.js');
module.exports=async function verifyWarm15(){
 await verifySitePrograms();
 const scene=new T.Scene(),camera=new T.PerspectiveCamera();
 const plain=new T.MeshStandardMaterial(),lit=new T.MeshStandardMaterial();
 lit.envMap=new T.Texture();lit.envMap.mapping=T.EquirectangularReflectionMapping;
 const geometry=new T.BoxGeometry(),second=geometry.clone();
 const field=new T.Group();field.name='Field / infantry verification';
 const object=new T.Mesh(geometry,plain),mirror=new T.Mesh(geometry,plain),other=new T.Mesh(second,plain);
 const instances=new T.InstancedMesh(geometry,plain,1),colors=new T.InstancedMesh(geometry,plain,1);
 colors.setColorAt(0,new T.Color(1,0,0));
 const hull=new T.Mesh(geometry,lit);
 for(const o of [object,mirror,other,instances,colors,hull]){o.frustumCulled=false;field.add(o)}
 const omitted=new T.Group(),excluded=new T.Mesh(geometry,plain);
 excluded.frustumCulled=false;omitted.add(excluded);scene.add(field,omitted);
 const target={},initial={};
 let active=initial,submissions=[],frames=0,cameras=0,drains=0,supported=true,fail=false;
 const renderer={
  getContext:()=>({getExtension:()=>supported}),
  getRenderTarget:()=>active,setRenderTarget:value=>{active=value},
  compileAsync(batch){
   assert.equal(active,target);
   if(fail)throw Error('compile refused');
   batch.traverse(m=>{if(m.material===lit||m.material===plain)submissions.push(m)});
   return Promise.resolve()
  }
 };
 const view={renderer,scene,camera,finish:{target},renderScene(){frames++}};
 const original=view.renderScene;
 const marks=[],draw=()=>{cameras++;view.renderScene()};
 const run=()=>warm(view,draw,()=>{},name=>marks.push(name),new Set([omitted]),undefined,()=>{drains++});
 try{
  await run();
  assert.equal(view.renderScene,original);assert.equal(active,initial);
  assert.equal(frames,1);assert.equal(cameras,2);assert.equal(drains,1);
  assert.equal(submissions[0],hull);
  assert.equal(submissions.filter(m=>[object,mirror].includes(m)).length,1);
  for(const o of [other,instances,colors])assert(submissions.includes(o));
  assert(!submissions.includes(excluded));
  assert.deepEqual(field.children,[object,mirror,other,instances,colors,hull]);
  assert.deepEqual(marks,['cameraPrepared','materialsPrepared','worldSubmitted','compiled','linked']);
  fail=true;await assert.rejects(run(),/compile refused/);
  assert.equal(view.renderScene,original);assert.equal(active,initial);
  supported=false;await run();
  assert.equal(frames,2);assert.equal(cameras,4);assert.equal(drains,2);
  supported=true;view.software=true;await run();
  assert.equal(frames,3);assert.equal(active,initial);
  // The streamed road at the first Huashan camera cut has normals even
  // though its initial sibling and the instanced apron do not.
  const road=new T.MeshBasicMaterial(),glass=new T.MeshBasicMaterial();
  road.defines=glass.defines={SITE_FINISH:1};
  const page=new T.BufferGeometry();
  page.setAttribute('position',new T.Float32BufferAttribute([0,0,-2,1,0,-2,0,1,-2],3));
  const source=new T.Mesh(page,road);
  source.frustumCulled=false;scene.add(source);
  const label=new T.MeshBasicMaterial();label.defines={LABEL:1};
  view.landscape={paints:[road,glass,label],aprons:{}};
  const batch=[],signs=[];
  renderer.compileAsync=group=>{group.traverse(o=>{if(o.material===road)batch.push(o);if(o.material===label)signs.push(o)});return Promise.resolve()};
  view.software=false;await run();
  assert.equal(batch.length,3);
  assert.equal(signs.length,1);assert.equal(signs[0].geometry,page);assert(!signs[0].parent);
  assert(batch.includes(source));
  assert(batch.some(o=>o.isInstancedMesh&&!o.geometry.attributes.normal));
  assert(batch.some(o=>!o.isInstancedMesh&&o.geometry.attributes.normal&&!o.parent));
  assert.equal(page.attributes.normal,undefined);
  assert.equal(source.parent,scene);
  page.dispose();road.dispose();glass.dispose();label.dispose();
  console.log('PASS geometry and instance variants, HDR order, omitted meshes, fallback and cleanup')
 }finally{
  for(const x of [instances,colors,geometry,second,plain,lit.envMap,lit])x.dispose();
  releaseUnitAssets()
 }
}

async function verifySitePrograms(){
 const {guardSiteLinks}=require('./warm.js');
 const scene={},camera={},target={},hdr={},work={},oldPrime=async()=>{};
 const events=[],a={},b={},signal=new AbortController().signal;
 const ready={program:{},isReady:()=>true,getUniforms:()=>events.push('ready')};
 let polls=0;
 const later={program:{},isReady:()=>++polls>1,getUniforms:()=>events.push('later')};
 const gone={program:undefined,isReady:()=>assert.fail('disposed')};
 const root={traverse(f){f({material:a});f({material:[b,a]});f({})}};
 const props=new Map([[a,{programs:new Map([[0,ready],[1,later]])}],
  [b,{programs:new Map([[0,gone],[1,ready]])}]]);
 let actual=target,parallel=true,fail,releaseWhileLinking;
 const renderer={getContext:()=>({getExtension:()=>parallel}),
  getRenderTarget:()=>actual,getActiveCubeFace:()=>3,getActiveMipmapLevel:()=>2,
  setRenderTarget(t,face,mip){actual=t;if(t===target)assert.deepEqual([face,mip],[3,2])},
  properties:props,
  compileAsync(group,eye,world){
   assert.equal(group,root);assert.equal(eye,camera);assert.equal(world,scene);
   assert.equal(actual,hdr);events.push('compile');
   if(fail)throw fail;
   return Promise.resolve().then(()=>{assert.equal(actual,target);releaseWhileLinking?.()})
  }};
 const proto={async prepare(model,queue,token,arrival){
  assert.equal(this,sites);assert.equal(model,root);assert.equal(queue,work);
  assert.equal(arrival,true);token.throwIfAborted();events.push('prepare');return 42
 }};
 const sites=Object.assign(Object.create(proto),{prime:oldPrime});
 const jobs={async run(task,token){for(const _ of task){token.throwIfAborted();events.push('step')}}};
 const view={renderer,scene,camera,finish:{target:hdr},landscape:{sites,jobs}};
 const go=()=>sites.prepare(root,work,signal,true);
 const release=guardSiteLinks(view);
 assert.equal(sites.prime,undefined);assert.equal(await go(),42);
 assert.deepEqual(events,['prepare','compile','ready','step','later','step']);
 const stopped=new AbortController();stopped.abort();
 await assert.rejects(sites.prepare(root,work,stopped.signal,true),{name:'AbortError'});
 fail=new Error('compile error');
 await assert.rejects(go(),fail);assert.equal(actual,target);fail=null;
 const read=ready.getUniforms;
 ready.getUniforms=()=>{throw new Error('program diagnostics')};
 await assert.rejects(go(),/program diagnostics/);ready.getUniforms=read;
 events.length=0;releaseWhileLinking=release;
 assert.equal(await go(),42);assert.deepEqual(events,['prepare','compile']);
 release();assert.equal(sites.prime,oldPrime);assert(!Object.hasOwn(sites,'prepare'));
 const second=guardSiteLinks(view),owner=async()=>{};
 sites.prepare=owner;sites.prime=owner;second();
 assert.equal(sites.prepare,owner);assert.equal(sites.prime,owner);
 parallel=false;
 const fallback=guardSiteLinks(view);assert.equal(sites.prepare,owner);fallback();
 assert.equal(guardSiteLinks({...view,software:true}),undefined)
}
