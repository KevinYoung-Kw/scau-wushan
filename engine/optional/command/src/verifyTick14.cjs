// SPDX-License-Identifier: MIT
// Small deterministic probes for the simulation's high-frequency paths.
const assert=require('node:assert/strict');
const {physics}=require('./physical.js');
const {observation,seenBy}=require('./visibility.js');
const {enlist,individuals,packFoot}=require('./members.js');

{
 // The 9 x 9 test patch has one high step, one blocked corner and a wall
 // with a shared edge. Lengths on disk are centimetres (Y) and 2 cm (XZ).
 const w=9,n=w*w,bytes=new Uint8Array(32+5*n+2*18);
 new Int32Array(bytes.buffer,0,8).set([0x57535048,1,-4,-4,4,4,n,2]);
 const at=(x,z)=>x+4+(z+4)*w;
 new Int16Array(bytes.buffer,32,n)[at(-2,2)]=60;
 const clearance=new Uint8Array(bytes.buffer,32+3*n,2*n).fill(255);
 clearance[n+at(-2,-3)]=0;
 bytes.set(new Uint8Array(new Int16Array([
  50,0,-100,50,200,-100,50,200,100,
  50,0,-100,50,200,100,50,0,100
 ]).buffer),32+5*n);
 const P=physics(bytes,null,{original:true});
 assert(P.segment(3.9,0,4,0,.32));
 assert(!P.segment(3.9,0,4.01,0,.32));
 assert(!P.segment(-2.2,-3.2,-2,-3,.32));
 assert(!P.segment(-3,-3,-1,-1,.32));
 assert(!P.segment(-1,-1,-3,-3,.32));
 assert(P.segment(-3,2,-2,2,.32));
 assert(!P.segment(-3,2,-2,2,1.4));
 const ray=[-3,1,0,3,1,0];
 const wall=P.hit(...ray);
 assert(wall?.solid&&wall.x===1&&wall.nx===-1);
 assert(!P.hit(...ray,[{hp:0,x:1,y:1,z:0,r:.45}]));
 assert.equal(P.hit(...ray)?.x,1);
 assert(!P.hit(-3,3,0,3,3,0));
 assert(P.hit(-3,3,0,3,.3,0)?.solid);
 assert.equal(P.hit(3,3,0,3,-1,0)?.y,0);
 console.log('PASS metre-grid corners, boundary, slope, face seams and individual wall cuts')
}

{
 // An isolated destination used to trigger an expensive widened corridor
 // search on every retry. Opening a gap in the same mask must work at once.
 const w=144,h=24,n=w*h,bytes=new Uint8Array(32+5*n);
 new Int32Array(bytes.buffer,0,8).set([0x57535048,2,0,0,w-1,h-1,n,0]);
 new Uint8Array(bytes.buffer,32+3*n,2*n).fill(255);
 const P=physics(bytes,null,{original:true});
 const blocked=new Set(Array.from({length:h},(_,i)=>120+i*w));
 let heatQueries=0;
 const opts={blocked,heat:()=>{heatQueries++;return 0}};
 const find=()=>P.route(3,12,137,12,1.65,opts);
 assert(P.connected(3,12,137,12,1.65));
 assert.equal(find(),null);
 assert.equal(heatQueries,0);
 blocked.delete(120+12*w);
 assert.deepEqual(find()?.at(-1),[137,12]);
 assert(heatQueries>0);
 blocked.add(120+12*w);
 assert.equal(find(),null);
 blocked.clear();
 assert.deepEqual(find()?.at(-1),[137,12]);
 console.log('PASS blocked destination pocket, immediate reopening and full route fallback')
}

{
 // Only a plain fieldwork mask can be copied. An overridden has() can
 // intentionally disagree with enumeration (e.g. a temporarily open gate).
 const w=144,h=24,n=w*h,bytes=new Uint8Array(32+5*n);
 new Int32Array(bytes.buffer,0,8).set([0x57535048,2,0,0,w-1,h-1,n,0]);
 new Uint8Array(bytes.buffer,32+3*n,2*n).fill(255);
 const P=physics(bytes,null,{original:true});
 const wall=Array.from({length:h},(_,i)=>74+i*w),gate=wall[12];
 const find=(blocked,heat)=>P.route(3,12,137,12,1.65,{blocked,heat});
 const closed=new Set(wall);
 assert.equal(find(closed),null);
 const stop=()=>{throw Error('custom masks must not be iterated')};
 class OpenGate extends Set{
  has(k){return k!==gate&&super.has(k)}
  [Symbol.iterator](){return stop()}
 }
 const custom=new Set(wall);
 custom.has=k=>k!==gate&&closed.has(k);
 const special=new Set(wall.filter(k=>k!==gate));
 special[Symbol.iterator]=stop;
 for(const mask of [new OpenGate(wall),custom,special]){
  assert.deepEqual(find(mask)?.at(-1),[137,12])
 }
 assert.equal(find(closed),null);
 closed.delete(gate);
 assert.deepEqual(find(closed)?.at(-1),[137,12]);
 closed.add(gate);
 assert.equal(find(closed),null);

 // Keep the same function and mask between orders but reverse the heat.
 // A stale predecessor byte must not steer a later order into the old lane.
 const mask=new Set(),unpacked={has:k=>mask.has(k)};
 let side=1,calls=0;
 const heat=(x,z)=>{calls++;return x>18&&x<124&&(z-12)*side>=0?30:0};
 const first=find(mask,heat),cached=calls;
 calls=0;
 assert.deepEqual(first,find(unpacked,heat));
 assert(cached<calls);
 side=-1;
 const next=find(mask,heat);
 assert.notDeepEqual(first,next);
 assert.deepEqual(next,find(unpacked,heat));
 side=1;
 assert.deepEqual(first,find(mask,heat));
 console.log('PASS custom masks, diagonal gate and search-local heat')
}

{
 // An observer falls back to another in the same tick. Reusing one
 // observation instance for two rooms must never leak known contacts.
 const eye=u=>[u.x,1,u.z],obs=observation({hit:()=>null},eye,eye);
 const s={time:1,u:Array.from({length:96},(_,i)=>({
  i,t:+(i>=48),k:2,x:i,z:0,vision:30,dead:1
 }))};
 for(const i of [40,45,70])s.u[i].dead=0;
 const other=structuredClone(s);
 obs.sight(s);
 assert(seenBy(s,0,70)&&seenBy(s,1,40)&&seenBy(s,1,45));
 s.u[40].x=-1;s.time+=.05;obs.sight(s,false);
 assert(seenBy(s,0,70)&&!seenBy(s,1,40));
 s.u[45].hidden=true;s.time+=.05;obs.sight(s,false);
 assert(!seenBy(s,0,70)&&!seenBy(s,1,45));
 s.u[44].dead=0;s.time+=.05;obs.sight(s,false);
 assert(seenBy(s,0,70));
 s.smokes=[{id:1,x:60,y:1,z:0,r:4,until:2}];
 obs.sight(s,false);
 assert(!seenBy(s,0,70));
 obs.sight(other);
 assert(seenBy(other,0,70)&&!seenBy(s,0,70));
 s.time=2;obs.sight(s,false);
 assert(seenBy(s,0,70));
 console.log('PASS reserve arrivals, hidden observers, smoke expiry and separate rooms')
}

{
 // Synthetic load only. No map, renderer, network or clock-based assertions.
 const P={height:()=>0,segment:()=>true,clear:()=>true,hit:()=>null};
 const s={time:0,battle:{},u:[],sight:[[],[]],rules:{roster:'battalion',operation:'siege',
  pace:'realism',brigades:13,radius:16},tasks:[],zones:[],sites:[],terrainEpoch:0,smokes:[],damage:[]};
 for(let i=0;i<72;i++){
  const x=-320+i%12*48,z=-200+Math.floor(i/12)*48;
  const u={i,t:+(i>=36),slot:i%36,x,z,k:2,v:1,yaw:0,cap:15,people:15,hp:116,maxHp:116,
   sup:0,mode:'push',stance:'assault',path:[[x,z+36]],lock:-1,engage:-1,safe:true};
  s.u.push(u);enlist(P,u,s)
 }
 function advance(state,count){
  for(let i=0;i<count;i++){
   state.time=Math.round(state.time*20+1)/20;
   for(const u of state.u)u.z+=.05;
   individuals(P,state,.05)
  }
 }
 advance(s,8);
 const saved=JSON.parse(JSON.stringify(s));
 advance(s,16);advance(saved,16);
 for(const u of s.u){
  assert.equal(u.men.length,15);
  assert(u.men.every(m=>Number.isFinite(m.x+m.z)&&m.nextInBin===null));
  const foot=packFoot(u,s.time);
  assert.equal(foot.length,7*15);
  assert.deepEqual(foot,packFoot(saved.u[u.i],saved.time))
 }
 console.log('PASS 1,080 individual walkers, same movement after a JSON checkpoint')
}

{
 // Queued paths can resume after a wall changes. Only cell IDs and terrain
 // clearance may be reused, never another squad's traffic or trail charge.
 const {footCost}=require('./footTraffic.js'),{layered}=require('./earthworks.js');
 let probes=0;
 const P=layered({infantryStats:{nodes:5},clear:()=>{probes++;return true}});
 const squad=(i,t,n)=>({i,t,k:2,men:Array.from({length:n},()=>({x:-6,z:12,hp:1}))});
 const a=squad(0,0,6),b=squad(1,0,3),r=squad(2,1,9);
 const s={battle:true,u:[a,b,r],sites:[],terrainEpoch:0,time:0};
 P.use(s);
 const key=(x,z)=>Math.round(x/3)+1024*Math.round(z/3),trail=new Map();
 const rate=u=>footCost(s,u,P,key,k=>trail.get(k)||0).vertex;
 const A=rate(a),B=rate(b),R=rate(r);
 assert.equal(A(3,-6,12),3.4);assert.equal(B(3,-6,12),13.6);
 assert.equal(R(3,-6,12),0);assert.equal(probes,1);
 trail.set(key(-6,12),5);
 assert.equal(A(3,-6,12),8.4);
 s.sites.push({x:-6,z:12,dx:.5,dz:.5,built:true,hp:1});s.terrainEpoch++;P.use(s);
 assert.equal(A(3,-6,12),15.4);assert.equal(probes,2);
 s.sites[0].hp=0;s.terrainEpoch++;P.use(s);
 assert.equal(A(3,-6,12),8.4);assert.equal(probes,3);
 s.time=.6;b.dead=true;rate(a);
 assert.equal(A(3,-6,12),5);assert.equal(probes,3);
 assert.equal(footCost(s,a,P)(-6,12),0);
 console.log('PASS infantry vertex costs follow live trails, squad occupancy and fieldworks')
}
