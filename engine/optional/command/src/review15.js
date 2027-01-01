// SPDX-License-Identifier: MIT
import {frontIds} from './breakthrough.js';

// Match time is in seconds. Keep 50 ms ticks distinct even at 100 minutes.
const stamp=t=>Math.round(t*100)/100;
export function reviewTime(t){
 if(!Number.isFinite(t))return '—';
 const n=Math.max(0,Math.round(t*100)),pad=x=>String(x).padStart(2,'0');
 return pad(Math.floor(n/6000))+':'+pad(Math.floor(n/100)%60)+'.'+pad(n%100)
}
function metric(s){
 if(s.battle)return 'tickets';
 if(s.rules.mode==='eliminate')return 'kills';
 if(s.rules.mode==='control'&&s.rules.exercise==='real'&&s.rules.field==='campus')return 'held';
 return 'score'
}

// This journal can travel in a single-player checkpoint. It holds only
// scalar observations, never units, enemy orders, route jobs or sightings.
export function reviewTrack(s){
 const track={version:15,kind:metric(s),from:stamp(s.time),at:null,sampled:false,
  points:[],field:[],phases:[],best:[null,null]};
 return reviewTick(track,s)
}

function openPhase(s,at,partial){
 const b=s.battle;
 return {phase:b.phase,start:at,end:at,partial,deadline:stamp(b.deadline),carried:b.carried||0,
  overtimeAt:b.overtimeAt==null?null:stamp(b.overtimeAt),
  startTickets:b.tickets,endTickets:b.tickets,startSpent:b.spent,losses:0,credit:0,
  flags:frontIds(b.phase).map(id=>({id,bar:-1,barAt:null,held:0,best:0,at:null,
   secured:!!s.zones[id]?.secured,securedAt:null,reset:null,pause:null}))}
}

function observeFlags(row,s,at){
 for(const f of row.flags){
  const z=s.zones[f.id];if(!z||f.secured)continue;
  if(z.bar>f.bar){f.bar=z.bar;f.barAt=at}
  const held=stamp(z.held||0);
  if(held>f.best){
   f.best=held;f.at=at;f.reset=null;f.pause=null
  }else if(held===0&&f.held>0&&f.reset==null)f.reset=at;
  else if(s.win<0&&held>0&&held===f.held&&f.pause==null&&!f.reset&&!z.secured){
   // Ticket exhaustion is adjudicated before capture. A final tick
   // with unchanged time is not evidence of an interruption.
   // A contested or closed point can keep its accumulated time. A lost
   // point resets the clock. Presence is not exposed by the seat view.
   f.pause={at,why:z.closed>s.time?'封锁':z.contest?'争夺':'暂停'}
  }
  f.held=held;
  if(z.secured){f.secured=true;f.securedAt=at}
 }
}

function trackSiege(track,s,at){
 const b=s.battle,prev=track.points.at(-1);
 let row=track.phases.at(-1);
 if(!row){
  row=openPhase(s,at,at>0||b.phase>0);track.phases.push(row)
 }
 // A tick can debit the last casualties, secure a flag, pay the actual
 // (capped) credit and advance the sector. Settle all four on the old row.
 observeFlags(row,s,at);
 row.end=at;row.endTickets=b.tickets;row.losses=b.spent-row.startSpent;
 const changed=row.phase!==b.phase;
 if(changed){
  row.credit=b.tickets-Math.max(0,row.startTickets-row.losses);
  row=openPhase(s,at,false);track.phases.push(row);
  observeFlags(row,s,at)
 }else{
  row.deadline=stamp(b.deadline);
  if(b.overtimeAt!=null)row.overtimeAt=stamp(b.overtimeAt)
 }
 // Raw single-player state has both admission counters. A perspective
 // has only its own ledger. Never count redacted units as casualties.
 const field=track.field??=[],last=field.at(-1);
 if(!last||at-last[0]>=5-1e-6||changed||s.win>=0){
  if(Array.isArray(b.arrived)&&Array.isArray(s.u)){
   let blue=0,red=0;
   for(const u of s.u)if(!u.dead&&!u.out){
    if(u.t===0)blue+=u.people??1;else red+=u.people??1
   }
   field.push([at,blue,red])
  }else if(Number.isFinite(b.ledger?.field))field.push([at,b.ledger.field])
 }
 // Every change of balance is represented at its actual simulation time.
 // "spent" counts lost personnel even when the last debit clamps at zero.
 if(!prev||changed||prev[1]!==b.tickets||prev[2]!==b.spent||s.win>=0)
  track.points.push([at,b.tickets,b.spent])
}

function trackOther(track,s,at){
 let values,focus=s.rules.mode==='rotate'?s.activeZone:null;
 if(track.kind==='held'){
  values=[0,0];
  for(const z of s.zones)if((z.team===0||z.team===1)&&!z.contest&&!(z.closed>s.time))values[z.team]++;
 }else values=track.kind==='kills'?s.kills:s.score;
 for(let t=0;t<2;t++){
  const clock=stamp(s.wg?.holdClock?.[t]||0),best=track.best[t];
  const mark=track.kind==='held'?clock:Math.round((values[t]-values[1-t])*1e6)/1e6;
  if(!best||mark>best.mark||track.kind==='held'&&mark===best.mark&&values[t]>best.value)
   track.best[t]={mark,at,value:values[t],other:values[1-t],focus}
 }
 const prev=track.points.at(-1);
 // Points can change every tick. Take regular samples for the graph, but
 // evaluate the lead and the objective clock above on every tick.
 if(!prev||s.win>=0||(track.kind==='score'?at-prev[0]>=2-1e-6||prev[3]!==focus:
    prev[1]!==values[0]||prev[2]!==values[1]))
  track.points.push([at,values[0],values[1],focus])
}

export function reviewTick(track,s){
 const at=stamp(s.time);
 if(track.at!=null){
  if(at<=track.at)return track;
  if(at-track.at>.050001)track.sampled=true
 }
 if(track.kind==='tickets')trackSiege(track,s,at);
 else trackOther(track,s,at);
 track.at=at;
 return track
}

// A balance can jump up at a gate. Compute gross attrition from the
// independent cumulative counter across (start, end], never net tickets.
export function lossWindow(track,seconds=30){
 if(track?.kind!=='tickets'||track.sampled||track.at-track.from<seconds)return;
 const points=track.points;
 let best,j=0;
 for(const [at,,spent] of points){
  const end=stamp(Math.max(track.from+seconds,at)),start=stamp(end-seconds);
  while(j+1<points.length&&points[j+1][0]<=start)j++;
  const losses=spent-points[j][2];
  if(losses>0&&(!best||losses>best.losses))best={start,end,losses}
 }
 return best
}
