// SPDX-License-Identifier: MIT
// A visible first metre followed by a long leg which vanishes on turning.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {routeOne}=require('./actorRoute.js');
const scenarios=['normal','save','manual','contact','shortWait','expired','differentGoal',
 'differentStart','changedWait','moved','open','near','otherLeg','newGoal','graphFail',
 'fresh','noNext','noGraph','missingGrid','long'];
for(const t of [0,1])for(const scenario of scenarios){
 const a=t?-1:1;
 const u={t,x:60*a,z:0,v:0,engage:-1,path:[[60*a,0],[70*a,0]],stance:'assault'};
 let m={x:0,z:0,j:4,next:64,roomWait:{x:0,z:0,since:100,last:115},rejoining:true};
 const grid=()=>[[a,0],[20*a,5],[60*a,0]],picked=[];
 const P={
  clear:()=>true,segment:(x,z,X,Z)=>Math.hypot(x-X,z-Z)<6,
  route:()=>{
   picked.push('grid');
   if(scenario==='missingGrid')return null;
   if(scenario==='open')return [[3*a,0],[20*a,0]];
   if(scenario==='otherLeg')return [[a,0],[6*a,0]];
   return grid()
  },
  footRoute:(x,z,X,Z,r,o)=>{
   assert.equal(r,.4);assert.equal(o.partial,true);
   picked.push('foot');
   return scenario==='graphFail'?null:[[0,a*3],[20*a,6],[60*a,0]]
  }
 };
 const run=(now)=>{
  const n=picked.length;
  routeOne(P,{u,m},now);
  assert.equal(picked.length,n+1,scenario);
 };
 if(scenario==='noGraph')P.footRoute=null;
 if(scenario==='noNext')u.path=[];
 if(scenario==='near')u.x=15*a;
 if(scenario==='long')u.x=103*a;
 if(scenario==='fresh')m.roomWait=null;
 run(115);
 if(scenario==='long'){assert.equal(picked[0],'foot');continue}
 assert.equal(picked[0],'grid');
 if(scenario==='save')m=deserialize(serialize(m));
 const now=scenario==='expired'?122:scenario==='shortWait'?116:118;
 if(m.roomWait)m.roomWait.last=now;
 if(scenario==='differentGoal')u.path.at(-1)[0]+=3;
 if(scenario==='newGoal')u.x+=a*19;
 if(scenario==='differentStart')m.roomWait.since=116;
 if(scenario==='moved')m.z=1.6;
 if(scenario==='manual')u.manualOrder=true;
 if(scenario==='contact')u.engage=2;
 if(scenario==='changedWait')m.roomWait=null;
 run(now);
 const via=['normal','save','graphFail','missingGrid'].includes(scenario);
 assert.equal(picked[1],via?'foot':'grid',scenario);
 if(scenario==='graphFail'){
  m.roomWait.last=119;run(119);assert.equal(picked[2],'grid');
 }
 if(scenario==='normal'||scenario==='save'){
  assert.equal(m.tx,0);assert.equal(m.tz,3*a);assert.equal(m.localMiss,null);
  assert.equal(m.x,0);assert.equal(m.z,0);
  assert.deepEqual(u.path,[[60*a,0],[70*a,0]]);
 }
}
console.log('Return route checks passed',scenarios.length*2);
