// SPDX-License-Identifier: MIT
// A ground seam can cut just the waist ray. Preserve the brakes only if
// both soles and the reversed hit confirm a single shallow walking layer.
const assert=require('node:assert/strict');
const {bodyBrake}=require('./actorMotion.js');
const a={x:1,z:4},b={x:1.52,z:4};
const ground={solid:true,ny:.98,y:.81};
function check(changes={},rise=.25,close=true){
 const responses=[ground,{...ground,ny:-.98},null,null,ground,{...ground,y:.84}];
 let i=0;
 const world={hit(...ray){
  const k=i++;
  const [x,h,z,X,H,Z]=ray;
  assert.equal(z,a.z);assert.equal(Z,b.z);
  assert(Math.abs(x-(k===1||k===5?b:a).x)<1e-5);
  assert(Math.abs(X-(k===1||k===4?a:b).x)<1e-5);
  assert(Number.isFinite(h)&&Number.isFinite(H));
  return k in changes?changes[k]:responses[k];
 }};
 return bodyBrake(world,a,b,0,rise,close)
}
for(const rise of [.05,.25,.31,.32,.55,.63])assert.equal(check({},rise),true);
for(const rise of [.64,.68,1.5,2.4])assert.equal(check({},rise),false);
for(const index of [0,1,2,3,4,5]){
 assert.equal(check({[index]:{...ground,ny:0}}),false);
}
for(const index of [0,1,4,5]){
 assert.equal(check({[index]:{...ground,solid:false}}),false);
 assert.equal(check({[index]:{...ground,ny:.7}}),false);
}
assert(!check({1:{...ground,ny:-.98,y:.88}}));
assert(!check({5:{...ground,y:1.08}}));
assert(!check({},.08,false));
for(const close of [false,true]){
 assert(check({0:null},.31,close));
 assert(!check({0:null},.32,close));
}
console.log('PASS unobstructed and sloped brakes, paired floor, rails, walls and separate levels');
