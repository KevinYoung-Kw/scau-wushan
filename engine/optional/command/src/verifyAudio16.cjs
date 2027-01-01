// SPDX-License-Identifier: MIT
// Node 24. Exercise scheduling without a real output device or network.
const assert=require('node:assert/strict');
const {createAudio}=require('./audio.js');
const {fieldCues,queueVoices,renderVoice,voiceKey}=require('./fieldAudio.js');
const rig={x:0,z:0,d:8,angle:0},camera={position:{x:0,y:1,z:0}};
function buffer(length=48000,rate=32000){
 const samples=new Float32Array(length);
 return {sampleRate:rate,duration:length/rate,getChannelData:()=>samples}
}
let device;
class Device{
 constructor(){
  device=this;this.state='running';this.sampleRate=32000;this.currentTime=0;
  this.destination={};this.count=0;this.started=[];this.closed=0
 }
 async suspend(){this.state='suspended'}
 async resume(){await Promise.resolve();this.state='running'}
 async close(){this.closed++;this.state='closed'}
 async decodeAudioData(){await this.gate;return buffer()}
 createBuffer(channels,n,rate){
  assert.equal(channels,1);this.count++;
  const b=buffer(n,rate);this.first??=b;return b
 }
 param(){return {setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){}}}
 createGain(){return {gain:this.param(),connect(){}}}
 createBiquadFilter(){return {frequency:this.param(),connect(){}}}
 createDynamicsCompressor(){return {threshold:{},knee:{},ratio:{},attack:{},release:{},connect(){}}}
 createBufferSource(){
  const source={playbackRate:this.param(),connect(){},stop(){},start:t=>this.started.push([source.buffer,t])};
  return source
 }
}
function bank(){
 const ctx=new Device(),jobs=new Map(),raw={};
 for(const name of ['cannon','gunshot','explosion','heli'])queueVoices(jobs,ctx,raw[name]=buffer(),name);
 assert.equal(jobs.size,27);assert.equal(ctx.count,0,'lazy allocation');
 const ready=new Map();
 for(const [key,job] of jobs){
  let part=job.next(),slices=1;
  assert(!part.done,'a full layer cannot be computed in one slice');
  while(!part.done){part=job.next();slices++}
  const samples=part.value.getChannelData(0);
  assert(slices*512>=samples.length);
  assert(samples.every(Number.isFinite)&&samples.some(Boolean));
  ready.set(key,part.value)
 }
 function play(name,kind,variant,surface){
  const cue={kind,surface,variant,duration:.3,offset:0,amp:.2,pan:0,rate:1,cutoff:16000};
  const out=renderVoice(ctx,{},raw[name],cue,0);
  assert.equal(out.buffer,ready.get(voiceKey(cue)));
  return out.buffer
 }
 play('cannon','cannon',2);play('gunshot','gunshot',1);
 for(const kind of ['metal','dirt','wall'])play('explosion',kind,1);
 const blasts=new Set();
 for(let i=0;i<4;i++)blasts.add(play('explosion','explosion',i,'grass'));
 assert.equal(blasts.size,4);
 for(let i=0;i<3;i++){
  const steps=new Set(),prone=new Set();
  for(const surface of ['solid','stone','rubber','grass','soil','other']){
   const step=play('gunshot','step',i,surface);
   steps.add(step);prone.add(play('gunshot','crawl',i,surface));
   const samples=step.getChannelData(0),energy=a=>a.reduce((sum,x)=>sum+x*x,0);
   const onset=energy(samples.subarray(0,step.sampleRate*.01))/energy(samples);
   assert(onset<(surface==='grass'||surface==='soil'?.02:.08),'soft first 10ms on '+surface)
  }
  assert.equal(steps.size,5);assert.equal(prone.size,1)
 }
 assert.equal(ctx.count,27,'no further allocation on first use')
 assert.equal(renderVoice(ctx,{}, {duration:1},{kind:'step',offset:0},0),undefined,'never substitute a gunshot')
}
function footsteps(){
 function march(offsets,surface='soil',speed=1.6){
  const eye={position:{x:0,y:1.6,z:0}},cues=fieldCues(null,eye,{contacts:{
   levels:()=>[{id:'floor',y:0}],finishes:{at:()=>surface}
  }}),heard=[];
  for(let i=0;i<=80;i++){
   const time=i/20,x=eye.position.x=time*speed;
   const foot=offsets.flatMap(([dx,z],j)=>[j,Math.round((x+dx)*100),z*100,0,16,100,0]);
   const u={i:1,k:2,x,z:0,foot};
   for(const a of cues.draw({time,u:[u]},rig))heard.push({...a,t:time+a.delay})
  }
  return heard
 }
 const one=[[0,1]],team=[[0,1],[-1.6,2],[2.4,3],[4.6,4]];
 const near=march(one),far=march([[0,8]]),group=march(team);
 assert.equal(near.length,far.length);assert(near.length>5);
 assert(near[0].amp>far[0].amp*2&&near[0].cutoff>far[0].cutoff);
 assert(march(one,'stone')[0].cutoff>near[0].cutoff);
 assert.equal(march([[0,12]]).length,0);
 assert.equal(march(team,'soil',0).length,0);
 assert.equal(new Set(group.map(a=>a.point[2])).size,3,'at most three moving people');
 assert(group.length>near.length&&group.every(a=>a.kind==='step'&&a.surface==='soil'));
 assert.equal(new Set(group.map(a=>a.t)).size,group.length,'distinct contact times');
 assert.deepEqual(group,march(team))
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function lifecycle(){
 const original=new Map(),tasks=new Map(),doc=new EventTarget(),requests=[];
 function replace(name,value){
  if(!original.has(name))original.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
  Object.defineProperty(globalThis,name,{value,configurable:true,writable:true})
 }
 function hide(hidden){doc.hidden=hidden;doc.dispatchEvent(new Event('visibilitychange'))}
 function schedule(fn){
  assert.equal(tasks.size,0,'only one shared callback');
  tasks.set(fn,fn);return fn
 }
 function cancel(id){tasks.delete(id)}
 function next(){
  const fn=tasks.keys().next().value;assert(fn);cancel(fn);fn()
 }
 function drain(){let count=0;while(tasks.size){assert(++count<5000);next()}}
 class Channel{
  constructor(){
   this.port1={close:()=>cancel(this.id)};
   this.port2={close(){},postMessage:()=>{this.id=schedule(()=>this.port1.onmessage())}}
  }
 }
 const g={s:{time:1,win:-1,u:[{k:2},{k:1}],fx:Array.from({length:6},(_,n)=>({
  n,from:-1,to:1,t:.8,duration:.2,done:true,b:[2+n*12,1,3],blast:n<4,dmg:n===4?1:0,blocked:n===5,wall:n===5
 }))}};
 let audio;
 try{
  replace('document',doc);replace('AudioContext',Device);replace('MessageChannel',Channel);
  replace('requestIdleCallback',fn=>schedule(()=>fn({timeRemaining:()=>0})));
  replace('cancelIdleCallback',cancel);
  replace('setTimeout',schedule);replace('clearTimeout',cancel);
  replace('fetch',async(url,{signal})=>{requests.push(signal);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(2)}});
  hide(true);const previous=device;audio=createAudio(null,camera);audio.unlock();
  assert.equal(device,previous);hide(false);assert(!requests.length);
  audio.unlock();
  let release;device.gate=new Promise(resolve=>{release=resolve});
  audio.update(g,rig);await settle();audio.update(g,rig);
  assert.equal(requests.length,4);assert.equal(device.started.length,0);assert.equal(tasks.size,0);
  release();await settle();next();
  assert.equal(device.count,1);audio.update(g,rig);
  assert.equal(device.started.length,0,'no partially populated source');
  drain();assert.equal(device.started.length,0,'preparation has no playback side effects');
  device.currentTime=.18;audio.update(g,rig);audio.update(g,rig);
  assert.equal(device.started.length,6,'retain the first frame through resume and decode exactly once');
  assert(device.first===device.started[0][0],'prioritise the requested layer over speculative work');
  assert(device.started.every(([,t])=>Math.abs(t-.18)<1e-6),'do not add propagation twice');
  audio.dispose();audio.dispose();assert.equal(device.closed,1);
  assert(requests.every(s=>s.aborted));
  for(const action of ['mute','hidden','paused','reset','dispose','expired']){
   audio=createAudio(null,camera);audio.unlock();await settle();
   next();assert.equal(device.count,1,'cooperate even when idle budget is exhausted');
   audio.update(g,rig);next();
   if(action==='mute')audio.setMuted(true);
   if(action==='hidden')hide(true);
   if(action==='paused')audio.update({...g,paused:true},rig);
   if(action==='reset')audio.reset();
   if(action==='dispose')audio.dispose();
   if(action==='expired')device.currentTime=1.2;
   if(['mute','hidden','dispose'].includes(action))assert(!tasks.size);
   if(action==='mute')audio.setMuted(false);
   if(action==='hidden')hide(false);
   drain();await settle();
   audio.update({...g,s:{...g.s,time:1.05,fx:[]}},rig);
   assert.equal(device.started.length,0,action+' must clear pending cues');
   audio.dispose();assert.equal(tasks.size,0)
  }
  audio=createAudio(null,camera);audio.unlock();await settle();
  let batch;
  for(let i=0;i<6;i++){
   const time=1+i*.05;
   batch={s:{...g.s,time,fx:g.s.fx.map(f=>({...f,t:time-.2,n:f.n+i*8}))}};
   audio.update(batch,rig)
  }
  drain();audio.update(batch,rig);
  assert.equal(device.started.length,26,'queued and active voices share the same limit');
  audio.dispose();
  audio=createAudio(null,camera);audio.unlock();
  device.gate=new Promise(resolve=>{release=resolve});
  await settle();audio.update(g,rig);audio.dispose();release();await settle();
  assert(!tasks.size&&!device.count&&!device.started.length,'late decode after exit');
  replace('requestIdleCallback',undefined);replace('MessageChannel',undefined);
  audio=createAudio(null,camera);audio.unlock();await settle();audio.update(g,rig);
  drain();audio.update(g,rig);assert.equal(device.started.length,6);
  audio.dispose();
  audio=createAudio(null,camera);audio.unlock();await settle();audio.dispose();
  assert(!tasks.size,'cancel fallback timer');
  console.log('PASS 27 audio layers, sliced idle and timer paths, first-event priority, visibility and teardown')
 }finally{
  audio?.dispose();
  for(const [name,descriptor] of original){
   if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]
  }
 }
}
bank();footsteps();
module.exports=lifecycle();
