// SPDX-License-Identifier: MIT
import {LETTERS} from './battlefield.js';
import {stepName} from './breakthrough.js';
import {chapters} from './organization.js';
import {reviewTime as fmt,lossWindow} from './review15.js';

const safe=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const num=n=>Number.isFinite(n)?Math.round(n*1000)/1000:'—';
const pct=x=>Math.max(0,Math.min(100,x*100));
const progress=bar=>Number.isFinite(bar)?Math.floor(pct((bar+1)/2)):null;
const stamp=t=>Math.round(t*100)/100;
const names={move:'机动',push:'推进',hold:'驻守',return:'归建',target:'指定目标',safe:'切换射击',
 breach:'破障',assign:'分派任务',cancel:'取消任务',deploy:'部署',plan:'阶段计划',advance:'执行下一阶段',
 unplan:'撤销计划',stance:'调整姿态',front:'战线调度',defense:'防空调度',op:'限时任务',line:'阵线调度',
 itinerary:'行军令簿',rush:'补给',smoke:'施放烟幕',work:'工事',build:'工程调度',infil:'信标接入'};
const air={drop:'请求航空投放',return:'航空返航',patrol:'空中巡查',hunt:'对地支援',quiet:'切换静默'};

// Only accepted player orders are supplied by the local replay. AI and
// standing orders may also increment stats.orders. Do not conflate them.
function ownOrders(orders,t,end,track){
 if(!Array.isArray(orders))return [];
 const events=[];
 for(const e of orders){
  if(e?.t!==t||!Number.isFinite(e.at)||e.at<0||stamp(e.at)>end)continue;
  const at=stamp(e.at);
  if(typeof e.auto==='boolean'){events.push({at,text:e.auto?'开启协同':'关闭协同'});continue}
  const o=e.o;if(!o)continue;
  const support=['air','artillery','smoke','rush'].includes(o.mode);
  const title=o.mode==='front'&&o.front===-1?'协同分流':o.mode==='artillery'?(o.kind==='smoke'?'远程烟幕':'炮火急袭'):
   o.mode==='air'?(air[o.action]||'航空调度'):o.mode==='infil'&&o.action==='cancel'?'撤销接入':names[o.mode];
  let zone=Number.isInteger(o.zone)&&LETTERS[o.zone]?o.zone:null;
  if(o.mode==='front'&&o.front>=0&&!track?.sampled&&track?.at===end){
   const gate=track.phases?.find(p=>p.start<=at&&at<p.end);
   zone=gate?.flags[o.front]?.id??null
  }
  const selected=!support&&Array.isArray(o.ids)&&o.ids.length?' · 选中 '+o.ids.length+' 队':'';
  const text=(typeof title==='string'?title:'调度')+(zone==null?'':' · '+LETTERS[zone])+selected;
  events.push({at,zone,text,support})
 }
 return events.sort((a,b)=>a.at-b.at)
}

function jump(ctx,at,zone,label='回看'){
 if(!Number.isFinite(at)||at<0||stamp(at)>ctx.end)return '';
 const time=`<time>${fmt(at)}</time>`;
 const text=(label?label+' ':'')+time;
 if(!ctx.replay||stamp(at)<ctx.replayFrom)return label&&label!=='回看'?text:time;
 const terminal=stamp(at)===ctx.end&&ctx.end>0;
 const flag=Number.isInteger(zone)&&LETTERS[zone]?` data-review-zone="${zone}"`:'';
 const suffix=terminal?' · 定位终局前一帧':'';
 return `<button type="button" data-review-at="${stamp(at)}"${flag} aria-label="回看${label==='回看'?'':label} ${fmt(at)}${suffix}"${terminal?' title="定位终局前一帧"':''}>${text}${terminal&&label?'<small>终局前一帧</small>':''}</button>`
}
function retry(ctx,phase){
 if(!ctx.retry.includes(phase)||!stepName[phase])return '';
 return `<button type="button" data-review-retry="${phase}">重试${stepName[phase]}${stepName[phase].endsWith('区')?'':'区'}</button>`
}
function meter(best,end,total){
 if(!(total>0)||!Number.isFinite(best)||!Number.isFinite(end))return '';
 return `<div class="meter15" aria-hidden="true" style="--peak:${pct(best/total)}%;--end:${pct(end/total)}%"></div>`
}
function focus(ctx,title,line,bar,at,zone,retryPhase){
 return `<div class="focus15"><div><h3>${title}</h3>${bar}<p>${line}</p></div><div class="focusActions15">${jump(ctx,at,zone)}${retry(ctx,retryPhase)}</div></div>`
}
function siegeFocus(s,t,ctx){
 const {track}=ctx,row=track.phases.at(-1),hold=s.rules.holdTime;
 const remaining=row.flags.filter(f=>!f.secured).sort((a,b)=>b.best-a.best||b.bar-a.bar);
 const closest=remaining[0],sample=track.sampled||track.from?'记录中':'';
 if(closest){
  const f=closest,id=f.id,zone=s.zones[id],name=LETTERS[id]+' '+safe(zone?.name);
  const more=remaining.length>1?' · '+remaining.slice(1).map(f=>LETTERS[f.id]).join('、')+' 也未稳固':'';
  const label=t?'防线压力':'推进记录';
  if(f.best>0){
   const next=f.reset!=null?' · '+fmt(f.reset)+' 计时归零':f.pause?' · '+fmt(f.pause.at)+' '+safe(f.pause.why)+(f.pause.why==='暂停'?'':'停表'):'';
   return focus(ctx,`${label}　${name} · ${sample}蓝方稳固最高 ${num(f.best)} / ${num(hold)} 秒`,
    `终局 ${num(f.held)} 秒 · 峰值距该点稳固还差 ${num(hold-f.best)} 秒${next}${more}`,meter(f.best,f.held,hold),f.at,id,row.phase)
  }
  const bar=progress(f.bar),last=progress(zone?.bar);
  const status=f.barAt==null?'未见夺控进度':`${sample}蓝方夺控最高 ${bar}%`;
  return focus(ctx,`${label}　${name} · ${status}`,
   `${last==null?'':'终局夺控 '+last+'% · '}夺控后还需稳固 ${num(hold)} 秒${more}`,meter(bar,last,100),f.barAt??row.start,id,row.phase)
 }
 // A defender can also win by running down the clock. Show the smallest
 // real margin at a cleared sector, never a hypothetical win percentage.
 const tight=track.phases.filter(r=>!r.partial&&r.flags.every(f=>f.secured))
  .sort((a,b)=>(a.deadline-a.end)-(b.deadline-b.end))[0];
 if(!tight)return '';
 const last=tight.flags.find(f=>f.securedAt===tight.end);
 const slack=Math.max(0,tight.deadline-tight.end);
 return focus(ctx,`${sample}时限最紧　${stepName[tight.phase]}${stepName[tight.phase].endsWith('区')?'':'区'} · ${tight.overtimeAt!=null?'加时':''}剩余 ${fmt(slack)}`,
  `蓝方在 ${fmt(tight.end)} 突破，结余 ${num(tight.endTickets)} 票。终局蓝方剩余 ${num(s.battle.tickets)} 票。`,
  '',tight.end,last?.id,tight.phase)
}

function otherFocus(s,t,ctx){
 const {track}=ctx,b=track.best[t];if(!b)return '';
 const scope=track.sampled||track.from?'记录内':'';
 if(track.kind==='held'){
  const chapter=chapters[s.rules.chapter];
  if(chapter&&t)return '';
  const target=chapter?.seconds??20,clock=s.wg?.holdClock?.[t]||0;
  if(b.mark>0||chapter){
   const goal=chapter?chapter.goal:'同时稳控至少 7 点';
   return focus(ctx,`${goal} · ${scope}最长 ${num(b.mark)} / ${target} 秒`,
    `终局计时 ${num(clock)} 秒`+(b.mark<target?` · 距计时目标还差 ${num(target-b.mark)} 秒`:''),
    meter(b.mark,clock,target),b.mark?b.at:null,chapter===chapters[0]?0:null)
  }
  return focus(ctx,`我方${scope}同时稳控最多 ${b.value} 点`,'稳控至少 7 点并保持 20 秒可达成控点胜利。','',b.value?b.at:null)
 }
 const kill=track.kind==='kills',values=kill?s.kills:s.score,label=kill?'击退':'积分';
 if(!(b.mark>0||values[t]>0))return '';
 const diff=num(values[t]-values[1-t]);
 const lead=b.mark>0?`我方${scope}最大领先 ${num(b.mark)}`:'我方终局 '+num(values[t]);
 return focus(ctx,`${label}　${lead}`,`终局我方 ${num(values[t])} · 对方 ${num(values[1-t])} · 差值 ${diff>0?'+':''}${diff}`,
  '',b.mark>0?b.at:ctx.end,b.mark>0?b.focus:s.activeZone)
}

function chart(ctx,field=false){
 const {track}=ctx,points=field?track.field:track.points;
 if(!points||points.length<2||track.at<=track.from)return '';
 const tickets=!field&&track.kind==='tickets',own=field&&points[0].length===2;
 const cols=tickets||own?[1]:[1,2];
 const peak=points.reduce((n,p)=>Math.max(n,...cols.map(j=>p[j])),1);
 if(!Number.isFinite(peak))return '';
 const x=t=>(4+(t-track.from)/(track.at-track.from)*592).toFixed(2);
 const y=v=>(77-71*v/peak).toFixed(2);
 const path=j=>points.map((p,i)=>!i?`M${x(p[0])} ${y(p[j])}`:
   field||track.kind==='score'||track.sampled?`L${x(p[0])} ${y(p[j])}`:`H${x(p[0])}V${y(p[j])}`).join('');
 const labels={tickets:'蓝方兵力票',score:'积分',kills:'击退分队',held:'同时稳控点数'};
 const range=(track.from>0?'记录片段':'全程')+(track.sampled||field||track.kind==='score'?'采样':'');
 const label=range+' · '+(field?(own?'我方在场人数':'在场人数'):labels[track.kind]);
 const first=fmt(track.from),last=fmt(track.at);
 const legend=field?(own?`<span>${num(points.at(-1)[1])} 人</span>`:
  `<span><b class="blue">蓝 ${num(points.at(-1)[1])} 人</b><b class="red">红 ${num(points.at(-1)[2])} 人</b></span>`):tickets?`<span>${num(points[0][1])} → ${num(points.at(-1)[1])} 票</span>`:
  '<span><b class="blue">蓝方</b><b class="red">红方</b></span>';
 const lead=track.phases.slice(1).map(p=>`<path d="M${x(p.start)} 4V79" stroke="#f5cd7c" opacity=".6" stroke-dasharray="3 3"/>`).join('');
 const lines=cols.map(j=>`<path d="${path(j)}" fill="none" stroke="currentColor" stroke-width="2" class="${own&&ctx.team||j===2?'red':'blue'}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join('');
 return `<figure class="chartBox trend15"><figcaption>${label}${legend}</figcaption>
  <div><span>${num(peak)}</span><svg viewBox="0 0 600 82" preserveAspectRatio="none" role="img" aria-label="${label}，${first} 到 ${last}">
  <path d="M4 6H596 M4 41H596 M4 77H596" stroke="#d0dcc43b" stroke-dasharray="4 4"/>${lead}${lines}</svg></div>
  <footer>${first}${lead?'<span>金色虚线为转区时刻</span>':''}<time>${last}</time></footer></figure>`
}

function orderCount(ctx,from,to){
 if(!ctx.orders.length)return '';
 const rows=ctx.orders.filter(e=>e.at>=from&&e.at<to);
 return ` · 我方记录 ${rows.length} 条，含支援令 ${rows.filter(e=>e.support).length} 条`
}

function ledger(ctx){
 const {track}=ctx,window=lossWindow(track);
 const note=track.sampled?'按收到的画面采样，转区时间和计数以采样点为准。':
  track.from?'从 '+fmt(track.from)+' 开始记录，首行仅计入已记录时段。':'';
 const rows=track.phases.map(row=>{
  const {phase,start,end,deadline,startTickets,endTickets,credit,losses}=row;
  const over=row.overtimeAt!=null;
  const excess=losses-(startTickets+credit-endTickets);
  const flags=row.flags.map(f=>{
   const text=f.securedAt!=null?jump(ctx,f.securedAt,f.id,LETTERS[f.id]+' 稳固'):
    f.secured?LETTERS[f.id]+' 已稳固':f.at!=null?jump(ctx,f.at,f.id,LETTERS[f.id]+' 最高 '+num(f.best)+' 秒'):
    f.barAt!=null?jump(ctx,f.barAt,f.id,LETTERS[f.id]+' 夺控 '+progress(f.bar)+'%'):LETTERS[f.id]+' 未稳固';
   return `<span>${text}</span>`
  }).join('');
  const elapsed=fmt(end-start),title=stepName[phase]+(row.partial?'*':'');
  return `<details class="sector15">
   <summary aria-label="${title}，用时 ${elapsed}，蓝方损失 ${num(losses)} 人，补票 ${num(credit)}，结余 ${num(endTickets)} 票。展开或收起区段">
    <b>${title}</b><time>${elapsed}</time><span>${num(losses)}</span><span>${credit>0?'+':''}${num(credit)}</span><strong>${num(endTickets)}</strong>
   </summary>
   <div><p>${fmt(start)} → ${fmt(end)} · 截止 ${fmt(deadline)}${row.carried?' · 结转 '+num(row.carried)+' 秒':''}${over?' · '+fmt(row.overtimeAt)+' 起加时':''}</p>
    <p>起始 ${num(startTickets)} 票 · 实扣 ${num(startTickets+credit-endTickets)} 票${excess>0?' · 超出余票的 '+num(excess)+' 人计入损失':''}${orderCount(ctx,start,end)}</p>
    <div class="rowOps15">${jump(ctx,start,null,row.partial?'记录起点':'开区')}${flags}${retry(ctx,phase)}</div></div>
  </details>`
 }).join('');
 const total=track.phases.reduce((n,r)=>n+r.losses,0);
 const credits=track.phases.reduce((n,r)=>n+r.credit,0);
 const burst=window?`<div class="burst15"><p><b>蓝方损失最集中的 30 秒</b>　${fmt(window.start)} → ${fmt(window.end)} · ${window.losses} 人${orderCount(ctx,window.start,window.end)}</p>${ctx.replay?jump(ctx,window.start,null,'回看'):''}</div>`:'';
 return `<div class="ledger15">
  <div class="ledgerHead15"><h3>分区账本</h3><span>蓝方损失 ${num(total)} 人 · 补充 ${num(credits)} 票</span></div>
  ${note?'<p>'+note+'</p>':''}
  <div class="ledgerCols15"><span>区段</span><span>用时</span><span>损失</span><span>补票</span><span>结余</span></div>${rows}${burst}
 </div>`
}

function logs(s,t,ctx){
 const commands=Array.isArray(s.commandLog?.[0])?s.commandLog[t]:s.commandLog;
 function group(title,lines){
  if(!lines?.length)return '';
  return `<details class="logFold"><summary>${title} <span>${lines.length} 条</span></summary>
   ${ctx.replay?'<p class="reviewHint15">'+(ctx.replayFrom?'从读档点 '+fmt(ctx.replayFrom)+' 起，':'')+'点击时间回看。指令按接收时刻列出，执行情况见当时画面。</p>':''}
   <div class="milestones" tabindex="0">${lines.map(e=>`<p>${jump(ctx,e.at,e.zone,'')}<span>${safe(e.text)}</span></p>`).join('')}</div></details>`
 }
 const recorded=[...s.timeline||[],...(commands||[]).map(e=>({...e,text:'我方 · '+e.text}))].sort((a,b)=>a.at-b.at);
 return group('我方支援令',ctx.orders.filter(e=>e.support))+group('我方指令与协同',ctx.orders.filter(e=>!e.support))+group('演习记录',recorded)
}

export function debrief(s,t,options={}){
 const end=stamp(s.time),track=options.track;
 const ctx={track,team:t,end,orders:ownOrders(options.orders,t,end,track),replay:!!options.replay,replayFrom:options.replayFrom||0,
  retry:Array.isArray(options.retry)?options.retry:[]};
 const result={focus:'',ledger:'',chart:'',logs:logs(s,t,ctx)};
 // Old saves, network games and incomplete recording must not acquire a
 // made-up opening balance or turn a rolling history into a full match.
 if(track?.version!==15||track.at!==end||track.from>=end||!track.points?.length||
    (s.battle?track.phases?.at(-1)?.phase!==s.battle.phase:track.kind==='tickets'))return result;
 result.chart=chart(ctx);
 if(s.battle){
  result.focus=siegeFocus(s,t,ctx);
  const field=s.win>=0&&chart(ctx,true);
  if(field)result.chart=`<div class="curves15">${result.chart}${field}</div>`;
  result.ledger=ledger(ctx)
 }else result.focus=otherFocus(s,t,ctx);
 return result
}
