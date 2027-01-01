// SPDX-License-Identifier: MIT
// Node 24. Exercise the real per-soldier update at 20 Hz with a shared
// corner, a closed crossing and the subsequent release of all three groups.
const assert=require('node:assert/strict');
const {enlist,individuals}=require('./members.js');
const {rejoin}=require('./actorRoute.js');
const {cell}=require('./shelter.js');

function create(wait,slit=false){
 const units=[0,1,2].map(i=>({
  i,k:2,t:0,slot:i,v:0,yaw:0,hp:116,maxHp:116,people:15,cap:15,
  x:wait?5*(i-1):12,z:wait?-2:9+i*10,flowing:wait,path:wait?[[5*(i-1),46]]:[],
  mode:'move',stance:'assault',engage:-1,lock:-1,sup:0,shots:0,contact:-1
 }));
 const s={time:0,battle:{},u:units,sight:[[],[]],rules:{roster:'battalion',operation:'siege',
  pace:'realism',brigades:13},stats:[{shots:0},{shots:0}],sites:[],serial:0,fx:[],smokes:[],damage:[]};
 // Solid quadrant x<=0, z>=0 or the entire half-plane when the gate is down.
 const P={
  height:()=>0,hit:()=>null,open:false,
  clear(x,z,r){return this.open||z< -r||(!wait&&x>r)},
  segment(x,z,X,Z,r){
   if(!this.clear(x,z,r)||!this.clear(X,Z,r))return false;
   if(this.open||Math.max(z,Z)< -r||Math.min(x,X)>r)return true;
   return x+(X-x)*(-r-z)/(Z-z)>r
  }
 };
 if(slit){
  // The guides have just cleared a 1.72 m opening. Every formation
  // wants to expand, but the rear ranks are still approaching the wall.
  P.clear=(x,z,r)=>Math.abs(x)>.9+r||Math.abs(z)<.86-r;
  P.segment=(x,z,X,Z,r)=>{
   const edge=.9+r;
   if(Math.min(x,X)>edge||Math.max(x,X)<-edge)return true;
   if(x===X)return P.clear(x,z,r)&&P.clear(X,Z,r);
   const a=(-edge-x)/(X-x),b=(edge-x)/(X-x);
   const h=t=>Math.abs(z+(Z-z)*t);
   return Math.max(h(Math.max(0,Math.min(a,b))),h(Math.min(1,Math.max(a,b))))<.86-r
  };
  for(const u of units)Object.assign(u,{x:3+u.i*.5,z:0,v:.53,path:[[45,0]],yaw:Math.PI*.5,mode:'push'})
 }else if(!wait)P.route=(x,z,X,Z)=>[[1.3,-1.4],[X,Z]];
 for(const u of units){
  enlist(P,u,s);
  if(wait)continue;
  if(slit){
   u.trail=Array.from({length:19},(_,j)=>({x:(j-16)*1.2,z:0}));
   for(const m of u.men){
    m.x=m.tx=-4-(m.j%5)*3;
    m.z=m.tz=(u.i-1)*9+(Math.floor(m.j/5)-1)*2.8
   }
   continue
  }
  u.trail=[{x:1.3,z:-1.4},{x:u.x,z:u.z}];
  for(const m of u.men){
   m.x=m.tx=-7-(m.j%5)*3;
   m.z=m.tz=-2-Math.floor(m.j/5)*3-8*u.i
  }
 }
 const people=units.flatMap(u=>u.men);
 const last=people.map(m=>[m.x,m.z]);
 function tick(){
  s.time=Math.round(20*s.time+1)/20;
  if(slit)for(const u of units)u.x+=u.v*.05;
  individuals(P,s,.05);
  for(const [i,m] of people.entries()){
   const p=last[i];
   assert(P.segment(p[0],p[1],m.x,m.z,.32),'crossed a closed wall');
   assert((p[0]-m.x)**2+(p[1]-m.z)**2<.15**2,'teleported');
   p[0]=m.x;p[1]=m.z
  }
 }
 return {P,units,people,tick}
}

function observe({people,tick},seconds,limit=15){
 let shared=0,peak=0,dense=0,stuck=0;
 for(let frame=1;frame<=seconds*20;frame++){
  tick();
  if(frame%5||frame<=20)continue;
  let n=0;
  for(const m of people){
   let near=0,aim=0;
   for(const p of people){
    if((m.x-p.x)**2+(m.z-p.z)**2<64)near++;
    if((m.tx-p.tx)**2+(m.tz-p.tz)**2<2.4**2)aim++
   }
   if(m.stuck>=2)stuck+=.25;
   shared=Math.max(shared,aim);
   n=Math.max(n,near)
  }
  peak=Math.max(peak,n);
  if(n>limit)dense+=.25
 }
 return {shared,peak,dense,stuck}
}

// Counts include the sampled person. Measure co-located destinations
// separately from actual density and time spent without forward progress.
const bend=create(false),corner=observe(bend,45);
assert(corner.shared<=18,'most of the column targets one 2.4 m patch');
assert(corner.peak<=21&&corner.dense<33,'crowd persisted at the bend');
assert(bend.people.every(m=>m.x>0),'a returner did not round the corner');
const gate=create(true),waiting=observe(gate,20);
assert(waiting.peak<=19&&waiting.dense<8&&waiting.stuck<15,'a queue collapsed against the wall');
gate.P.open=true;
for(const u of gate.units){u.flowing=false;u.v=1.35}
for(let k=0;k<620;k++){
 for(const u of gate.units)u.z+=.05*u.v;
 gate.tick()
}
const crossed=gate.people.filter(m=>m.z>0).length;
assert.equal(crossed,45,'holding slots survived the release');
console.log('PASS shared corner, approach spacing, legal steps and release',{corner,waiting,crossed});

const slit=create(false,true),merge=observe(slit,60,19);
const through=slit.people.filter(m=>m.x>3).length;
assert(merge.peak<=24&&merge.dense<18,'crowd remained pressed against the door');
assert(through>=39,'the front spread out before the tail got through');
console.log('PASS three moving columns, narrow doorway and a clear exit',{merge,through});

// The first leg can be clear while the route back from the side is blocked.
function detour(segment,occupied=true){
 const m={id:0,x:0,z:0,team:0,tight:true,lateral:4};
 const u={x:26,z:0,t:0,path:[[42,0]],trail:[]};
 const ctx={claims:[new Map(),new Map()],bins:new Map()};
 if(occupied)ctx.bins.set(cell(8,0),{id:1,x:8,z:0,team:0});
 assert(rejoin({segment},u,m,1,ctx));
 assert.deepEqual(u.path,[[42,0]]);
 return [m.tx,m.tz]
}
const free=detour(()=>true);
assert(free[0]>0&&free[0]<26&&Math.abs(free[1])>1.5,'ignored a free side');
assert.deepEqual(detour(()=>true,false),[26,0]);
assert.deepEqual(detour((x,z,X,Z)=>!Z),[26,0]);
assert.deepEqual(detour((x,z,X,Z)=>!z),[26,0]);
assert(detour((x,z,X,Z)=>Z>=0)[1]>0,'ignored the only connected side');
console.log('PASS short bypass, blocked entry and blocked exit');

// Regression reduced from the inside of a bent passage. A step 18 cm
// away lies inside the gait's stop radius even when its projected offset
// is more than 10 cm ahead. Do not send later actors back to it forever.
{
 const u={x:3,z:24,t:0,path:[[3,32]],engage:-1,trail:[
  {x:-3,z:0},{x:-2,z:0},{x:-1,z:0},{x:0,z:0},{x:1,z:0},{x:2,z:0},{x:3,z:2}
 ]};
 const P={clear:(x,z)=>x!==0||z!==0,segment:(x,z,X,Z)=>!(
  (x===0&&X===0&&Math.abs(Z)>1)||(Z===0&&X>2)
 )};
 const ctx={claims:[new Map(),new Map()],bins:new Map()};
 for(const [x,stuck] of [[1.32,0],[-.4,3]]){
  const m={x,z:0,id:2,stuck};
  assert(rejoin(P,u,m,10,ctx));
  assert(m.tx===3&&m.tz===24,'a completed or blocked door step held the line')
 }
 const m={x:-.4,z:0,id:2,stuck:0};
 assert(rejoin(P,u,m,10,ctx));
 assert.equal(m.tx,1.5,'the entrance must still guide a moving actor');
 console.log('PASS release a reached or blocked short step at a bent door')
}

// A long wall separates a nearby walker and a moving formation. The legal
// return to the next stretch can be shorter than backtracking to the old spot.
{
 const {routeOne}=require('./actorRoute.js');
 function returnAt({speed=1.4,engage=-1,alt='valid',far=false}={}){
  const m={x:14,z:0,j:1,next:4},end=[-100,0];
  const u={x:0,z:0,path:far?[end]:[[-25,0],[-40,0],end],engage,v:speed};
  let queries=0;
  const P={
   route:()=>[[152,0],[152,3],[0,0]],
   footRoute:(x,z,X,Z)=>{
    queries++;assert.deepEqual([X,Z],[-40,0]);
    if(alt==='through'||alt==='marginal')return [[-12,0],[alt==='through'?-170:-176,2],[X,Z]];
    return alt==='absent'?null:alt==='long'?[[-12,0],[-320,2],[X,Z]]:[[-12,0],[X,Z]]
   },
   segment:(x,z,X,Z)=>X===152&&Z===0||alt!=='sealed'&&X===-12
  };
  routeOne(P,{u,m},2);
  assert.equal(u.path.at(-1),end,'changed the formation order');
  return [m.tx,queries]
 }
 assert.deepEqual(returnAt(),[-12,1]);
 assert.deepEqual(returnAt({alt:'through'}),[-12,1]);
 for(const alt of ['absent','sealed','long','marginal'])assert.deepEqual(returnAt({alt}),[152,1]);
 for(const c of [{speed:0},{engage:2},{far:true}])assert.deepEqual(returnAt(c),[152,0]);
 console.log('PASS moving return, closed or longer route, standing and in contact')
}

// A returning member can use the pedestrian graph when the conservative
// grid stops at a crate. Keep the query budget and the parent order intact.
{
 const {routeOne}=require('./actorRoute.js');
 const {layered}=require('./earthworks.js');
 function street(distance=24){
  const end=[distance,0],u={x:distance,z:0,v:0,path:[end]},m={x:0,z:0,j:0,next:1},calls=[];
  const world={bounds:[-24,-24,150,24],height:()=>0,clear:()=>true,segment:()=>true,hit:()=>null,
   route:()=>{calls.push('grid');return null},
   footRoute:(x,z,X,Z,r,o)=>{calls.push('graph');assert(o.partial);return [[X,Z]]}};
  const P=layered(world);
  P.use({obstacles:[{kind:'crates',x:7,y:0,z:0,dx:1,dz:1,h:1.25,hp:100}]});
  const run=(want,at=m.searchAfter||1)=>{
   const count=calls.length,goal=u.path.at(-1);
   routeOne(P,{u,m},at);
   assert.deepEqual(calls.slice(count),[want],'one query per scheduled request');
   assert.equal(u.path.at(-1),goal)
  };
  return {P,u,m,world,run}
 }
 const {P,u,m,run}=street();
 run('grid');assert(!m.returnPath);
 // JSON does not preserve object identity across multiple fields.
 const restored=JSON.parse(JSON.stringify({u,m}));
 Object.assign(u,restored.u);Object.assign(m,restored.m);
 run('graph');assert(!m.localMiss);
 assert(!P.segment(0,0,...u.path[0],.32),'the crate blocks direct travel');
 assert(m.returnPath?.length>=2&&m.tz!==0);
 let from=[0,0];
 for(const p of m.returnPath){assert(P.segment(...from,...p,.4));from=p}
 const blocked=street();
 blocked.world.hit=()=>({x:4,y:0,z:0});
 blocked.run('grid');blocked.run('graph');
 assert(!blocked.m.returnPath&&!blocked.m.useGrid);
 Object.assign(blocked.m,JSON.parse(JSON.stringify(blocked.m)));
 blocked.u.path=JSON.parse(JSON.stringify(blocked.u.path));
 const cooldown=blocked.m.localMiss.at;
 for(let i=0;i<3;i++)blocked.run('grid');
 blocked.run('graph',cooldown+.05);
 for(const change of [s=>s.u.path=[[25,1]],s=>s.m.x=-5,s=>s.u.z=20,s=>s.m.searchAfter+=10]){
  const s=street();s.run('grid');change(s);s.run('grid')
 }
 const short=street(12);short.run('grid');short.run('grid');assert(!short.m.localMiss);
 const long=street(105);long.world.hit=()=>({x:4,y:0,z:0});
 long.run('graph');long.run('grid');assert(!long.m.localMiss);
 console.log('PASS bounded return retry, obstruction, cooldown and order changes')
}

// An actor just fits along one face of a crate. Rounding either the
// actor or the sideways coordinate puts the route inside an obstacle.
{
 const {departEdge}=require('./actorRoute.js');
 const {physics}=require('./physical.js'),{layered}=require('./earthworks.js');
 const w=23,n=w*w,bytes=new ArrayBuffer(32+5*n);
 new Int32Array(bytes,0,8).set([0x57535048,1,-11,-11,11,11,n,0]);
 const foot=new Uint8Array(bytes,32+4*n,n);
 for(const swap of [false,true]){
  const point=(a,b)=>swap?[b,a]:[a,b];
  for(const closed of [false,true]){
   for(let i=0;i<n;i++){
    const [a,b]=point(i%w-11,Math.floor(i/w)-11);
    foot[i]=a>=2||closed&&Math.abs(b)>=2?0:250
   }
   const P=layered(physics(bytes,null,{original:true})),[dx,dz]=point(1.15,1.6);
   P.use({obstacles:[{x:0,z:0,y:0,dx,dz,h:1.65,hp:82}]});
   const [x,z]=point(1.49,.95),m={x,z};
   assert(P.clear(x,z,.32)&&!P.clear(x,z,.4));
   const p=departEdge(P,m,...point(-8,-7));
   if(closed){assert(!p,'a sealed gap is not an exit');continue}
   assert(p&&P.segment(x,z,...p,.32),'leave along the open edge');
   assert(P.clear(...p,.4)&&P.clear(...p.map(Math.round),.4));
   assert.equal(point(...p)[0],1.49,'keep the legal transverse coordinate')
  }
 }
 console.log('PASS narrow exit on both axes and fully sealed gap')
}

// A late returner is nearly touching a settled guard. Both shoulders are
// blocked here but there is room a few metres ahead. Preserve both orders.
{
 const {shareLane}=require('./makeRoom.js');
 const {sampleSpace,advance}=require('./actorMotion.js');
 const actor=(id,x)=>({id,x,z:0,tx:x,tz:0,team:0,vx:0,vz:0,speed:0,yaw:0,pose:0,
  tight:true,stamina:1,energy:1,interval:3,stuck:0,next:.4});
 function lane(){
  const u={t:0,x:8,z:0,heading:0,path:[],mode:'hold',engage:-1};
  const m=actor(16,0),q=actor(3,-1.45);
  m.post={x:0,z:0,arrived:true};
  Object.assign(q,{rejoining:true,tx:40,stuck:3});
  const ctx={bins:new Map(),claims:[new Map(),new Map()]};
  function refresh(){
   ctx.bins.clear();ctx.claims[0].clear();
   for(const p of [m,q]){
    const k=cell(p.x,p.z);p.nextInBin=ctx.bins.get(k);ctx.bins.set(k,p)
   }
  }
  refresh();
  const P={sealed:false,height:()=>0,hit:()=>null,
   clear(x,z){return Math.abs(z)<=.54+(this.sealed?0:Math.max(x,0)*.55)},
   segment(x,z,X,Z,r){
    assert.equal(r,.32);
    return this.clear(x,z)&&this.clear(X,Z)&&(x*X>=0||this.clear(0,z-x*(Z-z)/(X-x)))
   }};
  const tryAt=now=>shareLane(P,u,m,now,ctx);
  return {P,u,m,q,ctx,refresh,tryAt}
 }
 for(const change of [a=>a.u.manualOrder=true,a=>a.u.engage=3,a=>a.m.aiming=true,
  a=>a.m.threat=true,a=>a.m.cover={},a=>a.q.team=1,a=>a.q.stuck=1,a=>a.q.threat=true,
  a=>a.P.sealed=true,a=>{const leg=a.P.segment.bind(a.P);a.P.segment=(...v)=>v[2]<6&&leg(...v)}]){
  const a=lane(),p=a.m.post;change(a);a.tryAt(0);
  assert.equal(a.m.post,p,'moved a guarded post or chose a dead end')
 }
 for(const change of [a=>a.P.sealed=true,a=>a.u.manualOrder=true,a=>a.u.engage=2]){
  const a=lane();a.tryAt(0);
  assert(a.m.post?.givingWay);
  change(a);sampleSpace(a.P,a.u,a.m,a.ctx.bins);
  assert.deepEqual([a.m.tx,a.m.tz],[0,0],'continued after cancellation')
 }
 const {P,u,m,q,ctx,refresh,tryAt}=lane(),line={...u,x:40,path:[[48,0]]};
 tryAt(0);
 const target=m.post;
 assert(target?.givingWay&&target.x>1.4&&!target.arrived);
 assert(ctx.claims[0].get(cell(target.x,target.z)).some(p=>p.id===m.id));
 let closest=Infinity;
 for(let tick=1;tick<=220;tick++){
  const now=tick/20;refresh();
  for(const [b,p] of [[u,m],[line,q]]){
   const {x,z}=p;
   if(tick%8===1){if(p===m)tryAt(now);sampleSpace(P,b,p,ctx.bins)}
   advance(P,b,p,now,.05,ctx.bins,[],[],2.2,1,0,(b.x-x)**2+z*z);
   assert(P.segment(x,z,p.x,p.z,.32)&&Math.hypot(p.x-x,p.z-z)<.122);
   closest=Math.min(closest,Math.hypot(m.x-q.x,m.z-q.z))
  }
 }
 assert(closest>=.8&&q.x>10&&m.post===target&&target.arrived,'failed to clear and settle');
 assert.deepEqual(line.path,[[48,0]]);assert.deepEqual(u.path,[]);
 console.log('PASS occupied shoulder, stable release, blocked lane, contact and manual hold')
}

// A raster corner may block a direct step to the other person. Only use
// the physical brake on the same floor with no intervening wall.
{
 const {advance}=require('./actorMotion.js');
 function approach(level,wall){
  const m={team:0,id:4,x:0,z:0,vx:0,vz:0,tx:20,tz:0,tight:true,
   stamina:1,energy:1,interval:3,pose:0,rejoining:true,yaw:0};
  const guard={team:0,id:5,x:.82,z:0,post:{arrived:true},interval:3};
  const bins=new Map([[cell(guard.x,guard.z),guard]]);
  const u={t:0,x:42,z:0,engage:-1,path:[]};
  const P={height:x=>x>.75?level:0,hit:()=>wall,segment:(x,z,X)=>X<.75};
  for(let k=1;k<=6;k++)advance(P,u,m,k/20,.05,bins,[],[],2.2,1,0,42**2);
  return m.x
 }
 assert(approach(0,false)<=.021);
 assert(approach(3,false)>.2&&approach(0,true)>.2);
 console.log('PASS contact brake near a corner without pressure across walls or floors')
}
