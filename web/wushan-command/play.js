import {objective} from './initiative.js';
import {mapPoint,where,zoneAt} from './airSupport.js';
import {frontDesk} from './frontDesk.js';
import {hasLines} from './fronts.js';
import {airNames} from './aviation.js';
import {isCampus,boundsFor,nearPoint,LETTERS} from './battlefield.js';
import {showcase} from './showcase.js';
import {journal} from './journal.js';
import {roomsEnabled} from './dom.js';
import {suspendSeat,savedSeat,forgetSeat} from './seat.js';
import {roomClient} from './protocol.js'
import {installInfantry} from './infantry.js'
import {monitor} from './perf.js'
import {stanceName} from './operations.js'
import {training} from './training.js'
import {physics} from './physical.js'
import {exercise,clamp,dist,diff} from './sim.js'
import {createField} from './render.js'
import {ui,$} from './hud.js'
import {createAudio} from './audio.js'
import {createHOI} from './hoi.js'

import {menu,report,headquarters} from './commanders.js'
export function play({view,bytes,nav,paths,config,session=null}){
 const P=physics(bytes,paths);
 if(nav)try{installInfantry(P,nav)}catch(err){console.warn('步兵图不可用，已切换栅格导航',err)}
 const B=exercise(P),f=createField(view,P,{session}),r=f.rig;
 const events=new AbortController(),listen=(target,type,fn,options={})=>target.addEventListener(type,fn,{...options,signal:events.signal});
 let disposed=false,raf=0;
 let live=B.init(config);
 const g={s:B.perspective(live,config.team),quality:'auto',muted:false,cinema:false,team:config.team,doctrine:config.doctrine||'balanced',selected:[],air:-1,auto:false,paused:true,planning:true,formation:'auto',group:0,rate:1,mode:'',reach:false,lab:false,big:true,mx:-600,mz0:-140,mz:1};
 let replayRec={version:1,config:{...config},orders:[]},replayPlay=null;
 const audio=createAudio();
 const hud=ui(g,f,P,B,bytes),url=new URLSearchParams(location.search);
 const drawHQ=headquarters(g,{order:issue,choose,pickGroup,pickArmy,action});
 const lines=frontDesk(g,{order:issue,action});
 const hoi=createHOI(g,{
  order:(...a)=>issue(...a),action:(...a)=>action(...a),pickArmy:(...a)=>pickArmy(...a),
  wide:(...a)=>wide(...a),focus:(...a)=>focus(...a),toast:(...a)=>toast(...a),
  airPick:(...a)=>airPick(...a),armDrop:(...a)=>armDrop(...a)
 });
 g.hoiArrows=hoi.drawArrows;
 g.hoiBubbles=hoi.drawBubbles;
 g.hoiMode=()=>hoi.isEnabled();
 const perf=monitor(g,view,f,hud,B,()=>g.lab?g.s:live);
 if(!roomsEnabled())$('room').style.display='none';
 const lesson=training(g,action,choose),reports=journal(g,{choose,wide});
 const tour=showcase(g,{issue,action,choose,pickArmy,listen});
 let previous=null,arrival=0;
 function publish(next){
   if(next.time!==g.s.time){
     previous=next.time>g.s.time&&next.time-g.s.time<(g.room?.41:.25)?g.s:null;
     arrival=g.room?performance.now():last;
   }
   g.s=next;
 }
 const sync=()=>{if(!g.room&&!g.lab)publish(B.perspective(live,g.team))};
 // Smooth presentation between known poses, never predicting through a wall.
 // A contact that has left sight has no interpolated pose in the next frame.
 function present(now,dt){
  const state=g.s;
  if(g.air>=0&&state.air?.[g.air]?.mode==='down'&&(r.flight>=0||aiming())){g.big=true;r.flight=-1;g.mode='';toast('飞机已被拦截 · 查看整备倒计时')}
  if(previous&&!g.lab&&!g.paused&&!dialog&&!g.big&&state.time>previous.time){
   const t=clamp((now-arrival)*.001*g.rate/(state.time-previous.time),0,1);
   if(t<1){
    const u=state.u.map((b,i)=>{
     const a=previous.u[i];
     if(!a||a.dead||b.dead||a.hidden||b.hidden||dist(a,b)>3.2)return b;
     return {...b,x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,yaw:a.yaw+diff(b.yaw,a.yaw)*t,gun:a.gun+diff(b.gun,a.gun)*t}
    });
    const air=state.air?.map((b,i)=>{
     const a=previous.air?.[i];
     if(!a||a.i!==b.i||dist(a,b)>38)return b;
     return {...b,x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t,yaw:a.yaw+diff(b.yaw,a.yaw)*t,bank:a.bank+(b.bank-a.bank)*t}
    });
    const sky=state.sky?.map(b=>{
     const a=previous.sky?.find(a=>a.i===b.i);
     return !a||dist(a,b)>38?b:{...b,x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t,yaw:a.yaw+diff(b.yaw,a.yaw)*t,bank:a.bank+(b.bank-a.bank)*t}
    });
    g.s={...state,u,air,sky,time:previous.time+(state.time-previous.time)*t}
   }
  }
  if(!g.big||frame%6===0||session)f.draw(g,dt);
  g.commandView=g.air<0&&!g.big&&innerWidth>1180&&r.d>=105&&r.follow<0;
  hud.draw();drawHQ();lines();reports.draw();hoi.update();audio.update(g,r);g.s=state
 }
 const cinema=(yes)=>{
  g.cinema=yes;g.big=false;g.mode='';g.drag=null;
  $('game').classList.toggle('cinematic',yes);
  $('hud').hidden=$('overlay').hidden=yes;
  $('cinemaTip')?.remove();
  if(yes){lesson.end();let tip=document.createElement('div');tip.id='cinemaTip';tip.textContent='按 Tab 或双击画面恢复界面';$('game').append(tip)}
 };
 let held={},last=0,acc=0,handle,saved,socket,dialog='';
 const toast=(m,ms=2200)=>{$('toast').hidden=false;$('toast').textContent=m;clearTimeout(handle);handle=setTimeout(()=>$('toast').hidden=true,ms)};
 function modal(name,text){reports.close();drawHQ.editor.close();if(g.cinema)cinema(false);lesson.end();held={};g.drag=null;dialog=name;$('modal').innerHTML='<section>'+text+'</section>';$('modal').hidden=false}
 function close(){dialog='';$('modal').hidden=true}
  const offset=()=>g.team*g.s.rules.size;
 function selected(){return g.s.u[g.selected.find(i=>!g.s.u[i]?.dead)??g.selected[0]??offset()]}
 const aiming=()=>g.mode==='drop'||g.mode==='hunt';
 function armDrop(){
  if(!campus()||g.air<0)return;
  const a=g.s.air[g.air],jet=g.air===2;
  if(a.mode==='down'||a.evac)return toast('正在返航或整备，请切换其他飞机');
  if(jet&&a.available>g.s.time)return toast('F-16C 正在补给 · '+Math.ceil(a.available-g.s.time)+' 秒');
  if(jet&&a.mode==='run')return toast('正在飞往投放点 · R 返航取消');
  if(aiming()){g.mode='';return}
  // Keep the current map pan and zoom when switching airframes or targeting.
  if(!g.big&&r.flight>=0)g.big=true;
  g.pointer=null;g.mode=jet?'drop':'hunt';
  toast(jet?'点击任意地图位置 · Shift 点击留在态势图':'点击可见对手或指定支援区域 · Esc 取消',1800)
 }
 function launchDrop(id,point,stay=false){
  const a=point||g.s.zones[id];if(!a)return;
  issue('air',point?{air:2,action:'drop',x:a.x,z:a.z}:{air:2,action:'drop',zone:id});
  if(g.mode!=='drop'&&!stay)airFocus()
 }
 function airFocus(){
  const a=g.s.air?.[g.air];if(!a)return;
  if(a.mode==='down')return toast('该机正在重新整备，请选择其他飞机');
  g.big=false;g.mode='';
  const d=a.k===2?21:24;
  f.go(a.x,a.z,d,a.yaw+.77,a.k===2?.44:.32);
  r.flight=a.k;r.tracking=true
 }
 function airPick(k,map=g.big){
  if(g.lab||!g.s.air?.[k])return;
  if(g.editing)drawHQ.editor.close();
  g.air=k;g.mode='';reports.close();
  if(map||g.s.air[k].mode==='down'){g.big=true;r.flight=-1}
  else airFocus()
 }
 function ground(camera=true){
  if(g.air<0)return;
  g.air=-1;g.mode='';
  if(r.flight>=0&&!g.big&&camera){const a=selected();if(a&&!a.dead)wide(a.x,a.z,158);else wide()}
  r.flight=-1
 }
 function focus(i=selected().i){
  ground(false);
  let u=g.s.u[i];if(!u||u.dead||u.hidden)return toast('请先选择在场分队');
  g.big=false;g.mode='';f.go(u.x,u.z,u.k===2?8.6:12.6,u.yaw+.49,u.k===2?.245:.195,i)
 }
 const campus=()=>!g.lab&&isCampus(g.s.rules);
 const homeD=()=>Math.max(1930,Math.min(3600,3120*innerHeight/innerWidth));
 function wide(x,z,d){
  if(x==null){
   if(campus()){x=0;z=-160;d=homeD()}
   else{x=g.team?-551:innerWidth>1180?-649:-628;z=-135;d=228}
  }
  g.big=false;g.mode='';f.go(x,z,d??228,Math.PI,d>=105?.225:.55)
 }
 function zoomMap(m,x,y){
  let old=g.mz;
  g.mz=clamp(old/m,campus()?1:.46,campus()?24:4);
  if(!campus())return;
  if(g.mz===1){g.mx=0;g.mz0=-160;return}
  if(x!=null){const p=mapLoc(x,y),k=1-old/g.mz;
   g.mx=clamp(g.mx+(p.x-g.mx)*k,-1598,1598);g.mz0=clamp(g.mz0+(p.z-g.mz0)*k,-1150,830)}
 }
 function orient(){
  const u=g.s.air?.[g.air]||selected();if(!u)return;
  if(g.big){g.mx=u.x;g.mz0=u.z;g.mz=campus()?6:1.3}
  else wide(u.x,u.z,185)
 }
 function toggle(){g.big=!g.big;if(!aiming())g.mode='';g.drag=null;g.pointer=null;
  if(aiming()&&!g.big&&r.flight>=0)f.go(g.mx,g.mz0,Math.min(homeD(),2300/g.mz),Math.PI,.30)
 }
 function choose(ids,add=false){
  if(g.lab)return;
  ground();
  ids=ids.filter(i=>g.s.u[i]?.t===g.team&&!g.s.u[i].out);
  if(!ids.length)return toast('所选分队已退出');
  g.selected=add?Array.from(new Set([...g.selected,...ids])):ids;g.mode='';
  g.group=g.s.u[ids[0]].group;
  if(ids.length===1){
   lesson.notify('unit');
   if(r.follow>=0&&r.follow!==ids[0]&&!g.big)focus(ids[0])
  }
 }
 function pickGroup(i,add=false){
  if(g.lab||i*4>=g.s.rules.size)return;
  const ids=g.s.u.filter(u=>u.group===i&&u.t===g.team&&!u.out).map(u=>u.i);
  choose(ids,add)
 }
 function pickArmy(i,add=false){
  if(g.lab||i>=g.s.rules.armies)return;
  const ids=g.s.u.filter(u=>u.army===i&&u.t===g.team&&!u.out).map(u=>u.i);
  choose(ids,add);if(ids.length)lesson.notify('group')
 }
 function cycleBrigade(){
  if(g.lab||g.s.rules.brigades===1)return;
  const b=g.s.rules.brigades,base=Math.floor(g.group/b)*b;
  const next=base+(g.group-base+1)%b;
  if(g.s.u.some(u=>u.t===g.team&&u.group===next&&!u.out))pickGroup(next);
  else toast('该连已退出演习')
 }
 function take(){if(g.auto){g.auto=false;toast((g.team?'红':'蓝')+'方已交由你指挥')}}
 let seq=0;
 const confirmations=new Map();
 function notify(mode){
  if(['move','push','assign'].includes(mode))lesson.notify('order');
  else if(mode==='stance'||mode==='plan')lesson.notify(mode)
 }
 function issue(mode,p={},enemy=-1,queue=false){
   if(g.lab||g.s.win>=0)return;
   if(g.room&&!g.room.ready)return toast('等待双方上线');
   if(g.room&&g.planning&&g.room.prepared[g.team])return toast('请先取消准备，再调整部署');
   if(mode!=='air'&&mode!=='rush'&&g.air>=0)ground();
   if(mode!=='air'&&mode!=='rush'&&!g.selected.length)return toast('先选择己方编队');
   const o={mode,ids:mode==='air'||mode==='rush'?[offset()]:g.selected,air:p.air,action:p.action,front:p.front,x:p.x,y:p.y,z:p.z,x2:p.x2,z2:p.z2,kind:p.kind,zone:p.zone,formation:g.formation,stance:p.stance,first:p.first,second:p.second,trigger:p.trigger,until:p.until,round:p.round,enemy,queue};
   if(g.room){if(socket?.readyState!==1)return toast('连接中断');confirmations.set(++seq,mode);socket.send(JSON.stringify({type:'order',id:seq,o}));g.mode='';return}
   const count=B.order(live,g.team,o);sync();
   if(!count)return toast(mode==='artillery'?'旅属炮兵装填中或落点越界':mode==='smoke'?'烟幕冷却中，稍后再试':mode==='line'?'这条线没有可用位置，已保留原令':mode==='op'?'已有阶段计划的分队不参加临时增援':mode==='air'?'未能改派 · 检查整备状态、目标或地图边界':mode==='deploy'?'请在己方虚线区内选择可通行、无占用的地面':mode==='breach'?'需要装甲或支援车，并点选射程内可见的墙面':'指令未执行 · 检查障碍、道路宽度或目标状态');
   if(!replayPlay)replayRec.orders.push({at:live.time,t:g.team,o:structuredClone(o)});
   take();g.mode='';notify(mode);audio.playOrder(mode==='artillery'?'alert':mode==='smoke'?'smoke':mode==='target'?'target':'order');
   if(mode==='artillery')return toast(p.kind==='smoke'?'远程烟幕弹幕已发射 · 2.2 秒后展开':'155mm 榴弹急袭已发射 · 3.2 秒后着弹',2200);
   if(mode==='smoke')return toast(count+' 队已施放烟幕 · 遮断直瞄 14 秒',1800);
   if(mode==='front')return toast(count+' 队 · '+(p.front<0?'各集团军分线推进':['西','中','东'][p.front]+'线增援已出发')+(g.planning?' · 按空格开演':''),2000);
   if(mode==='air'){
    const to=p.zone??zoneAt(g.s,p.x,p.z);
    const msg={return:'返航',quiet:g.s.air[p.air].quiet?'只侦察':'自动对地',hunt:'对地支援',drop:'投弹 · '+where(g.s,to),patrol:'巡查区已更新'};
    return toast(airNames[p.air]+' · '+msg[p.action]+(g.planning?' · 按空格开演':''),1600)
   }
   if(mode==='rush')return toast(p.action==='land'?'本轮已加快地面补员':'本轮已加快飞机整备');
   if(mode==='line')return toast('划线'+(p.action==='push'?'推进':'机动')+' · '+count+' / '+g.selected.length+' 队受命'+(queue?' · 已追加':'')+(count<g.selected.length?' · 未受命部队保留原令':''));
   if(mode==='defense')return toast(count+' 辆支援车 · '+(p.action==='guard'?'专职防空，暂停对地射击':'恢复自动防空与对地射击'));
   if(mode==='op')return toast(count+' 队'+(p.action==='send'?'临时增援 '+LETTERS[p.zone]+' · 本轮结束归建':'已恢复原任务'));
   const task=p.kind==='focus'?'随计分点转移':p.kind==='reserve'?'转入预备，原地待命':(p.kind==='rally'?'集结至 ':'持续驻控 ')+LETTERS[p.zone];
   const label=({stance:stanceName[p.stance],plan:'两阶段计划已签发',advance:'执行第二阶段',unplan:'计划已解除，保留当前任务',assign:task,deploy:'已调整出发位置',cancel:'已撤销任务，原地待命',breach:'已指定墙面',move:'机动至所选地点',push:'推进，遇敌交战',hold:'原地驻守',target:'指定目标，视线阻断时停火',return:'撤回出发点',safe:'射击许可已切换'})[mode];
   toast(count+(count<g.selected.length?'/'+g.selected.length:'')+' 队 · '+label+(queue?' · 追加路径':''),1600)
 }
 function formationStart(){
  hud.resetRadar();drawHQ.editor.close();reports.reset();g.starting=null;confirmations.clear();perf?.reset();
  g.custom={};g.pointer=null;g.coverage=false;g.air=-1;g.selected=Array.from({length:4*g.s.rules.brigades},(_,i)=>offset()+i);g.group=0;g.formation='auto';g.mode='';g.drag=null;
  g.mx=campus()?0:-600;g.mz0=campus()?-160:-140;g.mz=1;wide();g.big=innerWidth<=740;previous=null;acc=0;held={};close()
 }
 function reset(cfg={...g.s.rules,team:g.team,doctrine:g.doctrine,exercise:g.exercise}){
  tour.end();lesson.end();replayPlay=null;
  const cleanCfg={...cfg,doctrine:cfg.doctrine||g.doctrine||'balanced',exercise:cfg.exercise||g.exercise||'standard'};
  live=B.init(cleanCfg);
  replayRec={version:1,config:cleanCfg,orders:[]};
  Object.assign(g,{team:cleanCfg.team,doctrine:cleanCfg.doctrine,exercise:cleanCfg.exercise,s:B.perspective(live,cleanCfg.team),room:null,auto:false,paused:true,planning:true,lab:false,rate:1,reach:false});
  saved=null;formationStart();$('toast').hidden=true;
  if(cfg.entry==='demo')action('auto');
  if((cfg.entry==='front'||cfg.entry==='joint')&&hasLines(g.s.rules)){
   action('front');
   for(let k=0;k<(cfg.entry==='joint'?2:3);k++)issue('air',{...g.s.zones[k*3+1],air:k,action:'patrol'});
   pickArmy(0);
   if(cfg.entry==='joint'){
    issue('air',{air:0,action:'hunt',...g.s.zones[g.team?0:2]});
    action('defense');airPick(0,false);action('x2');
    toast('空地协同 · 直升机已出发 · M 观察全校 · 7 切换战机',4700)
   }else{
   action('x1');
   g.big=true;
   toast('全旅 48 队已沿战线展开 · 点击下方合成营大牌指挥 · 点「3D 实景」随时看前线',3800)
   }
  }
  if(cfg.entry==='strike'&&campus()){
   airPick(2,false);
   launchDrop(cfg.team?6:7);
   action('auto');
   toast('F-16C 投弹演示 · 释放后自动跟拍 · M 查看全校',2400)
  }
  if(cfg.entry==='air'&&campus()){
   for(let k=0;k<3;k++)issue('air',{...g.s.zones[k*3+1],air:k,action:'patrol'});
   action('auto');airPick(clamp((Number(url.get('air'))||1)-1,0,2)|0,false);
   toast('5 / 6 / 7 切换飞机 · M 派遣巡查 · Tab 隐藏界面',4500)
  }
  if(cfg.entry==='tour')tour.run();
  if(url.has('map')||cfg.entry==='qa')g.big=true;
  if(cfg.entry==='lab')lab();
  if(cfg.entry==='breach')demoBreak();
  if(cfg.entry==='tutorial')lesson.start();
  if(['room','join','host'].includes(cfg.entry))rooms();
  const ticket=roomsEnabled()&&savedSeat();
  if(cfg.entry==='host'&&!ticket)connect({type:'create',config:g.s.rules});
  if(cfg.entry==='join'&&ticket?.code!==url.get('join')&&/^\d{6}$/.test(url.get('join')))connect({type:'join',code:url.get('join')})
 }
 async function setup(){
  if(g.room)return rooms();
  if(g.lab)lab();if(g.cinema)cinema(false);
  lesson.end();held={};g.drag=null;dialog='setup';
  const cfg=await menu({...g.s.rules,team:g.team},true);
  if(disposed)return;if(cfg.entry==='back')return close();
  reset(cfg)
 }
 function testcase(name){
  hud.resetRadar();previous=null;g.breakRun=null;g.case=name;g.big=false;g.s=B.init();
  let a=g.s.u[1],e=g.s.u[5],wall=name==='wall';
  for(let u of g.s.u){u.safe=true;if(u!==a&&u!==e)u.dead=1e6}
  Object.assign(e,wall?{x:-672,z:-53}:{x:-608,z:-130});
  a.gun=Math.atan2(e.x-a.x,e.z-a.z);a.yaw=a.gun;e.yaw=e.gun=a.yaw+Math.PI;
  a.lock=e.i;a.mode='target';g.selected=[1];g.reach=false;
  if(wall)f.go(-670,-101,139,.26,.14);else f.go(-640,-130,83,Math.PI,.47);
  B.log(g.s,wall?'已放置隔楼目标':'已放置同路目标')
 }
 function lab(){
  if(g.room)return;
  if(g.cinema)cinema(false);lesson.end();
  if(g.lab){hud.resetRadar();previous=null;const q=g.quality;Object.assign(g,saved.g,{quality:q,breakRun:null});Object.assign(r,saved.r);saved=null;acc=0;return}
  saved={g:{...g},r:{...r}};g.lab=true;g.team=0;g.group=0;g.planning=false;g.paused=false;g.auto=false;g.rate=1;g.mode='';testcase('wall')
 }
 function demoBreak(){
  if(g.room)return;
  if(!g.lab)lab();else testcase('wall');
  const [x,y,z]=B.trace(g.s.u[1],g.s.u[5],g.s).end;
  f.go(x,z-.27,13.5,-.27,.155);
  g.breakRun={next:.8,count:0};g.case='demoBreak'
 }
 function action(id){
  if(id==='front'){
   if(!hasLines(g.s.rules)||g.lab)return;
   action('all');return issue('front',{front:-1})
  }
  if(id==='landRush'||id==='airRush'){
   const r=g.s.logistics;
   if(!r||r.spent||g.planning)return;
   return issue('rush',{round:r.turn,air:r.air,action:id==='airRush'?'air':'land'})
  }
  if(id==='defense'){
   if(!campus())return;
   const list=g.selected.map(i=>g.s.u[i]).filter(u=>u?.k===3&&!u.dead);
   if(!list.length)return toast('请选择包含支援车的分队 · 步兵会自动近距防空');
   g.coverage=true;
   return issue('defense',{action:list.every(u=>u.aa)?'auto':'guard'})
  }
  if(id==='coverage'){g.coverage=!g.coverage;return}
  if(id==='raidNotice'){
   const h=g.s.raids.find(r=>!r.done&&r.t!==g.team)||g.s.raids.find(r=>!r.done)||g.s.raids.find(r=>g.s.time<=r.until+2.6);
   if(!h)return;
   g.mx=h.end[0];g.mz0=h.end[2];g.mz=4.5;g.big=true;g.mode='';return
  }
  if(id==='op'){
   const w=objective(g.s.rules,g.s.time);if(!w||g.lab)return;
   const take=g.selected.filter(i=>!g.s.u[i]?.out&&!g.s.plans[i]);
   if(!take.length)return toast('请改选未签发两阶段计划的部队');
   return issue('op',{action:take.every(i=>g.s.tasks[i]?.until)?'recall':'send',zone:w.zone,until:w.end})
  }
  if(id==='silent'&&g.air>=0&&g.air!==2)return issue('air',{air:g.air,action:'quiet'});
  if(id==='airDrop')return armDrop();
  if(id==='airToggle')return g.air>=0?ground():airPick(0);
  if(id==='ground')return ground();
  if(id==='airRoute')return airPick(Math.max(0,g.air),true);
  if(id==='airHome'||id==='return'&&g.air>=0)return issue('air',{air:g.air,action:'return'});
  if(id==='airFollow'||id==='follow'&&g.air>=0)return airFocus();
  if(g.air>=0&&['move','push','target','breach','all','hold','stance','journal','deploy','plan','tutorial','lab','formation','safe'].includes(id))ground();
  if(id==='sound'){g.muted=!g.muted;audio.setMuted(g.muted);if(!g.muted)audio.unlock();return toast(g.muted?'战场音效已静音':'战场音效已开启',1200)}
  if(id==='smoke')return issue('smoke');
  if(id==='cinema')return cinema(!g.cinema);
  if(id==='quality'){g.quality=({auto:'high',high:'low',low:'auto'})[g.quality];return}
  if(id==='journal')return reports.toggle();
  if(id==='tutorial'){reports.close();if(g.lab)lab();return lesson.start()}
  if(id==='demoBreak')return demoBreak();
  if(id==='follow'||id==='map'||id==='wide')lesson.notify(id);
  if(id==='lab'||id==='leaveLab')return lab();
  if(id==='wall'||id==='street')return testcase(id);
  if(id==='shoot'){
   if(g.breakRun)return toast('连续试射中');
   let a=g.s.u[1],e=g.s.u[5];if(e.dead)return testcase(g.case);
   if(g.s.fx.some(h=>!h.done))return;
   a.cd=0;B.fire(g.s,a,e,true);return
  }
  if(id==='in'||id==='out'){const m=id==='in'?.72:1.38;if(g.big)return zoomMap(m);r.desired=clamp(r.desired*m,4.3,campus()?3600:232);return}
  if(id==='north'){r.angle=Math.PI;r.tracking=false;return}
  if(id==='follow')return focus();
  if(id==='wide')return wide();
  if(id==='orient')return orient();
  if(id==='map'||id==='expand')return toggle();
  if(id==='reach'){g.reach=!g.reach;return}
  if(id==='min'){$('details').hidden=!$('details').hidden;$('min').textContent=$('details').hidden?'+':'−';return}
  if(id==='help')return guide();
  if(id==='lobby')return setup();
  if(g.lab)return;
  if(id==='room'&&roomsEnabled())return rooms();
  if(id==='brigade')return cycleBrigade();
  if(id==='plan'){if(!g.big&&!g.commandView)g.big=true;held={};return drawHQ.editor.open()}
  if(id==='formation'){
   g.formation=({auto:'line',line:'column',column:'auto'})[g.formation];
   return toast('下一条机动命令 · '+({auto:'自动队形',line:'横列队形',column:'纵列队形'})[g.formation])
  }
  if(id==='deploy'){
   if(!g.planning)return toast('布阵只在开演前开放');
   if(g.selected.length!==1)return toast('先单选一支分队，再按 B 布阵');
   if(g.room?.prepared[g.team])return toast('请先取消准备');
   g.big=true;g.mode=g.mode==='deploy'?'':'deploy';return
  }
  if(['pause','auto','x1','x2','x4'].includes(id)){
   if(g.room){
    if(id==='pause'&&g.planning&&socket?.readyState===1){socket.send(JSON.stringify({type:'ready',value:!g.room.prepared[g.team]}));lesson.notify('pause')}
    return
   }
   if(g.paused&&B.pendingCount(live)){g.starting=id;return}
   g.starting=null;g.planning=false;if(g.mode==='deploy')g.mode='';
   if(id==='pause'){g.paused=!g.paused;lesson.notify('pause');return}
   g.paused=false;
   if(id==='auto'){
    if(g.auto)return take();
    g.auto=true;g.mode='';live.brain[g.team]=0;return
   }
   g.rate=+id[1];return
  }
  if(id==='pickReserve'){
   const ids=g.s.u.filter(u=>u.t===g.team&&!u.out&&g.s.tasks[u.i]?.kind==='reserve'&&!g.s.tasks[u.i]?.guard).map(u=>u.i);
   return ids.length?choose(ids):toast('尚未指定预备队')
  }
  if(id==='all')return choose(g.s.u.filter(u=>u.t===g.team&&!u.out).map(u=>u.i));
  if(id==='breach'&&g.big)g.big=false;
  if(['move','push','target','breach'].includes(id))g.mode=g.mode===id?'':id;
  if(['return','hold','safe'].includes(id))issue(id)
 }
 for(let k=0;k<3;k++)$('flight'+k).onclick=()=>airPick(k);
 for(let id of ['sound','smoke','raidNotice','silent','coverage','defense','airDrop','airToggle','ground','airRoute','airHome','airFollow','lobby','formation','cinema','quality','tutorial','demoBreak','breach','in','out','north','help','room','pause','auto','follow','lab','leaveLab','shoot','wall','street','wide','map','expand','min','reach','safe','all','move','push','target','return','hold','x1','x2','x4'])$(id).onclick=()=>action(id);
 Array.from($('chips').children).forEach((el,i)=>el.onclick=()=>{let z=g.s.zones[i];if(z){if(g.mode==='drop')return launchDrop(i);if(g.mode==='hunt')return issue('air',{...z,air:g.air,action:'hunt'});if(g.air>=0)issue('air',{...z,air:g.air,action:'patrol'});else wide(z.x,z.z,campus()?164:84)}});
 $('brigade').onclick=cycleBrigade;
 Array.from($('groups').children).forEach((el,i)=>el.onclick=e=>pickArmy(i,e.shiftKey));
 Array.from($('roster').children).forEach((el,i)=>{
  el.onclick=e=>choose([offset()+g.group*4+i],e.shiftKey);el.ondblclick=()=>focus(offset()+g.group*4+i)
 });
 function guide(){
  const r=g.s.rules;
  const mission={control:g.s.zones.length+' 处据点各每秒积 1 分，有争夺时暂停计分，先得 '+r.target+' 分获胜。',rotate:'只有高亮的据点计分，每 '+r.rotation+' 秒轮换一次，先得 '+r.target+' 分获胜。',eliminate:'无补员。令对方分队全部退出或到时击退数领先即胜。'}[r.mode];
  modal('help','<h2>五山兵棋　/　总指挥手册</h2><p>'+mission+' 每局最多 '+r.limit/60+' 分钟。积分相同时依次比较击退数和在场分队数。'+(r.stock?'本方有 '+r.stock+' 次补员，分队退出后 17 秒返回。':'')+'</p><p>按 M 切换指挥图。Z、X、C 选军，J 切旅，1–4 选旅内分队，A 全军。Shift 加选或框选。开演前单选分队按 B，点己方部署区调整出发位置。空格开始或暂停，联机需双方准备。</p><p>全校争夺按 U 下令全军分线推进。选旅后点某线「增援」将接替该线任务，单独下令可退出。每条线从己方起点每多连一处无争夺据点，额外 +0.5 分/秒。</p><p>全校争夺每 100 秒有一次限时加分，最后 30 秒控制目标每秒额外 +2。按 O 派所选部队临时增援，再按 O 撤回。已签发计划的分队自动跳过。每轮有一次保障机会，可为最多 4 支待补分队缩短 10 秒，或让等待最久的飞机提前 20 秒整备。不增加补员次数，未用机会不累计。Shift 加 8、9、0 保存当前编组，单按数字召回选择。按 N 打开战报，点选一条上报即可定位到己方分队。按 L 编排两阶段计划。触发条件可选指定时刻、我方占点或手动下令。侦察分队遇敌会停车并上报，固守就近警戒。补员继承任务。预备队原地待命，按 P 可全部选中重新指派。右键机动。选择多队后在态势图按住右键拖出阵线，青点表示可用位置，橙点表示受阻。按 E 再拖动可划线推进。按 E 后点地面推进，D 换队形，Shift 追加路径。临时调动会替换持续任务。</p><p>在态势图点空地进入三维，F 跟随，V 俯瞰全图，K 定位选中部队，Tab 隐藏界面。滚轮缩放，右键拖动旋转，中键或方向键平移。只能点选可见对手。按 G 后点墙面可试射，装甲和支援车可造成局部破损。</p><p>全校模式按 5、6、7 选直-20、UH-1H、F-16C。M 展开态势图，点地图或上方据点派遣巡查。F 跟随飞机，R 返航，Esc 返回地面指挥。战机按 B 点地图任意位置投弹，Shift 点击保留态势图。直升机按 B 选择支援位置或可见目标，Y 切换只侦察。选中支援车后按 Y 切换专职防空，I 显示防空圈。专职防空会停止对地射击。4.5 秒预警，离开警示圈或利用遮挡可规避。补给 75 秒。飞机不占点，也不参与地面淘汰。机体来自 FeiYi-od 的《飞越五山》。</p><p>《游历五山》三维场景 · 地图数据 © OpenStreetMap 贡献者　'+(session?'':'<a style="color:#9fe7ff" href="/NOTICE.txt" target="_blank" rel="noopener">素材署名</a>')+'</p><button id="back" class="primary">返回</button>'+(!g.room&&!g.lab?'<button id="again">重新开局</button>':''));
  $('back').onclick=close;if($('again'))$('again').onclick=()=>reset();
 }
 let retry,until=0;
 function leave(msg){
  forgetSeat();clearTimeout(retry);until=0;const old=socket;socket=null;if(old?.readyState===1)old.send(JSON.stringify({type:'leave'}));old?.close();reset();if(msg)toast(msg,4200)
 }
 function connect(req){
  clearTimeout(retry);
  const prev=socket,ws=socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/room');
  prev?.close();
  g.ping=undefined;confirmations.clear();
  const decode=roomClient(ws,ms=>g.ping=ms,perf?.addBytes);
  ws.onopen=()=>{if(socket===ws)ws.send(JSON.stringify({...req,protocol:4}))};
  ws.onmessage=e=>{
   if(ws!==socket)return;const m=decode(e.data);if(!m)return;
   if(m.type==='error'){
    if(!g.room){if(req.type==='resume'){forgetSeat();$('resumeMatch')?.remove()}socket=null;ws.close();if($('error'))$('error').textContent=m.message;else toast(m.message);return}
    if(req.type==='resume'&&until)return leave(m.message);
    toast(m.message);return
   }
   if(m.type==='ack'){if(m.count)notify(confirmations.get(m.id));confirmations.delete(m.id);return toast(m.message)}
   if(m.type!=='state')return;
   until=0;
   const init=!g.room,was=g.room?.phase,newRound=g.s.win>=0&&m.s.win<0||was!=='waiting'&&m.phase==='waiting';
   const {s,...meta}=m;publish(s);
   Object.assign(g,{room:meta,team:m.team,rate:1,planning:m.phase==='planning',paused:m.phase!=='running',auto:false});
   if(init||newRound){forgetSeat();formationStart()}
   if(m.phase==='waiting'&&(init||newRound))rooms();
   if(m.phase==='paused'&&was!=='paused')toast('连接中断 · 已暂停，等待恢复',4500);
   if(m.ready&&(!was||['waiting','paused'].includes(was))){
    if(dialog==='room')close();toast((g.team?'红':'蓝')+'方就绪 · '+(g.planning?'双方准备后开始':'联机已恢复'))
   }
   if(m.phase==='running'&&was==='planning'){g.mode='';toast('双方部署完毕 · 军演开始')}
  };
  ws.onclose=e=>{
   if(ws!==socket)return;socket=null;
   if(!g.room){if($('error'))$('error').textContent='未能连接房间服务';return}
   if(e.code===1000||e.code===4001)return leave('房间连接已结束');
   if(!until)until=Date.now()+60000;
   if(Date.now()>=until)return leave('恢复连接超时');
   g.room.phase='paused';g.room.ready=false;g.paused=true;g.planning=false;
   toast('连接中断，正在恢复对局…');
   retry=setTimeout(()=>{if(g.room)connect({type:'resume',code:g.room.code,token:g.room.token})},1300)
  }
 }
 function rooms(){
  if(g.room){
   modal('room','<h2>'+({running:'双方在线',waiting:'等待红方加入',planning:'双方部署中',paused:'等待恢复连接',finished:'军演结束'})[g.room.phase]+'</h2><p>房间号</p><h1>'+g.room.code+'</h1><p>另一位玩家打开同一服务地址，点「联机对战」输入房间号。双方都确认部署后开始。</p><button class="primary" id="back">返回战场</button><button id="leave">退出房间</button>');
   $('back').onclick=close;$('leave').onclick=()=>leave();return
  }
  const ticket=savedSeat();
  const offer=ticket?'<button id="resumeMatch" class="primary">恢复 '+(ticket.team?'红':'蓝')+'方席位　'+ticket.code+'</button>':'';
  modal('room','<h2>双人演习</h2>'+offer+'<p>房主指挥蓝方，加入者指挥红方。当前设定每方 '+g.s.rules.armies+' 个集团军，共 '+g.s.rules.size+' 支分队。进入房间将结束当前单人对局。</p><button id="new" class="primary">创建房间</button><button id="back">取消</button><p><input maxlength="6" inputmode="numeric" autocomplete="off" aria-label="六位房间号" id="code" placeholder="六位房间号"><button id="join">加入红方</button></p><p class="error" id="error"></p>');
  $('back').onclick=()=>{if(socket&&!g.room){const s=socket;socket=null;s.close()}close()};
  if(ticket)$('resumeMatch').onclick=()=>{
   const resume=savedSeat();
   if(!resume){$('resumeMatch').remove();$('error').textContent='席位已过期，请重新加入';return}
   connect({type:'resume',code:resume.code,token:resume.token})
  };
  $('code').onkeydown=e=>{if(e.key==='Enter'){$('join').click();e.preventDefault()}};
  $('new').onclick=()=>connect({type:'create',config:g.s.rules});$('join').onclick=()=>{
   let code=$('code').value.trim();if(/^\d{6}$/.test(code))connect({type:'join',code});else $('error').textContent='请输入六位房间号'
  }
 }
 function exportReplay(){
  const blob=new Blob([JSON.stringify(replayRec)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='wushan-r6-'+Math.round(g.s.time)+'s.wsreplay.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  toast('已导出本局指令录像（.wsreplay.json）',2000);
 }
 function startReplay(){
  const rec=structuredClone(replayRec);
  tour.end();lesson.end();close();
  live=B.init(rec.config);
  Object.assign(g,{team:rec.config.team,doctrine:rec.config.doctrine||'balanced',s:B.perspective(live,rec.config.team),room:null,auto:false,paused:false,planning:false,lab:false,rate:2,reach:false});
  formationStart();g.paused=false;g.planning=false;g.rate=2;
  replayPlay={orders:rec.orders,idx:0};
  while(replayPlay.idx<replayPlay.orders.length&&replayPlay.orders[replayPlay.idx].at<=0){
   const e=replayPlay.orders[replayPlay.idx++];B.order(live,e.t,e.o);
  }
  sync();toast('录像回放中 · 可自由切换视角与倍速',2800);
 }
 function finish(){
  const s=g.s;replayPlay=null;
  modal('end',report(s,g.team)+'<button class="primary" id="again">再来一局</button>'+(!g.room?'<button id="replayBtn">回放本局</button><button id="exportReplay">导出录像</button>':'')+(g.room?'<button id="leave">退出房间</button>':'<button id="swap">交换阵营</button><button id="configure">返回备战</button>'));
  $('again').onclick=()=>{if(!g.room)return reset();if(socket?.readyState!==1)return toast('等待重新连接');socket.send(JSON.stringify({type:'again'}));$('again').disabled=true;$('again').textContent='等待对手确认'};
  if($('replayBtn'))$('replayBtn').onclick=startReplay;
  if($('exportReplay'))$('exportReplay').onclick=exportReplay;
  if(g.room)$('leave').onclick=()=>leave();
  else{$('swap').onclick=()=>reset({...s.rules,team:1-g.team,doctrine:g.doctrine});$('configure').onclick=setup}
 }
 const mapLoc=(x,y)=>{let a=$('radar').getBoundingClientRect(),l=hud.lens;return {x:l.x+(x-a.left-a.width/2)/l.scale,z:l.z+(y-a.top-a.height/2)/l.scale}};
 function click(e,map){
  if(g.cinema)return;
  if(g.mode==='breach'){
    const a=!map&&f.pick(e.clientX,e.clientY,g.s.damage);
    if(!a||!a.solid||Math.abs(a.ny)>.78)return toast('请点选可见的建筑外墙');
    return issue('breach',a);
  }
  const x=e.clientX,y=e.clientY,right=e.button===2;
  if(g.mode==='art_he'||g.mode==='art_smoke'){
   if(right){g.mode='';return}
   const a=map?mapLoc(x,y):f.pick(x,y,g.s.damage);
   if(!a)return toast('请在作战要图内选定炮火落点');
   const kind=g.mode==='art_smoke'?'smoke':'he';
   g.mode='';
   g.mapPing={x:a.x,z:a.z,at:performance.now(),kind};
   return issue('artillery',{x:a.x,z:a.z,kind});
  }
  if(aiming()){
   if(right){g.mode='';g.pointer=null;return}
   const a=map?mapLoc(x,y):f.pick(x,y,g.s.damage);
   if(!a||!mapPoint(g.s.rules,a.x,a.z))return toast('请选择全校战场内的位置');
   if(g.mode==='drop')return launchDrop(undefined,a,e.shiftKey);
   const rect=$('radar').getBoundingClientRect();
   const target=(map?hud.mapPins:hud.pins).find(p=>p.i!=null&&g.s.u[p.i]?.t!==g.team&&
    Math.abs(p.x+(map?rect.left:0)-x)<(p.w||21)&&Math.abs(p.y+(map?rect.top:0)-y)<(p.h||13));
   return issue('air',{x:a.x,z:a.z,air:g.air,action:'hunt'},target?.i??-1)
  }
  if(g.air>=0){
   if(!map&&!right&&r.flight>=0)return toast('点「巡查区」或 M 打开地图，再点选目标');
   const a=map?mapLoc(x,y):f.pick(x,y,g.s.damage);
   if(!a)return toast('请在校区内选择巡查区');
   return issue('air',{...a,air:g.air,action:'patrol'})
  }
  if(g.mode==='deploy'){
    const pos=map?mapLoc(x,y):f.pick(x,y,g.s.damage);return pos&&issue('deploy',pos)
  }
  if(map&&g.big&&!right&&!g.mode&&g.hoiBubblesList?.length){
   const rect=$('radar').getBoundingClientRect();
   const hit=g.hoiBubblesList.find(b=>Math.hypot(b.x+rect.left-x,b.y+rect.top-y)<22);
   if(hit){wide(hit.wx,hit.wz,54);return toast('已切至激战现地 · 点击「作战要图」或按 M 返回',1800)}
  }
  if(map&&!g.big&& !right){let a=mapLoc(x,y);wide(a.x,a.z,96);return}
  let rect=$('radar').getBoundingClientRect(),list=map?hud.mapPins:hud.pins;
  let pin=list.find(p=>Math.abs(p.x-x+(map?rect.left:0))<(map?p.w??p.r??14:p.z?43:33)&&Math.abs(p.y-y+(map?rect.top:0))<(map?p.h??p.r??10:14));
  if(!pin&&!map)pin=list.find(p=>p.i!==undefined&&Math.hypot(x-p.px,y-p.py)<24);
  if(pin?.plane!==undefined&&!right&&!g.mode)return airPick(pin.plane);
  let u=g.s.u[pin?.i];
  if(g.lab){if(u)focus(u.i);return}
  if(pin?.cluster&&u?.t===g.team&&!right&&!g.mode){
   pickArmy(pin.army,e.shiftKey);if(!map)return wide(pin.worldX,pin.worldZ,178);g.mx=pin.worldX;g.mz0=pin.worldZ;g.mz=6;return
  }
  if(u&&u.t===g.team&&!right&&!g.mode){choose([u.i],e.shiftKey);return}
  if(u&&u.t!==g.team)return issue('target',{},u.i);
  if(pin?.z&&!g.mode&&!e.shiftKey)return issue('assign',{kind:g.s.rules.mode==='eliminate'?'rally':'zone',zone:pin.z.i});
  if(g.mode==='target')return toast('请点击对方的单位标记');
  let p=pin?.z||(map?mapLoc(x,y):f.pick(x,y,g.s.damage));
  if(!p)return toast('请点选战区内的路面');
  if(map)g.mapPing={x:p.x,z:p.z,at:performance.now(),kind:'order'};
  if(right&&!g.mode&&!e.shiftKey){
   if(!map&&!pin&&p.solid&&Math.abs(p.ny)<=.78&&p.y!==undefined&&p.y-P.height(p.x,p.z)>1.05&&g.selected.some(i=>g.s.u[i]?.k===1||g.s.u[i]?.k===3)){
    return issue('breach',p);
   }
   const z=g.s.zones.find(q=>dist(q,p)<14);
   if(z)return issue('assign',{kind:g.s.rules.mode==='eliminate'?'rally':'zone',zone:z.i});
  }
  if(!pin&&p.y!==undefined&&p.y-P.height(p.x,p.z)>1.05)return toast('目标位于障碍物上，请改选地面');
  if(map&&g.big&&!right&&!g.mode){
   const z=g.s.zones.find(q=>dist(q,p)<13);
   if(z)return issue('assign',{kind:g.s.rules.mode==='eliminate'?'rally':'zone',zone:z.i});else{wide(p.x,p.z,80);return}
  }
  issue(g.mode||(right?'move':'push'),p,-1,e.shiftKey)
 }
 for(let el of [$('view'),$('radar')]){
  let map=el.id==='radar';
  el.oncontextmenu=e=>e.preventDefault();
  el.onpointerdown=e=>{
   audio.unlock();
   el.setPointerCapture(e.pointerId);g.drag={map,x:e.clientX,y:e.clientY,dx:0,dy:0,cx:r.x,cz:r.z,angle:r.angle,pitch:r.tilt,mx:g.mx,mz:g.mz0,line:map&&g.big&&g.air<0&&!g.lab&&e.button===2&&['','move','push'].includes(g.mode)&&g.selected.length>1,box:(!map||g.big&&e.shiftKey)&&e.button===0&&e.pointerType!=='touch'&&!e.altKey,rotate:!map&&(e.button===2||e.altKey||e.pointerType==='touch')}
  };
  el.onpointerleave=()=>{if(g.pointer?.map===map)g.pointer=null};
  el.onpointermove=e=>{
   if(aiming())g.pointer={map,x:e.clientX,y:e.clientY};
   const d=g.drag;if(!d)return;d.dx=e.clientX-d.x;d.dy=e.clientY-d.y;
   if(Math.hypot(d.dx,d.dy)<5||d.box)return;
   if(d.line){const p=mapLoc(e.clientX,e.clientY);d.preview={...mapLoc(d.x,d.y),x2:p.x,z2:p.z,action:g.mode==='push'?'push':'move'};return}
   if(map){
    if(g.big){const [x0,z0,x1,z1]=boundsFor(g.s.rules);g.mx=clamp(d.mx-d.dx/hud.lens.scale,x0+5,x1-5);g.mz0=clamp(d.mz-d.dy/hud.lens.scale,z0+5,z1-5)}
    return
   }
   if(d.rotate){r.tracking=false;r.angle=d.angle-d.dx*.006;r.tilt=clamp(d.pitch+d.dy*.005,campus()&&r.d>150?-.15:.115,1.51)}
   else {r.flight=-1;r.follow=-1;const a=r.angle,k=r.d/innerHeight;r.x=d.cx+(d.dx*Math.cos(a)+d.dy*Math.sin(a))*k;r.z=d.cz+(-d.dx*Math.sin(a)+d.dy*Math.cos(a))*k}
  };
  el.onpointerup=e=>{
   const d=g.drag;g.drag=null;if(!d)return;
   if(Math.hypot(d.dx,d.dy)<5)return click(e,map);
   if(d.line&&d.preview)return issue('line',d.preview,-1,e.shiftKey);
   if(d.box){
    const rect=$('radar').getBoundingClientRect(),x=d.x-(map?rect.left:0),y=d.y-(map?rect.top:0);
    const pins=map?hud.mapPins:hud.pins;
    const ids=pins.filter(p=>p.i!==undefined&&g.s.u[p.i].t===g.team&&(p.x-x)*(p.x-x-d.dx)<=0&&(p.y-y)*(p.y-y-d.dy)<=0).flatMap(p=>p.members||[p.i]);
    if(ids.length)choose([...new Set(ids)],e.shiftKey&&!map)
   }
  };
  el.onpointercancel=()=>g.drag=null;
  el.onwheel=e=>{e.preventDefault();let m=e.deltaY>0?1.19:.84;if(map&&g.big)return zoomMap(m,e.clientX,e.clientY);
   const prior=r.desired;r.desired=clamp(prior*m,4.3,campus()?3600:232);
   if(campus()&&r.follow<0&&r.d>95){
    if(m<1){const to=f.pick(e.clientX,e.clientY,g.s.damage);
     if(to){r.x+=(to.x-r.x)*(1-m);r.z+=(to.z-r.z)*(1-m)}
    }else if(r.desired>900){const mix=clamp((r.desired-900)/(homeD()-900),0,1);
     r.x*=1-mix;r.z+=(-160-r.z)*mix}
   }}
 }
 $('view').ondblclick=e=>{
   if(g.cinema)return cinema(false);
   const pin=hud.pins.find(p=>p.i!==undefined&&g.s.u[p.i].t===g.team&&Math.hypot(e.clientX-p.px,e.clientY-p.py)<42);
   if(pin)focus(pin.i)
 };
 const keydown=e=>{
  let k=e.key.toLowerCase();
  audio.unlock();
  if(e.shiftKey&&/^Digit[890]$/.test(e.code))k=e.code.slice(-1);
  if(g.showcase)tour.end();
  if(g.editing){if(k==='escape')drawHQ.editor.close();return}
  if(dialog){
   if(k==='escape'&&dialog==='setup')$('backHQ')?.click();
   else if(k==='escape'&&dialog!=='end')$('back')?.click();
   return
  }
  if(e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
  if(k==='tab'){e.preventDefault();return action('cinema')}
  if(k==='escape'&&g.cinema)return cinema(false);
  if(k==='escape'&&reports.opened)return reports.close();
  if(k==='escape'&&g.tutorial)return lesson.end();
  if(g.cinema&&'qegthrma'.includes(k))return;
  if(k===' '||k.startsWith('arrow'))e.preventDefault();
  held[k]=true;
  if(k==='escape'){if(g.drag){g.drag=null;return}if(aiming()){g.mode='';return}if(g.air>=0)return ground();if(g.mode)g.mode='';else if(g.big)g.big=false;else if(g.lab)lab();else g.mode='';return}
  if(k==='u')return action('front');
  if(['8','9','0'].includes(k)&&!g.lab){
   g.custom??={};
   if(e.shiftKey){g.custom[k]=g.selected.slice();return toast('编组 '+k+' 已保存 · '+g.selected.length+' 队')}
   const ids=(g.custom[k]||[]).filter(i=>g.s.u[i]?.t===g.team&&!g.s.u[i].out);
   if(!ids.length)return toast('先选部队，按 Shift + '+k+' 保存编组');
   choose(ids);return toast('编组 '+k+' · '+ids.length+' 队')
  }
  if(k==='i'&&campus())return action('coverage');
  if(k==='o'&&campus()&&g.air<0)return action('op');
  if(k==='y'&&campus())return action(g.air<0?'defense':'silent');
  if((k==='b'||k==='t'&&g.air!==2)&&g.air>=0)return armDrop();
  if(k>='5'&&k<='7'&&k.length===1)return airPick(+k-5);
  if(k>='1'&&k<='4'&&k.length===1)return choose([offset()+g.group*4+Number(k)-1],e.shiftKey);
  if(['z','x','c'].includes(k))return pickArmy('zxc'.indexOf(k),e.shiftKey);
  let key={s:'sound',w:'smoke',k:'orient',home:'wide',n:'journal',j:'brigade',l:'plan',p:'pickReserve',d:'formation',b:'deploy',f:'follow',v:'wide',m:'map',' ':'pause',a:'all',g:'breach',q:'move',e:'push',t:'target',h:'hold',r:'return','+':'in','-':'out'}[k];if(key)action(key)
 };
 if(!session)listen(window,'keydown',keydown);
 listen(window,'keyup',e=>held[e.key.toLowerCase()]=false);
 listen(window,'blur',()=>{g.drag=null;held={}});
 listen(window,'pagehide',()=>{if(g.room&&!disposed)suspendSeat(g.room)});
 let frame=0;
 function tick(now){
   if(disposed)return;
   const dt=clamp((now-last)/1000,.001,.12);last=now;
   if(!g.room&&!g.lab&&g.paused&&B.pendingCount(live)){
    B.pump(live);perf?.plan();sync()
   }
   if(g.starting&&!g.editing&&!dialog&&!B.pendingCount(live))action(g.starting);
   if(!g.room&&!dialog&&!g.editing&&!g.paused&&g.s.win<0){
    acc+=dt*g.rate;
    let dirty=false;
    while(acc>=.05){
     if(g.lab&&g.breakRun&&g.s.time>=g.breakRun.next){
      const burst=g.breakRun;
      B.fire(g.s,g.s.u[1],g.s.u[5],true);
      burst.next=g.s.time+1.42;
      if(++burst.count===3)g.breakRun=null;
     }
     const start=perf?performance.now():0;
     if(replayPlay){
      while(replayPlay.idx<replayPlay.orders.length&&replayPlay.orders[replayPlay.idx].at<=live.time+1e-6){
       const e=replayPlay.orders[replayPlay.idx++];B.order(live,e.t,e.o);
      }
     }
     B.step(g.lab?g.s:live,.05,g.lab?false:g.auto?2:g.team?3:1);acc-=.05;dirty=true;
     if(perf)perf.step(performance.now()-start);
    }
    if(dirty)sync()
   }
   let x=Number(!!held.arrowright)-Number(!!held.arrowleft),z=Number(!!held.arrowup)-Number(!!held.arrowdown);
   if(!g.editing&&(x||z)){r.flight=-1;r.follow=-1;r.x+=(-x*Math.cos(r.angle)+z*Math.sin(r.angle))*r.d*dt*.68;r.z+=(x*Math.sin(r.angle)+z*Math.cos(r.angle))*r.d*dt*.68}
   const [x0,z0,x1,z1]=boundsFor(g.s.rules);
   r.x=clamp(r.x,x0+2,x1-2);r.z=clamp(r.z,z0+2,z1-2);
   if(g.s.win>=0&&!dialog&&!g.lab)finish();
   tour.frame();present(now,dt);perf?.sample(now);frame++;if(!session||session.manualFrame)raf=requestAnimationFrame(tick)
 }
 reset(config);
 if(url.has('cinema'))cinema(true);
 if(['high','low'].includes(url.get('quality')))g.quality=url.get('quality');
 const tools={g,P,B,f,view,action,hud,issue,choose,pickGroup,pickArmy,perf,reset};
 if(url.has('qa')&&!session)window.probe=tools;
 const start=()=>{last=performance.now();if(!session||session.manualFrame)raf=requestAnimationFrame(tick)};
 start.drawOnce=()=>{
  if(!campus())return f.draw(g,.001);
  const state={...r},v=g.s.u[g.team*g.s.rules.size+1];
  // Compile real street geometry first. A remote campus view alone misses
  // foliage, windows and all of the original road and close-up shaders.
  try{Object.assign(r,{x:v.x,z:v.z,flight:-1,follow:v.i,tracking:true,d:14,desired:14,tilt:.22,angle:v.yaw+.48});f.draw(g,.001)}
  finally{Object.assign(r,state)}
 };
 start.frame=tick;start.key=keydown;start.focus=()=>{if(view.commandFocus)view.landscape?.focus(view.commandFocus,view.commandFocus[3])};start.state=()=>({time:g.s.time,team:g.team,planning:g.planning,size:g.s.rules.size,selected:g.selected.length,air:g.s.air?.[g.air]||null,field:g.s.rules.field,mode:g.s.rules.mode,room:g.room?{code:g.room.code,phase:g.room.phase}:null});
 start.dispose=()=>{
  disposed=true;cancelAnimationFrame(raf);clearTimeout(handle);clearTimeout(retry);events.abort();lesson.end();drawHQ.editor.close();
  const ws=socket;socket=null;if(ws?.readyState===1)ws.send(JSON.stringify({type:'leave'}));ws?.close();perf?.dispose();hud.dispose();f.dispose?.();
  if(window.probe===tools)delete window.probe
 };
 return start
}
