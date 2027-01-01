// SPDX-License-Identifier: MIT
// Node 24. Synthetic campus without external assets.
const assert=require('node:assert/strict');
const {physics}=require('./physical.js');
const {routeRecord,trackRoute}=require('./routeTransaction.js');
const {footFlow}=require('./footFlow.js');
const {divert}=require('./footTraffic.js');
// Two streets with a single cross-connection at each end. The baked
// graph prefers the shorter road until its shared gate becomes full.
function streets(alt=true,gap=2){
 const w=161,h=129,n=w*h,buf=new ArrayBuffer(32+5*n);
 new Int32Array(buf,0,8).set([0x57535048,2,-64,-32,96,96,n,0]);
 const g=new Uint8Array(buf,32+3*n,n);
 for(let x=-60;x<=92;x++)for(let z=-28;z<=92;z++){
  if(Math.abs(z)<=gap||alt&&(Math.abs(z-62)<3||z>0&&z<62&&(Math.abs(x+28)<3||Math.abs(x-42)<3)))
   g[(z+32)*w+x+64]=255
 }
 new Uint8Array(buf,32+4*n,n).set(g);
 return physics(buf,null,{original:true})
}
const P=streets(),sealed=streets(false),wide=streets(true,7);
const blocked={has:i=>(i%161-64)**2+((i/161|0)-32)**2<15**2};
for(const end of [46,82]){
 const opts={blocked,closedPassage:true,localBudget:200};
 const detour=P.route(-36,0,end,0,.4,opts);
 assert(detour?.some(p=>p[1]>55));
 assert.deepEqual(detour.at(-1),[end,0]);
 assert.equal(sealed.route(-36,0,end,0,.4,opts),null);
 assert(P.route(-36,0,end,0,.4).every(p=>Math.abs(p[1])<=2))
}
function exercise(t,change,field=P){
 const end=[82,0],later=[82,0],task={zone:0,autoSector:true,duty:'侧翼'};
 const u={i:0,t,x:-36,z:0,k:2,path:[[0,0],end,later],mode:'push',flowing:true,
  men:[{x:-36,z:0,hp:1}],engage:-1,contact:-1,arcCount:2,arcTarget:end};
 const v={i:1,t,k:1,x:0,z:0,v:0,path:[[70,0]],engage:-1};
 const row={i:2,t,k:2,x:-4,z:0,path:[],men:Array.from({length:10},(_,j)=>({hp:1,x:-j,z:0}))};
 const s={time:12,battle:{},u:[u,v,row],tasks:[task]};
 const lane={path:u.path,task,cap:1,samples:[{x:0,z:0,d:36,fx:1,fz:0}]};
 let attempts=0;
 const nav={active:()=>({end}),local:()=>{attempts++;return change!=='no budget'}};
 const flow=footFlow(field,nav);
 trackRoute(u,s.time,end);trackRoute(v,change==='early'?8:5,v.path[0]);
 if(change==='enemy')v.t=1-t;
 if(change==='cleared')v.v=.9;
 if(change==='manual')u.manualOrder=true;
 if(change==='heads in')u.men[0].x=-8;
 if(change==='fire')u.engage=5;
 if(change==='empty')row.men.length=3;
 if(change==='new task')s.tasks[0]={...task};
 if(change==='turning')lane.yielding=true;
 if(change==='stale')lane.path=u.path.slice();
 if(change==='third')u.arcCount=3;
 // The delay is derived from vehicle motion in this step's preview.
 flow.update({...s,u:[v]});
 const original=u.path,waypoints=u.path.slice();
 divert(field,nav,s,u,lane,flow.delays[t]);
 assert.equal(u.path,original);
 assert.equal(u.path.at(-1),later);
 assert.equal(u.path.at(-2),end);
 if(change){
  assert.deepEqual(u.path,waypoints);
  assert.equal(attempts,Number(change==='no budget'||change==='sealed'));
  assert.equal(routeRecord(u).change,undefined)
 }else{
  assert.equal(attempts,1);
  assert.equal(u.arcCount,3);
  assert.equal(routeRecord(u).change.reason,'foot-crossing');
  assert(u.path.some(p=>p[1]>55));
  let from=[u.x,u.z];
  for(const p of u.path){assert(field.segment(...from,...p,.4));from=p}
 }
}
for(const t of [0,1]){
 for(const condition of [null,'early','enemy','cleared','manual','heads in','fire','empty',
  'new task','turning','stale','third','no budget'])exercise(t,condition);
 exercise(t,'sealed',sealed);exercise(t,'wide',wide)
}
console.log('Shared crossing: two route scales, both teams, orders, budget and closed alternatives.');
