import {routeQueue} from './routeQueue.js';
// World-space positions in the original Five Hills scene. Four-unit platoons
// share the two existing road entrances and stagger at neighbouring approaches.
const BLUE=[
 [-655,-131],[-669,-131],[-677,-128],[-688,-131],
 [-655,-216],[-668,-217],[-677,-217],[-688,-218],
 [-701,-132],[-715,-132],[-724,-131],[-735,-132],
 [-701,-218],[-714,-219],[-724,-219],[-735,-219],
 [-754,-170],[-754,-158],[-753,-148],[-754,-136],
 [-745,-219],[-755,-219],[-746,-133],[-758,-116]
];
const RED=[
 [-534,-193],[-520,-197],[-513,-200],[-498,-202],
 [-541,-98],[-530,-102],[-519,-105],[-506,-110],
 [-486,-202],[-473,-201],[-464,-200],[-451,-198],
 [-493,-113],[-480,-117],[-470,-118],[-456,-122],
 [-501,-142],[-490,-142],[-478,-141],[-464,-142],
 [-440,-194],[-440,-179],[-436,-166],[-435,-153]
];
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
const diff=(v,a)=>Math.atan2(Math.sin(v-a),Math.cos(v-a));
const live=u=>!u.dead&&!u.hidden&&Number.isFinite(u.x)&&Number.isFinite(u.z);
const point=u=>[u.x,u.z],dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
const stop=(u,ok)=>{u.path=[];u.mode='hold';u.regroup=false;u.routeFailed=!ok;u.v=0;u.wait=0;return ok};
export function deployment(P,equipment){
 const nav=routeQueue(P,equipment);
 function spawns(size=4){
  if(![4,8,12,16,24].includes(size))throw RangeError('Expected 4, 8, 12, 16 or 24 units per side');
  return [...BLUE.slice(0,size),...RED.slice(0,size)].map(pair=>pair.slice());
 }
 // Pairwise separating axes of the two oriented hulls allow vehicles to
 // pass side by side. A rotation may not swing a bumper into a bystander.
 function overlap(x,z,yaw,m,a){
  const other=equipment[a.k],dx=x-a.x,dz=z-a.z;
  const w=m.r+.10,l=Math.max(m.length*.5,m.r)+.10,W=other.r+.10,L=Math.max(other.length*.5,other.r)+.10;
  if(Math.abs(dx)>l+L+w+W||Math.abs(dz)>l+L+w+W)return 0;
  const sn=Math.sin(yaw),cs=Math.cos(yaw),us=Math.sin(a.yaw),uc=Math.cos(a.yaw);
  // A foot unit can sidestep and turn without a swinging vehicle bumper.
  // Use exact circle vs. oriented rectangle contact in both directions.
  if(m.r<=.55||a.k===2){
   if(m.r<=.55&&a.k===2)return Math.max(0,w+W-Math.hypot(dx,dz));
   const walker=m.r<=.55;
   const s=walker?us:sn,c=walker?uc:cs;
   const ex=Math.max(0,Math.abs(dx*c-dz*s)-(walker?W:w));
   const ez=Math.max(0,Math.abs(dx*s+dz*c)-(walker?L:l));
   return Math.max(0,(walker?w:W)-Math.hypot(ex,ez));
  }
  const v=Math.abs(sn*us+cs*uc),s=Math.abs(sn*uc-cs*us);
  return Math.max(0,Math.min(l+L*v+W*s-Math.abs(dx*sn+dz*cs),w+W*v+L*s-Math.abs(dx*cs-dz*sn),
      L+l*v+w*s-Math.abs(dx*us+dz*uc),W+w*v+l*s-Math.abs(dx*uc-dz*us)));
 }
 // Replan the next 16 m around nearby hulls. After a second manoeuvre
 // or repeated blocked turns, allow space for the entire turning radius
 // and look 26 m ahead. Every search shares the simulation's route budget.
 const attempts=new WeakMap(),look=new WeakMap(),retreated=new WeakMap(),anchor=new WeakMap();
 // Direct movement and return orders should finish their selected route.
 // A push is interruptible by contact and already reviewed by standing
 // orders, so avoid long autonomous turns away from the engagement.
 const transit=u=>u.mode==='move'||u.mode==='return';
 const reverseEnds=new WeakSet();
 function detour(u,all,m,contact,wide=false){
  const last=anchor.get(u.path);
  if(!last||dist(point(u),last)>15){
   attempts.set(u.path,0);anchor.set(u.path,point(u));retreated.delete(u.path);
  }
  const tries=attempts.get(u.path)||0;
  if(!wide&&tries>=5){
   if(!transit(u)||tries>5||u.wait<2)return false;
   wide=true;
  }
  if(!nav.local(all))return false;
  if(wide&&tries>=5)attempts.set(u.path,tries+1);
  // Capture nearby footprints once per search. Only the current collision
  // can add an opposing hull to this local map.
  const origin=point(u),range=wide?32:21,others=[];
  for(const v of all){
   if(v===u||v.t!==u.t&&v!==contact||!live(v)||dist(origin,point(v))>=range+9)continue;
   const o=equipment[v.k];
   others.push({x:v.x,z:v.z,s:Math.sin(v.yaw),c:Math.cos(v.yaw),l:Math.max(o.r,o.length*.5),r:o.r});
  }
  const end=nav.active(u)?.end;
  let a=origin,goal,left=wide?26:16,skip=0;
  for(let b of u.path){
   const d=dist(a,b);
   if(d>left){
    goal=[a[0]+(b[0]-a[0])*left/d,a[1]+(b[1]-a[1])*left/d];break;
   }
   goal=a=b;left-=d;skip++;
   if(b===end)break;
  }
  // Replace stale temporary turns if the command endpoint itself is now
  // inside the local search window. Keep every following queued leg.
  if(transit(u)&&end&&dist(origin,end)<(wide?28:17)&&u.path.includes(end)){
   goal=end;skip=u.path.indexOf(end)+1;
  }
  const pad=u.k===2?m.r+.48:wide?Math.hypot(m.r+.1,m.length*.5+.1)+.1:m.r+.68;
  const clear=(x,z)=>{
   if(!P.clear(x,z,m.r))return false;
   for(let v of others){
    const p=x-v.x,q=z-v.z;
    if(p*p+q*q>64)continue;
    const along=Math.max(0,Math.abs(p*v.s+q*v.c)-v.l);
    const across=Math.max(0,Math.abs(p*v.c-q*v.s)-v.r);
    if(along*along+across*across<pad*pad)return false;
   }
   return true;
  };
  const side=2*range+1,centre=range*(side+1),Q=new Int16Array(side*side),prev=new Int16Array(Q.length);
  let read=0,write=1,best=centre,error=dist(origin,goal);
  Q[0]=centre;prev.fill(-1);prev[centre]=centre;
  const at=i=>[u.x+i%side-range,u.z+(i/side|0)-range];
  const xok=(p,q)=>clear(p[0],q[1])&&clear(q[0],p[1]);
  while(read<write&&error>.71){
   const k=Q[read++],from=at(k);
   for(let delta of [1,-1,side,-side,side+1,side-1,-side+1,-side-1]){
    const i=k+delta;
    if(i<0||i>=Q.length||prev[i]!==-1||Math.abs(i%side-k%side)>1)continue;
    const p=at(i);
    if(!clear(...p))continue;
    if(Math.abs(delta)>1&&Math.abs(delta)!==side&&!xok(p,from))continue;
    prev[i]=k;Q[write++]=i;
    const d=dist(p,goal);
    if(d<error){error=d;best=i}
   }
  }
  if(best===centre||error>4.2)return false;
  const raw=[];
  for(let i=best;i!==centre;i=prev[i])raw.push(at(i));
  raw.reverse();
  if(clear(...goal)&&error<1.1)raw[raw.length-1]=goal;
  const path=[];
  const straight=(p,q)=>{
   if(!P.segment(...p,...q,m.r))return false;
   const d=dist(p,q),n=Math.ceil(d/.39);
   for(let i=1;i<=n;i++)if(!clear(p[0]+(q[0]-p[0])*i/n,p[1]+(q[1]-p[1])*i/n))return false;
   return true;
  };
  for(let i=0;i<raw.length;){
   let j=raw.length-1;
   while(j>i&&!straight(path.at(-1)||origin,raw[j]))j--;
   if(!P.segment(...(path.at(-1)||origin),...raw[j],m.r))return false;
   path.push(raw[j]);i=j+1;
  }
  // Repeating an identical first turn just resets the wait timer while
  // the same bumper is still in the way. Allow the reverse manoeuvre.
  if(!path.length||dist(path[0],u.path[0])<.18)return false;
  if(skip<u.path.length&&path.at(-1)!==goal){
   if(!P.segment(...path.at(-1),...goal,m.r))return false;
   path.push(goal);
  }
  u.path.splice(0,skip,...path);
  attempts.set(u.path,tries+1);return true;
 }
 // A lower-priority friendly gives way before the two hulls meet.
 // Test both shoulders and the rejoin segment, without reading enemy plans.
 const priorities=[2,4,1,3],priority=u=>u.engage>=0?5:priorities[u.k];
 const yielding=new WeakMap();
 function giveWay(u,all,b,m,d,hull,damage){
  if(d<7)return false;
  const fx=Math.sin(b),fz=Math.cos(b),p=priority(u);
  let hazard=null,nearest=19;
  for(const a of all){
   if(a===u||a.t!==u.t||!live(a)||!a.path?.length)continue;
   const other=priority(a);
   if(p>other||p===other&&u.i<a.i)continue;
   const dx=a.x-u.x,dz=a.z-u.z,along=dx*fx+dz*fz;
   if(along<4||along>nearest||Math.abs(dx*fz-dz*fx)>m.r+equipment[a.k].r+.65)continue;
   if(Math.cos(a.yaw-b)>-.63)continue;
   hazard=a;nearest=along;
  }
  if(!hazard)return false;
  const offset=m.r+equipment[hazard.k].r+1.2;
  const side=(hazard.x-u.x)*fz-(hazard.z-u.z)*fx>0?-1:1;
  for(let dir of [side,-side]){
   const shoulder=a=>[u.x+a*fx+dir*offset*fz,u.z+a*fz-dir*offset*fx];
   const start=shoulder(Math.min(d*.32,4.8)),end=shoulder(Math.min(d*.72,Math.max(6,nearest*.75)));
   if(!P.segment(u.x,u.z,...start,m.r)||!P.segment(...start,...end,m.r)||!P.segment(...end,...u.path[0],m.r))continue;
   if([start,end].some(p=>!hull(...p,b,m,damage)||all.some(a=>a!==u&&a.t===u.t&&live(a)&&overlap(...p,b,m,a)>0)))continue;
   if(!nav.local(all))return false;
   u.path.unshift(start,end);yielding.set(u.path,4);return true;
  }
  return false;
 }
 function move(u,all,dt,speed,damage,hull){
  const m=equipment[u.k];if(!u.path.length)return stop(u,true);
  speed=nav.pace(u,speed);
  const cooldown=yielding.get(u.path)||0;
  if(cooldown>0)yielding.set(u.path,cooldown-dt);
  const [x,z]=u.path[0],d=Math.hypot(x-u.x,z-u.z),b=Math.atan2(x-u.x,z-u.z);
  if(d<.0001){u.path.shift();u.wait=0;return u.path.length?true:stop(u,true)}
  const reverse=u.k!==2&&d<8&&Math.abs(diff(b,u.yaw))>2.4;
  const rate=dt*(u.k===2?8:1.55),delta=diff(reverse?b+Math.PI:b,u.yaw),yaw=u.yaw+clamp(delta,-rate,rate);
  // Anticipate a stationary queue before the bumper reaches it. Looking
  // ahead leaves space for the vehicle to rotate into the bypass lane.
  const until=(look.get(u.path)||0)-dt;
  if(until<=0&&Math.abs(delta)<.42&&dist(point(u),u.path.at(-1))>7){
   look.set(u.path,.6);
   if(!reverse&&cooldown<=0&&giveWay(u,all,b,m,d,hull,damage))return true;
   const range=Math.min(d,5.5);
   let obstruction=false;
   for(let j=1;j<=range+.01&&!obstruction;j+=1){
    const a=u.x+Math.sin(b)*j,q=u.z+Math.cos(b)*j;
    obstruction=all.some(o=>o!==u&&o.t===u.t&&live(o)&&(o.k===2)===(u.k===2)&&o.v<.05&&overlap(a,q,yaw,m,o)>0);
   }
   if(obstruction&&detour(u,all,m)){u.v=0;u.wait=0;return true}
  }else look.set(u.path,until);

  const grade=(P.height(x,z)-P.height(u.x,u.z))/d;
  // Follow the preceding vehicle at a distance, including moving queues.
  // A small turning gap leaves space for the rear corners when a unit turns.
  let lead=null;
  if(u.k!==2&&!reverse&&Math.abs(delta)<.48){
   const sn=Math.sin(b),cs=Math.cos(b);
   let nearest=6;
   for(const a of all){
    if(a===u||a.t!==u.t||a.k===2||!live(a))continue;
    const dx=a.x-u.x,dz=a.z-u.z;
    if(dx*dx+dz*dz>169)continue;
    const forward=dx*sn+dz*cs;
    if(forward<=0)continue;
    const other=equipment[a.k];
    if(Math.abs(dx*cs-dz*sn)>m.r+other.r-.3)continue;
    const dot=Math.cos(a.yaw-b);
    if(dot<.72)continue;
    const room=forward-(m.length+other.length)*.5-.2;
    if(room>=nearest)continue;
    nearest=room;lead=a;
   }
   if(lead)speed=Math.min(speed,Math.max(0,lead.v+(nearest-1.2)*1.8));
  }
  const target=(reverse ? .48 : 1)*speed*clamp(1-2*grade,.46,1.1)*clamp(1.25-Math.abs(delta),0,1);
  const v=clamp(target,u.v-dt*10,u.v+dt*4.5);
  const step=Math.abs(delta)>1.18?0:Math.min(v*dt,d);
  let nx=u.x+(x-u.x)*step/d,nz=u.z+(z-u.z)*step/d;
  let fixed=!P.segment(u.x,u.z,nx,nz,m.r)||!hull(nx,nz,yaw,m,damage)||
   (u.k===2&&step>0&&P.hit(u.x,P.height(u.x,u.z)+.87,u.z,nx,P.height(nx,nz)+.87,nz,damage));
  // Only rotate in place if we are still actively turning toward the waypoint.
  if(fixed&&step>0&&Math.abs(delta)>.08&&hull(u.x,u.z,yaw,m,damage)){
   u.yaw=yaw;u.v=0;u.wait=(u.wait||0)+dt*.5;return true;
  }
  let blocker=all.find(a=>{
   if(a===u||!live(a))return false;
   // Friendly infantry never deadlock friendly armor (and vice versa).
   if(a.t===u.t&&(a.k===2||u.k===2))return false;
   const amount=overlap(nx,nz,yaw,m,a);
   return amount>0&&amount>overlap(u.x,u.z,u.yaw,m,a)+1e-6;
  });
  if(lead&&speed<.18&&v<.18)blocker??=lead;
  // Elastic narrow-road passing: if blocked ONLY by a friendly vehicle for >1.1s,
  // creep smoothly past along the valid road geometry instead of deadlocking forever.
  if(!fixed&&blocker&&blocker.t===u.t&&(u.wait||0)>=1.1){
   const creep=Math.min(d,Math.max(m.v*.48,2.6)*dt);
   const cx=u.x+(x-u.x)*creep/d,cz=u.z+(z-u.z)*creep/d;
   if(P.segment(u.x,u.z,cx,cz,m.r)&&hull(cx,cz,yaw,m,damage)){
    u.x=cx;u.z=cz;u.yaw=yaw;u.v=creep/dt;u.wait=1.1;
    if(creep>=d-.00001){
     u.x=x;u.z=z;u.path.shift();
     if(!u.path.length)return stop(u,true);
    }
    return true;
   }
  }
  // Static-obstacle unstuck recovery: if wedged on a thin roadside obstacle (tree/lamppost/curb)
  // for >1.1s, sidestep laterally or smoothly slide back onto the valid road waypoint.
  if(fixed&&(u.wait||0)>=1.1){
   const fx=Math.sin(b),fz=Math.cos(b);
   for(const lat of [2.2,-2.2,3.6,-3.6]){
    const tx=u.x+fx*1.6+fz*lat,tz=u.z+fz*1.6-fx*lat;
    if(P.clear(tx,tz,m.r)&&hull(tx,tz,b,m,damage)){
     u.path.unshift([tx,tz]);u.wait=0;return true;
    }
   }
   const creep=Math.min(d,Math.max(m.v*.42,2.6)*dt);
   const cx=u.x+(x-u.x)*creep/d,cz=u.z+(z-u.z)*creep/d;
   u.x=cx;u.z=cz;u.yaw=yaw;u.v=creep/dt;u.wait=1.1;
   if(creep>=d-.00001){u.x=x;u.z=z;u.path.shift();if(!u.path.length)return stop(u,true)}
   return true;
  }
  if(fixed||blocker){
   u.v=0;
   const old=u.wait||0;
   u.wait=old+dt;
   const last=u.path.at(-1),remaining=dist(point(u),last);
   if(remaining<7&&u.wait>.85)return stop(u,true);
   const delay=fixed?0:blocker.t!==u.t?1.45:blocker.v>.1?1.45:
     priority(u)<priority(blocker) ? .38 : priority(u)===priority(blocker) ? .65 : .85;
   if(u.wait>=delay&&(old<=delay||Math.floor((old-delay)/1.25)<Math.floor((u.wait-delay)/1.25))){
    if((fixed||u.wait<1.8)&&detour(u,all,m,blocker)){u.wait=0;return true}
    // A short move can free the hull when turning at a corner. Check the
    // usable steering angle on each approach and recheck on every move.
    const backs=retreated.get(u.path)||0;
    if(m.r>.6&&u.wait>1.3&&backs<2&&remaining>7){
     const friendly=blocker?.t===u.t;
     const limit=friendly&&priority(u)<priority(blocker)?16:11;
     // A front or rear corner can be trapped. Check both gears.
     const nearby=all.filter(o=>o!==u&&live(o)&&!(o.t===u.t&&(o.k===2||u.k===2))&&Math.hypot(u.x-o.x,u.z-o.z)<14);
     const safe=(x,z,a)=>!nearby.some(o=>overlap(x,z,a,m,o)>0)&&hull(x,z,a,m,damage);
     const sx=Math.sin(u.yaw),sz=Math.cos(u.yaw);
     let shift=0,best=0;
     for(const gear of [-1,1]){
      for(let j=1;j<=limit;j++){
       const len=j*.25*gear,a=u.x+len*sx,h=u.z+len*sz;
       if(!P.segment(u.x,u.z,a,h,m.r)||!safe(a,h,u.yaw))break;
       if(j<2)continue;
       const turn=diff(Math.atan2(x-a,z-h),u.yaw);
       let clear=0;
       for(let k=1;k<=6;k++){
        if(!safe(a,h,u.yaw+clamp(turn,-k*.16,k*.16)))break;
        clear++;
       }
       const score=clear*1.25+j*.08+(gear<0 ? .18 : 0);
       if(score>best){shift=len;best=score}
      }
     }
     if(Math.abs(shift)>=.5){
      retreated.set(u.path,backs+1);
      const escape=[u.x+shift*sx,u.z+shift*sz];
      if(backs>0&&transit(u))reverseEnds.add(escape);
      u.path.unshift(escape);u.wait=0;
      attempts.set(u.path,Math.min(3,attempts.get(u.path)||0));
      return true;
     }
    }
    if(u.wait>=1.8&&!fixed&&detour(u,all,m,blocker)){u.wait=0;return true}
    if(fixed||u.wait>2.3){
     // A close stationary unit can occupy the exact requested destination.
     // Settle at the nearest free adjacent spot instead of endlessly queuing.
     if(remaining<10&&blocker&&blocker.t===u.t&&!blocker.path.length)return stop(u,true);
    }
   }
   if(u.wait>(fixed?2.8:12))return stop(u,false);
   return true;
  }
  u.wait=0;u.x=nx;u.z=nz;u.yaw=yaw;u.v=v;
  if(step>=d-.00001){
   u.x=x;u.z=z;
   const last=u.path.shift();
   if(!u.path.length)return stop(u,true);
   if(reverseEnds.has(last))detour(u,all,m,null,true);
  }
  return true;
 }
 return {...nav,spawns,move};
}
