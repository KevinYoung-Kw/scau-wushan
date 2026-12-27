// Paired, deterministic seat swaps on the actual baked campus.
// Counts below are scenario diagnostics, never an estimate of human win rate.
'use strict';
const assert=require('node:assert/strict'),B=require('../engine/sim.cjs');
const {staff}=require('./resupply.js');
const compact=process.argv.includes('--short');
const focus=process.argv.includes('--top');
function play(size,blue,red,difficulty='normal'){
 const s=B.init({size,field:'campus',mode:'control',difficulty});
 const roles=[blue,red],ids=[0,1].map(t=>s.u.filter(u=>u.t===t).map(u=>u.i));
 const issue=(t,mode,o={})=>B.order(s,t,{ids:ids[t],mode,...o});
 const bot=blue==='bot'?(red==='bot'?2:3):(red==='bot'?1:0);
 const opening=[];
 for(const [t,role] of roles.entries()){
  if(role==='bot')continue;
  assert.equal(issue(t,'front',{front:-1}),size);
  if(role==='shield')assert.equal(issue(t,'defense',{action:'guard'}),size/4);
  if(role==='ground')continue;
  for(let k=0;k<3;k++){
   const zone=s.zones[(k===0?0:k===1?size<=4?0:size<=8?2:1:2)*3+1];
   issue(t,'air',{air:k,action:'patrol',x:zone.x,z:zone.z});
  }
 }
 let first=null;
 for(let n=0;n<18001&&s.win<0;n++){
  for(let t=0;t<=1;t++){
   if(roles[t]==='bot')continue;
   staff(s,t,()=>{},roles[t]==='ground'?'land':undefined);
   if(roles[t]==='ground')continue;
   if(n%180!==0)continue;
   const view=B.perspective(s,t),contacts=view.u.filter(u=>u.t!==t&&!u.hidden&&!u.dead);
   for(const a of view.air)if(a.mode==='ready'&&!a.evac&&a.k!==2){
    const z=view.zones[3*(a.k===0||size<=4?0:size<=8?2:1)+1];
    issue(t,'air',{air:a.k,action:'patrol',x:z.x,z:z.z})
   }
   if(s.time>54&&contacts.length){
    const p=contacts[0];issue(t,'air',{air:2,action:'drop',x:p.x,z:p.z})
   }
  }
  B.step(s,.05,bot);
  if(first==null&&s.stats.some(v=>v.shots||v.airShots||v.aaShots))first=s.time;
  if(n===1799)opening.push(...s.score.map(Math.round))
 }
 assert(s.win>=0);assert(s.score.every(Number.isFinite));
 const metrics={size,blue,red,difficulty,win:s.win,time:s.time,first,opening,score:s.score.map(Math.round),ground:s.kills};
 for(const k of ['supplies','bonus','drops','airShots','aaShots','airKills','intercepts'])metrics[k]=s.stats.map(v=>Math.round(v[k]));
 console.log(JSON.stringify(metrics))
}
for(const n of compact?[24]:focus?[24,12,8]:[24,12,8,16,4]){
 for(const [a,b] of [['line','line'],['bot','bot'],['line','bot'],['line','shield'],['ground','line']]){
  play(n,a,b);if(a!==b)play(n,b,a)
 }
}
