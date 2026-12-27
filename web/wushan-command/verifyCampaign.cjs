// Run from a standalone distribution with the simulator in engine/.
const B=require('../engine/sim.cjs'),assert=require('node:assert/strict');
for(const size of process.argv.includes('--matrix')?[24,4,16,8,12]:[24]){
 for(const mode of ['control','rotate','eliminate']){
  let s=B.init({size,mode,field:'campus',difficulty:'normal'}),start=performance.now(),ms=[],visible=[0,0],total=0;
  assert.equal(s.u.length,size*2);assert.equal(s.air.length,6);
  while(s.win<0&&total<18001){
   const now=performance.now();B.step(s,.05,2);ms.push(performance.now()-now);total++;
   if(total%20===0)for(const a of s.air){
    assert.ok(a.x>=-1600&&a.x<=1600&&a.z>=-1152&&a.z<=832&&a.y>55);
    if(a.contacts>0)visible[a.t]++
   }
  }
  assert.ok(s.win>=0);assert.ok(s.time<=900);
  ms.sort((a,b)=>a-b);
  const cost=v=>Math.round(v*100)/100;
  console.log(JSON.stringify({mode,size,time:s.time,win:s.win,reason:s.reason,kills:s.kills,score:s.score.map(Math.round),shots:s.stats.map(x=>x.shots),airObservations:visible,steps:total,mean:cost((performance.now()-start)/total),p99:cost(ms[Math.floor(ms.length*.99)]),max:cost(ms.at(-1))}))
 }
}
