// Run with Node 24. Accepts an extracted release's site files by default.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {physics}=require('./physical.js'),{installInfantry,walkSegment}=require('./infantry.js');
const load=(i,f)=>process.argv[i]?fs.readFileSync(process.argv[i]):require('../engine/base.cjs').binary(f);
const defaultCampus=fs.existsSync(path.resolve(__dirname,'../site/campus.dat'));
const raw=load(2,defaultCampus?'campus.dat':'physics.bin');
const ground=raw.readUInt32LE(0)===0x57533243?require('./campusCodec.js').unpackCampus(raw):raw;
const routeFile=path.resolve(process.argv[2]?path.dirname(process.argv[2]):path.resolve(__dirname,'../site'),'path.bin');
const P=physics(ground,fs.existsSync(routeFile)?fs.readFileSync(routeFile):null);
const full=P.bounds[2]-P.bounds[0]>800;
const bytes=load(3,full?'foot-campus.bin':'infantry.bin');
const original=P.route;
assert.equal(installInfantry(P,null),P);
assert.equal(P.footRoute,undefined);
const bad=Uint8Array.from(bytes);bad[bad.length-1]^=1;
assert.equal(installInfantry(P,bad).footRoute,undefined);
const t=performance.now();
installInfantry(P,bytes);
const cold=performance.now()-t;
assert(P.footRoute&&P.footCover&&P.infantryStats);
assert.equal(P.route,original);
const S=P.infantryStats;
const {deployment}=require('./deployment.js');
const nav=deployment(P,[{r:1.15},{r:1.65},{r:.4,v:3.6},{r:1.4}]);
const spawn=nav.spawns(24).filter((_,i)=>i%4===2);
const flags=[[-596,-192],[-600,-130],[-594,-65]];
const ms=[];
let segments=0,distance=0,last=0;
function latency(){
 const a=ms.slice().sort((x,y)=>x-y),fmt=n=>+n.toFixed(3);
 return {medianMs:fmt(a[Math.floor(a.length*.5)]),p95Ms:fmt(a[Math.floor(a.length*.95)]),maxMs:fmt(a.at(-1))};
}
let tested=0,successful=0;
function trial(a,b,opts){
 const now=performance.now(),route=P.footRoute(...a,...b,.4,opts);
 ms.push(performance.now()-now);tested++;
 if(!route){if(process.env.REPORT_NAV_MISSES)console.log('miss',a,b);return false}
 assert.deepEqual(route.at(-1),b);
 let prev=a;last=0;
 for(const q of route){
  assert(walkSegment(P,...prev,...q,.4),'Invalid walk segment '+prev+' -> '+q);
  assert(P.clear(...q,.4));
  last+=Math.hypot(q[0]-prev[0],q[1]-prev[1]);segments++;prev=q;
 }
 distance+=last;successful++;
 return true;
}
if(full){
 assert.equal(S.version,2);assert(S.nodes>65535);assert.equal(S.tiles,40);
 const {spawns,fronts,points}=process.argv[4]?JSON.parse(fs.readFileSync(process.argv[4])):require('./campusLayout.js').layout;
 assert.equal(spawns.length,2);
 for(const team of spawns){
  assert.equal(team.length,24);
  for(const [index,a] of team.entries())for(const id of fronts[index>>3]){
   trial(a,points[id].slice(0,2));
  }
 }
 assert.equal(tested,144);
 console.log('Campus spawn matrix',{tested,successful,segments,metres:Math.round(distance),...latency()});
 assert.equal(S.graph,144);
 const hub=[-600,-130],districts=[[-485,-138],[-256,406],[-815,46],[-1072,-342],[-147,-106],
  [952,497],[1201,-474],[-139,-514],[934,-193],[-199,693]];
 for(const end of districts)assert(trial(hub,end),'Unreachable district '+end);
 assert(trial(districts[3],districts[6]));
 assert(trial(districts[3],districts[5]));
 assert(trial(districts[6],districts[8]));
 for(const [ax,az,bx,bz] of [[1027.133,-372.917,1048.463,-382.575],[1012.951,-468.616,1047.101,-495.628],
    [259,483.46195,559,480.95261],[542,-243,558,-249]]){
  assert(trial([ax,az],[bx,bz]),'Disconnected crossing '+ax+','+az);
  assert(last<1.25*Math.hypot(bx-ax,bz-az),'Indirect crossing '+ax+','+az);
 }
 console.log('Cross-campus, ten districts and four crossings OK');
}
for(let a of spawn)for(let b of flags)trial(a,b);
console.log('Fixed routes:',successful,'/',tested);
assert.equal(successful,tested);
const covered=spawn.map(a=>P.footCover(...a,16));
assert(covered.some(Boolean));
for(let i=0;i<spawn.length;i++)if(covered[i])assert(walkSegment(P,...spawn[i],...covered[i],.4));
assert.equal(P.footRoute(-677,-128,-670,-90,.4),null);
assert.equal(P.footRoute(-677,-128,-600,-130,1.65),null);
assert.equal(P.footRoute(NaN,-128,-600,-130,.4),null);
let heatCalls=0;
assert(trial(spawn[0],flags[0],{heat(x,z){heatCalls++;return (x+641)**2+(z+158)**2<115?50:0}}));
assert(heatCalls>0);
// The diagonal through the lab building must be replaced by a detour.
const a=[-669,-131],b=[-672,-53];
assert(!walkSegment(P,...a,...b));
assert(trial(a,b));
let seed=87123;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const target=()=>full?[Math.round(-1600+random()*3200),Math.round(-1152+random()*1984)]:
 [Math.round(-751+random()*325),Math.round(-250+random()*238)];
let samples=0,graphHits=0,gridPaths=0,shoulderClear=0;
for(let attempt=0;attempt<(full?14000:1500)&&samples<200;attempt++){
 const u=target(),v=target();
 if(!P.connected(...u,...v,.4)||!P.clear(...u,.4)||!P.clear(...v,.4))continue;
 samples++;
 if(trial(u,v)){graphHits++;continue}
 // The fallback enforces the base engine's supercover and slope. Report
 // additional shoulder checks separately from base-grid connectivity.
 const q=P.route(...u,...v,.4);
 if(!q?.length)continue;
 assert.deepEqual(q.at(-1),v);
 let prev=u,clear=true;
 for(const next of q){
  assert(P.segment(...prev,...next,.4));
  if(!walkSegment(P,...prev,...next))clear=false;
  prev=next;
 }
 gridPaths++;if(clear)shoulderClear++;
}
console.log('Random connected pairs',{samples,graphHits,gridPaths,shoulderClearOnGrid:shoulderClear});
assert.equal(samples,200);
assert(graphHits>=190);
assert(S.graph>150);
console.log({bytes:bytes.length,activationMs:+cold.toFixed(3),tested,successful,segments,
 percentage:+(successful/tested*100).toFixed(3),...latency(),heatCalls,stats:S});
assert(successful/tested>.90);

// Regression for the actual queued interface: a filtered foot job is served
// by the graph, while the vehicle job uses the original clearance grid.
const s={time:0,u:nav.spawns(4).map(([x,z],i)=>({
 x,z,i,k:i%4,t:i>>2,group:0,path:[],home:[x,z],yaw:0,v:0,mode:'hold'
}))};
const before=S.success;
assert.equal(nav.enqueue(s,[s.u[2]],-600,-130).length,1);
for(let i=0;i<16&&nav.stats(s).queued;i++){nav.pump(s);s.time+=.05}
assert.equal(S.success,before+1);
assert(s.u[2].path.length>0);
const calls=S.queries;
assert.equal(nav.enqueue(s,[s.u[1]],-596,-192).length,1);
for(let i=0;i<16&&nav.stats(s).queued;i++){nav.pump(s);s.time+=.05}
assert.equal(S.queries,calls);
assert(s.u[1].path.length>0);
console.log('Queue: pedestrian graph and vehicle grid both active',nav.stats(s));

// Exercise the same authoritative order entry point used by browser and host.
const B=require('./sim.js').exercise(P),match=B.init({size:24,field:full?'campus':'lake'});
const goal=match.zones[0];
const graphBefore=S.graph;
assert.equal(B.order(match,0,{ids:[2],mode:'move',x:goal.x,z:goal.z}),1);
B.pump(match);
assert.equal(S.graph,graphBefore+1);
assert(match.u[2].path.length>0);
console.log('Authoritative order produced',match.u[2].path.length,'waypoints via the graph.');
