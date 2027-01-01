// SPDX-License-Identifier: MIT
// A clear first target need not leave room for the turret chassis to turn.
const assert=require('node:assert/strict');
const {avoidCorner}=require('./vehicleCorner16.js');
const {trackRoute,routeRecord}=require('./routeTransaction.js');
const cardinal=Math.PI/2;
function fixture(heading=0,side=1,fault=''){
 const m={r:1.65,length:6.3},shift=(a,d)=>[Math.sin(a)*d,Math.cos(a)*d];
 const lane=heading+side*.27,leg=d=>shift(lane,d),p=leg(7),join=leg(16),bend=leg(31),end=leg(151);
 const u={i:0,t:0,k:1,x:0,z:0,v:0,yaw:heading-side*.22,engage:-1,contact:-1,lock:-1,
  mode:'push',stance:'assault',path:[p,join,bend,end],wait:2};
 const all=[u],march={x:end[0],z:end[1]},task={zone:0,kind:'zone',autoSector:true};
 const history={};
 const a={u,m,now:10,history,march,epoch:2};
 const rec=trackRoute(u,9,end);
 rec.task=task;rec.zone=0;
 const axis=heading-side*cardinal;
 const exit=shift(axis,m.length);
 if(fault==='rear')u.yaw=heading+side*.08;
 const back=shift(u.yaw,-m.length*.8);
 let spent=0,queries=0;
 const nav={local(list,wide){assert(list===all&&wide===true);spent++;return fault!=='budget'}};
 const P={bounds:[-200,-200,200,200],
  segment(x,z,X,Z){
   if(fault==='clear-back')return true;
   if(Math.hypot(X-back[0],Z-back[1])<1e-6)return false;
   return fault!=='side-grid';
  },
  route(x,z,X,Z,r,q){
   queries++;
   assert(q.localOnly&&q.localBudget<=4200);
   assert(q.blocked.has(200*402));
   return fault==='no-route'?null:fault==='partial'?[[X+4,Z]]:[[X,Z]];
  }
 };
 if(fault==='manual')u.manualOrder=true;
 if(fault==='engaged')u.engage=3;
 if(fault==='contact')u.contact=3;
 if(fault==='paused')u.pending=true;
 if(fault==='lost-link')u.lostLinkAt=8;
 if(fault==='new-zone')task.zone=1;
 if(fault==='crossing')a.crossing={};
 if(fault==='passage')a.passage={};
 if(fault==='queue')u.path.push(leg(180));
 if(fault==='cooldown')history.cornerNext=10.9;
 if(fault==='parking')a.march=null;
 if(fault==='still-turning')u.wait=.3;
 if(fault==='ally')all.push({x:9,z:2,t:0,k:1});
;
 if(fault==='next-ally')all.push({x:leg(19.5)[0],z:leg(19.5)[1],t:0,k:1});
 const hull=(x,z,y)=>!(fault==='side-hull'&&Math.hypot(x,z)>2);
 const overlap=(x,z,y,m,v)=>fault==='next-ally'&&Math.hypot(x-v.x,z-v.z)<m.length?.5:0;
 const blocked=!!fault&&fault!=='clear-back';
 const before=u.path.slice(),call=()=>avoidCorner(P,nav,a,all,end,hull,[],overlap);
 assert.equal(call(),!blocked,fault);
 assert(spent<=1&&queries<=spent);
 if(blocked){
  assert.deepEqual(u.path,before);
  assert.equal(routeRecord(u).change,undefined);
  return
 }
 assert.equal(u.path.at(-1),end);assert.equal(u.path.at(-2),bend);
 assert.equal(rec.task,task);assert.equal(routeRecord(u),rec);assert.equal(rec.changes,1);
 if(fault==='clear-back'){
  assert.equal(rec.change.reason,'back-out');assert.deepEqual(u.path[0],back)
 }else{
  assert.equal(rec.change.reason,'turn');assert.equal(u.path[1],join);
  assert(Math.hypot(u.path[0][0]-exit[0],u.path[0][1]-exit[1])<1e-5);
  assert.equal(history.corner,join);
 }
 u.wait=3;assert.equal(call(),false);assert.equal(spent,1)
}
for(let i=0;i<4;i++)for(const side of [1,-1])fixture(i*cardinal,side);
const cases=['manual','engaged','contact','paused','lost-link','new-zone','crossing','passage','queue','cooldown',
 'parking','still-turning','ally','rear','next-ally','budget','side-grid','side-hull','no-route','partial','clear-back'];
for(const fault of cases)fixture(0,1,fault);
console.log('Verified eight mirrored exits, '+cases.length+' authority, traffic, terrain, retry and reverse cases.');
