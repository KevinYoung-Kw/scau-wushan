// Only consume the current seat's public snapshot. The inspector never calls
// the simulator, requests an opponent's view or guesses a hidden contact.
import {expanded,post} from './organization.js';
import {duty,jobs} from './specialty.js';
import {AT_QUEUE,MAKING_ROOM,AT_WATCH} from './marchSignals15.js';
import {actorReason16} from './actorIntent16.js';
import {routeNotice16} from './marchWatch15.js';
import {footStamina} from './spacing.js';
import {LETTERS} from './battlefield.js';
import {frontIds} from './breakthrough.js';
import {missionText,triggerText,stanceName} from './operations.js';
import {PROJECTS,buildTime} from './fieldworks.js';

export const own=(u,t)=>!!u&&u.t===t&&!u.hidden;
export const wave=u=>u.out?'out':u.dead?'waiting':'field';
export const number=n=>String(n).padStart(2,'0');
export const sign=u=>(u.t?'红':'蓝')+number(u.slot+1);
// A field shot can track a different squad from the selected one. Only
// fall back to the renderer for clients without explicit camera state.
export function viewTrack16(g,api){
 if(g.big||g.air>=0)return null;
 const w=g.viewSubject16===undefined?api?.watched?.():g.viewSubject16;
 if(!Number.isInteger(w?.i))return null;
 const u=g.s?.u?.[w.i];
 if(!own(u,g.team)||u.out||u.dead)return null;
 const j=Number.isInteger(w.j)&&w.j>=0&&livePoint(u,w.j,g.team)?w.j:null;
 return {i:w.i,j,name:sign(u)+(j===null?'':'·'+number(j+1)+'号')}
}
export const wing=r=>r.pace==='realism'?'营':expanded(r)?'连':'营';
export const unitName=(u,r)=>expanded(r)?post(u,r).replaceAll(' · ',' '):
 (u.army+1)+'营 '+(u.group%r.brigades+1)+'连 '+['侦察车','装甲车','步兵班','支援车'][u.k];
export const health=u=>Math.max(0,Math.min(100,Math.ceil(100*u.hp/(u.maxHp||1))));

export const seconds=n=>Math.max(0,Math.ceil(n-1e-6))+' 秒';
export const metres=n=>n<1&&n>0?'<1 米':Math.round(n)+' 米';
const radius=(p,z)=>Math.hypot(p.x-z.x,p.z-z.z);

function activity(f,speed){
 const pose=f&1024?'卧':f&512?'蹲':'站';
 // A firing flash is authoritative even if the next movement task has
 // already been assigned. Short strings must fit the 3-column roster.
 if(f&1)return [pose+'姿射击',f&2048?'掩护队友推进':'已开火','hot'];
 if(f&16)return ['紧急避险','正向安全位置转移','hot'];
 if(f&4)return ['施工','执行工事任务','go'];
 if(f&8)return ['接入','执行信标渗透任务','go'];
 if(f&32)return ['救护','支援附近伤员','go'];
 if(f&MAKING_ROOM)return [f&65536?'绕行归队':'侧移让行',f&65536?'正借旁侧空位绕行归队':'正在为通过的队员让出通路','go'];
 if(f&AT_QUEUE)return speed>.2?
  ['分散等候','正在前往分配的等候位置','go']:
  ['等候通行','队伍正在排队，留在等候位置','caution'];
 if(f&AT_WATCH)return [pose+'姿警戒','已到个人警戒位，观察周围','ready'];
 if(f&65536)return ['归队','脱离队形，正返回本班','caution'];
 if(f&128)return ['调整位置','调整观察和射击位置','caution'];
 if(f&8192)return [speed>.1?'匍匐前进':'卧倒','降低姿态通过接敌区','caution'];
 if(f&16384)return ['探身观察','在掩体边缘观察','ready'];
 if(f&64)return [pose+'姿瞄准',f&2048?'瞄准并掩护队友':'已瞄准，等待射击时机','hot'];
 if(f&4096)return ['交替推进','利用队友掩护向前移动','go'];
 if(f&2048)return [pose+'姿掩护','留在原位掩护队友','ready'];
 if(f&256)return [pose+'姿隐蔽','已到掩体，保持观察','ready'];
 if(f&2)return ['寻找掩体','正向掩体转移','caution'];
 return speed>.3?['随队移动','沿班组路线移动','go']:[pose+'姿观察','保持观察','quiet']
}

// A slow approach to a waiting place used to look identical to arrival.
// Correct these labels only when the actor reported an actual intent.
const specificAction16={
 q:['前往等候位','go'],Q:['等候通行','caution'],n:['归队选路','caution'],
 A:['归队受阻','caution'],R:['绕行归队','go'],T:['循迹归队','go'],J:['追赶本班','go'],
 G:['前往警戒位','go'],v:['避让车辆','go'],L:['纵队跟进','go'],K:['靠近掩体边','go'],
 D:['通过窄口','go'],S:['就近绕行','caution'],B:['等待选路','caution'],
 m:['循迹跟进','go'],P:['调整队形','go']
};

// packFoot is a dense list of *surviving* members, not a slot-indexed list.
// Return original slots so losses never move a player's selection.
export function roster(u,r,t){
 if(!own(u,t)||u.dead||u.out||!u.foot?.length)return [];
 const a=u.foot,rows=Array(u.cap).fill(null);
 for(let k=0;k+6<a.length;k+=7){
  const j=a[k],flags=a[k+6],speed=a[k+4]/10;
  if(j<0||j>=u.cap||!Number.isInteger(j))continue;
  const intent=actorReason16(u,j,t),detail=intent&&specificAction16[u.intent16[j]];
  const [observed,fallback,color]=activity(flags,speed);
  const action=detail?detail[0]:observed,tone=detail?detail[1]:color,why=intent||fallback;
  rows[j]={j,x:a[k+1]/100,z:a[k+2]/100,yaw:a[k+3]/100,speed,hp:a[k+5],flags,
   leader:!!(flags&32768),stamina:footStamina(flags),job:jobs[duty(u,j,r)],action,why,tone}
 }
 return rows
}
export const manJob=(u,j,r)=>jobs[duty(u,j,r)];
export function livePoint(u,j,t){
 if(!own(u,t)||u.out||u.dead)return;
 if(j<0)return u;
 const a=u.foot;
 for(let i=0;i+6<a?.length;i+=7)if(a[i]===j){
  const x=a[i+1]/100,z=a[i+2]/100,flags=a[i+6],b=u.priorFoot;
  for(let k=0;k+6<b?.length;k+=7)if(b[k]===j){
   const q=1-(u.footTime??1),dx=b[k+1]/100-x,dz=b[k+2]/100-z;
   if(dx*dx+dz*dz<3.2**2)return {x:x+dx*q,z:z+dz*q,flags};
   break
  }
  return {x,z,flags}
 }
}

export function routeLength(u){
 let total=0,x=u.x,z=u.z;
 for(const [X,Z] of u.path||[]){total+=Math.hypot(X-x,Z-z);x=X;z=Z}
 return total
}

// Only a published path measures travel. Never substitute a straight line
// to a sector centre or give an unplanned reinforcement a zero-metre leg.
export function scopeRoutes16(s,units,team,planning=false){
 const empty={line:'',detail:''};
 if(team!==0&&team!==1)return empty;
 const groups=new Map(),all=[];
 let pending=0,blocked=0,unset=0;
 for(const u of units){
  if(!own(u,team)||u.out||u.dead||u.paused15)continue;
  if(u.pending||u.replanning&&!u.path?.length){pending++;continue}
  if(u.routeFailed||u.blocked15){blocked++;continue}
  const distance=u.path?.length?routeLength(u):NaN;
  if(!Number.isFinite(distance)){unset++;continue}
  const z=s.tasks?.[u.i]?.zone;
  const name=Number.isInteger(z)&&s.zones?.[z]&&LETTERS[z]||'机动';
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(distance);all.push(distance)
 }
 // Match the drawer's metre rounding. Keep mixed fronts on a single line,
 // with the full breakdown available in the existing dispatch control.
 const span=values=>{
  const lo=metres(Math.min(...values)),hi=metres(Math.max(...values));
  return values.length+'队 '+(lo===hi?lo:lo.replace(/ 米$/,'')+'–'+hi)
 };
 const other=[pending&&pending+'队选路中',blocked&&blocked+'队受阻',unset&&unset+'队暂无路线'].filter(Boolean);
 if(!all.length)return other.length?{line:other.join(' · '),detail:''}:empty;
 const names=[...groups.keys()].sort();
 const target=names.length<=2?names.join('/'):'多目标';
 const extra=other.length>1?(pending+blocked+unset)+'队未计':other[0];
 const prefix=extra?(planning?'计划':'余程'):(planning?'计划路程':'本段余程');
 const group=extra&&(!/^[A-I](\/[A-I])?$/.test(target))?'':target+' ';
 const range=prefix+'　'+group+span(all);
 const detail=names.map(k=>k+' '+span(groups.get(k)));
 return {line:extra?range+' · '+extra:range,detail:['按当前路线至本段终点计算，不含后续站。',...detail,...other].join('\n')}
}

// Use observed *route progress* per simulation second. A turn, an interrupted
// route, a stalled column, a changed destination or a sample gap invalidates it.
export function makeETA(){
 let samples=[],last='';
 function reset(){samples=[];last=''}
 function sample(s,u,distance=routeLength(u)){
  if(u.dead||u.out||u.pending||u.wait>.35||u.paceHold||u.routeFailed||u.regroup||
   u.engage>=0||u.contact>=0||u.v<.3||!u.path?.length||!Number.isFinite(distance)||distance<3){
   reset();return
  }
  const key=u.i+'/'+u.mode+'/'+u.path.at(-1).join('/'),now=s.time;
  const prev=samples.at(-1);
  if(key!==last||prev&&(now<prev.at||now-prev.at>1.5||distance>prev.distance+.2))reset();
  last=key;
  if(!samples.length||now-samples.at(-1).at>=.3)samples.push({at:now,distance});
  while(samples.length>2&&now-samples[1].at>=4)samples.shift();
  const first=samples[0],end=samples.at(-1),dt=end.at-first.at;
  if(dt<2||samples.length<4)return;
  const speed=(first.distance-end.distance)/dt;
  if(speed<.4||Math.abs(speed-u.v)>.25*speed)return;
  for(let i=1;i<samples.length;i++){
   const a=samples[i-1],b=samples[i];
   if(Math.abs((a.distance-b.distance)/(b.at-a.at)-speed)>.35*speed)return
  }
  const result=distance/speed;
  if(result<=600)return Math.ceil(result)
 }
 return {sample,reset}
}

export function zoneState(s,z){
 if(!z)return;
 const key=LETTERS[z.i],hold=s.rules.holdTime||1,bar=z.bar||0;
 if(z.secured)return {key,label:'蓝方已稳固',tone:'ready',value:1};
 if(z.closed>s.time)return {key,label:'封锁 '+seconds(z.closed-s.time),tone:'caution',value:0};
 if(s.rules.mode==='eliminate'||s.rules.mode==='rotate'&&s.activeZone!==z.i||
  s.battle&&!frontIds(s.battle.phase).includes(z.i))return {key,label:'非当前目标',tone:'quiet',value:0};
 if(s.battle&&z.team===0){
  const held=Math.floor(z.held||0);
  return {key,label:(z.contest?'争夺中 · ':'')+'蓝方稳固 '+held+'/'+hold+' 秒',tone:z.contest?'hot':'go',value:held/hold}
 }
 const side=bar>0?'蓝':bar<0?'红':'';
 const owner=z.team===0?'蓝方控制':z.team===1?'红方控制':'中立';
 return {key,label:(z.contest?'争夺中':owner)+(side?' · '+side+' '+Math.floor(Math.abs(bar)*100)+'%':''),
  tone:z.contest?'hot':bar>0?'blue':bar<0?'red':'quiet',value:Math.abs(bar)}
}

export function objectiveInfo(s,u,t){
 if(!own(u,t))return;
 const task=s.tasks?.[u.i],op=s.battle?.op;
 const id=u.infil&&op?.id===u.i?op.zone:task?.kind==='focus'?s.activeZone:task?.zone;
 const z=s.zones[id]||s.zones[u.claimZone];
 if(!z)return;
 const zone={...zoneState(s,z),z};
 if(u.dead||u.out)return zone;
 const r=s.rules.radius,foot=s.battle&&u.foot?.length;
 let inside=0,nearest=Infinity;
 if(foot){
  for(let i=0;i+6<u.foot.length;i+=7){
   const d=Math.hypot(u.foot[i+1]/100-z.x,u.foot[i+2]/100-z.z);
   if(d<r)inside++;
   nearest=Math.min(nearest,d)
  }
 }else{nearest=radius(u,z);inside=Number(nearest<r)}
 const count=u.claimZone===z.i?u.occupying||0:0;
 let where=inside?(foot?'圈内 '+inside+' 人':'已入圈'):'距圈 '+metres(nearest-r);
 if(s.battle&&inside){
  if(u.infil)where+=' · 渗透中';
  else if(z.secured)where+=' · 已稳固';
  else if(z.closed>s.time)where+=' · 封锁中';
  else if(s.rules.mode!=='rotate'||s.activeZone===z.i)
   where+=count?(foot?' · 计入 '+count+' 人':' · 计入占领'):' · 未计入占领'
 }
 return {...zone,inside,count,where}
}

export function assignment(s,u,t){
 if(!own(u,t))return '';
 const task=s.tasks?.[u.i];
 if(u.jobSite)return '施工';
 if(u.infil)return '渗透';
 if(task){
  const letter=LETTERS[task.zone];
  if(task.duty)return (letter?letter+' ':'')+task.duty;
  return missionText(task)
 }
 return u.aa?'专职防空':u.stance==='scout'?'侦察':u.stance==='guard'?'转防':
  ({move:'机动',push:'推进',return:'归建',breach:'破障',target:'锁定'})[u.mode]||'待命'
}

export function trafficStatus(u,team,route=routeNotice16(u,team)){
 if(!u||u.dead||u.out||u.hidden||u.pending||u.paused15||team!=null&&u.t!==team)return '';
 const phase=u.t===team&&u.command16?.state;
 if(phase==='signal'||phase==='engage')return '';
 if(phase==='retry')return '重选路线';
 if(u.routeFailed)return u.replanning?'重选路线':'前路受阻';
 if(!u.path?.length||u.engage>=0||u.paceHold==='contact')return '';
 if(u.paceHold==='bypass')return '绕行';
 if(u.paceHold==='queue'||phase==='queue')return u.v>.1?'跟队缓行':'等待让行';
 if(u.wait>.35)return u.v>.1?'缓行':'等待通路';
 return route?.state||''
}
function trafficReason(u,state,route){
 if(state==='重选路线')return route?.note||'正重新找路，原命令保留';
 if(u.routeFailed)return route?route.note+' · 请另选位置':'没有找到通路，请另选位置';
 if(state==='绕行'&&!route)return '已改走其他通路，目的地不变';
 // The guide can stop while other members are rounding the corner.
 if(u.foot?.length){
  let walking=0;
  for(let j=4;j<u.foot.length;j+=7)if(u.foot[j]>2)walking++;
  if(walking)return route?route.note+' · 仍有 '+walking+' 人移动':'班内仍有 '+walking+' 人移动，按队列通过';
 }
 if(route)return route.note;
 if(state==='等待让行'||state==='跟队缓行')return '给前队留出空间，通路腾空后继续';
 return '正在调整位置，原命令保留'
}

export function decision(s,u,t,planning=false){
 if(!own(u,t))return;
 const task=s.tasks?.[u.i],zone=s.zones[task?.zone],phase=u.command16?.state;
 const moving=u.v>.1&&u.path?.length,route=routeNotice16(u,t),traffic=trafficStatus(u,t,route);
 let state,why,tone;
 if(u.out)return {state:'已退场',why:'该分队已退出本局',tone:'quiet'};
 if(u.dead){
  if(u.later15)return {state:u.paused15?'预令暂停':'入场接令',why:(u.heldBack?'等待进场名额':'等待梯队入场')+(u.paused15?'，到场后待命':'，到场后按令出发'),tone:'quiet'};
  if(u.heldBack)return {state:'梯队待命',why:'等待空出的进场名额',tone:'caution'};
  return {state:u.entry?'等待进场':'等待补员',why:'约 '+seconds(u.dead)+'后尝试进场',tone:'quiet'}
 }
 if(u.blocked15)return {state:'接令受阻',why:'入场后的途经点受阻，请在令簿改站',tone:'hot'};
 if(u.paused15)return {state:'余程暂停',why:'已保留行军令，可在令簿中续行',tone:'caution'};
 if(u.pending){
  state='规划路线';why=route?.note||'正在寻找可通行的路线';tone='caution'
 }else if(traffic&&(u.routeFailed||!planning)){
  state=traffic;why=trafficReason(u,state,route);tone=u.routeFailed&&!u.replanning?'hot':'caution'
 }else if(planning){
  state=task||u.path?.length?'已部署':'等待命令';why='开战后执行当前部署';tone='quiet'
 }else if(phase==='signal'){
  state='等待联络';why='队员距班标过远，暂缓推进并重新集结';tone='caution'
 }else if((u.paceHold==='contact'||phase==='engage')&&!moving){
  state='接敌停步';why='接触后暂缓推进，队员就地掩护';tone='hot'
 }else if(u.stance==='scout'&&u.contact>=0){
  state=moving?'拉开距离':'侦察上报';why='保持观察，侦察时不主动开火';tone='ready'
 }else if(u.engage>=0){
  state=moving?'接敌推进':'正在交火';why=moving?'保持接触，继续靠近目标':'发现目标，暂停行军并交战';tone='hot'
 }else if(u.infil&&s.battle?.op?.id===u.i){
  state=s.battle.op.state;why='侦察员持续接入 8 秒后完成';tone='go'
 }else if(u.jobSite){
  const site=s.sites?.find(b=>b.team===t&&b.id===u.jobSite);
  state=site?.state||'工程任务';why=site?.paused?'施工暂停，等待人员就位':'派工班负责建造工事';tone='go'
 }else if(u.regroup){
  state='集结中';why='等待本队集结';tone='caution'
 }else if(u.mode==='breach'){
  state='破障中';why='正在瞄准指定障碍';tone='go'
 }else if(u.mode==='target'){
  state='锁定目标';why='等待进入有效射界';tone='caution'
 }else if(u.path?.length){
  state=!moving?'准备机动':u.mode==='return'?'归建':u.mode==='push'?'推进':'机动';
  why=route?.note||(u.mode==='return'?'返回出发位置':u.mode==='move'?'沿指定路线机动':task?.duty?'按分工前往指定位置':'沿路线推进，遇敌交战');tone='go'
 }else if(u.aa){
  state='专职防空';why='专注防空，不攻击地面目标';tone='ready'
 }else if(task?.duty==='留守'){
  state='就地留守';why='稳固点由留守小组接管';tone='ready'
 }else if(u.stance==='guard'||task?.guard){
  state='就地固守';why='保持防守姿态，利用附近掩体';tone='ready'
 }else if(u.claimZone!=null&&u.occupying){
  state='占领中';why='已进入有效范围，计入据点控制';tone='ready'
 }else if(task?.kind==='reserve'){
  state='预备待命';why='保留机动能力，等待后续命令';tone='quiet'
 }else if(task?.duty){
  state=task.duty==='入点'?'目标警戒':task.duty+'待命';
  why=({支援:'在外围提供支援',侧翼:'掩护进点部队侧翼',接替:'等待前队需要接替'})[task.duty]||'按当前分工保持位置';tone='ready'
 }else if(zone&&radius(u,zone)<s.rules.radius){
  state='目标警戒';why='保持位置，等待控制权变化';tone='ready'
 }else if(phase==='hold'){
  state='原地驻守';why='按令守住当前位置';tone='ready'
 }else if(phase==='arrived'){
  state='行程结束';why='已完成本次机动，等待下一步命令';tone='ready'
 }else if(phase==='cancel'){
  state='已撤令';why='等待新的任务';tone='quiet'
 }else if(u.stance==='scout'){
  state='保持观察';why='侦察时不主动开火';tone='ready'
 }else{
  state='原地待命';why=task?'等待后续机动':'没有机动任务';tone='quiet'
 }
 return {state,why,tone}
}

export function jobInfo(s,u,t){
 if(!own(u,t))return;
 const a=s.tasks?.[u.i],plan=s.plans?.[u.i];
 if(u.infil&&s.battle?.op?.id===u.i){
  const op=s.battle.op;
  return {name:LETTERS[op.zone]+' 信标 · '+op.state,value:op.progress/8,label:'接入 '+Math.floor(op.progress)+'/8 秒'}
 }
 const b=u.jobSite&&s.sites?.find(v=>v.team===t&&v.id===u.jobSite);
 if(b&&PROJECTS[b.kind]){
  const total=buildTime(b.kind,s.rules);
  return {name:PROJECTS[b.kind].name+' · '+b.state,value:b.progress/total,label:'施工 '+Math.floor(b.progress)+'/'+total+' 秒'}
 }
 if(a?.until)return {name:'限时增援 · '+seconds(a.until-s.time)+'后归建'};
 if(plan)return {name:plan.phase===1?'第一阶段 · '+triggerText(plan.trigger)+'后转为'+missionText(plan.second):'第二阶段 · '+missionText(plan.second)};
 return {name:a?.reason||'',stance:stanceName[u.stance]||''}
}
