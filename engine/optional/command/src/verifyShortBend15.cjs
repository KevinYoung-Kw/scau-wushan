// SPDX-License-Identifier: MIT
// A stationary teammate leaves one connected shoulder before a sharp bend.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {cell,claim}=require('./shelter.js');
const {bypassFile}=require('./makeRoom.js');

function test(scenario,team=0){
 const dir=team?-1:1,path=[[0,3*dir],[9*dir,3*dir]];
 const u={i:0,t:team,x:26*dir,z:3*dir,stance:'assault',engage:-1,path};
 let m={id:7,team,x:0,z:0,tx:0,tz:3*dir,tight:true,stuck:2,speed:0,rejoining:true,returnPath:path};
 const q={id:20,team,x:0,z:.9*dir,tx:0,tz:.9*dir,post:{arrived:true},tight:true,speed:0};
 const P={segment(x,z,X,Z,r){
  assert.equal(r,.32);
  if(scenario==='closed'&&X!==0)return false;
  if(scenario==='invisible'&&Z===q.z&&X===q.x)return false;
  if(scenario==='cut'&&x!==0&&X===0)return false;
  return X*dir<=0
 },route(){assert.fail('Unexpected search')},footRoute(){assert.fail('Unexpected search')}};
 const opts={
  manual:()=>u.manualOrder=true,returning:()=>q.rejoining=true,moving:()=>q.speed=1,
  exposed:()=>q.threat=true,worker:()=>q.work=true,crowd:()=>q.post=null,far:()=>q.z=2*dir,
  unsafe:()=>u.safe=true,short:()=>u.x=17*dir,hold:()=>u.path=[],guard:()=>u.stance='guard',
  work:()=>m.work=true,help:()=>m.help=true,avoid:()=>m.avoid={},role:()=>m.role=1,
  combat:()=>u.engage=2,site:()=>u.jobSite=1,alert:()=>m.threat=true,pending:()=>u.pending=true,
  running:()=>m.speed=1,open:()=>m.tight=false,crawling:()=>m.crawling=true,
  direct:()=>m.returnPath=null,flat:()=>m.returnPath=path.slice(0,1),wrong:()=>m.tx=.3,
  other:()=>q.team=1-team,behind:()=>q.z=-q.z,loose:()=>q.x=1.25*dir
 };
 opts[scenario]?.();
 let first=null;
 function step(t){
  const c={bins:new Map([[cell(q.x,q.z),q]]),claims:[new Map(),new Map()]};
  if(scenario==='claimed')claim(c.claims[team],{id:99},{x:-1.7*dir,z:.25*dir});
  m.stuck=t%5;m.tx=scenario==='wrong'?.3:0;m.tz=3*dir;
  if(scenario==='refresh'&&t===14.5)m.returnPath=null;
  else if(scenario==='refresh')m.returnPath=path;
  if(scenario==='drift'&&t===14)m.z=.65*dir;
  if(scenario==='newGuard'&&t===14)q.id++;
  bypassFile(P,u,m,t,c);
  if(m.stepAside?.short){
   first??=t;
   assert(P.segment(m.x,m.z,m.tx,m.tz,.32));
   assert(P.segment(m.tx,m.tz,path[0][0],path[0][1],.32));
  }
 }
 for(let j=0;j<=30;j++){
  if(scenario==='gap'&&j>=25&&j<=28)continue;
  step(j*.5);
  if(scenario==='save'&&j===22)m=deserialize(serialize(m))
 }
 assert.equal(first,['pass','save','refresh','takeover'].includes(scenario)?15:null,scenario);
 if(scenario==='takeover'){
  u.manualOrder=true;step(15.5);
  assert.equal(m.stepAside,null);assert.equal(m.tx,0);assert.equal(m.tz,3*dir)
 }
 assert.deepEqual(path,[[0,3*dir],[9*dir,3*dir]]);
 return Object.keys(opts)
}
const cases=['save','refresh','takeover','gap','newGuard','drift','claimed','closed','invisible','cut',...test('pass')];
for(const name of cases)test(name);
for(const name of ['pass',...cases])test(name,1);
console.log('Short bend checks passed',2*(cases.length+1));
