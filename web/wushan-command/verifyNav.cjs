// node source/verifyNav.cjs [physics.bin [infantry.bin]] [--matrix]
const assert=require('node:assert/strict'),fs=require('node:fs');
const paths=process.argv.slice(2).filter(v=>!v.startsWith('--'));
const content=paths.length?null:require('../engine/base.cjs');
const P=require('./physical.js').physics(content?content.binary('physics.bin'):fs.readFileSync(paths[0]));
const foot=content?content.binary('infantry.bin'):paths[1]?fs.readFileSync(paths[1]):null;
if(foot)require('./infantry.js').installInfantry(P,foot);
const equipment=[{v:9.6,length:4.4,r:1.15},{v:7.4,length:6.3,r:1.65},{v:3.6,length:.6,r:.4},{v:6.3,length:5.86,r:1.4}];
const points=[[-596,-192],[-600,-130],[-594,-65]];
const nav=require('./deployment.js').deployment(P,equipment);
const dt=.05;
function hull(x,z,yaw,m,damage){
 if(m.r<.6)return true;
 const sn=Math.sin(yaw),cs=Math.cos(yaw),len=m.length*.46;
 const y=P.height(x,z)+.9;
 for(let off of [-m.r*.82,0,m.r*.82]){
  const a=x+off*cs,b=z-off*sn;
  if(P.hit(a-len*sn,y,b-len*cs,a+len*sn,y,b+len*cs,damage))return false;
 }
 return true;
}
function fresh(n){
 return {time:0,u:nav.spawns(n).map(([x,z],i)=>{
  const t=+(i>=n),slot=i%n,k=i%4,group=slot>>2;
  return {x,z,i,t,slot,k,group,army:n>=16?group>>1:group,home:[x,z],yaw:t?-1.34:1.56,
    engage:-1,mode:'hold',v:0,wait:0,path:[],dead:0,out:false};
 })};
}
for(let n of [4,8,12,16,24])assert.equal(nav.spawns(n).length,n*2);
const map=fresh(24);
let routes=0;
for(const u of map.u){
 const m=equipment[u.k];
 assert(P.clear(u.x,u.z,m.r)&&hull(u.x,u.z,u.yaw,m));
 for(let i=0;i<72;i++)assert(hull(u.x,u.z,i*Math.PI/72,m),'No room to turn at spawn '+u.i);
 assert(map.u.every(a=>u===a||Math.hypot(a.x-u.x,a.z-u.z)>7.3));
 for(const [x,z] of points){
  assert(P.connected(u.x,u.z,x,z,m.r));
  const path=P.route(u.x,u.z,x,z,m.r);
  assert(path?.length);
  let p=u.home;
  for(const q of path){
   assert(P.segment(...p,...q,m.r));p=q;
  }
  routes++;
 }
}
console.log('Spawn routes',routes);
const probe=fresh(4),blue=probe.u.slice(0,4);
assert.equal(nav.assign(blue,-600,-130,'auto',blue).size,4);
assert.equal(nav.assign([probe.u[5]],-670,-90,'auto',probe.u).size,0);
let calls=0;
for(let fn of ['footRoute','route'])if(P[fn]){
 const original=P[fn];P[fn]=(...args)=>{calls++;return original(...args)};
}
function frame(s){
 calls=0;const stat=nav.pump(s);
 assert(calls<=3&&stat.last<=3,'exceeded batch limit');
 return stat;
}
function drain(s){
 let i=0;
 while(nav.stats(s).queued){
  assert(i++<500,'queue failed to complete');frame(s);
 }
}
nav.enqueue(probe,blue,...points[1]);
nav.enqueue(probe,blue,...points[0],'column',true);
assert.equal(nav.stats(probe).queued,8);
nav.cancel(probe,blue[2]);
nav.enqueue(probe,[blue[1]],...points[1]);
assert.equal(nav.stats(probe).queued,5);
drain(probe);
assert.equal(blue[2].path.length,0);
assert.deepEqual(blue[1].path.at(-1),points[1]);
assert(blue[0].path.some(p=>p[1]>-145)&&blue[0].path.at(-1)[1]<-163);
assert(blue.every(u=>!u.pending));
assert.equal(nav.stats(map).heat,0);
nav.enqueue(probe,blue,0,0,'auto',false,'return');drain(probe);
assert(blue.every(u=>u.path.at(-1)[0]===u.home[0]));
const phase=fresh(4),lead=phase.u[0];
nav.enqueue(phase,[lead],...points[1],'auto',false,'move');
nav.enqueue(phase,[lead],...points[0],'auto',true,'push');
drain(phase);
assert.equal(lead.mode,'move');
const cut=lead.path.indexOf(nav.active(lead).end);
assert(cut>=0);
lead.path.splice(0,cut+1);frame(phase);
assert.equal(lead.mode,'push');
nav.enqueue(phase,[lead],...points[1]);
lead.dead=1;frame(phase);
assert(!lead.pending&&!lead.regroup&&nav.stats(phase).queued===0);
let hot=nav.stats(phase,0).heat;phase.time+=15;frame(phase);
assert(nav.stats(phase,0).heat<hot);
// The support unit starts close behind the tank. Check that the march
// speed tracks the tank, releases when it is immobilized, then rejoins.
const column=fresh(4),tank=column.u[1],support=column.u[3];
nav.enqueue(column,column.u.slice(0,4),...points[1]);drain(column);
const cruise=equipment[support.k].v;
assert(nav.pace(support,cruise)<cruise&&support.regroup);
column.time=2;frame(column);
assert.equal(nav.pace(support,cruise),cruise);
tank.x+=1.5;column.time+=dt;frame(column);
assert(nav.pace(support,cruise)<cruise&&support.regroup);
nav.cancel(column,tank);
assert.equal(nav.pace(support,cruise),cruise);
function run(n,sides,target,form){
 const s=fresh(n);
 for(const u of s.u)if(!sides.includes(u.t))u.dead=1;
 for(let t of sides)assert.equal(nav.enqueue(s,s.u.filter(u=>u.t===t),...target,form).length,n);
 let count=0,regroup=0,aborted=0,moved=0;
 for(;count<3600;count++){
  const stat=frame(s);
  if(!stat.queued&&!s.u.some(u=>u.path.length))break;
  for(const u of s.u){
   if(!u.path.length)continue;
   const m=equipment[u.k];
   if(!nav.move(u,s.u,dt,m.v,[],hull))aborted++;
   if(u.regroup)regroup++;
   assert(P.clear(u.x,u.z,m.r)&&hull(u.x,u.z,u.yaw,m));
  }
  assert(nav.stats(s).last<=3);
  s.time+=dt;
 }
 moved=s.u.filter(u=>Math.hypot(u.x-u.home[0],u.z-u.home[1])>5).length;
 assert.equal(nav.stats(s).queued,0);
 return {seconds:+s.time.toFixed(2),moved,aborted,stillMoving:s.u.filter(u=>u.path.length).length,regroup,...nav.stats(s)};
}
for(const form of ['auto','column','line']){
 const result=run(24,[0,1],points[1],form);
 assert(result.regroup>0);assert(result.peak<=3);
 console.log(form,result);
}
if(process.argv.includes('--matrix')){
 for(let n of [4,8,12,16,24]){
  const total={units:n*6,moved:0,aborted:0,failed:0,stillMoving:0};
  for(let target of points)for(let side of [0,1]){
   const result=run(n,[side],target,'auto');
   for(let k of ['moved','aborted','failed','stillMoving'])total[k]+=result[k];
  }
  console.log(n,total);
 }

}
console.log(P.infantryStats);
