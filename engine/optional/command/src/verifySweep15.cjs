// SPDX-License-Identifier: MIT
// Centrelines in this synthetic alley are clear, but the rear corner
// sweeps a wall. Keep the driver's orders at both ends of the exercise.
const assert=require('node:assert/strict');
const {easeBend,recoverTurn}=require('./vehicleTurnout.js');
const m={length:5.86,r:1.4};
function road(t,manual=false){
 const sign=t?-1:1,x=sign*-8,z=0;
 const into=[0,0],bend=[0,1],out=[16*sign,5],end=[24*sign,7],queued=[30*sign,7];
 const u={t,x,z,yaw:sign*Math.PI/2,path:[into,bend,out,end,queued],manualOrder:manual,mode:'push',engage:-1,stance:'assault'};
 const h={parkAfter:12,corner:into};
 function test(blocked,budget=true,goal=end){
  const old=u.path.slice();
  const wall=(x,z,a)=>!blocked&&(Math.abs(x)>1||Math.abs(a)>.92);
  const nav={local:()=>budget};
  easeBend({segment:()=>true},nav,u,[u],m,wall,{},goal,{history:h,now:8});
  assert.equal(u.path.at(-1),queued);assert.equal(u.path.at(-2),end);
  assert.equal(u.x,x);assert.equal(u.z,z);
  return old[0]!==u.path[0];
 }
 return {h,u,into,bend,test}
}
for(const t of [0,1]){
 const s=road(t);
 assert(!s.test(false,false));
 assert(s.test(false));
 assert(Math.abs(s.u.path[0][0])>m.r);
 assert.equal(s.u.path[2],s.h.corner);
 assert(!road(t,true).test(false));
 assert(!road(t).test(true));
 const leg=road(t);
 assert(!leg.test(false,true,leg.bend));
 for(const k of ['pending','engage','mode','stance','expired','earlier','turning']){
  const f=road(t);
  if(k==='pending')f.u.pending=true;
  if(k==='engage')f.u.engage=4;
  if(k==='mode')f.u.mode='hold';
  if(k==='stance')f.u.stance='guard';
  if(k==='expired')f.h.parkAfter=6;
  if(k==='earlier')f.h.corner=f.bend;
  if(k==='turning')f.u.yaw+=.7;
  assert(!f.test(false),k)
 }
}
function boxed(t,mode){
 const sign=t?-1:1;
 const wall=(x,z,a)=>{
  const sn=Math.sin(a),cs=Math.cos(a),l=m.length*.46;
  const at=(x,z)=>z+.165*(-x*sign)>-2.48;
  for(const k of [-1,0,1]){
   const X=x+k*m.r*.82*cs,Z=z-k*m.r*.82*sn;
   if(!at(X+sn*l,Z+cs*l)||!at(X-sn*l,Z-cs*l))return false
  }
  return true
 };
 const start=[0,2],exit=[7.4*sign,9.5],end=[13*sign,15],queued=[24*sign,15];
 const u={x:0,z:0,t,yaw:sign*.88,stance:'assault',path:[start,exit,end,queued],mode:'push',engage:-1,contact:-1,lock:-1};
 if(mode==='manual')u.manualOrder=true;
 if(mode==='busy')u.pending=true;
 if(mode==='contact')u.contact=1;
 // The second lane opens only after the bend.
 const P={segment:(x,z,a,b)=>mode!=='blocked'&&
  (b>.34||a*sign<.05&&a*sign>-.95)&&
  (Math.min(z,b)>=1||Math.max(sign*x,sign*a)<1.2)};
 const h={},nav={local:()=>mode!=='budget'};
 let accepted=false,max=0;
 for(let i=0;i<25;i++){
  let calls=0;
  const checked=(...a)=>{calls++;return wall(...a)};
  const r=recoverTurn(P,nav,u,[u],m,checked,{},end,{history:h,now:9+.05*i});
  max=Math.max(max,calls);
  assert.equal(u.x,0);assert.equal(u.z,0);
  assert.equal(u.path.at(-1),queued);assert.equal(u.path.at(-2),end);
  if(r!==null){accepted=r&&h.corner===exit;break}
 }
 assert(max<=280,'turn search exceeded test budget');
 if(mode==='open'){
  assert(accepted);assert.equal(u.path[3],start);assert.equal(u.path[4],exit);
  assert.equal(u.path.length,7);assert(u.path[0][0]*sign<0)
 }else assert(!accepted,mode)
}
for(const t of [0,1])for(const k of ['open','blocked','manual','contact','busy','budget'])boxed(t,k);
console.log('PASS adjoining bends, two reverse strokes, shared budget and preserved queued orders');
// A support vehicle at the rim has no direct route to the inner ring.
// It can take a side bay without pushing another crew into the queue.
const {advanceFile}=require('./vehicleTurnout.js');
function support(t,mode){
 const side=t?-1:1;
 const v={t,i:0,x:0,z:-33.45*side,yaw:t?Math.PI:0,k:3,path:[],engage:-1,contact:-1,routeFailed:true};
 const u={t,i:1,x:0,z:-41*side,k:1,path:[[0,0]]};
 const w={t,i:2,x:0,z:-55*side,k:1,path:[[0,0]]};
 const all=[v,u],memory=new WeakMap();
 if(mode==='queue')all.push(w);
 if(mode==='manual')v.manualOrder=true;
 if(mode==='arrived')v.routeFailed=false;
 if(mode==='busy')v.pending=true;
 const row={u,other:v,m:{r:1.65},now:45,history:{},queue:{since:mode==='early'?20:10},
  legs:[{x:0,z:u.z,fx:0,fz:side,n:40}],relief:{heads:[v],zone:{x:0,z:0},radius:32,state:{u:all},memory}};
 const road={segment:(x,z,X,Z)=>Math.abs(X)>Math.abs(Z-z)*1.45};
 const passed=advanceFile(road,{local:()=>mode!=='budget'},row,all,
  [null,{r:1.65,length:6.3},null,m],()=>mode!=='blocked',{});
 assert.equal(v.x,0);assert.equal(v.z,-33.45*side);
 assert.equal(passed,mode==='open',mode);
 if(passed){
  const d=Math.hypot(...v.path[0]);
  assert(d>=30.2&&d<33.45);
  assert.equal(memory.get(v.path).corner,v.path[0]);
 }else assert.equal(v.path.length,0);
}
for(const t of [0,1])for(const mode of ['open','arrived','early','queue','budget','blocked','busy','manual'])support(t,mode);
console.log('PASS support sidestep, unoccupied rim, queue and authority guards');
