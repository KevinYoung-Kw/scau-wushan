// Sector flags use public ownership and progress, plus *only* the player's
// actual credited presence. A flag click is a camera command, never an order.
const names='ABCDEFGHI';
const pct=x=>Math.max(0,Math.min(100,Math.floor(x*100)));
// The two objectives can be secured concurrently. Display the bottleneck,
// not a sum and not a prediction. No estimate uses unseen unit positions.
// A closed zone cannot accumulate hold credit until it reopens. New
// occupation and interruptions can only consume more time than this bound.
const ticks=seconds=>Math.round(seconds*20);
const seconds=n=>String(n/20);
// The tick on which the lock expires can already credit presence.
function clockBudget(z,hold,time){
 const credited=z.team===0?ticks(Math.max(0,Math.min(hold,z.held||0))):0;
 const lock=Math.max(0,Math.ceil(((z.closed||0)-time)*20-1e-6)-1);
 const sustain=ticks(hold)-credited;
 return {credited,sustain,lock,need:sustain+lock}
}
export function holdMargin(s,ids){
 const b=s.battle,hold=s.rules.holdTime;
 if(!b||s.rules.pace!=='realism'||!(hold>0)||b.overtimeAt!=null)return null;
 const left=ticks(b.deadline-s.time);
 let tight,need=0;
 for(const i of ids){
  const z=s.zones[i];
  if(!z||z.secured)continue;
  const a=clockBudget(z,hold,s.time);
  if(a.need>need){tight=z;need=a.need}
 }
 const margin=left-need;
 if(!tight||!Number.isFinite(margin)||margin>ticks(hold))return null;
 const lost=margin<0,delta=Math.abs(margin);
 // Keep the clock, its tooltip and the after-action report on the same tick.
 const key=names[tight.i],short=key+(lost?'缺':'余')+seconds(delta)+'秒';
 const why=key+' 点至少还需 '+seconds(need)+' 秒，'+
  (lost?'已比时限多 '+seconds(delta)+' 秒':'最多还能耽搁 '+seconds(delta)+' 秒')+
  '。未计移动、夺控与争夺。本区到时结算，余票不能换时间。';
 return {short,lost,why}
}

// The seat-specific field count is distinct from the public loss budget.
// Ticket exhaustion is resolved before awarding the last tick of hold.
export function ticketLine(s,ids,team){
 const b=s.battle;
 if(!b||s.win!==1||s.reason!=='进攻方兵力票耗尽'||b.tickets!==0)return '';
 const own=team===0&&b.ledger?.field>0?'在场仍有 '+b.ledger.field+' 人。':'';
 const lost=Number.isSafeInteger(b.spent)?'蓝方累计损失 '+b.spent+' 人，':'';
 let line=lost+'兵力票已用尽。'+own+'每损失 1 人扣 1 票，补员不返票。';
 if(!(s.rules.holdTime>0))return line;
 for(const i of ids){
  const z=s.zones[i];if(!z||z.secured||z.team!==0)continue;
  const a=clockBudget(z,s.rules.holdTime,s.time);
  if(a.sustain>0)line+=names[i]+' 点已控制，稳固 '+seconds(a.credited)+' / '+s.rules.holdTime+
    ' 秒，还差 '+seconds(a.sustain)+' 秒。'
 }
 return line
}

// Show current credit, even if the team's highest reading was much earlier.
export function deadlineLine(s,ids){
 const b=s.battle,hold=s.rules.holdTime;
 if(!b||s.win!==1||s.rules.pace!=='realism'||!(hold>0)||!(s.time>=b.deadline-1e-6)||
    s.reason!=='防守方守住第 '+(b.phase+1)+' 区')return '';
 const flags=[];
 for(const i of ids){
  const z=s.zones[i];if(!z||z.secured)continue;
  const a=clockBudget(z,hold,s.time);
  const state=z.team===0?'蓝方已控制，稳固 '+seconds(a.credited)+' / '+hold+' 秒':'蓝方未控制';
  const lock=z.closed>s.time?'，仍封锁 '+seconds(Math.ceil((z.closed-s.time)*20-1e-6))+' 秒':z.contest?'，仍在争夺':'';
  flags.push(names[i]+' 点 · '+state+lock+'，至少还需 '+seconds(a.need)+' 秒')
 }
 if(!flags.length)return '';
 const tickets=Number.isFinite(b.tickets)?'蓝方余 '+b.tickets+' 票，余票不能换时间。':'';
 return '本区到时。'+flags.join('。')+'。'+tickets
}
export function flagState(s,z,t){
 const key=names[z.i],hold=s.rules.holdTime;
 const secured=!!z.secured,closed=z.closed>s.time,ours=t===z.team;
 const securing=z.team===0;
 let people=0,cars=0;
 if(!secured)for(const u of s.u){
  if(!u||u.t!==t||u.dead||u.out||u.hidden||u.claimZone!==z.i||!u.occupying)continue;
  if(u.k===2)people+=u.occupying;else cars++
 }
 const credited=people+cars>0;
 const strength=credited?'计入我方 '+[people&&people+' 人',cars&&cars+' 车'].filter(Boolean).join('、'):'我方暂无有效占领单位';
 const held=Math.min(hold,Math.floor(z.held||0));
 const bar=pct(((z.bar??-1)+1)/2);
 let line,fill,tone;
 if(secured){line='已稳固';fill=100;tone='secured'}
 else if(closed){line='封锁 '+Math.ceil(z.closed-s.time)+' 秒';fill=0;tone='alert'}
 else if(securing){
  const paused=z.contest||z.present===false||t===0&&!credited;
  line=(z.contest?'争夺 ':paused?'暂停 ':'稳固 ')+held+'/'+hold;
  fill=pct(held/hold);tone=paused?'alert':'blue'
 }else{
  line=z.contest?'争夺中 '+bar+'%':bar?'蓝占 '+bar+'%':z.team===1?'红方控制':'未占领';
  fill=bar;tone=z.contest?'alert':securing||bar?'blue':'red'
 }
 const status=secured?'蓝方已稳固，不能夺回':line+' · '+strength;
 const note=closed?'封锁结束后继续计时':securing?'蓝方占领后需要稳固 '+hold+' 秒': '蓝方夺取进度从 0% 到 100%';
 return {key,name:z.name,line,fill,tone,ours,credited,title:key+' '+z.name+' · '+status+(secured?'':'。'+note)+'。点击定位到作战要图'}
}
export function sectorStrip(card,g,api){
 const root=document.createElement('div');root.id='frontFlags13';root.hidden=true;
 card.querySelector('.mGoal').after(root);
 const buttons=[0,1].map(i=>{
  const btn=document.createElement('button');btn.id='frontFlag13'+i;btn.type='button';
  btn.innerHTML='<b></b><span></span><small></small><i></i>';
  btn.onclick=()=>{
   if(!g.s.battle||root.hidden||btn.hidden)return;
   const zone=g.s.zones[Number(btn.dataset.zone)];if(!zone)return;
   api.locateFlag(zone)
  };
  root.append(btn);return btn
 });
 function write(el,v){if(el.textContent!==v)el.textContent=v}
 return function update(s,ids){
  const visible=!!s.battle;root.hidden=!visible;
  card.querySelector('.mGoal').hidden=visible;
  if(!visible)return;
  for(let i=0;i<2;i++){
   const z=s.zones[ids[i]],btn=buttons[i];btn.hidden=!z;
   if(!z)continue;
   const a=flagState(s,z,g.team),[key,name,label,bar]=btn.children;
   btn.dataset.zone=String(z.i);
   if(btn.dataset.tone!==a.tone)btn.dataset.tone=a.tone;
   if(btn.title!==a.title){btn.title=a.title;btn.setAttribute('aria-label',a.title)}
   write(key,a.key);write(name,a.name);write(label,a.line);
   key.classList.toggle('counts',a.credited);
   const fill=a.fill+'%';if(bar.style.width!==fill)bar.style.width=fill
  }
 }
}
