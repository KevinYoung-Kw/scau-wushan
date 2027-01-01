// SPDX-License-Identifier: MIT
// A cut is always between two authoritative operations. An operation index,
// not just the clock, distinguishes commands signed at the same paused tick.
// No world object in this module belongs to a room or to a displayed view.
import {reviewTrack,reviewTick} from './review15.js';

const tick=t=>Math.round(t*20);
const phase=s=>s.battle?.phase??-1;
export function makeRecord(config){
 return {version:15,config:{...config},orders:[]}
}
export function addPump(rec,at,team){
 // Keep a separate entry for each pump: an existing bookmark may point
 // between two pumps at exactly the same game time.
 rec.orders.push({at,t:team,pump:true})
}
export function replayAction(B,s,e,team,delegate){
 if(e.t!==team||!Number.isFinite(e.at))throw Error('指令与席位不匹配');
 if(e.pump)B.pump(s);
 else if(typeof e.auto==='boolean')delegate(e.auto);
 else if(e.o)B.order(s,team,structuredClone(e.o))
}

// Bounded in-memory history. Always retain the opening and each change of
// sector, even in a long realism game. Intermediate anchors are thinned
// by time separation, not by a frame counter or by the outcome of a fight.
export function chronicle(){
 let gates=[],samples=[],pins=[],contact=[],branch=[],serial=0;
 const all=()=>[...gates,...samples,...pins,...contact,...branch].sort((a,b)=>a.at-b.at||a.count-b.count||a.id-b.id);
 function reset(){gates=[];samples=[];pins=[];contact=[];branch=[];serial=0}
 function remember(world,rec,ui,kind='auto'){
  const s=world.s,at=tick(s.time),stage=phase(s);
  if(s.win>=0||world.team!==rec.config.team)return;
  const item={kind,id:++serial,at,stage,count:rec.orders.length,world,ui:structuredClone(ui)};
  if(kind==='branch'){
   // Taking over a replay is not a request to spend a personal bookmark.
   // At the exact same operation index reuse the existing visible anchor.
   const same=[...gates,...contact,...pins].find(m=>m.at===at&&m.count===item.count);
   if(same){same.adopted=true;return same}
   samples=samples.filter(m=>m.at!==at||m.count!==item.count);
   branch=[item]
  }else if(kind==='contact'||kind==='entry')contact=[item];
  else if(kind==='pin'){
   pins=pins.filter(a=>a.at!==at||a.count!==item.count);
   pins.push(item);
   if(pins.length>3)pins.shift()
  }else if(!gates.length||stage>gates.at(-1).stage){
   item.kind=gates.length?'gate':at?'loaded':'start';
   gates.push(item)
  }else{
   const last=all().at(-1);
   if(at-last.at<20*20)return;
   samples.push(item);
   // Preserve the newest two. Filling a gap from a previous saved clock
   // costs at most a few seconds of simulation in a typical short game.
   if(samples.length>10){
    let cost=Infinity,remove=0;
    const a=all();
    for(let i=0;i<samples.length-2;i++){
     const j=a.indexOf(samples[i]);
     const d=a[j+1].at-a[j-1].at;
     if(d<cost){cost=d;remove=i}
    }
    samples.splice(remove,1)
   }
  }
  return item
 }
 function fork(at,count){
  const keep=m=>m.at<at||m.at===at&&m.count<=count;
  gates=gates.filter(keep);samples=samples.filter(keep);pins=pins.filter(keep);contact=contact.filter(keep);branch=branch.filter(keep)
 }
 return {reset,remember,fork,all,find:id=>all().find(m=>m.id===id),
  before:at=>all().filter(m=>m.at<=at).at(-1),gate:n=>gates.find(g=>g.stage===n),
  get phases(){return gates.filter(g=>g.stage>=0&&g.kind!=='loaded').map(g=>g.stage)},
  visible:()=>[...gates,...pins,...contact,...branch,...samples.slice(-2)].sort((a,b)=>a.at-b.at||a.count-b.count)}
}

export function playHead(B,s,orders,index,team,auto,change){
 let next=index;
 function flush(){
  while(next<orders.length&&tick(orders[next].at)<=tick(s.time)){
   replayAction(B,s,orders[next++],team,value=>{
    auto=value;change(auto)
   })
  }
  return next
 }
 return {flush,get next(){return next},get auto(){return auto}}
}

// Used only by local single-player review. The caller owns a deep clone of
// the cut. Yield regularly on a fallback browser without a simulation worker.
export function rebuild(B,save,orders,count,until,delegate,stop){
 const {s,team}=save;
 if(!Number.isSafeInteger(until)||until<tick(s.time)||until>20*86400||
  !Number.isInteger(count)||count<0||count>orders.length)throw Error('回看时间无效');
 const log=save.review15||reviewTrack(s);
 const head=playHead(B,s,orders,count,team,save.auto,enabled=>delegate(s,team,enabled));
 function advance(ms=18){
  const start=performance.now();
  while(tick(s.time)<until&&s.win<0){
   head.flush();
   B.step(s,.05,head.auto?2:team?3:1);
   reviewTick(log,s);
   // First contact can stop early. A normal replay must still reach its
   // exact requested tick, even if a shot occurs on the way there.
   if(stop&&s.win<0&&stop(s)){head.flush();return true}
   if(performance.now()-start>=ms)return false
  }
  if(tick(s.time)!==until)throw Error('回看与战报不一致，已保留原局');
  head.flush();
  return true
 }
 return {advance,log,head,get time(){return tick(s.time)}}
}
