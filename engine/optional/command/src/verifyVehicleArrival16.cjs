// SPDX-License-Identifier: MIT
// Run with Node 24. Both directions of an arrival must check the same
// clearance even if the other party's marker is far from the contact.
const assert=require('node:assert/strict');
const {insideVehicle}=require('./vehiclePeople16.js');
const {arrive}=require('./siege.js');
const {enlist}=require('./members.js');
const P={segment:()=>true,clear:()=>true,connected:()=>true};
const ok=()=>true;
const eq=[{r:1.15},{r:1.65},{r:.4},{r:1.4}];
for(const t of [0,1])for(const k of [0,1,3])for(const yaw of [0,Math.PI/2,2.4]){
 const foot=()=>({i:62,t,k:2,slot:10,group:0,x:25,z:0,heading:yaw,yaw,v:0,hp:116,
  people:15,maxHp:116,cap:15,path:[],mode:'hold',engage:-1,contact:-1,lock:-1});
 const u=foot(),base={u:[u],battle:true,rules:{roster:'battalion'}};
 enlist(P,u,base);
 const point=u.men.find(a=>Math.hypot(a.x-u.x,a.z-u.z)>10);
 assert(point);
 const v={i:152,t,k,x:point.x,z:point.z,yaw,v:0};
 function deploy(overrides={}){
  const a=foot(),s={...base,u:[a,{...v,...overrides}]};
  enlist(P,a,s);
  return a.men.map(p=>[p.x,p.z])
 }
 const saved=structuredClone(v),placed=deploy();
 assert.deepEqual(v,saved);
 assert.deepEqual(placed,deploy());
 assert.equal(placed.length,15);
 for(const [x,z] of placed)assert(!insideVehicle(k,v.x,v.z,v.yaw,x,z));
 const initial=u.men.map(p=>[p.x,p.z]);
 assert.notDeepEqual(placed,initial);
 for(const state of [{dead:1},{out:true},{x:90}])assert.deepEqual(deploy(state),initial);
 // The returning vehicle must take a free entrance or wait. An old,
 // dead or inactive person must not close this entrance.
 const car={i:0,k,t,slot:0,army:0,home:[0,0]};
 const guard={i:1,k:2,t,army:1,x:45,z:40,home:[45,40],men:[{x:0,z:0,hp:1}]};
 const s={u:[car,guard],battle:{phase:0},tasks:[],zones:[],rules:{radius:32}};
 const onlyOrigin={...P,clear:(x,z)=>!x&&!z};
 assert.equal(arrive(s,car,onlyOrigin,eq,ok),undefined);
 const entry=arrive(s,car,P,eq,ok);
 assert(entry&&Math.hypot(...entry)>4);
 guard.men[0].hp=0;
 assert.deepEqual(arrive(s,car,onlyOrigin,eq,ok),[0,0])
}
console.log('PASS both teams, three chassis, rotated arrivals and detached walkers.');
