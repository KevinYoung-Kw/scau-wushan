// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {advance}=require('./actorMotion.js');
const {Intent}=require('./actorIntent16.js');
const {enlist}=require('./members.js');
const {cell}=require('./shelter.js');

function crossing(team,dir,state={},walker={},other={},geometry='free',traffic=[]){
 const u={i:0,t:team,k:2,slot:0,x:0,z:0,v:0,yaw:0,cap:1,people:1,hp:90,maxHp:90,
  mode:'push',stance:'assault',sup:0,engage:-1,lock:-1,path:[]};
 const s={u:[u],time:0,rules:{roster:'battalion',operation:'siege',pace:'realism',brigades:13,radius:16},
  sight:[[1],[1]],battle:{},sites:[],zones:[],damage:[],smokes:[],tasks:[],terrainEpoch:0,raids:[]};
 const P={height:()=>0,hit:()=>null,clear:()=>true,segment:()=>true};
 enlist(P,u,s);
 const m=u.men[0];
 Object.assign(u,{x:50*dir,path:[[80*dir,0]],flowing:true},state);
 Object.assign(m,{x:0,z:0,tx:5*dir,tz:0,vx:0,vz:0,yaw:Math.PI/2*dir,
  energy:1,tight:true,role:0,intent16:Intent.follow},walker);
 const q={id:16,team,hp:1,x:1.1*dir,z:0,tx:-4*dir,tz:0,vx:0,vz:0,
  rejoining:true,recover16:true,intent16:Intent.route,returnPath:[[0,0]],stuck:1,interval:3,tight:true,pose:0,...other};
 let left=0,right=0,look=0;
 P.segment=(x,z,X,Z,r)=>{
  assert.equal(r,.32);
  if(geometry==='divider'&&X===q.x&&Z===q.z)return false;
  if(Math.abs(Z)>.7){
   if(Math.abs(z)>.7){look++;if(geometry==='closed')return false}
   if(Z*dir<0){right++;return geometry==='free'}
   left++;if(geometry==='wall')return false
  }
  return true
 };
 const bins=new Map([[cell(q.x,q.z),q]]);
 for(const [i,[a,b,t]] of traffic.entries()){
  const n=cell(a,b);
  bins.set(n,{id:32+i,x:a,z:b,team:t??team,interval:3,hp:1,vx:0,vz:0,tx:a,tz:b,nextInBin:bins.get(n)})
 }
 const before=structuredClone(q);
 advance(P,u,m,2,.05,bins,[],[],2.2,0,dir,2500);
 assert.deepEqual(q,before);
 assert.ok(Math.hypot(m.x,m.z)<=.121001);
 assert.ok(Math.hypot(m.x-q.x,m.z-q.z)>=Math.min(Math.abs(q.x),.8)-1e-9);
 return {pos:[m.x*dir,m.z*dir],left,right,look}
}
for(const team of [0,1])for(const dir of [-1,1]){
 const at=(...a)=>crossing(team,dir,...a);
 const free=at(),one=at({},{},{},'one');
 assert.ok(free.right&&free.look&&free.pos[1]<0);
 assert.ok(one.right&&one.left&&one.look&&one.pos[1]>0);
 for(const shape of ['closed','wall','divider']){
  const normal=at({},{},{recover16:false},shape);
  assert.deepEqual(at({},{},{},shape).pos,normal.pos)
 }
 for(const s of [{manualOrder:true}])assert.equal(at(s).right,0);
 for(const m of [{aiming:true},{work:true},{runner:true},{help:true},{avoid:{}},{cover:{}},
    {role:1},{post:{x:2,z:0}},{stepAside:{}},{tight:false},{rejoining:true},{relocating:true},{reposition:{}},{intent16:Intent.march}]){
  assert.equal(at({},m).right,0)
 }
 for(const q of [{team:1-team},{id:1},{tx:4*dir},{tx:.9*dir,tz:4},{tight:false},
    {rejoining:false},{recover16:false},{stuck:0},{returnPath:null},{intent16:Intent.trail},{aiming:true},{work:true},{runner:true},{help:true},
    {avoid:{}},{cover:{}},{role:1},{relocating:true},{reposition:{}},{post:{}},{x:-1*dir},{x:3*dir}]){
  assert.equal(at({},{},q).right,0)
 }
 const busy=(actors,active)=>at({},{},{recover16:active},'one',actors).pos;
 for(const traffic of [[[0,.92*dir]],[[1.38*dir,.92*dir]],[[.31*dir,1.70*dir]]]){
  assert.deepEqual(busy(traffic,true),busy(traffic,false))
 }
 at({},{},{x:.8*dir});at({},{},{x:.6*dir});
}
console.log('PASS opposing return priority, shoulder and next step, wall, ordinary traffic, duties and loaded gaps');
