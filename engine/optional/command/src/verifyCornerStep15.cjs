// SPDX-License-Identifier: MIT
// A close shoulder, obstructed wall and a post already around a corner.
// A move can be requested only toward the same unit through open ground.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {cell,claim}=require('./shelter.js');
const {shareLane}=require('./makeRoom.js');
const {advance}=require('./actorMotion.js');
const tests=['normal','save','manual','engaged','march','busy','holdback','occupying','claimed','pending','guard',
 'danger','aim','cover','runner','assigned','oldPost','newPost','retreat','earlier','stale','noFile','freshFile',
 'move','walker','other','down','task','open','parallel','forward','short','near','wallFree','blocked','link',
 'behind','visible','outward','crowded','oldRoom','noRoom','idle','safe','far','job','nearPost'];
for(const t of [0,1])for(const side of [-1,1])for(const mode of tests){
 const dir=t?-1:1;
 let u={i:4,t,x:.31*dir,z:-7*side*dir,path:[],claimZone:-1,engage:-1,stance:'assault',mode:'hold'};
 let q={team:t,id:82,x:0,z:0,tx:10*dir,tz:0,stuck:9,tight:true,rejoining:true,speed:0,
  roomWait:{x:0,z:0,since:99,last:114.65},fileWait:{x:0,z:0,since:99,last:114.95}};
 let m={team:t,id:65,x:.31*dir,z:-.74*side*dir,stuck:0,tight:true,speed:0};
 m.post={x:m.tx=m.x,z:m.tz=m.z,ax:u.x,az:u.z,until:50,arrived:true};
 if(mode==='manual')u.manualOrder=true;
 if(mode==='engaged')u.engage=1;
 if(mode==='march')u.path=[[0,10]];
 if(mode==='busy')u.jobSite=1;
 if(mode==='holdback')u.heldBack=true;
 if(mode==='occupying')u.occupying=true;
 if(mode==='claimed')u.claimZone=0;
 if(mode==='pending')u.pending=true;
 if(mode==='guard')u.stance='guard';
 if(mode==='danger')q.threat=true;
 if(mode==='aim')m.aiming=true;
 if(mode==='cover')q.cover={};
 if(mode==='runner')q.runner=true;
 if(mode==='assigned')m.work=true;
 if(mode==='oldPost')m.post.until=0;
 if(mode==='newPost')m.post.until=103;
 if(mode==='retreat')q.rejoining=false;
 if(mode==='earlier')q.roomWait.since=101;
 if(mode==='stale')q.fileWait.last=114.6;
 if(mode==='noFile')delete q.fileWait;
 if(mode==='freshFile')q.fileWait.since=101;
 if(mode==='move')m.speed=.8;
 if(mode==='walker')q.speed=.8;
 if(mode==='other')q.team=1-t;
 if(mode==='down')q.crawling=true;
 if(mode==='task')q.work=true;
 if(mode==='open')q.tight=false;
 if(mode==='parallel')m.x=0;
 if(mode==='short')q.tx=6*dir;
 if(mode==='near')m.z=-.44*side*dir;
 if(mode==='outward')u.z*=-1;
 if(mode==='behind')m.x*=-1;
 if(mode==='oldRoom')q.roomWait.last=113;
 if(mode==='noRoom')delete q.roomWait;
 if(mode==='idle')q.stuck=.1;
 if(mode==='safe')u.safe=true;
 if(mode==='far')u.z=-14.9*side*dir;
 if(mode==='job')q.help=true;
 if(mode==='nearPost')m.post.arrived=false;
 if(mode==='save')({m,q,u}=deserialize(serialize({m,q,u})));
 const P={segment(x,z,X,Z,r){
  assert.equal(r,.32);
  if(z===u.z)return mode==='visible';
  if(z===m.z)return mode!=='blocked';
  if(z===0&&Z===m.z)return mode!=='link';
  if(z===0&&Z===0)return mode!=='forward';
  return mode==='wallFree'||Z*dir*side<=0
 },route(){assert.fail('Unexpected path lookup')}};
 const ctx={bins:new Map([[cell(q.x,q.z),q]]),claims:[new Map(),new Map()]};
 if(mode==='crowded')claim(ctx.claims[t],{id:999},{x:.31*dir,z:-1.9*side*dir});
 const oldX=m.x,oldZ=m.z;
 shareLane(P,u,m,115,ctx);
 const applied=!!m.post.givingWay;
 assert.equal(applied,['normal','save','oldPost'].includes(mode),mode);
 assert.equal(m.x,oldX);assert.equal(m.z,oldZ);
 assert.equal(q.x,0);assert.equal(q.z,0);
 if(applied){
  assert.equal(m.post.arrived,false);
  assert(Math.hypot(m.tx-u.x,m.tz-u.z)<Math.hypot(oldX-u.x,oldZ-u.z));
  assert(Math.hypot(m.tx-oldX,m.tz-oldZ)<1.5);
  assert(Math.hypot(m.tx-q.x,m.tz-q.z)>=1.65);
  assert(m.tz*m.z>0);
  assert(P.segment(m.x,m.z,m.tx,m.tz,.32));
  assert.equal(m.yieldAfter,123);assert.equal(m.post.settleAt,116.25)
 }
}
console.log('Corner shoulder checks passed',tests.length*4);

for(const which of ['manualStop','early','arrive','saved','ordinary','held','engaged','work','wounded','help','cover','avoid','far','close']){
 const ctx=new Map(),u={i:4,t:0,x:0,z:0,v:0,path:[],heading:0,stance:'assault',mode:'hold',engage:-1};
 let m={team:0,id:65,x:0,z:0,tx:0,tz:1.2,speed:0,vx:0,vz:0,hp:10,tight:true,stamina:1,energy:1,pose:0,lookUntil:0,yaw:0,stuck:0,interval:3,cluster:1};
 m.post={x:0,z:1.2,ax:0,az:0,arrived:false,until:109,givingWay:true,settleAt:101.25};
 if(which==='ordinary')delete m.post.settleAt;
 if(which==='saved')m=deserialize(serialize(m));
 if(which==='manualStop'){u.manualOrder=true;m.post=null}
 if(which==='held')m.aiming=true;
 if(which==='engaged'){m.aiming=true;u.engage=4}
 if(which==='work')m.work=true;
 if(which==='help')m.help=true;
 if(which==='wounded')m.runner=true;
 if(which==='cover')m.cover={arrived:true};
 if(which==='avoid')m.avoid=true;
 if(which==='close')ctx.set(cell(0,.72),{x:0,z:.72,id:180,vx:0,vz:0,team:0,interval:3,cluster:1});
 const P={segment(){return true},height(){return 0},hit(){return null}};
 advance(P,u,m,which==='early'?101.20:101.25,.05,ctx,[],[],2.1,1,0,which==='far'?400:0);
 assert.equal(!!m.post?.arrived,['arrive','saved'].includes(which),which);
 assert(Math.hypot(m.x,m.z)<.12,which);
 if(m.post?.arrived){assert.equal(m.x,m.tx);assert.equal(m.z,m.tz);assert.equal(m.post.x,m.x);assert.equal(m.post.z,m.z)}
}
console.log('Guard step and arrival checks passed',14);
