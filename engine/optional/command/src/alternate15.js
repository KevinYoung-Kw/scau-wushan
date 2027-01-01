// SPDX-License-Identifier: MIT
// Read only the player's public view. This proposes a waypoint for the
// normal order editor. No client path is ever sent to the simulation.
export function roadAhead(s,unit){
 if(!unit||unit.k===2||unit.out||unit.dead||unit.hidden||unit.pending||unit.paused15||
    unit.engage>=0||!unit.path?.length||!['move','push'].includes(unit.mode))return;
 let x=unit.x,z=unit.z,left=17;
 for(const [nx,nz] of unit.path){
  const vx=nx-x,vz=nz-z,d=Math.hypot(vx,vz);
  if(d<.05)continue;
  const dx=vx/d,dz=vz/d;
  for(const v of s.u){
   if(!v||v.t!==unit.t||v.i===unit.i||v.hidden||v.dead||v.out||v.k===2||!(v.v<.75))continue;
   const a=v.x-x,b=v.z-z,k=Math.max(0,Math.min(left,d,a*dx+b*dz));
   if((a-k*dx)**2+(b-k*dz)**2<4.75**2&&(v.x-unit.x)**2+(v.z-unit.z)**2<20**2)return v
  }
  left-=d;if(left<=0)break;
  x=nx;z=nz
 }
}

// A single local search on request. Reserve room for stationary friendly
// vehicles, keep all current terrain and fieldwork limits, and decline
// campus-wide excursions for a short queue.
export function alternate15(P,s,u,eq,requested){
 const lead=roadAhead(s,u);
 if(!lead)return {why:'前路车队已变化，原令保留。'};
 const extent=P.bounds,m=eq[u.k],goal=requested?[requested.x,requested.z]:u.path.at(-1);
 const origin=[u.x,u.z],distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const gap=distance(origin,goal);
 if(!extent||!P.route||gap<9||gap>84)return {why:'请在附近路口先设一站，再试算短程绕行。'};
 const [x0,z0,x1,z1]=extent,w=x1-x0+1,blocked=new Set();
 for(const v of s.u){
  if(!v||v.t!==u.t||v.i===u.i||v.hidden||v.dead||v.out||v.k===2||!(v.v<.75))continue;
  const e=eq[v.k],d=Math.hypot(v.x-u.x,v.z-u.z);
  if(d>112||d<1)continue;
  const r=Math.min(d-.8,Math.hypot(e.r,e.length*.5)+m.r+.75);
  for(let z=Math.max(z0,Math.ceil(v.z-r));z<=Math.min(z1,v.z+r);z++){
   const l=Math.sqrt(Math.max(0,r*r-(z-v.z)**2));
   for(let x=Math.max(x0,Math.ceil(v.x-l));x<=Math.min(x1,v.x+l);x++)blocked.add(x-x0+(z-z0)*w)
  }
 }
 const path=P.route(...origin,...goal,m.r,{blocked,localBudget:4200,localOnly:true});
 const none={why:'未找到短程绕行路线，原令保留。可手动设站。'};
 if(!path?.length||distance(path.at(-1),goal)>.8)return none;
 let total=0,best=0,via,prev=origin;
 for(const p of path){
  const d=distance(prev,p);
  total+=d;
  if(total>Math.min(140,gap*1.85+15)||!P.segment(...prev,...p,m.r))return none;
  // Prefer the first real turn off the current line. Avoid a new stop
  // beside the blocking crew, at the very end or on a minor curb.
  const span=Math.abs((goal[0]-origin[0])*(p[1]-origin[1])-(goal[1]-origin[1])*(p[0]-origin[0]))/gap;
  const score=span-.26*total;
  if(score>best&&span>5&&total>=7&&distance(p,goal)>=7&&Math.hypot(p[0]-lead.x,p[1]-lead.z)>=11){
   best=score;via=p
  }
  prev=p
 }
 if(!via||!P.clear(...via,m.r)||!P.clear(...goal,m.r))return none;
 return {via,total,goal,lead:lead.i}
}
