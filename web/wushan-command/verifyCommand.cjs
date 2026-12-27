'use strict';
const assert=require('node:assert/strict'),B=require('../engine/sim.cjs');
const run=(s,n)=>{for(let i=0;i<n;i++)B.step(s,.05,false)};
const pool=(i,n)=>Array.from({length:n},(_,k)=>i+k);
const plan=(ids,trigger={kind:'manual'})=>({mode:'plan',formation:'column',ids,trigger,
 first:{kind:'reserve',stance:'guard'},second:{kind:'zone',zone:1,stance:'assault'}});
const start=mode=>B.init({size:24,mode});
for(const size of [4,8,12,16,24]){
 const s=B.init({size});
 for(const team of [0,1]){
  const units=s.u.filter(u=>u.t===team),armies=new Set(units.map(u=>u.army));
  assert.equal(armies.size,s.rules.armies);
  assert.equal(armies.size*s.rules.brigades*4,size);
  for(const i of armies)assert.equal(units.filter(u=>u.army===i).length,4*s.rules.brigades)
 }
}
for(const side of [0,1]){
 const s=start(),base=side*24,id=base+8,a=pool(id,8),o=plan(a),old=s.stats[side].orders;
 const send=(cmd)=>B.order(s,side,cmd);
 assert.equal(send({...o,ids:[24-base]}),0);
 for(const trigger of [null,{},{kind:'capture',zone:-1},{kind:'time',at:0},{kind:'time',at:240},{kind:'time',at:2.5},{kind:'script'}])
  assert.equal(send({...o,trigger}),0);
 for(const second of [{kind:'focus'},{kind:'zone',zone:'0'},{kind:'rally',zone:3},{kind:'zone',zone:0,stance:'x'}])
  assert.equal(send({...o,second}),0);
 assert.equal(s.stats[side].orders,old);
 assert.equal(send(o),8);assert.equal(send({mode:'advance',ids:a}),0);
 assert.equal(s.u[id].stance,'guard');assert.equal(s.tasks[id].kind,'reserve');
 const foe=B.perspective(s,1-side);
 assert.ok(foe.plans.every(p=>p==null)&&foe.tasks.every(t=>t==null));
 assert.equal(foe.commandLog.length,0);
 assert.ok(!('stance' in foe.u[id])&&!('path' in foe.u[id]));
 assert.equal(send({mode:'safe',ids:[id]}),1);
 assert.equal(send({mode:'unplan',ids:[id+1]}),1);
 assert.ok(!s.plans[id+1]&&s.tasks[id+1]);
 assert.equal(send({mode:'cancel',ids:[id+2]}),1);assert.ok(!s.plans[id+2]&&!s.tasks[id+2]);
 assert.equal(send({mode:'move',ids:[id+3],x:-596,z:-192,queue:true}),1);
 assert.ok(!s.plans[id+3]&&!s.tasks[id+3]);
 run(s,2);assert.equal(send({mode:'advance',ids:a}),5);
 assert.equal(send({mode:'advance',ids:a}),0);assert.equal(s.u[id].stance,'assault');assert.equal(s.plans[id].phase,2);
 assert.equal(s.stats[side].transitions,1);
 assert.equal(send(plan(pool(base,8),{kind:'time',at:1})),8);
 run(s,17);assert.equal(s.plans[base].phase,1);run(s,1);assert.equal(s.plans[base].phase,2);
 assert.equal(s.plans[base].phaseAt,1);
 assert.equal(send(plan(pool(base+16,8),{kind:'capture',zone:0})),8);
 s.zones[0].team=1-side;run(s,1);assert.equal(s.plans[base+16].phase,1);
 s.zones[0].team=side;s.zones[0].bar=side?-1:1;run(s,2);assert.equal(s.plans[base+16].phase,2);
 assert.equal(s.stats[side].transitions,3);
 assert.ok(!B.perspective(s,1-side).commandLog.length);
}
{
 const s=start('eliminate'),o=plan([1]);
 assert.equal(B.order(s,0,o),0);o.second.kind='rally';
 assert.equal(B.order(s,0,o),1);
 assert.equal(B.order(s,0,{...o,trigger:{kind:'capture',zone:1}}),0);
}
{
 const s=start('rotate'),o=plan([4],{kind:'time',at:45});o.second={kind:'focus',stance:'guard'};
 assert.equal(B.order(s,0,o),1);
 s.time=44.95;run(s,2);
 assert.equal(s.tasks[4].zone,1);assert.equal(s.plans[4].phase,2);
}
function pair(){
 const s=B.init({size:4}),a=s.u[1],b=s.u[5];
 for(const x of s.u)if(x!==a&&x!==b)x.dead=1e6;
 Object.assign(b,{x:-608,z:-130,safe:true});B.sight(s);return {s,a,b}
}
{
 const {s,a,b}=pair();const x=a.x,z=a.z;
 B.order(s,0,{mode:'stance',ids:[a.i],stance:'scout'});
 B.order(s,0,{mode:'push',x:-610,z:-131,ids:[a.i]});
 run(s,10);assert.equal(a.contact,b.i);assert.equal(a.shots,0);assert.equal(s.stats[0].reports,1);
 assert.equal(a.x,x);assert.equal(a.z,z);assert.ok(B.perspective(s,0).commandLog[0].text.includes('侦察上报'));
 assert.equal(B.perspective(s,1).commandLog.length,0);
 Object.assign(b,{x:-672,z:-53});B.sight(s);run(s,3);
 assert.equal(a.contact,-1);assert.equal(a.shots,0);
}
{
 const {s,a}=pair();
 B.order(s,0,{mode:'push',ids:[a.i],x:-600,z:-130});
 assert.equal(B.order(s,0,{mode:'stance',ids:[a.i],stance:'guard'}),1);
 assert.equal(B.pendingCount(s),0);assert.equal(a.path.length,0);assert.ok(s.tasks[a.i].guard);
 const x=a.x,z=a.z;run(s,90);
 assert.ok(Math.hypot(a.x-x,a.z-z)<9);assert.ok(a.shots>0);
}
{
 const {s,a,b}=pair();
 b.hp=1;B.order(s,1,plan([b.i],{kind:'time',at:5}));
 b.safe=true;assert.ok(B.fire(s,a,b));run(s,19);
 assert.equal(s.wrecks.length,1);assert.ok(b.dead>0);
 assert.equal(B.perspective(s,0).wrecks.length,1);
 s.wrecks[0].seen=2;assert.equal(B.perspective(s,0).wrecks.length,0);assert.equal(B.perspective(s,1).wrecks.length,1);
 run(s,90);assert.equal(s.plans[b.i].phase,2);assert.equal(s.tasks[b.i].zone,1);
 run(s,280);assert.ok(!b.dead);assert.equal(s.stats[1].reinforced,1);
 assert.equal(s.tasks[b.i].zone,1);assert.equal(b.stance,'assault');
}
{
 const s=start();
 for(const team of [0,1])assert.equal(B.order(s,team,{mode:'push',ids:pool(team*24,24),x:-600,z:-130}),24);
 let frames=0;while(B.pendingCount(s)&&frames++<100){const e=B.pump(s);assert.ok(e.last<=3)}
 assert.ok(frames>=16&&frames<100);
 assert.equal(B.pendingCount(s),0);assert.equal(s.time,0);
 console.log('48-unit preflight',frames,'slices',B.metrics(s).navigation);
}
console.log('Command suite PASS — hierarchy, triggers, malformed orders, privacy, posture, overrides, replacements, wrecks and routing.');
