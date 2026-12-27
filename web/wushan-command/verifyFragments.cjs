// Node 24. CPU-only, no renderer, no network, no test files created.
// Usage: node verifyFragments.cjs ../site/physics.bin ../engine/node_modules
'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url'),{registerHooks}=require('node:module')
const folder=process.argv[3]||path.resolve('node_modules')
const threeURL=pathToFileURL(path.resolve(folder,'three/build/three.module.js')).href
const hooks=registerHooks({resolve(specifier,context,next){
  return specifier==='three'?{url:threeURL,shortCircuit:true}:next(specifier,context)
}})
const T=require('three'),{precutCell,precutCount}=require('./precut.js')
const {makeDemolition}=require('./demolition.js')
hooks.deregister()
assert.equal(precutCount,6)
let faces=0
for(let i=0;i<precutCount;i++){
  const {points,indices,skinIndices}=precutCell(i)
  assert(points.every(Number.isFinite)&&points.length%3===0)
  assert(indices.length%3===0&&indices.every(v=>3*v<points.length))
  assert(skinIndices>0&&skinIndices%3===0&&skinIndices<indices.length)
  let volume=0
  const edges=new Map()
  for(let j=0;j<indices.length;j+=3){
    const [x,y,z]=Array.from(indices.subarray(j,j+3),k=>new T.Vector3().fromArray(points,k*3))
    const n=y.clone().sub(x).cross(z.clone().sub(x))
    assert(n.length()>1e-8,'degenerate triangle')
    volume+=x.dot(n)/6
    for(let k=0;k<3;k++){
      const a=indices[j+k],b=indices[j+(k+1)%3],key=Math.min(a,b)*256+Math.max(a,b)
      const edge=edges.get(key)||{count:0,winding:0}
      edge.count++;edge.winding+=a<b?1:-1;edges.set(key,edge)
    }
  }
  assert([...edges.values()].every(e=>e.count===2&&e.winding===0),'open or reversed edge')
  assert(volume>0&&volume<=8)
  faces+=indices.length/3
}
const {physics}=require('./physical.js'),{exercise}=require('./sim.js')
const P=physics(fs.readFileSync(process.argv[2]||path.resolve(__dirname,'../site/physics.bin')))
const B=exercise(P),s=B.init(),a=s.u[1],b=s.u[5]
for(const u of s.u){u.safe=true;if(u!==a&&u!==b)u.dead=1e6}
Object.assign(b,{x:-672,z:-53})
const initial=B.trace(a,b,s),[x,y,z]=initial.end
assert(initial.hit)
function setup(enabled){
  const scene=new T.Scene(),mat=new T.ShaderMaterial({fragmentShader:'void main(){float fog=rangeFog(d);}'})
  const oldCompile=mat.onBeforeCompile,oldKey=mat.customProgramCacheKey
  const sample=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial())
  const caster={level:0,material:0,box:new T.Box3().setFromCenterAndSize(new T.Vector3(x,y,z),new T.Vector3(5,5,5)),mesh:sample}
  const landscape={paints:[mat],groundRevision:0,loaded:[{resident:[caster]}],
     models:{slots:[{visible:{root:sample},record:{bounds:[x-5,z-5,x+5,z+5]}}]}}
  const view={scene,landscape}
  const original=globalThis.location
  globalThis.location={search:enabled?'':'?fragments=0'}
  const update=makeDemolition(view,P)
  if(original===undefined)delete globalThis.location
  else globalThis.location=original
  const shader={uniforms:mat.uniforms,fragmentShader:mat.fragmentShader}
  mat.onBeforeCompile(shader)
  assert(shader.fragmentShader.includes('wsWound(point,lit);'))
  const close={x,z,d:13},wide={x,z,d:124}
  function counts(){
    let near=0,draws=0,total=0,triangles=0
    for(const m of scene.children){
      if(!m.visible)continue
      assert(m.count>0&&m.count<=m.instanceMatrix.count)
      assert(m.instanceMatrix.array.subarray(0,16*m.count).every(Number.isFinite))
      assert(m.geometry.attributes.normal.array.every(Number.isFinite))
      assert(m.boundingSphere&&Number.isFinite(m.boundingSphere.radius))
      if(m.name.startsWith('WS · precut'))near+=m.count
      if(!m.name.endsWith('rebar'))total+=m.count
      draws++;triangles+=m.count*(m.geometry.index?.count??m.geometry.attributes.position.count)/3
    }
    return {near,draws,total,triangles}
  }
  function release(){
    const resources=new Set()
    for(const m of scene.children){resources.add(m);resources.add(m.geometry);resources.add(m.material)}
    if(sample.customDepthMaterial)resources.add(sample.customDepthMaterial)
    let disposed=0
    for(const r of resources)r.addEventListener('dispose',()=>disposed++)
    update.dispose();update.dispose()
    assert.equal(disposed,resources.size)
    assert.equal(scene.children.length,0)
    assert.equal(mat.onBeforeCompile,oldCompile);assert.equal(mat.customProgramCacheKey,oldKey)
    assert(!sample.customDepthMaterial&&mat.uniforms.wsCount===undefined)
    mat.dispose();sample.material.dispose();sample.geometry.dispose()
  }
  return {update,counts,release,close,wide,scene,shader,sample}
}
const on=setup(true),off=setup(false)
const render=(o,state=s,rig=o.close)=>o.update(rig,{s:state},.05)
for(let n=2;n>=0;n--){
  assert(B.fire(s,a,b,true))
  for(let k=0;k<20;k++){
    B.step(s,.05,false)
    render(on);render(off)
  }
  assert.equal(s.damage[0].hp,n)
  assert.equal(b.hp,320)
  assert.equal(on.counts().total,off.counts().total)
  assert(on.counts().near>0&&on.counts().near<=48)
  assert.equal(off.counts().near,0)
  assert.equal(on.shader.uniforms.wsCount.value,1)
}
const after=B.trace(a,b,s)
assert(after.hit&&after.duration>initial.duration)
assert(P.hit(x,y,z-.75,x,y,z+.75)&&!P.hit(x,y,z-.75,x,y,z+.75,s.damage))
const threeHits=on.counts(),fallback=off.counts()
assert(on.sample.customDepthMaterial)
render(on,s,on.wide)
assert.deepEqual(on.counts(),fallback)
render(on);assert.deepEqual(on.counts(),threeHits)
const sig=()=>on.scene.children.map(m=>m.instanceMatrix.array.slice(0,m.count*16))
const first=sig()
on.update.reset()
assert(!on.sample.customDepthMaterial&&on.counts().total===0)
render(on);assert.deepEqual(sig(),first)
const state={time:0,damage:Array.from({length:12},(_,i)=>({...s.damage[0],id:i+1,at:0}))}
render(on,state)
assert.equal(on.counts().near,96);assert(on.counts().draws<=8)
const max=on.counts()
const bench=(damage,frames)=>{
  const times=[],frame={time:0,damage}
  for(let n=0;n<frames+20;n++){
    frame.time=(n%19)*.05
    const start=performance.now();render(on,frame)
    if(n>=20)times.push(performance.now()-start)
  }
  times.sort((a,b)=>a-b)
  return [times[frames/2],times[Math.floor(frames*.95)]].map(x=>+x.toFixed(4))
}
const oneMs=bench([state.damage[0]],200),twelveMs=bench(state.damage,120)
render(on,{time:0,damage:[]})
assert(!on.sample.customDepthMaterial&&on.counts().total===0&&on.shader.uniforms.wsCount.value===0)
render(on)
on.release();off.release()
console.log({precutCount,faces,threeHits,fallback,max,oneMs,twelveMs})
console.log('Closed cells, simulation occlusion, fallback, level of detail, replay, reset and disposal OK')
