'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const B=require(path.join(root,'engine/sim.cjs'));
const source=require(path.join(root,'engine/base.cjs')).binary('physics.bin');
const {physics}=require('./physical.js'),p=physics(source);
console.log('Geometry',p.bounds,source.readInt32LE(28),'triangles');
function ticks(s,seconds){for(let i=0;i<seconds*20;i++)B.step(s,.05,false)}
function isolate(blocked){
 const s=B.init(),a=s.u[1],b=s.u[5];
 for(const u of s.u){u.safe=true;if(u!==a&&u!==b)u.dead=1e6}
 Object.assign(b,blocked?{x:-672,z:-53}:{x:-608,z:-130});
 B.sight(s);
 return {s,a,b};
}
for(const blocked of [true,false]){
  const {s,a,b}=isolate(blocked);
  const q=B.trace(a,b,s);
  assert.equal(!!q.hit,blocked);
  assert(q.arc>0&&q.duration>0);
  assert(Math.abs(q.arc-1.75*q.duration*q.duration)<1e-6);
  const fog=B.perspective(s,0);
  assert.equal(!!fog.u[5].hidden,blocked);
  assert(!('path' in fog.u[5])&&!('brain' in fog));
  assert.equal('x' in fog.u[5],!blocked);
  assert.equal(B.order(s,0,{mode:'target',enemy:5,ids:[1]}),blocked?0:1);
  assert.equal(B.order(structuredClone(fog),0,{mode:'target',enemy:5,ids:[1]}),blocked?0:1);
  if(blocked)assert.equal(B.fire(s,a,b),false);
  assert.equal(B.fire(s,a,b,true),true);
  assert.equal(s.fx[0].blocked,blocked);
  assert.equal(B.perspective(s,1).fx.length,blocked?0:1);
  ticks(s,1);
  assert.equal(b.hp,blocked?320:272);
  console.log(blocked?'Building':'Open street',b.hp);
}
{
 const {s,a,b}=isolate(true),other=isolate(true);
 const before=B.trace(a,b,s);
 for(let j=2;j>=0;j--){
  assert(B.fire(s,a,b,true));
  ticks(s,1);
  assert.equal(s.damage.length,1);
  assert.equal(s.damage[0].hp,j);
  assert.equal(b.hp,320);
  assert.equal(B.perspective(s,1).damage.length,0);
 }
 const after=B.trace(a,b,s);
 assert(after.hit&&after.duration>before.duration); // the next wall still blocks
 assert.deepEqual(B.trace(other.a,other.b,other.s),before); // no shared room damage
 const [x,y,z]=before.end;
 assert(p.hit(x,y,z-.75,x,y,z+.75));
 assert(!p.hit(x,y,z-.75,x,y,z+.75,s.damage));
 // Repeat through the regular command path and verify it stops at a single opening.
 const cmd={mode:'breach',ids:[1],x,y,z};
 assert.equal(B.order(other.s,0,cmd),1);
 ticks(other.s,10);
 assert.equal(other.s.damage[0].hp,0);
 assert.equal(other.a.mode,'hold');
 assert.equal(B.order(other.s,0,cmd),0);
 assert.equal(other.a.shots,3);
 console.log('Breach, residual wall, event filtering and room isolation OK');
}
{
 const {s,a,b}=isolate(false);
 b.hp=1;assert(B.fire(s,a,b,true));ticks(s,.9);
 assert(B.perspective(s,0).fx.some(h=>h.done&&h.blast));
 assert(B.perspective(s,0).u[5].hidden);
}
{
 const {s,a,b}=isolate(false);
 assert(B.order(s,0,{mode:'target',ids:[1],enemy:5}));
 Object.assign(b,{x:-672,z:-53});
 ticks(s,.1);
 const fog=B.perspective(s,0);
 assert.deepEqual(fog.u[5],{i:5,t:1,k:1,slot:1,group:0,hidden:true,dead:1});
 assert.equal(fog.u[1].lock,-1);
 assert.equal(B.order(s,0,{mode:'target',ids:[1],enemy:5}),0);
 assert.equal(B.order(s,1,{mode:'target',ids:[5],enemy:1}),0);
 assert.equal(B.order(s,0,{mode:'breach',ids:[1],x:Infinity,y:1,z:-130}),0);
 assert.equal(B.order(s,0,{mode:'breach',ids:[1],x:-669,y:1e9,z:-110}),0);
 assert.equal(B.order(s,0,{mode:'move',ids:[1],x:1e10,z:-120}),0);
 assert.equal(B.order(s,0,{mode:'move',ids:[1],x:NaN,z:-120}),0);
 assert.equal(B.order(s,0,{mode:'move',ids:[1],x:null,z:-120}),0);
 console.log('Sight loss, projectile effects and order validation OK');
}
const s=B.init(),u=s.u[1],x=u.x,z=u.z;
assert(!p.clear(-670,-90,1.65));
assert.equal(B.order(s,0,{ids:[1],mode:'move',x:-670,z:-90}),0);
assert.equal(B.order(s,1,{ids:[1],mode:'move',x:-600,z:-130}),0);
assert.equal(B.order(s,0,{ids:[1],mode:'move',x:-600,z:-130}),1);
for(let i=0;i<40;i++){B.step(s,.05,false);assert(p.clear(u.x,u.z,1.65))}
assert(Math.hypot(u.x-x,u.z-z)>1);
const ground=p.height(x,z);
assert(p.hit(x,ground+1,z,x,ground-1,z));
const match=B.init();
for(let i=0;i<=4801&&match.win===-1;i++)B.step(match,.05,2);
assert(match.win!==-1);
console.log('Road movement, terrain, unit ownership and match completion OK',match.score);
assert.deepEqual(B.rules({size:13,mode:'unknown',difficulty:'auto',target:1,limit:1,stock:999}),
 {size:4,brigades:1,armies:1,mode:'control',field:'lake',rotation:45,radius:20,difficulty:'normal',target:150,limit:240,stock:4});
for(const mode of ['control','rotate','eliminate'])for(const size of [4,8,12,16,24]){
 const game=B.init({size,mode,difficulty:'hard'});
 assert.equal(game.u.length,size*2);
 assert.equal(game.rules.difficulty,'hard');
 assert.equal(game.rules.stock,mode==='eliminate'?0:size);
 assert.equal(game.rules.target,mode==='eliminate'?size:mode==='control'?150:90);
 assert.equal(game.activeZone,mode==='rotate'?0:-1);
 for(const a of game.u){
  assert.equal(a.i,a.t*size+a.slot);
  assert.equal(a.k,a.slot%4);
  assert.equal(a.group,a.slot>>2);
  assert.deepEqual(a.home,[a.x,a.z]);
  assert(p.clear(a.x,a.z,[1.15,1.65,.4,1.4][a.k]));
 }
 for(let t of [0,1]){
  const fog=B.perspective(game,t);
  assert.equal(fog.u.filter(a=>a.hidden).length,size);
  assert(!('orders' in fog.stats[1-t]));
  assert.equal(fog.stats[t].orders,0);
  assert.equal(fog.rules.size,size);
  assert.equal(fog.tasks.length,2*size);
  assert.equal(B.order(game,t,{mode:'hold',ids:game.u.filter(a=>a.t===t).map(a=>a.i)}),size);
 }
}
{
 const game=B.init({size:8,mode:'rotate'}),u=game.u[0];
 assert.equal(B.order(game,0,{mode:'deploy',ids:[0],x:u.x,z:u.z}),1);
 assert.equal(B.order(game,1,{mode:'deploy',ids:[0],x:u.x,z:u.z}),0);
 assert.equal(B.order(game,0,{mode:'assign',kind:'focus',ids:[1]}),1);
 assert.equal(game.tasks[1].kind,'focus');
 assert.equal(B.perspective(game,1).tasks[1],null);
 assert.equal(B.order(game,0,{mode:'move',ids:[1],x:Infinity,z:10}),0);
 assert(game.tasks[1]);
 assert.equal(B.order(game,0,{mode:'hold',ids:[1]}),1);
 assert.equal(game.tasks[1],null);
 assert.equal(B.order(game,0,{mode:'assign',kind:'reserve',ids:[0,1]}),2);
 assert.equal(B.order(game,0,{mode:'cancel',ids:[1]}),1);
 assert(game.tasks[0]&&!game.tasks[1]);
 const orders=game.stats[0].orders;
 B.step(game,.05,false);
 assert.equal(B.order(game,0,{mode:'deploy',ids:[0],x:u.x,z:u.z}),0);
 assert.equal(game.stats[0].orders,orders);
}
{
 const game=B.init({mode:'rotate'});
 game.u.forEach(u=>u.safe=true);
 Object.assign(game.u[0],{x:game.zones[0].x,z:game.zones[0].z});
 Object.assign(game.u[4],{x:game.zones[1].x,z:game.zones[1].z});
 ticks(game,45);
 assert.equal(game.activeZone,1);
 assert.equal(game.score[1],0);
 assert(game.score[0]>35&&game.score[0]<45);
 const total=game.score[0];
 ticks(game,10);
 assert.equal(game.score[0],total);
 assert(game.score[1]>0);
 assert.equal(game.stats[0].captures,1);
 assert.equal(game.stats[1].captures,1);
 assert(game.timeline.every((e,i)=>!i||e.at>=game.timeline[i-1].at));
}
{
 const {s,a,b}=isolate(false);
 s.stock[1]=1;b.hp=1;
 assert(B.fire(s,a,b,true));ticks(s,1);
 assert(b.dead>0&&!b.out&&s.stock[1]===0);
 assert.equal(s.stats[1].losses,1);
 assert.equal(s.stats[0].shots,1);
 ticks(s,17);
 assert.equal(s.stats[1].reinforced,1);
 assert(!b.dead&&b.hp===320);
 assert.deepEqual([b.x,b.z],b.home);
 Object.assign(b,{x:-608,z:-130,hp:1});
 assert(B.fire(s,a,b,true));ticks(s,1);
 assert(b.out&&b.dead>0);
 ticks(s,18);
 assert(b.out&&b.dead>0);
 assert.equal(s.stats[1].reinforced,1);
}
{
 const game=B.init({mode:'eliminate'});
 const a=game.u[1],b=game.u[5];
 for(const u of game.u){
  u.safe=true;
  if(u.t===1&&u!==b)Object.assign(u,{hp:0,dead:1,out:true});
 }
 Object.assign(b,{x:-608,z:-130,hp:1});
 game.kills[0]=3;
 assert(B.fire(game,a,b,true));ticks(game,1);
 assert.equal(game.win,0);
 assert.equal(game.score[0],4);
 assert(game.reason&&game.timeline.length>1);
 assert.equal(B.perspective(game,1).stats[0].shots,1);
 const finishedAt=game.time;
 ticks(game,1);assert.equal(game.time,finishedAt);
}
{
 const game=B.init({size:12});
 game.time=game.rules.limit-.05;
 game.score=[32,32];game.kills=[3,4];
 B.step(game,.05,false);
 assert.equal(game.win,1);
 assert.equal(game.time,game.rules.limit);
 const tie=B.init();tie.time=239.95;B.step(tie,.05,false);assert.equal(tie.win,2);
 const red=B.init({size:8});B.step(red,.05,3);
 assert(red.stats[0].orders>0&&red.stats[1].orders===0);
}
console.log('Scenarios, command delegation, rotation, reserve stock and end conditions OK');
// All three formation planners can be issued through the same host command.
for(const formation of ['auto','line','column']){
 const game=B.init({size:12}),ids=game.u.slice(0,12).map(a=>a.i);
 const n=B.order(game,0,{mode:'move',ids,x:-600,z:-130,formation});
 assert.equal(n,12);
 for(let i=0;i<100&&B.pendingCount(game);i++)B.pump(game);
 assert.equal(B.pendingCount(game),0);
 const dest=ids.map(i=>game.u[i].path.at(-1));
 assert.equal(new Set(dest.map(v=>JSON.stringify(v))).size,n);
 const prior=structuredClone(game.u[0].path);
 assert(B.order(game,0,{mode:'move',ids:[0],queue:true,x:-655,z:-131}));
 for(let i=0;i<100&&B.pendingCount(game);i++)B.pump(game);
 assert.deepEqual(game.u[0].path.slice(0,prior.length),prior);
 assert.equal(game.stats[0].orders,2);
 assert.equal(B.perspective(game,1).stats[0].orders,undefined);
}
console.log('Twelve-unit formations, queued paths and private command statistics OK');
