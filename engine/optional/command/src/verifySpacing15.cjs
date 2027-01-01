// SPDX-License-Identifier: MIT
// A firing unit stands beside the only return road. Extra spacing should
// prevent a second cluster initially, but never seal a physically safe exit.
const assert=require('node:assert/strict');
const {relieveQueue}=require('./vehicleQueue.js');
const {physics}=require('./physical.js');
const equipment=[null,{r:1.65,length:6.3,v:7.4}];
const w=61,n=w*171,buf=new ArrayBuffer(32+5*n);
new Int32Array(buf,0,8).set([0x57535048,1,-15,-60,45,110,n,0]);
const track=new Uint8Array(buf,32+3*n,n);
for(let i=0;i<n;i++){
 const x=i%w-15,z=(i/w|0)-60;
 const cross=x>=0&&x<=15&&(Math.abs(z+15)<=4||Math.abs(z-54)<=5);
 if(Math.abs(x)<=1||Math.abs(x-15)<=2||cross)track[i]=255
}
new Uint8Array(buf,32+4*n,n).set(track);
const P=physics(buf,null,{original:true});
function attempt(at,{fire=true,ally=true,wall=false,deny=false,hull=true}={}){
 const end=[0,82],after=[0,100],m=equipment[1];
 const common={x:0,z:0,k:1,t:0,yaw:0,v:0,engage:4,mode:'push',lock:-1,contact:-1};
 const u={...common,i:0,z:-10.4,engage:-1,path:[end,after]},other={...common,i:1,path:[[0,48]]};
 const side={...common,i:2,t:ally?0:1,x:22,z:30,engage:fire?4:-1,path:[]};
 const all=[u,other,side],frames=new WeakMap([[other,{u:other}]]),q={since:0};
 let budget=0;
 const nav={active:()=>({end}),local:()=>{budget++;return !deny}};
 const a={u,other,m,queue:q,history:{}};
 let result,round=0;
 do{
  a.now=at+round*.05;assert(round++<55);
  const p=wall?{...P,segment:(x,z,X,Z,r)=>z<=8&&Z<=8&&P.segment(x,z,X,Z,r)}:P;
  result=relieveQueue(p,nav,a,frames,all,equipment,()=>hull,[]);
 }while(q.search);
 assert(budget<=52);
 assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),after);
 assert.equal(u.x,0);assert.equal(u.z,-10.4);
 if(result){
  let start=[u.x,u.z];
  assert(u.path.some(p=>p[0]>=13));
  for(const b of u.path){
   assert(P.segment(...start,...b,m.r));
   start=b
  }
 }else assert.equal(u.path.length,2);
 return !!result
}
assert(!attempt(30));
assert(attempt(54));
assert(attempt(30,{fire:false}));
assert(attempt(30,{ally:false}));
assert(!attempt(55,{wall:true}));
assert(!attempt(55,{deny:true}));
assert(!attempt(55,{hull:false}));
console.log('PASS stagger beside parked combat, late fallback, hidden opposing orders, closed wall, pivot and budget');
