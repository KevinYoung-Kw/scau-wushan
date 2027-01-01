// SPDX-License-Identifier: MIT
import {routeNotice16} from './marchWatch15.js';
// Samples belong to one visible squad and original roster slots. No clock or
// position is read from the simulation, and nothing is carried into another view.
const age=dt=>Math.floor(dt*10+1e-6)/10+' 秒';
const identity=(u,t)=>t+'/'+u.i+'/'+u.cap+'/'+(u.entryAt??'');
const samples=64;
function measure(p,time,x,z){
 const q=p.history;
 while(p.count>0&&time-q[(p.cursor-p.count+samples)%samples*3]>12)p.count--;
 if(p.count&&time-q[(p.cursor+samples-1)%samples*3]<.2-1e-6)return;
 const k=p.cursor*3;
 q[k]=time;q[k+1]=x;q[k+2]=z;
 p.cursor=(p.cursor+1)%samples;p.count=Math.min(samples,p.count+1)
}
export function memberNotes15(){
 let key='',last=-1,rows=[];
 function clear(){key='';last=-1;rows=[]}
 function sample(u,members,team,now){
  if(!u||u.t!==team||u.hidden||u.out||u.dead||!members.length||!Number.isFinite(now)){
   clear();return
  }
  const id=identity(u,team);
  if(id!==key||now<last||now-last>1.5)clear();
  key=id;
  for(let j=0;j<members.length;j++){
   const m=members[j],p=rows[j];
   if(!m||m.j!==j||!Number.isFinite(m.x)||!Number.isFinite(m.z)){rows[j]=null;continue}
   if(!p||now===last&&(p.x!==m.x||p.z!==m.z||p.action!==m.action)||
      Math.hypot(m.x-p.x,m.z-p.z)>1.5+6*(now-last)){
    rows[j]={x:m.x,z:m.z,originX:m.x,originZ:m.z,action:m.action,from:now,moved:-1,prior:'',
     history:new Float64Array(samples*3),cursor:0,count:0};
    measure(rows[j],now,m.x,m.z);
    continue
   }
   if(last===now)continue;
   if(p.action!==m.action){p.prior=p.action;p.from=now;p.action=m.action}
   p.x=m.x;p.z=m.z;measure(p,now,m.x,m.z);
   if(Math.hypot(m.x-p.originX,m.z-p.originZ)>=.5){
    p.originX=m.x;p.originZ=m.z;p.moved=now
   }
  }
  last=now
 }
 function read(j){
  const p=rows[j];
  if(!p)return '';
  const seen=last-p.from;
  const howLong=seen>=.1?'已观察 '+age(seen):'刚观察到';
  const recent=p.moved>=0?(last-p.moved<.1?'刚移位':'上次移位 '+age(last-p.moved)+'前'):
   p.prior?'上次动作 '+p.prior:seen>=1?'未见明显位移':'';
  return [p.action,howLong,recent].filter(Boolean).join(' · ')
 }
 // A time-limited trace of the positions the player actually saw. The
 // commander gets neither a hidden path nor an inferred reason for a stop.
 function trail(u,j,team,now){
  if(!u||u.t!==team||u.hidden||u.out||u.dead||!Number.isFinite(now)||
     key!==identity(u,team)||last<0||now<last||now-last>1.5)return null;
  const p=rows[j];if(!p||p.count<2)return null;
  const q=p.history,first=(p.cursor-p.count+samples)%samples;
  const span=last-q[first*3];
  if(span<1.95)return null;
  let total=0,x=q[first*3+1],z=q[first*3+2];
  for(let h=1;h<p.count;h++){
   const k=(first+h)%samples*3;
   total+=Math.hypot(q[k+1]-x,q[k+2]-z);x=q[k+1];z=q[k+2]
  }
  total+=Math.hypot(p.x-x,p.z-z);
  const net=Math.hypot(p.x-q[first*3+1],p.z-q[first*3+2]);
  return {q,first,count:p.count,span,total,net,action:p.action}
 }
 function report(u,j,team,now){
  const a=trail(u,j,team,now);
  if(!a||a.span<3)return read(j);
  return a.action+' · '+age(a.span)+'内走过约 '+a.total.toFixed(1)+' 米，净移 '+a.net.toFixed(1)+' 米'
 }
 // Gold dots are observations. Joining them with a curve would invent a
 // path through corners, especially at high simulation rates.
 function paint(c,pt,sc,w,h,u,j,team,now,blocked){
  if(sc<1.4||j<0)return;
  const a=trail(u,j,team,now);if(!a||a.total<.75)return;
  const {q,first,count}=a;
  let px=Infinity,py=Infinity;
  const alpha=c.globalAlpha;
  for(let i=count-1;i>=0;i--){
   const k=(first+i)%samples*3,dt=now-q[k];
   if(dt<.12||dt>12)continue;
   const [x,y]=pt(q[k+1],q[k+2]);
   if(x<2||y<2||x>w-2||y>h-2||(x-px)**2+(y-py)**2<13||
      blocked.some(p=>Math.abs(x-p.x)<(p.w||18)+2&&Math.abs(y-p.y)<(p.h||11)+2))continue;
   const size=i===0?2.65:1.8;
   c.globalAlpha=alpha*(.92-.052*dt);
   c.fillStyle='#ffcd79';c.strokeStyle='#0c181e';c.lineWidth=1.1;
   c.beginPath();c.arc(x,y,size,0,Math.PI*2);c.fill();c.stroke();
   px=x;py=y
  }
  c.globalAlpha=alpha
 }
 return {sample,read,report,paint,trail,clear}
}
// A squad-wide constraint is different from a soldier's own observed action.
// State what is public and avoid claiming an obstacle or a target for a member.
export function unitContext15(u,team){
 if(!u||u.hidden||u.out||u.dead||team!=null&&u.t!==team)return '';
 if(u.blocked15)return '本队接令受阻';
 if(u.paused15)return '本队余程暂停';
 if(u.pending)return '本队正在选路';
 const phase=u.t===team&&u.command16?.state;
 if(phase==='signal')return '本队等待联络';
 if(phase==='engage')return '本队接敌停步';
 if(phase==='retry')return '本队正在重选路线';
 if(u.routeFailed)return u.replanning?'本队正在重选路线':'本队路线受阻';
 if(u.paceHold==='queue'||phase==='queue')return u.v>.1?'本队跟队缓行':'本队等待前队通过';
 if(u.paceHold==='bypass')return '本队绕行';
 if(u.paceHold==='contact')return '本队接敌停步';
 if(u.wait>.35&&u.path?.length&&!(u.engage>=0))return u.v>.1?'本队缓行':'本队等待通路';
 const route=routeNotice16(u,team);
 if(route?.state)return '本队'+route.state;
 if(u.regroup)return '本队集结中';
 if(u.safe)return '本队禁止射击';
 return ''
}
