// SPDX-License-Identifier: MIT
// Node 24. A blocked wide shoulder still leaves a walkable channel
// beside the hull. The outside follower may leave a gap at its end.
const assert=require('node:assert/strict');
const {advance}=require('./actorMotion.js');
const {cell}=require('./shelter.js');
const {leaveHull}=require('./vehiclePeople16.js');
for(const team of [0,1])for(const sign of [-1,1])for(const yaw of [0,1.61,-.38]){
 const c=Math.cos(yaw),s=Math.sin(yaw);
 const world=(x,z)=>({x:x*sign*c+z*s,z:z*c-x*sign*s});
 const side=(x,z)=>sign*(x*c-z*s),along=p=>p.x*s+p.z*c;
 const floor=width=>({segment:(x,z,X,Z)=>side(X,Z)<=width+1e-8,height:()=>0,hit:()=>null});
 const car={k:1,x:0,z:0,yaw,i:5,t:team,v:0,wait:1.8,path:[[s*6,c*6]],engage:-1};
 const targets=(x,z)=>{const p=world(x,z);return {tx:p.x,tz:p.z}};
 const person=(j,x,z,X,Z)=>({...world(x,z),...targets(X,Z),id:32+j,j,team,hp:1,
  yaw,vx:0,vz:0,speed:0,pose:0,interval:3,energy:1,stamina:1,faceX:s,faceZ:c,
  tight:true,track:true,stuck:1,ax:0,az:0,intent16:'L'});
 const m=person(0,2.14,2.83,-.24,4.52),P=floor(2.39);
 const dir=leaveHull(P,m,[car]);
 assert(dir&&Math.abs(dir.nx-s)<1e-8&&Math.abs(dir.nz-c)<1e-8);
 const opposite=leaveHull(P,{...m,...targets(2.14,-1.5)},[car]);
 assert(opposite&&opposite.nx*s+opposite.nz*c<-.99);
 assert.equal(leaveHull(P,m,[{...car,t:1-team}]),undefined);
 assert.equal(leaveHull(P,m,[{...car,v:1}]),undefined);
 assert.equal(leaveHull(P,{...m,aiming:true},[car]),undefined);
 assert.equal(leaveHull({...P,segment:()=>false},m,[car]),undefined);
 const tail=person(3,-.063,-3.71,-.825,5.914);
 const oneSide={...P,segment:(x,z,X,Z)=>side(X,Z)>-1.50&&side(X,Z)<2.68};
 const exit=leaveHull(oneSide,tail,[car]);
 assert(exit&&side(exit.nx,exit.nz)>.99);
 const neighbour=person(4,1,-3.71,0,4);
 const people=new Map([[cell(neighbour.x,neighbour.z),neighbour]]);
 assert.equal(leaveHull(oneSide,tail,[car],people),undefined);
 const blocked={...P,segment:(x,z,X,Z)=>Math.abs(side(X,Z))<1.5};
 assert.equal(leaveHull(blocked,tail,[car]),undefined);
 // Three walkers touching each other at the end of the car. Steering
 // cannot move a neighbour. Each feet-first step is checked in advance.
 const lane=floor(2.79),outer=person(0,2.75,-3.874,2.35,9);
 const lead=person(1,2.002,-3.59,-1.94,8),last=person(2,2.78,-4.674,2.04,7);
 const men=[outer,lead,last],bins=new Map();
 function index(){
  bins.clear();
  for(const a of men){
   const k=cell(a.x,a.z);a.nextInBin=bins.get(k);bins.set(k,a)
  }
 }
 index();
 const yieldToCorner=leaveHull(lane,outer,[car],bins);
 assert(yieldToCorner&&yieldToCorner.nx*s+yieldToCorner.nz*c<-.99);
 const self=leaveHull(lane,outer,[car]);
 assert(self&&self.nx*s+self.nz*c>.8);
 const u={i:2,k:2,t:team,...world(0,32),yaw,heading:yaw,v:2,sup:0,men,inFile:true,
  path:[[s*40,c*40]],mode:'push',engage:-1,contact:-1,lock:-1,trail:[]};
 for(let i=1;i<=70;i++){
  index();
  for(const a of men){
   const x=a.x,z=a.z;
   advance(lane,u,a,i*.05,.05,bins,[car],[],2.2,c,s,(a.x-u.x)**2+(a.z-u.z)**2);
   assert(Math.hypot(a.x-x,a.z-z)<=.12101);
   assert(side(a.x,a.z)<=2.79001);
   const xGap=Math.max(0,Math.abs(side(a.x,a.z))-1.70),zGap=Math.max(0,-along(a)-3.27,along(a)-3.16);
   assert(Math.hypot(xGap,zGap)>=.44-1e-6);
   for(const q of men)if(q!==a)assert(Math.hypot(q.x-a.x,q.z-a.z)>=.8-1e-6)
  }
 }
 assert(along(lead)>-.5&&along(outer)>-2,[team,sign,yaw,along(lead),along(outer)].join(' '))
}
console.log('Pass at both shoulders, mirror teams, rotated hulls, legal footfalls, no wall or body overlap.');
