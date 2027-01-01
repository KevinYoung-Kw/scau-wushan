// SPDX-License-Identifier: MIT
// A diversion must not discard a free parallel street for an occupied doorway.
const assert=require('node:assert/strict');
const {divert}=require('./footTraffic.js');
const {trackRoute,routeRecord}=require('./routeTransaction.js');
function example(side,sign,mode){
 const s={time:7,battle:{},u:[],tasks:[]};
 const g=(i,x,z,path)=>({i,k:2,t:side,x,z:z*sign,path,v:1.4,mode:'push',stance:'assault',engage:-1,contact:-1,
  men:Array.from({length:9},(_,j)=>({hp:1,x:x+j-4,z:z*sign}))});
 const end=[60,0],repeated=end.slice(),last=[90,8],later=[-25,20*sign];
 const u=g(0,0,0,[end,repeated,last]);
 const k=mode==='stagger'?8:14;
 const a=[0,k*sign],b=[0,(k+3)*sign],c=[0,30*sign],vEnd=a.slice();
 const direct=mode==='simplified'||mode==='direct-clear'||mode==='direct-queued';
 const gate=direct?b:a;
 const v=g(1,0,39,[c,b.slice(),vEnd,later]);
 if(mode==='same')v.path=[c,a.slice(),b.slice(),vEnd,later];
 if(mode==='enemy')v.t=1-side;
 if(mode==='hidden')v.hidden=true;
 if(mode==='manual')u.manualOrder=true;
 if(mode==='fixed')u.contact=3;
 if(mode==='parallel')v.path=[[1,17*sign],[1,14*sign],later];
 if(mode==='long')v.z=52*sign;
 const stop=mode==='queued'||mode==='direct-queued'?c:v.path.at(-2);
 trackRoute(u,s.time,end);trackRoute(v,s.time,stop);
 const holder=u.path,peer=v.path.slice();
 s.u.push(u,v,g(2,18,1,[]),g(3,18,-1,[]));
 const nav={active:q=>({end:q===u?end:stop}),local:()=>true};
 const P={bounds:[-10,-60,120,60],segment(x,z,X,Z){
  if(mode==='wide'||mode==='direct-clear'||x||z!==gate[1]||z!==Z||X===0)return true;
  return mode==='one-side'&&X<0
 },footRoute:()=>[...(direct?[]:[a]),b,[0,24*sign],[42,24*sign],end.slice()],
 route:()=>mode==='alternate'?[[0,-24*sign],[42,-24*sign],end.slice()]:null};
 divert(P,nav,s,u);
 assert.equal(u.path,holder);assert.equal(holder.at(-3),end);
 assert.equal(holder.at(-2),repeated);assert.equal(holder.at(-1),last);
 assert.equal(v.path.length,peer.length);
 for(let i=0;i<peer.length;i++)assert.equal(v.path[i],peer[i]);
 assert.equal(routeRecord(v).change,undefined);
 if(['closed','manual','fixed','simplified'].includes(mode)){
  assert.equal(holder.length,3,mode);assert.equal(routeRecord(u).change,undefined);assert.equal(u.v,1.4);
  assert.equal(u.waitLine,undefined)
  if(mode==='closed'||mode==='simplified'){
   s.time+=12;u.z=19*sign;
   P.footRoute=()=>[[0,14*sign],[0,24*sign],[42,24*sign],end.slice()];
   divert(P,nav,s,u);
   assert.equal(holder.length,3);assert.equal(routeRecord(u).change,undefined)
  }
 }else{
  assert.equal(u.detours,1,mode);assert.equal(routeRecord(u).change.reason,'foot-arc');
  assert.deepEqual(holder[0],mode==='alternate'?[0,-24*sign]:gate)
 }
}
const modes=['closed','queued','wide','one-side','same','stagger','manual','fixed','enemy','hidden','parallel','long','alternate',
 'simplified','direct-clear','direct-queued'];
for(const mode of modes)for(const side of [0,1])for(const sign of [1,-1])example(side,sign,mode);
console.log('PASS',4*modes.length,'approach cases, both teams, mirrored gates, open shoulders, alternate paths and order endpoints');
