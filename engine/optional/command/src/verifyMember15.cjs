// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {memberNotes15,unitContext15}=require('./memberNotes15.js');
const notes=memberNotes15(),u={i:9,t:0,cap:14},m={x:0,z:0,j:4,action:'站姿观察'};
let n=0;
function read(time,x=0,action=m.action,unit=u,t=0){
 notes.sample(unit,[null,null,null,null,{...m,action,x}],t,time);return notes.read(4)
}
function is(v,expected){
 if(expected instanceof RegExp)assert.match(v,expected);else assert.equal(v,expected);
 n++
}
is(read(1),'站姿观察 · 刚观察到');
is(read(1),'站姿观察 · 刚观察到');
is(read(1.4,.49),'站姿观察 · 已观察 0.4 秒');
is(read(2.4,.4),/未见明显位移/);
is(read(2.9,.5),/刚移位/);
is(read(3.2,.75),/上次移位 0.3 秒前/);
is(read(3.2,.75),/上次移位 0.3 秒前/);
is(read(3.2,1),'站姿观察 · 刚观察到');
is(read(3.3,1,'站姿射击'),'站姿射击 · 刚观察到 · 上次动作 站姿观察');
is(read(4,1,'站姿射击'),/已观察 0.7 秒/);
is(read(4.1,1,'接入',{...u,i:4}),'接入 · 刚观察到');
is(read(1,1,'接入',{...u,i:4}),'接入 · 刚观察到');
is(read(3,1,'接入',{...u,i:4}),'接入 · 刚观察到');
for(const bad of [{hidden:true},{dead:3},{out:true},{t:1}]){
 read(1.2);
 is(read(1.4,1,'站姿观察',{...u,...bad}),'');
 is(read(1.5),'站姿观察 · 刚观察到')
}
notes.sample(u,[null,null,null,null,null],0,1.6);is(notes.read(4),'');
is(read(1.7),'站姿观察 · 刚观察到');
notes.sample(u,[null,null,null,null,{...m,j:5}],0,1.8);is(notes.read(4),'');
is(read(3,Infinity),'');
is(read(NaN),'');
is(read(4),'站姿观察 · 刚观察到');notes.clear();is(notes.read(4),'');
for(const [input,expected] of [
 [{},''],[{paused15:true},'本队余程暂停'],[{routeFailed:true},'本队路线受阻'],
 [{routeFailed:true,replanning:true},'本队正在重选路线'],[{pending:true},'本队正在选路'],
 [{paceHold:'queue',v:2},'本队跟队缓行'],[{paceHold:'queue',v:0},'本队等待前队通过'],
 [{paceHold:'bypass'},'本队绕行'],[{paceHold:'contact'},'本队接敌停步'],
 [{wait:.4,path:[[0,1]],v:0,engage:-1},'本队等待通路'],[{wait:.4,path:[[0,1]],v:0,engage:2},''],
 [{safe:true},'本队禁止射击'],[{regroup:true},'本队集结中']
])is(unitContext15(input),expected);
{
 const {roster}=require('./directorData.js'),{packFoot}=require('./members.js');
 const {AT_QUEUE,MAKING_ROOM}=require('./marchSignals15.js'),{candidates}=require('./observer15.js');
 const member={j:0,x:11,z:2,tx:11,tz:2,hp:5,speed:0,yaw:1,stamina:.7,waitPlace:{x:11,z:2,at:1}};
 const a={i:0,t:0,slot:0,k:2,cap:15,v:0,engage:-1,flowing:true,stagingAt:1,men:[member],maxHp:75};
 const get=()=>{a.foot=packFoot(a,4);return roster(a,{pace:'realism'},0)[0]};
 const pose=get();
 is(pose.action,'等候通行');is(pose.flags&AT_QUEUE,AT_QUEUE);
 is(packFoot(a,4,false)[6]&(AT_QUEUE|MAKING_ROOM),0);
 a.stagingAt=2;is(get().flags&AT_QUEUE,0);
 a.stagingAt=1;member.speed=1;is(get().action,'分散等候');
 member.work=true;is(get().action,'施工');member.work=false;
 member.speed=0;member.tx=12;is(get().flags&AT_QUEUE,0);
 member.rejoining=true;member.stepAside={x:12,z:2,until:5};
 is(get().action,'绕行归队');is(get().flags&MAKING_ROOM,MAKING_ROOM);
 is(packFoot(a,4,false)[6]&(AT_QUEUE|MAKING_ROOM),0);
 member.stepAside.until=3;is(get().action,'归队');is(get().stamina,pose.stamina);
 member.rejoining=false;member.tx=11;get();
 const b={...a,i:1,slot:1,foot:a.foot.slice()};b.foot[6]=0;b.foot[4]=9;
 is(candidates({u:[a,b]},0)[0].i,1);
 is(candidates({u:[a,b]},0,[],'man',{i:0,j:0})[0].i,0)
}
{
 const {roster}=require('./directorData.js'),{packFoot}=require('./members.js');
 const {AT_WATCH}=require('./marchSignals15.js'),{candidates}=require('./observer15.js');
 const member={j:0,x:0,z:1,tx:0,tz:1,hp:10,speed:0,yaw:1,stamina:0,pose:1,post:{arrived:true,x:0,z:1}};
 const u={i:0,t:1,slot:0,cap:1,leader:0,k:2,maxHp:10,men:[member],v:0,engage:-1};
 const get=(edit={})=>{
  u.men=[{...member,...edit}];u.foot=packFoot(u,14);
  is(Math.fround(u.foot[6]),u.foot[6]);
  is(packFoot(u,14,false)[6]&AT_WATCH,0);
  return roster(u,{pace:'realism'},1)[0]
 };
 for(const edit of [{post:null},{post:{x:0,z:1}},{z:1.51},{tx:.01},{track:true},{rejoining:true},
  {speed:.3},{flash:14.1},{work:true},{runner:true},{aiming:true},{crawling:true},{avoid:{}}]){
  is(get(edit).flags&AT_WATCH,0)
 }
 const r=get();is(r.action,'蹲姿警戒');is(r.stamina,0);is(r.leader,true);
 const active={...u,i:1,slot:1,foot:u.foot.slice()};active.foot[6]=1;
 const s={u:[u,active]};is(candidates(s,1)[0].i,1);
 is(candidates(s,1,[],'man',{i:0,j:0})[0].label,'定点警戒')
}
console.log(n,'assertions OK');
