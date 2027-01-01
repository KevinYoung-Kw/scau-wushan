// SPDX-License-Identifier: MIT
import {Intent} from './actorIntent16.js';
import {evade} from './impact15.js';
import {shareLane,bypassFile} from './makeRoom.js';
import {nextPlace,restPlace,workWatch} from './spacing.js';
import {turnBend,rejoin,reviewReturn} from './actorRoute.js';
import {sampleSpace} from './actorMotion.js';
import {fits,changePose,muzzle,torso,assignment,progress} from './squadMotion.js';
import {findPlace,maintain,checkEdge,notice} from './shelter.js';
import {attend,footReach} from './contact.js';
import {assignedHands,continueMove} from './exposure.js';
import {smokeBlocks,reloadScale} from './tactics.js';

const sq=(x,z)=>x*x+z*z;
const delta=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));

export function soldierLine(P,s,p,q,fromHeight=muzzle(p)){
 const h=P.height(p.x,p.z)+fromHeight,y=P.height(q.x,q.z)+torso(q);
 return !smokeBlocks(s,p.x,h,p.z,q.x,y,q.z)&&!P.hit(p.x,h,p.z,q.x,y,q.z,s.damage)
}
// Search a short fan of reachable locations. Persist the chosen location
// through the next reaction cycle, so a noisy contact can't flip the squad.
function refuge(P,s,m,e,now){
 let best=null,cost=1e6;
 for(let i=0;i<9;i++){
  const a=(m.id+i)*2.4,d=1.7+(i%4)*1.35,x=m.x+Math.cos(a)*d,z=m.z+Math.sin(a)*d;
  if(!P.segment(m.x,m.z,x,z,.32))continue;
  if(!P.hit(e.x,P.height(e.x,e.z)+1.3,e.z,x,P.height(x,z)+1.0,z,s.damage))continue;
  const c=d+(i%2)*.3;if(c<cost){best={x,z,until:now+2.4+(m.id%5)*.26};cost=c}
 }
 return best
}
function fire(P,s,u,m,v,w,checked=false){
 const now=s.time,d=Math.sqrt(sq(m.x-w.x,m.z-w.z));
 const gun=Math.atan2(w.x-m.x,w.z-m.z);
 m.look=gun;m.lookUntil=now+.6;
 if(d>(s.battle?footReach:41)||Math.abs(delta(gun,m.yaw))>.53||m.ready>now)return;
 if(!checked&&!soldierLine(P,s,m,w)){
  m.blocked=v.i;m.blockedUntil=now+1.25;return
 }
 const a=[m.x,P.height(m.x,m.z)+muzzle(m),m.z],b=[w.x,P.height(w.x,w.z)+torso(w),w.z];
 const duration=Math.max(.08,d/76);
 m.ready=now+(2.85+(m.id*7+m.shots*3)%13*.115)*reloadScale(u)*(s.rules.pace==='realism'?1.46:1);
 m.shots++;m.flash=now+.13;m.target=v.i;
 u.flash=.14;u.shots++;s.stats[u.t].shots++;
 s.fx.push({n:++s.serial,audience:s.sight[1-u.t][u.i]?3:1<<u.t,from:u.i,man:m.j,to:v.i,toMan:w.j,
  nLife:v.cycles||0,t:now,duration,arc:0,a,b,blocked:false,done:false})
}
// The first accepted decision owns this actor until its next review.
function chooseGoal(P,s,u,m,enemies,danger,now,budget){
 const wasAiming=m.aiming,wasAdvancing=m.role===2&&m.crawling;
 m.rejoining=false;
 if(s.battle)m.tight=!(P.walkRoom?.(m.x,m.z)??P.clear?.(m.x,m.z,2.4));
 m.role=0;m.work=m.runner=m.help=m.aiming=m.relocating=false;
 m.next=now+.36+(m.id%5)*.035;
 const permitted=!u.safe&&!u.aa&&u.stance!=='scout'&&u.mode!=='move'&&u.mode!=='return';
 let best=null,near=Infinity;
 if(permitted)for(const e of enemies){
  const d=sq(m.x-e.x,m.z-e.z);
  const score=d-(s.battle&&e.i===m.foe&&now<m.focusUntil?380:0)+((e.i*37+m.id*13)%43)*7+(m.blocked===e.i&&m.blockedUntil>now?2500:0);
  if(score<near&&d<(s.battle?(footReach+12)**2:56*56)&&(u.lock<0||u.lock===e.i)){best=e;near=score}
 }
 const onTask=s.battle?assignedHands(u,m):u.jobSite||u.infil;
 if(m.cover&&(!permitted||onTask))m.cover=null;
 if(s.battle&&m.cover)maintain(P,s,u,m,enemies.find(e=>e.i===m.cover.enemy)||best,now);
 else if(m.cover&&(m.cover.until<now||sq(m.x-u.x,m.z-u.z)>14*14))m.cover=null;
 if(danger?.raid){
  m.post=m.cover=m.stepAside=m.reposition=null;m.shiftUntil=0;m.track=false;
  m.avoid=evade(P,s,u,m,danger,now,budget);
  m.tx=m.avoid.x;m.tz=m.avoid.z;m.alertUntil=now+.62;
  return Intent.evade
 }
 if(danger&&!onTask&&sq(danger.x-m.x,danger.z-m.z)<danger.radius**2){
  m.cover=null;const a=Math.atan2(m.z-danger.z,m.x-danger.x)+((m.j%3)-1)*.28;
  for(const k of [0,.8,-.8]){
   const x=m.x+6*Math.cos(a+k),z=m.z+6*Math.sin(a+k);
   if(P.segment(m.x,m.z,x,z,.32)){m.avoid={x,z,until:danger.impactAt+1.4};break}
  }
 }
 if(m.avoid&&m.avoid.until<now)m.avoid=null;
 if(!permitted||m.avoid)m.shiftUntil=0;
 const role=assignment(u,m,now);
 m.threat=!!best;
 if(best)m.alertUntil=now+1.55;
 if(m.reposition&&continueMove(P,s,u,m,now,permitted))return Intent.shift;
 if(best&&role===2&&progress(P,u,m,best,now)){m.post=null;return Intent.bound}
 if(s.battle&&best&&!m.avoid&&!m.cover&&!onTask&&now>=m.rest&&near<72**2&&
    (u.engage>=0||wasAiming||m.focusUntil>now||u.sup>3||!u.path.length)&&budget.places>0){
  budget.places--;
  m.rest=now+1.65+(m.id%9)*.19;
  m.cover=findPlace(P,s,u,m,best,now,budget);
  if(m.cover){
   m.shiftUntil=0;m.post=m.stepAside=m.exposure=null;
   if(sq(m.cover.x-m.x,m.cover.z-m.z)<.85**2)maintain(P,s,u,m,best,now)
  }
 }
 if(s.battle&&best&&m.cover?.arrived)checkEdge(P,s,u,m,best,now,budget);
 // Lower the body behind a real low wall while reloading. Rise early
 // enough to settle again, without shortening the shot cooldown.
 const readyBehindCover=m.cover?.arrived&&m.cover.upper&&m.ready<=now+1.15;
 if(best&&!m.avoid&&(!m.cover||readyBehindCover||m.cover.peek?.ready)){
  if(!s.battle&&now>=m.rest&&(u.sup>4||m.hp<u.maxHp/u.cap||u.stance==='guard'||m.id%4===0)&&!u.jobSite){
   m.rest=now+5+(m.id%7)*.32;
   m.cover=refuge(P,s,m,best,now)
  }
  if(s.battle){
   if(attend(P,s,u,m,best,now,soldierLine,fire,budget,role,onTask?null:enemies)){
    best=s.u[m.foe];
    // Finishing a crawl should not lock the entire supporting group
    // prone. Restore the kneeling preference from firingPose once at
    // handoff, only if the new height also has a clear line of sight.
    if(wasAdvancing&&role===1&&!m.cover&&!m.relocating&&m.pose===2&&now>=m.poseReady&&
       u.sup<40&&(m.id*7)%5>=3){
     const q=best.men?best.men[m.victim]:best;
     if(q&&soldierLine(P,s,m,q,1.01))changePose(m,1,now)
    }
    notice(P,s,u,m,best,now);
    m.post=null;
    if(m.relocating)m.cover=null;
    else if(role===1)m.role=1;
    return m.relocating?Intent.shift:m.role===1?Intent.coverFire:Intent.aim
   }
  }else if(!m.cover){
   const foe=best.men;
   if(foe){
    let q=null,d=41**2;
    for(let k=0;k<foe.length;k++){
     const w=foe[(k+m.j*3+Math.floor(now))%foe.length];if(!w.hp)continue;
     const D=sq(w.x-m.x,w.z-m.z);
     if(D<d){q=w;d=D;if(D<30**2)break}
    }
    if(q)fire(P,s,u,m,best,q)
   }else fire(P,s,u,m,best,best)
  }
 }
 m.track=false;
 const stop=m.avoid||m.cover?.peek||m.cover;
 if(stop){
  m.post=null;m.tx=stop.arrived?m.x:stop.x;m.tz=stop.arrived?m.z:stop.z;
  return m.avoid?Intent.evade:m.cover.peek?Intent.peek:Intent.shelter
 }
 if(role===1&&best&&m.focusUntil>now&&sq(u.x-m.x,u.z-m.z)<15**2){
  m.tx=m.x;m.tz=m.z;m.look=Math.atan2(best.x-m.x,best.z-m.z);m.lookUntil=now+.72;
  return Intent.support
 }
 return moveGoal(P,s,u,m,best,onTask,now,budget)
}

// A separated member gets back into reach before taking up a specialist
// assignment or a position relative to a moving leader.
function moveGoal(P,s,u,m,best,onTask,now,budget){
 if(s.battle&&rejoin(P,u,m,now,budget))return m.intent16;
 const towards=(target,x,z,flag)=>{
  if(!P.segment(m.x,m.z,x,z,.32))return false;
  if(m.post?.workSite)m.post=null;
  m.tx=x;m.tz=z;m.look=Math.atan2(target.x-m.x,target.z-m.z);m.lookUntil=now+.7;m[flag]=true;return true
 };
 const b=u.workHere;
 if(b&&onTask&&u.builders.includes(m)&&!best){
  const angle=Math.atan2(u.z-b.z,u.x-b.x);
  for(const turn of [0,.9,-.9,1.8,-1.8]){
   const a=angle+(u.builders.indexOf(m)-1)*.65+turn;
   if(towards(b,b.x+(b.dx+1.6)*Math.cos(a),b.z+(b.dz+1.6)*Math.sin(a),'work'))return Intent.build
  }
 }
 if(u.runners?.includes(m)){
  const v=s.zones[s.battle.ops[u.t]?.zone];
  if(v&&sq(v.x-u.x,v.z-u.z)<18**2&&towards(v,v.x+Math.sin(m.id)*3,v.z+Math.cos(m.id)*3,'runner'))return Intent.runner
 }
 const patient=u.patient;
 if(patient&&m===u.medic&&!best&&towards(patient,patient.x+Math.sin(m.id),patient.z+Math.cos(m.id),'help'))return Intent.aid;
 // Individual reachable lookout positions persist while the squad is halted.
 const watch=b&&workWatch(u,m,b,onTask);
 if(m.post?.workSite&&!watch)m.post=null;
 if(s.battle&&(!u.path.length||u.engage>=0&&Math.abs(u.v)<.1)&&(!u.jobSite||watch)&&!u.infil){
  if(watch&&m.post?.workSite!==b.id)m.post=null;
  if(m.post&&sq(m.post.ax-u.x,m.post.az-u.z)>16)m.post=null;
  if(!m.post||now>m.post.until&&(!P.segment(m.x,m.z,m.post.x,m.post.z,.32)||!!best&&m.blockedUntil>now)){
   m.post=restPlace(P,u,m,now,budget,best,watch?b:null);
   if(watch&&m.post)m.post.workSite=b.id
  }
  if(m.post){m.tx=m.post.x;m.tz=m.post.z;return Intent.post}
  if(!watch&&best&&turnBend(P,u,m,now))return m.intent16;
  if(!watch&&sq(m.x-u.x,m.z-u.z)<16**2&&P.segment(m.x,m.z,u.x,u.z,.32)){
   m.tx=m.x;m.tz=m.z;return Intent.observe
  }
 }else m.post=null;
 const cs=Math.cos(u.heading),sn=Math.sin(u.heading),w=m.side*(best?1.34:1);
 const depth=m.depth;
 const [x,z]=s.battle?nextPlace(P,u,m,now,cs,sn,best,budget):[u.x+cs*w+sn*depth,u.z-sn*w+cs*depth];
 if(P.segment(m.x,m.z,x,z,.32)&&P.segment(u.x,u.z,x,z,.32)){m.tx=x;m.tz=z;m.track=true;m.ax=u.x;m.az=u.z;return u.inFile?Intent.file:Intent.march}
 if(s.battle){
  if(u.inFile){
   const along=(x-u.x)*sn+(z-u.z)*cs;
   const X=u.x+sn*along,Z=u.z+cs*along;
   if(P.segment(m.x,m.z,X,Z,.32)&&P.segment(u.x,u.z,X,Z,.32)){
    m.tx=X;m.tz=Z;m.track=true;m.ax=u.x;m.az=u.z;return Intent.file
   }
  }
  for(const n of [.62,.32]){
   const tx=u.x+(x-u.x)*n,tz=u.z+(z-u.z)*n;
   if(P.segment(m.x,m.z,tx,tz,.32)&&P.segment(u.x,u.z,tx,tz,.32)){m.tx=tx;m.tz=tz;return Intent.form}
  }
 }
 if(P.segment(m.x,m.z,u.x,u.z,.32)){m.tx=u.x;m.tz=u.z;return Intent.form}
 for(let j=u.trail.length-1;j>=0;j--){
  const p=u.trail[j];
  if(P.segment(m.x,m.z,p.x,p.z,.32)){m.tx=p.x;m.tz=p.z;return Intent.follow}
 }
 // Local bypass around a newly finished object, limited to one turn.
 let d=Infinity;
 for(let j=0;j<10;j++){
  const X=m.x+Math.cos(j*.628)*3.5,Z=m.z+Math.sin(j*.628)*3.5,D=sq(X-u.x,Z-u.z);
  if(D<d&&P.segment(m.x,m.z,X,Z,.32)){d=D;m.tx=X;m.tz=Z}
 }
 if(!Number.isFinite(d)){m.tx=m.x;m.tz=m.z;return Intent.blocked}
 return Intent.skirt
}

function decidePose(P,u,m,now){
 const was=m.crawling;m.crawling=false;
 if(!m.aiming||m.relocating){
  const d=sq(m.tx-m.x,m.tz-m.z);
  const active=!m.avoid&&!m.work&&!m.runner&&!m.help&&!m.track&&!m.cover?.arrived&&!m.cover?.peek;
  // Crawling has no lateral footwork. If another person blocks a
  // prolonged crawl, stand and let the walking controller sidestep.
  const jammed=m.rejoining&&m.stuck>1.55&&m.threat&&u.sup<34&&!m.avoid&&u.stance==='assault';
  if(was&&m.stuck>1.15&&(m.relocating||m.cover&&!m.cover.arrived||jammed)){
   m.strideUntil=now+1.9;
   if(m.reposition)m.reposition.low=false
  }
  const crawl=active&&!(m.strideUntil>now)&&d>.34**2&&d<13**2&&
   (m.alertUntil>now||u.sup>5)&&
   (m.reposition?m.reposition.low:m.cover?m.cover.low:m.pose===2||m.relocating||m.role===2||u.sup>12)&&
   (was||!(m.nextLow>now)||m.pose===2)&&fits(P,m,{x:m.tx,z:m.tz});
  const low=active&&!m.rejoining&&!m.cover&&!m.relocating&&m.speed<.5&&d<1&&(m.threat||u.engage>=0||u.sup>5);
  m.crawling=!!crawl;
  changePose(m,m.avoid?.pose?m.avoid.pose:crawl?2:m.cover?.arrived?(m.cover.hidePose||1):low?1:0,now)
 }
}

// Assign one task at the member's own cadence. An urgent warning or a
// changed piece of cover can interrupt it. Only movement integrates at 20 Hz.
export function planActor(P,s,u,m,threats,danger,now,budget){
 m.warn=danger?.id;
 m.intent16=chooseGoal(P,s,u,m,threats,danger,now,budget);
 if(!s.battle)return;
 if(m.post?.arrived)shareLane(P,u,m,now,budget);
 if(m.rejoining||m.stepAside)bypassFile(P,u,m,now,budget);
 reviewReturn(u,m,now);
 sampleSpace(P,u,m,budget.bins);
 decidePose(P,u,m,now);
 if(m.crawling)m.recover16=false
}
