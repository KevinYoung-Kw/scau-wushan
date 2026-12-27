'use strict';
// node source/verifyCampusRoom.cjs [port] [releaseRoot] [--latency] [--bench]
// Uses an already running loopback service. No browser, server or LAN listener.
const assert = require('node:assert/strict');
const {client,checkConfig,pair,start,finish,suite}=require('./verifyRoom.cjs');
const {encoder,decoder}=require('./protocol.js');
const battle={size:24,mode:'control',field:'campus',difficulty:'normal'};
const deadline=90000;

function fields(m,config) {
  const {rules:r,zones}=m.s,large=config.field==='campus',rotate=config.mode==='rotate';
  assert.equal(r.field,large?'campus':'lake');
  assert.equal(r.mode,config.mode);
  assert.equal(r.size,config.size);
  assert.equal(r.limit,large?900:240);
  assert.equal(r.rotation,large?90:45);
  assert.equal(r.radius,large?32:20);
  assert.equal(r.target,large?(rotate?300:1500):(rotate?90:150));
  assert.equal(zones.length,large?9:3);
  assert.equal(new Set(zones.map(z=>z.name)).size,zones.length);
  for(const [i,z] of zones.entries()) {
    assert.equal(i,z.i);
    assert(z.name && Number.isFinite(z.x) && Number.isFinite(z.z));
    assert(Number.isFinite(z.bar) && [-1,0,1].includes(z.team));
  }
  if(large) {
    const x=zones.map(z=>z.x);
    assert(Math.max(...x)-Math.min(...x)>1500,'campus map should span the western and eastern fronts');
  }
}
async function legacyAndRotate() {
  for(const [config,version] of [
    [{size:4,mode:'control',difficulty:'easy'},3], // no field in the legacy request
    [{size:8,mode:'rotate',field:'lake',difficulty:'normal'},4],
    [{size:24,mode:'rotate',field:'campus',difficulty:'normal'},4]
  ]) {
    const players=await pair(version,0,config);
    for(const ws of players) {
      checkConfig(ws,config);fields(ws.state,config);
      const s=ws.state.s;
      assert.equal(s.activeZone,config.mode==='rotate'?0:-1);
      const ids=[s.u.find(u=>u.t===ws.state.team).i];
      await ws.order({mode:'assign',ids,kind:'zone',zone:s.zones.length},0);
      await ws.order({mode:'assign',ids,kind:'zone',zone:s.zones.length-1},1);
    }
    await finish(players);
  }
  console.log('PASS field omitted selects short lake, explicit lake and campus rotation, zone limits');
}
function describe(m) {
  const own=m.s.u.filter(u=>u.t===m.team);
  assert.equal(own.length,24);
  const byGroup=group=>own.filter(u=>u.group===group).map(u=>u.i);
  const groups=Array.from({length:6},(_,i)=>byGroup(i));
  assert(groups.every(g=>g.length===4));
  const [west,reserveW,mid,center,reserveE,east]=groups;
  const far=m.team?8:6;
  const plan=(ids,one,two,trigger)=>({mode:'plan',ids,
    first:{kind:'zone',zone:one,stance:'scout'},
    second:{kind:'zone',zone:two,stance:'assault'},trigger});
  // In each seat two reserves stay in separate starting areas. Two formations
  // move to the central and opposite fronts. The other two have G/H/I plans.
  return {reserve:[...reserveW,...reserveE],push:[[center,4],[east,m.team?2:0]],
    timed:plan(west,far,7,{kind:'time',at:3}),
    manual:plan(mid,7,m.team?6:8,{kind:'manual'})};
}
async function orders(ws) {
  const m=ws.state;
  checkConfig(ws,battle);fields(m,battle);
  const {reserve,push,timed,manual}=describe(m);
  const flight={mode:'air',action:'patrol',ids:[reserve[0]],air:0,x:-960,z:m.team?-40:-360};
  await ws.order({...flight,air:3},0);
  for(let k=0;k<3;k++)await ws.order({...flight,air:k,x:flight.x+900*k},1);
  await ws.order({...timed,ids:[m.s.u.find(u=>u.t!==m.team).i]},0);
  await ws.order({...manual,second:{...manual.second,zone:9}},0);
  await ws.order({mode:'assign',kind:'reserve',stance:'guard',ids:reserve},reserve.length);
  for(const [ids,index] of push) {
    const {x,z}=m.s.zones[index];
    await ws.order({mode:'push',ids,x,z},ids.length);
  }
  for(const p of [timed,manual]) await ws.order(p,p.ids.length);
}
function validateMap(m,protocol,phase) {
  const {s,team}=m,{reserve,timed,manual}=describe(m);
  fields(m,battle);
  assert.equal(s.air.length,3);
  for(const a of s.air){
    assert.equal(a.t,team);assert.equal(a.i,team*3+a.k);
    assert.deepEqual(a.goal,[-960+900*a.k,team?-40:-360]);
    assert(!('home' in a||'found' in a||'manual' in a));
    assert(Number.isFinite(a.x)&&Number.isFinite(a.yaw))
  }
  assert.equal(s.u.length,48);assert.equal(s.tasks.length,48);assert.equal(s.plans.length,48);
  assert(s.commandLog.length>=2);
  for (const log of s.commandLog)
    for(const id of log.ids??[]) assert.equal(s.u[id].t,team,'command history must stay private');
  for(const u of s.u) {
    if(u.t===team) continue;
    assert.equal(s.tasks[u.i],null);
    assert.equal(s.plans[u.i],null);
    for(const key of ['path','home','stance','contact','pending']) assert(!(key in u));
    if(u.hidden) for(const key of ['x','z','yaw','hp','gun']) assert(!(key in u));
  }
  for(const i of reserve) assert.equal(s.tasks[i]?.kind,'reserve');
  for(const p of [timed,manual]) for(const i of p.ids) {
    const plan=s.plans[i];
    assert(plan);
    assert.equal(plan.phase,phase);
    assert.deepEqual(plan.trigger,p.trigger);
    assert.equal(plan.first.zone,p.first.zone);assert.equal(plan.second.zone,p.second.zone);
    assert.equal(s.tasks[i].zone,phase===1?p.first.zone:p.second.zone);
  }
  let maxDistance=0,maxPoints=0,routes=0;
  for(const u of s.u.filter(u=>u.t===team)) {
    assert(Number.isFinite(u.x)&&Number.isFinite(u.z)&&Array.isArray(u.path));
    if(!u.path.length)continue;
    routes++;
    maxPoints=Math.max(maxPoints,u.path.length);
    let x=u.x,z=u.z,d=0;
    for(const [a,b] of u.path) {
      assert(Number.isFinite(a)&&Number.isFinite(b));
      if(protocol===4) for(const v of [a,b])
        assert(Math.abs(v*100-Math.round(v*100))<1e-6,'received path is off the 1 cm grid');
      d+=Math.hypot(a-x,b-z);x=a;z=b;
    }
    maxDistance=Math.max(maxDistance,d);
  }
  assert(maxDistance>1000,'expected a cross-campus route over 1 km, observed '+maxDistance);
  assert(maxPoints>2);
  return {routes,maxPoints,maxDistanceMetres:Math.round(maxDistance)};
}
function quantization(m) {
  // Encode the precise protocol 3 snapshot locally. Separate live matches can
  // take different routes, so compare identical inputs for this error bound.
  const packed=encoder()(m);
  const copy=decoder()(JSON.parse(JSON.stringify(packed)));
  let n=0,worst=0;
  for(const u of m.s.u.filter(u=>u.t===m.team)) {
    const route=copy.s.u[u.i].path;
    assert.equal(route.length,u.path.length);
    u.path.forEach(([x,z],i)=>{
      worst=Math.max(worst,Math.abs(x-route[i][0]),Math.abs(z-route[i][1]));
      n++;
    });
  }
  assert(n>0 && worst<=.005001);
  return {points:n,maxAxisErrorMm:+(worst*1000).toFixed(4)};
}
async function reconnect(players,team,delay,phase) {
  const old=players[team],other=players[1-team];
  const {token,code}=old.state;
  old.terminate();
  const paused=await other.phase('paused');
  assert(paused.remaining>0);
  const ws=await client(4,delay);
  players[team]=ws;
  ws.say('resume',{code,token});
  await Promise.all([ws.phase(phase),other.phase(phase)]);
  assert.equal(ws.initial.team,team);
  assert.equal(ws.initial.s.time,paused.s.time);
  assert.equal(ws.initial.code,code);
  assert(ws.full>=1);
  assert.deepEqual(ws.initial.s.zones,paused.s.zones);
  assert.deepEqual(ws.initial.s.score,paused.s.score);
  if(phase==='planning') {
    for(const key of ['plans','tasks','commandLog','u','zones'])
      assert.deepEqual(ws.initial.s[key],old.state.s[key],key+' changed while reconnecting in planning');
  }
  return ws;
}
async function exercise(delay) {
  const players=await pair(4,delay,battle);
  await Promise.all(players.map(orders));
  for(const ws of players) {
    const i=describe(ws.state).manual.ids[0];
    await ws.wait(()=>ws.state.s.plans[i] && ws.state.pending===0,'finish planning',deadline);
  }
  const routes=players.map(ws=>validateMap(ws.state,4,1));
  const a=await reconnect(players,0,delay,'planning'),b=players[1];
  validateMap(a.initial,4,1);
  await start(players,deadline);
  for(const ws of players) {
    assert.equal(ws.firstLive.s.time,0);assert.equal(ws.firstLive.pending,0);
    validateMap(ws.firstLive,4,1);
  }
  if(delay) {
    await a.wait(()=>a.pingMs>=delay*2-10,'simulated RTT');
    const n=a.full;
    a.drop=true;
    await a.wait(()=>a.resyncs===1 && a.full>n,'keyframe after loss');
    assert.equal(b.resyncs,0);
    console.log('PASS simulated one-way delay',delay,'ms, observed RTT',a.pingMs,'ms, one lost delta restored');
  }
  await Promise.all(players.map(async ws=>{
    const {timed,manual}=describe(ws.state);
    await ws.wait(()=>ws.state.s.time>0,'clock starts');
    await ws.order({mode:'advance',ids:manual.ids},manual.ids.length);
    await ws.wait(()=>ws.state.s.plans[timed.ids[0]]?.phase===2 &&
      ws.state.s.plans[manual.ids[0]]?.phase===2 && ws.state.pending===0,
      'timed and manual cross-campus plans',deadline);
    validateMap(ws.state,4,2);
  }));
  const resumed=await reconnect(players,1,delay,'running');
  validateMap(resumed.initial,4,2);
  await resumed.wait(()=>resumed.state.s.time>resumed.initial.s.time,'resumed game clock');
  await resumed.order({mode:'unplan',ids:describe(resumed.state).timed.ids},4);
  await resumed.order({mode:'air',air:1,action:'return',ids:[24]},1);
  await resumed.wait(()=>resumed.state.s.air[1].mode==='rtb'||resumed.state.s.air[1].mode==='ready','return command');
  assert.equal(players[0].state.s.air[1].mode,'transit');
  console.log('PASS campus 24v24 + six aircraft, reserves, moves, G-I plans, private map data, planning and running reconnects',
    JSON.stringify(routes));
  await finish(players);
}
async function sample(protocol) {
  const players=await pair(protocol,0,battle);
  await Promise.all(players.map(orders));
  await start(players,deadline);
  const routes=players.map(ws=>{
    const m=ws.firstLive;
    assert.equal(m.s.time,0);assert.equal(m.pending,0);
    const result=validateMap(m,protocol,1);
    if(protocol===3) result.quantization=quantization(m);
    return result;
  });
  await Promise.all(players.map(ws=>ws.wait(()=>ws.frames.length>=100,'100 live frames',deadline)));
  const frames=players.map(ws=>ws.frames.slice(0,100));
  const bytes=frames.map(list=>list.reduce((sum,f)=>sum+f.n,0));
  const motion=frames.map(list=>list.filter(f=>f.moving>0).length);
  const keys=frames.map(list=>list.filter(f=>f.full).length);
  assert(motion.every(n=>n>70));
  for(const list of frames) assert(Math.abs(list[99].time-9.9)<1e-4);
  if(protocol===4) assert(keys.every(n=>n>=1));
  console.log(JSON.stringify({field:'campus',protocol,framesPerSeat:100,bytes,motion,keys,routes}));
  await finish(players);
  return bytes[0]+bytes[1];
}
async function runCampus() {
  await legacyAndRotate();
  await exercise(process.argv.includes('--latency')?100:0);
  if(process.argv.includes('--bench')) {
    // Actual application state payloads, excluding headers, ACKs and pings.
    const fullJSONBytes=await sample(3),deltaBytes=await sample(4);
    assert(deltaBytes<fullJSONBytes);
    console.log(JSON.stringify({field:'campus',scope:'loopback, two seats, 100 running frames each',
      fullJSONBytes,deltaBytes,savingPct:+(100-100*deltaBytes/fullJSONBytes).toFixed(2)}));
  }
}
module.exports={runCampus};
if(require.main===module) suite(runCampus);
