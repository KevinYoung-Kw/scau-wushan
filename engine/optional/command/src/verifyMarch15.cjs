// SPDX-License-Identifier: MIT
// A support file and a reserve in the same approach can keep their
// orders through the bend. A real relief candidate can still take over.
const assert=require('node:assert/strict');
const {relieve,frontCapacity}=require('./sectorSpace.js');
function run(t,mode){
 const z={x:400,z:0,i:7,team:1-t};
 const s={time:100,battle:{phase:3,approaches:[],moveAt:[200,200]},
  rules:{pace:'realism',radius:32},zones:[],tasks:[],u:[]};
 s.battle.approaches[7]=5;s.zones[z.i]=z;
 const n=frontCapacity(s,t,z),support=n+6,reserve=n+12,side=t?1:-1;
 const far=mode==='near'?80:mode==='approach'?310:450;
 for(let i=0;i<=reserve+(mode==='third'?1:0);i++){
  const q=i===support,r=i===reserve,extra=i>reserve;
  const d=q?far:r?far-(mode==='ahead'?129:mode==='distant'?72:6):extra?far+8:0;
  const x=z.x+side*d,waiting=q||r,moving=waiting&&!(r&&mode==='parked');
  const path=moving?[[x-side*16,0],[x-side*52,1]]:[];
  s.u.push({i,t,k:2,x,z:0,path,engage:q&&mode==='contact'?1:-1,contact:-1,
   stance:'assault',people:q&&mode==='weak'?3:15,cap:15,claimZone:z.i,
   occupying:waiting||extra?0:4,flowing:moving&&!(mode==='open'&&r),
   routeFailed:q&&mode==='failed',pending:q&&mode==='pending',manualOrder:q&&mode==='manual'});
  s.tasks.push({sector:1,zone:z.i,forZone:z.i,life:0,seat:i,autoSector:!(r&&mode==='fixed'),
   since:1,lastDistance:d,progressAt:q?(mode==='elapsed'?52:73):100,retries:q&&mode==='retry'?3:0,
   duty:i<n?'入点':i<n+6?'侧翼':i<reserve?'支援':'接替'})
 }
 const orig=s.u[support].path,spare=s.u[reserve].path,changed=[];
 relieve(s,t,(_,u)=>changed.push(u.i),{segment:()=>true});
 if(['queued','manual','pending','contact'].includes(mode)){
  assert.deepEqual(changed,[],mode);assert.equal(s.u[support].path,orig);
  assert.equal(s.u[reserve].path,spare)
 }else assert.deepEqual(changed,[support,reserve+(mode==='third'?1:0)],mode)
}
for(const t of [0,1])for(const mode of ['queued','near','approach','distant','weak','open','ahead','parked',
 'third','elapsed','retry','failed','manual','pending','contact','fixed'])run(t,mode);
console.log('PASS adjacent marching files keep their route, alternative relief and protected orders on both sides');
