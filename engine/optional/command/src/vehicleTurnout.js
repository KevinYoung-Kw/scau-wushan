// A centre grid may miss an overhang or a corner swept during rotation.
// On contact, test a short reverse, a new heading and a return to the
// current order with the driver's own body collision checks.
const nudges=[.25,.1,.6,0,1.3,2.5];
const angles=[.34,.26,.42,.18,.5,.62,.78,.1,.3,.38,.22,.46,.54,.92];
const diff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
export function recoverTurn(P,nav,u,all,m,hull,damage,end,{history:h,now}){
 const tight=shunt(P,nav,u,all,m,hull,damage,end,{history:h,now});
 if(tight!==false)return tight;
 if(!h||h.retryTurn>now)return false;
 let probe=h.probe;
 if(!probe||probe.first!==u.path[0]||probe.x!==u.x||probe.z!==u.z||probe.yaw!==u.yaw)
  h.probe=probe={first:u.path[0],x:u.x,z:u.z,yaw:u.yaw,at:now,n:0};
 const finish=()=>{h.probe=null;h.retryTurn=now+3.25;return false};
 if(now-probe.at>1.25)return finish();
 const start=[u.x,u.z];
 let goal=start,skip=0,left=22;
 for(const p of u.path){
  const dx=p[0]-goal[0],dz=p[1]-goal[1],len=Math.hypot(dx,dz);
  if(len>left){goal=[goal[0]+dx*left/len,goal[1]+dz*left/len];break}
  goal=p;skip++;left-=len;
  if(p===end||left<.01||Math.hypot(p[0]-u.x,p[1]-u.z)>m.length*1.8)break
 }
 const reach=Math.hypot(goal[0]-u.x,goal[1]-u.z);
 if(reach<m.length){
  // A grid-valid final waypoint can need a different parking angle.
  // Try a short reverse and straight approach without changing the goal.
  if(skip!==1||u.path[0]!==end||reach<.08)return finish();
  if(!nav.local(all))return null;
  const bearing=Math.atan2(goal[0]-u.x,goal[1]-u.z),body=limited(hull);
  for(const a of [.1,-.1,.2,-.2]){
   const mid=[goal[0]-(reach+.5)*Math.sin(bearing+a),goal[1]-(reach+.5)*Math.cos(bearing+a)];
   if(!follow(P,m,body,damage,u,[mid,goal]))continue;
   u.path.unshift(mid);h.probe=null;h.corner=goal;h.retryTurn=now+3.25;h.clearBy=now+8;
   return true
  }
  return finish()
 }
 if(!nav.local(all))return null;
 let checks=0;
 const body=(x,z,a,m,d)=>{checks++;return hull(x,z,a,m,d)};
 function line(a,b,yaw){
  checks++;
  return sweep(P,m,body,damage,a,b,yaw,.055,.28)
 }
 const bearing=Math.atan2(goal[0]-u.x,goal[1]-u.z);
 const width=angles.length*2,leg=Math.min(m.length,reach*.64);
 let origin,prior;
 for(;probe.n<nudges.length*width;probe.n++){
  // Each pass has a fixed work limit and resumes deterministically.
  if(checks>=100)return null;
  const j=probe.n%width,back=nudges[Math.floor(probe.n/width)];
  if(!origin||prior!==back){
   prior=back;origin=[u.x-back*Math.sin(u.yaw),u.z-back*Math.cos(u.yaw)];
   if(back&&line(start,origin,u.yaw)===undefined){probe.n+=width-j-1;continue}
  }
  const a=bearing+(j%2?-1:1)*angles[j>>1];
  const turn=[origin[0]+leg*Math.sin(a),origin[1]+leg*Math.cos(a)];
  const heading=line(origin,turn,u.yaw);
  if(heading===undefined||line(turn,goal,heading)===undefined)continue;
  if(back)u.path.splice(0,skip,origin,turn,goal);
  else u.path.splice(0,skip,turn,goal);
  h.probe=null;h.corner=goal;h.retryTurn=now+.75;h.clearBy=now+8;
  return true
 }
 return finish()
}

// Look for a street that rejoins beyond the local square, possibly via
// a junction behind the driver.
// The temporary exclusion covers only the known friendly obstruction.
export function aroundQueue(P,nav,u,all,other,equipment,end,column=false){
 const m=equipment[u.k],o=equipment[other.k],start=[u.x,u.z];
 if(other.t!==u.t||other.v>=.5||!end)return false;
 const radius=Math.hypot(o.r,o.length*.5)+m.r+.75;
 const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 let left=72,goal=start,skip=0;
 for(const p of u.path){
  const d=distance(goal,p);
  if(d>left){
   const k=left/d;
   goal=[goal[0]+(p[0]-goal[0])*k,goal[1]+(p[1]-goal[1])*k];left=0;break
  }
  goal=p;skip++;left-=d;
  if(p===end||left<.01)break
 }
 const [x0,z0,x1]=P.bounds,w=x1-x0+1;
 const near=(x,z)=>(x-other.x)**2+(z-other.z)**2;
 let blocked={has:k=>near(k%w+x0,(k/w|0)+z0)<(radius+.72)**2};
 if(near(...start)<(radius+1.5)**2||near(...goal)<(radius+1.5)**2)return false;
 if(!nav.local(all))return null;
 if(column){
  // The first parked vehicle can mask several others on the same road.
  // Stamp only friendly stopped hulls into a temporary grid for this search.
  blocked=new Set();
  for(const v of all){
   if(!v||v===u||v.t!==u.t||v.k===2||v.dead||v.out||v.hidden||v.v>=.5)continue;
   const d=Math.hypot(v.x-u.x,v.z-u.z);
   if(d>84)continue;
   const o=equipment[v.k],radius=Math.min(d-.72,Math.hypot(o.r,o.length*.5)+m.r+.75+.72);
   for(let z=Math.max(z0,Math.ceil(v.z-radius));z<=Math.min(P.bounds[3],v.z+radius);z++){
    const width=Math.sqrt(radius*radius-(v.z-z)**2);
    for(let x=Math.max(x0,Math.ceil(v.x-width));x<=Math.min(x1,v.x+width);x++)blocked.add(x-x0+(z-z0)*w)
   }
  }
 }
 const path=P.route(...start,...goal,m.r,{blocked,localBudget:column?3200:4600,localOnly:column});
 if(!path?.length||distance(path.at(-1),goal)>.72)return false;
 path[path.length-1]=goal;
 let prev=start,total=0;
 for(const p of path){
  const dx=p[0]-prev[0],dz=p[1]-prev[1],d2=dx*dx+dz*dz;
  total+=Math.sqrt(d2);
  if(total>72-left+96||!P.segment(...prev,...p,m.r))return false;
  const t=d2?Math.min(1,Math.max(0,((other.x-prev[0])*dx+(other.z-prev[1])*dz)/d2)):0;
  if(near(prev[0]+t*dx,prev[1]+t*dz)<radius**2)return false;
  prev=p
 }
 u.path.splice(0,skip,...path);
 return true
}

// A turn behind the lead vehicle may need the tail to give it room.
// Only react to a short reverse by a friendly facing the same way.
// Both waypoints use the ordinary hull, speed and collision checks.
export function leaveRoom(P,u,m,other,o,history,now,hull,damage){
 if(other.t!==u.t||other.engage>=0||history.backAfter>now||
    Math.cos(u.yaw-other.yaw)<.75)return false;
 const p=other.path[0];if(!p)return false;
 const dx=p[0]-other.x,dz=p[1]-other.z,d=Math.hypot(dx,dz);
 if(d>8||d<.6||dx*Math.sin(other.yaw)+dz*Math.cos(other.yaw)>-.75*d)return false;
 const fx=Math.sin(u.yaw),fz=Math.cos(u.yaw),x=p[0]-u.x,z=p[1]-u.z;
 const gap=x*fx+z*fz,room=(m.length+o.length)*.5+2.5;
 if(gap<0||gap>=room||Math.abs(x*fz-z*fx)>m.r+o.r+.75)return false;
 const back=Math.min(7.5,room-gap+.5),a=u.x-back*fx,b=u.z-back*fz;
 if(!P.segment(u.x,u.z,a,b,m.r)||!P.segment(a,b,...u.path[0],m.r)||!hull(a,b,u.yaw,m,damage))return false;
 u.path.unshift([a,b]);u.v=u.wait=0;history.backAfter=now+4;
 return true
}

// Let the following driver pass on an open shoulder before asking a
// firing vehicle to leave its position. Check both the approach and exit.
export function shoulder(P,{u,m,waiter}){
 const w=waiter.u,r=waiter.m.r;
 const d=Math.hypot(u.x-w.x,u.z-w.z)||1,fx=(u.x-w.x)/d,fz=(u.z-w.z)/d;
 const across=m.r*Math.abs(fx*Math.sin(u.yaw)+fz*Math.cos(u.yaw))+
  m.length*.5*Math.abs(fx*Math.cos(u.yaw)-fz*Math.sin(u.yaw));
 for(const side of [-1,1]){
  const offset=side*(r+across+1.3),x=u.x+offset*fz,z=u.z-offset*fx;
  const bx=x-fx*5,bz=z-fz*5;
  if(P.segment(w.x,w.z,bx,bz,r)&&P.segment(bx,bz,x+fx*6,z+fz*6,r))return true
 }
 return false
}
function clearance(x,z,legs){
 let free=Infinity;
 for(const l of legs){
  const a=x-l.x,b=z-l.z,d=Math.max(0,Math.min(l.n,a*l.fx+b*l.fz));
  free=Math.min(free,(a-d*l.fx)**2+(b-d*l.fz)**2)
 }
 return Math.sqrt(free)
}
// A delegated vehicle between assignments may pull off the route only
// to a clear recess, never closer to its current visible target.
export function turnout(P,s,{u,m,waiter},target,equipment){
 const range=Math.hypot(u.x-target.x,u.z-target.z);
 const near=s.u.filter(v=>v&&v!==u&&!v.hidden&&!v.dead&&!v.out&&
  (v.t===u.t||!s.sight||s.sight[u.t]?.[v.i]===1)&&Math.hypot(u.x-v.x,u.z-v.z)<16);
 const required=Math.hypot(m.r,m.length*.5)+waiter.m.r+.85;
 let best=0,point;
 for(const length of [required+.15,7.5])for(let i=0;i<32;i++){
  const angle=u.yaw+i*Math.PI/16,fx=Math.sin(angle),fz=Math.cos(angle);
  const x=u.x+length*fx,z=u.z+length*fz,reach=Math.hypot(x-target.x,z-target.z);
  if(reach<range||!P.segment(u.x,u.z,x,z,m.r))continue;
  const space=clearance(x,z,waiter.legs);
  if(space<required)continue;
  const score=space+(reach-range)*.2-length*.24;
  if(score<=best)continue;
  const l=m.length*.32;
  if(!P.segment(x-l*fx,z-l*fz,x+l*fx,z+l*fz,m.r))continue;
  if(near.some(v=>{
   const a=v.x-u.x,b=v.z-u.z,k=Math.max(0,Math.min(length,a*fx+b*fz));
   const other=equipment[v.k];
   return Math.hypot(a-k*fx,b-k*fz)<Math.hypot(m.r,m.length*.5)+Math.hypot(other.r,other.length*.5)+.4
  }))continue;
  best=score;point=[x,z]
 }
 return point
}

// Test the same gear and pivot the driver will use. A failed candidate
// never changes the live route. Bound work even when every exit is blocked.
function limited(hull){
 let left=144;
 return (x,z,yaw,m,damage)=>left-->0&&hull(x,z,yaw,m,damage)
}
function sweep(P,m,hull,damage,from,to,yaw,angle=.04,step=.2){
 if(!P.segment(...from,...to,m.r))return;
 const x=to[0]-from[0],z=to[1]-from[1],length=Math.hypot(x,z);
 if(length<1e-6)return yaw;
 let delta=diff(Math.atan2(x,z),yaw);
 if(length<8&&Math.abs(delta)>2.4)delta=diff(delta,Math.PI);
 const n=Math.ceil(Math.abs(delta)/angle),steps=Math.ceil(length/step);
 for(let j=1;j<=n;j++)if(!hull(...from,yaw+delta*j/n,m,damage))return;
 yaw+=delta;
 for(let j=1;j<=steps;j++)if(!hull(from[0]+x*j/steps,from[1]+z*j/steps,yaw,m,damage))return;
 return yaw
}
function follow(P,m,hull,damage,u,path){
 let p=[u.x,u.z],yaw=u.yaw;
 for(const q of path){
  yaw=sweep(P,m,hull,damage,p,q,yaw);
  if(yaw===undefined)return false;
  p=q
 }
 return true
}

// Two opposite turns sometimes lie less than a chassis length apart.
// Try a diagonal before reaching the wall. Never skip a queued order.
export function easeBend(P,nav,u,all,m,hull,damage,end,{history:h,now}){
 const path=u.path,entry=path[0];
 if(!h||path.length<3||h.bend===entry||entry===end||h.corner&&path.includes(h.corner))return;
 const dx=entry[0]-u.x,dz=entry[1]-u.z,d=Math.hypot(dx,dz);
 if(d>m.length*1.6||d<.04)return;
 const fx=dx/d,fz=dz/d;
 for(let i=1;i<Math.min(6,path.length-1);i++){
  const bend=path[i],exit=path[i+1];
  if(bend===end)break;
  const a=bend[0]-entry[0],b=bend[1]-entry[1],span=Math.hypot(a,b);
  if(span>m.length)break;
  if(span<.35||Math.abs(a*fx+b*fz)>.68*span)continue;
  const ex=exit[0]-bend[0],ez=exit[1]-bend[1],length=Math.hypot(ex,ez);
  if(length<2||fx*ex+fz*ez<.65*length)continue;
  const inbound=Math.atan2(dx,dz),turn=diff(Math.atan2(a,b),inbound);
  if(hull(...entry,inbound,m,damage)&&hull(...entry,inbound+turn,m,damage)&&
     hull(...entry,inbound+turn*.5,m,damage)&&hull(...entry,inbound+turn*.25,m,damage))break;
  if(!nav.local(all))return;
  const checked=limited(hull);
  const outX=ex/length,outZ=ez/length,stop=Math.min(m.length+1,length);
  const onto=stop===length?exit:[bend[0]+outX*stop,bend[1]+outZ*stop];
  if(onto!==exit&&!P.segment(...onto,...exit,m.r))break;
  for(const scale of [.475,.5,.375]){
   const shift=Math.min(span*scale,length-.1),lead=Math.min(span*.5,length-.1);
   const p=[entry[0]-fx*shift,entry[1]-fz*shift],q=[bend[0]+outX*lead,bend[1]+outZ*lead];
   if(!P.segment(...p,...q,m.r)||!follow(P,m,checked,damage,u,[p,q,onto]))continue;
   path.splice(0,i+1,p,q,...(onto===exit?[]:[onto]));
   h.corner=onto;h.clearBy=now+8;return
  }
  break
 }
 h.bend=entry
}

// The nose may already be against a wall. Find room in the current
// orientation, using a short shunt or a three-point turn. Each stroke
// ends at the first failed sweep. Never rotate in place through an obstacle.
// Pairs are maximum steering (radians) and travel (metres). First try
// reversing, then opening space by nudging the nose away from the turn.
const steering=[
 [[0,-.28],[.12,-.24],[.12,-.8]],
 [[-.12,.24],[.12,-.8]]
];
const release=[[-.42,.8],[-.28,1.24],[-.4,-1.4],[-.68,-4]];
function stroke(P,m,hull,damage,q,angle,distance){
 const [x,z]=q.path.at(-1)||q.start;
 const n=Math.ceil(Math.abs(angle)/.025);
 let yaw=q.yaw;
 for(let i=1;i<=n;i++){
  const a=q.yaw+angle*i/n;
  if(!hull(x,z,a,m,damage))break;
  yaw=a
 }
 const fx=Math.sin(yaw),fz=Math.cos(yaw),steps=Math.ceil(Math.abs(distance)/.068);
 let reached=0;
 function check(i){
  const d=distance*i/steps,a=x+fx*d,b=z+fz*d;
  if(!P.segment(x,z,a,b,m.r)||!hull(a,b,yaw,m,damage))return false;
  reached=d;return true
 }
 for(let i=1;i<=steps;i++)if(!check(i)){
  for(let j=1;j<4;j++)if(!check(i-1+j*.25))break;
  break
 }
 if(Math.abs(reached)<.02)return false;
 q.path.push([x+fx*reached,z+fz*reached]);q.yaw=yaw;
 return true
}
function shunt(P,nav,u,all,m,hull,damage,end,{history:h,now}){
 const path=u.path,p=path[0];
 if(!h||h.parkAfter>now||path.length<2||p===end||
    Math.hypot(p[0]-u.x,p[1]-u.z)>m.length*.75)return false;
 let q=h.parking;
 const fail=()=>{h.parking=null;h.parkAfter=now+8;return false};
 if(!q||q.first!==p||q.start[0]!==u.x||q.start[1]!==u.z||q.angle!==u.yaw){
  // Rejoin at the first point beyond the hull, within the current order.
  let i=0;
  while(i<Math.min(path.length,6)&&path[i]!==end&&Math.hypot(path[i][0]-u.x,path[i][1]-u.z)<m.length)i++;
  if(!i||i===path.length||i>=6)return fail();
  const goal=path[i],d=Math.hypot(goal[0]-u.x,goal[1]-u.z);
  if(d<m.length||d>m.length*3)return fail();
  const side=Math.sign(diff(Math.atan2(goal[0]-u.x,goal[1]-u.z),u.yaw))||1;
  h.parking=q={first:p,start:[u.x,u.z],angle:u.yaw,goal,i,side,at:now,trial:-1,n:0,path:[],yaw:u.yaw}
 }
 if(now-q.at>1.6||path[q.i]!==q.goal||path.indexOf(end)<q.i)return fail();
 if(!nav.local(all))return null;
 // A pending search uses a single shared slot and one stroke per tick.
 const accept=()=>{
  path.splice(0,q.i,...q.path);
  h.parking=h.probe=null;h.corner=q.goal;h.parkAfter=now+8;h.clearBy=now+8;
  // Stalled columns can already be near their route timeout.
  u.waitLine=Math.max(u.waitLine||0,h.clearBy);
  return true
 };
 if(q.trial<0){
  q.trial=0;
  if(q.i<2)return null;
  const f=Math.atan2(p[0]-u.x,p[1]-u.z),b=path[1],g=Math.atan2(b[0]-p[0],b[1]-p[1]);
  const side=Math.sign(diff(g,f)),step=m.r/7;
  const shift=(a,angle,d)=>[a[0]+Math.sin(angle)*d,a[1]+Math.cos(angle)*d];
  const back=shift(q.start,u.yaw+side*.04,-step);
  const push=shift(back,f+side*.1,2*step);
  const turn=shift(shift(b,f,3*step),g,-step);
  if(follow(P,m,limited(hull),damage,u,[back,push,turn,q.goal])){
   q.path=[back,push,turn];return accept()
  }
  return null
 }
 const setup=steering[q.trial],leg=setup[q.n]||release[q.n-setup.length];
 if(leg){
  q.n++;
  if(stroke(P,m,hull,damage,q,leg[0]*q.side,leg[1]))return null
 }else if(sweep(P,m,limited(hull),damage,q.path.at(-1),q.goal,q.yaw)!==undefined)return accept();
 if(++q.trial===steering.length)return fail();
 q.n=0;q.path=[];q.yaw=u.yaw;return null
}

// A firing pause can leave a stale string of temporary avoidance turns
// in front of a now-clear straight. Recheck only on an automatic restart.
export function rejoin(P,nav,u,all,m,hull,damage,end,h,equipment){
 const points=u.path,start=[u.x,u.z];
 if(h.corner&&points.includes(h.corner))return;
 let walked=0,p=start,at=-1;
 for(let j=0;j<Math.min(6,points.length);j++){
  const q=points[j];
  walked+=Math.hypot(q[0]-p[0],q[1]-p[1]);
  if(walked>m.length*3.5)break;
  const len=Math.hypot(q[0]-u.x,q[1]-u.z);
  if(j>0&&len>=m.length&&len<walked*.94&&P.segment(...start,...q,m.r))at=j;
  if(q===end)break;
  p=q
 }
 if(at<0||!nav.local(all))return;
 const goal=points[at],x=goal[0]-u.x,z=goal[1]-u.z;
 for(const v of all){
  if(!v||v===u||v.t!==u.t||v.k===2||v.out||v.hidden||v.dead)continue;
  const a=v.x-u.x,b=v.z-u.z,t=Math.min(1,(x*a+z*b)/(x*x+z*z));
  const o=equipment[v.k];
  if(t>0&&Math.hypot(a-t*x,b-t*z)<Math.hypot(o.r,o.length*.5)+m.r+1)return
 }
 if(sweep(P,m,limited(hull),damage,start,goal,u.yaw)===undefined)return;
 points.splice(0,at);h.corner=goal;h.clearBy=h.go;return true
}
