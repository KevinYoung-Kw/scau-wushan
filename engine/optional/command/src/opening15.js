// SPDX-License-Identifier: MIT
import {seekCut} from './seek15.js';
import {makeRecord} from './chronicle15.js';
import {reviewTime} from './review15.js';
import {subjectAt} from './observer15.js';

// This is an alternate single-player *start*. It advances a disposable
// clone, with exactly the same operation as pressing 协同开战 at tick 0.
// No saved state, imported orders or extra tickets are supplied by the URL.
export async function firstSkirmish15(options,start,source,progress,signal,takeover){
 if(start?.s?.time!==0||!start.s.battle||start.s.win!==-1||
    ![0,1].includes(start.team)||source.config.team!==start.team||
    start.auto||source.orders.some(m=>m.at!==0||m.t!==start.team||!m.pump))
  throw Error('请从新的单人攻防简报切入');
 const rec=makeRecord(source.config);
 rec.orders=structuredClone(source.orders);
 const count=rec.orders.length;
 rec.orders.push({at:0,t:start.team,auto:true});
 const result=await seekCut({...options,config:rec.config,world:start,
  orders:rec.orders,count,until:300*20,opening15:true,progress,signal,takeover});
 const {world,shot,index,handed}=result;
 if(!world?.auto||world.team!==start.team||world.s.win!==-1||index!==count+1||
    !(world.s.time>0&&world.s.time<=300)||!shot&&!handed&&world.s.time!==300||handed&&!takeover?.aborted)
  throw Error('未得到可接管的进度');
 // Resolve the camera against the published poses only. Never track an
 // opposing unit or assume that original roster indices survived attrition.
 const v=shot&&options.B.perspective(world.s,start.team);
 const man=v&&subjectAt(v,start.team,shot.i,shot.j);
 if(shot&&!(man?.flags&1))throw Error('无法确认我方开火队员');
 const ui=man?{big:false,selected:[man.i],group:v.u[man.i].group,watchMan:{i:man.i,j:man.j,quick:true},
  camera:{x:man.x,z:man.z,d:9.35,angle:man.yaw+.61,tilt:.214,follow:man.i}}:{big:true};
 return {world,rec,ui,handed:!!handed}
}

export function entryProgress15(panel,cancel,take){
 panel.innerHTML='<div id="brief13"><small>单人分区攻防　/　切入交火</small>'+
  '<h2>全军协同推演</h2><p>正在从开局推演。己方步兵一开火，镜头就会跟到这名队员。如果 5 分钟内还没开火，将在态势图暂停。</p>'+
  '<div class="entering15"><progress max="6000" value="0" aria-label="已推演时间"></progress><output aria-live="off">00:00 / 05:00</output></div>'+
  '<div class="cutCount15">'+['我方在场','我方损失','蓝方票数'].map(t=>'<div><b>—</b><small>'+t+'</small></div>').join('')+'</div>'+
  '<p>现在接手可在当前时刻暂停改令。返回简报会舍弃本次推演。</p>'+
  '<footer><button id="back">取消并返回简报</button><button id="takeNow15" class="primary" disabled>现在接手</button></footer></div>';
 const bar=panel.querySelector('progress'),label=panel.querySelector('output');
 panel.querySelector('#back').onclick=cancel;
 const now=panel.querySelector('#takeNow15'),values=panel.querySelectorAll('.cutCount15 b');
 let requested=false;
 now.onclick=()=>{requested=true;now.disabled=true;now.textContent='接手中';take()};
 return (tick,brief)=>{
  if(brief){
   const {field,losses,tickets}=brief;
   [field,losses,tickets].forEach((value,i)=>{if(values[i].textContent!==String(value))values[i].textContent=value});
   if(!requested)now.disabled=false
  }
  bar.value=tick;
  const value=reviewTime(Math.floor(tick/20)).slice(0,5)+' / 05:00';
  if(label.value!==value)label.value=value
 }
}
