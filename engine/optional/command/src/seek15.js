// SPDX-License-Identifier: MIT
import {ledger} from './forceLedger.js';
import {assetURL} from './assets.js';
import {rebuild} from './chronicle15.js';
import {checkpoint,resumeCheckpoint,setAutonomy} from './match13.js';

// Only a living shooter from this seat may stop the opening clock. Use
// the same short flash window as the public infantry poses (packFoot).
export function ownShot15(s,team){
 for(const u of s.u){
  if(u.t!==team||u.k!==2||u.dead||u.out||u.hidden||!(u.flash>0))continue;
  const member=u.men?.find(p=>p.hp>0&&p.flash>s.time);
  if(member)return {i:u.i,j:member.j}
 }
}

// The worker receives the private snapshot of a single-player game. The
// network decoder and the renderer never see either this message or the book.
export function seekSlice(B,request,post,aborted=()=>false,take=()=>false){
 const {world,config,orders,count,until}=request;
 const first=world||checkpoint(B,B.init(config),config.team,false);
 const s=resumeCheckpoint(B,first);
 let shot,handed=false,last=-1;
 const stop=request.opening15?next=>{
  shot=ownShot15(next,first.team);
  if(!shot)handed=take();
  return !!shot||handed
 }:null;
 const job=rebuild(B,first,orders,count,until,setAutonomy,stop);
 const run=()=>{
  if(aborted())return;
  try{
   if(job.advance(request.budget)){
    const {head,log}=job;
    post({world:checkpoint(B,s,first.team,head.auto,log),index:head.next,...(shot?{shot}:handed?{handed}:{})});
    return
   }
   if(request.opening15){
    // Send just this seat's counts and the public score. A very fast
    // fallback may yield many times within a single simulation second.
    const second=Math.floor(job.time/20);
    if(last!==second){
     const {field,losses}=ledger(s,first.team);
     post({at:job.time,brief:{field,losses,tickets:s.battle.tickets}});
     last=second
    }
   }else post({at:job.time});
   setTimeout(run,0)
  }catch(e){post({error:e.message})}
 };
 run()
}
export function seekCut({B,worker,bytes,paths,nav,world,config,orders,count,until,progress,signal,opening15=false,takeover}){
 const request={world,config,orders,count,until,opening15};
 return new Promise((resolve,reject)=>{
  let runner,finished=false,watch;
  function halt(){if(opening15&&!finished)runner?.postMessage({take15:true})}
  function end(){
   finished=true;clearTimeout(watch);runner?.terminate();runner=null;
   signal.removeEventListener('abort',cancel);takeover?.removeEventListener('abort',halt)
  }
  function cancel(){end();reject(Error('回看已取消'))}
  function fail(e){end();reject(e)}
  function receive(data){
   if(finished)return;
   if(data.error)return fail(Error(data.error));
   if(data.world){end();return resolve(data)}
   if(runner)ping();
   progress(data.at,data.brief)
  }
  function local(){
   if(finished)return;
   runner?.terminate();runner=null;clearTimeout(watch);
   try{seekSlice(B,{...structuredClone(request),budget:8},receive,()=>finished,()=>!!takeover?.aborted)}
   catch(e){fail(e)}
  }
  function ping(){clearTimeout(watch);watch=setTimeout(local,25000)}
  if(signal.aborted)return cancel();
  signal.addEventListener('abort',cancel,{once:true});
  if(!worker||typeof Worker==='undefined')return local();
  try{
   const w=runner=new Worker(assetURL('engine13.worker.js'),{name:'wushan-review'});
   w.onmessage=e=>{if(runner===w)receive(e.data)};
   w.onerror=e=>{e.preventDefault();if(runner===w)local()};
   w.onmessageerror=()=>{if(runner===w)local()};
   w.postMessage({locate15:true,bytes,paths,nav,...request,budget:80});ping();
   if(takeover?.aborted)halt();
   else takeover?.addEventListener('abort',halt,{once:true})
  }catch{local()}
 })
}
