// SPDX-License-Identifier: MIT
import {$,touchHints} from './dom.js';
import {chapters} from './organization.js';
import './orders13.css';

// Only arm point selection and open existing panels here. An instruction
// card never sends a live order or spends resources in the player's place.
export function fieldGuide(g,{modal,close,action,manual,review}){
 const touch=touchHints(),s=g.s,b=s.battle,r=s.rules,full=r.field==='campus';
 const ready=g.selected.some(i=>s.u[i]?.t===g.team&&!s.u[i].dead&&!s.u[i].out);
 const reviewing=$('viewing15')?.hidden===false;
 const film=typeof g.startShot15==='function';
 const active=b?s.zones.filter(z=>!z.secured&&Math.floor(z.i/2)===b.phase):[];
 const goal=b?(g.team?'守住任一点直至本区超时，或耗尽蓝方兵力票。':'稳固本段目标后继续向东，增援从新入口抵达。')+'争夺时暂停稳固，失守后重新计时。':
   chapters[r.chapter]?.goal||(r.mode==='eliminate'?'击退对方全部部队，或在时限内取得更多击退。':
   r.mode==='rotate'?'只计算当前焦点，目标每 '+r.rotation+' 秒轮换，先得 '+r.target+' 分获胜。':
   full&&r.exercise==='real'?'稳控七点 20 秒，或将对方兵力压至 35% 以下。争夺、封锁期间不计入稳控。':
   '占领据点持续得分。先得 '+r.target+' 分或到时领先即胜。');
 const headline=b?'第 '+(b.phase+1)+' 区　'+active.map(z=>'ABCDEFGHI'[z.i]+' '+z.name).join('　'):'当前任务';
 const show=id=>()=>{
  if(id==='directorToggle'&&$(id)?.getAttribute('aria-expanded')==='true')return;
  if(id==='hoiStrike'&&g.mode==='drop'||id==='hoiArtHE'&&g.mode==='art_he'||id==='hoiArtSmoke'&&g.mode==='art_smoke')return;
  $(id)?.click()
 },call=id=>()=>{if(id!=='push'&&id!=='breach'||g.mode!==id)action(id)};
 const deck=[
  ['调动部队',[
   ['部队详情','点底栏部队卡选中整队。打开详情可选排、班或队员，查看任务和等待原因。','看部队',show('directorToggle')],
   ['移动与推进',(ready?'':'先点底部的部队卡。')+(touch?'点「机动」或「推进」，再点终点。多队可在地图拖出阵线。':'右键地面机动，右键拖动划线。按 E 后，左键点地面或拖出推进线。'),ready?'选推进点':'先选部队',ready?call('push'):show('directorToggle'),'E'],
   b?['全校调度',touch?'点顶部区域名切换全校与前线。点目标只定位，选队后点底栏目标派兵。':'O 切换全校和前线。全校可机动，金圈目标才能占领。点顶部目标定位，点底栏目标派兵。','看战场',call('fullMap'),'O']:
    ['阶段计划','选择部队，再编排下一个阶段和触发时机。','编排计划',call('plan'),'L'],
   !b&&full&&r.mode==='control'&&['三线调度','点「战线」后，左侧查看西、中、东三线，右侧增援。轮次任务到时自动归建。','查看战线',show('routes13')],
   ['手动接管',(touch?'点「驻守」原地停下。选点时点「取消」退出。':'点「驻守」原地停下。右键或 Esc 取消选点。')+(b?'协同中只接管接令分队。点「更多 → 交还调度」恢复自动分派。':touch?'点「全选」选中全军。':'按 A 全选。按住 Shift 加选或框选。'),'看地图',show('hoiViewMap'),'M'],
   !reviewing&&typeof g.openChain15==='function'&&['建制与令簿','按建制选队，点图加站，再签发行军令。仅在场分队受令，可暂停余程或恢复。','查令簿',()=>g.openChain15(),'F6']
  ].filter(Boolean)],
  ['火力与工事',[
   full&&['轰炸','点「轰炸」，再点地图或实景地面。无需先选飞机或据点。','选落点',show('hoiStrike')],
   s.engineers&&['建工事',(touch?'点「工事」选类型，按需点「转向」，再点空地。':'点「工事」选类型，按 R 转向，左键点空地。')+'步兵到达后才开工。再进「管理」可看进度或接替。','选工事',show('quickWorks'),'R'],
   full&&['炮火急袭','点「火力 → 炮火急袭」，再点地图或实景地面。','选炮击点',show('hoiArtHE')],
   ['清除障碍','选坦克或支援车，'+(touch?'点「破障」，再':'按 G ')+'点实景障碍或地图上的金色标记。遮挡或超出射程时保留原令。','选障碍',call('breach'),'G'],
   full&&['远程烟幕','点「火力 → 远程烟幕」，再点烟幕中心。'+(touch?'点「取消」退出选点。':'按 Esc 或右键取消选点。'),'选烟幕点',show('hoiArtSmoke')],
   full&&['陆航与防空',touch?'点「火力 → 直升机」再点目标区域。选支援车后，在「火力」中切换专职防空或查看防空范围。':'选区域或可见目标呼叫直升机。选支援车按 Y 切换防空，按 I 查看范围。','选支援区',show('hoiHeli')]
  ].filter(Boolean)],
  ['观察与回看',[
   b&&['作战详图','查看推进方向、时限和目标距离。'+(touch?'点「返回战场」继续指挥。':'按 Esc 返回实时地图。'),'看详图',call('overview'),'Shift + O'],
   ['前线镜头','跳到正在交火的己方队员。'+(touch?'再点「前线」':'再按 J ')+'换人，保留当前选中的部队。','切换镜头',call('fieldShot'),'J'],
   film&&['战地导演','自动选择前线镜头，保留当前选队和指令。','启动导演',()=>g.startShot15('auto'),'Shift + J'],
   film&&full&&['全校一镜','从空中查看校园与各处战况。','全校一镜',()=>g.startShot15('fly')],
   ['跟随单兵','打开部队详情，选班、选人，再点跟随。'+(touch?'':'F 跟随选中分队。'),'选队员',show('directorToggle'),'F'],
   ['三维视角',touch?'点「实景」，单指拖动旋转，双指捏合缩放。点「地图」返回。':'滚轮缩放，右键拖动旋转，中键拖动平移。Tab 隐藏或恢复界面。','回到现地',show('hoiView3D'),'M'],
   !g.room&&['近景回看','回看最近 16 秒。可换人、切镜头和慢放。'+(touch?'点「返回指挥」':'Esc ')+'返回原来的时间与视角。',review?'开始回看':'推演后开放',review?call('echo13'):null,'F7'],
   !g.room&&$('branch15')?.hidden===false&&['战役时间线','标记现在或回看过去。接管会改写后续命令，可撤回一次。','时间线',show('branch15'),'F8'],
   ['系统设置',g.room?'设置画质、光照和声音。联机中打开面板不会暂停推演。':(touch?'点顶部暂停或继续。':'空格暂停或继续。')+'系统菜单可以存档、续玩或更换光照和画质。','打开设置',call('system13'),'F10']
  ].filter(Boolean)]
 ];
 modal('help','<div id="orders13"><div class="ordHead"><h2>操作指南</h2><small>'+(g.room?'联机计时中':'单机已暂停')+'</small><button id="back">返回'+(touch?'':'　Esc')+'</button></div>'+
  '<div class="ordTask"><b>'+headline+'</b><span>'+goal+'</span></div>'+
  '<div class="ordTabs" aria-label="操作分类">'+deck.map(([name],i)=>'<button data-topic="'+i+'">'+name+'</button>').join('')+'</div>'+
  '<div id="ordPages"></div><div class="ordFoot"><small>'+(touch?'点 ? 打开指南，选点时点「取消」':'按 ? 随时打开　·　选点时按 Esc 取消')+'</small><button id="ordManual">完整规则</button></div></div>');
 const topics=[...$('orders13').querySelectorAll('[data-topic]')],pages=$('ordPages');
 function page(i){
  const items=deck[i][1];pages.scrollTop=0;
  topics.forEach((el,j)=>el.setAttribute('aria-pressed',String(i===j)));
  pages.innerHTML=items.map(([title,text,label,run,key],j)=>'<div class="ordRow"><span><b>'+title+'</b>'+(key&&!touch?'<kbd>'+key+'</kbd>':'')+'<small>'+text+'</small></span><button data-go="'+j+'" '+(run?'':'disabled')+'>'+label+'</button></div>').join('');
  for(const button of pages.querySelectorAll('[data-go]')){
   button.onclick=()=>{
    const run=items[+button.dataset.go][3];if(!run)return;
    close();run()
   }
  }
 }
 topics.forEach((button,i)=>button.onclick=()=>page(i));page(['breach','site','drop','art_he','art_smoke','hunt'].includes(g.mode)?1:0);
 $('back').onclick=close;$('ordManual').onclick=manual
}
