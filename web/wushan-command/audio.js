// Authentic Sample-Based Spatial Battlefield Audio Engine (R7)
// Uses real public-domain OGG recordings (cannon, gunshot, explosion, helicopter, jet, tank engine)
// with distance attenuation, air-absorption low-pass filtering, and pitch humanization.
import {assetURL} from './assets.js';

export function createAudio(){
 let ctx=null,master=null,muted=false,loading=false;
 const buffers={};
 const loops={}; // {heli, tank}
 const seenShot=new Set(),seenHit=new Set(),seenAir=new Set(),seenBarrage=new Set(),seenRaid=new Set();
 let lastTick=-1,lastClock=0,budget=0;

 const files={
  cannon:'sfx/cannon.ogg',
  gunshot:'sfx/gunshot.ogg',
  explosion:'sfx/explosion.ogg',
  heli:'sfx/heli.ogg'
 };

 async function loadAll(c){
  if(loading)return;
  loading=true;
  await Promise.all(Object.entries(files).map(async([key,rel])=>{
   try{
    const res=await fetch(assetURL(rel));
    if(!res.ok)return;
    const arr=await res.arrayBuffer();
    buffers[key]=await c.decodeAudioData(arr);
   }catch{}
  }));
 }

 function ensure(){
  if(muted)return null;
  if(!ctx){
   const AC=globalThis.AudioContext||globalThis.webkitAudioContext;
   if(!AC)return null;
   try{
    ctx=new AC();
    master=ctx.createGain();
    master.gain.value=0.52;
    master.connect(ctx.destination);
    loadAll(ctx);
   }catch{ctx=null;return null}
  }
  if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  return ctx.state==='running'?ctx:null;
 }

 function unlock(){ensure()}
 function setMuted(v){
  muted=!!v;
  if(!muted)ensure();
  if(master&&ctx)master.gain.setTargetAtTime(muted?0:0.52,ctx.currentTime,0.04);
 }

 function atten(rig,big,x,z){
  if(!Number.isFinite(x)||!Number.isFinite(z))return {vol:0.18,lp:1800};
  const d=Math.hypot(x-(rig?.x||0),z-(rig?.z||0));
  const camH=big?420:Math.max(14,rig?.d||50);
  const eff=Math.hypot(d,camH*0.55);
  const vol=Math.max(0.03,Math.min(1,1/(1+(eff/125)**1.35)))*(big?0.42:1);
  const lp=Math.max(480,Math.min(14000,12000/(1+eff/140)));
  return {vol,lp};
 }

 function playSample(name,vol,lpFreq,rate=1,maxDur=0,offset=0){
  const c=ensure();
  const buf=buffers[name]||buffers.explosion;
  if(!c||!buf||vol<0.025)return;
  try{
   const src=c.createBufferSource();
   src.buffer=buf;
   src.playbackRate.value=rate*(0.93+Math.random()*0.14);
   const lp=c.createBiquadFilter();
   lp.type='lowpass';lp.frequency.value=lpFreq;
   const g=c.createGain();
   g.gain.value=vol;
   src.connect(lp);lp.connect(g);g.connect(master);
   const dur=maxDur>0?Math.min(maxDur,Math.max(0.1,buf.duration-offset)):undefined;
   src.start(c.currentTime,Math.min(offset,Math.max(0,buf.duration-0.15)),dur);
  }catch{}
 }

 function updateLoop(key,targetVol,lpFreq){
  const c=ctx;
  if(!c||c.state!=='running'||muted||!buffers[key]){
   if(loops[key]&&c)loops[key].gain.gain.setTargetAtTime(0,c.currentTime,0.12);
   return;
  }
  if(!loops[key]&&targetVol>0.015){
   try{
    const src=c.createBufferSource();
    src.buffer=buffers[key];src.loop=true;
    const lp=c.createBiquadFilter();lp.type='lowpass';lp.frequency.value=lpFreq;
    const g=c.createGain();g.gain.value=0.0001;
    src.connect(lp);lp.connect(g);g.connect(master);
    src.start();
    loops[key]={src,lp,gain:g};
   }catch{return}
  }
  if(loops[key]){
   loops[key].lp.frequency.setTargetAtTime(lpFreq,c.currentTime,0.12);
   loops[key].gain.gain.setTargetAtTime(targetVol,c.currentTime,0.15);
  }
 }

 function playOrder(){ /* Keep UI clean, no synthetic beeps */ }
 function reset(){seenShot.clear();seenHit.clear();seenAir.clear();seenBarrage.clear();seenRaid.clear();lastTick=-1}

 function update(g,rig){
  const s=g.s;if(!s)return;
  if(s.time<lastTick||s.time===0&&lastTick>0)reset();
  lastTick=s.time;
  if(muted||!ctx||ctx.state!=='running')return;
  const now=performance.now();
  if(now-lastClock>110){budget=0;lastClock=now}
  const big=!!g.big;

  // 1. Ground weapon fire & explosions
  for(const h of s.fx||[]){
   if(!seenShot.has(h.n)){
    seenShot.add(h.n);
    const u=s.u[h.from];
    if(u&&h.a&&budget<6){
     budget++;
     const a=atten(rig,big,h.a[0],h.a[2]);
     if(u.k===1)playSample('cannon',a.vol*0.82,a.lp,0.96,1.6);
     else if(u.k===3)playSample('gunshot',a.vol*0.58,a.lp,0.78,0.55);
     else playSample('gunshot',a.vol*0.42,a.lp,1.12,0.4);
    }
   }
   if(h.done&&!seenHit.has(h.n)){
    seenHit.add(h.n);
    if(h.b&&budget<7&&(h.blast||h.blocked||h.tag==='rear'||h.tag==='flank')){
     budget++;
     const a=atten(rig,big,h.b[0],h.b[2]);
     playSample('explosion',a.vol*(h.blast?0.95:0.55),a.lp,h.blast?0.88:1.15,2.2);
    }
   }
  }

  // 2. Brigade 155mm artillery & F-16C jet flyby
  for(const b of s.wg?.barrages||[]){
   if(!seenBarrage.has(b.id)){
    seenBarrage.add(b.id);
    playSample('cannon',big?0.45:0.65,1200,0.78,1.8);
   }
  }
  for(const r of s.raids||[]){
   if(!seenRaid.has(r.id)){
    seenRaid.add(r.id);
    playSample('explosion',big?0.36:0.65,3600,1.35,1.4);
   }
  }
  for(const b of s.bursts||[]){
   if(!seenAir.has(b.n)&&budget<6){
    seenAir.add(b.n);budget++;
    const pt=b.aa?b.low:b.high;
    if(pt){
     const a=atten(rig,big,pt[0],pt[2]??pt[1]);
     playSample('gunshot',a.vol*0.62,a.lp,b.aa?0.72:0.9,0.55);
    }
   }
  }

  // 3. Ambient real Helicopter Rotor & Armored Engine Loops (3D street view only)
  if(!big&&!g.paused){
   let heliVol=0,heliLp=800;
   for(const a of [...(s.air||[]),...(s.sky||[])]){
    if(a.k===2||a.mode==='ready'||a.mode==='down')continue;
    const at=atten(rig,false,a.x,a.z);
    if(at.vol>heliVol){heliVol=at.vol;heliLp=at.lp}
   }
   updateLoop('heli',heliVol*0.26,Math.min(heliLp,2400));

   let tankVol=0;
   const followed=rig?.follow>=0?s.u[rig.follow]:null;
   if(followed&&!followed.dead&&followed.k!==2&&rig.d<48){
    tankVol=(followed.v>0.4?0.24:0.1)*Math.max(0,1-rig.d/55);
   }
   updateLoop('tank',tankVol,1200);
  }else{
   updateLoop('heli',0,600);
   updateLoop('tank',0,600);
  }

  if(seenShot.size>240){seenShot.clear();seenHit.clear()}
  if(seenAir.size>160)seenAir.clear();
  if(seenBarrage.size>48)seenBarrage.clear();
 }

 return {unlock,setMuted,muted:()=>muted,playOrder,update,reset};
}
