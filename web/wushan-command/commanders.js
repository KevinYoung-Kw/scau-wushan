import {isCampus,pointsFor,frontFor,LETTERS,sectorsFor,provinces} from './battlefield.js';
import {equipment,names,call} from './sim.js';
import {DOCTRINES,validDoctrine} from './tactics.js';
import {directorAAR} from './wargame.js';
import {taskName,sectors} from './directives.js';
import {rules} from './rules.js';
import './commanders.css';
import {$,mount,roomsEnabled,activeMenu} from './dom.js';
import {assetURL} from './assets.js';
import {stanceName,triggerText} from './operations.js';
import {planner,describe} from './phase.js';
import {savedSeat} from './seat.js';
const teams=['蓝方','红方'], objective=['湖西环岛','三教路口','图书馆西'];
const types={control:'三点争夺',rotate:'轮换焦点',eliminate:'全歼演习'};
const desc={control:'控制据点，每个无争夺的据点每秒积 1 分，先得 150 分获胜。',rotate:'每 45 秒切换一次计分点。仅当前焦点有效，先得 90 分获胜。',eliminate:'全程没有补员。让对方所有分队退出，或在时限内取得更多击退。'};
const fmt=t=>[Math.floor(t/60),Math.floor(t%60)].map(v=>String(v).padStart(2,'0')).join(':');
const text=(id,v)=>{const el=$(id);if(el.textContent!==v)el.textContent=v};
export function initial(){
 const q=new URLSearchParams(location.search);
 const cfg={...rules({field:q.get('field')==='lake'||q.has('lab')||q.has('breach')?'lake':'campus',mode:q.get('mode'),size:+q.get('size')||(q.get('field')==='lake'||q.has('lab')||q.has('breach')?12:48),difficulty:q.get('difficulty'),exercise:q.get('exercise')||'real'}),team:q.get('side')==='red'?1:0,doctrine:validDoctrine(q.get('doctrine')),exercise:q.get('exercise')||'real'};
 for(const key of ['tutorial','joint','front','strike','air','tour','demo','lab','breach','play','join','host','qa'])if(q.has(key)&&!q.has('menu'))return {...cfg,entry:key};
 return null
}
function blueprint(cfg){
 const canvas=$('planImage'),ctx=canvas.getContext('2d'),map=new Image();
 function draw(){
  if(!canvas.isConnected||!map.naturalWidth)return;
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const px=Math.min(devicePixelRatio,1.75);canvas.width=Math.round(w*px);canvas.height=Math.round(h*px);ctx.scale(px,px);
  const r=rules(cfg);
  if(isCampus(r)){
   const k=Math.min(w*.98/3200,h*.81/1984),cx=w*.5,cy=h*.445;
   const pt=(x,z)=>[cx+x*k,cy+(z+160)*k];
   ctx.fillStyle='#162018';ctx.fillRect(0,0,w,h);
   ctx.save();ctx.globalAlpha=.92;ctx.drawImage(map,...pt(-1600,-1152),3200*k,1984*k);ctx.restore();
   const fade=ctx.createLinearGradient(0,cy-k*992,0,cy+k*992);
   for(const [n,c] of [[0,'#162018'],[.17,'#1a261c40'],[.69,'#141f1620'],[1,'#162018']])fade.addColorStop(n,c);
   ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
   const [gx0,gy0]=pt(-1600,-1152),[gx1,gy1]=pt(1600,832),gw=(gx1-gx0)/16,gh=(gy1-gy0)/10;
   ctx.strokeStyle='rgba(229,197,115,0.24)';ctx.lineWidth=1;
   for(let i=0;i<=16;i++){ctx.beginPath();ctx.moveTo(gx0+i*gw,gy0);ctx.lineTo(gx0+i*gw,gy1);ctx.stroke()}
   for(let j=0;j<=10;j++){ctx.beginPath();ctx.moveTo(gx0,gy0+j*gh);ctx.lineTo(gx1,gy0+j*gh);ctx.stroke()}
   ctx.fillStyle='rgba(24,34,26,0.92)';ctx.fillRect(gx0,gy0-18,gx1-gx0,18);ctx.fillRect(gx0-20,gy0,20,gy1-gy0);
   ctx.strokeStyle='rgba(200,162,74,0.65)';ctx.strokeRect(gx0,gy0-18,gx1-gx0,18);ctx.strokeRect(gx0-20,gy0,20,gy1-gy0);
   ctx.fillStyle='#e5c573';ctx.font='700 10px Consolas,monospace';ctx.textAlign='center';ctx.textBaseline='middle';
   for(let i=0;i<16;i++)ctx.fillText('ABCDEFGHIJKLMNOP'[i],gx0+(i+0.5)*gw,gy0-9);
   for(let j=0;j<10;j++)ctx.fillText(String(j+1),gx0-10,gy0+(j+0.5)*gh);
   ctx.textAlign='center';ctx.textBaseline='middle';
   for(const [i,str] of provinces.entries()){
    const x=pt([-960,0,1100][i],0)[0];ctx.fillStyle='#bbd6df';ctx.font='600 13px Microsoft YaHei';ctx.fillText(str,x,Math.max(68,cy-940*k))
   }
   for(let t=0;t<2;t++)for(const [i,[a,b,c,d]] of sectorsFor(r,t).entries()){
    const [x,y]=pt((a+c)/2,(b+d)/2),col=t?'#ff9a88':'#76dcff';
    ctx.fillStyle=col+'29';ctx.strokeStyle=col;ctx.setLineDash([4,3]);ctx.fillRect(...pt(a,b),(c-a)*k,(d-b)*k);ctx.strokeRect(...pt(a,b),(c-a)*k,(d-b)*k);ctx.setLineDash([]);
    ctx.fillStyle='#19241b';ctx.fillRect(x-19,y-10,38,20);ctx.fillStyle=col;ctx.font='600 12px Microsoft YaHei';ctx.fillText((t?'红':'蓝')+(i+1)+'军',x,y)
   }
   for(const [i,[a,b,label]] of pointsFor(r).entries()){
    const [x,y]=pt(a,b);ctx.fillStyle='#ffeab8';ctx.beginPath();ctx.arc(x,y,4.3,0,7);ctx.fill();
    const sign=([0,3,5,7].includes(i)?-1:1),v=x+sign*43;
    ctx.fillStyle='#1e2b21ed';ctx.fillRect(v-36,y-10,72,20);ctx.fillStyle='#f4dda5';ctx.font='600 11px Microsoft YaHei';ctx.fillText(LETTERS[i]+' '+label,v,y)
   }
   return
  }
  const k=Math.min(w/390,h/295),x=w*.5-1000*k,y=h*.49-1024*k;
  ctx.fillStyle='#162018';ctx.fillRect(0,0,w,h);ctx.globalAlpha=.76;ctx.drawImage(map,x,y,3200*k,1984*k);ctx.globalAlpha=1;
  ctx.strokeStyle='#b2dbea2e';ctx.lineWidth=1;
  for(let i=0;i<w;i+=k*40){ctx.beginPath();ctx.moveTo(i,0);ctx.lineTo(i,h);ctx.stroke()}
  for(let i=0;i<h;i+=k*40){ctx.beginPath();ctx.moveTo(0,i);ctx.lineTo(w,i);ctx.stroke()}
  const fade=ctx.createLinearGradient(0,0,0,h);fade.addColorStop(0,'#121a14a6');fade.addColorStop(.38,'#1e2a2012');fade.addColorStop(.68,'#17211920');fade.addColorStop(1,'#121a14ee');ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
  const line=(x,z,n,c='#ecf6f4')=>{ctx.textAlign='center';ctx.fillStyle=c;ctx.font='bold 13px Microsoft YaHei';ctx.shadowColor='#000';ctx.shadowBlur=4;ctx.fillText(n,w*.5+x*k,h*.49+z*k);ctx.shadowBlur=0};
  line(-99,66,'第三教学楼');line(103,109,'图书馆');line(84,-105,'宁荫湖');
  for(const [side,c] of [[0,'#83e2ff'],[1,'#ff9d88']]){
   const [a,b,d,e]=sectors[side],X=w*.5+((a+d)/2+600)*k,Y=h*.49+((b+e)/2+128)*k;
   const dx=(d-a)*k,dy=(e-b)*k;
   ctx.fillStyle=c+'22';ctx.strokeStyle=c;ctx.lineWidth=1.5;ctx.setLineDash([4,5]);ctx.fillRect(X-dx/2,Y-dy/2,dx,dy);ctx.strokeRect(X-dx/2,Y-dy/2,dx,dy);ctx.setLineDash([]);
   ctx.fillStyle='#18231aea';ctx.fillRect(X-43,Y-13,86,26);ctx.fillStyle=c;ctx.font='bold 12px Microsoft YaHei';ctx.fillText(teams[side]+'部署区',X,Y+4)
  }
  if($('prep').dataset.mode!=='eliminate')for(let [i,dx,dz] of [[0,4,-64],[1,0,-2],[2,6,63]]){
    let X=w*.5+dx*k,Y=h*.49+dz*k;ctx.save();ctx.translate(X,Y);ctx.strokeStyle='#ffdc8a';ctx.fillStyle='#ffdc8a18';ctx.beginPath();ctx.arc(0,0,20*k,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.rotate(Math.PI/4);ctx.fillStyle='#1d2b20';ctx.fillRect(-12,-12,24,24);ctx.strokeRect(-12,-12,24,24);ctx.restore();ctx.fillStyle='#ffdf96';ctx.font='bold 15px Consolas';ctx.fillText('ABCDEFGHI'[i],X,Y+5);
  }
 }
 map.onload=draw;map.src=assetURL('radar.webp');const observer=new ResizeObserver(draw);observer.observe(canvas);return {draw,stop:()=>observer.disconnect()}
}
export function menu(current,canBack=false){
 const cfg={size:48,field:'campus',mode:'control',difficulty:'normal',team:0,doctrine:'balanced',exercise:'real',...current};
 const box=document.createElement('section');box.id='prep';box.dataset.mode=cfg.mode;
 const buttons=(kind,items)=>'<div class="choices" data-setting="'+kind+'">'+items.map(([value,label])=>'<button data-value="'+value+'">'+label+'</button>').join('')+'</div>';
 box.innerHTML='<article>'+
 '<div class="prepLogo"><svg viewBox="0 0 38 38" width="26" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 2 34 10V28L19 36 4 28V10Z M8 24 17 12 25 24 M20 17 24 11 31 24 M12 28H28"/></svg> 五山兵棋 <small>演习代号 · 宁荫 26</small></div>'+
 '<h1>实兵对抗通报</h1>'+
 '<div class="briefingCard">'+
  '<div class="bHead"><span>06:00 导演部电报</span><span>五山校区 · 全域实兵</span></div>'+
  '<p>昨夜大雨刚停，五山老校区晨雾未散。年度实兵对抗进入决战阶段。</p>'+
  '<p>蓝方合成旅已沿<strong>华山路、六一运动场、启林北</strong>展开，红方主力同期压向<strong>红满堂、紫荆桥、启林南</strong>。双方正围绕宁荫湖西、嵩山南口、启林桥西三处咽喉要道展开争夺。</p>'+
  '<p>本次演习实行<strong>实兵战损制</strong>——被击毁的装备立即退出战斗，不再复活。你现接管合成旅指挥权：下令三营沿战线推进，守住补给线，必要时呼叫直-20 与 F-16C 撕开突破口。</p>'+
 '</div>'+
 '<h3>指挥阵营与编制</h3>'+
 buttons('team',[[0,'蓝方旅长（北侧）'],[1,'红方旅长（南侧）']])+
 buttons('size',[[48,'合成旅 · 48 对 48'],[24,'轻型旅 · 24 对 24'],[16,'加强营 · 16 对 16']])+
 '<p id="forces"></p>'+
 '<h3>作战风格</h3>'+
 buttons('doctrine',Object.entries(DOCTRINES).map(([k,v])=>[k,v.name]))+
 '<p id="docDesc"></p>'+
 '<details class="moreOpt"><summary>更多演习设定（区域 / 难度 / 规则）</summary>'+
  buttons('field',[['campus','全校全域'],['lake','宁荫湖短局']])+
  buttons('mode',Object.entries(types))+
  buttons('exercise',[['real','实兵战损（无复活）'],['standard','连续补员']])+
  buttons('difficulty',[['easy','入门对手'],['normal','标准对手'],['hard','挑战对手']])+
  '<p id="brief"></p>'+
 '</details>'+
 '<div class="launch"><button id="frontHQ">接管旅部 · 立即开战</button><button id="startHQ">战前手绘部署</button></div>'+
 '<div class="quick"><button id="hostHQ">双人局域网对抗</button><button id="demoHQ">观看演习示范</button><button id="tutorHQ">基础引导</button>'+(canBack?'<button id="backHQ">返回当前演习</button>':'')+'</div>'+
 '</article>'+
 '<div class="preview"><canvas id="planImage"></canvas><div class="corner">五山实兵演习区 · 3.2 × 1.98 KM</div><div class="north">↑ N</div><div class="mapInfo"><span id="commander"></span><h2>五山实兵演习</h2><p id="mandate"></p></div></div>';
 mount(box);if(!roomsEnabled())$('hostHQ').remove();
 else if(savedSeat())text('hostHQ','联机 · 恢复席位');
 const chart=blueprint(cfg);
 function refresh(){
  const r=rules(cfg);box.dataset.mode=cfg.mode;
  for(const set of box.querySelectorAll('[data-setting]'))for(let b of set.children)b.setAttribute('aria-pressed',String(cfg[set.dataset.setting])===b.dataset.value?'true':'false');
  box.dataset.field=r.field;
  const subEl=box.querySelector('.sub');
  if(subEl)subEl.textContent=isCampus(r)?'五山校区　/　3.2 × 1.98 公里　·　15:00':'五山校区　/　宁荫湖演习　·　04:00';
  box.querySelector('.mapInfo h2').textContent=isCampus(r)?'五山全校战役':'宁荫湖演习';
  $('frontHQ').hidden=!isCampus(r)||r.mode!=='control';
  const control=isCampus(r)?'九点争夺':'三点争夺';
  box.querySelector('[data-value=control]').textContent=control;
  text('brief',isCampus(r)&&cfg.mode!=='eliminate'?(cfg.mode==='control'?'真实合成旅三线实兵对抗：先得 '+r.target+' 评估分或全歼对手获胜。':'每 90 秒轮换争夺要地，先得 300 分获胜。'):desc[cfg.mode]);
  text('forces','全场 '+(cfg.size*2)+' 支实编分队 · 每方 '+(cfg.size*3/4)+' 辆装甲战车 + '+cfg.size+' 名步兵 + 3 架航空器 · '+(r.stock?'预备补员 '+r.stock+' 次':'实兵战损制（无复活）'));
  const doc=DOCTRINES[validDoctrine(cfg.doctrine)];text('docDesc',doc.desc);
  text('commander',teams[cfg.team]+'合成旅长　/　'+doc.name);text('mandate','实编统辖 '+r.armies+' 个合成营、'+(r.size/4)+' 个合成连。先左键选营/连，再右键地图下达进攻/夺控命令。');
  chart.draw()
 }
 for(let set of box.querySelectorAll('[data-setting]'))set.onclick=e=>{const v=e.target.closest('button')?.dataset.value,k=set.dataset.setting;if(v!=null){cfg[k]=k==='size'||k==='team'?+v:v;refresh()}};
 refresh();
 return new Promise(resolve=>{
  activeMenu(()=>{chart.stop();box.remove();resolve({entry:'back'})});
  for(let [button,entry] of [['startHQ','play'],['hostHQ','room'],['tutorHQ','tutorial'],['demoHQ','tour'],['frontHQ','front'],['backHQ','back']]){
    if($(button))$(button).onclick=()=>{activeMenu(null);chart.stop();box.remove();resolve({...rules(cfg),entry,team:cfg.team,doctrine:validDoctrine(cfg.doctrine),exercise:cfg.exercise})}
  }
 })
}
function trendChart(history){
 if(!history||history.length<2)return '';
 const W=360,H=96,pad=12;
 const maxT=Math.max(1,history.at(-1).t),maxS=Math.max(10,...history.map(p=>Math.max(p.s0,p.s1)));
 const xy=(t,v)=>[pad+(t/maxT)*(W-pad*2),H-pad-(v/maxS)*(H-pad*2)].map(n=>n.toFixed(1)).join(',');
 const p0=history.map(p=>xy(p.t,p.s0)).join(' '),p1=history.map(p=>xy(p.t,p.s1)).join(' ');
 return '<div class="chartBox"><small>积分趋势 · 蓝方 vs 红方</small><svg viewBox="0 0 '+W+' '+H+'" aria-label="积分趋势图">'+
  '<line x1="'+pad+'" y1="'+(H-pad)+'" x2="'+(W-pad)+'" y2="'+(H-pad)+'" stroke="#8fc0d440" stroke-width="1"/>'+
  '<line x1="'+pad+'" y1="'+(H/2)+'" x2="'+(W-pad)+'" y2="'+(H/2)+'" stroke="#8fc0d426" stroke-dasharray="3 3" stroke-width="1"/>'+
  '<polyline fill="none" stroke="#62d4ff" stroke-width="2" points="'+p0+'"/>'+
  '<polyline fill="none" stroke="#ff8569" stroke-width="2" points="'+p1+'"/>'+
  '</svg></div>';
}
function mvpBoard(s){
 const list=[...(s.mvp||[])].sort((a,b)=>b.kills-a.kills||b.vet-a.vet).slice(0,4);
 if(!list.length)return '';
 return '<div class="mvpBox"><small>本局荣誉分队（MVP）</small><div class="mvpList">'+list.map(r=>{
  const star=r.vet>=2?' ★★':r.vet>=1?' ★':'';
  return '<span class="'+(r.t?'red':'blue')+'">'+call(r)+' '+equipment[r.k].name+star+' · 击退 '+r.kills+'</span>';
 }).join('')+'</div></div>';
}
function aarCritique(s,t){
 const list=directorAAR(s,t);
 if(!list.length)return '';
 return '<div class="aarBox"><small>导演部实兵复盘讲评（AAR）</small>'+list.map(x=>'<p>'+x+'</p>').join('')+'</div>';
}
export function report(s,t){
 const a=s.stats[t],b=s.stats[1-t],pair=(label,k)=>'<div><strong>'+a[k]+'</strong><span>'+label+'</span><strong>'+b[k]+'</strong></div>';
 const docA=DOCTRINES[validDoctrine(s.doctrines?.[t])].name,docB=DOCTRINES[validDoctrine(s.doctrines?.[1-t])].name;
 const lines=[...s.timeline,...(s.commandLog||[]).map(a=>({...a,text:'我方　'+a.text}))].sort((a,b)=>a.at-b.at).map(e=>'<p><time>'+fmt(e.at)+'</time>'+e.text+'</p>').join('');
 return '<div class="review"><small>'+(isCampus(s.rules)?'跨越 · 五山实兵对抗演习':'宁荫湖演习')+'　·　'+fmt(s.time)+'</small><h2>'+(s.win===2?'演习战平':s.win===t?'演习获胜':'演习失利')+'</h2><p>'+s.reason+'</p>'+aarCritique(s,t)+'<div class="compare"><div><b>'+teams[t]+' · '+docA+'</b><span>演习评估</span><b>'+teams[1-t]+' · '+docB+'</b></div><div class="result"><strong>'+Number(s.score[t].toFixed(0))+'</strong><span>—</span><strong>'+Number(s.score[1-t].toFixed(0))+'</strong></div>'+'<div><strong>'+s.kills[t]+'</strong><span>击毁分队</span><strong>'+s.kills[1-t]+'</strong></div>'+pair('夺控要点','captures')+pair('侦察上报','reports')+pair('地面射击','shots')+(isCampus(s.rules)?pair('航空投放','drops')+pair('直升机击毁','airKills')+pair('防空拦截','intercepts'):'')+'</div>'+trendChart(s.history)+mvpBoard(s)+'<div class="milestones">'+lines+'</div></div>';
}
export function headquarters(g,api){
 const {order,choose,pickGroup,pickArmy,action}=api;
 const h=document.createElement('aside');h.id='hq';$('hud').append(h);
 const buttons=pointsFor({field:'campus'}).map(([, ,name],i)=>'<button id="task'+i+'" title="派遣至'+name+'"><b>'+'ABCDEFGHI'[i]+'</b>'+name+'</button>').join('');
 const armies=Array.from({length:3},(_,i)=>'<section class="army"><button class="armyName" id="army'+i+'"><strong>第 '+(i+1)+' 合成营</strong><small></small></button><div class="wingGrid">'+[0,1,2,3].map(j=>'<button class="sub" id="wing'+i+j+'"><b>'+(j+1)+'连</b><span></span><i></i></button>').join('')+'</div></section>').join('');
 h.innerHTML='<div class="hqTitle"><strong id="hqSide"></strong><button id="reservePick" title="选中全部预备队 · P">预备 0</button><button id="hqAll">全旅 A</button></div><div id="hqStrength"></div><div id="orbat">'+armies+'</div>'+
 '<div class="hqTitle" id="subjectRow"><strong id="picked"></strong><button id="reposition" title="单选分队后，在部署区调整出发点">调整阵地 B</button></div>'+
 '<div class="tasks" id="stances">'+Object.entries(stanceName).map(([key,v])=>'<button id="stance-'+key+'">'+v+'</button>').join('')+'</div>'+
 '<div class="tasks" id="taskZones">'+buttons+'</div>'+
 '<details class="advFold"><summary>预备与分阶段作战计划</summary><div class="tasks" id="taskAdjust"><button id="trackZone">随焦点转移</button><button id="reserve" title="保持待命，按 P 选取预备队">留作预备</button><button id="revoke" title="清除当前任务与计划，原地待命">撤销任务</button></div>'+
 '<div class="tasks" id="phaseActions"><button id="makePlan" title="编排两阶段行动 · L">分阶段计划</button><button id="advancePlan">执行二阶段</button><button id="unplan" title="只取消后续计划，继续执行当前阶段">解除计划</button></div></details>'+
 '<div id="briefLine"></div><div id="dispatches"><strong id="summary"></strong><div id="recent"></div></div><button id="ordersGo"></button>';
 const editor=planner(g,api);
 $('hqAll').onclick=()=>action('all');
 $('reservePick').onclick=()=>action('pickReserve');
 for(let i=0;i<3;i++){
  $('army'+i).onclick=e=>pickArmy(i,e.shiftKey);
  for(let j=0;j<4;j++)$('wing'+i+j).onclick=e=>pickGroup(i*g.s.rules.brigades+j,e.shiftKey);
  }
 for(let i=0;i<9;i++){
  $('task'+i).onclick=()=>order('assign',{kind:g.s.rules.mode==='eliminate'?'rally':'zone',zone:i});
 }
 const hints={assault:'沿任务路线前进，遇敌交战',scout:'发现敌方后停止、上报和拉开距离，保持静默',guard:'取消当前机动，就近寻找掩护警戒，保留后续阶段'};
 for(const k in hints){const b=$('stance-'+k);b.title=hints[k];b.onclick=()=>order('stance',{stance:k})}
 $('makePlan').onclick=editor.open;
 $('advancePlan').onclick=()=>order('advance');
 $('unplan').onclick=()=>order('unplan');
 $('reserve').onclick=()=>order('assign',{kind:'reserve'});$('trackZone').onclick=()=>order('assign',{kind:'focus'});
 $('revoke').onclick=()=>order('cancel');$('reposition').onclick=()=>action('deploy');$('ordersGo').onclick=()=>action('pause');
 function designation(s,u,goalOnly=false){
  if(u.out)return '退出';
  if(!goalOnly){
   if(u.dead)return '补员';
   if(u.routeFailed)return '受阻';if(u.pending)return '规划中';if(u.contact>=0)return '已发现';
   if(u.engage>=0)return '交战中';if(u.regroup)return '等候编队';
  }
  const task=s.tasks[u.i];
  if(task?.kind==='reserve')return task.guard?'固守':'预备';
  if(task?.until)return '增援 '+LETTERS[task.zone];
  if(task)return (u.stance==='scout'?'侦察 ':u.stance==='guard'?'固守 ':task.kind==='rally'?'集结 ':'驻控 ')+(task.kind==='focus'?'焦点':'ABCDEFGHI'[task.zone]);
  return u.path.length?'行军中':u.mode==='target'?'锁定中':u.stance==='scout'?'侦察':u.stance==='guard'?'固守':'待命'
 }
 let next=0;
 function draw(){
   const visible=g.air<0&&(g.big||g.commandView)&&!g.lab&&!g.cinema;
   h.hidden=!visible;
   if(!visible||performance.now()<next)return;
   next=performance.now()+100;editor.refresh();
   h.classList.toggle('red',g.team===1);h.classList.toggle('overlook',!g.big);
   const {s,team:t,selected}=g,r=s.rules,us=s.u.filter(u=>u.t===t),living=us.filter(u=>!u.dead),cars=living.filter(u=>u.k!==2).length;
   if(h.dataset.field!==r.field){
    h.dataset.field=r.field;
    for(let i=0;i<9;i++){
     const z=s.zones[i],b=$('task'+i);b.hidden=!z;
     if(z){b.innerHTML='<b>'+LETTERS[i]+'</b>'+z.name;b.title='派遣至'+z.name}
    }
   }
   const current=us.filter(u=>selected.includes(u.i)&&!u.out);
   const waiting=current.filter(u=>u.dead).length;
   const intact=Math.round(100*living.length/Math.max(1,us.length));
   text('hqSide',teams[t]+'合成旅指挥部');text('hqStrength','齐装 '+intact+'% · '+cars+' 战车 · '+(living.length-cars)*4+' 步兵'+(r.stock?' · 补 '+s.stock[t]:' · 实兵'));
   for(let i=0;i<3;i++){
    const el=$('army'+i),family=us.filter(u=>u.army===i);
    el.parentElement.hidden=!family.length;if(!family.length)continue;
    const active=family.filter(u=>!u.dead);
    el.parentElement.classList.toggle('picked',family.some(u=>selected.includes(u.i)));
    el.disabled=family.every(u=>u.out);
    const remaining=family.filter(u=>!u.out),plans=remaining.map(u=>s.plans[u.i]?.phase||0).filter(Boolean);
    const planned=plans.length?(plans.length<remaining.length?'部分计划':new Set(plans).size>1?'分阶段':plans[0]===1?'阶段 Ⅰ':'阶段 Ⅱ'):family.some(u=>u.routeFailed)?'受阻':active.some(u=>u.engage>=0)?'交战中':'';
    const label=el.querySelector('small'),caption=(planned||(isCampus(r)?provinces[frontFor(r,i)]:''))+'   '+active.length+'/'+family.length;
    if(label.textContent!==caption)label.textContent=caption;
    for(let j=0;j<4;j++){
     const b=$('wing'+i+j),unit=family.filter(u=>u.group===i*r.brigades+j);
     b.hidden=j>=r.brigades;if(b.hidden)continue;
     b.disabled=unit.every(u=>u.out);b.classList.toggle('selected',unit.some(u=>selected.includes(u.i)));
     const troops=unit.filter(u=>!u.out),tags=troops.map(u=>designation(s,u));
     const goals=new Set(troops.filter(u=>!u.dead).map(u=>designation(s,u,true)));
     const sub=b.querySelector('span'),tag=!tags.length?'退出':tags.includes('受阻')?'受阻':tags.includes('交战中')?'交战中':tags.includes('已发现')?'已发现':tags.includes('规划中')?'规划中':!goals.size?'补员':goals.size===1?[...goals][0]:'分头行动';
     if(sub.textContent!==tag)sub.textContent=tag;
     b.classList.toggle('fighting',['交战中','受阻','已发现'].includes(tag));
     b.title=unit.map(u=>call(u)+' · '+names[u.k]+' · '+designation(s,u)).join('\n');
     b.style.setProperty('--strength',Math.round(unit.reduce((v,u)=>v+u.hp/equipment[u.k].hp,0)/unit.length*100)+'%');
    }
   }
   text('picked','已选 '+current.length+' 队'+(waiting?' · 待补 '+waiting:''));$('trackZone').hidden=r.mode!=='rotate';$('reposition').hidden=!g.planning;
   $('subjectRow').classList.toggle('touchDeploy',g.planning&&current.length===1);
   text('reposition',innerWidth<=740?g.mode==='deploy'?'取消布阵':'调整出发点':'布阵 B');
   $('reposition').classList.toggle('selected',g.mode==='deploy');
   for(const k in hints){const b=$('stance-'+k),on=current.length>0&&current.every(u=>u.stance===k);
    b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on))}
   const plans=current.map(u=>s.plans[u.i]).filter(Boolean);
   const manual=plans.some(p=>p.phase===1&&p.trigger.kind==='manual');
   $('advancePlan').hidden=!manual;$('advancePlan').disabled=g.planning||s.time<=0;
   $('unplan').hidden=!plans.length;$('makePlan').disabled=!current.length;
   text('makePlan',plans.length?'调整计划':'分阶段计划　L');
   const p=plans[0],planText=p&&(plans.length!==current.length?plans.length+'/'+current.length+' 队有计划':plans.every(q=>q.id===p.id&&q.phase===p.phase)?p.phase===1?triggerText(p.trigger)+' → '+describe(p.second):'阶段 Ⅱ　'+describe(p.second):plans.length+' 队正在执行不同计划');
   const reserve=us.filter(u=>!u.out&&s.tasks[u.i]?.kind==='reserve'&&!s.tasks[u.i].guard).length;
   const stuck=current.filter(u=>!u.dead&&u.routeFailed).length;
   const label=g.room?.prepared[t]&&g.planning?'部署已确认，等待对方。':g.mode==='deploy'?'点己方虚线区内空闲路面。':g.room?.phase==='paused'?'等待对方恢复连接':stuck?stuck+' 队遇阻，可切换纵队或更改路线。':planText||(r.mode==='eliminate'?'点地标集结，或右键机动。':current.every(u=>u.stance==='scout')?'发现目标后停止并上报，不主动开火。':g.planning?'点据点分派任务，或编排两阶段计划。':'选中整军或旅，随时调整任务。');
   text('briefLine',label);$('briefLine').classList.toggle('important',!!planText||!!stuck);
   text('reservePick','预备 '+reserve);$('reservePick').disabled=!reserve;
   const busy=us.filter(u=>!u.out&&(s.tasks[u.i]||u.path.length||u.pending)).length;
   const alerts=living.filter(u=>u.engage>=0).length;
   const n=us.filter(u=>!u.out&&u.dead).length;
   text('summary',g.planning?'部署进度　'+busy+' / '+r.size+' 队已受命':'战况　交战 '+alerts+'　预备 '+reserve+'　待补 '+n);
   const log=g.planning?['待命 '+(r.size-busy)+' 队　·　预备 '+reserve+' 队','按 J 切旅，1–4 选单支分队。']:s.events.slice(0,3).map(ev=>fmt(ev.at)+'　'+ev.text);
   text('recent',log.join('\n')||'暂无战况通报');$('ordersGo').hidden=!!g.room&&!g.planning;
   text('ordersGo',g.room?g.room.prepared?.[t]?'取消准备':'确认部署 · 准备':g.starting?'规划行军路线…':g.planning?'开始军演　Space':g.paused?'继续推演　Space':'暂停下令　Space')
 }
 draw.editor=editor;
 return draw
}