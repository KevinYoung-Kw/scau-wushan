// SPDX-License-Identifier: MIT
// A seat may submit requests, but never the authority/source of an order.
// Commands affect the units which accepted them, not every selected ID.
// Standing tasks keep ownership across reroutes. Movement and engagement
// are projections of live state, not a second independently ticking FSM.
import {mapPoint} from './battlefield.js';
import {frontIds} from './breakthrough.js';

const modes=new Set(['move','push','hold','return','target','safe','breach','assign','cancel','deploy','plan','advance','unplan','stance','air','front','defense','op','line','rush','smoke','artillery','work','build','infil','itinerary']);
const ground=new Set(['move','push','build','air','artillery','breach']);
const direct=new Set(['move','push','return','hold','target','breach','line','cancel']);
const replaces=new Set([...direct,'assign','front','plan','advance','deploy','op','build','infil','itinerary']);
const accessorial=new Set(['safe','air','smoke','artillery','work','defense','rush','unplan']);

// A local driver, a convoy or a passive pause cannot release command.
// In ordinary matches a completed one-shot move may be handed back to
// the bot. A signed, paused itinerary is always resumable by the owner.
export function staffMayOrder(s,u){
 if(u.out||u.manualOrder||u.later15||u.paused15||u.march15?.length||s.plans?.[u.i]?.phase)return false;
 const a=s.tasks?.[u.i];
 if(a&&a.autoSector!==true)return false;
 if(!s.battle&&u.command16?.manual){
  if(u.pending||u.path?.length||u.retryOrder||u.mode==='target'||u.mode==='breach')return false;
 }
 return true
}
export function authorize16(s,t,request,staff=false){
 if(!request||s.win>=0||(t!==0&&t!==1)||!modes.has(request.mode)||
    !Array.isArray(request.ids)||!request.ids.length||request.ids.length>s.rules.size)return;
 const ids=[];
 for(const id of new Set(request.ids)){
  if(!Number.isInteger(id))continue;
  const u=s.u[id];
  if(u?.t!==t||staff&&!staffMayOrder(s,u))continue;
  ids.push(id)
 }
 const mode=request.mode;
 if(!ids.length||mode==='deploy'&&s.time!==0||mode==='target'&&s.setup&&s.time===0||staff&&mode==='itinerary')return;
 const o={...request,ids,assigned:staff,record15:!staff&&(mode==='move'||mode==='push')};
 if(!s.battle)return o;
 if(mode==='plan'||mode==='op'||mode==='work')return;
 if(mode==='line'&&(!mapPoint(s.rules,o.x,o.z)||!mapPoint(s.rules,o.x2,o.z2)))return;
 if((mode==='assign'&&o.kind!=='reserve')||(mode==='infil'&&o.action!=='cancel')){
  const front=frontIds(s.battle.phase).indexOf(o.zone);
  if(front<0||s.zones[o.zone]?.secured)return;
  if(mode==='assign'&&o.kind==='zone'){o.mode='front';o.front=front}
 }
 if(ground.has(mode)&&o.x!=null&&!mapPoint(s.rules,o.x,o.z))return;
 return o
}

// One receipt for a batch, one serial per side, only after a successful
// commit. Never include the other side's sequence or any hidden targets.
export function receipt16(s,t,o,staff,signature={}){
 const accepted=new Set();
 const accept=u=>{if(u?.t===t)accepted.add(u)};
 const commit=()=>{
  if(!accepted.size||accessorial.has(o.mode)||o.mode==='stance'&&o.stance!=='guard')return;
  if(!replaces.has(o.mode)&&o.mode!=='stance')return;
  const book=s.commandSeq16??=[0,0],id=signature.id??=++book[t];
  const manual=!staff&&!(o.mode==='front'&&o.front===-1);
  const kind=o.mode==='line'?o.action:o.mode;
  for(const u of accepted){
   if(u.out)continue;
   // Do not cancel an unfinished task on a rejected member of a mixed
   // order. Commands which change fire policy keep the original route.
   delete u.retryOrder;u.recoveries=0;
   if(o.mode!=='build'&&o.mode!=='infil'){
    if(u.infil){
     u.safe=false;
     if(s.battle?.ops[t]?.id===u.i)s.battle.ops[t]=null
    }
    if(u.jobSite){
     const site=s.sites?.find(b=>b.id===u.jobSite);
     if(site&&!site.built&&site.worker===u.i){
      site.paused=true;site.state='需接替';delete site.worker
     }
    }
    delete u.infil;delete u.jobSite;delete u.seeking;delete u.shelter
   }
   u.command16={id,manual,kind,issued:signature.issued??s.time};
   // Ephemeral membership for a compound command. Never save unit
   // references inside a receipt or rely on the requested selection.
   signature.units?.add(u);
  }
 };
 return {accepted,accept,commit}
}

function phase(s,u,r){
 if(u.out)return 'out';
 if(u.dead)return u.later15?.paused?'paused':'waiting';
 if(u.paused15)return u.blocked15?'blocked':'paused';
 if(u.jobSite)return 'work';
 if(u.infil)return 'station';
 if(u.pending&& !u.path.length)return 'plan';
 if(u.retryOrder||r.replanning)return 'retry';
 if(u.routeFailed&&!u.path.length)return 'blocked';
 if(u.lostLinkAt)return 'signal';
 if(u.brakeUntil>s.time||u.engage>=0&&u.v<.1)return 'engage';
 if(u.path.length){
  if(u.waitLine>s.time)return 'queue';
  if(r.route16?.age<5&&r.route16.changes)return 'detour';
  if(u.v<.1&&r.route16?.stall>=3)return 'traffic';
  return u.mode==='return'?'return':u.mode==='push'?'push':'move'
 }
 if(u.mode==='target'||u.mode==='breach')return u.mode;
 if(u.command16?.kind==='cancel')return 'cancel';
 if(s.tasks[u.i]?.kind==='reserve'||u.command16?.kind==='hold')return 'hold';
 if(u.command16&&(direct.has(u.command16.kind)||u.command16.kind==='itinerary'))return 'arrived';
 return 'ready'
}

export function orderView16(s,u,row){
 const task=s.tasks?.[u.i],receipt=u.command16;
 if(u.out||!receipt&&!task&&!u.manualOrder&&!u.later15&&!u.march15&&!u.paused15)return;
 // Tasks are authoritative when an automatic sector handoff changes the
 // current assignment without a second player action.
 const manual=!!(u.manualOrder||u.later15||u.march15||u.paused15||
   (task?.autoSector===false)||(!task?.autoSector&&receipt?.manual));
 return {source:manual?'hand':'staff',state:phase(s,u,row),id:receipt?.id??0}
}

const status={
 out:'已退出',waiting:'等待入场',paused:'已暂停',blocked:'路线受阻',plan:'正在规划',
 hold:'驻守',signal:'等待联络',queue:'排队让行',traffic:'通道受阻',detour:'绕行中',
 station:'执行信标任务',work:'执行工程任务',move:'机动中',push:'推进中',return:'返回中',
 retry:'重选路线',engage:'接敌停步',target:'锁定目标',breach:'破障',cancel:'已撤令',
 ready:'原地待命',arrived:'行程结束'
};
export function orderSource16(row,team){
 if(!row||row.hidden||row.out||(team!==0&&team!==1)||row.t!==team)return '';
 const source=row.command16?.source;
 return source==='hand'?'手令':source==='staff'?'协同':''
}
export function describeOrder16(row,team){
 const source=orderSource16(row,team);
 if(!source)return '';
 const word=status[row.command16.state];
 return word?source+' · '+word:source
}
