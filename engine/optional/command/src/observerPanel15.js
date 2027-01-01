// SPDX-License-Identifier: MIT
import {$} from './dom.js';
import {selectShot,subjectAt,frameSubject} from './observer15.js';
import {fieldFov} from './zoom.js';
import {isCampus} from './battlefield.js';
import './observerPanel15.css';

const limit=(x,a,b)=>Math.max(a,Math.min(b,x));
export function observerPanel(g,f,P,{allowed,closeMenus,goMap,toast,listen}){
 const r=f.rig,game=$('game'),panel=document.createElement('div');
 panel.id='observer15';panel.hidden=true;
 panel.innerHTML='<span aria-live="polite"></span><button id="nextShot15">换镜头</button><button id="exitShot15">返回指挥</button>';
 game.append(panel);
 const title=panel.querySelector('span');
 let auto=false,act='',elapsed=0,shot,check=0,hidden=0,hold=0,returning=false;
 const history=[];
 let shotIndex=0;
 function overview(){
  if(!isCampus(g.s.rules))return [-520,-145,390,Math.PI,.46];
  const ratio=innerWidth/innerHeight,tan=Math.tan(fieldFov(2000,ratio)*Math.PI/360);
  // Allow for the order bar below the viewport and the HUD above it.
  const bottom=g.cinema?0:limit(innerWidth<625?160:108,58,innerHeight*.3);
  const top=g.cinema?0:Math.min(innerHeight*.17,innerWidth<625?92:60);
  const h=innerHeight/(innerHeight-top-bottom);
  const d=limit(Math.max(1685/(tan*ratio),1060*h/tan),1880,6330);
  return [0,-160+(bottom-top)/innerHeight*tan*d,d,Math.PI,.26]
 }
 function start(what){
  if(!allowed()||g.air>=0||g.drag||g.mode){
   toast('请先退出选点或航空跟随，再打开战地导演');
   return
  }
  closeMenus();
  if(!act){
   returning=g.big;history.length=shotIndex=0;
   g.observer15={angle:null};panel.hidden=false
  }
  auto=what==='auto';elapsed=check=0;hidden=0;
  act='out';
  if(auto)return next();
  f.stageShot?.(true);
  title.textContent=isCampus(g.s.rules)?'全校 · 准备下降':'全景 · 准备下降';$('nextShot15').textContent='进入近景';
  if(g.big){f.go(...overview());g.big=false}
  else f.glide(...overview(),-1,3.6)
 }
 function reset(){
  if(!act)return;
  f.stageShot?.();act='';shot=null;history.length=0;panel.hidden=true;g.observer15=null;f.stopZoom();
  if(r.follow<0)g.watchMan=null
 }
 function exit(back=true){
  if(!act)return;
  reset();
  if(back&&(returning||!auto))goMap()
 }
 function next(){
  if(!act)return;
  const preference=auto?null:g.watchMan;
  P.use(g.s);
  const kind=auto?shotIndex++%3===1?'vehicle':'all':'man';
  shot=selectShot(P,g.s,g.team,history,kind,preference)||
   selectShot(P,g.s,g.team,history,'all',preference);
  if(!shot){exit();return toast('暂时没有可以跟随的在场分队')}
  f.stageShot?.(shot);
  history.unshift(shot.i);history.length=Math.min(5,history.length);
  if(g.big){f.go(...overview());g.big=false}
  const {i,j,lens,label,slot}=shot;
  g.observer15.angle=lens.angle;g.observer15.lost=false;
  g.watchMan=j==null?null:{i,j,quick:true};
  act='descend';elapsed=check=0;hidden=0;
  const seconds=auto?limit(1.6+1.05*Math.log(1+Math.hypot(r.x-shot.x,r.z-shot.z)/30),3.4,6.1):7.25;
  f.glide(shot.x,shot.z,lens.d,lens.angle,lens.tilt,i,seconds);
  shot.title=(g.team?'红':'蓝')+String(slot+1).padStart(2,'0')+(j==null?'':' / '+(j+1)+' 号')+'　';
  title.textContent=shot.title+label;
  $('nextShot15').textContent=auto?'换镜头':'拉远';
  hold=auto?6.5:6.2
 }
 function rise(){
  f.stageShot?.(true);
  act='rise';elapsed=0;title.textContent='拉远 · 返回指挥';$('nextShot15').textContent='重看';
  f.glide(...overview(),-1,6.6)
 }
 function step(dt){
  if(!act)return;
  if(g.s.win>=0||g.big||!allowed()||g.air>=0||g.mode||g.drag){reset();return}
  const delta=limit(dt,0,.04);
  elapsed+=delta;
  if(act==='out'&&!f.travelling&&elapsed>1.1)return next();
  if(act==='rise'&&!f.travelling&&elapsed>1)return exit();
  if(act!=='descend'&&act!=='observe')return;
  const a=subjectAt(g.s,g.team,shot.i,shot.j);
  if(!a||hidden){
   // Keep observing the last public place, never follow another soldier
   // reusing a dead squad's slot or a currently undisclosed contact.
   if(!hidden){f.stageShot?.(true);g.observer15.lost=true;f.stopZoom();r.follow=-1;r.tracking=false;g.watchMan=null;title.textContent='跟随对象已离场'}
   hidden+=delta;
   if(hidden>.9){if(auto)next();else rise()}
   return
  }
  if(act==='descend'){
   if(f.travelling)f.stageShot?.(a);
   else{f.stageShot?.();act='observe';elapsed=0}
  }
  if(act!=='observe')return;
  // Drift a few degrees, based on observed time. Reframe only for a
  // measured obstruction. There is no per-frame camera shake here.
  const t=Math.min(1,elapsed/hold);
  if(!g.paused)g.observer15.angle=shot.lens.angle+.18*t*t*(3-2*t);
  if((check-=delta)<=0){
   check=.5;
   const u=g.s.u[shot.i];
   const label=a.flags&1||u.flash>0?'交火':a.flags&4?'施工':a.flags&8192&&a.speed>.1?'匍匐':
    a.flags&16?'避险':u.occupying?'控制目标':u.engage>=0||a.flags&64?'接触':a.speed>.28?'机动':'警戒';
   if(label!==shot.label){shot.label=label;title.textContent=shot.title+label}
   const p=frameSubject(P,g.s,a,g.observer15.angle);
   if(p.cost<3&&Math.abs(p.angle-g.observer15.angle)>.4)shot.lens.angle=p.angle
  }
  if(elapsed>hold){if(auto)next();else rise()}
 }
 $('nextShot15').onclick=()=>{if(auto||act==='out'||act==='rise')next();else rise()};
 $('exitShot15').onclick=()=>exit();
 listen(game,'pointerdown',e=>{if(act&&!e.composedPath().includes(panel))exit(false)},{capture:true});
 listen(game,'wheel',()=>exit(false),{passive:true,capture:true});
 return {start,reset,exit,step,get active(){return !!act},get phase(){return act},
  dispose(){reset();panel.remove()}}
}
