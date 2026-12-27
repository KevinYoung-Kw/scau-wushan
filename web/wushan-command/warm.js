import * as T from 'three';
// Prepare the actual command camera, its visible meshes and the native HDR
// finish. Keep all WebGL state, scene ownership and shader checks intact.
export async function warm(view,draw,status,mark){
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
 const prev=renderer.getRenderTarget(),jobs=[];
 try{
  scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const objects=[];
  scene.traverseVisible(obj=>{
   if(!(obj.isMesh||obj.isLine||obj.isPoints||obj.isSprite)||!obj.layers.test(camera.layers))return;
   if(obj.frustumCulled&&!(obj.isSprite?frustum.intersectsSprite(obj):frustum.intersectsObject(obj)))return;
   if(obj.material?.visible===false)return;
   objects.push(obj)
  });
  // Include one friendly brigade's hidden high-detail meshes. Switching to
  // the follow camera can then reuse the armour, track and infantry programs.
  for(const group of scene.children)if(/^(Field \/ (?:[01] \/ [0-3]$|dust|firing|wreck)|WS · (?:rebar|rubble|precut)|黄河路 · 路缘草簇)/.test(group.name)){
   group.traverse(o=>{if(o.isMesh&&o.material&&!objects.includes(o))objects.push(o)})
  }
  // A read-only traversal avoids attaching the meshes to a second scene.
  const batch=new T.Group();
  batch.traverse=cb=>objects.forEach(cb);
  if(finish)renderer.setRenderTarget(finish.target);
  jobs.push(renderer.compileAsync(batch,camera,scene));
  if(finish){
    for(const key of ['occlusion','threshold','spread','finish']){
     if(!finish[key])continue;
     if(key==='finish')renderer.setRenderTarget(null);
     jobs.push(renderer.compileAsync(finish[key],finish.camera))
    }
  }
 }finally{renderer.setRenderTarget(prev)}
 mark('compiled');
 let finished=0;
 let timer,cancelled=false;
 try{
  await Promise.race([
   Promise.all(jobs.map(async op=>{await op;if(!cancelled)status(90+Math.round(++finished*7/jobs.length),'准备光影与材质')})),
   new Promise(resolve=>timer=setTimeout(resolve,18000))
  ]);
 }finally{clearTimeout(timer);cancelled=true}
 mark('linked');
 draw();
}
