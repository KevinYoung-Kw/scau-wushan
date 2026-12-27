'use strict';
// From the release: node source/verifyRoom.cjs [port] [releaseRoot] [--campus] [--rematch] [--bench] [--latency]
// Opens only new test rooms on the loopback interface. No server is started or stopped.
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { once } = require('node:events');
const {roomClient}=require('./protocol.js');
const port = Number(process.argv[2] || 4410);
assert(Number.isInteger(port) && port >= 1 && port <= 65535);
const root = process.argv[3] && !process.argv[3].startsWith('--') ?
  path.resolve(process.argv[3]) : path.resolve(__dirname,'..');
const WebSocket = require(path.join(root,'engine/node_modules/ws'));
const connections = new Set();
async function client(protocol=4,latency=0) {
  const ws = new WebSocket('ws://127.0.0.1:'+port+'/room', {
    origin:'http://127.0.0.1:'+port, handshakeTimeout:5000
  });
  connections.add(ws);
  const events = [];
  ws.frames=[];
  ws.received=0;
  ws.full=0;
  ws.deltas=0;
  ws.resyncs=0;
  ws.queued=0;
  const later=fn=>latency?setTimeout(fn,latency):fn();
  const link={
    get readyState(){return ws.readyState},
    send(data) {
      if (JSON.parse(data).type==='resync') ws.resyncs++;
      later(()=>{if(ws.readyState===1)ws.send(data)});
    }
  };
  const decode=roomClient(link,ms=>ws.pingMs=ms,n=>ws.received+=n);
  ws.on('message', raw => later(()=>{
    const packet=JSON.parse(raw.toString());
    if (packet.type==='delta') {
      ws.deltas++;
      if(ws.drop){ws.drop=false;return}
    }
    if(packet.type==='full') ws.full++;
    const m=decode(raw);
    if (!m) return;
    if (m.type === 'state') {
      ws.state = m;
      ws.initial ??= m;
      if(m.phase==='running') ws.firstLive ??= m;
      if(m.phase==='planning') {
        assert.equal(m.s.time,0);
        ws.queued=Math.max(ws.queued,m.pending);
      }
      if(m.phase==='running' && ws.frames.length<150)
        ws.frames.push({time:m.s.time,n:raw.length,full:packet.type==='full',pending:m.pending,
          moving:m.s.u.filter(u=>u.t===m.team&&u.v>0).length});
    } else events.push(m);
  }));
  ws.on('error', e => { ws.failure = e.message; });
  ws.on('close', () => connections.delete(ws));
  await once(ws,'open');
  ws.say = (type, data={}) => link.send(JSON.stringify({type,...data,protocol}));
  ws.wait = async (condition, label, timeout=8000) => {
    const until = Date.now()+timeout;
    while (!condition()) {
      if (ws.failure) throw Error(ws.failure);
      if (Date.now() >= until)
        throw Error('Timeout: '+label+' (phase '+ws.state?.phase+', last response '+JSON.stringify(events.at(-1))+')');
      await wait(15);
    }
    return ws.state;
  };
  ws.phase = (name,timeout) => ws.wait(() => ws.state?.phase===name,name,timeout);
  ws.response = async type => {
    await ws.wait(() => events.length, type);
    const msg = events.shift();
    assert.equal(msg.type,type,msg.message);
    return msg;
  };
  let id = 0;
  ws.order = async (o,count) => {
    ws.say('order',{id:++id,o});
    const ack = await ws.response('ack');
    assert.equal(ack.id,id);
    assert.equal(ack.count,count,ack.message);
    assert.equal(typeof ack.message,'string');
    return ack;
  };
  return ws;
}

function checkConfig(ws, config) {
  // Legacy room requests omit field. Either echoing that request or explicitly
  // normalizing the field to lake must still select the same short scenario.
  assert.deepEqual({field:'lake',...ws.state.config},{field:'lake',...config});
  assert.equal(ws.state.s.rules.field,config.field??'lake');
}
function verifyView(ws, team, config) {
  const {s,ready} = ws.state;
  assert(ready);
  assert.equal(ws.state.team,team);
  checkConfig(ws,config);
  for (const k of Object.keys(config)) assert.equal(s.rules[k],config[k]);
  assert.equal(s.time,0);
  assert.equal(s.win,-1);
  assert(ws.full>0 && ws.received>0);
  assert(!('brain' in s));
  const own = s.u.filter(u=>u.t===team);
  assert.equal(own.length,config.size);
  for (const u of s.u) if (u.t !== team) {
    assert(!('path' in u));
    assert(u.hidden && !('x' in u) && !('z' in u));
  }
  return own;
}
async function match(config, extensive) {
  let host = await client(), guest = await client();
  host.say('create',{config});
  const {code,token} = await host.phase('waiting');
  assert.match(code,/^\d{6}$/);
  assert.equal(host.state.ready,false);
  assert(token);
  guest.say('join',{code});
  await Promise.all([host.phase('planning'),guest.phase('planning')]);
  const blue = verifyView(host,0,config), red = verifyView(guest,1,config);
  assert.notEqual(guest.state.token,token);
  const hold = {ids:blue.map(u=>u.i),mode:'hold'};
  const safe = {ids:[red[0].i],mode:'safe'};
  const deploy = {ids:[blue[0].i],mode:'deploy',x:blue[0].x+2,z:blue[0].z};
  await host.order(deploy,1);
  await host.wait(()=>host.state.s.u.find(u=>u.i===blue[0].i)?.x===deploy.x,'deployment accepted');
  await host.order(hold,blue.length);
  await host.order(safe,0); // forged opponent ID
  await guest.order(safe,1);
  await guest.wait(()=>guest.state.s.u.find(u=>u.i===red[0].i)?.safe,'order applied');
  host.say('ready');
  await guest.wait(()=>guest.state.prepared[0],'blue ready');
  assert.equal(guest.state.s.time,0);
  await host.order(hold,0);
  host.say('ready',{value:false});
  await host.wait(()=>!host.state.prepared[0],'cancel ready');
  await host.order(hold,blue.length);
  if (config.size===24) {
    await host.order({mode:'push',ids:hold.ids,x:-600,z:-130},blue.length);
  }
  host.say('ready');
  guest.say('ready');
  await Promise.all([host.phase('running'),guest.phase('running')]);
  for(const peer of [host,guest]) {
    assert.equal(peer.frames[0].time,0);
    assert.equal(peer.frames[0].pending,0);
  }
  if(config.size===24) assert(host.queued>0,'deployment needs multiple pump ticks');
  await host.wait(()=>host.state.s.time>0,'clock running');
  await host.order(deploy,0);
  await guest.order(safe,1);
  if (extensive) {
    assert(host.deltas>0 && guest.deltas>0);
    assert(host.pingMs>=0 && guest.pingMs>=0);
    await host.order(null,0);
    await host.order(hold,blue.length);
    for (const team of [1,0]) {
      const [lost,observer] = team?[guest,host]:[host,guest];
      lost.terminate();
      const paused = await observer.phase('paused');
      assert(!paused.ready && paused.remaining>0 && paused.remaining<=60);
      await wait(260);
      assert.equal(observer.state.s.time,paused.s.time);
      await observer.order(hold,0);
      const next = await client();
      next.say('resume',{code,token:'invalid'});
      await next.response('error');
      next.say('join',{code});
      await next.response('error');
      next.say('resume',{code,token:lost.state.token});
      await Promise.all([next.phase('running'),observer.phase('running')]);
      assert.equal(next.state.team,team);
      checkConfig(next,config);
      await next.wait(()=>next.state.s.time>paused.s.time,'clock resumed');
      if (team) guest = next;
      else host = next;
    }
    guest.say('leave');
    await host.phase('waiting');
    assert.equal(host.state.s.time,0);
    guest = await client();
    guest.say('join',{code});
    await host.phase('planning');
    await guest.phase('planning');
    assert.deepEqual(host.state.prepared,[false,false]);
    assert.equal(host.state.s.time,0);
    if (process.argv.includes('--rematch')) {
      // Exercise a complete unmodified match. No test clock or host override.
      await guest.order({mode:'safe',ids:red.map(u=>u.i)},red.length);
      for (let i=0;i<3;i++)
        await host.order({mode:'assign',ids:[blue[i].i],kind:'zone',zone:i},1);
      host.say('ready');
      guest.say('ready');
      await host.phase('running');
      await host.wait(()=>host.state.phase==='finished','complete match',340000);
      await guest.phase('finished');
      assert.equal(host.state.s.win,guest.state.s.win);
      assert.deepEqual(host.state.s.score,guest.state.s.score);
      console.log('Completed match',host.state.s.time,'s, score',host.state.s.score);
      host.say('again');
      await guest.wait(()=>guest.state.again[0],'blue requested rematch');
      assert.equal(guest.state.phase,'finished');
      guest.say('again');
      await Promise.all([host.phase('planning'),guest.phase('planning')]);
      verifyView(host,0,config);
      verifyView(guest,1,config);
      assert.deepEqual(host.state.again,[false,false]);
      assert.deepEqual(host.state.prepared,[false,false]);
      assert.deepEqual(host.state.s.score,[0,0]);
      console.log('PASS shared result, rematch vote, resetting to planning');
    }
  }
  host.say('leave');
  const end = await guest.response('error');
  assert.match(end.message,/房间已关闭/);
  await guest.wait(()=>guest.readyState===3,'room closure');
  console.log('PASS',config.size,config.mode,config.difficulty,
    'planning, team filtering, receipts, simultaneous start'+(extensive?', disconnect, resume and seat replacement':''));
}
async function pair(protocol,lag,config={size:24,mode:'control',difficulty:'normal'}) {
  const a=await client(protocol,lag),b=await client(protocol,lag);
  a.say('create',{config});
  const {code}=await a.phase('waiting');
  b.say('join',{code});
  await Promise.all([a.phase('planning'),b.phase('planning')]);
  return [a,b];
}
async function start(pair,timeout) {
  for(const ws of pair) ws.say('ready');
  await Promise.all(pair.map(ws=>ws.phase('running',timeout)));
}
async function finish([a,b]) {
  a.say('leave');
  assert.match((await b.response('error')).message,/房间已关闭/);
  await b.wait(()=>b.readyState===3,'room closure');
}
async function plans(){
  const players=await pair(4,0);
  const [a,b]=players;
  const plan={mode:'plan',ids:[0,1],first:{kind:'zone',zone:0,stance:'scout'},
    second:{kind:'zone',zone:1,stance:'assault'},trigger:{kind:'time',at:2}};
  const manual={...plan,ids:[2],trigger:{kind:'manual'}};
  await b.order(plan,0); // wrong seat
  await a.order({...plan,trigger:{kind:'time',at:-1}},0);
  await a.order({mode:'stance',ids:[3],stance:'guard'},1);
  await a.order(plan,2);
  await a.order(manual,1);
  await a.order({mode:'advance',ids:[2]},0); // time has not started
  await a.wait(()=>a.state.s.plans[2]?.phase===1,'deployed plans');
  const first=a.state.s;
  for (const i of [0,1,2]) {
    assert.equal(first.u[i].stance,'scout');
    assert.equal(first.tasks[i].zone,0);
    assert.equal(first.plans[i].phase,1);
  }
  assert.equal(first.u[3].stance,'guard');
  assert.equal(first.tasks[3].guard,true);
  assert(first.commandLog.length>=2);
  await start(players);
  await a.wait(()=>a.state.s.time>0,'clock');
  await a.order({mode:'advance',ids:[0,1]},0); // automatic trigger
  await a.order({mode:'advance',ids:[2]},1);
  await a.wait(()=>a.state.s.plans[2]?.phase===2,'manual transition');
  await a.wait(()=>a.state.s.plans[0]?.phase===2,'automatic transition');
  const second=a.state.s;
  for(const i of [0,1,2]){
    assert.equal(second.plans[i].phase,2);
    assert.equal(second.tasks[i].zone,1);
    assert.equal(second.u[i].stance,'assault');
  }
  assert(second.plans[0].phaseAt>1.99);
  assert(second.commandLog.length>first.commandLog.length);
  await b.wait(()=>b.state.s.time>=2,'other seat clock');
  assert(b.state.s.plans.slice(0,24).every(p=>p===null));
  assert(b.state.s.tasks.slice(0,24).every(p=>p===null));
  assert.equal(b.state.s.commandLog.length,0);
  await a.order({mode:'unplan',ids:[0,1]},2);
  await a.wait(()=>!a.state.s.plans[0]&&!a.state.s.plans[1],'plans revoked');
  assert.equal(a.state.s.plans[2].phase,2);
  console.log('PASS stance, plan, manual and timed stages, revocation, private tasks and command log');
  await finish(players);
}
async function impaired() {
  // Artificial application-level delay, not a measurement of a real LAN.
  const players=await pair(4,100);
  const [host,guest]=players;
  await start(players);
  await host.wait(()=>host.pingMs>=190,'delayed ping');
  const n=host.full;
  host.drop=true;  // Omit the next received delta only on this client.
  await host.wait(()=>host.resyncs===1 && host.full>n,'resync keyframe');
  const after=host.state.s.time;
  await host.wait(()=>host.state.s.time>after+.2,'clock after resync');
  assert(Math.abs(guest.state.s.time-host.state.s.time)<.55);
  assert.equal(host.resyncs,1);
  assert.equal(guest.resyncs,0);
  await host.order({mode:'hold',ids:[0]},1);
  console.log('PASS simulated 100ms each way, observed RTT',host.pingMs,
    'ms, one omitted delta, one seat-local resync, clock and orders restored');
  await finish(players);
}
async function sample(protocol) {
  const players=await pair(protocol,0);
  for (const ws of players) {
    const own=ws.state.s.u.filter(u=>u.t===ws.state.team);
    assert.equal(own.length,24);
    // Submit identical group orders for both runs and wait for the shared planning barrier.
    for (let j=0;j<3;j++) {
      const ids=own.slice(j*8,j*8+8).map(u=>u.i);
      const target=ws.state.s.zones[j];
      await ws.order({mode:'push',ids,x:target.x,z:target.z},ids.length);
    }
  }
  await start(players);
  assert(players.every(ws=>!ws.state.pending));
  await Promise.all(players.map(ws=>ws.wait(()=>ws.frames.length>=100,'100 running frames',30000)));
  const bytes=players.map(ws=>ws.frames.slice(0,100).reduce((v,f)=>v+f.n,0));
  const dynamic=players.map(ws=>ws.frames.slice(0,100).filter(f=>f.moving>0).length);
  const keys=players.map(ws=>ws.frames.slice(0,100).filter(f=>f.full).length);
  assert(dynamic.every(n=>n>70));
  if (protocol===4) assert(keys.every(n=>n>=1));
  console.log(JSON.stringify({protocol,framesPerClient:100,bytes,framesWithMotion:dynamic,
    keyframes:keys,simSeconds:players.map(ws=>ws.frames[99].time),pingMs:players.map(ws=>ws.pingMs)}));
  await finish(players);
  return bytes[0]+bytes[1];
}
async function benchmark() {
  // Same server and real physics in both runs; protocol 3 requests full JSON.
  // Count actual UTF-8 state payloads, excluding WS headers, ping, orders and their ACKs.
  const before=await sample(3),after=await sample(4);
  assert(after<before);
  console.log(JSON.stringify({scope:'loopback, two seats, 100 live snapshots each',
    fullJSONBytes:before,deltaBytes:after,savingPct:+(100-100*after/before).toFixed(2)}));
}
async function run() {
  await match({size:4,mode:'control',difficulty:'normal'},true);
  await match({size:8,mode:'rotate',difficulty:'easy'},false);
  await match({size:12,mode:'eliminate',difficulty:'hard'},false);
  await match({size:16,mode:'rotate',difficulty:'normal'},false);
  await match({size:24,mode:'control',difficulty:'hard'},false);
  await plans();
  if(process.argv.includes('--latency')) await impaired();
  if(process.argv.includes('--bench')) await benchmark();
}
function suite(work) {
  return work().catch(err => {console.error(err);process.exitCode=1;}).finally(() => {
    for (const ws of connections) {
      if (ws.readyState===1) { ws.say('leave'); ws.close(); }
      else if (ws.readyState!==3) ws.terminate();
    }
  });
}
module.exports={client,checkConfig,pair,start,finish,suite};
if(require.main===module)
  suite(process.argv.includes('--campus') ? require('./verifyCampusRoom.cjs').runCampus : run);
