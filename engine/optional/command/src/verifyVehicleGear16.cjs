// SPDX-License-Identifier: MIT
// The group has gone on ahead while a member is still at a
// bumper. A steering input would hit the walker. A straight roll can
// open space without moving either the person or the command endpoint.
const assert=require('node:assert/strict');
const {deployment}=require('./deployment.js');
const {footContact}=require('./vehiclePeople16.js');
const {routeRecord}=require('./routeTransaction.js');
const {serialize,deserialize}=require('node:v8');

const equipment=[{r:1.15,length:4.4,v:9.6},{r:1.65,length:6.3,v:7.4},{r:.4,length:.6,v:3.6}];
const P={segment:()=>true,height:()=>0,clear:()=>true,hit:()=>null,route:(x,z,X,Z)=>[[X,Z]]};
function tryGear(t,angle,side,stop,gear,reload){
 const sn=Math.sin(angle),cs=Math.cos(angle);
 const pt=(x,z)=>[x*cs+z*sn,z*cs-x*sn];
 const member=(x,z)=>{const p=pt(x,z);return {x:p[0],z:p[1],hp:1}};
 const at=member(0,45);
 const rear={...at,i:1,t,k:2,yaw:angle,spreadBound:50,men:[gear>0?member(side*1.23,-3.71):member(-side*1.23,3.6)]};
 if(stop)rear.men.push(member(0,gear>0?3.6:-3.71));
 const car={x:0,z:0,i:0,t,k:1,yaw:angle,v:0,wait:2.075,sup:0,lock:-1,contact:-1,engage:-1,mode:'push',stance:'assault',
  path:[pt(side*1.2,8),pt(0,40),pt(0,220)]};
 const [x,z]=car.path.at(-1),task={kind:'zone',autoSector:true,zone:0,post:{x,z,zone:0}};
 let s={u:[car],tasks:[task],time:3,zones:[{x,z}],rules:{radius:32},battle:true,terrainEpoch:1};
 let nav=deployment(P,equipment),goal=car.path.at(-1);
 const before=structuredClone(rear);
 assert.equal(footContact(car,[rear],0,0,angle+side*.0775),rear);
 const log=[];
 for(let tick=0;tick<12;tick++){
  s.time=3+tick/20;
  const u=s.u[0],all=[u,rear],prev={k:u.k,x:u.x,z:u.z,yaw:u.yaw};
  nav.pump(s);nav.move(u,s.u,.05,4,[],()=>true,all,true);
  assert.equal(footContact(prev,all,u.x,u.z,u.yaw),undefined);
  assert.equal(u.path.at(-1),goal);assert.deepEqual(rear,before);
  assert(nav.stats(s).last<=3);
  if(tick===0){
   const next=u.path[0],along=next[0]*sn+next[1]*cs;
   // Ordinary routing can still suggest a different street. Neither
   // obstructed gear may be selected and the vehicle cannot shove a walker.
   if(stop)assert(!['advance','reverse'].includes(routeRecord(u)?.change?.reason));
   else{
    assert.equal(routeRecord(u)?.change?.reason,gear>0?'advance':'reverse');
    assert(gear*along>.4&&gear*along<3);
    assert(Math.abs(next[0]*cs-next[1]*sn)<1e-7)
   }
  }
  if(stop)assert(Math.hypot(u.x,u.z)<1e-6);
  log.push([u.x,u.z,u.yaw,u.wait,u.path.length]);
  if(reload&&(tick===0||tick===4)){
   const snap=deserialize(serialize({s,goal,routes:nav.routeState(s)}));
   s=snap.s;goal=snap.goal;nav=deployment(P,equipment);nav.restoreRoutes(s,snap.routes)
  }
 }
 const v=s.u[0];
 if(!stop)assert(gear*(v.x*sn+v.z*cs)>.25);
 return log
}
for(const t of [0,1])for(const angle of [0,.57,Math.PI])for(const side of [-1,1])for(const stop of [true,false])for(const gear of [-1,1])
 assert.deepEqual(tryGear(t,angle,side,stop,gear,true),tryGear(t,angle,side,stop,gear,false));
console.log('Verified gear choice from actual walker contact, blocked strokes, endpoint identity and save continuity.');
