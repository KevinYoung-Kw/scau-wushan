// SPDX-License-Identifier: MIT
// Node 24, no assets required. The fixture uses the production route
// queue, marker movement and individual walkers at 20 simulation Hz.
const assert=require('node:assert/strict');
const {footFlow}=require('./footFlow.js');
const {deployment}=require('./deployment.js');
const {enlist,individuals}=require('./members.js');
const {divert}=require('./footTraffic.js');
const {routeRecord}=require('./routeTransaction.js');
const {frontCapacity,relieve}=require('./sectorSpace.js');
const models=[null,{r:1.65,length:6,v:7.4},{r:.4,length:.6,v:3.6}];

function bridge(width){
 return {
  height:()=>0,hit:()=>null,
  clear(x,z,r){return x< -r||x>30+r||Math.abs(z)<width-r},
  segment(x,z,X,Z,r){
   if(!this.clear(x,z,r)||!this.clear(X,Z,r))return false;
   if(X<x)return this.segment(X,Z,x,z,r);
   if(X< -r||x>30+r||X===x)return true;
   const open=b=>Math.abs(z+(Z-z)*(b-x)/(X-x))<width-r;
   return open(Math.max(x,-r))&&open(Math.min(X,30+r))
  }
 }
}
function squad(i,t,x,z,path){
 return {i,t,k:2,slot:i,v:1.8,yaw:Math.PI/2,hp:116,maxHp:116,people:15,cap:15,
  x,z,path,mode:'push',stance:'assault',engage:-1,lock:-1,sup:0,shots:0,contact:-1}
}
const task=()=>({sector:1,zone:0,autoSector:true,duty:'接替',since:1});
function fixture(t,edit=()=>{}){
 const end=[58,0],later=end.slice(),P=bridge(1.1);
 const units=[5,-6,-18].map((x,i)=>squad(i,t,x,0,[end,later]));
 const s={u:units,tasks:units.map(task),time:1,battle:{},plans:[]};
 for(const u of units)u.men=Array.from({length:15},(_,j)=>({hp:1,x:u.x-j*1.7,z:0}));
 const nav={active:()=>({end}),local:()=>false},flow=footFlow(P,nav);
 edit(s,units[2],P);flow.update(s);
 return {s,units,end,later,flow,P,nav}
}
for(const t of [0,1]){
 const {s,units:[a,b,c],end,later,flow}=fixture(t);
 assert.equal(flow.records.get(b).slot.leader,a.i);
 assert.equal(flow.records.get(c).slot.leader,b.i);
 assert.equal(flow.pace(a,1.8),1.8);
 assert(flow.pace(b,1.8)<.35&&flow.pace(c,1.8)<.35);
 assert.equal(flow.pace(a,.08),.08);
 a.out=true;b.dead=true;s.time=2;flow.update(s);
 assert(!c.corridor16);
 assert.equal(flow.pace(c,1.8),1.8);
 assert.equal(c.path[0],end);assert.equal(c.path[1],later);
 for(const edit of [
  (s,u)=>u.manualOrder=true,(s,u)=>u.pending=true,(s,u)=>u.hidden=true,
  (s,u)=>u.engage=1,(s,u)=>u.contact=1,(s,u)=>u.stance='guard',
  (s,u)=>u.men[0].avoid={until:3},(s,u)=>s.plans[u.i]={},
  (s,u)=>s.tasks[u.i].autoSector=false,(s,u)=>u.t=1-t,(s,u)=>u.paused15=true,
  (s,u)=>s.battle=null
 ]){
  const r=fixture(t,edit);assert(!r.units[2].corridor16,String(edit))
 }
 const reversed=fixture(t,(s,u)=>{
  u.x=37;u.yaw=-Math.PI/2;u.path=[[-42,0]];
  for(const [j,m] of u.men.entries())m.x=u.x+j*1.6
 });
 assert(reversed.units[2].counter16);
 assert(reversed.flow.pace(reversed.units[2],1.8)<.35);
}
// A booked first leg may split around the blocked link. The following
// waypoint, even with equal coordinates, must keep its own identity.
for(const block of [false,true]){
 const {s,units:[,,u],flow,end,later,nav}=fixture(0);
 const row=flow.records.get(u);let calls=0;
 nav.local=()=>++calls<=1;
 const P={bounds:[-80,-80,80,80],segment:()=>!block,route:()=>[[-18,24],[40,24],[58,0]]};
 divert(P,nav,s,u,row);
 assert.equal(calls,1);
 assert.equal(u.path[0]===end,block);
 assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),later);
 if(!block)assert.equal(routeRecord(u).change.reason,'foot-relief')
}
console.log('PASS two teams, interval order, opposing file, manual and hidden orders, legal bypass, queued waypoint');

// A fresh road search may start at the closest network vertex behind
// the unit. Its second leg passes straight through the entry point.
for(const t of [0,1]){
 for(const mode of ['open','wall','manual','ordered','pending','contact','avoid','first','forward','far','turn','fresh','another']){
  const back=mode==='forward'?[2,0]:mode==='far'?[-7,0]:mode==='turn'?[0,2]:[-2,0];
  const end=[15,0],later=end.slice(),u=squad(0,t,0,0,[back,end,later]),original=u.path;
  u.men=[{hp:1,x:0,z:0}];u.people=1;
  if(mode!=='fresh')u.trail=[-2,-.8,-2.02,-.82].map(x=>({x,z:mode==='another'?3:0}));
  const s={u:[u],tasks:[task()],time:1,battle:{}};
  if(mode==='manual')u.manualOrder=true;
  if(mode==='ordered')u.march15=[{}];
  if(mode==='pending')u.pending=true;
  if(mode==='contact')u.contact=2;
  if(mode==='avoid')u.men[0].avoid={until:4};
  const P={segment:(x,z,X,Z)=>mode!=='wall'||X!==15||x!==0};
  const f=footFlow(P,{active:()=>({end:mode==='first'?back:end}),local:()=>false});
  f.update(s);s.time=2;f.update(s);
  assert.equal(u.path,original);assert.equal(u.path[0],mode==='open'?end:back,mode);
  assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),later);
  if(mode==='open')assert.equal(routeRecord(u).changes,1)
 }
}
console.log('PASS direct road entry, retained endpoints, blocked shortcut, fixed orders and contact');

for(const t of [0,1]){
 const {s,units:[a,b,c],flow}=fixture(t,(state,u)=>{
  for(const x of [-26,-34,-40]){
   const v=squad(state.u.length,t,x,0,u.path.slice());
   v.men=Array.from({length:15},(_,j)=>({hp:1,x:x-j*1.7,z:0}));
   state.tasks.push(task());state.u.push(v)
  }
 });
 const pb=flow.records.get(b).slot,pc=flow.records.get(c).slot;
 assert.equal(pb.ahead,1);assert.equal(pc.ahead,2);
 // Exactly one follower has had its turn to creep up. No group can
 // keep another waiting indefinitely even if the lead file stands still.
 a.v=b.v=c.v=0;
 s.time=9.6;flow.update(s);
 assert(flow.pace(b,1.8)>.35);assert(flow.pace(c,1.8)<.35);
 s.time=10.7;flow.update(s);assert(flow.pace(c,1.8)>.35)
}
console.log('PASS ordered release under pressure');

// The preceding marker is sixteen metres ahead but four of its members
// have yet to clear the next marker. Count only the shared, walkable lane.
for(const t of [0,1])for(const mode of ['same','moving','ordinary','wall','one','evade','light']){
 const end=[58,0],P=bridge(1.1),segment=P.segment.bind(P);
 const units=[21,5,-6,-18,-25,-31,-36].map((x,i)=>squad(i,t,x,0,[end]));
 if(mode==='light')units.pop();
 for(const u of units)u.men=Array.from({length:15},(_,j)=>({x:u.x-.3*j,z:0,hp:1}));
 for(const m of units[0].men.slice(0,mode==='one'?1:4)){
  m.x-=17;m.z=.6;m.vx=mode==='moving'?1.3:.1;m.vz=0;
  if(mode!=='ordinary')m.rejoining=true;
  if(mode==='evade')m.avoid={until:9}
 }
 if(mode==='wall')P.segment=(x,z,X,Z,r)=>Z!==.6&&segment(x,z,X,Z,r);
 const f=footFlow(P,{active:()=>({end}),local:()=>false}),u=units[1];
 const s={u:units,time:1,battle:{},tasks:units.map(task)};
 f.update(s);
 if(mode==='evade'){assert.equal(f.records.get(u).slot?.overlap,undefined);continue}
 assert.equal(f.records.get(u).slot?.overlap,undefined);
 u.x+=1.6;s.time=13;f.update(s);
 const slot=f.records.get(u).slot;
 assert.equal(slot.leader,0,mode);assert(slot.gap>12&&slot.ahead===1,mode);
 if(mode==='same'){
  assert(f.pace(u,1.8)>.1&&f.pace(u,1.8)<.35);
  s.time=22;f.update(s);assert(f.pace(u,1.8)>.4)
 }else assert(f.pace(u,1.8)>.4,mode)
}
console.log('PASS measured overlap, wall separation, prompt release and moving tail');

// After the first fire team has cleared the bend, three people rejoining
// from the passage should still affect the marker. No person is relocated.
for(const t of [0,1])for(const mode of ['steady','manual','avoid','cover','march','new','alone','expired']){
 const {s,units:[u],flow}=fixture(t,(state,v)=>{
  for(const x of [-23,-27,-31,-36]){
   const w=squad(state.u.length,t,x,0,v.path.slice());
   w.men=Array.from({length:15},(_,j)=>({hp:1,x:x-j*1.7,z:0}));
   state.tasks.push(task());state.u.push(w)
  }
 });
 assert.equal(flow.records.get(u).exitUntil,0);
 s.time=13;flow.update(s);assert(flow.records.get(u).exitUntil>s.time);
 for(const v of s.u)if(v!==u)v.out=true;
 u.x=44;u.inFile=false;u.spreadBound=31;
 for(const [i,m] of u.men.entries()){
  m.rejoining=i<(mode==='alone'?1:3);
  m.x=u.x-(m.rejoining?29+i:2+i*.4);m.vx=m.rejoining?.4:1.5;m.vz=0
 }
 const original=u.men.map(m=>[m.x,m.z]);
 s.time=mode==='expired'?65:14;flow.update(s);
 assert(!u.flowing);
 if(mode==='alone'||mode==='expired'){
  assert.equal(flow.pace(u,1.8),1.8);continue
 }
 assert(flow.pace(u,1.8)>.35&&flow.pace(u,1.8)<.8);
 assert.equal(flow.pace(u,.1),.1);
 assert.deepEqual(u.men.map(m=>[m.x,m.z]),original);
 if(mode==='manual')u.manualOrder=true;
 if(mode==='avoid')u.men[0].avoid={until:22};
 if(mode==='cover')u.men[0].cover={};
 if(mode==='march')u.march15=[{}];
 if(mode==='new')s.tasks[u.i].since=s.time;
 if(mode==='steady'){
  for(const m of u.men)m.rejoining=false;
  s.time=15
 }
 flow.update(s);assert.equal(flow.pace(u,1.8),1.8,mode)
}
console.log('PASS exit spacing, delayed members, cancellation, threat and movement authority');

// The objective itself is wide. Two other files have a common narrow
// approach running through the automatically assigned reserve post.
function parked(t,mode){
 const zone={i:4,x:-80,z:0,team:1-t},s={time:120,u:[],tasks:[],plans:[],zones:[],
  rules:{pace:'realism',radius:32},battle:{phase:2,moveAt:[140,140]}};
 s.zones[zone.i]=zone;
 const n=frontCapacity(s,t,zone),reserve=n+12,x=zone.x+(t?140:-140);
 for(let i=0;i<=reserve;i++){
  const X=i===reserve?x:zone.x;
  s.u.push({...squad(i,t,X,0,[]),v:0,mode:'hold',occupying:i<n?4:0,claimZone:zone.i,
   men:[{x:X,z:0,hp:1}]});
  s.tasks.push({...task(),zone:zone.i,forZone:zone.i,seat:i,post:{zone:zone.i,x:X,z:0},
   duty:i<n?'入点':i<n+6?'侧翼':i===reserve?'接替':'支援'})
 }
 for(const dz of [-24,-45]){
  s.u.push({...squad(s.u.length,t,x,dz,[[x,48]]),flowing:true,men:[{hp:1,x,z:dz}]})
 }
 const u=s.u[reserve],a=s.tasks[reserve],old=a.post,other=s.u.at(-1);
 if(mode==='enemy')other.t=1-t;
 if(mode==='hidden')other.hidden=true;
 if(mode==='manual')u.manualOrder=true;
 if(mode==='itinerary')u.march15=[{}];
 if(mode==='plan')s.plans[reserve]={};
 if(mode==='station')a.autoSector=false;
 if(mode==='cover')u.men[0].cover={};
 if(mode==='combat')u.engage=4;
 if(mode==='claim')u.occupying=1;
 if(mode==='fresh')a.since=115;
 const moved=[],P={segment:()=>mode!=='wall',clear:()=>true,connected:()=>mode!=='cut'};
 relieve(s,t,(_,v)=>moved.push(v.i),P);
 if(mode==='open'){
  assert.deepEqual(moved,[reserve]);
  assert.notEqual(a.post,old);
  assert.equal(a.seat,reserve);assert.equal(a.duty,'接替');
  assert.equal(u.x,x);assert.equal(u.z,0);
  assert(Math.hypot(a.post.x-x,a.post.z)>14);
  s.time=124;relieve(s,t,()=>assert.fail('repeated move'),P)
 }else{
  assert.deepEqual(moved,[],mode);assert.equal(a.post,old)
 }
}
for(const t of [0,1])for(const mode of ['open','enemy','hidden','manual','itinerary','station',
 'plan','combat','cover','claim','fresh','wall','cut'])parked(t,mode);
console.log('PASS settled reserve, retained seat, cooldown, team and order isolation');

// Both markers have turned onto the next street. Only their trailing
// members still occupy the entrance, and their headings no longer match.
for(const t of [0,1]){
 for(const mode of ['queue','wall','enemy','hidden','avoid','fixed','itinerary','moving']){
  const end=[75,0],later=[75,0],u=squad(0,t,0,0,[end,later]);
  const a=squad(1,t,48,0,[[38,0]]),b=squad(2,t,55,0,[[45,0]]);
  const s={u:[u,a,b],tasks:[task(),task(),task()],time:1,battle:{}};
  for(const v of s.u){
   v.people=7;
   v.men=Array.from({length:7},(_,j)=>({x:v===u?-j:17+j*.35,z:v.i*.6,
    hp:1,rejoining:v!==u&&mode!=='moving'}));
   if(v!==u)v.yaw=-Math.PI/2
  }
  if(mode==='enemy')b.t=1-t;
  if(mode==='hidden')b.hidden=true;
  if(mode==='avoid')u.men[0].avoid={until:8};
  if(mode==='fixed')s.tasks[0].autoSector=false;
  if(mode==='itinerary')u.march15=[{}];
  const P={segment:()=>mode!=='wall'},nav={active:v=>v===u?{end}:null,local:()=>false};
  const f=footFlow(P,nav);f.update(s);
  const row=f.records.get(u);assert.equal(!!row.tail,mode==='queue',mode);
  if(mode!=='queue')continue;
  assert.equal(row.tail.peers,2);
  assert.equal(f.pace(u,1.8),0);
  s.time=9.2;f.update(s);assert(f.pace(u,1.8)>.35);
  u.manualOrder=true;f.update(s);assert(!f.records.get(u).tail);
  assert.equal(f.pace(u,1.8),1.8);assert.equal(u.path[0],end);assert.equal(u.path[1],later)
 }
 const u=squad(0,t,8,0,[[63,0]]);
 u.spreadBound=28;
 u.men=Array.from({length:15},(_,j)=>({hp:1,x:-17-j*.2,z:0,vx:.50,vz:1,rejoining:true}));
 const s={time:1,u:[u],tasks:[task()],battle:{}},f=footFlow(bridge(1.1),{active:()=>null});
 f.update(s);
 assert(f.records.get(u).following);
 assert(f.pace(u,1.8)>.35&&f.pace(u,1.8)<.51);
 u.manualOrder=true;f.update(s);assert.equal(f.pace(u,1.8),1.8);
}
console.log('PASS detached files, measured progress, queue release, manual takeover and alternate orders');

for(const t of [0,1])for(const mode of ['moving','away','blocked','single','still','ahead','small','aiming','manual','bend','convoy']){
 const end=[75,0],later=[83,3],u=squad(0,t,0,0,[end,later]);
 if(mode==='bend')u.path.unshift([0,2]);
 const x=mode==='ahead'?43:-16;
 const a=squad(1,t,x,0,[[x-24,0]]),b=squad(2,t,x-6,0,[[x-30,0]]);
 const s={u:[u,a,b],tasks:[task(),task(),task()],time:1,battle:{}};
 for(const v of s.u){
  v.people=7;
  v.men=Array.from({length:7},(_,j)=>({x:v===u?-j:12+j*.35,z:v.i*.2,hp:1,
    vx:mode==='away'?1:mode==='still'||mode==='small'&&j>=1?0:-1,vz:0,
    aiming:mode==='aiming',rejoining:v!==u}));
  if(v!==u)v.yaw=-Math.PI/2
 }
 if(mode==='manual')u.manualOrder=true;
 const P=mode==='single'?bridge(1.1):{segment:(x,z,X,Z)=>mode!=='blocked'||Math.abs(X-6)>.01||Math.abs(Z)<1};
 const f=footFlow(P,{active:v=>v===u?{end}:null,local:()=>false});f.update(s);
 if(mode==='convoy'){f.records.get(u).convoyUntil=4;s.time=2;f.update(s)}
 const row=f.records.get(u);
 if(mode==='manual'){assert(!row.tail);continue}
 assert(row.tail,mode);
 if(mode==='moving'){
  assert(f.pace(u,1.8)>.45&&f.pace(u,1.8)<1);
  assert.equal(f.pace(u,.15),.15);
  u.manualOrder=true;f.update(s);assert(!f.records.get(u).tail)
 }else assert.equal(f.pace(u,1.8),0,mode);
 assert.equal(u.path.at(-2),end);assert.equal(u.path.at(-1),later)
}
console.log('PASS opposite tails on an open street, single file, actual motion, contact, orders');

function crossing(){
 const P=bridge(1.1);
 const units=[[-10,0],[-25,-15],[-39,15]].map(([x,z],i)=>squad(i,0,x,z,[[-4,0],[34,0],[120,0]]));
 const s={time:0,battle:{},u:units,sight:[[],[]],rules:{roster:'battalion',operation:'siege',
  pace:'realism',brigades:13},stats:[{shots:0},{shots:0}],sites:[],serial:0,fx:[],smokes:[],damage:[],
  zones:[{x:120,z:0,i:0}],tasks:units.map(task)};
 const nav=deployment(P,models);
 for(const u of units)enlist(P,u,s);
 const men=units.flatMap(u=>u.men),prev=men.map(m=>[m.x,m.z]),passed=new Set();
 const tick=(s,nav,frame)=>{
  s.time=frame*.05;nav.pump(s);
  for(const u of s.u)if(u.path.length)assert(nav.move(u,s.u,.05,1.8*(u.delayed?.24:1),[],()=>true));
  individuals(P,s,.05)
 };
 const positions=s=>s.u.map(u=>[u.x,u.z,u.corridor16,u.men.map(m=>[m.x,m.z])]);
 let peak=0,booked=0,copy;
 for(let frame=1;frame<=2000;frame++){
  tick(s,nav,frame);
  if(s.u.some(u=>u.corridor16))booked++;
  if(!copy&&booked===4){
   const save=structuredClone({s,state:nav.routeState(s)}),other=deployment(P,models);
   other.restoreRoutes(save.s,save.state);
   copy={s:save.s,nav:other,until:frame+80}
  }else if(copy&&frame<=copy.until){
   tick(copy.s,copy.nav,frame);
   assert.deepEqual(positions(s),positions(copy.s),'restored simulation at '+frame)
  }
  for(const [j,m] of men.entries()){
   const [x,z]=prev[j];
   assert(P.segment(x,z,m.x,m.z,.32),'left the bridge');
   assert(Math.hypot(x-m.x,z-m.z)<.15,'non-physical displacement');
   prev[j]=[m.x,m.z];if(m.x>31)passed.add(m);
   if(m.x< -25||m.x>45)continue;
   const n=men.filter(q=>(q.x-m.x)**2+(q.z-m.z)**2<64).length;
   peak=Math.max(peak,n)
  }
  if(passed.size===45)break
 }
 assert(copy&&booked>80);assert.equal(passed.size,45);
 assert(peak<=16,'three files collapsed at entrance: '+peak);
 console.log('PASS 45 physical crossings, 8 m peak, elapsed seconds, save and restore',peak,s.time.toFixed(2))
}
crossing();
