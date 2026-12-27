// Run from the distribution. Deterministic seat swaps with actual navigation.
const B=require('../engine/sim.cjs'),assert=require('node:assert/strict');
function issue(s,t,mode='front',extra={}){
 return B.order(s,t,{mode,front:-1,ids:s.u.filter(v=>v.t===t).map(v=>v.i),...extra})
}
const sizes=process.argv.includes('--matrix')?[24,4,8,12,16]:[24];
for(const size of sizes){
 for(const bot of [0,1,3,2]){
  const s=B.init({field:'campus',mode:'control',size});
  assert.equal(issue(s,0,'front',{front:4}),0);
  for(let t=0;t<2;t++){
   if(bot===2||bot===1&&t===1||bot===3&&t===0)continue;
   assert.equal(issue(s,t),size);
   for(let k=0;k<3;k++)assert.equal(issue(s,t,'air',{action:'patrol',x:s.zones[3*k+1].x,z:s.zones[3*k+1].z,air:k}),1);
   assert(B.perspective(s,t).tasks.filter(a=>a?.front!=null).length===size);
   assert(B.perspective(s,t).tasks.every((a,i)=>s.u[i].t===t||a===null))
  }
  let frames=[],n=0;
  while(s.win<0&&n++<18001){
   B.step(s,.05,bot);
   if(n%1200===0&&n<=7200){
    const z=s.zones.map(b=>b.contest?'*':b.team<0?'_':b.team?'R':'B').join('');
    const groups=[0,1].map(t=>Array.from({length:size/4},(_,k)=>{
     const family=s.u.filter(u=>u.t===t&&u.group===k),u=family[1],a=s.tasks[u.i],p=s.zones[a?.zone];
     return !p?'':String.fromCharCode(65+p.i)+Math.round(Math.hypot(u.x-p.x,u.z-p.z))+(u.dead?'d':u.routeFailed?'f':u.pending?'p':u.path.length?'m':'')
    }).join(' '));
    frames.push([s.time,z,...s.score.map(Math.round),...groups])
   }
  }
  assert(s.win>=0&&s.win<=2);
  console.log(JSON.stringify({size,bot,win:s.win,time:s.time,k:s.kills,points:s.score.map(Math.round),drops:s.stats.map(v=>v.drops),frames}))
 }
}
