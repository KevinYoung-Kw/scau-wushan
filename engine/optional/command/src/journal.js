// SPDX-License-Identifier: MIT
import {$} from './dom.js';
import {clock,triggerText,missionText,stanceName} from './operations.js';
import {describe} from './phase.js';
import {formations15,marchWatch15} from './marchWatch15.js';
import {drawAccount15} from './account15.js';
import './journal.css';

// Drag the header, never the list. Keep close and reset reachable after resize.
// Translation is local to the HUD, including a scaled handset canvas.
function movable(panel){
 const handle=panel.querySelector('header'),reset=panel.querySelector('[data-reset]');
 let dx=0,dy=0,drag=null;
 function position(x,y){
  const a=panel.parentElement.getBoundingClientRect(),b=panel.getBoundingClientRect();
  if(!b.width||!b.height||!panel.offsetWidth)return;
  const sx=b.width/panel.offsetWidth,sy=b.height/panel.offsetHeight;
  dx=Math.round(Math.max(dx+(a.left+4-b.left)/sx,Math.min(dx+(a.right-4-b.right)/sx,x)));
  dy=Math.round(Math.max(dy+(a.top+4-b.top)/sy,Math.min(dy+(a.bottom-4-b.bottom)/sy,y)));
  panel.style.transform='translate('+dx+'px,'+dy+'px)';reset.hidden=!(dx||dy)
 }
 handle.onpointerdown=e=>{
  if(!e.isPrimary||e.button||e.target.closest('button'))return;
  const b=panel.getBoundingClientRect();
  drag={x:e.clientX,y:e.clientY,dx,dy,k:panel.offsetWidth/b.width,id:e.pointerId};
  handle.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation()
 };
 handle.onpointermove=e=>{
  if(drag&&e.pointerId===drag.id)position(drag.dx+(e.clientX-drag.x)*drag.k,drag.dy+(e.clientY-drag.y)*drag.k)
 };
 handle.onlostpointercapture=handle.onpointerup=handle.onpointercancel=()=>{drag=null};
 const restore=()=>{dx=dy=0;panel.style.transform='';reset.hidden=true};
 reset.onclick=restore;
 return {restore,clamp:()=>{if(dx||dy)position(dx,dy)}}
}

// IDs always come from our own perspective. Marker observations are not
// written into command history or retained across changes of seat or replay.
export function journal(g,{choose,wide}){
 const btn=document.createElement('button');btn.id='reports';btn.title='指挥战报 · N';btn.setAttribute('aria-label','指挥战报');
 btn.innerHTML='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 2h14v16H3zM6 6h8M6 10h8M6 14h4"/></svg><span>战报</span><b hidden></b>';
 $('cinema').before(btn);
 const wrap=document.createElement('aside');wrap.id='journal';wrap.hidden=true;wrap.setAttribute('aria-label','指挥战报');
 wrap.innerHTML='<header title="拖动标题可移动"><strong>指挥战报</strong><span></span><button type="button" data-reset title="还原战报位置" aria-label="还原战报位置" hidden>↺</button><button id="closeReports" title="关闭 · N" aria-label="关闭战报">×</button></header>'+
  '<nav aria-label="战报内容"><button data-pane="attention15">需留意 <b>0</b></button><button data-pane="postings">编制</button><button data-pane="dispatchLog">命令</button><button type="button" hidden data-pane="budget15">兵力</button></nav>'+
  '<small></small><div id="attention15"></div><div id="postings"></div><div id="dispatchLog"></div><div hidden id="budget15"></div>';
 $('hud').append(wrap);
 const badge=btn.querySelector('b'),at=wrap.querySelector('header span'),rows=$('postings'),list=$('dispatchLog');
 const urgent=$('attention15'),hint=wrap.querySelector('small'),countEl=wrap.querySelector('nav b');
 const tabs=wrap.querySelectorAll('[data-pane]'),panel=movable(wrap),watch=marchWatch15();
 let read='',next=0,key='',count=0,last='',pane='',seen=[],pending=-1,lastWidth=0,lastHeight=0;
 function indicators(n){
  const open=$('logOpen13');
  if(n===pending&&open?.dataset.watchCount===String(n))return;
  pending=n;countEl.textContent=String(n);
  const label=n?'指挥战报 · '+n+' 队需留意':'指挥战报';
  for(const el of [btn,open])if(el){
   el.dataset.watchCount=String(n);el.title=label+' · N';el.setAttribute('aria-label',label)
  }
 }
 const budget=wrap.querySelector('[data-pane="budget15"]');
 const hasBudget=()=>Number.isSafeInteger(g.s.battle?.tickets);
 function tab(name){
  const showBudget=hasBudget();
  budget.hidden=!showBudget;wrap.classList.toggle('accountOpen15',showBudget);
  pane=!showBudget&&name==='budget15'?'postings':name;key='';
  wrap.classList.toggle('compactLedger15',pane==='budget15');
  if(name!=='attention15')wrap.removeAttribute('data-condensed');
  for(const el of tabs){
   const show=el.dataset.pane===pane;
   el.setAttribute('aria-pressed',String(show));$(el.dataset.pane).hidden=!show
  }
  hint.textContent=pane==='budget15'?'兵力票只计算蓝方损失，归零即败':pane==='postings'?'在场 / 编制分队　·　点击定位':
    pane==='attention15'?'分队标记停留至少 15 秒　·　点击定位':'指挥命令与侦察上报　·　点击定位'
 }
 for(const el of tabs)el.onclick=()=>{tab(el.dataset.pane);next=0;draw()};
 const close=()=>{wrap.hidden=true;btn.classList.remove('active')};
 function toggle(to){
  if(g.lab||g.cinema||g.editing)return;
  const account=to==='budget15'&&hasBudget();
  if(!wrap.hidden&&(!account||pane==='budget15'))return close();
  wrap.hidden=false;btn.classList.add('active');next=0;
  $('details').hidden=true;$('min').textContent='+';
  tab(account?'budget15':seen.length?'attention15':g.s.commandLog?.length?'dispatchLog':'postings');draw();panel.clamp()
 }
 $('closeReports').onclick=close;btn.onclick=toggle;
 const jump=ids=>{
  const units=ids.map(i=>g.s.u[i]).filter(u=>u?.t===g.team&&!u.hidden&&!u.out);
  if(!units.length)return;
  choose(units.map(u=>u.i));
  const active=units.filter(u=>!u.dead);
  if(active.length){
   const center=k=>active.reduce((v,u)=>v+u[k],0)/active.length;
   const x=center('x'),z=center('z');
   if(g.big){g.mx=x;g.mz0=z;g.mz=Math.max(1,g.mz)}
   else wide(x,z,Math.min(196,Math.max(ids.length===1?44:86,...active.map(u=>Math.hypot(u.x-x,u.z-z)*2.1))))
  }
  close()
 };
 wrap.onclick=e=>{
  const b=e.target.closest('button[data-units]');
  if(b)jump(b.dataset.units.split(',').map(Number))
 };
 function reset(){
  close();read=last=key='';count=0;next=0;badge.hidden=true;
  watch.clear();seen=[];indicators(0);panel.restore();
  for(const area of [rows,urgent,list,$('budget15')]){area.replaceChildren();area.scrollTop=0}
 }
 function showIssues(){
  if(!seen.length&&urgent.firstChild?.tagName==='P')return;
  wrap.dataset.condensed=String(Math.min(4,seen.length));
  // Keep focus and pointer targets alive while counters advance.
  const used=new Set();
  for(const [i,a] of seen.entries()){
   const k=String(a.id);
   let row=urgent.querySelector('button[data-units="'+k+'"]');
   if(!row){
    row=document.createElement('button');row.dataset.units=k;
    row.innerHTML='<strong></strong><time></time><span></span>';
    row.firstChild.textContent=a.label
   }
   if(urgent.children[i]!==row)urgent.insertBefore(row,urgent.children[i]||null);
   row.children[1].textContent=clock(a.elapsed);
   row.lastChild.textContent=a.traffic?a.reason+' · 可在令簿试算绕行':a.reason+' · 标记移动不足 2 米';
   row.title=a.traffic?'标记持续在 '+a.span+' 米内。点此选中，再打开建制与令簿（F6），预览绕行草稿。':'';
   used.add(row)
  }
  for(const child of Array.from(urgent.children))if(!used.has(child))child.remove();
  if(!seen.length){
   const quiet=document.createElement('p');
   quiet.textContent='暂无持续停留的行进分队。驻守、集结、交战、施工和暂停中的分队不计入。';urgent.append(quiet)
  }
 }
 function displayOrders(s,team,log,stamp){
  const id=stamp+'|'+log.length;if(key===id)return;key=id;
  list.replaceChildren();
  for(const a of log){
   const b=document.createElement('button'),time=document.createElement('time'),msg=document.createElement('span');
   time.textContent=clock(a.at);msg.textContent=a.text;b.append(time,msg);
   if(a.ids?.length&&a.ids.some(i=>s.u[i]?.t===team&&!s.u[i].out))b.dataset.units=a.ids.join(',');
   else b.disabled=true;
   if(a.text.includes('侦察上报'))b.className='recon';
   list.append(b)
  }
  if(!log.length)list.textContent='暂无战报。下达任务后，命令和侦察上报会记录在这里。'
 }
 function displayUnits(s,team){
  const groups=formations15(s,team);
  while(rows.children.length>groups.length)rows.lastChild.remove();
  const unique=tags=>{const values=[...new Set(tags)];return values.length===1?values[0]:'分头行动'};
  for(const [index,{title,units}] of groups.entries()){
   const troops=units.filter(u=>!u.out),alive=troops.filter(u=>!u.dead);
   const task=unique(troops.map(u=>s.tasks?.[u.i]?missionText(s.tasks[u.i]):u.mode==='hold'?'待命':u.mode==='return'?'回撤':'机动'));
   const st=unique(troops.map(u=>stanceName[u.stance]||'警戒'));
   const plans=troops.map(u=>s.plans?.[u.i]).filter(Boolean),a=plans[0];
   const waiting=alive.filter(u=>seen.some(r=>r.id===u.i)).length;
   const alert=waiting?waiting+'队需留意':alive.some(u=>u.engage>=0)?'交战中':alive.some(u=>u.contact>=0)?'侦察接触':alive.some(u=>u.pending)?'规划中':'';
   const phase=!a?'':plans.some(t=>t.phase!==a.phase||t.id!==a.id)||plans.length<troops.length?'部分分队独立执行':a.phase===1?triggerText(a.trigger)+' → '+describe(a.second):'已进入第二阶段';
   let row=rows.children[index];
   if(!row){
    row=document.createElement('button');
    row.innerHTML='<strong></strong><span></span><b></b><em></em>';rows.append(row)
   }
   if(troops.length)row.dataset.units=troops.map(u=>u.i).join(',');
   else delete row.dataset.units;
   row.disabled=!troops.length;
   const name=alive.length?[task,st===task?'':st].filter(Boolean).join(' · '):
    !troops.length?'已退出':troops.every(u=>u.heldBack||u.entry)?'等待入场':'补员或重编中';
   const text=[title,name,
    alive.length+'/'+units.length,[alert,phase].filter(Boolean).join('　')];
   for(let j=0;j<4;j++)if(row.children[j].textContent!==text[j])row.children[j].textContent=text[j];
   row.lastChild.hidden=!text[3]
  }
 }
 function draw(){
  btn.hidden=g.lab;
  if(g.lab||g.cinema||g.editing||g.s.win>=0){
   close();if(seen.length||pending>0)indicators(0);seen=[];watch.clear();return
  }
  if(performance.now()<next)return;next=performance.now()+250;
  const {s,team}=g,log=s.commandLog||[],recent=log[0],stamp=recent?[recent.at,recent.text,recent.ids].join('/'):'';
  seen=watch.observe(s,team);indicators(seen.length);
  if(!stamp){read=last='';count=0}
  if(wrap.hidden){
   if(stamp!==last&&stamp!==read&&recent){
    const from=log.findIndex(a=>[a.at,a.text,a.ids].join('/')===last);
    count+=log.slice(0,from<0?log.length:from).filter(a=>a.text.includes('侦察上报')||a.text.includes('第二阶段')).length
   }
   last=stamp;badge.hidden=!count;badge.textContent=count>9?'9+':String(count);return
  }
  if(lastWidth!==innerWidth||lastHeight!==innerHeight){
   lastWidth=innerWidth;lastHeight=innerHeight;panel.clamp()
  }
  badge.hidden=true;count=0;last=read=stamp;
  at.textContent=(team?'红方':'蓝方')+'　T+'+clock(s.time);
  if(budget.hidden===hasBudget())tab(pane);
  if(pane==='budget15')drawAccount15($('budget15'),s,team);
  else if(pane==='attention15')showIssues();
  else if(pane==='postings')displayUnits(s,team);
  else displayOrders(s,team,log,stamp);
  if(!wrap.querySelector('[data-reset]').hidden)panel.clamp()
 }
 return {draw,toggle,close,reset,get opened(){return !wrap.hidden}}
}
