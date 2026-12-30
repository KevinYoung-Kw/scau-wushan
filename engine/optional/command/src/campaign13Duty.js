// SPDX-License-Identifier: MIT
import {chapters,count} from './organization.js';

// The local recorder holds only acknowledged player actions. Match each
// receipt against the final friendly seat view. Never infer a dispatch
// from a squad being near a flag, or describe it as causing a capture.
const tick=t=>Math.round(t*20);
const steady=(z,s)=>z&&z.team===0&&!z.contest&&!(z.closed>s.time);
const sites=['aid','cover','sand','stop','nest','tower'];
const replace=new Set(['assign','deploy','front','hold','move','push','return','line','target','plan','op',
 'advance','cancel','breach','itinerary','infil']);
const isLive=u=>u&&u.t===0&&!u.dead&&!u.out&&!u.hidden&&!u.infil&&count(u)>0;
const inRange=(p,x,z,r)=>(x-p.x)**2+(z-p.z)**2<r*r;
function present(u,p,r){
 if(!isLive(u))return 0;
 if(u.k!==2)return inRange(p,u.x,u.z,r)?count(u):0;
 // Seat views pack each living soldier in seven numbers. Use the same
 // hundredth-metre precision for an offline authority and its packed view.
 let n=0;
 if(u.foot){
  for(let j=0;j+6<u.foot.length;j+=7)
   if(u.foot[j+5]>0&&inRange(p,u.foot[j+1]/100,u.foot[j+2]/100,r))n++
 }else for(const m of u.men||[]){
  if(m.hp>0&&inRange(p,Math.round(m.x*100)/100,Math.round(m.z*100)/100,r))n++
 }
 return Math.min(n,count(u))
}
function receipt(u,zone,at,people,kind=''){
 // A row is [friendly slot, signal or -1 for a free site, signed tick,
 // people in range at the end, project kind if this is a works receipt].
 return [u.slot,zone,at,people,kind]
}
function dispatch(s,i,list,d,deadline){
 const pending=new Map();
 for(const {o,at,auto} of list){
  if(auto===true){pending.clear();continue}
  if(!o||!Array.isArray(o.ids)||!replace.has(o.mode)&&!(o.mode==='stance'&&o.stance==='guard'))continue;
  const ids=[...new Set(o.ids)];
  for(const id of ids)pending.delete(id);
  if(o.mode!=='assign'||o.kind!=='zone'||!Number.isInteger(o.zone)||!s.zones[o.zone])continue;
  if(!i&&o.zone!==0)continue;
  d.signed++;d.last=at;d.point=o.zone;
  if(!i&&ids.length>4){d.why='group';continue}
  if(at>deadline){d.why='late';continue}
  d.why='replaced';
  for(const id of ids)pending.set(id,{at,zone:o.zone})
 }
 const replies=[];
 for(const [id,{at,zone}] of pending){
  const u=s.u[id],p=s.zones[zone],task=s.tasks?.[id];
  if(!isLive(u)){d.why='lost';continue}
  if(task?.kind!=='zone'||task.zone!==zone||task.front!=null||task.until!=null||
     s.plans?.[id]||u.jobSite!=null){d.why='replaced';continue}
  if(!steady(p,s)){d.why='unsafe';continue}
  const n=present(u,p,s.rules.radius);
  if(!n){d.why='outside';continue}
  const entry=receipt(u,zone,at,n);
  if(!i){d.replies=[entry];return}
  const partner=replies.find(([slot,point])=>Math.floor(slot/16)!==Math.floor(u.slot/16)&&point!==zone);
  if(partner){d.replies=[partner,entry];return}
  replies.push(entry)
 }
 if(replies.length){d.replies=[replies[0]];d.why='split'}
}
function works(s,list,d){
 const jobs=new Map();
 for(const {o,at} of list){
  if(o?.mode!=='work'&&o?.mode!=='build')continue;
  const anchored=o.mode==='work',key=anchored?'zone'+o.zone:
   'site'+Math.round(2*o.x)+'/'+Math.round(2*o.z);
  if(o.kind==='remove'){
   if(anchored)jobs.delete(key);
   continue
  }
  if(!sites.includes(o.kind))continue;
  if(anchored?!s.zones[o.zone]:!Number.isFinite(o.x)||!Number.isFinite(o.z))continue;
  d.signed++;d.last=at;d.point=anchored?o.zone:-1;d.why='missing';
  jobs.set(key,{o,at,anchored})
 }
 for(const {o,at,anchored} of jobs.values()){
  const point=anchored?s.zones[o.zone]:s.sites?.find(p=>p.anchor==null&&p.team===0&&p.kind===o.kind&&
   p.x===Math.round(2*o.x)/2&&p.z===Math.round(2*o.z)/2);
  const work=anchored?point?.work:point;
  if(!work||work.team!==0||work.kind!==o.kind||!work.built||work.hp<=0)continue;
  if(anchored&&!steady(point,s)){d.why='unsafe';continue}
  d.why='unstaffed';
  for(const u of s.u){
   if(u?.k!==2)continue;
   const n=present(u,point,s.rules.radius);
   if(n){d.replies=[receipt(u,anchored?o.zone:-1,at,n,o.kind)];return}
  }
 }
}
export function evaluateDuty(s,orders,track){
 if(!Array.isArray(orders))return;
 const i=s.rules.chapter,limit=chapters[i].seconds,end=tick(s.time);
 const valid=track?.kind==='held'&&track.at===s.time;
 const best=valid?track.best?.[0]:null;
 const d={end,peak:s.zones.filter(z=>steady(z,s)).length,
  best:Math.min(limit*20,tick(best?.mark??s.wg?.holdClock?.[0]??0)),
  bestAt:best?tick(best.at):end,partial:!valid||!!track.sampled||track.from>0,
  signed:0,why:'none',replies:[]};
 if(valid)for(const p of track.points)d.peak=Math.max(d.peak,p[1]);
 const list=[];
 for(const e of orders)if(e?.t===0&&Number.isFinite(e.at)&&e.at>=0&&e.at<=s.time)
  list.push({o:e.o,at:tick(e.at),auto:e.auto});
 if(i===1)works(s,list,d);
 else dispatch(s,i,list,d,s.win===0?end-limit*20:end);
 if(d.replies.length===(i===2?2:1))d.why='done';
 return d
}
