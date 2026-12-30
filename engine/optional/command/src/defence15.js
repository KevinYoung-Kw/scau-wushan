// SPDX-License-Identifier: MIT
import {frontIds,focusSector} from './breakthrough.js';

// Read the defender's own seat only. A crew can be smaller than a squad.
// Never infer a block from a mixed, incomplete or still-releasing roster.
function ownLedger(s,team){
 const b=s?.battle,l=b?.ledger;
 if(team===1&&s?.win===-1&&s.rules?.operation==='siege'&&
  (s.rules.pace==='realism'||s.rules.pace==='quick')&&l&&!l.admissionPending&&
  Number.isInteger(l.admission)&&l.admission>=0&&l.arrived===b.arrived&&
  l.limit===b.defence?.at(-1)&&l.arrived+l.admission===b.defence?.[b.phase]&&
  Number.isInteger(l.due)&&l.due>=0)return l
}

export function admissionShortfall(s,team){
 const l=ownLedger(s,team);
 if(!l?.admission||!l.due||!s.battle.waiting||!Array.isArray(s.u))return;
 let min=Infinity,count=0;
 for(const u of s.u){
  if(u?.t!==team||u.out||!(u.dead>0))continue;
  if(u.hidden||!Number.isInteger(u.cap)||u.cap<=l.admission)return;
  count++;min=Math.min(min,u.cap)
 }
 if(count&&count===s.battle.waiting)return {left:l.admission,min}
}

export function defenceGap(s,team){
 const l=ownLedger(s,team);
 if(!l||l.field!==0)return;
 const b=s.battle,p=b.phase,next=b.defence[p+1];
 if(!(next>l.arrived)||!frontIds(p+1).length||s.rules.pace==='quick'&&!(b.waiting>0))return;
 const short=admissionShortfall(s,team);
 if(l.admission&&!short)return;
 return {phase:p,due:l.due,slots:next-l.arrived,line:frontIds(p+1).map(i=>'ABCDEFGHI'[i]).join('/'),
  ...(short?{short}:{})}
}

export function defenceReminder(g,api,log,reviewing){
 const button=log.ownerDocument.createElement('button');
 button.type='button';button.id='defence15';button.hidden=true;
 button.innerHTML='<span></span><small></small><b></b>';
 log.insertBefore(button,log.querySelector('#front13Hint'));
 let wait,origin,action,last;
 function hide(){action=null;if(!button.hidden)button.hidden=true}
 function reset(){wait=origin=null;hide()}
 function show(key,label,short,verb,tip){
  action=key;if(button.hidden)button.hidden=false;
  const text=label+'。'+tip+'。'+verb+'，仅切换视角';
  if(button.title===text)return;
  button.title=text;button.setAttribute('aria-label',text);
  [label,short,verb].forEach((v,i)=>button.children[i].textContent=v)
 }
 function update(){
  const s=g.s,b=s?.battle,l=b?.ledger;
  if(g.team!==1||!l||s.win!==-1||g.planning||g.lab||reviewing()||
   s.rules.operation!=='siege'||g.room&&g.room.phase!=='running')return reset();
  if(s.time<last)reset();
  last=s.time;
  if(g.cinema||g.observer15||g.mode||g.air>=0||g.editing||g.drag)return hide();
  const gap=defenceGap(s,g.team);
  if(gap){
   if(wait?.phase!==gap.phase){reset();wait=gap}
   const verb=origin?'返回原位':'预览 '+gap.line;
   const a=gap.short;
   return show('wait'+gap.phase+verb,
    a?'在场 0 · 本区余 '+a.left+' 人名额 · 最小待进分队需 '+a.min+' 人':'本区地面名额用完 · 在场 0 · 共待进 '+gap.due+' 人',
    a?'余'+a.left+' · 需'+a.min+'人':'额满 · 待进'+gap.due,verb,
    s.rules.pace==='quick'?'下区开放后可用 '+gap.slots+' 人名额':'下区分批增加 '+(b.defence[gap.phase+1]-b.defence[gap.phase])+' 个名额')
  }
  if(!wait||b.phase!==wait.phase+1||s.rules.pace==='quick'&&!origin)return reset();
  // Opening the line and actually seeing the first arrivals are distinct.
  if(l.field===0){
   if(origin&&wait.at==null)return show('back','新区已开放 · 正在等待入场','等待入场','返回原位','梯队分批进场');
   return hide()
  }
  wait.at??=s.time;
  if(s.time-wait.at>=25)return reset();
  show('front','防守梯队已进场','已进场','定位前线','当前防线 '+wait.line)
 }
 button.onkeydown=e=>{if(e.key===' '||e.key==='Enter')e.stopPropagation()};
 button.onclick=()=>{
  const key=action;update();
  if(!key||action!==key)return;
  if(key!=='front'&&origin){
   api.locateFlag({x:origin.mx,z:origin.mz0});Object.assign(g,origin);origin=null
  }else{
   if(key!=='front')origin={big:g.big,mx:g.mx,mz0:g.mz0,mz:g.mz};
   const frame={team:1};
   focusSector(frame,{battle:{phase:wait.phase+1}});
   api.locateFlag({x:frame.mx,z:frame.mz0});g.mz=frame.mz;
   if(key==='front')return reset()
  }
  update()
 };
 return {update,reset}
}
