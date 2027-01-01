// SPDX-License-Identifier: MIT
// A bridge with a wide approach and a fence separating parallel streets.
const assert=require('node:assert/strict');
const {destination,relieve}=require('./sectorSpace.js');
function pick(t,manual=false,blocked=false,neighbors=[],autoSector=true){
 const z={x:510,z:480,i:7},side=t?1:-1;
 const u={i:0,k:2,t,x:z.x+side*220,z:540,men:[],path:[],people:15,cap:15,manualOrder:manual};
 const a={duty:'接替',zone:7,forZone:7,seat:22,autoSector};
 const s={time:1,rules:{pace:'realism',radius:32},battle:{phase:3},tasks:[a],u:[u],zones:[]};
 s.zones[z.i]=z;
 for(const [x,y] of neighbors){
  const i=s.u.length;
  s.u.push({i,t,k:2,x,z:y,path:[],men:Array.from({length:12},()=>({hp:1,x,z:y}))});
  s.tasks.push({post:{x,z:y}})
 }
 const P={clear:()=>!blocked,connected:()=>true,height:()=>0,hit:()=>null,
  segment:(x,y,X,Y)=>{
   if(Math.abs(x-z.x)<100)return Math.abs(y-Y)<1;
   if((y-523)*(Y-523)<0)return false;
   return true
  }};
 const goal=destination(P,s,u,a,z,.4);
 return {goal,direct:goal&&P.segment(u.x,u.z,...goal,.4),side,z}
}
for(const t of [0,1]){
 const {goal,direct,side,z}=pick(t);
 assert(direct,'nearby support should not cross the fence for a post');
 assert((goal[0]-z.x)*side>90);
 assert.deepEqual(pick(t).goal,goal,'the chosen post is deterministic');
 const other=pick(t,false,false,[goal]);
 assert(other.direct);
 assert(Math.hypot(other.goal[0]-goal[0],other.goal[1]-goal[1])>12);
 assert.equal(pick(t,false,true).goal,null,'no post on blocked ground');
 const manual=pick(t,true);
 assert.deepEqual(manual.goal,pick(t,false,false,[],false).goal,'leave explicit assignments untouched')
}
console.log('PASS automatic bridge staging, post spacing and blocked banks');

// A reserve on an active crossing is a poor candidate for an immediate
// swap. A sustained stop or an ordinary open road still allows relief.
function exchange(width,age,x){
 const z={x:0,z:0,i:7,team:1},count=width<6?4:6;
 const s={time:100,battle:{phase:3,approaches:[],moveAt:[200,200]},
  rules:{pace:'realism',radius:32},zones:[],u:[],tasks:[]};
 s.battle.approaches[7]=width;s.zones[7]=z;
 for(let i=0;i<=count;i++){
  const next=i===count,X=next?x:i?15:x+125;
  s.u.push({i,t:0,k:2,x:X,z:0,path:next?[[x-12,0]]:[],engage:-1,contact:-1,people:15,cap:15,
   stance:'assault',flowing:next,claimZone:7,occupying:i&&!next?4:0});
  s.tasks.push({zone:7,forZone:7,sector:1,life:0,autoSector:true,seat:i,duty:next?'侧翼':'入点',
   progressAt:next?s.time-age:s.time,lastDistance:X})
 }
 const changed=[];
 relieve(s,0,(_,u)=>changed.push(u.i));
 return changed
}
assert.deepEqual(exchange(2,8,100),[]);
assert.deepEqual(exchange(2,36,100),[0,4]);
assert.deepEqual(exchange(2,8,370),[0,4]);
assert.deepEqual(exchange(7,8,100),[0,6]);
console.log('PASS in-progress handoff, prolonged hold, distant approach and open lane');

// A reserve may move only after an old settled post has failed to give
// way locally. Existing posts, seat and duty survive all rejection paths.
function pullOff(mode){
 const z={x:510,z:480,i:7,team:1};
 const s={time:100,battle:{phase:3,approaches:[],moveAt:[200,200]},
  rules:{pace:'realism',radius:32},zones:[],u:[],tasks:[]};
 s.battle.approaches[7]=2;s.zones[7]=z;
 const m={x:299,z:540,hp:1,post:{arrived:true,until:60},yieldAfter:101};
 for(let i=0;i<=16;i++){
  const spare=i===16,x=spare?290:510,y=spare?540:480;
  s.u.push({i,t:0,k:2,x,z:y,path:[],engage:-1,contact:-1,people:15,cap:15,
   mode:'hold',stance:'assault',claimZone:7,occupying:i<4?4:0,men:spare?[m]:[]});
  s.tasks.push({zone:7,forZone:7,sector:1,life:0,autoSector:true,seat:i,since:1,
   post:{zone:7,x,z:y},duty:i<4?'入点':i<10?'侧翼':spare?'接替':'支援'})
 }
 const u=s.u[16],a=s.tasks[16],original=a.post;
 if(mode==='manual')u.manualOrder=true;
 if(mode==='posted')m.yieldAfter=90;
 if(mode==='new')m.post.until=104;
 if(mode==='claim')u.occupying=1;
 if(mode==='contact')u.engage=2;
 if(mode==='fixed')a.autoSector=false;
 if(mode==='pending')u.pending=true;
 if(mode==='cover')m.cover={};
 const P={clear:()=>mode!=='sealed',connected:()=>true,height:()=>0,hit:()=>null,
  segment:(x,y,X,Y)=>Math.abs(x-z.x)<100||x===m.x&&mode!=='wide'?Math.abs(y-Y)<1:true};
 const moved=[];
 relieve(s,0,(_,v)=>moved.push(v.i),P);
 assert.equal(a.seat,16);assert.equal(a.duty,'接替');
 if(mode==='open'){
  assert.deepEqual(moved,[16]);
  assert.notEqual(a.post,original);
  assert(P.segment(u.x,u.z,a.post.x,a.post.z,.4));
  assert(Math.hypot(a.post.x-u.x,a.post.z-u.z)<=58);
  s.time=103;m.yieldAfter=104;
  relieve(s,0,()=>assert.fail('repeated move after a single review'),P)
 }else{assert.deepEqual(moved,[]);assert.equal(a.post,original)}
}
for(const mode of ['open','claim','manual','new','posted','contact','fixed','pending','cover','wide','sealed'])pullOff(mode);
console.log('PASS settled reserve restores a narrow exit, cooldown and order protection');
