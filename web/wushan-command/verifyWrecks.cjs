// Node 24. Pass the engine source directory with node_modules/three, plus
// optional path to physics.bin. No browser, GL context or output files.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {registerHooks}=require('node:module'),{pathToFileURL}=require('node:url');
const engine=path.resolve(process.argv[2]||path.join(__dirname,'../engine'));
const three=pathToFileURL(path.join(engine,'node_modules/three/build/three.module.js')).href;
registerHooks({resolve(specifier,ctx,next){
  return specifier==='three'?{url:three,shortCircuit:true}:next(specifier,ctx);
}});
const T=require('three'),{makeFX}=require('./vfx.js'),{physics}=require('./physical.js'),{exercise}=require('./sim.js');
const {knownWreck}=require('./wrecks.js');
const P=physics(fs.readFileSync(process.argv[3]||path.resolve(engine,'../site/physics.bin')));
const B=exercise(P),live=B.init();
const scene=new T.Scene(),view={scene,camera:new T.PerspectiveCamera(),witness:{eye:[-613,10,-146],target:[-608,4,-130]}};
const fx=makeFX(view,P),stats=fx.wreckStats;
const game={s:live,team:0,quality:'high',lab:false,paused:true};
const dust=scene.getObjectByName('Field / dust'),fire=scene.getObjectByName('Field / firing');
function draw(s,reset=false){
  game.s=s;fx({},game,.05,reset);
  let n=0;
  for(const m of scene.children)if(m.visible){
    if(m.isInstancedMesh){
      n+=m.count;
      assert(m.count<=m.instanceMatrix.count);
      for(const a of [m.instanceMatrix,m.instanceColor])
        assert(a.array.subarray(0,m.count*a.itemSize).every(Number.isFinite));
      assert(m.geometry.attributes.position.array.every(Number.isFinite));
    }else{
      for(const a of Object.values(m.geometry.attributes))
        assert(a.array.subarray(0,m.geometry.drawRange.count/6*4*a.itemSize).every(Number.isFinite));
    }
  }
  assert.equal(n,stats.visible);
}
draw(live);assert.equal(stats.visible,0);
const enemy=live.u[5],blue=live.u[1];
for(const u of live.u){u.safe=true;if(u!==blue&&u!==enemy)u.dead=1e6}
Object.assign(enemy,{x:-608,z:-130,hp:1});
B.sight(live);assert(B.fire(live,blue,enemy,true));
for(let i=0;i<24;i++)B.step(live,.05,false);
assert.equal(live.wrecks.length,1);
const wreck=live.wrecks[0];
assert.equal(wreck.k,1);assert.equal(wreck.seen,3);
const alone={...live,fx:[],time:wreck.at+3};
draw(alone);assert.equal(stats.visible,1);assert.equal(stats.burning,1);assert(fire.visible&&dust.visible);
const frozen=fire.geometry.attributes.position.array.slice();
draw(alone);assert.deepEqual(fire.geometry.attributes.position.array,frozen);
const redacted=B.perspective(alone,0);
draw(redacted);assert.equal(stats.visible,1);
wreck.seen=2;
assert(!knownWreck(alone,0,wreck));assert(knownWreck(alone,1,wreck));
assert(!knownWreck(alone,0,{...wreck,seen:undefined}));
draw(alone);assert.equal(stats.visible,0);assert(!fire.visible&&!dust.visible);
draw(B.perspective(alone,0));assert.equal(stats.visible,0);
game.team=1;draw(B.perspective(alone,1));assert.equal(stats.visible,1);
game.team=0;draw(alone);assert.equal(stats.visible,0);
B.sight(live);assert.equal(wreck.seen,3);draw(alone);assert.equal(stats.visible,1);
draw({...alone,time:wreck.at+19});assert(!stats.burning&&stats.smoking&&!fire.visible);
draw({...alone,time:wreck.at+55});assert(!stats.smoking&&stats.visible===1);
const crowd=Array.from({length:95},(_,i)=>({...wreck,x:-617+(i%8)*3,z:-135+Math.floor(i/8)*4,
  id:i+1,k:[0,1,3][i%3],yaw:.51*i}));
const many={...alone,wrecks:crowd};
draw(many);assert.equal(stats.visible,40);assert(stats.close<=8&&stats.batches<=6&&stats.smoking<=12);
const detailed=stats.close,meshTotal=scene.children.length;
const triangles={};
for(const m of scene.children)if(m.isInstancedMesh){
  const g=m.geometry,a=g.attributes.position,normal=g.attributes.normal;
  triangles[m.name]=a.count/3;
  assert(a.count/3<(m.name.endsWith('close')?3400:400));
  for(let i=0;i<normal.count;i++)assert(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))>.999);
}
view.witness.eye=[-613,126,-146];draw(many);assert.equal(stats.close,0);assert(stats.visible>0);
view.witness.eye=[-613,10,-146];game.quality='low';draw(many);
assert.equal(stats.visible,20);assert(stats.close<=3&&stats.smoking<=5);
game.lab=true;draw(many);assert.equal(stats.visible,0);
game.lab=false;draw(B.init(),true);assert.equal(stats.visible,0);assert(!dust.visible&&!fire.visible);
for(let i=0;i<90;i++)draw({...many,time:wreck.at+i/10});
assert.equal(meshTotal,scene.children.length);
const objects=[...new Set(scene.children.flatMap(m=>[m.geometry,m.material,m.material.map,m.isInstancedMesh?m:null]).filter(Boolean))];
let freed=0;for(const o of objects)o.addEventListener('dispose',()=>freed++);
fx.dispose();fx.dispose();assert.equal(scene.children.length,0);assert.equal(freed,objects.length);
globalThis.location={search:'?wrecks=0'};
const off=makeFX(view,P);game.s=many;off({},game,.05);
assert.equal(scene.children.length,2);assert(scene.children.every(m=>!m.visible));
off.dispose();
console.log('Wreck checks passed. Close models',detailed,'released resources',freed,triangles);
