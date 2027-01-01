// SPDX-License-Identifier: MIT
import {assetURL} from './assets.js';
import {environment,fieldCues,output,queueVoices,renderVoice,rotor,stereo,voiceKey} from './fieldAudio.js';

// Initialise the output device while the scene is loading. Opening a cold
// device can stall the first camera gesture. Keep the graph empty and the
// context suspended until the player interacts, including on host re-entry.
export function createAudio(P,camera,land,wind){
 let ctx=null,master=null,mix=null,muted=false,disposed=false,loop=null;
 const cue=fieldCues(P,camera,land),buffers={},voices=new Set(),controller=new AbortController();
 const jobs=new Map(),waiting=new Set();
 let cancelWarm=null,channel=null;
 let listenerTime=-1,lastLoop=-100,quiet=false,space=null,lastOrder=-1,receipt=null;
 // Confirm successful dispatches only. A tactile switch and short radio
 // release remain distinct from combat without adding a pitched UI cue.
 function playOrder(mode){
  if(!master||!ctx?.createBuffer||ctx.state!=='running'||muted||disposed||globalThis.document?.hidden)return;
  const t=ctx.currentTime;
  if(t-lastOrder<.23)return;
  lastOrder=t;
  const alert=mode==='alert'||mode==='artillery',smoke=mode==='smoke';
  const target=mode==='target'||mode==='breach';
  const b=ctx.createBuffer(1,3552,16000),a=b.getChannelData(0);
  let seed=alert?11653:target?37349:smoke?96139:129437,body=0,low=0;
  for(let i=0;i<a.length;i++){
   const x=i/16000,q=x-(alert?.106:target?.062:.035);
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;
   const n=seed/2147483648-1;
   body+=.62*(n-body);low+=.16*(body-low);
   let v=(body-low)*(smoke?.065:.128)*Math.exp(-155*x)+low*.265*Math.exp(-67*x);
   if(q>0&&!smoke)v+=(body-low)*(alert?.21:target?.145:.055)*Math.exp(-126*q);
   v+=(body-low)*(smoke?.119:alert?.064:target?.038:.027)*Math.sin(14.3*x)**2*Math.exp(-7*x);
   a[i]=v*Math.min(1,x*2000,(a.length-1-i)/98)
  }
  const src=ctx.createBufferSource();
  src.buffer=b;src.connect(master);receipt=src;
  src.onended=()=>{if(receipt===src)receipt=null};
  src.start(t)
 }
 function open(){
  const AC=globalThis.AudioContext||globalThis.webkitAudioContext;
  if(AC)try{return new AC()}catch{/* Retry from a gesture on restricted devices. */}
  return null
 }
 if(!globalThis.document?.hidden){
  ctx=open();
  if(ctx?.state==='running')ctx.suspend().catch(()=>{})
 }
 // Share one small budget across all decoders. A pending event takes
 // priority over speculative work, but only update() can start a voice.
 function inactive(){return muted||disposed||globalThis.document?.hidden}
 function pauseWarm(){cancelWarm?.();cancelWarm=null}
 function closeChannel(){channel?.port1.close();channel?.port2.close();channel=null}
 function urgent(){
  for(const item of waiting)if(jobs.has(item.key))return item.key
 }
 function schedule(){
  if(cancelWarm||inactive())return;
  // Repeated nested timers are clamped to several milliseconds per slice.
  // Yield between slices of a live cue without paying that delay.
  if(urgent()&&globalThis.MessageChannel){
   if(!channel){channel=new MessageChannel();channel.port1.onmessage=()=>warm()}
   channel.port2.postMessage(0);cancelWarm=closeChannel;
   return
  }
  closeChannel();
  if(!jobs.size)return;
  if(!waiting.size&&globalThis.requestIdleCallback){
   const id=globalThis.requestIdleCallback(warm,{timeout:24});
   cancelWarm=()=>globalThis.cancelIdleCallback?.(id)
  }else{
   const id=setTimeout(warm,0);
   cancelWarm=()=>clearTimeout(id)
  }
 }
 function warm(deadline){
  cancelWarm=null;
  if(inactive()){closeChannel();return}
  const until=performance.now()+1.25;
  for(let n=0;n<24&&jobs.size;n++){
   const key=urgent()??jobs.keys().next().value;
   if(jobs.get(key).next().done)jobs.delete(key);
   if(performance.now()>=until||deadline&&!deadline.didTimeout&&deadline.timeRemaining()<.5)break
  }
  schedule()
 }
 async function load(c,key){
  const res=await fetch(assetURL('sfx/'+key+'.ogg'),{signal:controller.signal});
  if(!res.ok){buffers[key]=null;return}
  if(disposed||ctx!==c)return;
  const data=await res.arrayBuffer();
  if(disposed||ctx!==c)return;
  const buffer=await c.decodeAudioData(data);
  if(disposed||ctx!==c)return;
  buffers[key]=buffer;
  queueVoices(jobs,c,buffer,key);
  if(waiting.size&&!channel)pauseWarm();
  schedule()
 }
 function unlock(){
  if(inactive())return;
  const c=ctx??=open();
  if(!c)return;
  if(!master){
   try{
    master=output(c,c.destination);
    for(const key of ['cannon','explosion','gunshot','heli'])load(c,key).catch(()=>{buffers[key]=null})
   }catch{c.close().catch(()=>{});ctx=master=null;return}
   // Resume even when a just-requested suspension has not yet settled.
   c.resume().catch(()=>{})
  }else if(c.state==='suspended'||c.state==='interrupted')c.resume().catch(()=>{});
  schedule()
 }
 function setMuted(v){
  muted=!!v;
  if(muted)silence();
  else unlock();
  if(master&&ctx)master.gain.setTargetAtTime(muted?0:.62,ctx.currentTime,.018)
 }
 function helicopter({amp=0,cutoff=800,pan=0,rate=1}={}){
  const t=ctx.currentTime;
  if(amp<.009){
   if(loop){
    loop.gain.gain.setTargetAtTime(0,t,.018);
    loop.src.stop(t+.11);loop=null
   }
   return
  }
  if(!loop&&buffers.heli&&amp>.014){
   const src=ctx.createBufferSource(),tone=ctx.createBiquadFilter(),gain=ctx.createGain();
   src.buffer=buffers.heli;src.loop=true;tone.type='lowpass';
   gain.gain.value=0;src.connect(tone);tone.connect(gain);
   loop={src,tone,gain,stereo:stereo(ctx,gain,mix,pan)};
   src.start()
  }
  if(!loop)return;
  loop.gain.gain.setTargetAtTime(amp,t,.105);
  loop.tone.frequency.setTargetAtTime(cutoff,t,.12);
  loop.src.playbackRate.setTargetAtTime(rate,t,.2);
  loop.stereo?.pan.setTargetAtTime(pan,t,.12)
 }
 // Fade the entire old mix, including in-flight reflections, independently
 // from a fresh scene. Scheduled voices and inaudible loops are stopped too.
 function silence(){
  waiting.clear();
  if(inactive())pauseWarm();
  if(receipt){receipt.stop(ctx.currentTime);receipt=null}
  if(space){space.stop(ctx.currentTime);space=null}
  if(mix){
   const t=ctx.currentTime;
   mix.gain.setTargetAtTime(0,t,.004);
   if(loop)helicopter();
   for(const v of voices)try{v.stop(t+.024)}catch{}
   voices.clear();mix=null
  }
  quiet=true;lastLoop=-100
 }
 function reset(){
  silence();cue.reset();listenerTime=-1;quiet=false
 }
 globalThis.document?.addEventListener?.('visibilitychange',()=>{
  if(globalThis.document.hidden)silence();else schedule()
 },{signal:controller.signal});
 function play(a,at,time){
  const b=buffers[a.name];
  if(b===null)return true;
  if(!b||jobs.size&&jobs.has(voiceKey(a)))return false;
  // Decode and preparation can overlap the distance-dependent delay.
  const v=renderVoice(ctx,mix,b,a,Math.max(at,time-a.delay));
  if(v){voices.add(v);v.onended=()=>voices.delete(v)}
  return true
 }
 function update(g,rig){
  const s=g.s;
  if(!master||!ctx||disposed||muted)return;
  if(!s||g.paused||s.win>=0||globalThis.document?.hidden){
   if(!quiet)silence();
   return
  }
  // The first gesture can return before resume() settles. It has no old
  // scene to silence, so leave the first running frame eligible for cues.
  if(ctx.state!=='running'){if(mix)silence();return}
  const time=ctx.currentTime,map=!!g.big;
  const point=map?{x:g.mx,z:g.mz0}:rig;
  if(listenerTime>=0&&(s.time<listenerTime||s.time-listenerTime>1.1)){
   const resuming=quiet;reset();quiet=resuming
  }
  listenerTime=s.time;
  if(!mix){mix=ctx.createGain();mix.connect(master)}
  const events=cue.draw(s,point,map);
  // Do not replay a catch-up burst immediately after unmuting or resuming.
  if(!quiet){
   for(const item of waiting){
    if(time-item.at>1.1||play(item.a,item.at,time))waiting.delete(item)
   }
   for(const a of events){
    if(voices.size+waiting.size>=26)break;
    if(!play(a,time,time)){
     if(!waiting.size)pauseWarm();
     waiting.add({a,at:time,key:voiceKey(a)})
    }
   }
   if(waiting.size)schedule()
  }
  quiet=false;
  if(map&&(loop||space)||time-lastLoop>=.075){
   lastLoop=time;
   helicopter(map?undefined:rotor(s,rig,camera));
   if(map){space?.stop(time);space=null}
   else{
    space??=environment(ctx,mix,land,wind);
    space?.draw(s,rig,camera,time,g.weather)
   }
  }
 }
 function dispose(){
  if(disposed)return;
  disposed=true;controller.abort();reset();jobs.clear();
  for(const key in buffers)delete buffers[key];
  ctx?.close().catch(()=>{});
  ctx=null;master=null
 }
 return {unlock,setMuted,muted:()=>muted,playOrder,update,reset,dispose}
}
