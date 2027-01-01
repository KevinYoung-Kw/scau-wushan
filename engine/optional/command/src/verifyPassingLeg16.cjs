// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {clearPassingLeg,insideVehicle}=require('./vehiclePeople16.js');
const {bypassFile}=require('./makeRoom.js');

const at=(x,z)=>({x,z});
for(const yaw of [0,.317,Math.PI/2,-2.921]){
 const hull={k:1,x:-113,z:270,yaw};
 const c=Math.cos(yaw),s=Math.sin(yaw);
 const local=(x,z)=>at(hull.x+c*x+s*z,hull.z+c*z-s*x);
 const ok=(x,z,X,Z)=>{
  const b=local(X,Z);
  return clearPassingLeg([hull],local(x,z),b.x,b.z)
 };
 assert(!ok(-6,.3,6,.3)); // both endpoints are free
 assert(!ok(-4,3.59,4,3.59));
 assert(ok(-4,3.60,4,3.60)); // flush with the front
 assert(!ok(-4,-3.70,4,-3.70));
 assert(ok(-4,-3.71,4,-3.71));
 assert(!ok(2.46,3,1.46,4)); // clip the rounded corner
 assert(ok(2.62,3,1.62,4)); // the actual corner leaves room
 assert(ok(2.14,0,2.14,2.9));
 assert(!ok(2.14,0,2.1399,2.9));
 assert(ok(2,0,2.5,0)); // recover from old overlap
 assert(!ok(2,0,-3,0))
}
// The old selected place is now occupied. Restore the real objective,
// re-evaluate, then reserve only a reachable flank. This decision sees
// friendly bodies exclusively, regardless of which team is in command.
for(const team of [0,1]){
 const P={segment:()=>true},u={t:team,x:23,z:0,path:[[23,0]],stance:'assault',engage:-1};
 const v={k:1,t:team,x:2.15,z:-2.3,yaw:Math.PI/2};
 function choose(side){
  const m={team,id:7,x:0,z:0,tx:23,tz:0,rejoining:true,stuck:4,stepAside:{x:1.8,z:-2.3,until:9}};
  const ctx={hulls:[[],[]],claims:[new Map(),new Map()],bins:new Map()};
  ctx.hulls[side].push(v);
  bypassFile(P,u,m,5,ctx);
  assert.equal(ctx.claims[team].size,1);
  assert.equal(ctx.claims[1-team].size,0);
  return m
 }
 const clear=choose(team);
 assert(clear.tz>0&&clear.stepAside);
 assert(clearPassingLeg([v],clear,clear.tx,clear.tz));
 const other=choose(1-team);
 assert.equal(other.tz,-2.3);
 assert(insideVehicle(v.k,v.x,v.z,v.yaw,other.tx,other.tz));
 assert.deepEqual(u.path,[[23,0]])
}
console.log('PASS both endpoints, corner sweep, old overlap and seat-local revalidation.');
