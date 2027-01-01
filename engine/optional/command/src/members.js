// SPDX-License-Identifier: MIT
import {insideVehicle} from './vehiclePeople16.js';
import {alertAt,warningFor} from './impact15.js';
import {requestLink,restoreLink} from './formationLink.js';
import {marchSignal} from './marchSignals15.js';
import {initSpacing,privateFlags,succession} from './spacing.js';
import {routeOne} from './actorRoute.js';
import {advance} from './actorMotion.js';
import {coordinate} from './squadMotion.js';
import {cell,neighbours as offsets,claim} from './shelter.js';
import {hasRole,specialists} from './specialty.js';
import {planActor} from './actorPlan16.js';
export {soldierLine} from './actorPlan16.js';

// The squad cursor owns the long route. Each member owns its movement,
// line of sight, reload, hit points and decisions, including while off camera.
const sq=(x,z)=>x*x+z*z;
const delta=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const clamp=(v,k)=>Math.max(-k,Math.min(v,k));
const active=u=>u.k===2&&u.people>0&&!u.dead&&!u.out;
const layout=Array.from({length:15},(_,j)=>j?[(j%2?1:-1)*(1.32+((j>>1)%2)*1.16),1.4-Math.floor((j-1)/2)*1.32]:[0,0]);
export function enlist(P,u,s){
 if(!active(u))return;
 const crowd=[],vehicles=[];
 if(s?.battle)for(const a of s.u){
  if(a===u||a.dead||a.out)continue;
  if(!a.men){
   if(a.k!==2&&!a.hidden&&sq(a.x-u.x,a.z-u.z)<20**2)vehicles.push(a);
   continue
  }
  for(const p of a.men)if(p.hp&&sq(p.x-u.x,p.z-u.z)<20**2)crowd.push(p)
 }
 const cs=Math.cos(u.yaw),sn=Math.sin(u.yaw),hp=u.maxHp/u.cap;
 u.leader=-1;u.changeAt=0;u.inFile=false;u.stagingAt=null;u.widthAt=u.releaseFile=u.fileCount=u.rankAt=0;
 u.detours=0;u.men=[];u.bound=null;u.contactAt=0;u.trail=[];u.brakeUntil=0;u.waitLine=0;u.lineAt=0;u.passUntil=0;u.queueStart=0;u.reroutedAt=-100;u.bypasses=0;u.spreadBound=0;u.delayed=false;u.bindAfter=u.lostLinkAt=0;u.checkAt=0;u.heading=u.yaw;u.personnelHp=u.hp;
 for(let j=0;j<u.cap;j++){
  let [side,depth]=layout[j],x=u.x,z=u.z;
  if(s?.battle){
   // Distribute new arrivals on connected ground before their first tick.
   // A later pass relaxes spacing if the entrance is genuinely narrow.
   let best=-1;
   for(let k=0;k<100;k++){
    const a=k*2.39996+j+u.i,d=2+(k%25)*.47;
    const X=k?u.x+Math.cos(a)*d:u.x+side*3*cs+depth*1.85*sn;
    const Z=k?u.z+Math.sin(a)*d:u.z-side*3*sn+depth*1.85*cs;
    if(!P.segment(u.x,u.z,X,Z,.32))continue;
    // A legal gate marker does not guarantee every formation slot is free.
    if(vehicles.some(v=>insideVehicle(v.k,v.x,v.z,v.yaw,X,Z)))continue;
    let clearance=21;
    for(const p of crowd){clearance=Math.min(clearance,sq(X-p.x,Z-p.z));if(clearance<=best)break}
    if(clearance>best){x=X;z=Z;best=clearance;if(best>=16)break}
   }
   crowd.push({x,z})
  }else for(let k=0;k<65;k++){
   const a=k*2.4+j,d=1+.1*k;
   const X=k?u.x+Math.cos(a)*d:u.x+side*cs+depth*sn;
   const Z=k?u.z+Math.sin(a)*d:u.z-side*sn+depth*cs;
   if(P.segment(u.x,u.z,X,Z,.32)&&!u.men.some(p=>sq(X-p.x,Z-p.z)<1.02)){x=X;z=Z;break}
  }
  const id=u.i*16+j;
  u.men.push({id,j,x,z,side,depth,team:u.t,tight:false,requestAt:0,glance:0,vx:0,vz:0,yaw:u.yaw,speed:0,hp:j<u.people?hp:0,
   next:(id%7)*.05,ready:(id%17)*.09,shots:0,flash:-1,target:-1,cover:null,rest:0,stuck:0,tx:x,tz:z,
   work:false,runner:false,help:false,aiming:false,relocating:false,track:false,
   avoid:null,post:null,reposition:null,exposure:null,returnPath:null,nextInBin:null,shiftTo:null,step:null,
   ax:x,az:z,look:u.yaw,lookUntil:0,faceX:0,faceZ:0,shiftUntil:0,focusUntil:0,
   foe:-1,victim:-1,life:0,blocked:-1,blockedUntil:0,searchAfter:0,retry:0,skipUntil:0,
   trySide:0,steadyAt:0,warn:undefined,settled:0,pose:0,poseReady:0,nextLow:0,role:0,boundStart:-1,crawling:false,crawlUntil:0,
   // Keep one object layout as soldiers encounter traffic, take cover or
   // rejoin in different orders. Undefined means the behaviour hasn't run.
   cluster:undefined,lateral:undefined,behind:undefined,interval:undefined,energy:undefined,stamina:undefined,fileRank:undefined,
   guide:undefined,rejoining:undefined,threat:undefined,flowZ:undefined,flowX:undefined,entering:undefined,
   bend:undefined,bendD:undefined,bendAt:undefined,trailX:undefined,trailZ:undefined,trailD:undefined,trailAt:undefined,
   useGrid:undefined,passAfter:undefined,stepAside:undefined,yieldAfter:undefined,vehicleSide:undefined,
   riseUntil:undefined,alertUntil:undefined,previousSpot:undefined,changes:undefined,uprightUntil:undefined,
   breatheUntil:undefined,sighting:undefined,strideUntil:undefined,highUntil:undefined,blindPost:undefined,
   waitPlace:undefined,roomWait:undefined,fileWait:undefined,shoulder:undefined,
   intent16:undefined,progress16:undefined,recover16:false,passing16:false,courseX16:undefined,courseZ16:undefined})
  if(s?.battle)initSpacing(u,u.men[j]);
 }
 if(s?.battle)succession(u)
}
function total(u){
 let sum=0,n=0;
 for(const p of u.men)if(p.hp>1e-6){sum+=p.hp;n++}else p.hp=0;
 u.people=n;if(u.orderCount!=null&&u.orderCount!==n)succession(u);
 u.hp=u.personnelHp=Math.min(u.maxHp,Math.round(sum*1e6)/1e6)
}
export function wound(u,n,j){
 if(!u.men)return false;
 if(Number.isInteger(j)){
  const m=u.men[j];if(m?.hp)m.hp=Math.max(0,m.hp-n)
 }else{
  // Explosive effects without a specified victim allocate damage to
  // individual survivors. Damage from a bullet never transfers.
  for(const m of u.men){if(n<=0)break;if(!m.hp)continue;
   const k=Math.min(m.hp,n);m.hp-=k;n-=k
  }
 }
 total(u);return true
}
function heal(u){
 let n=u.hp-u.personnelHp;
 if(Math.abs(n)<.00001)return;
 if(n<0)return wound(u,-n);
 for(const m of u.men)if(m.hp&&n>0){const k=Math.min(n,Math.max(0,u.maxHp/u.cap-m.hp));m.hp+=k;n-=k}
 total(u)
}
// Canonicalize signed zero so an offline view and a JSON round trip have
// the same quantized positions and headings.
const hundredths=x=>Math.round(100*x)+0;
export function packFoot(u,now,own=true){
 if(!u.men||u.dead)return;
 const a=[];
 for(const p of u.men)if(p.hp){
  let flags=(p.flash>now?1:0)|(p.cover?2:0)|(p.work?4:0)|(p.runner?8:0)|
   (p.avoid?16:0)|(p.help?32:0)|(p.relocating?128:p.aiming?64:0)|
   (p.cover?.arrived?256:0)|(p.pose===2?1024:p.pose===1?512:0)|
   (p.crawling?8192:0)|(p.cover?.peek?16384:0);
  if(own)flags|=privateFlags(u,p)|marchSignal(u,p,now)|(p.role===1?2048:p.role===2?4096:0);
  a.push(p.j,hundredths(p.x),hundredths(p.z),hundredths(p.yaw),
   Math.round(10*p.speed),Math.min(100,Math.ceil(100*p.hp*u.cap/u.maxHp)),flags)
 }
 return a
}
const caches=new WeakMap();
export function individuals(P,s,dt){
 if(s.rules.roster!=='battalion')return;
 let bins=caches.get(s);if(!bins){bins=new Map();caches.set(s,bins)}
 bins.clear();
 const budget={route:null,places:7,edges:3,shifts:4,bins,claims:[new Map(),new Map()],hulls:[[],[]]};
 const now=s.time,foes=[[],[]],vehicles=[],alerts=[[],[]],infantry=[];
 for(const b of s.wg?.barrages||[])if(!b.done&&b.kind==='he')for(let i=0;i<2;i++)if(b.t!==i)alerts[i].push(b);
 if(s.battle)for(const h of s.raids||[])if(!h.done&&h.until>=now){
  alerts[1-h.t].push(alertAt(s,h))
 }
 for(const u of s.u)if(!u.dead&&!u.out){
  if(s.sight[1-u.t]?.[u.i])foes[1-u.t].push(u);
  if(u.k!==2){
   vehicles.push(u);
   if(s.battle&&!u.hidden)budget.hulls[u.t].push(u);
   continue
  }
  if(!u.men)enlist(P,u,s);
  if(!u.men)continue;
  infantry.push(u);
  heal(u);if(s.battle&&u.orderCount!==u.people)succession(u);
  let radius=0,near=Infinity,front=null;
  for(const m of u.men)if(m.hp){
   const offset=sq(m.x-u.x,m.z-u.z);
   radius=Math.max(radius,offset);
   if(offset<near){near=offset;front=m}
   m.team=u.t;
   if(s.battle&&m.interval==null)initSpacing(u,m);
   if(m.reposition)claim(budget.claims[u.t],m,m.reposition);
   if(s.battle&&m.post&&!m.cover)claim(budget.claims[u.t],m,m.post);
   if(s.battle&&m.cover){claim(budget.claims[u.t],m,m.cover);if(m.cover.peek)claim(budget.claims[u.t],m,m.cover.peek)}
   const key=cell(m.x,m.z);m.nextInBin=bins.get(key);bins.set(key,m);
  }
  u.spreadBound=Math.sqrt(radius);
  // A fixed hold or player-placed rally is a real rendezvous. A
  // detached route cursor is recoverable without abandoning that order.
  if(s.battle){
   if(u.path.length||s.tasks?.[u.i]?.sector!=null)requestLink(u,front,near,now,budget);
   else u.lostLinkAt=0
  }
 }
 for(const u of infantry)if(active(u)){
  if(Math.abs(u.v)>.1)u.heading+=clamp(delta(u.yaw,u.heading),dt*1.25);
  const tail=u.trail.at(-1);
  if(!tail||sq(u.x-tail.x,u.z-tail.z)>1.4){u.trail.push({x:u.x,z:u.z});if(u.trail.length>(s.battle?68:30))u.trail.shift()}
  u.workHere=u.jobSite&&s.sites.find(b=>b.id===u.jobSite&&!b.built&&sq(u.x-b.x,u.z-b.z)<100);
  if(u.workHere)u.builders=specialists(u,s.rules,2,3);
  u.runners=u.infil?specialists(u,s.rules,1,3):null;
  if(hasRole(u,s.rules,3)&&u.engage<0&&!u.path.length){
   if(now>=(u.aidAt||0)){
    u.aidAt=now+1;u.patient=null;u.medic=specialists(u,s.rules,3,1)[0];
    const a=s.u.find(v=>v.t===u.t&&active(v)&&v.engage<0&&v.hp<v.maxHp*v.people/v.cap-.01&&sq(v.x-u.x,v.z-u.z)<12**2&&P.segment(u.x,u.z,v.x,v.z,.32));
    const p=a?.men?.find(m=>m.hp>0&&m.hp<a.maxHp/a.cap-.01);
    if(p&&u.medic){
     u.patient={x:p.x,z:p.z};
     if(sq(p.x-u.medic.x,p.z-u.medic.z)<9){p.hp=Math.min(a.maxHp/a.cap,p.hp+1.25);total(a)}
    }
   }
  }else u.patient=null;
  const reach=s.battle?Math.max(20,u.spreadBound+8):20;
  const near=vehicles.filter(v=>sq(v.x-u.x,v.z-u.z)<reach*reach);
  const threats=foes[u.t].filter(e=>sq(e.x-u.x,e.z-u.z)<(s.battle?84**2:72**2));
  const hazard=alerts[u.t].find(b=>!b.raid&&sq(u.x-b.x,u.z-b.z)<44**2);
  const works=s.sites?.filter(b=>!b.built&&sq(u.x-b.x,u.z-b.z)<400);
  const march=s.rules.pace==='realism'?2.2:3.65;
  coordinate(s,u,now);
  const cs=Math.cos(u.heading),sn=Math.sin(u.heading);
  // A file occupies genuine length along a narrow link. Measure its lag
  // against that length, then contract the allowance as the group emerges.
  const allowance=s.battle&&u.path.length&&(u.inFile||u.flowing)?
   Math.min(33,17+u.people*1.05):s.battle?17:18;
  let sheltered=0,lag=0;
  for(const m of u.men)if(m.hp){
   const danger=(alerts[u.t].length&&warningFor(alerts[u.t],m,now))||hazard;
   if(now>=m.next||(danger&&m.warn!==danger.id)||(s.battle&&m.cover&&m.cover.epoch!==s.terrainEpoch)){
    planActor(P,s,u,m,threats,danger,now,budget)
   }
   const d2=sq(u.x-m.x,u.z-m.z);
   if(d2>allowance*allowance)lag++;
   if(s.battle){
    if(m.cover?.arrived)sheltered++;
    advance(P,u,m,now,dt,bins,near,works,march,cs,sn,d2);
    continue
   }
   let dx=m.tx-m.x,dz=m.tz-m.z;
   if(m.track&&d2<225){
    dx+=u.x-m.ax;dz+=u.z-m.az;
    // Keep moving between staggered high-level decisions.
    dx+=Math.sin(u.heading)*u.v*.5;dz+=Math.cos(u.heading)*u.v*.5
   }
   const d=Math.sqrt(dx*dx+dz*dz);
   if(m.cover&&d<.55)sheltered++;
   const speed=Math.min(march,Math.max(0,(d-.16)*2.1));
   let vx=d?dx*speed/d:0,vz=d?dz*speed/d:0;
   const key=cell(m.x,m.z);
   for(const k of offsets)for(let q=bins.get(key+k);q;q=q.nextInBin){
    if(q===m)continue;
    let a=m.x-q.x,b=m.z-q.z;const len=a*a+b*b;
    if(len>1.1**2)continue;
    if(len<.0001){a=m.id<q.id?-.12:.12;b=0}
    const D=Math.sqrt(a*a+b*b),f=(1.1-D)*(D<.84?7.5:4.4)/D;
    vx+=a*f;vz+=b*f
   }
   for(const v of near){
    const a=m.x-v.x,b=m.z-v.z,L=Math.sqrt(a*a+b*b)||.01;
    if(L<3.3){vx+=a*(3.3-L)*4/L;vz+=b*(3.3-L)*4/L}
   }
   for(const b of works||[]){
    const a=m.x-b.x,c=m.z-b.z;
    if(Math.abs(a)<b.dx+.84&&Math.abs(c)<b.dz+.84){
     if(b.dx-Math.abs(a)<b.dz-Math.abs(c))vx=(a<0?-1:1)*2;
     else vz=(c<0?-1:1)*2
    }
   }
   const cap=march;
   const len=Math.sqrt(vx*vx+vz*vz),k=len>cap?cap/len:1,ease=Math.min(1,dt*7.8);
   m.vx+=(vx*k-m.vx)*ease;m.vz+=(vz*k-m.vz)*ease;
   let x=m.x+m.vx*dt,z=m.z+m.vz*dt;
   if(m.vx*m.vx+m.vz*m.vz<.003){x=m.x;z=m.z;m.vx=m.vz=0}
   else if(!P.segment(m.x,m.z,x,z,.32)){
    if(P.segment(m.x,m.z,x,m.z,.32)){z=m.z;m.vz=0}
    else if(P.segment(m.x,m.z,m.x,z,.32)){x=m.x;m.vx=0}
    else{x=m.x;z=m.z;m.vx=m.vz=0}
   }
   m.x=x;m.z=z;m.speed=Math.sqrt(m.vx*m.vx+m.vz*m.vz);
   if(m.speed>.76){m.faceX=(m.faceX||0)*.73+m.vx*.27;m.faceZ=(m.faceZ||0)*.73+m.vz*.27}
   const angle=now<m.lookUntil?m.look:m.speed>.76&&sq(m.faceX,m.faceZ)>.24?Math.atan2(m.faceX,m.faceZ):m.yaw;
   m.yaw+=clamp(delta(angle,m.yaw),dt*3.9);

  }
  u.shelter=sheltered>0;u.delayed=lag>u.people*(s.battle?.29:.45)
 }
 if(!restoreLink(P,s,budget))routeOne(P,budget.route,now);
 // Avoid retaining neighbouring members across matches and snapshots.
 for(const u of infantry)for(const p of u.men)p.nextInBin=null
}
