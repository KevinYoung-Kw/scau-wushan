// SPDX-License-Identifier: MIT
// Node 24. No browser, output device or external requests.
const assert=require('node:assert/strict');
const {fieldCues,placement,rotor}=require('./fieldAudio.js');
const {createAudio}=require('./audio.js');
const rig={x:0,z:0,d:5,angle:0},camera={position:{x:0,y:1,z:0}};
const gun={from:0,to:1,t:1,n:9,a:[-9,1,4],b:[3,1,5],duration:.2};
const state={time:1,win:-1,u:[{k:2},{k:1}],fx:[gun]};
const read=(view,world,point=rig,map=false)=>fieldCues(world,camera).draw(view,point,map);
const [near]=read(state);
assert.equal(near.kind,'gunshot');
assert(near.pan>0&&near.delay>0&&near.delay<.04);
assert(placement({...rig,angle:Math.PI},false,-9,4,1,camera).pan<0);
const [far]=read({...state,fx:[{...gun,a:[-120,1,30]}]});
assert(far.amp<near.amp*.4&&far.cutoff<near.cutoff*.4&&far.delay>near.delay);
const [wall]=read(state,{hit:()=>({solid:true})});
assert(wall.blocked&&wall.amp<.5*near.amp&&wall.cutoff<=1200&&!wall.echo);
const [echo]=read(state,{hit:(x,y,z,X)=>Math.abs(X)>20?{x:11,y:1,z:0,solid:true,ny:0}:null});
assert(echo.echo?.pan<0&&echo.echo.delay>.04&&echo.echo.delay<.1);
const blind={hit:()=>assert.fail('unexpected ray')};
assert(!read(state,blind,rig,true)[0]?.echo);
const invisible={hidden:true,k:2,get foot(){throw Error('hidden foot lookup')}};
assert.deepEqual(read({...state,u:[invisible],air:[invisible],bursts:[{hidden:true}],raids:[{hidden:true,done:true}]},blind),[]);
assert.equal(rotor({air:[{k:0,x:1,z:0,hidden:true}],sky:[{k:2,x:0,z:0}]},rig,camera).amp,0);
const clock=fieldCues();
assert.equal(clock.draw(state,rig).length,1);
assert.equal(clock.draw({...state,time:1.04},rig).length,0);
const impact={...state,time:1.2,fx:[{...gun,done:true,dmg:2}]};
assert.equal(clock.draw(impact,rig)[0].kind,'metal');
assert.equal(clock.draw(impact,rig).length,0);
assert.equal(clock.draw(state,rig).length,1);
assert.deepEqual(read({...impact,u:[{k:2},invisible]},blind),[]);
assert.deepEqual(read({...state,time:2}),[]);
for(const [kind,fields] of [['dirt',{blocked:true}],['wall',{blocked:true,wall:true}],['explosion',{blast:true}]]){
 assert.equal(read({...impact,fx:[{...impact.fx[0],...fields}]})[0].kind,kind)
}
assert.equal(read({...state,fx:Array.from({length:100},(_,n)=>({...gun,n}))}).length,1);
let rays=0;
const salvo=n=>({...state,fx:Array.from({length:96},(_,i)=>({...gun,t:n,n:i+1000*n,a:[i*1.75,1,2+i%3*10]})),time:n});
assert.equal(read(salvo(1),{hit:()=>{rays++}}).length,6);
assert(rays<=8);
const motion=fieldCues();
function moving(time,x,flags=0,hidden=false){
 const u={i:4,k:2,x,z:0,foot:[5,x*100,0,0,14,90,flags],hidden};
 return motion.draw({time,u:[u]},rig)
}
assert(!moving(1,0).length&&!moving(1.1,.4).length);
assert.equal(moving(1.2,.81)[0].kind,'step');
assert(!moving(1.3,9).length);
assert(!moving(1.4,9.3,8192,true).length&&!moving(1.5,8,8192).length);
assert.equal(moving(1.6,7.5,8192)[0].kind,'crawl');
assert(!moving(1.7,7.5,8192).length);

// A painted rubber lane sits above grass in the campus finish archive.
const {footing,environment,rainfall}=require('./fieldAudio.js');
assert.deepEqual(['watchStorm','watchRain','watchFirst','rain','afterrain','clear','dusk','dawn','overcast'].map(rainfall),[.82,.40,0,.42,0,0,0,0,0]);
const land={contacts:{levels:()=>[{id:'deck',y:9},{id:'lawn',y:0}],
 finishes:{at:id=>id==='deck'?'stone':'grass'},roads:{at:()=>10}}};
const p=new Int16Array([0,0,0,10,0,0,0,0,10]);
const ink=new Uint8Array(12);ink.set([0xab,0x57,0x46,0]);
land.loaded=[{resident:[{level:1,material:0,box:{min:{x:0,y:0,z:0},max:{x:10,y:0,z:10}},
 mesh:{position:{x:0,y:0,z:0},scale:{x:1},geometry:{attributes:{position:{array:p},ink:{array:ink}}}}}]}];
assert.equal(footing({height:()=>0},land,1,1),'rubber');
assert.equal(footing({height:()=>0},land,8,8),'grass');
assert.equal(footing({height:()=>9},land,1,1),'stone');
function cadence(v){
 const f=fieldCues(null,camera,land),list=[];
 for(let i=0;i<61;i++){
  const x=v*i/20;
  const u={k:2,i:3,x,z:1,foot:[1,x*100,100,0,v*10,92,0]};
  list.push(...f.draw({time:i/20,u:[u]},rig))
 }
 return list
}
const walk=cadence(1.4),jog=cadence(2.8);
assert.equal(cadence(0).length,0);
assert(walk.length>=4&&walk.length<jog.length);
assert.equal(new Set(walk.map(e=>e.variant)).size,3);
assert.deepEqual(walk,cadence(1.4));
const blasts=[1,2,3,4].map(n=>read({...impact,fx:[{...impact.fx[0],n,blast:true}]})[0]);
assert.equal(new Set(blasts.map(e=>e.variant)).size,4);

let audio,device;
const previous=Object.getOwnPropertyDescriptor(globalThis,'AudioContext'),request=globalThis.fetch;
class Device{
 constructor(){device=this;this.state='running';this.destination={};this.sampleRate=48000;this.currentTime=0;this.voices=[]}
 async suspend(){this.state='suspended'}
 async resume(){this.state='running'}
 async close(){this.state='closed'}
 async decodeAudioData(){return {duration:2}}
 param(){return {setValueAtTime(){},setTargetAtTime(){},linearRampToValueAtTime(){}}}
 createGain(){return {gain:this.param(),connect(){}}}
 createBiquadFilter(){return {frequency:this.param(),connect(){}}}
 createDynamicsCompressor(){return {threshold:{},knee:{},ratio:{},attack:{},release:{},connect(){}}}
 createBufferSource(){
  const v={playbackRate:this.param(),connect(){},start(){},stop(time){this.until=time}};
  this.voices.push(v);return v
 }
}
async function check(){
 try{
  Object.defineProperty(globalThis,'AudioContext',{value:Device,configurable:true});
  globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(2)});
  audio=createAudio(null,camera);audio.unlock();
  await new Promise(resolve=>setImmediate(resolve));
  function update(s,extra={}){device.currentTime+=.1;audio.update({s,...extra},rig)}
  const flying={...state,air:[{x:3,z:2,y:8,k:0}]};
  update(flying);assert.equal(device.voices.length,2);
  const rotor=device.voices.find(v=>v.loop);assert(rotor);
  update(flying,{big:true,mx:0,mz0:0});assert(rotor.until<.32);
  update(flying,{paused:true});assert(device.voices[0].until<.33);
  update(flying);assert.equal(device.voices.length,3);
  audio.setMuted(true);assert(device.voices[2].until<.52);
  update(salvo(3));audio.setMuted(false);update(salvo(3));
  assert.equal(device.voices.length,3,'no backlog on unmute');
  for(let i=4;i<15;i++)update(salvo(i));
  assert.equal(device.voices.length,29,'26 live one-shots');
  audio.reset();assert(device.voices.slice(3).every(v=>v.until<=device.currentTime+.025));
  update(state);assert.equal(device.voices.length,30);
  audio.dispose();audio.dispose();assert.equal(device.state,'closed');
// A moving visible vehicle opens one motor. Hidden rows must not even
  // expose velocity to the mixer. A gust may finish in the background.
  const test=new Device();
  test.createBuffer=(channels,size,rate)=>({duration:size/rate,getChannelData:()=>new Float32Array(size)});
  test.param=()=>({setValueAtTime(){},setTargetAtTime(){},linearRampToValueAtTime(){},cancelScheduledValues(){}});
  const bed=environment(test,{},land,{x:1,z:.3});
  const car={i:7,k:1,x:2,z:3,v:6};
  bed.draw({u:[car],time:1},rig,camera,0);
  assert.equal(test.voices.length,2);
  assert(test.voices[1].loop);
  bed.draw({u:[{i:7,k:1,hidden:true,get v(){throw Error('hidden vehicle lookup')}}],time:1.2},rig,camera,.2);
  assert(test.voices[1].until<.36);
  bed.stop(.4);assert(test.voices[0].until<.5);
  const mixer=createAudio(null,camera);mixer.unlock();
  const radio=device;
  radio.createBuffer=test.createBuffer;
  mixer.playOrder('order');mixer.playOrder('order');
  assert.equal(radio.voices.length,1);
  radio.currentTime=.3;mixer.playOrder('alert');
  assert.equal(radio.voices.length,2);
  mixer.setMuted(true);radio.currentTime=.8;mixer.playOrder('target');
  assert.equal(radio.voices.length,2);
  mixer.dispose();

  console.log('PASS listener, occlusion, early reflection, visibility, rewind, material hits, surface layers, gait, vehicle release, receipt throttle and mute')
 }finally{
  audio?.dispose();globalThis.fetch=request;
  if(previous)Object.defineProperty(globalThis,'AudioContext',previous);else delete globalThis.AudioContext
 }
}
module.exports=check();
