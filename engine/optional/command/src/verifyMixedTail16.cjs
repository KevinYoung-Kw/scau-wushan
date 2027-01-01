// SPDX-License-Identifier: MIT
// Two departing files still have members on the bend. The front marker
// of an incoming file has no leader left in the marker reservation.
const assert=require('node:assert/strict');
const {reserveCorridor,passagePace}=require('./footCorridor.js');
function trial(team,sign,mode){
 const heading=sign;
 function squad(i,x,people=10){
  const end=[80*sign,0],next=[80*sign,0];
  return {i,t:team,k:2,mode:'push',stance:'assault',people,x:x*sign,z:0,spreadBound:17,
   path:[end,next],v:1.7,engage:-1,contact:-1,
   men:Array.from({length:people},(_,j)=>({hp:1,x:(1-j*.75)*sign,z:0,vx:sign,vy:0,vz:0,rejoining:true}))}
 }
 const u=squad(0,0),tail=squad(1,-18),left=squad(2,26,4),right=squad(3,23,3);
 left.jobSite=8;left.mode='move';right.path=[];right.mode='hold';
 const s={time:100,u:[u,tail,left,right],tasks:[],plans:[],battle:{}};
 const records=new WeakMap();
 for(const v of [u,tail]){
  const samples=Array.from({length:10},(_,i)=>({d:i*6,x:v.x+i*6*heading,z:0,fx:heading,fz:0}));
  const row={task:{autoSector:true},samples,link:{entry:v===u?6:24,single:true},since:92,
   path:v.path,cap:1.7,last:{at:100}};
  s.tasks[v.i]=row.task;records.set(v,row)
 }
 const row=records.get(u);
 const P={segment:(x,z,X,Z,r)=>mode!=='wall'||r!==.32};
 switch(mode){
  case 'unrelated':right.t=1-team;break;
  case 'hidden':left.hidden=true;break;
  case 'dead':left.dead=true;break;
  case 'notReturning':right.men[2].rejoining=false;break;
  case 'otherSide':right.x=-28*sign;break;
  case 'one':left.men.push(...right.men);right.men=[];break;
  case 'covered':right.men[0].cover=true;break;
  case 'avoiding':left.men[0].avoid={until:120};break;
  case 'manual':u.manualOrder=true;break;
  case 'building':u.jobSite=4;break;
  case 'pending':u.pending=true;break;
  case 'hold':u.mode='hold';break;
  case 'contact':u.contact=6;break;
  case 'guard':u.stance='guard';break;
  case 'plan':s.plans[u.i]={};break;
  case 'far':row.link.entry=18;break;
  case 'ownRear':u.spreadBound=24;break;
  case 'clear':right.spreadBound=5;break;
  case 'fewer':
  case 'booked':
   for(const v of [left,right])records.set(v,{task:{},path:v.path});
   if(mode==='booked'){
    const other=squad(4,-24);
    s.u.push(other);
    records.set(other,{...records.get(tail),path:other.path})
   }
   break;
  case 'order':s.u.reverse();break;
  case 'gap':s.u.push(null);break;
  case 'stopped':case 'fast':
   for(const m of [...left.men,...right.men])m.vx=mode==='stopped'?0:4*sign;
 }
 const before=structuredClone(s),first=u.path[0],last=u.path[1];
 row.slot=reserveCorridor(P,s,u,row,records);
 assert.deepEqual(s,before);assert.equal(u.path[0],first);assert.equal(u.path[1],last);
 if(['manual','building','pending','hold','contact','guard','plan'].includes(mode)){
  assert.equal(row.slot,undefined,mode);return
 }
 assert.equal(row.slot.peers,mode==='booked'?2:1);assert.equal(row.slot.leader,undefined);
 const target=['mixed','gap','order','fewer'].includes(mode) ? .46 : mode==='stopped' ? .14 : mode==='fast' ? .68 : 1.7;
 assert.equal(passagePace(s,u,row),target,mode);
 for(const m of left.men)m.rejoining=false;
 row.slot=reserveCorridor(P,s,u,row,records);
 assert.equal(passagePace(s,u,row),1.7)
}
const modes=['mixed','gap','order','unrelated','hidden','dead','notReturning','otherSide','one','covered','avoiding','manual','building','pending','hold','contact','guard','plan','far','ownRear','clear','booked','fewer','wall','stopped','fast'];
for(const t of [0,1])for(const sign of [1,-1])for(const mode of modes)trial(t,sign,mode);
console.log('PASS',modes.length*4,'shared file approaches, mirrored sides, clearance, route ownership, motion and release');
