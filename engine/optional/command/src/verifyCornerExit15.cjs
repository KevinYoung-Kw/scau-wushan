// SPDX-License-Identifier: MIT
// A guard may already stand in the square sweep margin when a work
// completes. Confirm each corner, either depth, and both directions.
const assert=require('node:assert/strict');
const {layered,clip,gap}=require('./earthworks.js');
let tests=0;
function expect(actual,expected,label){assert.equal(actual,expected,label);tests++}
for(const turn of [false,true])for(const sx of [1,-1])for(const sz of [1,-1]){
 const b={id:1,x:9,y:0,z:7,dx:turn?1:2,dz:turn?2:1,built:true,hp:100};
 let solid=false,blocked=false;
 const P=layered({clear(){return !solid},segment(){return !blocked}});
 const state={sites:[b],terrainEpoch:0};
 P.use(state);
 const point=(a,c)=>[b.x+sx*(b.dx+a),b.z+sz*(b.dz+c)];
 for(const [x,z] of [[.25,.25],[.31,.12],[.12,.31],[.319,.319],[.31,.31],[.29,.21],[.21,.29],[.24,.24],[.315,.08]]){
  const p=point(x,z);assert(gap(b,...p)>.32);
  expect(P.clear(...p,.32),true,'legal origin');
  for(const [a,c] of [[.001,0],[0,.001],[.001,.001],[.2,.1],[1,0],[0,3],[.003,2],[4,5]]){
   const q=point(x+a,z+c);
   expect(P.segment(...p,...q,.32),true,'outward');
   expect(P.segment(...q,...p,.32),false,'entry');
  }
  for(const [a,c] of [[0,0],[-.001,.002],[.01,-.001],[-2,-3],[.25,-4],[-4,.1],[-1,0],[0,-1]]){
   expect(P.segment(...p,...point(x+a,z+c),.32),false,'no tangential crossing');
  }
  expect(P.segment(...p,...point(.9,.9),.4),false,'larger sweep');
  expect(P.segment(...p,...point(.9,.9),.35),false,'ordinary route');
  blocked=true;expect(P.segment(...p,...point(.9,.9),.32),false,'base obstacle');blocked=false;
  solid=true;expect(P.segment(...p,...point(.9,.9),.32),false,'base origin');solid=false;
 }
 for(const [a,c] of [[0,0],[.2,.2],[.31,.06],[.1,.28],[.2,.24],[.31,0],[0,.31],[-.7,-.75],[-1.4,.28]]){
  expect(P.segment(...point(a,c),...point(.8,.8),.32),false,'genuine overlap')
 }
 const p=point(.25,.25),q=point(4,4),bar=point(2,2);
 expect(P.segment(...p,...q,.32),true,'clear outward');
 state.sites.push({...b,id:2,x:bar[0],z:bar[1],dx:.25,dz:.25});state.terrainEpoch++;P.use(state);
 expect(P.segment(...p,...q,.32),false,'another wall on the way');
 state.sites.reverse();state.terrainEpoch++;P.use(state);
 expect(P.segment(...p,...q,.32),false,'reversed wall iteration');
 state.sites=[];state.obstacles=[{...b,built:undefined}];state.terrainEpoch++;P.use(state);
 expect(P.segment(...p,...q,.32),false,'unchanged map obstacle');
 state.obstacles=[];state.sites=[b];state.terrainEpoch++;P.use(state);
 expect(P.segment(...point(.9,.9),...point(.1,.1),.32),false,'enter from outside');
 expect(P.segment(...point(.9,.9),...point(1.2,1.2),.32),true,'ordinary open step');
 expect(clip(b,...[p[0],0,p[1],q[0],0,q[1]],.32)?.q,0,'slab geometry unchanged');
}
console.log('Fieldwork corner checks passed',tests);
