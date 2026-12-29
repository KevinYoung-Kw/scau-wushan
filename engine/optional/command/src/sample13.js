import {dist,diff} from './sim.js';
// Keep one continuous render cursor through uneven worker replies. Slew
// toward their phase, but never rewind on a speed change or extrapolate past
// a known pose. Passing from=to snaps on pause, map view and hard cuts.
export function presentationClock(){
 let shown,at;
 return (from,to,now,arrival,rate)=>{
  if(!(to>from)){shown=to;at=now;return 1}
  const speed=rate*.001,target=from+Math.max(0,now-arrival)*speed;
  if(shown==null||shown>to)shown=Math.min(to,target);
  else{
   const step=Math.max(0,now-at)*speed,next=shown+step;
   const correction=Math.max(-step*.15,Math.min(step*.15,(target-next)*.08));
   shown=Math.min(to,Math.max(from,shown,next+correction))
  }
  at=now;
  return (shown-from)/(to-from)
 }
}
// Render only actors visible in the newer frame. Never interpolate a casualty,
// a concealed contact, a respawn or a major discontinuity between snapshots.
export function sampleView(previous,state,t){
    if(!previous||t>=1||state.time<=previous.time)return state;
    const u=state.u.map((b,i)=>{
     const a=previous.u[i];
     if(!a||!b||a.i!==b.i||a.t!==b.t||a.k!==b.k||a.out||b.out||
        a.dead||b.dead||a.hidden||b.hidden||dist(a,b)>3.2)return b;
     return {...b,priorFoot:a.foot,footTime:t,x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,yaw:a.yaw+diff(b.yaw,a.yaw)*t,gun:a.gun+diff(b.gun,a.gun)*t}
    });
    const air=state.air?.map((b,i)=>{
     const a=previous.air?.[i];
     if(!a||a.i!==b.i||a.t!==b.t||a.k!==b.k||a.mode==='down'||b.mode==='down'||dist(a,b)>38)return b;
     return {...b,x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t,yaw:a.yaw+diff(b.yaw,a.yaw)*t,bank:a.bank+(b.bank-a.bank)*t}
    });
    const sky=state.sky?.map(b=>{
     const a=previous.sky?.find(a=>a.i===b.i);
     return !a||a.t!==b.t||a.k!==b.k||dist(a,b)>38?b:{...b,x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t,yaw:a.yaw+diff(b.yaw,a.yaw)*t,bank:a.bank+(b.bank-a.bank)*t}
    });
    return {...state,u,air,sky,time:previous.time+(state.time-previous.time)*t}
}
