'use strict';
const assert=require('node:assert/strict'),B=require('../engine/sim.cjs');
const {airSight,fly}=require('./aviation.js');
const config={field:'campus',mode:'control',size:24};
const s=B.init(config);
const packet={mode:'air',ids:[0],air:0,action:'patrol',x:-620,z:-271};
assert.equal(B.init({field:'lake'}).air.length,0);
assert.equal(B.order(B.init({field:'lake'}),0,packet),0);
assert.equal(s.air.length,6);
for(const bad of [{air:3},{air:1.2},{air:-1},{action:'fire'},{x:Infinity},{z:-1200},{ids:[24]}])
 assert.equal(B.order(s,0,{...packet,...bad}),0);
assert.equal(B.order(s,1,packet),0);
const initial=B.perspective(s,0),a=s.air[0];
assert.equal(B.order(s,0,packet),1);
assert.equal(B.perspective(s,0).air[0].mode,'transit');
assert.equal(B.perspective(s,1).air[0].mode,'ready');
for(let t=0;t<=1;t++){
 const view=B.perspective(s,t);
 assert.equal(view.air.length,3);assert(view.air.every((v,i)=>v.i===3*t+i&&!('found' in v)&&!('home' in v)&&!('manual' in v)));
 assert(!view.events.some(e=>e.t===1-t))
}
for(let i=0;i<600;i++)B.step(s,.05,false);
assert.equal(a.mode,'orbit');assert(Math.hypot(a.x-packet.x,a.z-packet.z)<88);
assert.equal(s.stats[0].shots,0);assert.equal(s.stats[1].shots,0);
assert.deepEqual(s.u[0].path,[]);
assert.equal(B.order(s,0,{...packet,action:'return'}),1);
for(let i=0;i<760;i++)B.step(s,.05,false);
assert.equal(a.mode,'ready');assert(Math.hypot(a.x-initial.air[0].x,a.z-initial.air[0].z)<2);
const victim=s.u[24];
assert.equal(B.perspective(s,0).u[24].hidden,true);
Object.assign(a,{x:victim.x,z:victim.z,mode:'orbit'});B.sight(s);
assert(B.seenBy(s,0,24));assert(a.contacts>0);
const view=B.perspective(s,0);
assert.equal(view.u[24].x,victim.x);assert.equal(view.u[24].path,undefined);
s.sight[0].fill(0);
airSight({height:()=>0,hit:()=>({solid:true})},s,false,()=>{},{hits:0,los:0});
assert.equal(a.contacts,0);assert(!B.seenBy(s,0,24));
a.mode='ready';B.sight(s);assert(!B.seenBy(s,0,24));
// Flight at a rim objective must not send the camera off the terrain.
for(const x of [-1600,1600])for(const z of [-1152,832]){
 const w=B.init(config);
 for(const a of w.air)assert.equal(B.order(w,a.t,{...packet,ids:[a.t*24],air:a.k,x,z}),1);
 for(let i=0;i<5600;i++){
  w.time+=.05;fly(w,.05,false);
  for(const a of w.air)assert(a.x>=-1600&&a.x<=1600&&a.z>=-1152&&a.z<=832);
 }
 assert(w.air.every(a=>a.mode==='orbit'))
}
console.log('PASS flight orders, seat privacy, contacts, occlusion, return and 24 boundary patrols');