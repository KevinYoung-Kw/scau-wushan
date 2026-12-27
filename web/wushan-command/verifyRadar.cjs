// Node 24. Run as "node source/verifyRadar.cjs" in a release. To verify a
// source checkout, pass an engine staging directory as the first argument.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Worker}=require('node:worker_threads');
const {createFog,traceFans}=require('./fog.js');
const {physics}=require('./physical.js');
const engine=path.resolve(process.argv[2]||path.join(__dirname,'../engine'));
const get=require(path.join(engine,'base.cjs')).binary;
const source=require('./campusCodec.js').unpackCampus(get('campus.dat'));
const P=physics(source);
const workerFile=path.join(engine,'dist/worlds/campus/fog.worker.js');
const js=process.argv[2]?require(path.join(engine,'node_modules/esbuild')).buildSync({
 entryPoints:[path.join(__dirname,'fog.worker.js')],nodePaths:[path.join(engine,'node_modules')],
 write:false,bundle:true,format:'iife',platform:'browser',target:'es2022',minify:true
}).outputFiles[0].text:fs.readFileSync(workerFile,'utf8');
class Thread{
 constructor(){
  this.t=new Worker("const {parentPort:p}=require('node:worker_threads');const self={postMessage:(value,transfer)=>p.postMessage(value,transfer)};p.on('message',data=>self.onmessage({data}));\n"+js,{eval:true});
  this.t.on('message',data=>this.onmessage({data}));this.t.on('error',err=>this.onerror(err))
 }
 postMessage(m,transfer){this.t.postMessage(m,transfer)}
 terminate(){this.t.terminate()}
}
const eq=[{barrel:1.95,vision:100}];
const units=Array.from({length:48},(_,i)=>({i,t:Number(i>=24),k:0,group:Math.floor(i%24/4),
 x:-669+((i%24)*13)%148,z:-131-((i%24)*29)%95}));
for(const i of [6,12,18,30,36,42]){
 const pos=require('./campusLayout.js').layout.spawns[units[i].t][i%24];
 units[i].x=pos[0];units[i].z=pos[1]
}
const state={s:{time:3,u:units,damage:[]},team:0,group:0,quality:'high'};
const observers=()=>units.filter(u=>u.t===state.team&&!u.dead);
const fog=createFog(P,eq,source,{WorkerCtor:Thread});
const update=()=>fog.update(state,observers());
const wait=async cond=>{
 const at=performance.now();
 while(!cond()){
  if(fog.stats.mode==='fallback')throw Error(fog.stats.reason);
  if(performance.now()-at>10000)throw Error('Worker timed out');
  await new Promise(done=>setTimeout(done,5))
 }
};
let compared=0,peak=0;
async function compare(){
 const count=state.quality==='low'?40:80,obs=observers(),fans=update();
 await wait(()=>!fog.stats.pending);
 assert.equal(fans.size,obs.length);
 const inputs=obs.map(u=>({...u,eye:1.95,radius:100}));
 const expected=traceFans(P,inputs,state.s.damage,count);
 for(let j=0;j<inputs.length;j++){
  const values=fans.get(inputs[j].i).fan;
  assert.equal(values.length,2*count);
  for(let k=0;k<values.length;k++){
   const delta=Math.abs(values[k]-expected[j*2*count+k]);
   peak=Math.max(peak,delta);assert(delta<.002,'Mask mismatch '+delta);
  }
  compared+=count
 }
 return fans.get(obs[0].i).fan.slice()
}
(async()=>{
 try{
  await wait(()=>fog.stats.mode==='bvh');assert(source.byteLength>0);
  // Change side while a request is in flight. The old result must not publish.
  update();state.team=1;const red=update();
  await wait(()=>!fog.stats.pending);assert.equal(red.size,0);assert(fog.stats.discarded>0);
  await compare();state.team=0;const before=await compare();
  const batches=fog.stats.batches;update();assert.equal(fog.stats.pending,false);
  assert.equal(fog.stats.batches,batches);
  const {x,z}=units[0],impact=P.hit(x,P.height(x,z)+1.95,z,x,P.height(x,z+100)+1.55,z+100);
  assert(impact?.solid);state.s.damage=[{...impact,r:2.8,hp:0,id:1}];
  const after=await compare();
  assert(after[41]>before[41]+.1,'Broken patch still blocks its original face');
  state.s.time=0;state.s.damage=[];const restarted=await compare();assert.deepEqual(restarted,before);
  state.quality='low';state.group=5;await compare();
  units[0].dead=5;assert(!update().has(0));
  fog.reset();assert.equal(fog.stats.cache,0);
  for(const options of [{query:'?bvh=0',WorkerCtor:Thread},{WorkerCtor:class{constructor(){throw Error('Blocked')}}}]){
   const backup=createFog(P,eq,source,options);
   assert.equal(backup.stats.mode,options.query?'grid':'fallback');
   for(let n=0;n<10;n++)backup.update(state,observers());
   assert.equal(backup.stats.cache,observers().length);backup.dispose()
  }
  console.log('Radar checks OK',JSON.stringify({compared,peak,stats:fog.stats}))
 }finally{fog.dispose()}
})().catch(err=>{console.error(err);process.exitCode=1})

