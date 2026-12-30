// SPDX-License-Identifier: MIT
import {$} from './dom.js';
import {reviewTime} from './review15.js';
import {measure} from './organization.js';
import {chronicle} from './chronicle15.js';
import {tracesAt} from './fieldMemory.js';
import {branchLine} from './forkReview15.js';
import {seekCut} from './seek15.js';
import './timeDesk15.css';

const ticks=s=>Math.round(s.time*20);
const clock=at=>reviewTime(at/20);
function label(m){
 const info={branch:'接管处',contact:'步兵开火',entry:'开局切入',gate:'转区',pin:'我的标记',auto:'自动记录',loaded:'读档起点',start:'部署前'};
 return (m.stage>=0?'第'+(m.stage+1)+'区 · ':'')+info[m.kind]+(m.adopted?' · 已接管':'')
}
function summary(m){
 const {s,team}=m.world,n=measure(s.u.filter(u=>u.t===team)).men;
 return n+' 人在场'+(s.battle?'　蓝方余票 '+Math.max(0,Math.ceil(s.battle.tickets)):'')
}

// Never hand a mutable snapshot to resumeCheckpoint. Objects in the archive
// also back the recovery path, and the player can return to the same cut.
export function timeDesk(g,{modal,close,toast,getRecord,getUI,getWorld,getTrack,adopt,restore,unwind,seeker,allowed}){
 let book=chronicle(),origin=null,loading=null,seq=0,restorePoint=null;
 const bar=document.createElement('aside');
 bar.id='viewing15';bar.hidden=true;
 bar.innerHTML='<b>战役回看</b><time></time><button id="play15">播放</button><button id="cut15">在此接管</button><button id="home15">返回原局</button>';
 $('game').append(bar);
 const launcher=$('branch15');
 if(launcher)launcher.onclick=open;
 $('play15').onclick=()=>{g.paused=!g.paused;update()};
 $('cut15').onclick=()=>{if(origin&&g.s.win<0){adopt(false);bar.hidden=true}};
 $('home15').onclick=returnHome;
 function update(){
  if(launcher)launcher.hidden=!allowed()||!!origin;
  if(bar.hidden)return;
  const t=reviewTime(g.s.time),time=bar.querySelector('time'),text=g.paused?'播放':'暂停';
  if(t!==time.textContent)time.textContent=t;
  if($('play15').textContent!==text)$('play15').textContent=text
 }
 function reset(){
  seq++;loading?.abort();loading=null;book.reset();origin=restorePoint=null;
  bar.hidden=true;update()
 }
 function remember(world,ui,kind){
  if(origin||g.lab||g.room)return;
  return book.remember(world,getRecord(),ui||getUI(),kind)
 }
 function returnHome(){
  if(!origin)return;
  const saved=origin;origin=null;bar.hidden=true;unwind(saved)
 }
 // A branch owns a new journal but can borrow all immutable earlier cuts.
 // Keep one undo of the old course (including its end report).
 function take(at,index){
  const source=origin;
  if(!source)return;
  restorePoint={book,source,at:at/20};
  const next=chronicle();
  for(const m of book.all()){
   if(m.kind==='branch'||m.at>at||m.at===at&&m.count>index)continue;
   next.remember(m.world,{config:source.rec.config,orders:{length:m.count}},m.ui,['pin','contact','entry'].includes(m.kind)?m.kind:'auto')
  }
  book=next;origin=null;bar.hidden=true;
  return source
 }
 function undo(){
  if(!restorePoint||!allowed())return;
  const {book:original,source}=restorePoint;
  book=original;restorePoint=null;
  unwind(source,true)
 }
 function finish(){
  if(!origin)return false;
  // Replaying a victory never credits a chapter twice.
  returnHome();
  toast('已回看至终局 · 已返回原局',2900);
  return true
 }
 async function savePin(){
  const id=seq;
  try{
   $('pin15').disabled=true;
   const world=await getWorld();
   if(id!==seq||!allowed()||world.s.win>=0)return;
   remember(world,getUI(),'pin');
   open('已标记 '+reviewTime(world.s.time)+' · 本局保留最近 3 个标记')
  }catch(e){if(id===seq)open('无法标记，原局已保留')}
 }
 function open(note=''){
  if(!allowed()||origin||loading||g.overview||g.editing||g.drag||g.tutorial)return;
  const cuts=book.visible().reverse();
  const now=ticks(g.s),min=book.all()[0]?.at??0;
  const items=cuts.map(m=>'<li><time>'+clock(m.at)+'</time><div><b>'+label(m)+'</b><small>'+summary(m)+'</small></div>'+
   '<button type="button" data-cut="'+m.id+'">查看</button><button type="button" data-resume="'+m.id+'">接管</button></li>').join('');
  modal('desk15','<article class="archive15"><header><div><small>单人推演　 /　指挥记录</small><h2>战役时间线</h2></div><button id="back">返回战场</button></header>'+
   '<p>回看只读。接管时保留当时的部队和命令，之后的指令需重下。可撤回一次。标记保留到换局为止。</p>'+
   '<div class="range15"><output>'+clock(now)+'</output><input aria-label="战役时间" type="range" min="'+min+'" max="'+now+'" step="1" value="'+now+'"><button id="jump15" class="primary">回看此刻</button></div>'+
   '<div class="row15"><button id="pin15">＋ 标记现在</button>'+(restorePoint?'<button id="undo15">撤回接管，回到原局</button>':'')+'<span role="status"></span></div>'+
   '<div class="row15"><button id="deskFly15">全校一镜</button><button id="deskDirector15">战地导演　Shift + J</button><small>仅跟随本方单位</small></div>'+
   '<ol>'+items+'</ol><small>只显示我方视野 · 跨时间回看由本机按原命令重新推演</small></article>');
  const panel=$('modal').querySelector('.archive15'),range=panel.querySelector('input');
  panel.querySelector('[role=status]').textContent=typeof note==='string'&&note?note:restorePoint?'分支中 · 只可手动存档，保留原局自动档':'';
  if(restorePoint)$('pin15').title='标记只在本局有效。需保存分支，请用菜单中的手动存档。';
  $('back').onclick=close;
  range.oninput=()=>{panel.querySelector('output').textContent=clock(+range.value)};
  $('pin15').onclick=savePin;
  $('deskFly15').onclick=()=>{close();g.startShot15('fly')};
  $('deskDirector15').onclick=()=>{close();g.startShot15('auto')};
  $('jump15').onclick=()=>locate(+range.value);
  if($('undo15'))$('undo15').onclick=undo;
  panel.onclick=e=>{
   const data=e.target.closest('button')?.dataset;
   if(!data)return;
   const m=book.find(Number(data.cut||data.resume));
   if(m)locate(m.at,m,data.resume!=null)
  }
 }
 async function locate(at,mark,takeOver=false,zone,autoPlay=false){
  if(!allowed()||loading||origin||!Number.isSafeInteger(at)||at<0||at>ticks(g.s))return;
  if(at<first()){toast('当前记录从 '+clock(first())+' 读档开始，无法还原更早的现场',4100);return}
  const ac=loading=new AbortController(),id=++seq,rec=getRecord();
  const end=g.s.win>=0,previous=getUI(),journal=getTrack(),cut=mark||book.before(at);
  const resultPanel=end?$('modal').firstElementChild:null;
  let cancel=false;
  modal('seek15','<div class="archive15"><small>指挥记录　/　我方视野</small><h2>正在还原 '+clock(at)+'</h2><progress max="1" value="0"></progress><p role="status">核对指令与战场状态…</p><button id="back">取消回看</button></div>');
  const progress=$('modal').querySelector('progress'),msg=$('modal').querySelector('[role=status]');
  $('back').onclick=()=>{cancel=true;ac.abort()};
  try{
   const current=end?null:await getWorld();
   if(cancel||seq!==id)throw Error('已取消回看');
   const source={end,rec,world:current,ui:previous,state:g.s,resultPanel,track:current?.review15||journal};
   let world,index;
   if(mark||at===cut?.at&&takeOver){
    world=structuredClone(cut.world);index=cut.count
   }else{
    const result=await seekCut({...seeker(),world:cut?.world,config:rec.config,
     orders:rec.orders,count:cut?.count||0,until:at,signal:ac.signal,progress:pos=>{
      if(cancel||seq!==id)return;
      const begin=cut?.at||0;
      progress.value=(pos-begin)/Math.max(1,at-begin);
      msg.textContent='核对原始命令　'+clock(pos)+' → '+clock(at)
     }});
    world=result.world;index=result.index
   }
   if(cancel||seq!==id)throw Error('已取消回看');
   origin=source;
   const ui=cut?.ui?{...cut.ui}:null;
   // Never take impacts from a later time along for a rewind.
   if(ui&&cut.at<at)ui.traces15=tracesAt(world.team,world.s.time,[...book.all().map(m=>m.ui?.traces15),previous.traces15]);
   restore({world,index,ui,zone,autoPlay});
   if(takeOver){adopt(true);return}
   bar.hidden=false;update()
  }catch(e){
   if(id===seq){
    if(origin)returnHome();
    else if(end)unwind({end:true,rec,state:g.s,ui:previous,resultPanel,track:journal});
    else close();
    if(!cancel)toast('回看未完成 · '+e.message,4600)
   }
  }finally{if(id===seq)loading=null}
 }
 function click(event){
  const data=event.target.closest('[data-review-at],[data-review-retry],[data-review-undo]')?.dataset;
  if(!data||!allowed())return;
  if(data.reviewUndo!=null)return undo();
  if(data.reviewRetry!=null){
   const mark=book.gate(Number(data.reviewRetry));
   if(mark)locate(mark.at,mark,true)
  }else{
   const at=Math.round(Number(data.reviewAt)*20);
   // Capture the lead-in to an event that already ended the game.
   locate(Math.min(at,Math.max(0,ticks(g.s)-1)),null,false,Number(data.reviewZone))
  }
 }
 function first(){return book.all()[0]?.at??0}
 return {remember,reset,open,locate,take,update,finish,click,returnHome,first,
  branch:()=>branchLine(restorePoint,getTrack(),g.team),
  get canUndo(){return !!restorePoint},get atHome(){return !origin},get reviewed(){return book.phases},
  dispose(){reset();bar.remove()}}
}
