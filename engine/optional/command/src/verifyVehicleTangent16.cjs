// SPDX-License-Identifier: MIT
// Regression for a returning or marching walker touching an ally which
// stopped to engage without discarding its queued route. Run in Node 24.
const assert=require('node:assert/strict');
const {hullTangent,walkingFraction,leaveHull}=require('./vehiclePeople16.js');
const P={segment:()=>true};
for(const t of [0,1]){
 // The original oblique approach leaves an exactly lateral contact.
 const m={x:-1202.1986923805127,z:-88.0801305968113,team:t,rejoining:true};
 const v={x:-1199.8483870451357,z:-90.09626485446232,yaw:3.0428045704030686,
  i:49,k:1,t,v:0,wait:0,path:[[0,0]],engage:0};
 const c=Math.cos(v.yaw),s=Math.sin(v.yaw);
 const saved=structuredClone({m,v});
 const slide=(a=m,b=v)=>hullTangent(a,[b],.02,.03);
 assert.equal(leaveHull(P,m,[v]),undefined);
 assert.equal(walkingFraction(m,[v],.02,.03),0);
 assert.equal(walkingFraction(m,[v],-.02,-.03),1);
 const step=slide();
 assert(step);
 assert(Math.abs(step.x*c-step.z*s)<1e-12);
 assert(Math.hypot(step.x,step.z)>.027);
 // Rounding the projected tangent back to velocity and then to distance
 // must not turn an imperceptible residual into a full stop.
 for(const dt of [1,.05]){
  assert.equal(walkingFraction(m,[v],step.x/dt*dt,step.z/dt*dt),1)
 }
 assert.equal(walkingFraction(m,[v],step.x-c*1e-7,step.z+s*1e-7),0);
 assert.deepEqual(slide(m,{...v,path:[]}),step);
 assert.equal(slide({...m,rejoining:false}),undefined);
 assert.deepEqual(slide({...m,rejoining:false,track:true}),step);
 for(const change of [{t:1-t},{engage:-1},{engage:null},{engage:undefined},{v:.1},{wait:.1}]){
  assert.equal(slide(m,{...v,...change}),undefined)
 }
 assert.deepEqual({m,v},saved)
}
console.log('Returning and marching walkers retain a valid tangent without changing route or contact clearance.');
