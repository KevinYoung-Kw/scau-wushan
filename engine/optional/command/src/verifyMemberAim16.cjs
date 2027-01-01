// SPDX-License-Identifier: MIT
// Node 24. Same observation and controls on both seats.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {attend}=require('./contact.js');
const {soldierLine}=require('./actorPlan16.js');
const actor=(j,x,z)=>({j,x,z,hp:2,pose:1});
function fixture(t){
 const m={...actor(0,0,0),id:4,foe:-1,ready:0,poseReady:0,speed:0,yaw:0};
 const u={i:0,t,x:0,z:0,lock:-1,mode:'hold',men:[m],path:[],sup:0};
 const a={i:1,t:1-t,x:0,z:28,men:[actor(0,0,62)]};
 const b={i:2,t:1-t,x:0,z:72,cycles:3,men:[actor(0,-3,43),actor(1,0,49)]};
 const s={u:[u,a,b],battle:{},sight:[new Uint8Array(5),new Uint8Array(5)],time:10};
 s.sight[t][1]=s.sight[t][2]=1;
 return {m,u,a,b,s}
}
function decide(row,ctx={shifts:0}){
 const {m,u,a,b,s}=row;
 const P={height:()=>0,segment:()=>true,hit:(x,y,z,X,Y,Z)=>s.wall||X<0||s.low&&y<1.12};
 const shots=[];
 const shoot=(P,s,u,m,v,q)=>shots.push([v.i,q.j,v.cycles||0]);
 m.aiming=false;
 const ok=attend(P,s,u,m,a,s.time,soldierLine,shoot,ctx,0,[a,...s.u.slice(3),b]);
 return {ok,shots}
}
for(const team of [0,1]){
 const f=fixture(team),{a,b,s,u,m}=f;
 // The nearest marker has no member in reach. The second marker itself
 // is also out of range. The first member is occluded.
 assert.deepEqual(decide(f),{ok:true,shots:[]});
 assert.deepEqual([m.foe,m.victim,m.life],[2,1,3]);
 const restored=deserialize(serialize(f));
 for(const row of [f,restored]){
  row.s.time=10.5;
  assert.deepEqual(decide(row),{ok:true,shots:[[2,1,3]]});
  row.m.ready=12;row.s.time=10.9;
  assert.deepEqual(decide(row),{ok:true,shots:[]})
 }
 assert.deepEqual(f,restored);
 // A previous sighting and a visible marker never override smoke,
 // walls, a lost observation, a dead member or a stale life.
 for(const hide of [
  v=>v.s.sight[team][2]=0,v=>v.b.hidden=true,v=>v.b.dead=1,v=>v.b.out=true,
  v=>v.b.men[1].hp=0,v=>v.b.men[1].z=59.01,v=>v.s.wall=true,v=>v.s.low=true,
  v=>v.s.smokes=[{x:0,z:12,y:1,r:4,until:20}],
  v=>v.s.u.push({i:3,t:team,x:0,z:14}),
  v=>v.u.lock=1,v=>v.u.lock=2,v=>v.m.speed=.3,v=>v.m.crawling=true,
  v=>v.m.cover={},v=>v.m.avoid={},v=>v.u.jobSite={},v=>v.u.infil=true
 ]){
  const v=deserialize(serialize(f));v.s.time=11.2;v.m.ready=0;
  hide(v);
  assert.deepEqual(decide(v),{ok:false,shots:[]})
 }
 b.cycles=4;s.time=11.4;m.ready=0;
 assert.deepEqual(decide(f),{ok:true,shots:[]});assert.equal(m.life,4);
 // A team sight flag is checked before accessing anyone's coordinates.
 const hidden={i:3,t:1-team,get men(){throw Error('unobserved roster')}};
 s.u.push(hidden);s.time=11.9;
 assert.deepEqual(decide(f),{ok:true,shots:[[2,1,4]]});
 // An explicit lock can choose another visible member of its own
 // squad only. A valid first choice costs no extra rays.
 const v=fixture(team);
 v.u.lock=1;v.a.men=[actor(0,-2,23),actor(1,0,29)];
 const ctx={shifts:0};
 assert.ok(decide(v,ctx).ok);
 assert.equal(v.m.foe,1);assert.equal(v.m.victim,1);
 v.a.men[1].hp=0;v.s.time=10.5;
 assert.deepEqual(decide(v,ctx),{ok:false,shots:[]});
 const p=fixture(team),single={shifts:0};
 p.a.men[0].z=24;assert.ok(decide(p,single).ok);
 assert.equal(single.contactRays,undefined);
 // Saturation is per seat, with no persistent target reference.
 const shared={shifts:0};
 for(let i=0;i<40;i++)decide(fixture(team),shared);
 assert.equal(shared.contactRays[team],12);
 assert.equal(shared.contactRays[1-team],0);
 assert.deepEqual(decide(fixture(team),shared),{ok:false,shots:[]});
 assert.ok(decide(fixture(1-team),shared).ok)
}
console.log('Both seats passed visibility, range, posture, smoke, friendlies, focus, locks, reload and bounded alternatives.');
