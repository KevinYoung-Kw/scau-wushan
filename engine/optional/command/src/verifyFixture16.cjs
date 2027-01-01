// SPDX-License-Identifier: MIT
// Standalone Node test. Two draws share a site material. A separate apron
// packs road, a raised cabinet and a kerb into one unindexed vertex stream.
const assert=require('node:assert/strict');

module.exports=async()=>{
 const T=await import('three'),{sceneryFade}=await import('./sceneryFade.js');
 const root=new T.Group(),shared=new T.MeshStandardMaterial(),paint=new T.ShaderMaterial({
  vertexShader:'varying vec3 relative; void main(){ relative=position; gl_Position=vec4(position,1.); }',
  fragmentShader:'varying vec3 relative; void main(){ gl_FragColor=vec4(relative,1.); }'
 });
 root.position.set(14,-3,22);
 paint.defaultAttributeValues.paneCorner=[0];
 const wall=new T.Mesh(new T.BoxGeometry(7,8,.2),shared),g=new T.BufferGeometry();
 // Only the first post is live. The retired post still has vertices.
 const p=new Float32Array(720*3),base=new T.BoxGeometry(.2,.2,.2).translate(0,.1,0);
 for(const i of [0,360]){
  p.set(base.attributes.position.array,3*i);
  for(let k=i;k<i+360;k++)p[3*k]+=i?3:0
 }
 g.setAttribute('position',new T.BufferAttribute(p,3));
 g.setAttribute('color',new T.BufferAttribute(new Uint8Array(720*3),3,true));
 g.setIndex(base.index.clone());
 const mast=new T.Mesh(g,shared);mast.name='test-lamp-1';
 root.add(wall,mast);
 function box(x,y,w=.2){return new T.BoxGeometry(w,.26,.2).translate(x,y,0).toNonIndexed().attributes.position.array}
 function batch(parts){
  const group=new T.Group(),geo=new T.BufferGeometry(),vertices=[],ink=[];
  for(const [a,finish=105] of parts){
   for(const n of a)vertices.push(Math.round(n*500));
   for(let i=0;i<a.length;i+=3)ink.push(100,110,120,finish)
  }
  geo.setAttribute('position',new T.BufferAttribute(new Int16Array(vertices),3));
  geo.setAttribute('ink',new T.BufferAttribute(new Uint8Array(ink),4,true));
  const mesh=new T.Mesh(geo,paint);mesh.scale.setScalar(.002);
  group.position.copy(root.position);group.add(mesh);
  return {area:new T.Box3().setFromObject(group),group,geo}
 }
 const road=[box(0,0,10),107],cabinet=[box(.1,2.6)],kerb=[box(0,.25)];
 const mixed=()=>batch([road,cabinet,kerb]);
 const negative=[
  batch([[box(0,2.6,0)]]), // Flat wall, same finish, inside the envelope.
  batch([kerb]),batch([[box(.49,2.6)]]), // Low fitting and crossing rail.
  batch([[box(.1,2.6),107]]),batch([[box(3.1,2.6)]]) // Wrong finish and inactive post.
 ];
 const first=mixed(),batches=[first,...negative],slots=[{}],props=new Map();
 const sites={prepare(o,value){assert.equal(this,sites);assert.equal(o,root);return value}};
 const camera=new T.PerspectiveCamera(),renderer={domElement:new T.EventDispatcher(),getContext:()=>({}),
  properties:{get(m){if(!props.has(m))props.set(m,{uniforms:{host:{value:1}}});return props.get(m)}}};
 const view={camera,renderer,landscape:{sites,models:{slots},paints:[paint],aprons:{batches}}};
 const saved=sites.prepare,host=shader=>{shader.uniforms.host={value:1}},key=()=>'host';
 const defaults=paint.defaultAttributeValues;
 for(const m of [shared,paint]){m.onBeforeCompile=host;m.customProgramCacheKey=key}
 function marked(row){
  const tag=row.geo.attributes.wsFitting16;
  assert(tag);
  assert.deepEqual(tag.array,new Uint8Array(108).fill(255,36,72));
  assert.equal(row.group.children[0].material,paint);
  assert.equal(row.geo.index,null);
  return tag
 }
 for(let pass=0;pass<2;pass++){
  const row=batches[0],positions=row.geo.attributes.position.array.slice(),ink=row.geo.attributes.ink.array.slice();
  camera.position.set(14,-.4,42);view.commandFocus=[14,-.4,14,3];
  const calls=[],layer=sceneryFade(view,{value:0},{},{bindSite:m=>calls.push(m)});
  assert.equal(sites.prepare(root,71),71);
  assert.equal(sites.prepare(root,72),72);
  slots[0].visible={root};layer.connect();
  assert.deepEqual(calls,[shared]);
  assert.equal(wall.geometry.attributes.wsFitting16,undefined);
  assert.deepEqual(g.attributes.wsFitting16.array,new Uint8Array(720).fill(255,0,360));
  assert.equal(row.geo.attributes.wsFitting16,undefined,'defer distant apron inspection');
  camera.position.z=23;layer.connect();
  const marker=marked(row),version=marker.version;
  layer.connect();assert.equal(marked(row),marker);assert.equal(marker.version,version);
  for(const no of negative)assert.equal(no.geo.attributes.wsFitting16,undefined);
  for(const mat of [shared,paint]){
   const source=mat===shared?T.ShaderLib.standard:paint;
   const shader={vertexShader:source.vertexShader,fragmentShader:source.fragmentShader,uniforms:{}};
   mat.onBeforeCompile(shader,renderer);
   assert.equal(shader.uniforms.host.value,1);
   assert.match(shader.vertexShader,/wsFitting16/);
   assert.match(shader.fragmentShader,/wsPostFocus16/);
   assert.match(shader.fragmentShader,mat===shared?/vViewPosition/:/relative/);
   assert.match(shader.fragmentShader,/distance\(wsPostEye16,cameraPosition\)/);
   assert.equal((shader.fragmentShader.match(/void\s+main\s*\(/g)||[]).length,1);
   assert.equal(mat.transparent,false);
   assert.deepEqual(mat.defaultAttributeValues.wsFitting16,[0]);
   const cached=props.get(mat).uniforms;
   assert.equal(shader.uniforms.wsPostFocus16,cached.wsPostFocus16);
   assert.equal(cached.wsPostFocus16.value.w,3);
   assert.deepEqual(cached.wsPostEye16.value,camera.position)
  }
  view.commandFocus=null;layer.connect();
  assert.equal(paint.uniforms.wsPostFocus16.value.w,0);
  batches[0]=mixed();layer.connect();
  assert.equal(batches[0].geo.attributes.wsFitting16,undefined);
  view.commandFocus=[14,-.4,14,2];layer.connect();marked(batches[0]);
  assert.equal(paint.uniforms.wsPostFocus16.value.w,2);
  if(pass)shared.dispose();
  layer.dispose();
  for(const geo of [row.geo,batches[0].geo,g])assert.equal(geo.attributes.wsFitting16,undefined);
  assert.deepEqual(row.geo.attributes.position.array,positions);
  assert.deepEqual(row.geo.attributes.ink.array,ink);
  assert.equal(sites.prepare,saved);
  assert.equal(paint.defaultAttributeValues,defaults);
  assert.equal(shared.defaultAttributeValues,undefined);
  assert.equal(paint.uniforms.wsPostFocus16,undefined);
  for(const m of [shared,paint]){
   assert.equal(m.onBeforeCompile,host);
   assert.equal(m.customProgramCacheKey,key);
   assert.deepEqual(props.get(m).uniforms,{host:{value:1}})
  }
 }
};
