import {admissionShortfall} from './defence15.js';
import {$,roomsEnabled} from './dom.js';
import {gameMeta,slotLabel} from './save13.js';
import './system13.css';
import {watchFor,watchLabel} from './watchTime15.js';
export function systemMenu(g,{modal,close,action,save,read,canSave,canLoad,review}){
 const weather=[['clear','晴日'],['overcast','阴天'],['dusk','黄昏'],['afterrain','雨后'],['rain','阵雨'],['dawn','清晨']];
 const page=watchFor(g.storyWatch15);
 if(page)weather.unshift([page.name,watchLabel(g.storyWatch15,g.s.time)]);
 const quality=[['auto','自动'],['high','精细'],['low','流畅']];
 const ledger=g.s.battle?.ledger,short=admissionShortfall(g.s,g.team);
 const buttons=(name,list)=>list.map(([value,label])=>'<button data-'+name+'="'+value+'">'+label+'</button>').join('');
 const can=canSave(),meta=gameMeta(),room=!!g.room;
 modal('system13','<div id="sysPanel13">'+
 '<header><strong>推演设置</strong><small>'+(room?'联机计时中':g.lab?'试验场':slotLabel(g.s,g.team))+'</small></header>'+
 '<div class="sysRow13"><b>光照</b>'+buttons('weather',weather)+(page?'<small id="weatherHint15"></small>':'')+'</div>'+
 '<div class="sysRow13"><b>画质</b>'+buttons('quality',quality)+'</div>'+
 '<div class="sysRow13"><b>声音</b><button id="sysMute13"></button><small>仅更改本机效果</small></div>'+
 (ledger?'<div class="sysLedger13"><div><b>本方兵力</b><small>建制 '+ledger.establishment+' 人 · 含补员最多累计入场 '+ledger.limit+' 人</small></div><div>'+[['在场',ledger.field],['损失',ledger.losses],['待进场',ledger.due],['待分配补员',ledger.reserve]].map(([name,n])=>'<span>'+name+'<b>'+n+'</b></span>').join('')+'</div><small>'+
 (short?'本区余 '+short.left+' 人名额，最小待进分队需 '+short.min+' 人，暂不能入场。':ledger.admissionPending?'当前可进场 '+ledger.admission+' 人，另有 '+ledger.admissionPending+' 个名额待开放，下一批在 '+ledger.nextReleaseIn+' 秒后开放。':'本段还可进场 '+ledger.admission+' 人。')+
 '蓝方每损失一人扣一张兵力票。</small></div>':'')+
 '<div class="sysSlot13"><div><b>手动存档</b><small id="manualNote13"></small></div>'+
 '<button id="saveSolo" '+(can?'':'disabled')+'>保存本局</button><button id="readSolo" '+(canLoad()?'':'disabled')+'>读取</button></div>'+
 '<div class="sysSlot13"><div><b>自动存档</b><small id="autoNote13"></small></div><button id="readAuto13" '+(canLoad()?'':'disabled')+'>读取</button></div>'+
 '<p id="sysFeed13" role="status">'+(room?'联机中无法存取单人进度，战场仍会推进。':can?'攻防战每 3 分钟自动保存。两份进度独立保存在当前浏览器。':'当前为回放或试验场，无法存档。')+'</p>'+
 (!g.lab?'<div class="sysRow13"><b>界面</b><button id="sysClassic13">'+(g.hoiMode?.()?'切换微操':'返回指挥台')+'</button>'+(roomsEnabled()&&!room?'<button id="sysRoom13">局域网联机</button>':'')+'</div>':'')+
 (!g.lab?'<div class="sysRow13"><b>镜头</b><button id="fly15">全校一镜</button><button id="director15">战地导演　Shift + J</button></div>':'')+
 '<footer>'+(!room&&!g.lab&&canLoad()?'<button id="times15">时间线　F8</button>':'')+(review&&!room&&!g.lab?'<button id="review13">近景回看　F7</button>':'')+'<button id="sysHelp13">操作指南</button><button id="sysLobby13">'+(room?'房间':'备战大厅')+'</button><button id="back" class="primary">返回推演</button></footer></div>');
 if($('sysClassic13'))$('sysClassic13').onclick=()=>{close();$('hoiModeToggle').click()};
 if($('sysRoom13'))$('sysRoom13').onclick=()=>{close();action('room')};
 const feed=$('sysFeed13'),panel=$('sysPanel13');
 function describe(slot,n){
  const label=$(slot+'Note13');
  const stamp=n?.stamp?new Date(n.stamp).toLocaleString('zh-CN',{hour:'2-digit',minute:'2-digit',month:'numeric',day:'numeric'}):'';
  label.textContent=n?.label?n.label.replace(/^自动 · /,'')+'　'+stamp:'尚未保存'
 }
 describe('manual',meta.manual);describe('auto',meta.auto);
 const refresh=()=>{
  for(const key of ['quality','weather'])for(const b of panel.querySelectorAll('[data-'+key+']')){
   b.setAttribute('aria-pressed',String(g[key]===b.dataset[key]));
   b.onclick=()=>{g[key]=b.dataset[key];refresh()}
  }
  if(page)$('weatherHint15').textContent=page.name===g.weather?'随章节时间变化':'已手动调整 · 点时间恢复章节光照';
  $('sysMute13').textContent=g.muted?'已静音':'已启用';
  $('sysMute13').setAttribute('aria-pressed',String(!g.muted))
 };
 refresh();$('sysMute13').onclick=()=>{action('sound');refresh()};
 $('back').onclick=close;
 if($('fly15'))$('fly15').onclick=()=>{close();g.startShot15('fly')};
 if($('director15'))$('director15').onclick=()=>{close();g.startShot15('auto')};
 if($('times15'))$('times15').onclick=()=>{close();action('branch15')};
 if($('review13'))$('review13').onclick=()=>{close();action('echo13')};
 $('sysHelp13').onclick=()=>{close();action('help')};
 $('sysLobby13').onclick=()=>{close();action('lobby')};
 let armed='';
 function arm(name,info){
  if(armed===name)return true;
  armed=name;feed.textContent=info+' 再点一次确认。';return false
 }
 function run(task){
  const list=[...panel.querySelectorAll('button:not(:disabled)')];
  list.forEach(b=>b.disabled=true);
  Promise.resolve().then(task).catch(e=>{feed.textContent='操作失败 · '+e.message}).finally(()=>{armed='';list.forEach(b=>b.disabled=false)})
 }
 if(!meta.auto)$('readAuto13').disabled=true;
 if(!meta.manual)$('readSolo').disabled=true;
 $('saveSolo').onclick=()=>{
  if(gameMeta().manual&&!arm('save','将覆盖上一次手动进度。'))return;
  feed.textContent='正在保存…';
  run(async()=>{
   const ok=await save('manual');
   describe('manual',gameMeta().manual);$('readSolo').disabled=false;feed.textContent=ok?'已保存。下次可在备战大厅继续。':'已写入本机，请在此界面读取。'
  })
 };
 for(const [id,slot] of [['readSolo','manual'],['readAuto13','auto']])$(id).onclick=()=>{
  if(g.s.time>0&&!arm(id,'将离开本局，未保存的进度会丢失。'))return;
  feed.textContent='正在恢复…';run(()=>read(slot))
 }
}
