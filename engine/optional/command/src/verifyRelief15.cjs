// SPDX-License-Identifier: MIT
// The only spare position is a pocket on the far side of a short passage.
// Expose one point at a time to check the heading and all rejection paths.
const assert=require('node:assert/strict');
const {destination}=require('./sectorSpace.js');

function pick(t,mode='',angle=(t?1:-1)*Math.PI/2,offset=0){
 const z={i:7,x:510,z:480},side=t?1:-1;
 const u={i:0,t,k:2,x:z.x+side*246,z:493,people:15,cap:15,path:[],men:[],
  inFile:mode!=='open',manualOrder:mode==='manual',yaw:angle};
 const task={zone:7,forZone:7,seat:44,duty:'接替',autoSector:mode!=='fixed'};
 const s={time:75,rules:{pace:'realism',radius:32},battle:{phase:3},zones:[],tasks:[task],u:[u]};
 s.zones[7]=z;
 const x=Math.round(u.x+45*Math.sin(angle)+offset*Math.cos(angle));
 const y=Math.round(u.z+45*Math.cos(angle)-offset*Math.sin(angle));
 if(mode==='occupied'){
  s.u.push({i:1,t,k:2,x,z:y,path:[]});s.tasks.push({post:{x,z:y}})
 }
 const P={
  clear:(X,Y)=>X===x&&Y===y,
  connected:()=>mode!=='cut',
  segment:(X,Y)=>X!==z.x&&!(X===u.x&&Y===u.z&&mode==='wall')&&
   !(X===x&&Y===y&&mode==='narrow')
 };
 const goal=destination(P,s,u,task,z,.4);
 assert.equal(task.duty,'接替');assert.equal(task.seat,44);
 assert.deepEqual(goal,mode?null:[x,y],mode||'clear post along heading')
}
for(const t of [0,1]){
 pick(t);
 pick(t,'',0,4);
 pick(t,'',(t?1:-1)*Math.PI/4,-4);
 for(const mode of ['manual','fixed','open','wall','cut','occupied','narrow'])pick(t,mode)
}
console.log('PASS reserve relief follows the current file, blocked posts and explicit orders preserved');
