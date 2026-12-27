'use strict';
// node source/verifyCampaignAI.cjs [staging-root] [--seconds=65]
// Lightweight checks for every configuration plus three real navigation samples.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const args=process.argv.slice(2),root=args.find(a=>!a.startsWith('--'));
const seconds=Number(args.find(a=>a.startsWith('--seconds='))?.split('=')[1]??65);
assert(seconds>0&&seconds<=900);
const read=name=>root?fs.readFileSync(path.join(root,'site',name)):require('../engine/base.cjs').binary(name);
const P=require('./physical.js').physics(require('./campusCodec.js').unpackCampus(read('campus.dat')),read('path.bin'));
require('./infantry.js').installInfantry(P,read('foot-campus.bin'));
const B=require('./sim.js').exercise(P),{commandAI}=require('./ai.js');
function init(size,mode,difficulty){
 const s=B.init({size,mode,difficulty,field:'campus'});
 assert.equal(s.zones.length,9);
 return s;
}
for(const size of [4,8,12,16,24])for(const mode of ['control','rotate','eliminate'])
 for(const difficulty of ['easy','normal','hard']){
  const s=init(size,mode,difficulty);
  s.time=1;s.sight=[new Uint8Array(size*2),new Uint8Array(size*2)];
  for(const u of s.u.slice(size))for(const key of ['x','z','hp'])
   Object.defineProperty(u,key,{get(){throw new Error('Read hidden contact '+key)}});
  s.tasks[0]={kind:'zone',zone:0};s.plans[1]=[{mode:'hold'}];s.u[2].stance='guard';
  const sent=[];
  const record=(_s,t,o)=>{
   assert.equal(t,0);assert.equal(o.mode,'push');
   const [i]=o.ids;assert(i>=3&&i<size);assert(Number.isFinite(o.x+o.z));
   sent.push(i);s.u[i].path=[[o.x,o.z]];return 1;
  };
  commandAI(s,0,record,P,.05);
  assert.equal(sent.length,size-3);
  s.time=18;commandAI(s,0,record,P,.05);
  assert.equal(sent.length,size-3,'Interrupted a long route');
  if(mode==='rotate'){
   s.time=s.aiPlans[0][3].expires+.05;s.activeZone=Math.floor(s.time/s.rules.rotation)%9;
   commandAI(s,0,record,P,.05);assert(sent.length>size-3);
  }
 }
for(const args of [[4,'eliminate','easy'],[12,'rotate','hard'],[24,'control','normal']]){
 const s=init(...args),origins=s.u.map(({x,z})=>({x,z}));
 let moved=[];
 for(let tick=0;tick<seconds*20&&s.win===-1;tick++){
  B.step(s,.05,2);
  if(tick===Math.min(199,Math.ceil(seconds*20)-1)){
   moved=s.u.filter(u=>Math.hypot(u.x-origins[u.i].x,u.z-origins[u.i].z)>1);
   if(seconds>=10)for(const t of [0,1])for(let army=0;army<s.rules.armies;army++)
    assert(moved.some(u=>u.t===t&&u.army===army),'An entire front is stationary');
  }
 }
 assert(s.stats.every(v=>v.orders>0));
 if(seconds>=65&&s.rules.mode==='control')assert(s.score.some(n=>n>0));
 console.log(JSON.stringify({args,time:s.time,moved:moved.length,score:s.score,
   orders:s.stats.map(v=>v.orders),navigation:B.metrics(s).navigation}));
}

