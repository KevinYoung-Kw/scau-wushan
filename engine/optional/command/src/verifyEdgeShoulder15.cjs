// SPDX-License-Identifier: MIT
// A guard stands almost abreast of a returning member and has only
// one connected place farther inside the same post.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {cell,claim}=require('./shelter.js');
const {shareLane,bypassFile}=require('./makeRoom.js');
const modes=['pass','save','left','fresh','occupied','blocked','unreachable','manual','manualWalker',
 'busy','danger','guard','active','near','stale','working','runner','blockedBefore',
 'inner','parallel','outer','other','march','station','pending','newPost','notDelayed','open','fast'];
for(const t of [0,1])for(const mode of modes){
 const dir=t?-1:1,side=mode==='left'?-1:1;
 const u={i:4,t,x:16.4*dir,z:0,path:[],engage:-1,stance:'assault',mode:'hold'};
 const v={i:5,t,x:53*dir,z:0,path:[[53*dir,0]],engage:-1,stance:'assault',mode:'push'};
 const q={team:t,id:82,x:0,z:0,tx:9*dir,tz:0,stuck:2,tight:true,rejoining:true,speed:0};
 let m={team:t,id:65,x:.23*dir,z:-.77*side*dir,stuck:0,tight:true};
 m.post={x:m.tx=m.x,z:m.tz=m.z,ax:u.x,az:u.z,until:50,arrived:true};
 const P={segment(x,z,X,Z,r){
  assert.equal(r,.32);
  if(mode==='blocked'&&x===m.x)return false;
  if(mode==='unreachable'&&x===u.x)return false;
  if(mode==='blockedBefore'&&x===0&&X===m.x)return false;
  return Math.abs(Z)<=.95
 },route(){assert.fail('Unexpected search')}};
 if(mode==='manual')u.manualOrder=true;
 if(mode==='manualWalker')v.manualOrder=true;
 if(mode==='busy')u.jobSite=5;
 if(mode==='danger')m.threat=true;
 if(mode==='guard')u.stance='guard';
 if(mode==='active')u.engage=8;
 if(mode==='near')v.x=33*dir;
 if(mode==='working')q.work=true;
 if(mode==='runner')q.runner=true;
 if(mode==='inner')u.x=12*dir;
 if(mode==='parallel')q.x=.24*dir;
 if(mode==='outer')u.x=-16*dir;
 if(mode==='other')q.team=1-t;
 if(mode==='march')u.path=[[0,10]];
 if(mode==='station')u.mode='push';
 if(mode==='pending')u.pending=true;
 if(mode==='newPost')m.post.until=111;
 if(mode==='notDelayed')q.stuck=.75;
 if(mode==='open')q.tight=false;
 if(mode==='fast')q.tx=5*dir;
 const bucket={bins:new Map([[cell(q.x,q.z),q]]),claims:[new Map(),new Map()]};
 if(mode==='occupied')claim(bucket.claims[t],{id:999},{x:1.5*dir,z:-.90*side*dir});
 for(let i=0;i<=30;i++)bypassFile(P,v,q,100+i*.5,bucket);
 if(mode==='fresh'&&q.roomWait)q.roomWait.since=110;
 if(mode==='save')m=deserialize(serialize(m));
 const oldX=m.x,oldZ=m.z;
 shareLane(P,u,m,mode==='stale'?116:115,bucket);
 const applied=!!m.post.givingWay;
 assert.equal(applied,['pass','save','left'].includes(mode),mode);
 assert.equal(m.x,oldX);assert.equal(m.z,oldZ);
 if(applied){
  assert(Math.hypot(m.tx-u.x,m.tz-u.z)<=16);
  assert(Math.hypot(m.tx-q.x,m.tz-q.z)>=1.65);
  assert((m.tx-m.x)*dir>=1.25);
  assert(m.tz*m.z>0);
  assert(P.segment(m.x,m.z,m.tx,m.tz,.32));
  assert(P.segment(u.x,u.z,m.tx,m.tz,.32))
 }
}
console.log('Guard shoulder checks passed',modes.length*2);
