// SPDX-License-Identifier: MIT
// A walker fits between two boxes but neither rounded grid column does.
const assert=require('node:assert/strict');
const {departEdge}=require('./actorRoute.js');
const {layered}=require('./earthworks.js');

let calls=0;
const open={clear(){calls++;return true},segment(){assert.fail('Unexpected sweep on open ground')}};
assert.equal(departEdge(open,{x:.2,z:.2,rejoining:true},8,9),undefined);
assert.equal(calls,2);

for(const rotate of [false,true])for(const sign of [-1,1]){
 const pt=(x,z)=>rotate?[z,x]:[x,z];
 const [x,z]=pt(-.506,-.035),m={x,z,rejoining:true},goal=pt(-4,sign*20);
 function box(a,b,w,d){
  const [x,z]=pt(a,b),[dx,dz]=pt(w,d);
  return {x,z,y:0,dx,dz,h:2,hp:1}
 }
 const P=layered({clear:()=>true,segment:()=>true,route(){assert.fail('Unexpected route search')}});
 const walls=[box(-2,0,1.15,1.65),box(.62,0,.8,1.65)];
 P.use({obstacles:walls});
 assert(P.clear(x,z,.32)&&!P.clear(x,z,.4));
 assert(!departEdge(P,{...m,rejoining:false},...goal));
 const p=departEdge(P,m,...goal);
 assert.deepEqual(p,pt(-.506,-.035+sign*3.8));
 assert(P.segment(x,z,...p,.32)&&P.clear(...p,.4));
 assert(P.clear(...p.map(Math.round),.4)&&P.segment(...p,...p.map(Math.round),.32));
 const front=box(-.506,sign*2.85,.25,.05);
 P.use({obstacles:[...walls,front]});
 assert.deepEqual(departEdge(P,m,...goal),pt(-.506,-.035-sign*3.8));
 P.use({obstacles:[...walls,front,box(-.506,-sign*2.85,.25,.05)]});
 assert(!departEdge(P,m,...goal));
 P.use({obstacles:walls});
 const clipped=Object.create(P);
 clipped.segment=(a,b,X,Z,r)=>a===x&&b===z&&P.segment(a,b,X,Z,r);
 assert(!departEdge(clipped,m,...goal));
 assert.deepEqual([m.x,m.z],[x,z])
}
console.log('Wall departure and grid connection passed');
