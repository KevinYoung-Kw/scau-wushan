// PLA Joint Command Center UI & Real-Exercise Overlay (R7)
import {provinces,frontFor,isCampus} from './battlefield.js';
import {chain,hasLines} from './fronts.js';
import {equipment as eq} from './sim.js';
import './hoi.css';

const $=id=>document.getElementById(id);

const svg={
 map:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6zm6-2v14m6-12v14"/></svg>',
 cam:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 7h14v10H2zM16 10l6-3v10l-6-3"/></svg>',
 play:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l14 8-14 8z"/></svg>',
 shield:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 3l8 3.5V12c0 5-3.4 8.2-8 9.5-4.6-1.3-8-4.5-8-9.5V6.5L12 3z"/></svg>',
 art:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
 jet:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l2 7 7 4v2l-7-1.5L13 19l3 2v1l-4-1-4 1v-1l3-2-1-5.5L3 15v-2l7-4 2-7z"/></svg>',
 heli:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M12 6v4M5 13h11l3-3v5l-3 1H7l-2-3zm3 5h8"/></svg>',
 smoke:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 16a3.5 3.5 0 0 1 1-6.8A5 5 0 0 1 15.6 8a3.8 3.8 0 0 1 3.4 7.5M6 19h12"/></svg>',
 radar:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 12l5.6-5.6"/></svg>',
 nato:'<svg viewBox="0 0 32 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 2L30 18M30 2L2 18"/><ellipse cx="16" cy="10" rx="9" ry="5"/></svg>'
};

export function createHOI(g,api){
 let enabled=true;

 const nav=document.createElement('div');nav.id='hoiNav';
 nav.innerHTML=
  '<button id="hoiViewMap" class="active">'+svg.map+'<span>作战要图</span></button>'+
  '<button id="hoiView3D">'+svg.cam+'<span>现地实景</span></button>'+
  '<button id="hoiExecAll" class="execAll">'+svg.play+'<span>全旅展开</span></button>'+
  '<button id="hoiModeToggle" title="切换细粒度微操面板">微操</button>';

 const status=document.createElement('div');status.id='plaStatus';
 status.innerHTML='<span class="sideB" id="plaBlue">蓝方 100% · 0/9</span><span class="phase" id="plaPhase">侦察与火力准备</span><span class="sideR" id="plaRed">红方 100% · 0/9</span>';

 const idBox=$('identity');
 if(idBox){idBox.append(nav);idBox.after(status)}

 const banner=document.createElement('div');banner.id='directorBanner';banner.hidden=true;
 banner.innerHTML='<div class="dTitle" id="dTitle"></div><div class="dText" id="dText"></div>';

 const missionCard=document.createElement('div');missionCard.id='plaMission';
 missionCard.innerHTML='<div class="mTitle">当前演习任务</div><div class="mGoal" id="mGoal">夺控 7/9 要地，或令敌军齐装跌破 35%</div><div class="mNext" id="mNext">建议：点击右下「炮火急袭」轰击敌前沿，再令三营突击</div>';

 const feed=document.createElement('div');feed.id='plaFeed';

 const deck=document.createElement('div');deck.id='hoiDeck';
 const cardsHtml=[0,1,2].map(i=>
  '<div class="hoiCard" id="hoiArmy'+i+'">'+
   '<div class="headRow">'+
    '<div class="nato" title="合成营军标">'+svg.nato+'</div>'+
    '<div class="meta">'+
     '<div class="title"><span>第 '+(i+1)+' 合成营</span><span class="lane" id="hoiLane'+i+'">'+provinces[i]+'</span></div>'+
     '<div class="subRow"><span id="hoiCnt'+i+'">16 / 16 队</span><span class="liveStat" id="hoiStat'+i+'">待命</span></div>'+
    '</div>'+
   '</div>'+
   '<div class="bars">'+
    '<div class="barCol"><span><b>士气</b><em id="hoiOrgTxt'+i+'">100%</em></span><div class="barWrap"><div class="barOrg" id="hoiOrg'+i+'" style="width:100%"></div></div></div>'+
    '<div class="barCol"><span><b>齐装</b><em id="hoiStrTxt'+i+'">100%</em></span><div class="barWrap"><div class="barStr" id="hoiStr'+i+'" style="width:100%"></div></div></div>'+
   '</div>'+
   '<div class="actions">'+
    '<button class="exec" id="hoiGo'+i+'">'+svg.play+'突击</button>'+
    '<button class="hold" id="hoiHold'+i+'">'+svg.shield+'转防</button>'+
    '<button id="hoiCam'+i+'" title="切现地3D实景">现地</button>'+
   '</div>'+
  '</div>'
 ).join('');

 deck.innerHTML=cardsHtml+
  '<div class="hoiSupport">'+
   '<div class="sTitle"><span>旅属火力与陆航</span><small id="hoiAirStat">炮火待命</small></div>'+
   '<div class="sGrid">'+
    '<button id="hoiArtHE" class="ready" title="在作战要图上选点，呼叫 155mm 榴弹炮 6 发急袭">'+svg.art+'炮火急袭</button>'+
    '<button id="hoiArtSmoke" class="ready" title="在作战要图上选点，铺设 3 团连片远程烟幕墙">'+svg.smoke+'远程烟幕</button>'+
    '<button id="hoiStrike" class="ready" title="呼叫 F-16C 对地精确打击">'+svg.jet+'空袭</button>'+
    '<button id="hoiHeli" class="ready" title="派遣直-20 武装直升机支援">'+svg.heli+'陆航</button>'+
    '<button id="hoiSmoke" title="所选合成营原地施放烟幕 (W)">'+svg.smoke+'随车烟</button>'+
    '<button id="hoiAA" title="切换支援车专职防空 (Y)">'+svg.radar+'防空</button>'+
   '</div>'+
  '</div>';

 $('hud').append(banner,missionCard,feed,deck);

 function setMode(on){
  enabled=!!on;
  const show=enabled&&!g.lab&&!g.cinema;
  document.body.classList.toggle('hoi-mode',show);
  deck.hidden=!show;
  feed.hidden=!show;
  missionCard.hidden=g.lab||g.cinema;
  if(g.lab||g.cinema)banner.hidden=true;
  $('hoiModeToggle').textContent=enabled?'微操':'返回指挥台';
 }

 $('hoiModeToggle').onclick=()=>{
  setMode(!enabled);
  api.toast(enabled?'已切换为中国军队指挥台视图':'已切换为细粒度微操面板',1600);
 };
 $('hoiViewMap').onclick=()=>{g.big=true;g.mode=''};
 $('hoiView3D').onclick=()=>{
  g.big=false;g.mode='';
  const hot=g.hoiBubblesList?.[0];
  if(hot){api.wide(hot.wx,hot.wz,56);return}
  const combat=g.s.u.find(u=>u.t===g.team&&!u.dead&&u.engage>=0)||g.s.u.find(u=>u.t===g.team&&!u.dead&&g.selected.includes(u.i))||g.s.u.find(u=>u.t===g.team&&!u.dead);
  if(combat)api.wide(combat.x,combat.z,72);
 };
 $('hoiExecAll').onclick=()=>{
  api.action('front');
  if(g.planning||g.paused)api.action('pause');
 };

 for(let i=0;i<3;i++){
  $('hoiArmy'+i).onclick=e=>{
   if(e.target.closest('button'))return;
   api.pickArmy(i,e.shiftKey);
   const z=g.s.zones[frontFor(g.s.rules,i)*3+1];
   if(z&&!g.big)api.wide(z.x,z.z,160);
  };
  $('hoiGo'+i).onclick=e=>{
   e.stopPropagation();
   api.pickArmy(i,false);
   if(hasLines(g.s.rules))api.order('front',{front:frontFor(g.s.rules,i)});
   else{
    const z=g.s.zones[i%g.s.zones.length];
    if(z)api.order('assign',{kind:'zone',zone:z.i});
   }
   if(g.planning||g.paused)api.action('pause');
  };
  $('hoiHold'+i).onclick=e=>{
   e.stopPropagation();
   api.pickArmy(i,false);
   api.order('stance',{stance:'guard'});
   api.order('hold');
  };
  $('hoiCam'+i).onclick=e=>{
   e.stopPropagation();
   api.pickArmy(i,false);
   const u=g.s.u.find(a=>a.t===g.team&&a.army===i&&!a.dead&&a.engage>=0)||g.s.u.find(a=>a.t===g.team&&a.army===i&&!a.dead);
   if(u){g.big=false;api.focus(u.i)}
  };
 }

 $('hoiArtHE').onclick=()=>{
  if(!isCampus(g.s.rules))return api.toast('全校演习才可使用旅属远程炮兵');
  if((g.s.wg?.heCd||0)>0)return api.toast('155mm 炮兵装填中 · 剩余 '+g.s.wg.heCd+' 秒');
  g.big=true;g.mode=g.mode==='art_he'?'':'art_he';
  if(g.mode==='art_he')api.toast('请点击作战要图任意位置召唤 155mm 榴弹急袭（侦察校射精度更高）',2800);
 };
 $('hoiArtSmoke').onclick=()=>{
  if(!isCampus(g.s.rules))return api.toast('全校演习才可使用远程烟幕弹幕');
  if((g.s.wg?.smokeCd||0)>0)return api.toast('远程烟幕装填中 · 剩余 '+g.s.wg.smokeCd+' 秒');
  g.big=true;g.mode=g.mode==='art_smoke'?'':'art_smoke';
  if(g.mode==='art_smoke')api.toast('请点击作战要图铺设远程连片烟幕墙',2400);
 };
 $('hoiStrike').onclick=()=>{
  if(!isCampus(g.s.rules))return api.toast('全校演习才可使用航空打击');
  api.airPick(2,true);api.armDrop();
  api.toast('请点击作战要图选定空袭目标',2400);
 };
 $('hoiHeli').onclick=()=>{
  if(!isCampus(g.s.rules))return api.toast('全校演习才可使用陆航支援');
  api.airPick(0,true);api.armDrop();
  api.toast('请点击作战要图派遣直-20 武装支援',2400);
 };
 $('hoiSmoke').onclick=()=>api.action('smoke');
 $('hoiAA').onclick=()=>api.action('defense');

 // Layer 1: Tapered operational arrows
 function drawArrows(c,pt,sc,s){
  if(!enabled||g.lab||!hasLines(s.rules))return;
  const t=g.team,now=performance.now()*.001;
  for(let a=0;a<s.rules.armies;a++){
   const units=s.u.filter(u=>u.t===t&&u.army===a&&!u.dead);
   if(!units.length)continue;
   const seq=chain(frontFor(s.rules,a),t);
   const chosen=units.some(u=>g.selected.includes(u.i));
   const advancing=units.some(u=>s.tasks[u.i]?.front!=null||u.path?.length>0);
   const ax=units.reduce((v,u)=>v+u.x,0)/units.length,az=units.reduce((v,u)=>v+u.z,0)/units.length;
   const pts=[pt(ax,az)];
   for(const zi of seq){const z=s.zones[zi];if(z)pts.push(pt(z.x,z.z))}
   if(pts.length<2)continue;
   c.save();
   const baseCol=t===0?'74,149,201':'184,28,34';
   const p0=pts[0],pEnd=pts[pts.length-1],pPrev=pts[pts.length-2];
   const grad=c.createLinearGradient(p0[0],p0[1],pEnd[0],pEnd[1]);
   grad.addColorStop(0,`rgba(${baseCol},${chosen?.14:.06})`);
   grad.addColorStop(1,`rgba(${baseCol},${advancing?(chosen?.58:.38):.22})`);
   c.strokeStyle=grad;c.lineWidth=chosen?15:10;c.lineCap='butt';c.lineJoin='round';
   c.beginPath();c.moveTo(p0[0],p0[1]);for(let k=1;k<pts.length;k++)c.lineTo(pts[k][0],pts[k][1]);c.stroke();
   c.strokeStyle=`rgba(${t===0?'178,224,255':'255,176,178'},${advancing?(chosen?.72:.45):.25})`;
   c.lineWidth=1.4;c.setLineDash([10,10]);c.lineDashOffset=advancing?-now*24:0;
   c.beginPath();c.moveTo(p0[0],p0[1]);for(let k=1;k<pts.length;k++)c.lineTo(pts[k][0],pts[k][1]);c.stroke();
   const ang=Math.atan2(pEnd[1]-pPrev[1],pEnd[0]-pPrev[0]),head=chosen?17:13;
   c.setLineDash([]);c.fillStyle=`rgba(${baseCol},${advancing?.9:.45})`;c.strokeStyle='#efece2cc';c.lineWidth=1.1;
   c.beginPath();
   c.moveTo(pEnd[0],pEnd[1]);
   c.lineTo(pEnd[0]-head*Math.cos(ang-.46),pEnd[1]-head*Math.sin(ang-.46));
   c.lineTo(pEnd[0]-head*.62*Math.cos(ang),pEnd[1]-head*.62*Math.sin(ang));
   c.lineTo(pEnd[0]-head*Math.cos(ang+.46),pEnd[1]-head*Math.sin(ang+.46));
   c.closePath();c.fill();c.stroke();c.restore();
  }
 }

 // Layer 2: Combat Bubbles + Incoming Artillery Zones + Exposed Enemy HQ Signals
 function drawBubbles(c,pt,sc,s,w,h){
  if(g.lab)return;
  const t=g.team,now=performance.now()*.001;
  // Incoming artillery markers
  for(const b of s.wg?.barrages||[]){
   const [x,y]=pt(b.x,b.z),r=Math.max(12,b.radius*sc);
   const left=Math.max(0,b.impactAt-s.time);
   c.save();
   c.strokeStyle=b.kind==='smoke'?'#d8e2d5cc':'#e04044dd';
   c.fillStyle=b.kind==='smoke'?'rgba(216,226,213,.16)':'rgba(184,28,34,.22)';
   c.lineWidth=2;c.setLineDash([6,4]);
   c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();c.stroke();
   c.setLineDash([]);
   c.fillStyle='#fff';c.font='700 11px Consolas,Microsoft YaHei';c.textAlign='center';c.textBaseline='middle';
   c.fillText(b.done?(b.kind==='smoke'?'烟幕展开':'着弹覆盖'):(b.kind==='smoke'?'烟幕 ':'炮击 ')+left.toFixed(1)+'s',x,y);
   c.restore();
  }
  // Exposed enemy HQ signals from Director Intel
  for(const e of s.wg?.exposed||[]){
   const [x,y]=pt(e.x,e.z);
   c.save();
   c.strokeStyle='#e5c573';c.lineWidth=2;
   c.beginPath();c.arc(x,y,14+Math.sin(now*8)*3,0,Math.PI*2);c.stroke();
   c.fillStyle='#b81c22ee';c.fillRect(x-54,y-26,108,16);
   c.fillStyle='#fff';c.font='700 10px Consolas,Microsoft YaHei';c.textAlign='center';c.textBaseline='middle';
   c.fillText(e.label,x,y-18);
   c.restore();
  }
  if(!enabled)return;
  // Combat bubbles
  const fights=[];
  for(const u of s.u){
   if(u.dead||u.hidden||u.engage<0)continue;
   const foe=s.u[u.engage];
   if(!foe||foe.dead||foe.hidden)continue;
   const mx=(u.x+foe.x)*.5,mz=(u.z+foe.z)*.5;
   let cluster=fights.find(f=>Math.hypot(f.x-mx,f.z-mz)<110);
   if(!cluster){cluster={x:mx,z:mz,us:0,them:0,n:0};fights.push(cluster)}
   cluster.x=(cluster.x*cluster.n+mx)/(cluster.n+1);
   cluster.z=(cluster.z*cluster.n+mz)/(cluster.n+1);
   cluster.n++;
   const power=(u.hp/(u.maxHp||eq[u.k].hp))*(1-(u.sup||0)/150);
   if(u.t===t)cluster.us+=power;else cluster.them+=power;
  }
  g.hoiBubblesList=[];
  fights.sort((a,b)=>b.n-a.n);
  for(const f of fights){
   const [x,y]=pt(f.x,f.z);
   if(x<0||x>w||y<0||y>h)continue;
   g.hoiBubblesList.push({x,y,wx:f.x,wz:f.z,n:f.n});
   const ratio=Math.round(100*f.us/Math.max(.01,f.us+f.them));
   const col=ratio>=60?'#4da866':ratio>=40?'#c8a24a':'#d62b32';
   c.save();
   c.beginPath();c.arc(x,y,16,0,Math.PI*2);
   c.fillStyle='rgba(24,34,26,.94)';c.fill();
   c.lineWidth=1.5;c.strokeStyle='rgba(239,236,226,.3)';c.stroke();
   c.beginPath();c.arc(x,y,14,-Math.PI/2,-Math.PI/2+Math.PI*2*(ratio/100));
   c.lineWidth=3;c.strokeStyle=col;c.stroke();
   c.fillStyle='#efece2';c.font='700 11px Consolas,monospace';
   c.textAlign='center';c.textBaseline='middle';
   c.fillText(ratio+'%',x,y+.5);
   c.restore();
  }
 }

 let lastRefresh=0;
 function update(){
  const show=enabled&&!g.lab&&!g.cinema;
  const visible=!g.lab&&!g.cinema;
  document.body.classList.toggle('hoi-mode',show);
  deck.hidden=!show;
  feed.hidden=!show;
  missionCard.hidden=!visible;
  status.hidden=!visible;
  if(!visible){banner.hidden=true;return}
  if(performance.now()<lastRefresh)return;
  lastRefresh=performance.now()+120;

  const s=g.s,t=g.team,r=s.rules,wg=s.wg;
  $('hoiViewMap').classList.toggle('active',!!g.big);
  $('hoiView3D').classList.toggle('active',!g.big);
  $('hoiExecAll').querySelector('span').textContent=g.planning?'发起演习':g.paused?'继续推演':'全旅展开';

  // Real-Exercise Top Situation Strip (Fog-safe Intact% + Zones + Phase)
  const totalWithStock=r.size+(r.stock||0);
  const bLeft=Math.max(0,totalWithStock-(s.stats?.[0]?.losses||0)),rLeft=Math.max(0,totalWithStock-(s.stats?.[1]?.losses||0));
  const bPct=Math.min(100,Math.round(100*bLeft/Math.max(1,totalWithStock))),rPct=Math.min(100,Math.round(100*rLeft/Math.max(1,totalWithStock)));
  const bZ=s.zones.filter(z=>z.team===0).length,rZ=s.zones.filter(z=>z.team===1).length,totZ=s.zones.length;
  $('plaBlue').textContent='蓝方 齐装 '+bPct+'% · 控点 '+bZ+'/'+totZ;
  $('plaRed').textContent='红方 齐装 '+rPct+'% · 控点 '+rZ+'/'+totZ;
  $('plaPhase').textContent=wg?.phase||'实兵对抗中';

  // Red-Header Director Random Event Alert
  const alert=wg?.alert;
  banner.hidden=!alert;
  if(alert){
   $('dTitle').textContent=alert.title;
   $('dText').textContent=alert.text;
  }

  for(let i=0;i<3;i++){
   const card=$('hoiArmy'+i);
   const units=s.u.filter(u=>u.t===t&&u.army===i);
   card.hidden=!units.length;
   if(!units.length)continue;
   const alive=units.filter(u=>!u.dead);
   const sel=units.some(u=>g.selected.includes(u.i));
   card.classList.toggle('selected',sel);
   card.classList.toggle('red',t===1);
   const hqOk=wg?.hq?.[i]!==false;
   $('hoiLane'+i).textContent=(isCampus(r)?provinces[frontFor(r,i)]:'战区')+(hqOk?'':' · 失联');
   const bnKills=units.reduce((v,u)=>v+(u.kills||0),0);
   $('hoiCnt'+i).textContent=alive.length+'/'+units.length+' 队'+(bnKills?' · 战果 '+bnKills:'');
   const jammed=(wg?.jam?.[i]||0)>0;
   const fighting=alive.some(u=>u.engage>=0);
   const moving=alive.some(u=>u.path?.length>0);
   const guarding=alive.length>0&&alive.every(u=>u.stance==='guard');
   const st=$('hoiStat'+i);
   st.textContent=!alive.length?'退出演习':jammed?'电磁受扰 '+wg.jam[i]+'s':fighting?'前沿交火':moving?'沿轴线推进':guarding?'依托转防':'待命';
   st.classList.toggle('hot',fighting&&!jammed);
   st.classList.toggle('jam',jammed);
   const org=alive.length?Math.round(alive.reduce((v,u)=>v+(100-(u.sup||0)),0)/alive.length):0;
   const str=units.length?Math.round(100*alive.reduce((v,u)=>v+u.hp/(u.maxHp||eq[u.k].hp),0)/units.length):0;
   $('hoiOrg'+i).style.width=org+'%';$('hoiOrgTxt'+i).textContent=org+'%';
   $('hoiStr'+i).style.width=str+'%';$('hoiStrTxt'+i).textContent=str+'%';
   $('hoiGo'+i).classList.toggle('active',moving||fighting);
   $('hoiHold'+i).classList.toggle('active',guarding);
  }

  const heCd=wg?.heCd||0,smCd=wg?.smokeCd||0;
  const artBtn=$('hoiArtHE'),smBtn=$('hoiArtSmoke'),jetBtn=$('hoiStrike'),heliBtn=$('hoiHeli');
  artBtn.classList.toggle('ready',heCd<=0);artBtn.classList.toggle('cd',heCd>0);artBtn.classList.toggle('artHot',g.mode==='art_he');
  artBtn.lastChild.textContent=heCd>0?`炮火 ${heCd}s`:'炮火急袭';
  smBtn.classList.toggle('ready',smCd<=0);smBtn.classList.toggle('cd',smCd>0);smBtn.classList.toggle('artHot',g.mode==='art_smoke');
  smBtn.lastChild.textContent=smCd>0?`烟幕 ${smCd}s`:'远程烟幕';
  const air=s.air||[],jet=air[2],heli=air[0]||air[1];
  const jetReady=jet&&jet.mode==='ready',heliReady=heli&&heli.mode==='ready';
  jetBtn.classList.toggle('ready',!!jetReady);jetBtn.classList.toggle('cd',!jetReady);
  jetBtn.lastChild.textContent=jetReady?'空袭':jet?.mode==='down'?'损毁':'整备中';
  heliBtn.classList.toggle('ready',!!heliReady);heliBtn.classList.toggle('cd',!heliReady);
  heliBtn.lastChild.textContent=heliReady?'陆航':heli?.mode==='down'?'损毁':heli?.mode==='refit'?'整备中':'出动中';
  const aaOn=s.u.some(u=>u.t===t&&!u.dead&&g.selected.includes(u.i)&&u.aa);
  $('hoiAA').classList.toggle('ready',aaOn);
  $('hoiAirStat').textContent=heCd>0?'155炮 '+heCd+'s':smCd>0?'烟幕 '+smCd+'s':'全火力待命';
  const myZ=t===0?bZ:rZ,enemyPct=t===0?rPct:bPct;
  $('mGoal').textContent='夺控要地 '+myZ+'/7 · 敌军齐装 '+enemyPct+'%（跌破 35% 即胜）';
  const nextHint=g.mode==='art_he'?'左键点击要图任意红军集结处，呼叫 155mm 炮火急袭':
   g.mode==='art_smoke'?'左键点击要图道路，铺设远程烟幕墙掩护突击':
   heCd<=0?'参谋建议：155mm 炮兵已就绪，点击右下「炮火急袭」压制敌前沿':
   s.u.some(u=>u.t===t&&!u.dead&&u.engage>=0)?'参谋建议：前沿正在交火，点营牌「现地」切 3D 观察或呼叫「陆航」支援':
   '参谋建议：左键选中下方合成营，右键作战要图调整主攻方向';
  const evs=(s.events||[]).slice(0,3);
  const feedHtml=evs.map(e=>'<p><b>'+String(Math.floor(e.at/60)).padStart(2,'0')+':'+String(Math.floor(e.at%60)).padStart(2,'0')+'</b> '+e.text+'</p>').join('');
  if(feed.innerHTML!==feedHtml)feed.innerHTML=feedHtml;
  $('mNext').textContent=nextHint;
 }

 return {update,drawArrows,drawBubbles,setMode,isEnabled:()=>enabled};
}
