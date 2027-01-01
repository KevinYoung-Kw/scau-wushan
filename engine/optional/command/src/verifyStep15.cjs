// SPDX-License-Identifier: MIT
// Node 24. Verify the infantry marker can go around a solid face missing
// from the clearance grid, while thin and full-width walls still block motion.
const assert=require('node:assert/strict');
const {deployment}=require('./deployment.js');
const equipment=[null,{r:1.65,length:6.3,v:7.4},{r:.4,length:.6,v:3.6}];
function trial(side,span,mode){
 const dir=side?-1:1,end=[dir*21,0],queued=[dir*26,1],turn=[dir*7,0];
 const u={i:0,t:side,k:2,yaw:dir*Math.PI/2,x:0,z:0,path:[turn,end,queued],
  group:0,mode,people:15,men:[],engage:-1,contact:-1,v:0,wait:0};
 let calls=0,hits=0,steps=0,around=false,reached=false;
 const damage=[],height=(x,z)=>.05*z-.03*x;
 // The first step reaches a physical face just 6 mm ahead.
 const wall=(x,z,X,Z)=>{
  if(!span||(x*dir<.006)===(X*dir<.006))return false;
  return Math.abs(z+(Z-z)*(.006*dir-x)/(X-x))<span;
 };
 const P={height,clear:()=>true,segment:()=>true,
  hit(x,y,z,X,Y,Z,changes){
   calls++;
   assert.equal(changes,damage);
   assert(Math.abs(y-height(x,z)-.87)<1e-8&&Math.abs(Y-height(X,Z)-.87)<1e-8);
   if(wall(x,z,X,Z)){hits++;return {solid:true,ny:1}}
  }};
 const nav=deployment(P,equipment);
 for(let i=0;i<470&&u.path.length;i++){
  const {x,z}=u;
  nav.move(u,[u],.05,1.6,damage,()=>true);
  const d=Math.hypot(u.x-x,u.z-z);
  assert(d<=1.6*1.1*.05+1e-6&&!wall(x,z,u.x,u.z),'bounded steps may never cross a solid face');
  if(d)steps++;
  if(Math.abs(u.z)>=span&&u.x*dir<8)around=true;
  if(u.x===end[0]&&u.z===end[1])reached=true;
  if(u.path.length){
   assert.equal(u.path.at(-1),queued);
   if(!reached)assert.equal(u.path.at(-2),end);
   if(!span&&u.x*dir<7)assert.equal(u.path[0],turn);
  }
 }
 if(span===Infinity){
  assert(hits&&u.routeFailed&&!steps,'an impassable wall must report failure');
 }else{
  assert(!u.routeFailed&&reached&&u.x===queued[0]&&u.z===queued[1]);
  if(span)assert(hits&&around,'walk around the obstruction');
  else assert(!hits&&calls===steps,'no extra ray casts on an open route');
 }
}
for(const side of [0,1])for(const mode of ['push','move','return']){
 for(const span of [0,2.5,Infinity])trial(side,span,mode);
}
console.log('PASS infantry solid detour, mirrored slope, exact orders, open and sealed routes');
