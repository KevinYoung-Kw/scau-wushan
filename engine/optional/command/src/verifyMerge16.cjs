// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {reserveCorridor,passagePace}=require('./footCorridor.js');
function scenario(side,sign,mode){
 const s={time:20,u:[],tasks:[],plans:[]},rows=new WeakMap(),P={segment:()=>true};
 const approach=(x,turn,people)=>{
  const i=s.u.length,task=s.tasks[i]={autoSector:true};
  const point=d=>turn&&d<x?{x:(x-d)*sign,z:0,fx:-sign,fz:0,d}:{x:0,z:x-d,fx:0,fz:-1,d};
  const home=point(0),u={i,t:side,k:2,x:home.x,z:home.z,people,engage:-1,contact:-1,stance:'assault',
   men:Array.from({length:people},()=>({hp:1})),path:[[0,0],[0,-50]],mode:'push',spreadBound:7,v:.5};
  const samples=Array.from({length:10},(_,j)=>point(6*j));
  const a={path:u.path,task,cap:.1,link:{entry:18,single:true},samples,pressureAt:2,last:{at:19.5}};
  s.u.push(u);rows.set(u,a);return [u,a]
 };
 const [u,a]=approach(mode==='far'?17:13,mode!=='same',mode==='equal'?15:7);
 const [v,b]=approach(10.6,false,15);
 if(mode==='new')b.pressureAt=15;
 if(mode==='mixed')a.pressureAt=undefined;
 if(mode==='already')b.link.entry=0;
 if(mode==='reverse')s.u.reverse();
 const initial=structuredClone(s);
 a.slot=reserveCorridor(P,s,u,a,rows);
 b.slot=reserveCorridor(P,s,v,b,rows);
 const shortFirst=['old','reverse'].includes(mode);
 assert.equal(a.slot.leader,shortFirst?undefined:v.i,mode);
 assert.equal(b.slot.leader,shortFirst?u.i:undefined,mode);
 assert.equal(a.slot.ahead??0,shortFirst?0:1);
 assert.equal(b.slot.ahead??0,shortFirst?1:0);
 assert.equal(passagePace(s,u,a)>1,shortFirst,mode);
 assert.equal(passagePace(s,v,b)>1,!shortFirst,mode);
 assert.deepEqual(s,initial)
}
const tests=['old','new','same','mixed','already','far','equal','reverse'];
for(const side of [0,1])for(const sign of [1,-1])for(const mode of tests)scenario(side,sign,mode);
console.log('PASS',tests.length*4,'merge priority, arrival, same lane and route ownership');