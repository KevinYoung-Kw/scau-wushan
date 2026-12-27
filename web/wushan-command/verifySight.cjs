'use strict';
// Run from the package with Node.js 24: node source/verifySight.cjs
// Developers may supply the staging root as the first argument.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.argv.slice(2).find(a=>!a.startsWith('--'))||path.resolve(__dirname,'..');
const {physics}=require('./physical.js');
const {tactical,perspective,seenBy,sightStats}=require('./logic.js');
const {commandAI}=require('./ai.js');
const P=physics(require(path.join(root,'engine/base.cjs')).binary('physics.bin'));
const profile={barrel:1.95,aim:1.52,reload:3.8,range:95};
const B=tactical(P,Array(4).fill(profile),()=>{},a=>String(a.i));
function match(n=24){
 const u=Array.from({length:2*n},(_,i)=>({
  t:+(i>=n),i,slot:i%n,group:(i%n)>>2,army:(i%n)>>3,k:i%4,
  x:-669,z:-131,vision:100,dead:10,out:false,stance:'assault',
  lock:-1,contact:-1,engage:-1,shots:0,cd:0,path:[],hp:320,yaw:0,gun:0,
 }));
 return {u,time:0,win:-1,sight:[null,null],wrecks:[],damage:[],events:[],serial:0,
   fx:[],rules:{mode:'eliminate',difficulty:'normal',size:n},
   tasks:u.map(()=>null),plans:u.map(()=>null),commandLog:[['blue'],['red']],
   zones:[{x:-600,z:-130,i:0},{x:-596,z:-192,i:1},{x:-594,z:-65,i:2}],
   stats:[{shots:0},{shots:0}],brain:[0,0],tickStats:{private:1}};
}
const show=(s,i,x=-669,z=-131)=>Object.assign(s.u[i],{dead:0,x,z});
const open=(s,i)=>show(s,i,-608,-130);
const behind=(s,i)=>show(s,i,-672,-53);
const frame=s=>{s.time=+(s.time+.05).toFixed(2);B.sight(s,false)};

for(const n of [4,8,12,16,24]){
 const s=match(n),i=2*n-1;
 show(s,1);open(s,i);
 s.setup=true;B.sight(s);
 assert.equal(s.sight[0].length,2*n);
 assert(!seenBy(s,0,i)&&perspective(s,0).u[i].hidden);
 frame(s);assert(seenBy(s,0,i)&&seenBy(s,1,1));
 assert(seenBy(perspective(s,0),0,i));
 for(let j=0;j<19;j++)frame(s);
 const p=sightStats(s);
 assert.deepEqual([p.scans,p.checks],[6,15]); // initial pass plus five scans per second
 assert(p.cached>0);
}
{
 // Probe indices 32 apart on the SAME opposing side, beyond the gameplay cap.
 const s=match(40);show(s,1);open(s,41);behind(s,73);B.sight(s);
 assert(seenBy(s,0,41)&&!seenBy(s,0,73));
 behind(s,41);open(s,73);B.sight(s);
 assert(!seenBy(s,0,41)&&seenBy(s,0,73));
}
{
 const s=match(),a=show(s,1),b=open(s,45);
 a.lock=a.engage=a.contact=b.i;a.pending={secret:1};a.privateRoute='confidential';
 a.path=[[-669,-130,'internal']];s.tasks[1]={kind:'reserve'};s.tasks[45]={kind:'private'};
 s.plans[1]={kind:'first'};s.plans[45]={kind:'secret'};
 s.wrecks=[{id:1,t:0,x:-672,z:-53,k:3,seen:0},{id:2,t:1,x:-672,z:-53,k:3,seen:0}];
 B.sight(s);frame(s);
 const view=perspective(s,0);
 assert.equal(view.u[1].contact,45);assert.equal(view.u[1].pending,true);
 assert.deepEqual(view.u[1].path,[[-669,-130]]);
 assert.deepEqual(view.commandLog,['blue']);
 assert.equal(view.tasks[45],null);assert.equal(view.plans[45],null);
 assert.equal(view.plans[1].kind,'first');
 assert.deepEqual(view.wrecks.map(w=>w.id),[1]);
 assert(!('sight' in view||'tickStats' in view||'privateRoute' in view.u[1]||'path' in view.u[45]));
 assert(!JSON.stringify(view).includes('secret'));
 behind(s,45);frame(s);
 const lost=perspective(s,0);
 assert(lost.u[45].hidden&&!('x' in lost.u[45]));
 assert.deepEqual([lost.u[1].contact,lost.u[1].lock,lost.u[1].engage],[-1,-1,-1]);
 open(s,45);frame(s);assert(!seenBy(s,0,45)); // hidden until next acquisition
 show(s,0);frame(s);assert(seenBy(s,0,45)); // reinforcement
 a.dead=1;frame(s);assert(seenBy(s,0,45));
 s.u[0].dead=1;frame(s);assert(!seenBy(s,0,45));
}
{
 const s=match(),a=show(s,1),b=behind(s,45);
 B.sight(s);
 const initial=B.trace(a,b,s),stats=sightStats(s);
 assert(initial.hit&&initial.arc>0);
 B.trace(a,b,s);assert(!B.visible(a,b,s));
 assert.equal(sightStats(s).hits,stats.hits);
 assert(!B.fire(s,a,b));
 for(let i=0;i<3;i++){
  assert(B.fire(s,a,b,true));
  B.strike(s,s.fx.at(-1),a);
  B.sight(s,false);
 }
 assert.equal(s.damage[0].hp,0);
 const next=B.trace(a,b,s);
 assert(next.hit&&next.duration>initial.duration);
 assert.equal(perspective(s,1).fx.length,0);
 open(s,45);B.sight(s);assert.equal(perspective(s,1).fx.length,0);
 assert(!B.trace(a,b,s).hit&&B.visible(a,b,s));
 const other=match();
 assert.deepEqual(B.trace(show(other,1),behind(other,45),other),initial);
}
{
 // A probe immediately behind the exterior wall becomes observable as soon
 // as geometry changes, even if the next scan would normally be 150 ms away.
 const s=match(),a=show(s,1),b=show(s,45,-669,-106);
 B.sight(s);frame(s);assert(!seenBy(s,0,45));
 const start=[a.x,P.height(a.x,a.z)+profile.barrel,a.z],end=[b.x,P.height(b.x,b.z)+profile.aim,b.z];
 const d={...P.hit(...start,...end),r:2.8,hp:0};
 s.damage.push(d);frame(s);assert(seenBy(s,0,45));
 d.hp=1;frame(s);assert(!seenBy(s,0,45));
 s.damage.length=0;frame(s);assert(!seenBy(s,0,45));
}
{
 const s=match(),sent=[];
 for(let i=0;i<7;i++)show(s,i);
 s.u[0].stance='scout';s.u[1].stance='guard';s.plans[2]={kind:'active'};
 s.tasks[3]={kind:'reserve'};s.u[4].pending=true;s.u[5].safe=true;
 open(s,45);B.sight(s);frame(s);
 commandAI(s,0,(_s,_t,o)=>{sent.push(...o.ids);return 1},P,.05);
 assert.deepEqual(sent,[6]);
}
console.log('Sight checks OK: 5 Hz, observer handoff, 32+ separation, fog-safe frames, cache invalidation, AI ownership.');
// Optional deterministic sight benchmark. The probe points are synthetic,
// while both solvers use exactly the same packaged campus collision geometry.
if(process.argv.includes('--bench')){
 const eq=[{barrel:2.2,aim:1.36},{barrel:1.95,aim:1.52},{barrel:1.35,aim:1.08},{barrel:2.41,aim:1.45}];
 const sample=tactical(P,eq,()=>{},()=>{}),s=match();
 for(const u of s.u)Object.assign(u,{dead:0,vision:[127,100,70,87][u.k],
  x:-691+u.t*90+(u.i%6)*8,z:-207+Math.floor((u.i%24)/6)*27});
 let fullRays=0,fullMs=0,deferred=0;
 for(let k=0;k<=160;k++){
  s.time=k*.05;
  for(const u of s.u){u.x+=u.t?-.11:.11;u.z+=Math.sin(k*.01+u.i)*.16}
  if(k===60||k===120)s.u[5].dead=k===60?1:0;
  const start=performance.now(),observed=[];
  for(const a of s.u)if(!a.dead){
   const from=[a.x,P.height(a.x,a.z)+eq[a.k].barrel,a.z];
   for(const b of s.u)if(!b.dead&&a.t!==b.t&&!observed[b.i]&&
     (a.x-b.x)**2+(a.z-b.z)**2<=a.vision*a.vision){
    fullRays++;
    if(!P.hit(...from,b.x,P.height(b.x,b.z)+eq[b.k].aim,b.z,s.damage))observed[b.i]=true;
   }
  }
  fullMs+=performance.now()-start;
  const before=sightStats(s).scans;sample.sight(s,false);
  const full=sightStats(s).scans>before;
  for(const b of s.u){
   const seen=seenBy(s,1-b.t,b.i);
   if(full||seen)assert.equal(seen,!!observed[b.i]);
   else if(observed[b.i])deferred++;
  }
 }
 console.log({units:s.u.length,ticks:161,fullRays,fullMs,sweep:sightStats(s),deferred});
}
