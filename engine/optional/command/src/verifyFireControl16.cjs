// SPDX-License-Identifier: MIT
// Node 24. Acknowledging a squad does not expose an individual through a
// wall. Check both seats, the server projectile and the public lock line.
const assert=require('node:assert/strict');
const {equipment}=require('./sim.js');
const {tactical}=require('./logic.js');
const {packFoot}=require('./members.js');
const {torso}=require('./squadMotion.js');
function scene(team,k){
 const u={i:0,t:team,k,x:0,z:0,v:0,cd:0,shots:0,vet:0,path:[]};
 const person=(j,x,z,pose)=>({j,x,z,pose,hp:7,speed:0,yaw:0});
 const v={i:1,t:1-team,k:2,x:30,z:0,cap:3,maxHp:21,cycles:9,path:[],
  men:[person(0,21,-9,0),person(1,37,12,2),person(2,39,14,1)]};
 const s={time:10,serial:0,battle:{},rules:{pace:'realism'},stats:[{shots:0},{shots:0}],
  u:[u,v],sight:[new Uint8Array(2),new Uint8Array(2)],fx:[],damage:[]};
 s.sight[team][1]=1;
 const P={height:()=>0,hit:(a,b,c,x,y,z)=>{
  if(a<10&&x>=10){
   const t=(10-a)/(x-a),h=b+(y-b)*t,l=c+(z-c)*t;
   if(l<0||s.wall||s.roof&&h>2.15)return {x:10,y:h,z:l}
  }
 }};
 const tool=tactical(P,equipment,()=>{},()=>{});
 const choose=()=>tool.acquire(u,v,s,equipment[k].range);
 const preview=()=>{
  const copy={...v,foot:packFoot(v,s.time,false)};delete copy.men;delete copy.path;
  const state={...s,u:[u,copy]};delete state.sight;
  return tool.preview(u,copy,state)
 };
 return {u,v,s,P,tool,choose,preview}
}
for(const team of [0,1])for(const k of [0,1,3]){
 const {u,v,s,tool,choose,preview}=scene(team,k);
 const unit=()=>tool.fire(s,u,v);
 // Closest member is behind a wall. An empty marker remains visible.
 assert.equal(tool.visible(u,v,s),true);
 assert.equal(choose().j,1);assert.equal(preview().member,1);
 assert.deepEqual(preview().end,[37,torso(v.men[1]),12]);
 assert(unit());assert(!unit());
 const h=s.fx[0];
 assert.deepEqual(h.b,[37,.31,12]);assert.equal(h.to,1);assert.equal(h.toMan,1);
 assert.equal(h.nLife,9);assert.equal(h.from,0);
 assert.equal(u.gun,Math.atan2(37,12));assert.equal(u.shots,1);
 v.men[1].pose=1;assert.equal(choose().curve.end[1],.81);
 v.men[1].hp=0;assert.equal(choose().j,2);assert.equal(preview().member,2);
 v.men[2].x=36;assert.equal(choose().x,36);
 u.x=1;assert.equal(choose().curve.start[0],1);u.x=0;
 s.sight[team][1]=0;assert.equal(choose(),undefined);s.sight[team][1]=1;
 s.smokes=[{x:18,y:1.2,z:7,r:4,until:11,id:4}];assert.equal(choose(),undefined);
 s.time=11;assert.equal(choose().j,2);
 // A changed site can invalidate a cached direct line immediately.
 s.wall=true;s.terrainEpoch=1;assert.equal(choose(),undefined);
 assert.equal(preview().unavailable,'暂无射界');
 s.wall=false;s.terrainEpoch=2;assert.equal(choose().j,2);
 // A low roof can block the arc without intersecting a straight ray.
 s.roof=true;s.terrainEpoch++;
 if(k===0){
  v.men[2].x=50;
  assert.equal(choose(),undefined);
  assert.equal(preview().unavailable,'暂无射界')
 }
 s.roof=false;s.terrainEpoch++;
 v.x=4;v.men[2].x=equipment[k].range+1;u.cd=0;
 assert(!unit());assert.equal(s.fx.length,1);
 v.men[0].hp=0;assert.equal(preview().unavailable,'超出范围');
 v.x=equipment[k].range+8;v.men[2].x=30;
 assert(unit());assert.equal(s.fx.at(-1).toMan,2);
 // Never redirect the first projectile to a new target or moving point.
 assert.deepEqual(h.b,[37,.31,12]);assert.equal(h.toMan,1);
 v.men[2].hp=0;u.cd=0;assert(!unit())
}
console.log('Both seats select a live member in reach. Walls, cover, arcs, smoke, stale cache, body identity and preview checked.');
