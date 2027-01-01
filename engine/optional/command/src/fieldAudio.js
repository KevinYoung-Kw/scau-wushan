// SPDX-License-Identifier: MIT
// Game and recorder both load this file, the latter as a standalone Blob.
// All positions, including terrain changes, come from the current render view.
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const unit=n=>(Math.imul(n|0,1597334677)>>>0)/4294967296;
const speed=343;
export function placement(rig,map,x,z,y,camera){
 if(!Number.isFinite(x)||!Number.isFinite(z))return {gain:0,pan:0,cutoff:1000};
 const a=rig?.angle||0,d=map?430:Math.max(3,rig?.d||12);
 const eye=map?null:camera?.position;
 const dx=x-(eye?.x??rig?.x??0),dz=z-(eye?.z??rig?.z??0);
 const dy=Number.isFinite(eye?.y)&&Number.isFinite(y)?y-eye.y:d*.54;
 const r=Math.hypot(dx,dz,dy);
 // Three's camera right is forward cross world-up. At arm's length, leave
 // the opposite ear some signal even when a source crosses the microphone.
 const lateral=map?dx:-Math.cos(a)*dx+Math.sin(a)*dz;
 const rear=!map&&Math.sin(a)*dx+Math.cos(a)*dz<0;
 const pan=clamp(lateral/Math.max(5,r),-.94,.94)*(map?.52:.9);
 const gain=(map?.37:1)/(1+(r/66)**1.43);
 const cutoff=Math.max(480,16200/(1+(r/49)**1.36))*(rear?.75:1);
 return {gain,pan,cutoff,r}
}

// One direct ray per shortlisted voice. A lateral probe gives a single
// first reflection from a nearby facade, never a feedback loop.
function room(P,camera,rig,s,cue,loud){
 const eye=camera?.position;
 if(!P?.hit||!eye||cue.r>165||cue.r<1)return;
 const {x,y,z}=eye,[X,Y,Z]=cue.point;
 if(!Number.isFinite(X+Y+Z+x+y+z))return;
 const k=1-.24/cue.r;
 const h=P.hit(x,y,z,x+(X-x)*k,y+(Y-y)*k,z+(Z-z)*k,s.damage);
 if(h){
  cue.blocked=true;cue.cutoff=Math.min(cue.cutoff,h.solid?1150:1650);
  cue.amp*=h.solid?.39:.52;cue.pan*=.76
 }
 if(!loud||cue.blocked||cue.r>82||cue.amp<.06)return;
 const a=rig.angle||0,sign=cue.pan>0?-1:1;
 const w=P.hit(x,y,z,x-26*sign*Math.cos(a),y,z+26*sign*Math.sin(a),s.damage);
 if(!w?.solid||Math.abs(w.ny)>.55)return;
 const side=Math.hypot(w.x-x,w.z-z);
 const extra=side+Math.hypot(w.x-X,w.y-Y,w.z-Z)-cue.r;
 if(!Number.isFinite(extra)||extra<3||extra>54)return;
 cue.echo={delay:extra/speed,pan:sign*.62,level:.29/(1+side/21)}
}

// The finish map describes support layers. A painted track can sit above a
// grass finish, so check the same horizontal rubber faces as trackDetails.
const lanes=new WeakMap(),red=new Set([0xab5746,0xbb5842,0xaf4937,0xc6634b]);
function rubber(land,x,z,y){
 if(!land?.loaded)return false;
 for(const page of land.loaded)for(const part of page.resident||[]){
  const b=part.box;
  if(!b||part.material!==0||part.level>1||x<b.min.x||x>b.max.x||z<b.min.z||z>b.max.z||
   y<b.min.y-.3||y>b.max.y+.3)continue;
  const mesh=part.mesh,g=mesh?.geometry,p=g?.attributes?.position?.array,c=g?.attributes?.ink?.array;
  if(!(p instanceof Int16Array)||!(c instanceof Uint8Array))continue;
  let list=lanes.get(p);
  if(!list){
   list=[];lanes.set(p,list);
   for(let i=0,j=0;i+8<p.length;i+=9,j+=12){
    if(c[j+3]||p[i+1]!==p[i+4]||p[i+1]!==p[i+7])continue;
    if(red.has((c[j]<<16)|(c[j+1]<<8)|c[j+2]))list.push(i)
   }
  }
  if(!list.length)continue;
  const o=mesh.position,k=mesh.scale.x;
  for(const i of list){
   if(Math.abs(o.y+p[i+1]*k-y)>.3)continue;
   const X=(x-o.x)/k-p[i],Z=(z-o.z)/k-p[i+2];
   const a=p[i+3]-p[i],b=p[i+5]-p[i+2],d=p[i+6]-p[i],e=p[i+8]-p[i+2],m=a*e-b*d;
   if(!m)continue;
   const u=(X*e-Z*d)/m,v=(Z*a-X*b)/m;
   if(u>=0&&v>=0&&u+v<=1)return true
  }
 }
 return false
}
export function footing(P,land,x,z){
 const data=land?.contacts;
 if(!data)return 'solid';
 const y=P?.height?.(x,z)??data.height?.(x,z)??0;
 if(rubber(land,x,z,y))return 'rubber';
 let gap=Infinity,host;
 for(const level of data.levels?.(x,z)??[]){
  const d=Math.abs(level.y-y);
  if(d<gap){gap=d;host=level.id}
 }
 const material=host&&data.finishes?.at(host,x,z);
 if(material)return material;
 const cost=data.roads?.at?.(x,z)&63;
 return cost>=27&&!host?'soil':'solid'
}

// Track just three nearby walkers. Use the slot phase and half the leg
// cycle from crowd / trooperIK, without importing the renderer in replays.
function steps(){
 let last=[],next=-1;
 function reset(){last.length=0;next=-1}
 function draw(s,rig,camera,emit){
  if(!rig||rig.d>21||!s.u){reset();return}
  if(s.time<next)return;
  next=s.time+.082;
  const eye=camera?.position||rig,near=[];
  for(const u of s.u){
   if(!u||u.hidden||u.dead||u.out||u.k!==2||!u.foot||
     (eye.x-u.x)**2+(eye.z-u.z)**2>40**2)continue;
   for(let i=0;i+6<u.foot.length;i+=7){
    const a=u.foot,x=a[i+1]*.01,z=a[i+2]*.01;
    if(a[i+4]<3||a[i+5]<=0)continue;
    const d=(eye.x-x)**2+(eye.z-z)**2;
    if(d>=121||near.length===3&&d>=near[2].d)continue;
    const id=u.i*16+a[i];
    let rank=near.length;
    while(rank&&near[rank-1].d>d)rank--;
    near.splice(rank,0,{id,x,z,d,crawl:!!(a[i+6]&(1024|8192)),time:s.time,
     phase:(id*.618*2)%1,speed:a[i+4]*.1,count:0});
    if(near.length>3)near.pop()
   }
  }
  for(let rank=0;rank<near.length;rank++){
   const who=near[rank],prev=last.find(p=>p.id===who.id);
   if(!prev||s.time-prev.time>=.25||prev.crawl!==who.crawl)continue;
   const d=Math.hypot(who.x-prev.x,who.z-prev.z);
   if(d>=1)continue;
   const pace=clamp(who.speed,.3,3.9);
   const stride=who.crawl?.42:Math.min(1.1,.23+.265*pace);
   who.count=prev.count;
   who.phase=prev.phase+d/stride;
   if(who.phase<1)continue;
   who.phase%=1;
   const group=Math.floor(who.count/3),seed=(++who.count*29+who.id*17+Math.floor(unit(who.id+group)*607))>>>0;
   const weight=(rank===0?1:rank===1?.44:.27)*(1-who.d/132);
   // Preserve the order of contacts within a sampled movement interval.
   const offset=Math.min(.04,s.time-prev.time)*(1-prev.phase)*stride/d;
   emit('s'+who.id+'@'+s.time,s.time,[who.x,who.z],'gunshot',
    (who.crawl?.056:.068+pace*.01)*weight*(.85+.3*unit(seed*787)),
    (who.crawl?.85:.88+.046*pace)*(who.count%2?1.035:.965),.31,seed,who.crawl?'crawl':'step',offset)
  }
  last=near
 }
 return {draw,reset}
}

export function fieldCues(P,camera,land){
 let prev=-1,nextCull=0;
 const heard=new Map(),feet=steps();
 function reset(){prev=-1;nextCull=0;heard.clear();feet.reset()}
 function draw(s,rig,map=false){
  const time=s.time;
  if(time===prev)return [];
  if(time<prev||time-prev>1.1)reset();
  const window=prev<0?.075:Math.max(.105,time-prev+.035);
  prev=time;
  if(time>=nextCull){
   for(const [id,at] of heard)if(time-at>4)heard.delete(id);
   nextCull=time+1
  }
  const list=[];
  function sound(id,at,p,name,level,rate,duration,seed,kind=name,contact=0){
   if(!p||!Number.isFinite(at)||time-at>window||time-at<-.002||heard.has(id))return;
   heard.set(id,time);
   const x=p[0],z=p[2]??p[1];
   if(!Number.isFinite(x)||!Number.isFinite(z))return;
   const foot=kind==='step'||kind==='crawl';
   const y=p.length===3?p[1]:(P?.height?.(x,z)??0)+(foot?.14:1.6);
   const {gain,pan,cutoff,r}=placement(rig,map,x,z,y,camera);
   const variant=kind==='explosion'?((seed|0)&3):Math.abs(seed|0)%3;
   const amp=gain*level/(foot?1+.014*r*r:1);
   if(amp<.008)return;
   const surface=foot||kind==='explosion'&&!map?footing(P,land,x,z):'solid';
   const high=surface==='grass'?4800:surface==='soil'?3450:surface==='rubber'?2700:6900;
   const filter=foot?Math.min(cutoff,high/(1+.1*r)):cutoff;
   // Cap time of flight in a compressed tactical view. Do not add a full
   // extra frame of delay to a late event in a network snapshot.
   const delay=map?0:Math.max(0,Math.min(.145,r/speed)+contact-Math.max(0,time-at));
   const jitter=(unit(seed||1)-.5)*.16;
   list.push({name,kind,amp,pan,cutoff:filter,rate:rate*(1+jitter),duration,offset:0,delay,r,point:[x,y,z],seed,surface,variant})
  }
  for(const h of s.fx||[]){
   const u=s.u?.[h.from],n=h.n;
   if(h.hidden||h.from>=0&&(!u||u.hidden))continue;
   if(u&&h.from>=0){
    if(u.k===1)sound('c'+n,h.t,h.a,'cannon',.57,.88,1.52,n);
    else sound('g'+n,h.t,h.a,'gunshot',u.k===3?.34:u.k===0?.26:.215,u.k===3?.76:u.k===0?.89:1.08,.47,n)
   }
   if(!h.done||s.u?.[h.to]?.hidden)continue;
   const v=s.u?.[h.to],at=h.t+h.duration;
   if(h.blast){
    const salvo=h.from===-1;
    sound('h'+n,at,h.b,'explosion',salvo?(h.raid?.61:.47+.09*unit(n*5)):.65,
     salvo?.77+.27*unit(n*3):.89,2.23,n+5)
   }
   else if(h.blocked||h.tag==='rear'||h.tag==='flank'||h.dmg&&v&&v.k!==2){
    const kind=h.blocked?h.wall||h.fort?'wall':'dirt':'metal';
    sound('h'+n,at,h.b,'explosion',kind==='dirt'?.13:.19,1,.42,n+5,kind)
   }
  }
  for(const h of s.bursts||[])if(!h.hidden)sound('a'+h.n,h.at,h.aa?h.low:h.high,'gunshot',.275,h.aa?.74:.94,.5,h.n);
  for(const h of s.raids||[])if(h.done&&!h.hidden)sound('r'+h.n,h.until,h.end,'explosion',.74,.72,2.55,h.n);
  if(map)feet.reset();else feet.draw(s,rig,camera,sound);
  const picked=[];
  let probes=0;
  for(const e of list.sort((a,b)=>b.amp-a.amp)){
   // Near-identical simultaneous events otherwise add in phase. Keep the
   // closest; preserve concurrent sounds from different directions.
   if(picked.some(p=>p.kind===e.kind&&Math.abs(p.pan-e.pan)<.13&&Math.abs(p.r-e.r)<8))continue;
   if(!map){
    if(probes===6)break;
    room(P,camera,rig,s,e,probes++<2&&e.kind===e.name)
   }
   if(e.amp<.008)continue;
   picked.push(e);
   if(picked.length>=6)break
  }
  return picked.sort((a,b)=>b.amp-a.amp)
 }
 return {draw,reset}
}

export function rotor(s,rig,camera){
 let amp=0,pan=0,cutoff=700,rate=1;
 for(const group of [s.air,s.sky])for(const a of group||[]){
  if(a.k===2||a.mode==='ready'||a.mode==='down'||a.dead||a.hidden)continue;
  const pos=placement(rig,false,a.x,a.z,a.y,camera);
  if(!pos.gain||pos.gain<=amp)continue;
  amp=pos.gain;pan=pos.pan;cutoff=pos.cutoff;
  rate=(a.k===1?.94:1.03)+Math.min(.055,Math.abs(a.v||0)*.0015)+.013*Math.sin((s.time||0)*1.23)
 }
 return {pan,cutoff:Math.min(2700,cutoff),amp:amp*.128,rate}
}

// Short, deterministic non-musical texture layers. Cache by decoded sample,
// not event, so thousands of shots reuse the same few mono buffers.
// A padded heel loads gradually. The weight rolls forward into a lighter
// scrape. Unmarked grass banks also use the yielding soil profile.
function* footBuffer(ctx,kind,surface,variant){
 const sr=16000,b=ctx.createBuffer(1,sr*.34,sr),a=b.getChannelData(0);
 const crawl=kind==='crawl',grass=surface==='grass',soil=surface==='soil',soft=surface==='rubber';
 const toe=.052+variant*.014,attack=grass||soil?80:soft?100:143;
 const center=(grass?102:soil?94:soft?114:surface==='stone'?168:143)+variant*8;
 const f=2*Math.sin(Math.PI*center/sr);
 let seed=254323+variant*89717,lo=0,mid=0,last=0,sole=0,band=0,drift=0;
 for(let i=0;i<a.length;i++){
  const t=i/sr;
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const n=seed/2147483648-1;
  lo+=.086*(n-lo);mid+=.48*(n-mid);
  const air=n-mid,cloth=(mid-lo)*Math.sin(16*t)**2*Math.exp(-9*t);
  let v;
  if(crawl)v=cloth*.95+(mid+.16*air)*Math.sin(24*t)**4*Math.exp(-9*t)*.5;
  else{
   // Damped contact resonance driven by the same noise, below the scuff.
   sole+=f*band;band+=f*(n-sole-.66*band);drift+=.003*(n-drift);
   const heel=(1-Math.exp(-attack*t))**2*Math.exp(-(grass||soil?26:35)*t);
   const q=t-toe,roll=q>0?(1-Math.exp(-56*q))**2*Math.exp(-19*q):0;
   const grit=(mid-lo)*Math.min(1,.41+Math.abs(drift)*12);
   if(grass)v=(1.69*sole+.29*lo)*heel+(grit*.28+air*.036)*(.32*heel+roll)+.58*sole*roll;
   else if(soil)v=(2.03*sole+.37*lo)*heel+(.8*sole+.19*lo)*roll+grit*(.095*heel+.24*roll);
   else if(soft)v=(1.6*sole+.36*lo)*heel+(.77*sole+.047*mid)*roll;
   else v=(.86*lo+1.25*sole+mid*(surface==='stone'?.25:.12))*heel+(.41*lo+.15*mid+.36*sole)*roll
  }
  v+=cloth*(crawl?.35:soft?.056:grass?.23:soil?.12:.09);
  last+=.024*(v-last);
  a[i]=(v-last)*Math.min(1,t*1400,(a.length-i-1)/320);
  if((i&511)===511)yield
 }
 return b
}
const colors=new WeakMap();
const finishes=['solid','stone','rubber','grass','soil'];
// The crawl stroke is independent of the finish. Unrecognised surfaces
// already use the solid heel/toe profile, so share those buffers as well.
export function voiceKey({kind,surface,variant=0}){
 if(kind==='step')return kind+(finishes.includes(surface)?surface:'solid')+variant;
 return kind==='explosion'||kind==='crawl'?kind+variant:kind
}
function* color(ctx,buffer,{kind,surface='solid',variant=0}){
 if(!kind||!ctx.createBuffer||!buffer.getChannelData)return buffer;
 let bank=colors.get(buffer);
 if(!bank){bank={};colors.set(buffer,bank)}
 const foot=kind==='step'||kind==='crawl';
 const boom=kind==='explosion';
 const key=voiceKey({kind,surface,variant});
 if(bank[key])return bank[key];
 if(foot)return bank[key]=yield* footBuffer(ctx,kind,surface,variant);
 const sr=buffer.sampleRate,raw=buffer.getChannelData(0);
 const hard=kind==='metal'||kind==='wall'||kind==='dirt';
 const out=ctx.createBuffer(1,Math.min(raw.length,Math.ceil((hard?.43:kind==='gunshot'?.51:1.35)*sr)),sr);
 const a=out.getChannelData(0);
 let seed=173036+(boom?variant:0)*71917,lo=0,mid=0,warm=0,dc=0;
 const hit=[.036,.115,.072,.19][variant],ring=[326,236,441,290][variant];
 const low=1-Math.exp(-640/sr),body=1-Math.exp(-4700/sr),hp=1-Math.exp(-145/sr);
 for(let i=0;i<a.length;i++){
  const t=i/sr;
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const n=seed/2147483648-1;
  lo+=low*(n-lo);mid+=body*(n-mid);warm+=body*(raw[i]-warm);
  let v=raw[i];
  if(kind==='gunshot'){
   // Keep the recorded crack. A much quieter pair of mechanical clicks
   // follows the report. The action does not retrigger the muzzle sample.
   const q=t-.049;
   v=v*.94-warm*.25+mid*Math.exp(-31*t)*.28;
   v+=(mid*.18+lo*.4)*Math.exp(-9*t)*(1-Math.exp(-75*t));
   if(q>0)v+=(n-mid)*.105*Math.exp(-305*q);
   if(q>.037)v+=mid*.24*Math.exp(-205*(q-.037))
  }else if(kind==='cannon'){
   v=v*.73+lo*1.7*Math.exp(-5.8*t)+.28*Math.sin(334*t+6.4*(1-Math.exp(-53*t)))*Math.exp(-13*t)
  }else if(boom){
   // Stagger the pressure wave, high debris and low aftershock profiles.
   const q=t-hit,edge=variant===2||variant===0;
   const grit=edge?.37:.13;
   v=(edge?.51:.28)*v+.19*warm+lo*(edge?1.37:2.6)*Math.exp(-3.9*t);
   v+=.21*Math.sin(ring*t+8*(1-Math.exp(-40*t)))*Math.exp(-17*t);
   v+=(n-mid)*grit*Math.exp(-83*t);
   if(q>0)v+=(lo*1.7+mid*(edge?.59:.26))*Math.exp(-(variant+6)*q)*Math.sin(74*q)**2
  }else if(hard){
   const grit=mid*.94*Math.exp(-18*t)+(n-mid)*.33*Math.exp(-95*t);
   if(kind==='metal')v=grit+.235*(Math.sin(7121*t)+.68*Math.sin(12287*t)+.45*Math.sin(18567*t))*Math.exp(-42*t);
   else if(kind==='wall')v=grit+.67*raw[i]*Math.exp(-15*t)+(n-mid)*.2*Math.sin(93*t)**8*Math.exp(-13*t);
   else v=mid*1.8*Math.exp(-26*t)+lo*2*Math.exp(-16*t)
  }
  dc+=hp*(v-dc);
  a[i]=(v-dc)*Math.min(1,t*2200,(a.length-1-i)/(sr*.025));
  if((i&511)===511)yield
 }
 return bank[key]=out
}

// A generator keeps the original filter state and deterministic noise seed
// between slices. Publish a buffer only after its last sample is written.
export function queueVoices(jobs,ctx,buffer,name){
 if(!ctx.createBuffer||!buffer.getChannelData||name==='heli')return;
 function add(kind,variant=0,surface='solid'){
  const cue={kind,surface,variant};
  jobs.set(voiceKey(cue),color(ctx,buffer,cue))
 }
 add(name);
 if(name==='explosion'){
  for(let i=1;i<4;i++)add(name,i);
  for(const kind of ['metal','wall','dirt'])add(kind)
 }else if(name==='gunshot'){
  for(let i=0;i<3;i++){
   add('crawl',i);
   for(const surface of finishes)add('step',i,surface)
  }
 }
}
// The offline recorder can still build any voice synchronously.
export function prepareVoice(ctx,buffer,kind,surface,variant){
 const job=color(ctx,buffer,{kind,surface,variant});
 let part;
 do{part=job.next()}while(!part.done);
 return part.value
}

export function stereo(ctx,from,to,pan){
 if(!ctx.createStereoPanner){from.connect(to);return null}
 const out=ctx.createStereoPanner();out.pan.value=pan;
 from.connect(out);out.connect(to);return out
}
export function renderVoice(ctx,dest,buffer,cue,time){
 if(!buffer||buffer.duration<=cue.offset)return;
 // Footsteps share only the decoded sample's cache key with the rifle.
 // A limited Web Audio implementation must never play that raw sample.
 if((cue.kind==='step'||cue.kind==='crawl')&&(!ctx.createBuffer||!buffer.getChannelData))return;
 const source=ctx.createBufferSource(),tone=ctx.createBiquadFilter(),gain=ctx.createGain();
 source.buffer=colors.get(buffer)?.[voiceKey(cue)]??prepareVoice(ctx,buffer,cue.kind,cue.surface,cue.variant);
 const len=Math.min(cue.duration,(source.buffer.duration-cue.offset)/cue.rate);
 const at=time+(cue.delay||0);
 source.playbackRate.value=cue.rate;
 const soft=cue.kind==='explosion'&&(cue.surface==='grass'||cue.surface==='soil');
 tone.type='lowpass';tone.frequency.value=Math.min(cue.cutoff,ctx.sampleRate*.48,soft?4800:Infinity);
 gain.gain.setValueAtTime(cue.amp,at);
 gain.gain.setValueAtTime(cue.amp,at+len*.81);
 gain.gain.linearRampToValueAtTime(0,at+len);
 source.connect(tone);tone.connect(gain);stereo(ctx,gain,dest,cue.pan);
 if(cue.echo&&ctx.createDelay){
  const delay=ctx.createDelay(.18),filter=ctx.createBiquadFilter(),wet=ctx.createGain();
  delay.delayTime.value=cue.echo.delay;filter.type='lowpass';filter.frequency.value=3100;
  wet.gain.value=cue.echo.level;
  gain.connect(delay);delay.connect(filter);filter.connect(wet);stereo(ctx,wet,dest,cue.echo.pan)
 }
 source.start(at,cue.offset);source.stop(at+len+.002);
 return source
}
// Short overlapping, independently seeded gusts. No ambient source runs
// while the map is open or while the player has paused or left the scene.
// Match the rain strengths in fieldSky; watchFirst is wet but rain-free.
export function rainfall(weather){
 return weather==='watchStorm'?.82:weather==='watchRain'?.4:weather==='rain'?.42:0
}
function breeze(ctx,seed,leaf,rain){
 const b=ctx.createBuffer(2,36000,12000);
 for(let ch=0;ch<2;ch++){
  const a=b.getChannelData(ch);
  let lo=0,mid=0,bass=0,drift=0,drop=0;
  for(let i=0;i<a.length;i++){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;
   const n=seed/2147483648-1;
   bass+=.024*(n-bass);lo+=.14*(n-lo);mid+=.56*(n-mid);
   drift+=.0018*(n-drift);
   const r=leaf*Math.min(1,Math.abs(drift)*31);
   a[i]=(lo-bass)*.63+(mid-lo)*(.055+r*.26);
   if(rain>0){
    drop*=.978;
    if(seed<rain*10200000)drop=.27+leaf*.22;
    a[i]+=(n-mid)*(.39*rain+drop)+(mid-lo)*(.12*rain+drop)
   }
  }
 }
 return b
}
function leaves(data,x,z){
 if(!data.forest||!data.trees||!data.cell||!data.shape?.tile)return 0;
 const tile=data.shape.tile;
 let count=0;
 for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
  for(const k of data.forest.get(data.cell(x+i*tile,z+j*tile))||[]){
   const d=(data.trees[k]-x)**2+(data.trees[k+2]-z)**2;
   if(d<16**2)count+=1-d/256;
   if(count>=3)return 1
  }
 }
 return count/3
}
function engineBuffer(ctx,tracks){
 const sr=12000,b=ctx.createBuffer(1,sr*2,sr),a=b.getChannelData(0);
 let n=193,max=0,bed=0;
 for(let i=0;i<a.length;i++){
  n=(Math.imul(n,1664525)+1013904223)>>>0;
  const f=n/2147483648-1,t=i/sr;
  bed+=.079*(f-bed);max+=.58*(f-max);
  const phase=2*Math.PI*t*(tracks?46:63);
  const roll=tracks?.12+.32*Math.sin(53.4*t)**10:.19;
  a[i]=(.10*Math.sin(phase)+bed*(.63+.29*Math.sin(phase*2))+(max-bed)*roll)*Math.min(1,i/88,(a.length-i-1)/88)
 }
 return b
}
export function environment(ctx,dest,land,wind){
 if(!land?.contacts||!ctx.createBuffer)return;
 const motors=[],gusts=[];
 let next=-1,motor=null,previous;
 function brake(t){
  if(!motor)return;
  motor.level.gain.setTargetAtTime(0,t,.025);motor.source.stop(t+.145);motor=null
 }
 function fadeWind(t){
  next=-1;
  for(const g of gusts){
   if(g.level.gain.cancelAndHoldAtTime)g.level.gain.cancelAndHoldAtTime(t);else g.level.gain.cancelScheduledValues(t);
   g.level.gain.setTargetAtTime(0,t,.015);g.source.stop(t+.09)
  }
  gusts.length=0
 }
 function stop(t){brake(t);fadeWind(t)}
 function draw(s,rig,camera,t,weather){
  if(previous!==weather){fadeWind(t);previous=weather}
  const eye=camera?.position||rig;
  if(t>=next){
   const leaf=leaves(land.contacts,eye.x,eye.z);
   const w=Number.isFinite(wind?.x+wind?.z)?Math.hypot(wind.x,wind.z):weather==='overcast'?1.5:1;
   const light=weather==='dusk'||weather==='dawn'||weather==='watchFirst'?.82:weather==='overcast'?1.08:1;
   const altitude=eye.y-(land.contacts.height?.(eye.x,eye.z)??eye.y);
   const fade=Number.isFinite(altitude)?clamp((28-altitude)/13,0,1):1;
   const rain=rainfall(weather)*fade*fade*(3-2*fade);
   const strength=clamp(.011+.004*w+.0046*leaf,.009,.024)*(light+.56*rain)/(1+(rig.d/95)**1.6);
   while(gusts.length&&gusts[0].end<t)gusts.shift();
   if(strength>.002){
    const source=ctx.createBufferSource(),level=ctx.createGain();
    source.buffer=breeze(ctx,Math.floor(s.time*1000)+573,leaf,rain);
    level.gain.setValueAtTime(0,t);level.gain.linearRampToValueAtTime(strength,t+.53);
    level.gain.setValueAtTime(strength,t+2.38);level.gain.linearRampToValueAtTime(0,t+3);
    source.connect(level);level.connect(dest);source.start(t);
    gusts.push({level,source,end:t+3})
   }
   next=t+2.38
  }
  let nearest=50,vehicle=null,pos;
  if(rig.d<80)for(const u of s.u||[]){
   if(!u||u.hidden||u.dead||u.out||u.k===2||!(Math.abs(u.v)>.3))continue;
   const p=placement(rig,false,u.x,u.z,land.contacts.height?.(u.x,u.z),camera);
   if(!(p.r<nearest))continue;
   nearest=p.r;vehicle=u;pos=p
  }
  if(motor&&(!vehicle||motor.id!==vehicle.i))brake(t);
  if(!vehicle)return;
  const tracked=vehicle.k===1,idx=+tracked;
  if(!motor){
   const source=ctx.createBufferSource(),level=ctx.createGain(),filter=ctx.createBiquadFilter();
   source.buffer=motors[idx]??=engineBuffer(ctx,tracked);source.loop=true;
   filter.type='lowpass';level.gain.value=0;
   source.connect(filter);filter.connect(level);
   motor={source,level,filter,id:vehicle.i,pan:stereo(ctx,level,dest,pos.pan)};
   source.start(t)
  }
  const speed=clamp(Math.abs(vehicle.v)/(tracked?7.4:9.6),0,1);
  const soft=(land.contacts.roads?.at?.(vehicle.x,vehicle.z)&63)>=27;
  motor.source.playbackRate.setTargetAtTime(.69+.54*speed,t,.24);
  motor.filter.frequency.setTargetAtTime((soft?1200:3050)/(1+nearest/27),t,.15);
  motor.level.gain.setTargetAtTime((.044+.037*speed)*(1-nearest/50)**1.4,t,.085);
  motor.pan?.pan.setTargetAtTime(pos.pan,t,.08)
 }
 return {draw,stop}
}

export function output(ctx,dest){
 const master=ctx.createGain(),limit=ctx.createDynamicsCompressor();
 master.gain.value=.62;limit.threshold.value=-11;limit.knee.value=8;
 limit.ratio.value=8;limit.attack.value=.003;limit.release.value=.135;
 master.connect(limit);
 // A compressor's attack still permits coincident transients to overshoot.
 // Leave quiet detail linear. Round only the peaks, with headroom for AAC.
 if(ctx.createWaveShaper){
  const guard=ctx.createWaveShaper(),curve=new Float32Array(1025);
  for(let i=0;i<curve.length;i++){
   const x=i/512-1,q=Math.max(0,Math.abs(x)-.55);
   curve[i]=q?Math.sign(x)*(.55+.31*Math.tanh(q/.31)):x
  }
  guard.curve=curve;limit.connect(guard);guard.connect(dest)
 }else limit.connect(dest);
 return master
}
