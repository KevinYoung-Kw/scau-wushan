// SPDX-License-Identifier: MIT
// A single established guard around a blind corner may take a legal
// step when a returning soldier cannot finish a short bend.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {cell,claim}=require('./shelter.js');
const {shareLane}=require('./makeRoom.js');
const cases=['pass','save','manual','pending','occupy','held','claim','job','infil','engaged',
 'march','stance','mode','safe','cover','work','runner','threat','role','motion','enemy',
 'recent','fresh','stale','clear','open','wall','outside','claimed','first','noDelay',
 'single','other','waiting','far','long','free','axis','moving'];
for(const t of [0,1])for(const sign of [1,-1])for(const test of cases){
 const dir=t?-1:1,u={i:4,t,x:11*dir,z:8*sign,path:[],engage:-1,mode:'hold',stance:'assault',claimZone:-1};
 let m={id:65,j:1,team:t,x:1.05*dir,z:0,tx:1.05*dir,tz:0,tight:true,speed:0,yieldAfter:119};
 const p={id:98,j:2,team:t,x:0,z:0,tx:2*dir,tz:0,stuck:0,tight:true,speed:.7,rejoining:true,
  roomWait:{x:.25,z:.21,since:110,last:119.75},returnPath:[[2*dir,0],[6*dir,2*sign]]};
 m.post={x:m.x,z:m.z,ax:u.x,az:u.z,until:100,arrived:true};
 if(test==='save')m=deserialize(serialize(m));
 if(test==='manual')u.manualOrder=true;
 if(test==='pending')u.pending=true;
 if(test==='occupy')u.occupying=1;
 if(test==='held')u.heldBack=true;
 if(test==='claim')u.claimZone=0;
 if(test==='job')u.jobSite=3;
 if(test==='infil')u.infil=1;
 if(test==='engaged')u.engage=2;
 if(test==='march')u.path=[[2,2]];
 if(test==='stance')u.stance='guard';
 if(test==='mode')u.mode='push';
 if(test==='safe')u.safe=true;
 if(test==='cover')m.cover={arrived:true};
 if(test==='work')p.work=true;
 if(test==='runner')p.runner=true;
 if(test==='threat')p.threat=true;
 if(test==='role')p.role=2;
 if(test==='motion')p.rejoining=false;
 if(test==='enemy')p.team=1-t;
 if(test==='recent')m.post.until=109;
 if(test==='fresh')p.roomWait.since=117;
 if(test==='stale')p.roomWait.last=118;
 if(test==='clear')m.tight=false;
 if(test==='first')m.yieldAfter=100;
 if(test==='noDelay')delete p.roomWait;
 if(test==='single')p.returnPath.length=1;
 if(test==='other')p.tight=false;
 if(test==='waiting')p.stepAside={};
 if(test==='far')m.x=1.45*dir;
 if(test==='long')p.tx=3.9*dir;
 if(test==='free')m.post.arrived=false;
 if(test==='axis')m.z=.62*sign;
 if(test==='moving')m.track=true;
 const P={segment(x,z,X,Z,r){
  assert.equal(r,.32);
  if(x===0&&X===m.x)return true;
  if(x===m.x&&X===u.x)return test==='open';
  if(x===m.x&&test==='wall'||x===u.x&&test==='outside')return false;
  return X*dir>2.55&&X*dir<=3.7&&Z*sign>=.6&&Z*sign<=1.21
 },route(){assert.fail('No routing required')}};
 const old=[m.x,m.z,p.x,p.z,p.tx,p.tz],ctx={bins:new Map([[cell(p.x,p.z),p]]),claims:[new Map(),new Map()]};
 if(test==='claimed')claim(ctx.claims[t],{id:199},{x:3.1*dir,z:.9*sign});
 shareLane(P,u,m,120,ctx);
 assert.deepEqual([m.x,m.z,p.x,p.z,p.tx,p.tz],old,test);
 const applied=!!m.post.givingWay;assert.equal(applied,test==='pass'||test==='save',test);
 if(applied){
  assert.equal(m.post.arrived,false);assert.equal(m.post.settleAt,121.65);
  assert(Math.hypot(m.tx-u.x,m.tz-u.z)<Math.hypot(m.x-u.x,m.z-u.z));
  assert(P.segment(m.x,m.z,m.tx,m.tz,.32));assert(P.segment(u.x,u.z,m.tx,m.tz,.32));
  assert(Math.hypot(m.tx-p.x,m.tz-p.z)>=1.65)
 }
}
console.log('Short bend guard regression checks passed',cases.length*4);
