// SPDX-License-Identifier: MIT
import {fieldPreview} from './fieldPlate.js';
import {$} from './dom.js';
import {assetURL} from './assets.js';
import {equipment} from './sim.js';
import {roster,rollcall,situation,unitSummary,commandSummary16} from './hierarchy15.js';
import {orderSource16} from './orderAuthority16.js';
import {boundsFor,LETTERS} from './battlefield.js';
import {maxLegs} from './marchOrders15.js';
import {alternate15,roadAhead} from './alternate15.js';
import './orderDesk15.css';

const safe=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const point=p=>Math.round(p.x)+' / '+Math.round(p.z);
const clamp=(v,l,h)=>Math.min(h,Math.max(l,v));
const btn=(id,label,more='')=>'<button type="button" data-do="'+id+'" '+more+'>'+label+'</button>';
const short=m=>m==='push'?'推进':'机动';
const intention=a=>JSON.stringify(a.orders15||[]);
function indexCard(s,units,team,planning){
 const counts=rollcall(units);
 const command=commandSummary16(units,team,planning);
 const lines=unitSummary(s,units,team,planning).map(([reason,n])=>'<span>'+safe(reason)+(units.length===1?'':' <b>'+n+'</b>')+'</span>');
 if(command)lines.unshift('<span class="source16">'+safe(command)+'</span>');
 return '<div class="tally15"><span>在场 <b>'+counts.men+' 人</b></span><span>独立步兵 <b>'+counts.actors+'</b></span><span>车组成员 <b>'+counts.crew+
  '</b></span><span>待进 / 补员 <b>'+counts.waitingGroups+' 队</b></span></div><div class="state15">'+lines.join('')+'</div>'
}
function pathOf(n){
 const nodes=[];
 for(let p=n;p;p=p.parent)nodes.unshift(p);
 return nodes
}
function sum(n){
 const {men,ready,waitingGroups}=n.count;
 return ready?men+' 人 / '+ready+' 队'+(waitingGroups?' · 待进 '+waitingGroups+' 队':''):
  waitingGroups?waitingGroups+' 队待进 / 补员':'已退出演习'
}
function address(n){
 return pathOf(n).map(m=>btn('tree',safe(m.name),'data-node="'+m.key+'"')).join('<i>›</i>')
}
function addressOf(p,zones){
 let distance=Infinity,id=-1;
 for(const [i,zone] of zones.entries()){
  const d=Math.hypot(p.x-zone.x,p.z-zone.z);
  if(d<distance){distance=d;id=i}
 }
 if(id<0||!LETTERS[id])return point(p);
 const zone=zones[id],a=LETTERS[id];
 if(distance<1)return a+' '+safe(zone.name);
 const bearing=['东','东南','南','西南','西','西北','北','东北'];
 const k=Math.round(Math.atan2(p.z-zone.z,p.x-zone.x)*4/Math.PI);
 return a+' '+bearing[(k+8)%8]+' '+Math.round(distance)+'m'
}
function routeBox(steps,chosen,zones){
 if(!steps.length)return '<div class="empty15">点选地图设置第一站。也可直接点信标。<br>各班自己寻路，箭头只表示顺序。</div>';
 return steps.map((p,i)=>'<div class="leg15" data-leg="'+i+'"><b>'+(i+1)+'</b>'+
  btn('toggle',short(p.mode),'title="切换机动或推进"')+
  btn('replace',i===chosen?'点图改位':addressOf(p,zones),'title="'+point(p)+' · 在图上改位" aria-pressed="'+(i===chosen)+'"')+
  btn('up','↑','aria-label="前移第 '+(i+1)+' 站"'+(!i?' disabled':''))+
  btn('down','↓','aria-label="后移第 '+(i+1)+' 站"'+(i===steps.length-1?' disabled':''))+
  btn('remove','×','aria-label="删除第 '+(i+1)+' 站"')+'</div>').join('')
}
function childList(n,s,team,planning){
 const rows=n.children.length?n.children:n.parent?.children||[];
 return rows.map(m=>{
  const leaf=!m.children.length;
  const u=m.units[0],desc=leaf?[orderSource16(u,team),situation(s,u,team,planning)].filter(Boolean).join(' · '):sum(m);
  return btn('tree','<b>'+safe(m.name)+'</b><small>'+safe(desc)+'</small>',
   'data-node="'+m.key+'" aria-pressed="'+(n.key===m.key)+'"')
 }).join('')
}
function fit(s,units){
 const [l,b,r,t]=boundsFor(s.rules),on=units.filter(u=>!u.out&&!u.dead);
 const points=on.length?on:units;
 const mean=k=>points.reduce((n,v)=>n+v[k],0)/Math.max(1,points.length);
 return {x:clamp(mean('x')||0,l,r),z:clamp(mean('z')||0,b,t),zoom:s.rules.field==='campus'?2:1}
}
function mapPreview(image,svg,s,units,view,steps){
 const [l,b,r,t]=boundsFor(s.rules),w=r-l,h=t-b,W=w/view.zoom,H=h/view.zoom;
 const x=clamp(view.x-W*.5,l,r-W),z=clamp(view.z-H*.5,b,t-H);
 const px=a=>1000*(a-x)/W,py=a=>620*(a-z)/H;
 const circle=(u,i)=>'<g transform="translate('+px(u.x)+' '+py(u.z)+')"><circle r="18" fill="#e4bd62" stroke="#20281f" stroke-width="4"/><text>'+i+'</text></g>';
 const first=units.find(u=>!u.dead&&!u.out);
 const path=[...(first?[first]:[]),...steps].map(p=>px(p.x)+','+py(p.z)).join(' ');
 const targets=s.zones.map((p,i)=>'<g transform="translate('+px(p.x)+' '+py(p.z)+')"><circle r="17" fill="#162b29" stroke="#fdf2ca" stroke-width="3"/><text fill="#fdf3dd">'+LETTERS[i]+'</text></g>').join('');
 const own=units.filter(u=>!u.dead&&!u.out).map(u=>'<circle cx="'+px(u.x)+'" cy="'+py(u.z)+'" r="7" fill="'+(u.t?'#ff937e':'#9cdcff')+'" stroke="#0c2626" stroke-width="2.5"/>').join('');
 const current=units.length===1&&first?.path?.length?'<polyline stroke="#b7dce5" opacity=".9" stroke-width="4" fill="none" points="'+[first.x,first.z].map((v,i)=>i?py(v):px(v)).join(',')+' '+first.path.map(([a,b])=>px(a)+','+py(b)).join(' ')+'"/>':'';
 svg.innerHTML=targets+own+current+'<polyline fill="none" stroke="#f6cd68" stroke-dasharray="11 5" stroke-width="4" points="'+path+'"/>'+steps.map((p,i)=>circle(p,i+1)).join('');
 Object.assign(image.style,{width:320000/W+'%',height:198400/H+'%',left:(-1600-x)*100/W+'%',top:(-1152-z)*100/H+'%'});
 return (a,b)=>({x:x+clamp(a,0,1)*W,z:z+clamp(b,0,1)*H})
}
export function orderDesk(g,P,{modal,close,choose,issue,allowed,toast}){
 function open(){
  if(!allowed())return;
  const s=g.s,{tree,root,common}=roster(s,g.team);
  let picked=g.selected.map(i=>s.u[i]).filter(u=>u&&!u.out&&!u.hidden&&u.t===g.team);
  if(!picked.length)picked=root.units.filter(u=>!u.out);
  if(!picked.length)return toast('本方没有可调动的部队');
  let node=common(picked.map(u=>u.i)),units=picked,view=fit(s,units);
  let steps=[],history=[],selected=-1,preview='move',mixed=false;
  let following=false;
  const current=()=>units.filter(u=>!u.dead&&!u.out&&!u.infil&&!u.jobSite);
  const future=()=>s.battle?units.filter(u=>u.dead&&!u.out&&!u.infil&&!u.jobSite):[];
  function read(){
   const now=current(),later=future();
   following=!!later.length&&(!now.length||later.every(u=>u.later15));
   const live=following?now.concat(later):now,route=live[0]?.orders15||[],head=JSON.stringify(route);
   mixed=live.some(u=>intention(u)!==head);
   steps=mixed?[]:structuredClone(route);
   selected=-1;history=[]
  }
  read();
  modal('chain15','<article class="chainPlate15"><header><div><small>参演部队　 /　指挥权限</small><h2>建制与令簿</h2></div>'+
   '<div><small>'+(g.room?'联机 · 战场继续推演':'单人 · 推演暂停')+'</small><button id="back">返回战场</button></div></header>'+
   '<nav aria-label="上下级"></nav><div class="tierGrid15"><aside><div id="children15"></div></aside>'+
   '<div><div id="summary15"></div><div class="tow15">'+btn('select','选中此编组')+
   (s.battle?btn('sector','交给战区协同'):btn('hold','就地驻守'))+'</div>'+
   '<div class="tow15"><strong>行军令</strong><small id="count15"></small>'+btn('pause','暂停行军','title="只让本次选择的队伍暂停余程，不改变全局时间"')+btn('resume','续行')+'</div>'+
   '<button id="reserveMarch15" data-do="later" type="button" aria-pressed="false" hidden></button>'+
   btn('detour','前方有车 · 试算绕行','id="detour15" hidden title="仅在草稿中插入中间站，签发后执行"')+
   '<div id="legs15"></div><div class="tow15">'+btn('undo','撤销修改')+btn('clear','清空草稿')+btn('cancel','撤销现令')+'</div></div>'+
   '<div class="atlas15"><div class="tow15">'+btn('move','机动')+btn('push','推进')+'<small>点图设站</small>'+btn('out','－','aria-label="缩小"')+btn('in','＋','aria-label="拉近"')+'</div>'+
   '<div id="routeMap15"><img alt=""><svg viewBox="0 0 1000 620" preserveAspectRatio="none" aria-label="己方当前位置与拟定行军顺序"></svg></div>'+
   '<div id="places15"></div><small id="mapHint15">浅蓝线为单队现有路线，金色虚线是草稿。抵达每站的实际道路由各队计算。</small></div></div>'+
   '<footer><div id="notice15" role="status"></div>'+btn('sign','签发行军令','class="primary"')+'</footer></article>');
  const panel=$('modal').querySelector('.chainPlate15'),nav=panel.querySelector('nav'),map=$('routeMap15'),image=map.querySelector('img');
  const find=id=>panel.querySelector('[data-do="'+id+'"]');
  const photo=fieldPreview(image);
  image.src=assetURL('radar.webp');
  let locate,armed='';
  const msg=t=>{$('notice15').textContent=t};
  function update(note){
   const now=current(),later=future(),live=following?now.concat(later):now,n=units.length;
   const tracks=units.filter(u=>u.orders15?.length);
   const orderIds=[...new Set(tracks.map(u=>u.serial15).filter(Number.isInteger))];
   const serial=orderIds.length===1?'令 '+orderIds[0]+' · ':'';
   const pending=later.filter(u=>u.later15).length;
   const reserve=$('reserveMarch15');
   reserve.hidden=!later.length;
   const vehicle=units.length===1&&now.length===1&&now[0];
   find('detour').hidden=!vehicle||!roadAhead(s,vehicle);
   reserve.setAttribute('aria-pressed',String(following));
   reserve.textContent=(following?'✓ 签发时包含':'仅在场 · 点此包含')+'后续 '+later.length+' 队'+(pending?'（已有令 '+pending+' 队）':'');
   reserve.title='开启后，后续梯队在原定时间和入口接收本令。关闭时只改派在场分队，后续梯队原令保留。';
   nav.innerHTML=address(node);
   $('children15').innerHTML=childList(node,s,g.team,g.planning);
   $('summary15').innerHTML='<strong>'+(node.units.length===n?safe(node.name):'已选 '+n+' 队')+'</strong>'+indexCard(s,units,g.team,g.planning);
   $('legs15').innerHTML=routeBox(steps,selected,s.zones);
   $('count15').textContent=(history.length?'草稿 · ':serial)+steps.length+' / '+maxLegs;
   find('undo').disabled=!history.length;
   find('clear').disabled=!steps.length;
   find('pause').disabled=!tracks.some(u=>!u.paused15);
   find('resume').disabled=!tracks.some(u=>u.paused15);
   for(const m of ['move','push'])find(m).setAttribute('aria-pressed',String(m===preview));
   find('in').disabled=view.zoom>=16;find('out').disabled=view.zoom<=1;
   const fitCount=steps.length?live.filter(u=>steps.every(p=>P.clear(p.x,p.z,equipment[u.k].r))).length:0;
   // Final acceptance and paths always come from the authority.
   find('sign').disabled=!steps.length||!fitCount;
   find('sign').textContent='签发行军令 · '+(steps.length?fitCount:live.length)+' 队';
   $('places15').innerHTML=s.zones.map((z,i)=>btn('point',LETTERS[i],'data-zone="'+i+'" title="'+safe(z.name)+'"')).join('');
   locate=mapPreview(photo,map.querySelector('svg'),s,units,view,steps);
   const reach=following?'后续梯队按原时刻入场接令。':later.length?'待进队伍原令保留。':'';
   const info=steps.length?'净空预检 '+fitCount+' / '+live.length+' 队。'+(fitCount<live.length?'净空不足的队伍保留原令。':'')+reach:
    mixed?'各队路线不同。下钻到班查看，或统一改令。':'选中上级查看所属部队，点图添加路线。'+reach;
   msg(note||info)
  }
  function amend(fn){
   history.push(structuredClone(steps));if(history.length>16)history.shift();
   fn();selected=-1;armed='';update()
  }
  function append(p){
   if(selected<0&&steps.length>=maxLegs)return msg('最多安排八站。请先删除或改位。');
   amend(()=>{
    const where={x:Math.round(p.x*10)/10,z:Math.round(p.z*10)/10};
    if(selected>=0)Object.assign(steps[selected],where);
    else steps.push({...where,formation:g.formation,mode:preview})
   })
  }
  function target(id){
   const next=tree.get(id);
   if(!next||next===node&&units.length===node.units.length)return;
   if(history.length&&armed!=='tree'+id){armed='tree'+id;return msg('切换部队将清空未签发的修改。再点一次确认。')}
   node=next;units=node.units.filter(u=>!u.out);
   armed='';view=fit(s,units);read();update()
  }
  $('back').onclick=close;
  map.onclick=e=>{
   const a=map.getBoundingClientRect();append(locate((e.clientX-a.left)/a.width,(e.clientY-a.top)/a.height))
  };
  panel.onclick=e=>{
   const b=e.target.closest('[data-do]');if(!b||b.disabled)return;
   const id=b.dataset.do,leg=b.closest('[data-leg]'),i=Number(leg?.dataset.leg);
   if(id==='tree')return target(b.dataset.node);
   if(id==='later'){
    following=!following;
    return update(following?'入场时间和名额不变。后续梯队入场时重新检查路线，遇障碍会停下等候改令。':'只替换在场分队的路线，后续梯队原有任务不受影响。')
   }
   if(id==='undo'&&history.length){steps=history.pop();selected=-1;armed='';return update()}
   if(id==='clear')return amend(()=>{steps=[]});
   if(id==='detour'){
    const vehicle=units[0];
    if(units.length!==1||!vehicle||steps.length>=maxLegs)return msg('最多八站，先为绕行留出一站。');
    const alt=alternate15(P,s,vehicle,equipment,steps[0]);
    if(!alt.via)return msg(alt.why);
    amend(()=>{
     if(!steps.length)steps.push({x:alt.goal[0],z:alt.goal[1],mode:vehicle.mode,formation:g.formation});
     steps.unshift({x:alt.via[0],z:alt.via[1],mode:'move',formation:g.formation});
     view={x:(vehicle.x+alt.goal[0])*.5,z:(vehicle.z+alt.goal[1])*.5,zoom:16}
    });
    return msg('绕行草稿 · 约 '+Math.round(alt.total)+' 米。签发后改为手动行军，路况可能变化。')
   }
   if(id==='move'||id==='push'){preview=id;return update(id==='push'?'推进途中遇敌交战。点图添加站点。':'机动优先抵达目的地。点图添加站点。')}
   if(id==='point')return append(s.zones[+b.dataset.zone]);
   if(id==='in'||id==='out'){
    if(id==='in'&&steps.length){view.x=steps.at(-1).x;view.z=steps.at(-1).z};
    view.zoom=clamp(view.zoom*(id==='in'?2:.5),1,16);return update()
   }
   if(id==='replace'){selected=selected===i?-1:i;return update(selected<0?'已取消改位':'点击图上新位置，替换第 '+(i+1)+' 站')}
   if(id==='toggle')return amend(()=>{steps[i].mode=steps[i].mode==='push'?'move':'push'});
   if(id==='remove')return amend(()=>steps.splice(i,1));
   if(id==='up'||id==='down')return amend(()=>{const j=i+(id==='up'?-1:1);[steps[i],steps[j]]=[steps[j],steps[i]]});
   const ids=units.filter(u=>!u.out).map(u=>u.i);
   if(!ids.length)return msg('该编组已退出演习');
   if(id==='cancel'&&armed!=='cancel'){armed='cancel';return msg('撤销任务后原地待命。再点一次确认。')}
   close();choose(ids);
   if(id==='select')return;
   if(id==='sign')return issue('itinerary',{action:'replace',steps:structuredClone(steps),includeWaiting:following});
   if(id==='resume'||id==='pause')return issue('itinerary',{action:id});
   if(id==='sector')return issue('front',{front:-1});
   if(id==='hold'||id==='cancel')return issue(id)
  };
  update()
 }
 return open
}
