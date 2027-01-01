// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {reserveCorridor,openCycles,passagePace}=require('./footCorridor.js');
const P={segment:()=>true};
function junction(left,middle,right,layout,counts,reverse){
 const s={time:20,u:[],tasks:[],plans:[]},rows=new WeakMap();
 const approach=(distance,dir,people)=>{
  const i=s.u.length,task=s.tasks[i]={autoSector:true},sign=reverse?-1:1;
  const samples=Array.from({length:10},(_,j)=>{
   const d=6*j,turn=dir&&d<distance;
   return turn?{d,x:(distance-d)*dir*sign,z:0,fx:-dir*sign,fz:0}:{d,x:0,z:(distance-d)*sign,fx:0,fz:-sign}
  });
  const {x,z}=samples[0],u={i,t:+reverse,k:2,x,z,people,engage:-1,contact:-1,stance:'assault',
   men:Array.from({length:people},()=>({hp:1,x,z})),path:[[0,0],[0,-50*sign],[75,-60]],mode:'push',spreadBound:7,v:.5};
  s.u.push(u);rows.set(u,{path:u.path,task,cap:.1,link:{entry:18,single:true},samples,pressureAt:2,last:{at:14}})
 };
 approach(left,1,counts[0]);approach(middle,0,counts[1]);approach(right,layout,counts[2]);
 for(let j=3;j<=6;j++)approach(22+j,0,15);
 const order=s.u.slice();
 if(reverse)s.u.reverse();
 for(const u of s.u){const a=rows.get(u);a.slot=reserveCorridor(P,s,u,a,rows)}
 return {s,rows,order}
}
function run(...args){
 const {s,rows,order}=junction(...args);
 const graph=()=>order.map(v=>rows.get(v).slot.leader);
 const cyclic=g=>g.some((_,id)=>{
  for(let steps=0;steps<g.length;steps++)id=g[id];
  return id!=null
 });
 const initial=graph();
 openCycles(s,s.u,rows);
 const after=graph();assert(!cyclic(after));
 if(!cyclic(initial))assert.deepEqual(after,initial);
 openCycles(s,s.u,rows);assert.deepEqual(graph(),after);
 return {initial,after}
}
let attempts=0,cycles=0;
for(const layout of [0,-1])for(let a=10;a<16;a++)for(let b=10;b<16;b++)for(let c=10;c<16;c++){
 for(const counts of [[7,15,7],[15,10,3],[15,15,15]]){
  const args=[a,b,c,layout,counts],forward=run(...args,false),mirror=run(...args,true);
  assert.deepEqual(forward,mirror);attempts++;
  if(forward.initial.some((id,i)=>id!==forward.after[i]))cycles++
 }
}
assert(cycles>0);
for(const mode of ['close','tie','waiting','opposite','manual','changed','missing','rear','reserved','moving']){
 const {s,rows,order}=junction(11,12,13,-1,[15,8,15],false);
 const [a,b,c]=order,slot=u=>rows.get(u).slot;
 for(const [u,id] of [[a,1],[b,2],[c,0]])rows.get(u).slot={leader:id,cap:0};
 if(mode!=='tie')rows.get(c).link.entry=6;
 if(mode==='waiting'||mode==='reserved')slot(c).waiting=true;
 if(mode==='reserved')slot(a).waiting=slot(b).waiting=true;
 if(mode==='opposite')b.t=1;
 if(mode==='manual')b.manualOrder=true;
 if(mode==='moving')rows.get(a).last.at=19;
 if(mode==='changed')b.path=b.path.slice();
 if(mode==='missing')s.u[1]=null;
 if(mode==='rear')slot(c).overlap=.23;
 const before=structuredClone(s),end=c.path[1],queued=c.path[2];
 openCycles(s,[b===s.u[1]?b:a],rows);
 const expected={close:2,tie:0,waiting:0,rear:2}[mode];
 for(const v of [a,b,c]){
  assert.equal(!!slot(v).release,v.i===expected,mode);
  if(v.i===expected)assert.equal(passagePace(s,v,rows.get(v)),mode==='rear'?.23:.53)
 }
 assert.deepEqual(s,before);assert.equal(c.path[1],end);assert.equal(c.path[2],queued)
 if(mode==='moving'){
  s.time+=3;openCycles(s,[b],rows);assert(slot(c).release)
 }
}
console.log('PASS',attempts,'mirrored junctions,',cycles,'cycles, manual orders, routes, oncoming and rear traffic');
