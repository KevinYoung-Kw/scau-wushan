// SPDX-License-Identifier: MIT
import {$,mount,roomsEnabled,activeMenu,embedded} from './dom.js';
import {isCampus} from './battlefield.js';
import {rules} from './rules.js';
import {reviewSeconds16} from './seatDifficulty16.js';
import {areaTerms,siegeTerms,REINFORCE} from './matchRules16.js';
import {chapters,headcount,expanded} from './organization.js';
import {DOCTRINES,validDoctrine,doctrineFor} from './tactics.js';
import {savedSeat} from './seat.js';
import {terrain} from './terrainRevision.js';
import {gameMeta} from './save13.js';
import {campaignMenuHTML,bindCampaignMenu} from './campaign13.js';
import {briefingMap} from './lobbyMap.js';
import './lobby.css';

const modes={control:'九点争夺',rotate:'轮换焦点',eliminate:'全歼演习'};
const difficulties={easy:'入门',normal:'标准',hard:'挑战'};
const teams=['蓝方','红方'];
const svg=(path,size=24)=>`<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="1.6" aria-hidden="true">${path}</svg>`;
const emblem=svg('<path d="M16 1.6 29 8.8v14.4L16 30.4 3 23.2V8.8Z M5 21l8-13 10 15 M15.2 11.5 19 6l8 14 M10 23h11"/><path d="m10 19 3-5 3.5 5Z" fill="currentColor" stroke="none"/>',38);
const nodes=svg('<path d="M6 6H26V26H6ZM16 6V26M6 16H26" opacity=".45"/>'+Array.from({length:9},(_,i)=>`<circle cx="${6+i%3*10}" cy="${6+Math.floor(i/3)*10}" r="${i===4?3.6:2.15}" fill="currentColor" stroke="none"/>`).join(''),35);
const forward=svg('<path d="M3 4v24M16 4v24M29 4v24" stroke-dasharray="3 3" opacity=".5"/><path d="M1 16h5l5-6h6l6 6h6M6 16l5 6h6l6-6M24 11l5 5-5 5" stroke-width="2.3"/>',35);
const pennant=svg('<path d="M7 28V4M7 5h18l-5 7 5 7H7Z" fill="currentColor" stroke-width="2"/>',17);
const clock=svg('<circle cx="16" cy="17" r="11.5"/><path d="M12 2h8m-4 4V2m0 7v9l5 2M25 8l2-2"/>',22);
const sliders=svg('<path d="M3 8h7m5 0h14M3 16h15m5 0h6M3 24h5m5 0h16"/><circle cx="12.5" cy="8" r="2.5"/><circle cx="20.5" cy="16" r="2.5"/><circle cx="10.5" cy="24" r="2.5"/>',17);
const north=svg('<path d="M16 3 5 29l11-6 11 6Z"/><path d="M16 3v20L5 29Z" fill="currentColor"/>',22);
const expand=svg('<path d="M4 13V4h9m6 0h9v9m0 6v9h-9m-6 0H4v-9M12 16h8m-4-4v8" stroke-width="2.2"/>',19);
const compass=svg('<circle cx="16" cy="16" r="11"/><path d="M16 0v7m0 18v7M0 16h7m18 0h7M11 21l3-7 7-3-3 7Z" stroke-width="2"/>',25);
const play=svg('<path d="M5 6l10 10L5 26M16 6l10 10-10 10" stroke-width="3.2"/>',23);
const choices=(key,label,items)=>`<div class="choices" role="group" aria-label="${label}" data-setting="${key}">${items.map(([id,caption])=>`<button data-value="${id}">${caption}</button>`).join('')}</div>`;
const display=(id,value)=>{const el=$(id);if(el.textContent!==value)el.textContent=value};
const chapterHTML=best=>chapters.map((chapter,i)=>{
 const stars=Math.min(3,Math.max(0,best(i)));
 return `<button data-story="${i}" title="${chapter.goal} · ${chapter.size/16*138} 人"><small>0${i+1}<span>${stars?'★'.repeat(stars):chapter.limit/60+' 分钟'}</span></small><b>${chapter.name}</b></button>`
}).join('');

function layout(best,canBack){
 return `<article aria-label="演习设置">
 <header class="lobbyHeader">
  <div class="prepLogo">${emblem}<h1>五山兵棋</h1><small>战前部署 <i></i> R16</small></div>
  <div class="modePick" data-setting="format" role="group" aria-label="对战模式">
   <button data-value="conquest">${nodes}<span><strong>全图占点</strong><small>九点同时开放</small></span></button>
   <button data-value="breakthrough">${forward}<span><strong>分区攻防</strong><small>五区依次开放</small></span></button>
  </div>
 </header>
 <div class="lobbyScroll">
  <div class="lobbySetup">
   <h3><i>01</i>指挥阵营 <span id="commander"></span></h3>
   ${choices('team','指挥阵营',teams.map((name,i)=>[i,pennant+'<span>'+name+'</span>']))}
   <h3><i>02</i>每方编制 <span id="orderBrief"></span></h3>
   ${choices('size','每方编制',[156,60,48,32,16].map(n=>[n,'']))}
   <p id="forces"></p>
   <h3><i>03</i>作战风格</h3>
   ${choices('doctrine','作战风格',Object.entries(DOCTRINES).map(([k,v])=>[k,v.name]))}
   <p id="docDesc"></p>
   <details class="moreOpt">
    <summary>${sliders}<b>演习设置</b><span id="customSummary"></span></summary>
    ${choices('field','演习区域',[['campus','全校全域'],['lake','宁荫湖短局']])}
    ${choices('mode','胜负规则',Object.entries(modes))}
    ${choices('exercise','补员规则',[['real','实兵战损'],['standard','连续补员']])}
    ${choices('difficulty','对手难度',Object.entries(difficulties).map(([k,v])=>[k,v+'对手']))}
    <p id="brief"></p>
   </details>
  </div>
  <div class="storyPane" id="storyPane15">
   <h3>单人战役 <span>独立章节 ${chapters.filter((_,i)=>best(i)).length} / ${chapters.length}</span></h3>
   ${campaignMenuHTML()}
   <div class="r9story"><div>${chapterHTML(best)}</div></div>
  </div>
 </div>
 <footer class="lobbyTools">
  <button id="resumeSolo" hidden><b>继续上局</b><span></span></button>
  <div class="launch">
   <button id="startHQ">${compass}<span><b>手动部署</b><small></small></span></button>
   <button id="frontHQ">${play}<span><b></b><small></small></span></button>
  </div>
  <div class="quick"><button type="button" id="storyJump15" aria-controls="storyPane15">战役</button>${canBack?'<button id="backHQ">返回当前演习</button>':''}<button id="hostHQ">局域网对抗</button><button id="demoHQ">演习示范</button><button id="tutorHQ">基础引导</button></div>
 </footer>
 </article>
 <div class="preview" aria-label="作战简报">
  <div class="mapInfo">
   <div class="corner"><i></i><span id="fieldTitle"></span><button id="mapExpand15" type="button" aria-pressed="false" aria-controls="planImage">${expand}<span>展开地图</span></button></div>
   <div class="missionName"><h2></h2><div class="lobbyClock">${clock}<span id="clockCaption"></span><strong id="missionTime"></strong></div></div>
   <p id="mandate" aria-live="polite"></p>
  </div>
  <div class="mapPlate">
   <canvas id="planImage" role="img" aria-label="演习区部署示意图"></canvas>
   <span class="plateStatus" role="status">正在载入校园底图</span>
   <div class="north">N ${north}</div>
   <div class="legend"><span id="legendBlue"></span><span id="legendRed"></span></div>
   <div class="scale"><i></i><span></span></div>
  </div>
  <div class="lobbyAtlas">
   <div class="atlasHeading"><b id="atlasTitle"></b><div class="mapRevision">${terrain.revision?'<small id="terrainVersion" title="本局使用同版校园场景、地面与通路 · '+terrain.revision+'">'+(terrain.aerial?'地图':'地形简图')+' '+terrain.revision.slice(0,8).toUpperCase()+'</small>':''}</div><small>点选预览</small></div>
   <div class="atlasTabs" role="group" aria-label="战区预览"></div>
   <div class="atlasReadout" aria-live="polite"></div>
  </div>
 </div>`
}

function objective(r,t){
 if(r.operation==='siege'){
  const hold='稳固 '+r.holdTime+' 秒';
  return t?'拖至本区超时或耗尽蓝方兵力票。蓝方'+hold+' 的点无法夺回。':
   '每点'+hold+'，逐区向东推进至 I 点。超时或兵力票耗尽即败。'
 }
 if(r.mode==='eliminate')return '双方均无补员。迫使对方全部分队退出，或在时限内取得更多击退。';
 if(r.mode==='rotate')return '焦点从 A 开始，每 '+r.rotation+' 秒轮换。仅当前焦点计分，先得 '+r.target+' 分获胜。';
 if(r.victory==='area')return '同时稳控 '+areaTerms.points+' 处据点 '+areaTerms.holdTime+' 秒，或使对方兵力低于 '+areaTerms.minimumPercent+'%。到时按控点和剩余兵力裁决。';
 return '占据无争夺的据点持续得分。先得 '+r.target+' 分获胜，时间到时积分高的一方胜出。'
}

export function openLobby(current,canBack,best,storyConfig){
 const cfg={roster:'battalion',size:48,field:'campus',mode:'control',difficulty:'normal',team:0,doctrine:'balanced',exercise:'real',...current};
 delete cfg.chapter;
 const url=new URLSearchParams(location.search);
 if(!current&&url.has('siege'))Object.assign(cfg,{size:url.get('pace')==='quick'?60:156,operation:'siege',team:url.get('side')==='red'?1:0});
 cfg.format=cfg.operation==='siege'?'breakthrough':'conquest';
 const sizes={conquest:[16,32,48].includes(cfg.size)?cfg.size:48,breakthrough:cfg.size===60?60:156};
 const box=document.createElement('section');box.id='prep';
 box.innerHTML=layout(best,canBack);
 mount(box);
 // Keep the campus edition's existing exit action in the masthead while
 // scrolling on a phone. Return the same control intact when play resumes.
 const exit=embedded()?$('campusExit'):null,exitHome=exit?.parentNode;
 if(exit)box.querySelector('.prepLogo').append(exit);
 const resume=$('resumeSolo'),label=gameMeta()?.label;
 if(typeof label==='string'&&label.trim()){
  resume.querySelector('span').textContent=label;
  resume.hidden=false
 }
 if(!roomsEnabled())$('hostHQ').remove();
 else if(savedSeat())display('hostHQ','联机 · 恢复席位');
 const chart=briefingMap(box);
 $('storyJump15').onclick=()=>{
  $('storyPane15').scrollIntoView({block:'center'});
  $('campaign13Open').focus({preventScroll:true})
 };
 // Expand the actual, interactive map. The atlas and the side shown stay put.
 const focusMap=$('mapExpand15'),sheet=box.querySelector('article');
 let scrollTop=0;
 function expandMap(on){
  if(on)scrollTop=box.scrollTop;
  sheet.hidden=on;box.classList.toggle('fullChart15',on);
  focusMap.setAttribute('aria-pressed',String(on));
  focusMap.querySelector('span').textContent=on?'返回部署':'展开地图';
  box.scrollTop=on?0:scrollTop;
  focusMap.focus({preventScroll:true})
 }
 focusMap.onclick=()=>expandMap(!sheet.hidden);
 // The same groups work with a mouse, touch or a keyboard.
 box.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&sheet.hidden){e.preventDefault();e.stopPropagation();expandMap(false);return}
  if(e.altKey||e.ctrlKey||e.metaKey||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  const set=e.target.closest('[data-setting],.atlasTabs');if(!set)return;
  const options=[...set.querySelectorAll('button:not([disabled]):not([hidden])')];
  const i=options.indexOf(e.target);if(i<0)return;
  e.preventDefault();e.stopPropagation();
  const step=e.key==='ArrowLeft'?-1:1,n=options.length;
  const next=options[e.key==='Home'?0:e.key==='End'?n-1:(i+step+n)%n];
  next.focus({preventScroll:true});next.click()
 });
 const find=selector=>box.querySelector(selector);
 const setButtons=key=>box.querySelectorAll('[data-setting='+key+'] button');
 let config;
 function refresh(){
  const battle=cfg.format==='breakthrough',side=cfg.team;
  cfg.size=sizes[cfg.format];
  // The fixed siege settings don't overwrite the player's custom free-play options.
  const r=rules(battle?{...cfg,operation:'siege',field:'campus',pace:cfg.size===156?'realism':'quick'}:
    {...cfg,operation:null,exercise:cfg.mode==='eliminate'?'real':cfg.exercise});
  config={...r,team:side,doctrine:validDoctrine(cfg.doctrine)};
  const campus=isCampus(r),mass=expanded(r),real=r.exercise==='real',long=r.pace==='realism';
  const doc=doctrineFor(r,config.doctrine);
  Object.assign(box.dataset,{battle:String(battle),field:r.field,mode:r.mode,side:String(side)});
  for(const name of ['mode','field','exercise'])for(const btn of setButtons(name))btn.disabled=battle||(name==='exercise'&&r.mode==='eliminate');
  for(const set of box.querySelectorAll('[data-setting]')){
   const key=set.dataset.setting;
   for(const btn of set.children)btn.setAttribute('aria-pressed',String(config[key]??cfg[key])===btn.dataset.value?'true':'false')
  }
  const freeLabel=cfg.mode!=='control'?'自定义 · '+modes[cfg.mode]:cfg.field==='lake'?'宁荫湖 · 三点争夺':'九点同时开放';
  find('[data-value=conquest] small').textContent=freeLabel;
  find('[data-value=control]').textContent=campus?modes.control:'三点争夺';
  const roles=battle?['西门进攻','东侧防守']:campus?['北侧部署','南侧部署']:['西侧部署','东侧部署'];
  for(const b of setButtons('team')){
   const t=+b.dataset.value;b.querySelector('span').textContent=teams[t]+' · '+roles[t]
  }
  for(const b of setButtons('size')){
   const n=+b.dataset.value;b.hidden=(n>=60)!==battle;
   b.textContent=n===156?'拟真 · 2205 人':n===60?'快速 · 537 人':campus?['单连','两连','三连'][n/16-1]+' · '+n/16*138+' 人':n+' 队 / 方'
  }
  display('commander',battle?side?'守至超时':'逐区推进':teams[side]+'指挥员');
  display('orderBrief',battle?'分批入场 · '+(long?'锁定 1×':'可加速'):r.stock?'预备补员 '+r.stock+' 次':'无补员');
  display('forces',battle?r.armies+(long?' 个加强营':' 个加强连')+'　·　每区 '+r.sectorTime/60+' 分钟　·　每点稳固 '+r.holdTime+' 秒':
   mass?'步兵 '+r.armies*123+' 人　·　车组 '+r.armies*15+' 人　·　战车 '+r.armies*4+' 辆':
   '每方 '+r.size*3/4+' 辆战车，步兵 '+r.size+' 人。双方共 '+r.size*2+' 支分队。');
  display('docDesc',config.doctrine==='balanced'?'各兵种均衡配置，适合初次指挥。':doc.desc);
  display('customSummary',difficulties[r.difficulty]+'对手 · '+(battle?'每 '+reviewSeconds16(r.difficulty)+' 秒复查战况':(campus?'全校':'湖区')+' · '+(r.mode==='eliminate'?'全歼':real?'实兵战损':'连续补员')));
  display('brief',battle?'蓝方开局 '+siegeTerms(r.pace).capacity+' 票，每损失 1 人扣 1 票。突破前四区可补票，补员不返票。':r.mode==='eliminate'?'全歼演习禁用补员。':r.victory==='area'?'争夺或封锁中的据点不计入稳控。开局 '+areaTerms.grace+' 秒后，对方兵力低于 '+Math.ceil(headcount(r)*areaTerms.minimumPercent/100)+(mass?' 人':' 队')+' 可判胜。':
   r.stock?'每方可补员 '+r.stock+' 次，分队退出后 '+REINFORCE+' 秒返回。':'分队退出后不再补员。');
  display('fieldTitle',(campus?'五山校区　/　3.20 × 1.98 km':'宁荫湖　/　局部演习区')+'　·　'+teams[side]+(battle?side?'防守':'进攻':'指挥员'));
  find('.mapInfo h2').textContent=battle?'分区攻防':r.mode!=='control'?modes[r.mode]:campus?'全图占点':'宁荫湖争夺';
  display('mandate',objective(r,side));
  display('clockCaption',battle?'每区基础时限':'对局时限');
  display('missionTime',String((battle?r.sectorTime:r.limit)/60).padStart(2,'0')+':00');
  display('legendBlue',battle?'蓝方西门出发':'蓝方部署区');
  display('legendRed',battle?'红方大本营':'红方部署区');
  $('frontHQ').hidden=!campus||r.mode!=='control';
  // Conquest sends a one-time opening order. It does not enable autonomy.
  find('#frontHQ b').textContent=battle?'协同开战':'分线开战';
  find('#frontHQ small').textContent=battle?'自动调度，可接管':'立即展开三线';
  find('#startHQ small').textContent=battle?'读简报，先下令':'先下令，再开战';
  $('frontHQ').title=battle?'立即开战，系统调度各队。手动下令只接管收到指令的分队。':'全军分线展开，航空巡查，开战后由你指挥。';
  $('startHQ').title=battle?'查看攻防简报，选「手动部署」后先部署再开战。':'先在地图上选部队、下命令，准备好后再点开战。';
  chart.set(config)
 }
 for(const set of box.querySelectorAll('[data-setting]'))set.onclick=e=>{
  const b=e.target.closest('button');if(!b||b.disabled||b.hidden)return;
  const key=set.dataset.setting,v=b.dataset.value;
  cfg[key]=key==='size'||key==='team'?+v:v;
  if(key==='size')sizes[cfg.format]=cfg.size;
  refresh()
 };
 const more=find('.moreOpt');
 more.ontoggle=()=>{
  if(!more.open)return;
  const scroller=find('.lobbyScroll');
  if(scroller.scrollHeight>scroller.clientHeight){
   const dy=more.getBoundingClientRect().bottom-scroller.getBoundingClientRect().bottom+10;
   if(dy>0)scroller.scrollTop+=dy
  }else more.scrollIntoView({block:'nearest'})
 };
 refresh();
 return new Promise(resolve=>{
  const finish=cfg=>{activeMenu(null);chart.stop();exitHome?.append(exit);box.remove();resolve(cfg)};
  activeMenu(()=>finish({entry:'back'}));
  resume.onclick=()=>finish({entry:'resume13'});
  bindCampaignMenu(box,finish);
  for(const b of box.querySelectorAll('[data-story]'))b.onclick=()=>finish(storyConfig(+b.dataset.story));
  for(const [id,entry] of [['startHQ','play'],['hostHQ','room'],['tutorHQ','tutorial'],['demoHQ','tour'],['frontHQ','front'],['backHQ','back']]){
   const btn=$(id);
   if(btn)btn.onclick=()=>finish({...config,entry:config.operation==='siege'&&entry==='play'?'siege':entry})
  }
 })
}
