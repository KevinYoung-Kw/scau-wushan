// SPDX-License-Identifier: MIT
// A short opening falls between the samples used for long corridors.
const assert=require('node:assert/strict');
const {footFlow}=require('./footFlow.js');
const {trackRoute,routeRecord}=require('./routeTransaction.js');
const key=x=>JSON.stringify(x);
function trial(t,sign,mode){
 const end=[54*sign,16],later=end.slice(),far=[-60*sign,0];
 const squad=(i,x,way)=>({i,t,k:2,hp:100,people:12,cap:15,x:x*sign,z:0,mode:'push',
  stance:'assault',yaw:(i?-1:1)*sign*Math.PI/2,path:way,v:1.5,contact:-1,engage:-1,
  men:Array.from({length:12},(_,j)=>({hp:1,x:x*sign,z:j%4-1.5,vx:0,vz:0}))});
 const u=squad(0,-18,[[6*sign,0],[6*sign,16],end,later]);
 const v=squad(1,18,[far]);
 const task=()=>({autoSector:true,zone:1,sector:1,since:0,duty:'接替'});
 const s={time:1,battle:{},u:[u,v],tasks:[task(),task()],plans:[]};
 if(mode==='reverse')s.u.reverse();
 if(mode==='enemy')v.t=1-t;
 if(mode==='manual')u.manualOrder=true;
 if(mode==='remote')v.manualOrder=true;
 if(mode==='hidden')v.hidden=true;
 if(mode==='contact')u.contact=4;
 if(mode==='planned')s.plans[0]={};
 if(mode==='guard')u.stance='guard';
 if(mode==='fixed')s.tasks[1].autoSector=false;
 if(mode==='pending')v.pending=true;
 if(mode==='retreat')v.mode='move';
 if(mode==='march')u.march15=[{}];
 if(mode==='queue')v.serial15=true;
 if(mode==='cover')u.men[0].cover={};
 if(mode==='aim')u.men[0].aiming=true;
 if(mode==='avoid')v.men[0].avoid={until:9};
 if(mode==='same')v.path=[[85*sign,0]];
 if(mode==='near-stop')v.path=[[-9*sign,0],far];
 if(mode==='far')v.x=71*sign;
 const role=mode==='opposite';
 if(role){
  u.i=1;v.i=0;s.u=[v,u]
 }
 const original=u.path,initial=key(original),other=key(v.path);
 trackRoute(u,s.time,end);trackRoute(v,s.time,v.path[0]);
 const clear=(x,z,r)=>mode==='wide'||Math.abs(x)>r||z>10+r||mode!=='wall'&&Math.abs(z)+r<1.1;
 const legal=(x,z,X,Z,r)=>{
  const n=1+Math.ceil(Math.hypot(X-x,Z-z)*10);
  for(let i=0;i<=n;i++)if(!clear(x+(X-x)*i/n,z+(Z-z)*i/n,r))return false;
  return true
 };
 let credits=0,routes=0;
 const P={bounds:[-100,-100,100,100],clear,segment:legal,
  route(x,z,X,Z,r,opt){
   routes++;
   assert.equal(opt.localOnly,true);assert.deepEqual(opt.cursor16,{});assert.equal(opt.localBudget,3072);
   assert(opt.blocked.has(100*201+100));
   if(mode==='failed')return null;
   if(mode==='long')return [[-15*sign,58],[X,Z]];
   if(mode==='bad')return [[18*sign,1],[X,Z]];
   if(mode==='same-door')return [[6*sign,0],[7*sign,16],[X,Z]];
   return [[-12*sign,16],[X,Z]]
  }};
 const nav={active:w=>({end:w===u?end:w.path[0]}),local:()=>{credits++;return mode!=='budget'}};
 const flow=footFlow(P,nav);flow.update(s);
 assert.equal(u.path,original);assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),later);
 assert.equal(key(v.path),other);assert.equal(u.x,-18*sign);assert.equal(v.z,0);
 if(['clear','reverse','opposite'].includes(mode)){
  assert.equal(routes,1);assert.equal(credits,1);assert.equal(u.path.length,3);
  assert.equal(routeRecord(u).change.reason,'foot-relief');
  assert.equal(flow.records.get(u).shortGate.at,1);
  assert(legal(u.x,u.z,...u.path[0],.4)&&legal(...u.path[0],...end,.4));
  s.time=2;flow.update(s);
  assert.equal(routes,1);
  assert.equal(u.detours,1);assert.equal(u.path.at(-1),later);
  u.manualOrder=true;flow.update(s);
  assert.equal(u.path.at(-2),end)
 }else{
  assert.equal(key(u.path),initial,mode);
  assert.equal(routeRecord(u).change,undefined,mode);
  if(mode==='budget'){assert.equal(credits,1);assert.equal(routes,0)}
  if(mode==='near-stop')assert.equal(credits,0);
  if(['failed','long','bad','same-door'].includes(mode)){
   assert.equal(routes,1,mode);s.time=2;flow.update(s);assert.equal(routes,1,mode)
  }
 }
}
const cases=['clear','opposite','reverse','wide','wall','same','far','manual','remote','hidden','enemy',
 'contact','planned','guard','fixed','pending','retreat','march','queue','cover','aim','avoid','budget',
 'failed','long','bad','same-door','near-stop'];
for(const t of [0,1])for(const sign of [-1,1])for(const mode of cases)trial(t,sign,mode);
// Both files have bends beyond this doorway. The more promising branch
// is blocked. The other end must get a turn even after a missed refresh.
function pair(t,sign,mode){
 const stops=new Map();
 function squad(i,h){
  const d=(i?-1:1)*sign,x=-18*d;
  const end=[74*d,h],repeat=end.slice(),later=[-85*d,h];
  const u={i,t,k:2,hp:100,people:12,cap:15,x,z:0,mode:'push',stance:'assault',
   yaw:d*Math.PI/2,path:[[6*d,0],[6*d,h],end,repeat,later],v:1.5,contact:-1,engage:-1,
   men:Array.from({length:12},(_,j)=>({hp:1,x,z:j%4-1.5,vx:0,vz:0}))};
  stops.set(u,{end,repeat,later,original:u.path,initial:key(u.path)});
  trackRoute(u,1,end);return u
 }
 const u=squad(0,16),v=squad(1,mode==='other'?20:12),first=mode==='other'?v:u,next=first===u?v:u;
 const s={time:1,battle:{},u:[v,u],plans:[],tasks:[0,1].map(()=>({autoSector:true,zone:1,since:0}))};
 const clear=(x,z,r)=>Math.abs(x)>r||z>10+r||Math.abs(z)+r<1.1;
 const segment=(x,z,X,Z,r)=>{
  const n=1+Math.ceil(Math.hypot(X-x,Z-z)*10);
  for(let i=0;i<=n;i++)if(!clear(x+(X-x)*i/n,z+(Z-z)*i/n,r))return false;
  return true
 };
 let credits=0,cost=0;
 const log=[],P={bounds:[-100,-100,100,100],clear,segment,route(x,z,X,Z,r,opt){
  const a=x===u.x?u:v;
  assert.equal(opt.localOnly,true);assert.deepEqual(opt.cursor16,{});
  assert.equal(opt.localBudget,2400);cost+=opt.localBudget;
  assert.deepEqual([X,Z],stops.get(a).end);
  assert(Math.hypot(x-X,z-Z)>84);
  log.push(a.i);
  if(a===first||mode==='both')return null;
  return [[x*2/3,Z],[X,Z]]
 }};
 const nav={active:w=>({end:stops.get(w).end}),local:()=>{
  if(mode==='denied'&&s.time===2)return false;
  credits++;return true
 }};
 const flow=footFlow(P,nav);
 flow.update(s);assert.deepEqual(log,[first.i]);assert.equal(credits,1);
 for(const a of s.u)assert.equal(key(a.path),stops.get(a).initial);
 if(mode==='manual')next.manualOrder=true;
 if(mode==='denied'){
  s.time=2;flow.update(s);assert.equal(credits,1);assert.equal(log.length,1)
 }
 s.time=mode==='late'||mode==='denied'?9:2;flow.update(s);
 if(mode==='manual'){
  assert.equal(log.length,1);assert.equal(credits,1)
 }else{
  assert.deepEqual(log,[first.i,next.i],mode);assert.equal(credits,2);
  assert.equal(cost,4800);s.time+=1;flow.update(s);assert.equal(log.length,2)
 }
 for(const a of s.u){
  const {end,repeat,later,original,initial}=stops.get(a);
  assert.equal(a.path,original);assert.equal(a.path.at(-3),end);assert.equal(a.path.at(-2),repeat);
  assert.equal(a.path.at(-1),later);
  if(a===first||mode==='both'||mode==='manual'){
   assert.equal(key(a.path),initial);assert.equal(routeRecord(a).change,undefined)
  }else{
   assert.equal(a.path.length,4);assert.equal(routeRecord(a).change.reason,'foot-relief')
  }
 }
}
const pairs=['first','other','both','late','denied','manual'];
for(const t of [0,1])for(const sign of [-1,1])for(const mode of pairs)pair(t,sign,mode);
console.log('PASS',(cases.length+pairs.length)*4,'short gate cases, two teams, approach side, path ownership, route budget and no crossing through a wall');
