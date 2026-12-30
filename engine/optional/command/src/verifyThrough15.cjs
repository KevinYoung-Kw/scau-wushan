// SPDX-License-Identifier: MIT
// A tightly queued approach may move only a cohesive file through an
// open exit. Preserve the orders and the speed requested by the actor.
const assert=require('node:assert/strict');
const {footFlow}=require('./footFlow.js');

function check(t,sign,opt={}){
 const end=[sign*72,0],queued=[sign*80,5],s={time:1,battle:{},u:[],tasks:[],plans:[]}
 function unit(x,n,d,mode='push'){
  const i=s.u.length
  const u={i,t,k:2,x:sign*x,z:0,v:0,hp:100,mode,stance:'assault',contact:-1,engage:-1,people:n,cap:15,
   yaw:sign*Math.PI/2,path:mode==='push'?[end,queued]:[],
   men:Array.from({length:n},(_,j)=>({j,hp:1,x:sign*(d+(j%5)*.5),z:(j%3-1)*.55,vx:0,vz:0}))}
  s.tasks[i]={autoSector:true,zone:2}
  s.u.push(u);return u
 }
 const u=unit(0,10,-6),lead=unit(opt.close?4:10,9,9)
 lead.v=1

 if(opt.aiming)u.men[0].aiming=true
 if(opt.crawl)u.men[0].crawling=true
 if(opt.evac)u.men[0].avoid={until:3}
 if(!opt.empty){
  unit(-13,10,-19)
  unit(-7,6,-6,'hold');unit(-6,6,-6,'hold');unit(-5,6,-6,'hold')
 }
 if(opt.stretched)for(let i=0;i<3;i++)u.men[i].x=-20*sign
 if(opt.skip)s.tasks[0].autoSector=false
 if(opt.plan)s.plans[0]={}
 if(opt.leadFight)lead.engage=9
 if(opt.oppose)lead.yaw*=-1
 Object.assign(u,opt.u)
 const width=opt.wide?8:opt.single ? .9 : 2.6
 const P={segment(x,z,X,Z,r){return Math.max(Math.abs(z),Math.abs(Z))<=width&&(!opt.wall||(sign*x+3)*(sign*X+3)>=0)}}
 const f=footFlow(P,{active:()=>({end}),local:()=>false})
 f.update(s)
 const a=f.records.get(u)
 assert.equal(u.path[0],end);assert.equal(u.path[1],queued)
 assert.equal(u.x,0*sign)
 assert.equal(f.pace(u,.08)<=.08,true)

 return f.pace(u,1.8)
}
for(const t of [0,1])for(const sign of [1,-1]){
 assert.equal(check(t,sign),.45)
 for(const q of [{aiming:true},{crawl:true},{evac:true},{empty:true},{wall:true},{close:true},{single:true},{wide:true},{stretched:true},{plan:true},{skip:true},
  {u:{engage:1}},{u:{manualOrder:true}},{u:{mode:'move'}},{u:{brakeUntil:3}},{u:{pending:true}},{u:{contact:5}},{u:{contactAt:5}},
  {u:{stance:'guard'}},{u:{safe:true}},{u:{evading:true}},{leadFight:true},{oppose:true}]){
  assert.notEqual(check(t,sign,q),.45,JSON.stringify(q))
 }
}

console.log('PASS packed merge, reciprocal directions and teams, reserved paths, cover, manual, combat, no density, blocked link, minimum clearance, stretched file')
