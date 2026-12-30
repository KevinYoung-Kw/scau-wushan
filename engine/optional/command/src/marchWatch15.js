// SPDX-License-Identifier: MIT
// Local, disposable observations of our own march markers. No orders,
// raw simulation, hidden contacts or wall time enter this panel.
import {post,expanded,detailUnit} from './organization.js';
import {roadAhead} from './alternate15.js';

export function formations15(s,seat){
 const groups=new Map(),r=s.rules;
 for(const u of s.u){
  if(u.t!==seat||u.hidden)continue;
  if(!groups.has(u.group)){
   const {company,platoon}=detailUnit(u.slot);
   const owner=(u.army+1)+(r.pace==='realism'?'营':'连');
   const title=!expanded(r)?'第 '+(u.group+1)+' 组':
    u.k!==2?owner+'配属车组':r.pace==='realism'?owner+company+'连'+platoon+'排':
    owner+(1+Math.floor(u.slot%(4*r.brigades)/4))+'排';
   groups.set(u.group,{title,units:[]})
  }
  groups.get(u.group).units.push(u)
 }
 return Array.from(groups.values())
}

function watchMode(u,handoff){
 if(u.hidden||u.dead||u.out||u.paused15||u.later15||u.infil||u.jobSite||
    u.engage>=0||u.contact>=0||u.occupying||u.paceHold==='contact'||u.regroup&&u.paceHold!=='queue'||
    u.breach||u.sup>=20||!Number.isFinite(u.x)||!Number.isFinite(u.z))return '';
 if(handoff)return '重选路线';
 if(u.blocked15)return '入场接令失败';
 if(u.pending)return '等待选路';
 if(u.routeFailed&&u.manualOrder)return u.replanning?'重选路线':'手令未能抵达';
 if(!u.path?.length||u.mode==='hold')return '';
 return u.paceHold==='queue'?'等前队通过':u.paceHold==='bypass'?'正在绕行':'仍有行进路线'
}
export function marchWatch15(){
 const observations=new Map(),centres=new Map();
 let last=-1,owner=-1,phase=-1;
 function clear(){observations.clear();centres.clear();last=-1;owner=phase=-1}
 function observe(s,seat){
  const now=s.time,stage=s.battle?.phase??-1;
  if((seat!==0&&seat!==1)||!Number.isFinite(now)||s.win>=0){clear();return []}
  if(seat!==owner||stage!==phase||now<last||now-last>3)clear();
  last=now;owner=seat;phase=stage;
  const rows=[];
  for(const u of s.u){
   if(u.t!==seat)continue;
   const prev=observations.get(u.i);
   const handoff=prev?.queued!=null&&u.routeFailed&&u.replanning&&u.mode==='hold'&&
    !u.manualOrder&&now-prev.queued<=3&&s.tasks?.[u.i]?.zone===prev.zone;
   const reason=watchMode(u,handoff);
   if(!reason){observations.delete(u.i);centres.delete(u.i);continue}
   const dest=u.path?.at(-1);
   // Auto-dispatch can change the parking offset within the same zone.
   // A brief retry on that same assignment is not progress.
   const change=prev&&(prev.order!==u.serial15||prev.manual!==u.manualOrder||
    prev.zone!==s.tasks?.[u.i]?.zone||!handoff&&prev.mode!==u.mode||
    (u.manualOrder||prev.zone==null)&&dest&&prev.x1!=null&&(prev.x1-dest[0])**2+(prev.z1-dest[1])**2>64);
   const reset=!prev||change||now-prev.at>3;
   // A vehicle can reverse a few metres many times without clearing a
   // junction. Retain a wider observation only for this same assignment.
   let anchor=centres.get(u.i);
   if(u.k!==2&&(reset||!anchor||(u.x-anchor.x)**2+(u.z-anchor.z)**2>49)){
    anchor={x:u.x,z:u.z,since:now};centres.set(u.i,anchor)
   }
   const wide=anchor?Math.floor(now-anchor.since+1e-6):0;
   if(reset||(u.x-prev.x)**2+(u.z-prev.z)**2>=4){
    observations.set(u.i,{x:u.x,z:u.z,at:now,since:now,order:u.serial15,manual:u.manualOrder,
     queued:u.paceHold==='queue'?now:null,x1:dest?.[0],z1:dest?.[1],zone:s.tasks?.[u.i]?.zone,mode:u.mode});
    if(wide<20)continue
   }
   const active=observations.get(u.i);
   active.at=now;
   if(u.paceHold==='queue')active.queued=now;
   const elapsed=Math.floor(now-active.since+1e-6);
   if(elapsed<15&&wide<20)continue;
   const lead=roadAhead(s,u);
   if(elapsed<15&&!lead)continue;
   const label=expanded(s.rules)?post(u,s.rules):'分队 '+(u.slot+1);
   if(lead)rows.push({id:u.i,label,elapsed:wide>=20?wide:elapsed,
    reason:lead.engage>=0?'前方友车交战':'前方友车停留',traffic:true,span:wide>=20?7:2});
   else rows.push({id:u.i,label,reason,elapsed})
  }
  return rows.sort((a,b)=>b.elapsed-a.elapsed||a.id-b.id)
 }
 return {observe,clear}
}
