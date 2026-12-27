'use strict';
// node source/verifyProtocol.cjs (Node 24). No running host required.
const assert=require('node:assert/strict');
const {encoder,decoder,roomClient}=require('./protocol.js');
const roundtrip=v=>JSON.parse(JSON.stringify(v));
const trial=code=>({
  type:'state',code,team:0,phase:'planning',ready:true,remaining:0,token:'own-seat',pending:0,
  prepared:[false,false],again:[false,false],config:{size:24,mode:'rotate',difficulty:'hard'},
  s:{
    time:0,win:-1,reason:'',activeZone:2,events:[],timeline:[],damage:[],fx:[],
    tasks:Array(48).fill(null),plans:Array(48).fill(null),wrecks:[],commandLog:[],
    score:[0,0],stock:[24,24],stats:[{orders:0},{losses:0}],
    rules:{size:24,mode:'rotate',difficulty:'hard',limit:240},zones:[{name:'三教路口',bar:0,team:-1}],
    u:Array.from({length:48},(_,i)=>i>=24 ? {i,t:1,k:i%4,slot:i-24,group:(i-24)>>2,hidden:true,dead:1} :
      {i,t:0,k:i%4,slot:i,group:i>>2,x:1.45766,z:-19.03756,yaw:1.55771,gun:-1.55588,v:5.489,
        hp:215.157,cd:.48,safe:false,mode:'move',engage:-1,lock:-1,
        path:[[1,2],[3,4],[5,6],[7,8],[9,10]],home:[1,2],dead:0})}
});
const visible=i=>({i,t:1,k:i%4,slot:i-24,group:(i-24)>>2,x:777.33,z:-553.22,yaw:1.33,gun:.47,v:2,hp:199,dead:0});
const hidden=i=>({i,t:1,k:i%4,slot:i-24,group:(i-24)>>2,hidden:true,dead:1});
const encode=encoder(),decode=decoder(()=>assert.fail('unexpected sequence gap'));
function compare(frame,wire) {
  const actual=decode(roundtrip(wire));
  const want=roundtrip(frame);
  for(const [i,u] of want.s.u.entries()){
    const shown=actual.s.u[i];
    for(const field of ['x','z','hp','v','yaw','gun','flash','cd','dead','wait']) {
      if(!(field in u)) continue;
      const tolerance=['yaw','gun'].includes(field)?.000501:.005001;
      assert(Math.abs(u[field]-shown[field])<tolerance,field+' error on '+i);
      u[field]=shown[field];
    }
    if (u.path) u.path=u.path.map(a=>a.map(v=>Math.round(100*v)/100||0));
  }
  assert.deepEqual(actual,want);
  // Modifying the published object must not corrupt the next decode.
  actual.s.u[0].path?.push([3,4]);actual.s.events.length=0;actual.prepared[0]=!actual.prepared[0];
  return roundtrip(wire);
}
const f=trial('123456');
compare(f,encode(f));
let idle=compare(f,encode(f));
assert.equal(idle.type,'delta');
assert(!('u' in idle) && !('d' in idle) && !('m' in idle));
f.s.u[0].path.shift();f.s.u[0].path.push([84,85]);
f.s.u[0].x=4;f.s.u[0].hp=150;f.s.u[0].stance='guard';
const moved=compare(f,encode(f));
assert(!JSON.stringify(moved).includes('home'));
assert(JSON.stringify(moved).includes('guard'));
assert(!JSON.stringify(moved).includes('[7,8]'));
f.s.u[40]=visible(40);
compare(f,encode(f));
f.s.u[40]=hidden(40);
const removed=compare(f,encode(f));
assert(!JSON.stringify(removed).includes('777'));
assert(!JSON.stringify(removed).includes('553'));
const hostile={...hidden(40),x:42424242,z:666666,path:[[1,4]],hp:6789,plan:['sensitive']};
f.s.u[40]=hostile;
const sanitized=encoder()(f);
assert(!JSON.stringify(sanitized).includes('sensitive'));
assert.deepEqual(decoder()(sanitized).s.u[40],hidden(40));
f.s.u[40]=hidden(40);
console.log('PASS keyframes, idle deltas, movement quantization, route overlap, hiding previous contacts');

let seed=17653;
function random(n){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed%n}
let full=0,delta=0;
for(let i=0;i<400;i++){
  const s=f.s;
  s.time+=.1;f.phase='running';f.pending=random(5);
  const friend=s.u[random(24)], opponent=random(24)+24;
  friend.x+=random(100)*.01234;friend.gun+=random(7)*.0086;
  friend.v=random(35)*.3432;friend.hp=random(17)*.48564;friend.flash=random(8)*.023;
  if(i%12===0)friend.mode='hold';else friend.mode='push';
  if(i%8)friend.path.shift();else friend.path.push([random(333)*.012,random(432)*.04]);
  if(i%22===0)friend.mark=i;else delete friend.mark;
  s.u[opponent]=random(5)<2 ? visible(opponent) : hidden(opponent);
  if(i%2)s.events.unshift({text:'已下令 '+i,at:s.time});
  if(s.events.length>18)s.events.pop();
  s.timeline.push({text:'记录 '+i,at:s.time});
  if(s.timeline.length>48)s.timeline.splice(1,1);
  if(i%3)s.fx.push({n:i,duration:.2,done:false});
  if(s.fx.length>7)s.fx.shift();
  if(s.fx.length>1)s.fx[1].done=true;
  if(i%17===0) s.damage.push({id:i,hp:3});
  s.damage.at(-1).hp=i%3;
  s.tasks[friend.i]=i%7?{kind:'zone',zone:0}:null;
  if(i%8) s.plans[friend.i]={phase:1,id:i,trigger:{kind:'manual'},second:{kind:'zone',zone:2}};
  else s.plans[friend.i]=null;
  if(i%29===0) s.wrecks.push({id:i,x:1,t:1});
  if(i%5===0) s.commandLog.unshift({at:s.time,text:'第 '+i+' 回合'});
  if(s.commandLog.length>36) s.commandLog.pop();
  s.score[0]+=.1;s.zones[0].bar=random(45)*.012;
  if(i%9) s.optional={value:i};else delete s.optional;
  const wire=compare(f,encode(f));
  if(wire.type==='full')full++;else delta++;
}
assert(full===4 && delta===396);
f.s.time=0;
assert.equal(compare(f,encode(f)).type,'full');
f.code='345678';
assert.equal(compare(f,encode(f)).type,'full');
console.log('PASS 400 updates to mutable poses, queues, event rings, FX, timeline, visibility, resets');

const sent=[],times=[],sizes=[],ws={readyState:1,send:s=>sent.push(JSON.parse(s))};
const reader=roomClient(ws,n=>times.push(n),n=>sizes.push(n));
const send=m=>reader(JSON.stringify(m));
const frame=trial('765432'),write=encoder();
const key=write(frame);
assert.equal(send(key).code,frame.code);
assert.equal(sizes[0],Buffer.byteLength(JSON.stringify(key)));
assert.equal(sent[0].type,'ping');
assert.equal(send({type:'pong',id:sent[0].id}),null);
assert.equal(times.length,1);assert(times[0]>=0);
const skipped=write(frame);
assert.equal(send(write(frame)),null);
assert.equal(send(write(frame)),null);
assert.equal(send(skipped),null);
assert.equal(sent.filter(m=>m.type==='resync').length,1);
assert.deepEqual(send({type:'ack',count:3}),{type:'ack',count:3});
frame.s.time=.75;
assert.equal(send(write(frame,true)).s.time,.75);
assert.equal(send(key),null);
frame.s.time=.85;
assert.equal(send(write(frame)).s.time,.85);
assert.deepEqual(send(frame),frame);
console.log('PASS UTF-8 accounting, ping, simulated loss, reordering, resync, acknowledgements, R3 passthrough');
// Deterministic long delays, no changes to the server or real-time clocks
// outside this standalone test process.
let now=0;
const perf=Object.getOwnPropertyDescriptor(globalThis,'performance');
try {
  Object.defineProperty(globalThis,'performance',{value:{now:()=>now},configurable:true});
  const log=[],pings=[];
  const link=roomClient({readyState:1,send:m=>log.push(JSON.parse(m))},n=>pings.push(n));
  const next=encoder(),receive=m=>link(JSON.stringify(m));
  receive(next(frame));
  now=1550;
  receive(next(frame));
  now=2120;
  receive({type:'pong',id:1}); // RTT longer than the ping period
  assert.deepEqual(pings,[2120]);
  receive({type:'pong',id:1});
  receive({type:'pong',id:2});
  assert.deepEqual(pings,[2120,570]);
  next(frame);
  assert.equal(receive(next(frame)),null);
  next(frame,true); // also lose the requested key
  now+=999;
  assert.equal(receive(next(frame)),null);
  assert.equal(log.filter(m=>m.type==='resync').length,1);
  now++;
  assert.equal(receive(next(frame)),null);
  assert.equal(log.filter(m=>m.type==='resync').length,2);
  assert.equal(receive(next(frame,true)).code,frame.code);
} finally {
  Object.defineProperty(globalThis,'performance',perf);
}
console.log('PASS long RTT, duplicate pongs and keyframe retry after a second omission');

// Synthetic stress case. Live route lengths are measured in verifyCampusRoom.
// Nine far-apart map markers, very long signed paths and both G-I transitions.
{
  const f=trial('978641'),s=f.s;
  f.config.field='campus';
  Object.assign(s.rules,{field:'campus',limit:900,radius:32,rotation:90,target:300});
  s.zones=Array.from('ABCDEFGHI',(name,i)=>({i,name,x:1632.3-i*350.6,z:-2018.9+i*478.2,team:-1,bar:0}));
  const write=encoder(),read=decoder(()=>assert.fail('campus sequence gap'));
  for(let i=0;i<24;i++){
    const u=s.u[i],zone=6+i%3;
    u.path=Array.from({length:512},(_,k)=>[
      -1320.987654+4.337*k+.0089*i,1840.456789-7.60145*k-.0593*i]);
    s.tasks[i]={kind:'zone',zone};
    s.plans[i]={phase:1,first:{kind:'zone',zone},second:{kind:'zone',zone:6+(i+1)%3}};
  }
  function check(wire) {
    const copy=read(roundtrip(wire)).s;
    assert.deepEqual(copy.zones,s.zones);
    assert.deepEqual(copy.plans,s.plans);
    assert.deepEqual(copy.tasks,s.tasks);
    for(const u of s.u){
      const peer=copy.u[u.i];
      if(u.hidden) {assert(!('path'in peer));continue}
      assert.equal(peer.path.length,u.path.length);
      u.path.forEach(([x,z],i)=>{
        const [a,b]=peer.path[i];
        assert(Math.abs(a-x)<=.005001 && Math.abs(b-z)<=.005001);
      });
    }
    return Buffer.byteLength(JSON.stringify(wire));
  }
  const keyBytes=check(write(f));
  s.zones[8].team=0;s.zones[7].bar=.427;
  for(const u of s.u.slice(0,24)) u.path.splice(0,3);
  const advanceBytes=check(write(f));
  assert(advanceBytes<keyBytes/20,'consumed points should retain the route suffix');
  s.plans[2].phase=2;s.tasks[2].zone=s.plans[2].second.zone;
  s.u[2].path.splice(0,450);
  s.u[18].path.splice(21,2,[-577.12345,658.98765]);
  check(write(f));
  check(write(f,true));
  const reconnect=decoder()(roundtrip(encoder()(f)));
  assert.deepEqual(reconnect.s.zones,s.zones);
  assert.deepEqual(reconnect.s.tasks,s.tasks);
  assert.deepEqual(reconnect.s.plans,s.plans);
  console.log('PASS synthetic campus paths, 24 x 512 waypoints, 5mm per-axis bound, suffixes, G-I and fresh snapshot');
}

