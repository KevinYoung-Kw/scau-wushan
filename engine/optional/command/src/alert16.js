// SPDX-License-Identifier: MIT
import {alertAt} from './impact15.js';
import {where} from './airSupport.js';
import {airNames} from './aviation.js';
import {gridCoord} from './wargame.js';

// Use the actual interpolated pose returned by crowd.focus, not the
// command selection, squad centre or the bearing of the soldier's weapon.
function viewpoint(g,f){
 const w=g.viewSubject16;
 if(!w)return;
 const {rig:r,watched:p}=f;
 if(g.lab||g.cinema||g.tutorial||g.big||g.air>=0||g.observer15||f.travelling||r.flight>=0||
    r.follow!==w.i||!(r.d<=105)||!Number.isFinite(r.angle))return;
 const u=g.s.u[w.i];
 if(!u||u.t!==g.team||u.hidden||u.dead||u.out)return;
 if(w.j!=null&&(p?.i!==w.i||p.j!==w.j))return;
 const point=w.j==null?u:p;
 if(!Number.isFinite(point.x+point.z))return;
 return {x:point.x,z:point.z,a:r.angle,name:w.j!=null?(w.j+1)+'号':u.k===2?'队心':'车辆'}
}

const directions=['↑前方','↗右前','→右侧','↘右后','↓后方','↙左后','←左侧','↖左前'];
function relative(p,x,z,radius){
 if(!p||!(radius>0))return;
 const dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz),s=Math.sin(p.a),c=Math.cos(p.a);
 // render.js looks down (+sin a,+cos a). Right is (-cos a,+sin a).
 const sector=Math.round(Math.atan2(-c*dx+s*dz,s*dx+c*dz)*4/Math.PI);
 const bearing=d<.5?'脚下':'镜头'+directions[(sector+8)%8];
 return {inside:d<=radius,text:bearing+' '+Math.round(d)+'米 · '+p.name+(d<=radius?'圈内':'圈外')}
}

// Rank only events the current seat can already see. A nearby, active
// threat outranks a completed impact. Same-rank ties keep publication order.
function choose(g,p,he,ignored,match){
 const {s,team}=g,rows=he?s.wg?.barrages:s.raids;
 if(!rows?.length||g.lab||g.cinema||s.win>=0||he&&g.tutorial)return;
 let best,count=0;
 for(const row of rows){
  const own=row.t===team;
  if(he&&(own||row.kind!=='he'||ignored.has(row.id)))continue;
  if(!he&&!row.end)continue;
  const {id,x,z,radius,impactAt:at}=he?row:alertAt(s,row);
  if(!Number.isFinite(x+z+at)||s.time>=at+(he?5:2.6))continue;
  if(match&&(id!==match.id||row.t!==match.row.t||at!==match.at||x!==match.x||z!==match.z))continue;
  const cue=!row.done&&relative(p,x,z,radius);
  const rank=row.done?3:own?2:cue?.inside?0:1;
  if(!row.done&&!own)count++;
  if(!best||rank<best.rank||rank===best.rank&&(row.done?at>best.at:at<best.at))
   best={id,at,row,x,z,radius,rank,cue,own,he}
 }
 if(best)best.more=Math.max(0,count-1);
 return best
}

// A formation counts once when any published, living member is inside.
// The long-route cursor can be many metres ahead of the last walker.
function inCircle(u,x,z,r){
 const a=u.foot;
 if(u.k!==2||!a)return (u.x-x)**2+(u.z-z)**2<=r*r;
 for(let i=0;i+6<a.length;i+=7)if(a[i+5]>0&&
   (a[i+1]/100-x)**2+(a[i+2]/100-z)**2<=r*r)return true;
 return false
}
function caption(s,team,e){
 const {row:r,cue,own,he,x,z,at,radius,more}=e,left=at-s.time;
 const countdown=Math.max(0,left).toFixed(1);
 let full,phase;
 if(he){
  phase=r.done?'着弹结束':left<=0?'着弹中':'155 来袭 · '+countdown+' 秒';
  let d=Infinity,zone,here=0;
  for(const a of s.zones){const l=Math.hypot(a.x-x,a.z-z);if(l<d){d=l;zone=a}}
  for(const u of s.u)if(u&&u.t===team&&!u.dead&&!u.out&&!u.hidden&&inCircle(u,x,z,radius))here++;
  const site=!zone?'':zone.name+(d<50?' 附近':['东','东南','南','西南','西','西北','北','东北'][(Math.round(Math.atan2(z-zone.z,x-zone.x)*4/Math.PI)+8)%8]+'侧');
  full=phase+'　'+gridCoord(x,z,s.rules)+(site?' · '+site:'')+'　'+here+' 队在圈内　定位 ↗'
 }else{
  phase=r.done?(r.blocked?'地形或建筑遮挡':r.zone<0||s.rules.mode==='eliminate'?'演习弹落地':'暂停计分 12 秒'):(own?'已投放':'投弹预警 · 点此定位')+'　'+countdown+' s';
  full=where(s,r.zone)+'　'+phase
 }
 if(!cue)return {text:full,title:he?'点击定位预计落区':'点击定位预警范围'};
 const label=(he?'155':own?'己方投弹':'投弹')+(more?'×'+(more+1):'');
 const text=label+' '+(he&&left<=0?'着弹':countdown+'秒')+' · '+cue.text+' · 定位';
 const title=full+'。以镜头朝向为前，显示跟随目标到预警圈心的距离，半径 '+radius+' 米'+(more?'。另有 '+more+' 处预警':'');
 return {text,title}
}

// Bind both buttons to the exact events they display. A new snapshot may
// arrive between a draw and a click. Never fall through to a different id.
export function createAlerts16(g,f,hud,raid){
 const el=document.createElement('aside');el.id='alerts11';hud.append(el);
 el.innerHTML='<button id="alertLocate" title="点击定位预计落区"></button><button id="alertDismiss" aria-label="关闭本次预警">×</button>';
 const btn=el.firstElementChild,ignored=new Set();
 let air,he,team,time;
 function locate(e){
  if(!e||g.team!==team||hud.hidden||g.s.time<time||!choose(g,null,e.he,ignored,e))return;
  g.big=true;g.mode='';g.mx=e.x;g.mz0=e.z;g.mz=e.he?5:4.5
 }
 raid.onclick=()=>locate(air);
 btn.onclick=()=>locate(he);
 el.lastElementChild.onclick=()=>{if(he){ignored.add(he.id);renderHE(viewpoint(g,f))}};
 function show(button,e,fallback=''){
  const {text,title}=e?caption(g.s,g.team,e):{text:fallback,title:''};
  if(button.textContent!==text)button.textContent=text;
  if(button.title!==title)button.title=title;
  button.classList.toggle('relative16',!!e?.cue)
 }
 function renderHE(p){
  he=choose(g,p,true,ignored);
  const hidden=!he;
  if(el.hidden!==hidden)el.hidden=hidden;
  const alert=g.s.wg?.alert;
  // The director announces the same barrage in the same strip. Keep
  // unrelated reports intact and retain the ordinary notice on the map.
  btn.classList.toggle('sameWarning16',!!p&&alert?.kind==='warn'&&!!g.s.wg.barrages?.some(b=>
   b.t===-1&&b.kind==='he'&&b.at===alert.at&&(he?.id===b.id||ignored.has(b.id))));
  show(btn,he)
 }
 el.hidden=true;raid.disabled=true;
 return plane=>{
  const {s}=g;
  if(team!==g.team||s.time<time)ignored.clear();
  team=g.team;time=s.time;
  for(const id of ignored)if(!s.wg?.barrages?.some(b=>b.id===id))ignored.delete(id);
  const threat=!g.lab&&!g.cinema&&!(s.win>=0)&&
   (plane?.hp&&s.time-plane.hurt<2.3?plane:s.air?.find(a=>a.hp&&s.time-a.hurt<2.3));
  if(!s.raids?.length&&!s.wg?.barrages?.length&&!threat&&raid.hidden&&el.hidden&&!btn.classList.contains('sameWarning16'))return;
  const p=viewpoint(g,f);
  air=choose(g,p,false,ignored);
  const hidden=!air&&!threat,disabled=!air;
  if(raid.hidden!==hidden)raid.hidden=hidden;
  if(raid.disabled!==disabled)raid.disabled=disabled;
  raid.classList.toggle('danger',!!(air?!air.own:threat));
  show(raid,air,threat?airNames[threat.k]+' 遭遇防空 · '+threat.hp+'%'+(threat.evac?' · 自动返航':''):'');
  renderHE(p)
 }
}
