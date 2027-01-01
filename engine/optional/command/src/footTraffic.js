// SPDX-License-Identifier: MIT
import {available,delegated} from './sectorCommand.js';
import {reviseRoute} from './routeTransaction.js';
// Ephemeral occupancy belongs to a single simulation, and is never sent to
// another team. It is rebuilt from people, even if their squad has moved on.
const maps=new WeakMap();
const key=(x,z)=>Math.round(x/6)*4096+Math.round(z/6);
const offsets=[];
for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)if(i*i+j*j<=5)offsets.push([i*4096+j,i,j]);
const d2=(x,z)=>x*x+z*z;
const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
// A warning can send several files out of the same street at once. Keep
// each actor's escape order and time window, but check where the adjacent
// file is heading before committing to an already occupied exit.
export function escapeLanes(P,s){
 for(const b of s.wg?.barrages||[]){
  if(b.done||b.kind!=='he'||b.at>s.time)continue;
  const nearby=[[],[]],moving=[];
  for(const u of s.u){
   if(u.dead||u.out||u.hidden||!u.men||u.t===b.t||
      d2(u.x-b.x,u.z-b.z)>(b.radius+18+(u.spreadBound||0))**2)continue;
   const auto=s.tasks?.[u.i]?.autoSector&&delegated(s,u);
   for(const m of u.men)if(m.hp&&d2(m.x-b.x,m.z-b.z)<(b.radius+15)**2){
    nearby[u.t].push(m);
    if(auto&&m.warn===b.id&&m.avoid&&!m.avoid.checked&&m.tx===m.avoid.x&&m.tz===m.avoid.z)moving.push([m,u.t])
   }
  }
  for(const [m,t] of moving){
   const aim=m.avoid;aim.checked=true;
   const neighbors=nearby[t].filter(p=>p!==m&&d2(p.x-m.x,p.z-m.z)<13**2&&P.segment(m.x,m.z,p.x,p.z,.32));
   if(neighbors.length<4)continue;
   // An evacuation can run straight into a waiting file. Keep the normal
   // personal interval if several connected files are sharing this space.
   if(neighbors.length>=8)aim.spread=true;
   const crowd=(x,z)=>{
    let cost=0;
    for(const p of neighbors){
     const q=p.avoid||p;
     const d=d2(q.x-x,q.z-z);
     if(d<36)cost+=(1-d/36)**2;
     const near=d2(p.x-x,p.z-z);
     if(near<16)cost+=.45*(1-near/16)**2
    }
    return cost
   };
   const risk=crowd(aim.x,aim.z);if(risk<1.1)continue;
   const start=Math.hypot(m.x-b.x,m.z-b.z),end=Math.hypot(aim.x-b.x,aim.z-b.z);
   const heading=Math.atan2(m.z-b.z,m.x-b.x);
   let best=risk-.5;
   // Deeper inside, preserve the outward progress of the original order.
   const reach=Math.max(start,Math.min(b.radius+1.2,end));
   for(const turn of [0,.45,-.45,.8,-.8,1.1,-1.1,1.34,-1.34]){
    const a=heading+turn,dx=Math.cos(a),dz=Math.sin(a);
    // A closer pocket is also an option if it clears the danger entirely.
    for(let step=6;step>=3;step-=3){
     const x=m.x+step*dx,z=m.z+step*dz,out=Math.hypot(x-b.x,z-b.z);
     if(out<reach-.01||step===3&&out<b.radius+1.2)break;
     if(!P.segment(m.x,m.z,x,z,.32))continue;
     const cost=crowd(x,z)+Math.abs(turn)*.35+Math.max(0,end-out)*.21;
     if(cost<best){best=cost;m.tx=aim.x=x;m.tz=aim.z=z}
    }
   }
  }
 }
}
const spokes=Array.from({length:12},(_,j)=>[10*Math.cos(j*Math.PI/6),10*Math.sin(j*Math.PI/6)]);
// Count usable approaches, including the full segment to each sample.
// One wall beside an open square still leaves room for a squad to spread.
export function postRoom(P,x,z){
 let n=0;
 for(const [dx,dz] of spokes)if(P.segment(x,z,x+dx,z+dz,.4))n++;
 return n
}
const grid=()=>({layers:[new Map(),new Map()],rows:[],due:0,used:0});
function insert(f,i,t,x,z){
 const layer=f.layers[t];
 const X=Math.round(x/6),Z=Math.round(z/6),k=X*4096+Z;
 const dx=x-X*6,dz=z-Z*6;
 for(const offset of offsets){
  const r=d2(dx-offset[1]*6,dz-offset[2]*6);
  if(r>=12*12)continue;
  const id=k+offset[0];
  let v=layer.get(id);
  if(!v){
   v=f.rows[f.used]||(f.rows[f.used]={n:0,size:0,owners:[]});f.used++;
   v.n=v.size=0;layer.set(id,v)
  }
  const w=r<64?1:.46;
  // Members of one file are consecutive. Append its contribution once
  // per cell and reuse the short rows on the next occupancy refresh.
  const list=v.owners;v.n+=w;
  if(v.size&&list[v.size-2]===i)list[v.size-1]+=w;
  else{list[v.size++]=i;list[v.size++]=w}
 }
}
// A route reads the last occupancy sample, not necessarily this tick's
// positions. Preserve the exact ordering and coordinates, not the expanded
// density layers or their navigation caches.
export function trafficState(s){
 const f=maps.get(s);
 if(f)return {due:f.due,people:f.people.slice(0,f.length)}
}
export function restoreTraffic(s,saved){
 maps.delete(s);
 if(!saved)return;
 const {people,due}=saved,f=grid();
 f.people=people;f.length=people.length;f.due=due;
 for(let k=0;k<people.length;k+=3)insert(f,Math.floor(people[k]/2),people[k]%2,people[k+1],people[k+2]);
 maps.set(s,f)
}
function cells(s){
 let f=maps.get(s);
 if(!f)maps.set(s,f=grid());
 if(s.time<f.due)return f.layers;
 f.due=s.time+.48;
 for(const layer of f.layers)layer.clear();
 f.used=0;f.length=0;
 for(const u of s.u){
  if(u.dead||u.out||u.hidden||!u.men)continue;
  for(const p of u.men)if(p.hp){
   if(!f.people||f.length+3>f.people.length){
    const more=new Float64Array(Math.max(384,f.length*2));
    if(f.people)more.set(f.people);
    f.people=more
   }
   f.people[f.length++]=2*u.i+u.t;f.people[f.length++]=p.x;f.people[f.length++]=p.z;
   insert(f,u.i,u.t,p.x,p.z)
  }
 }
 f.people??=new Float64Array();
 return f.layers
}
function others(cell,id){
 for(let j=0;j<cell.size;j+=2)if(cell.owners[j]===id)return cell.n-cell.owners[j+1];
 return cell.n
}
const load=(map,id,x,z)=>{
 const a=map.get(key(x,z));return a?others(a,id):0
};
// A leader can be two bends beyond the tail of a file. Use the density
// grid as a broad filter, then count actual people on connected ground.
// A file about to leave must not stop for its own followers.
export function mergeAhead(P,s,u,row){
 if(!s.tasks?.[u.i]?.autoSector||!delegated(s,u)||u.mode!=='push'||u.pending||
    u.engage>=0||u.contact>=0||u.brakeUntil>s.time)return;
 const map=cells(s)[u.t];
 let best=0,site;
 for(const p of row.samples){
  if(!p.d)continue;
  if(p.d>24)break;
  const cell=map.get(key(p.x,p.z));
  if(!cell||others(cell,u.i)<8)continue;
  let n=0,motion=0,groups=0,out=0;
  for(let j=0;j<cell.size;j+=2){
   const v=s.u[cell.owners[j]];
   if(!v||v===u||v.t!==u.t||v.dead||v.out||v.hidden||!v.men)continue;
   const lead=(v.x-u.x)*p.fx+(v.z-u.z)*p.fz;
   if(v.path.length&&v.engage<0){
    const align=Math.sin(v.yaw)*p.fx+Math.cos(v.yaw)*p.fz;
    if(align<-.35||lead<-.7||lead<.7&&u.i<v.i)continue
   }
   let count=0;
   for(const m of v.men)if(m.hp&&d2(m.x-p.x,m.z-p.z)<9**2){
    // A nearby sample also covers people behind the cursor. When using
    // a shoulder, do not stop a second time for the column to the side.
    // People running out of the street still have priority.
    if(!(m.avoid?.until>s.time)){
     if(p.d<9&&(m.x-u.x)*p.fx+(m.z-u.z)*p.fz<.3)continue;
     if(row.side&&Math.abs((m.x-p.x)*p.fz-(m.z-p.z)*p.fx)>4.5)continue
    }
    if(!P.segment(p.x,p.z,m.x,m.z,.32))continue;
    count++;motion+=Math.max(0,(m.vx||0)*p.fx+(m.vz||0)*p.fz);
    if(m.avoid?.until>s.time&&(m.avoid.x-m.x)*p.fx+(m.avoid.z-m.z)*p.fz< -1)out++
   }
   if(count>=2)groups++;
   n+=count
  }
  if(n<9||n<12&&groups<2)continue;
  // A relief column yields to people already running out of the street.
  // A squad evading the same threat must keep its escape path.
  const exiting=out>=2&&!u.men.some(m=>m.hp&&m.avoid?.until>s.time);
  const score=n-p.d*.23+(exiting?7:0);
  if(score>best){site={...p,n,groups,pace:motion/n,exiting};best=score}
 }
 return site
}

// The far bank is not clear merely because another group's order marker
// has left. Give a detached tail a chance to take the bend. Check the
// physical route, not the marker heading on the *next* street.
export function tailAhead(P,s,u,row){
 if(!row.task||row.merge?.exiting||row.side||u.mode!=='push'||!available(s,u)||
    u.march15||u.paused15||u.serial15||u.passUntil>s.time||
    u.men.some(m=>m.hp&&m.avoid?.until>s.time))return;
 const map=cells(s)[u.t];
 for(const p of row.samples){
  if(p.d<12||p.d>42)continue;
  const cell=map.get(key(p.x,p.z));
  if(!cell||others(cell,u.i)<11)continue;
  // At a bend the motion projected on the far segment may be from our
  // own feeder. Keep the reservation until the queue has cleared.
  const here=row.samples[0];
  const open=!row.link&&!(row.convoyUntil>s.time||row.exitUntil>s.time)&&
   p.d<=18&&here.fx*p.fx+here.fz*p.fz>.65;
  let n=0,lag=0,files=0,passing=0,pace=0;
  for(let j=0;j<cell.size;j+=2){
   const v=s.u[cell.owners[j]];
   if(!v||v===u||v.t!==u.t||v.dead||v.out||v.hidden||!v.men||!v.path.length||v.engage>=0)continue;
   const crossed=open&&(v.x-u.x)*p.fx+(v.z-u.z)*p.fz< -2;
   let file=0;
   for(const m of v.men)if(m.hp&&!m.avoid&&d2(m.x-p.x,m.z-p.z)<9**2&&P.segment(p.x,p.z,m.x,m.z,.32)){
    if(m.rejoining&&d2(m.x-v.x,m.z-v.z)>16**2){
     lag++;
     if(crossed&&!m.cover&&!m.aiming){
      const reverse=-(m.vx||0)*p.fx-(m.vz||0)*p.fz;
      if(reverse>.35){passing++;pace+=reverse}
     }
    }
    n++;file++
   }
   if(file>1)files++
  }
  if(n>=10&&lag>=6&&files>=2){
   // A file passing the other way can still have a rear group approaching
   // us after its marker has crossed. Keep walking slowly when the street
   // has a second usable lane. An actual narrow link keeps its priority.
   let crossing=0;
   if(passing>=4&&passing*2>=lag&&n-passing<10){
    const q=row.samples[1];
    for(const r of [1.6,-1.6]){
     const x=q.x+r*q.fz,z=q.z-r*q.fx;
     if(P.segment(u.x,u.z,x,z,.4)&&P.segment(x,z,p.x,p.z,.4)){
      crossing=Math.min(.94,.35+.44*pace/passing);break
     }
    }
   }
   return {site:p,peers:files,n,lag,crossing}
  }
 }
}

// A short lane change can use the free side of the same street without
// sending a squad around the entire block. Keep the actual order endpoint.
export function sideLane(P,nav,s,u,row,records){
 const p=row.merge;
 const close=p?.d<11;
 if(!p||close&&(p.exiting||s.time-row.mergeAt<1.5)||row.nextSide>s.time||row.link?.single||row.yielding||
    row.shoulder===u.path[0]||u.passUntil>s.time)return false;
 row.nextSide=s.time+3;
 let a=[u.x,u.z],goal,left=p.d+(close?16:12),skip=0;
 for(const q of u.path){
  const len=length(a,q);
  if(len>left){goal=[a[0]+(q[0]-a[0])*left/len,a[1]+(q[1]-a[1])*left/len];left=0;break}
  goal=a=q;skip++;left-=len;
  if(q===row.end||left<.01)break
 }
 if(left>6||!goal||d2(goal[0]-p.x,goal[1]-p.z)<6**2)return false;
 const map=cells(s)[u.t],start=[u.x,u.z];
 // The people grid lags a new order by several seconds. Include the
 // shoulders already taken by friendly files, even on this same tick.
 const taken=[];
 for(const v of s.u){
  if(!v||v===u||v.t!==u.t||v.dead||v.out||v.hidden||!v.men||!v.path.length)continue;
  const side=records?.get(v)?.side;
  if(side?.until>s.time&&(side.turn===v.path[0]||side.exit===v.path[0]))taken.push(side)
 }
 let turn,exit,score=load(map,u.i,p.x,p.z)-4;
 // Avoid half-cell ties: rounding +/-9 m on a six-metre grid can make
 // equally open shoulders appear to have entirely different loads.
 for(const offset of [6,-6,10,-10,12,-12]){
  const b=[p.x+p.fz*offset,p.z-p.fx*offset];
  if(taken.some(q=>d2(b[0]-q.x,b[1]-q.z)<10**2))continue;
  const penalty=load(map,u.i,...b)+Math.abs(offset)*.24;
  if(penalty>=score)continue;
  // At the tail of a stopped queue, step out before moving forward.
  // A single diagonal would still cut across the first occupied ranks.
  const enter=close?[b[0]-p.fx*5,b[1]-p.fz*5]:b;
  const leave=close?[b[0]+p.fx*6,b[1]+p.fz*6]:b;
  if(length(start,enter)+length(leave,goal)>p.d+20||
     !P.segment(...start,...enter,.4)||close&&!P.segment(...enter,...leave,.4)||
     !P.segment(...leave,...goal,.4))continue;
  const approach=load(map,u.i,(enter[0]+u.x)*.5,(enter[1]+u.z)*.5);
  if(approach>p.n+2&&(!close||approach>load(map,u.i,...start)+2))continue;
  turn=enter;exit=leave;score=penalty
 }
 if(!turn)return false;
 if(!nav.local(s.u)){row.nextSide=0;row.until=s.time+.1;return false}
 if(!reviseRoute(u,s.time,skip,close?[turn,exit,goal]:[turn,goal],'foot-side'))return false;
 row.nextSide=s.time+18;row.until=0;
 row.side={turn,exit,goal,until:row.nextSide,
  x:(turn[0]+exit[0])*.5,z:(turn[1]+exit[1])*.5};
 u.passUntil=s.time+4;u.reroutedAt=s.time;u.wait=u.waitLine=u.queueStart=0;
 u.detours=(u.detours||0)+1;return true
}
export function footCost(s,u,P,trailKey,trailHeat,resume=false){
 if(!s.battle||u.k!==2)return null;
 // Rebinding an existing search must not trigger a new occupancy sample.
 const map=(resume&&maps.get(s)?.layers||cells(s))[u.t];
 // Prefer approaches with room for more than a single file. A constricted
 // crossing remains usable if it is the only way to the destination.
 const penalty=(n,tight)=>Math.min(46,Math.max(0,n-2)*3.4)+(tight?7:0);
 const cost=(x,z)=>penalty(load(map,u.i,x,z),P?.clear&&!P.clear(x,z,.54));
 const nav=P?.infantryStats;
 if(!trailKey||!trailHeat||!nav?.nodes||!P.use||!P.clear)return cost;
 // A graph vertex never moves. Cache its cell keys and clearance, but
 // read live traffic and subtract this squad on every search. A queued
 // route may resume after a wall was built or destroyed.
 const f=maps.get(s),n=nav.nodes;
 let c=f.vertices;
 if(!c||c.nav!==nav||c.P!==P||c.key!==trailKey)c=f.vertices={nav,P,key:trailKey,epoch:s.terrainEpoch,
  cell:new Int32Array(n),trail:new Int32Array(n),room:new Uint8Array(n)};
 cost.vertex=(j,x,z)=>{
  if(c.epoch!==s.terrainEpoch){c.epoch=s.terrainEpoch;c.room.fill(0)}
  if(!c.room[j]){
   c.cell[j]=key(x,z);c.trail[j]=trailKey(x,z);c.room[j]=P.clear(x,z,.54)?1:2
  }
  const v=map.get(c.cell[j]);
  return trailHeat(c.trail[j])+penalty(v?others(v,u.i):0,c.room[j]===2)
 };
 return cost
}
// Sample the actual polyline, including turns. Do not route around a queued
// waypoint, or a teammate standing just behind the moving formation.
function ahead(u,map,end){
 let a=[u.x,u.z],d=0,peak=7,site=null;
 for(const b of u.path){
  const step=length(a,b);
  for(let j=0;j<step;j+=4){
   const s=d+j;if(s<12)continue;if(s>75)return site;
   const x=a[0]+(b[0]-a[0])*j/step,z=a[1]+(b[1]-a[1])*j/step;
   if(d2(x-u.x,z-u.z)<12**2||d2(x-end[0],z-end[1])<12**2)continue;
   const n=load(map,u.i,x,z);
   const score=n-s*.035;
   if(score>peak){site={x,z,n,s};peak=score}
  }
  if(b===end)break;
  a=b;d+=step
 }
 return site
}
function closedShoulders(P,a,b){
 const [p,q]=a,n=length(a,b),x=(q-b[1])*1.35/n,z=(b[0]-p)*1.35/n;
 return !P.segment(p,q,p+x,q+z,.4)&&!P.segment(p,q,p-x,q-z,.4)
}
function sameMouth(P,from,a,d){
 const x=length(from,a),y=length(a,d);
 return x>=1&&y>=1&&
  (from[0]-a[0])*(d[0]-a[0])+(from[1]-a[1])*(d[1]-a[1])>.8*x*y&&
  closedShoulders(P,a,d)
}
// Keep a legal approach when a detour would send this file straight
// into a friendly file on the very same edge. At a narrow opening look
// one bend farther ahead, but only for arrivals close together.
function reverseEntry(P,nav,s,u,path){
 for(const v of s.u){
  if(v===u||v.t!==u.t||v.dead||v.out||v.hidden||!v.men||v.infil||v.jobSite||
     !v.path?.length||d2(v.x-u.x,v.z-u.z)>40**2)continue;
  let left=30,last=[u.x,u.z];
  for(let i=0;i+1<path.length;i++){
   const from=last,a=path[i],b=path[i+1];
   left-=length(last,a);if(left<0)break;
   last=a;
   if(length(a,b)<1)continue;
   let other=30,prev=[v.x,v.z];
   for(let j=0;j+1<v.path.length;j++){
    const c=v.path[j],d=v.path[j+1];
    other-=length(prev,c);if(other<0)break;
    prev=c;
    const reverse=d2(a[0]-d[0],a[1]-d[1])<.01**2&&d2(b[0]-c[0],b[1]-c[1])<.01**2;
    const close=Math.abs(left-other)<=12;
    // A later retry can simplify the first bend into a straight line to
    // the same opening. Compare its approach with the other file's exit.
    if(!reverse&&!(close&&d2(a[0]-c[0],a[1]-c[1])<.01**2&&sameMouth(P,from,a,d)))continue;
    const end=v.path.indexOf(nav.active(v)?.end);
    if(end>=0&&j>=end)break;
    if(!reverse||left>=12&&other>=12||close&&(closedShoulders(P,a,b)||closedShoulders(P,b,a)))return true;
   }
  }
 }
 return false
}
// Look ahead before a file commits to a narrow passage shared with a
// delayed vehicle. A wall between this route and the vehicle, a usable
// shoulder, or members already in the queue rule out turning the file.
function crossing(P,s,u,lane,delays){
 if(!delays?.length||!lane?.task||lane.task!==s.tasks?.[u.i]||lane.path!==u.path||
    lane.yielding||lane.shoulder===u.path[0]||!lane.samples?.length||u.contactAt>s.time)return;
 for(const v of delays){
  const d=d2(u.x-v.x,u.z-v.z);
  if(d<19**2||d>60**2||v.t!==u.t||v.dead||v.out||v.hidden||!v.path.length||Math.abs(v.v)>.35)continue;
  for(const p of lane.samples){
   if(p.d<18||d2(v.x-p.x,v.z-p.z)>4.5**2||!P.segment(p.x,p.z,v.x,v.z,.4))continue;
   const dx=p.fz*5,dz=-p.fx*5;
   if(P.segment(v.x,v.z,v.x+dx,v.z+dz,.4)||P.segment(v.x,v.z,v.x-dx,v.z-dz,.4))continue;
   if(u.men.some(m=>m.hp&&d2(m.x-v.x,m.z-v.z)<10**2))break;
   const n=load(cells(s)[u.t],u.i,v.x,v.z);
   if(n>=7)return {x:v.x,z:v.z,s:p.d,fx:p.fx,fz:p.fz,n};
   break
  }
 }
}
export function divert(P,nav,s,u,lane,delays){
 if(lane?.side?.until>s.time&&lane.path===u.path)return;
 const tail=lane?.path===u.path&&lane.tail;
 const slot=tail||lane?.path===u.path&&lane.slot;
 const relief=slot&&(tail||slot.leader!=null||slot.waiting)&&slot.peers>=2&&(tail||lane.link.entry>=12)&&slot.site.d>=15;
 // Do not redirect a file already inside the link or a group pulling off
 // to let another out. A tail approaching a backed-up entrance can detour.
 if(!s.battle||!u.men||!u.path.length||u.hidden||u.march15||u.paused15||u.serial15||u.pending||!delegated(s,u)||
    u.mode!=='push'||u.engage>=0||u.contact>=0||u.brakeUntil>s.time||
    u.scanTraffic>s.time||u.nextArc>s.time||u.passUntil>s.time||!P.route||!P.bounds)return;
 const gate=crossing(P,s,u,lane,delays);
 if(!gate&&u.flowing&&!relief&&(!lane||lane.path!==u.path||lane.yielding||lane.shoulder===u.path[0]||
    (lane.link?lane.link.entry<12||!lane.ahead||lane.cap>.85:!lane.merge||lane.merge.exiting)))return;
 u.scanTraffic=s.time+.9+u.i%5*.07;
 const end=nav.active(u)?.end||u.path.at(-1),map=cells(s)[u.t];
 const site=gate||(relief?{...slot.site,s:slot.site.d,n:load(map,u.i,slot.site.x,slot.site.z)}:ahead(u,map,end));
 if(!site)return;
 if(u.arcTarget===end&&u.arcCount>=(gate?3:2))return;
 let a=[u.x,u.z],goal=null,len=0,count=0;
 for(const p of u.path){
  len+=length(p,a);goal=a=p;count++;
  if(p===end||len>=site.s+(gate?295:relief?174:76))break
 }
 const start=[u.x,u.z],r=Math.min(14,Math.hypot(site.x-u.x,site.z-u.z)-3,length([site.x,site.z],goal)-3);
 if(r<6)return;
 const retry=()=>{u.scanTraffic=s.time+.05*(1+u.i%3)};
 if(!nav.local(s.u))return retry();
 const heat=(x,z)=>{
  const dx=x-site.x,dz=z-site.z;
  if(relief){
   // Penalise the shared segment, including its far end. Charging only
   // the entrance lets a shortcut merge straight back into the crowd.
   const along=Math.max(-6,Math.min(24,dx*site.fx+dz*site.fz));
   if(d2(dx-along*site.fx,dz-along*site.fz)<18**2)return 60
  }
  return Math.min(60,Math.max(0,load(map,u.i,x,z)-2)*2.7+
    Math.max(0,1-d2(dx,dz)/((r+10)**2))*90)
 };
 // A long arc may need to go around a whole building. Use the pedestrian
 // network first, then the clearance grid if its shortcut still crosses the jam.
 // Once the tail has committed to a file or merge, a long detour can
 // make the head double back through that same entrance. Still permit
 // a short bypass, and keep the longer alternatives for upstream traffic.
 // An upstream alternative may skirt a whole block. Bound its extra
 // length by measured occupancy and the role granted by command.
 const extra=gate?(lane.task.duty==='侧翼'?Math.min(290,156+site.n*6):134):
  relief?Math.min(240,92+slot.peers*18):lane?.merge||u.inFile?40:Math.min(134,44+site.n*4);
 const maxLength=len+extra;
 const check=path=>{
  if(!path?.length||length(path.at(-1),goal)>.01)return false;
  let last=start,total=0;
  for(const p of path){
   const n=length(last,p);total+=n;
   if(total>maxLength||!P.segment(...last,...p,.4))return false;
   const f=n?Math.max(0,Math.min(1,((site.x-last[0])*(p[0]-last[0])+(site.z-last[1])*(p[1]-last[1]))/(n*n))):0;
   if(d2(last[0]+(p[0]-last[0])*f-site.x,last[1]+(p[1]-last[1])*f-site.z)<r*r)return false;
   last=p
  }
  if(!reverseEntry(P,nav,s,u,path))return true;
  // Committing to the clear approach deserves the same interval as
  // taking a detour. Otherwise the next shorter search can turn a
  // passing file back through the occupied opening from the far side.
  u.nextArc=s.time+28;
  return false
 };
 const resume=u.gridArc?.end===end&&u.gridArc.until>=s.time;
 let route=resume||gate?null:P.footRoute?.(...start,...goal,.4,{heat});
 u.nextArc=s.time+5+u.i%7*.46;u.gridArc=null;
 if(!check(route)){
  // Re-evaluate the jam when credit returns, but do not burn the last
  // slot on the same rejected pedestrian shortcut every single tick.
  if(!gate&&!resume&&P.footRoute&&!nav.local(s.u)){
   u.gridArc={end,until:s.time+2};u.nextArc=0;return retry()
  }
  const [x0,z0,x1]=P.bounds,W=x1-x0+1;
  const blocked={has:k=>d2(k%W+x0-site.x,(k/W|0)+z0-site.z)<(r+.72)**2};
  // The coarse planner and the exact grid must agree on the closure.
  // Do not change cached connectivity or other squads' routes.
  route=P.route(...start,...goal,.4,{heat,blocked,closedPassage:!!gate,
   localBudget:relief&&slot.peers>=5?14200:6000});
  if(!check(route))return
 }
 route[route.length-1]=goal;
 if(!reviseRoute(u,s.time,count,route,gate?'foot-crossing':relief?'foot-relief':'foot-arc'))return;
 u.arcCount=u.arcTarget===end?(u.arcCount||0)+1:1;u.arcTarget=end;
 u.nextArc=s.time+28;
 u.wait=0;u.waitLine=u.queueStart=0;u.passUntil=s.time+5;
 if(lane){lane.until=0;lane.merge=lane.slot=lane.tail=null;lane.cap=Infinity}
 u.counter16=u.corridor16=false;
 u.reroutedAt=s.time;u.flowing=false;u.detours=(u.detours||0)+1
}
