// SPDX-License-Identifier: MIT
// Presentation history. Feed this the seat-filtered view before interpolation.
// Its data travels with local UI saves and review frames, never the simulation
// or wire protocol. Old frames share immutable rows until a new event arrives.
import {boundsFor} from './battlefield.js';
import {seenBy} from './visibility.js';

export const MARK_LIMIT=96,TRACK_LIMIT=48;
const valid=Number.isFinite;
const validTeam=t=>t===0||t===1;
const groundKinds=['strike','salvo','chip'];
// Local lineage is metadata only. It cannot affect a simulation seed, an
// effect or the network. A restored checkpoint keeps the same value.
let sequence=0;
const newRun=()=>globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+(++sequence));
const onMap=(x,z,b)=>valid(x)&&valid(z)&&x>=b[0]&&x<=b[2]&&z>=b[1]&&z<=b[3];
export function fieldBounds(P,rules){
  if(!rules)return P.bounds||[-Infinity,-Infinity,Infinity,Infinity];
  const [l,b,r,t]=boundsFor(rules),p=P.bounds;
  return p?[Math.max(l,p[0]),Math.max(b,p[1]),Math.min(r,p[2]),Math.min(t,p[3])]:[l,b,r,t];
}
function board(s){
  const r=s.rules;
  return [r?.field,r?.mode,r?.operation,r?.size].join('/');
}
function projected(s){
  return !('sight' in s)&&!('wreckId' in s)&&Array.isArray(s.commandLog)&&!s.commandLog.some(Array.isArray);
}
export function viewTraces(s,team){
  const m=s.traces15;
  return m&&validTeam(team)&&m.team===team&&m.board===board(s)&&!('sight' in s)?m:null;
}
// Public salvo endpoints are on the terrain. Unobstructed exercise drops use
// the exact +.72 m token offset in airSupport. Never project a clipped flight,
// aircraft burst, actor, fort, upper floor or wall down onto a street.
export function groundContact(P,b,point,lift=0){
  if(!point||!valid(point[1])||!onMap(point[0],point[2],b))return false;
  const dy=point[1]-P.height(point[0],point[2]);
  return Math.abs(dy)<.035||lift>0&&Math.abs(dy-lift)<.035;
}
export function visibleShot(s,team,h,lab=false){
  if(!h||h.hidden||!validTeam(team)||h.audience!=null&&!(h.audience&(1<<team)))return false;
  const known=i=>{
    const u=s.u?.[i];
    if(!u||u.i!==i||u.hidden||u.out||!valid(u.x)||!valid(u.z))return false;
    if(lab)return i===1||i===5;
    return validTeam(u.t)&&(u.t===team||seenBy(s,team,i));
  };
  return h.from===-1?h.to===-1&&!!h.blast:known(h.from)&&(h.to===-1||known(h.to));
}
function scarOrder(a,b){return a.at-b.at||a.n-b.n}
function groundMarks(P,s,team,b,old){
  let marks=old;
  function append(h,kind,at,point){
    if(!Number.isSafeInteger(h.n)||h.n<0||!valid(at)||at<0||at>s.time+1e-6||
       marks.some(m=>m.n===h.n&&m.at===at)||!groundContact(P,b,point,kind==='strike'?.72:0))return;
    if(marks===old)marks=old.slice();
    marks.push({n:h.n,kind,at,first:s.time,x:point[0],z:point[2]});
  }
  for(const h of s.fx||[]){
    if(!h.done||h.wall||h.fort!=null||h.aa||!(h.duration>0)||!visibleShot(s,team,h))continue;
    if(h.from===-1&&!h.blocked)append(h,'salvo',h.t+h.duration,h.b);
    else if(h.from>=0&&h.to===-1&&h.blocked&&h.normal?.[1]>.84)
      append(h,'chip',h.t+h.duration,h.b);
  }
  for(const h of s.raids||[]){
    if(!h.done||h.hidden||!validTeam(h.t)||h.blocked||h.stop||h.fort!=null)continue;
    append(h,'strike',h.until,h.end);
  }
  if(marks!==old){
    marks.sort(scarOrder);
    if(marks.length>MARK_LIMIT)marks.splice(0,marks.length-MARK_LIMIT);
  }
  return marks;
}
// A wheel wake belongs only to an uninterrupted run of published poses.
// Sampling in tenths of a simulation second keeps pauses, map view and slow
// displays from changing the amount of dust. Ignore turns through fog.
function wheelTracks(s,team,b,previous){
  const tracks=[],now=s.time;
  let i=0;
  for(const u of s.u||[]){
    if(tracks.length>=TRACK_LIMIT)break;
    if(!u||u.hidden||u.out||u.dead||!validTeam(u.t)||u.t!==team&&!seenBy(s,team,u.i)||
       u.k!==0&&u.k!==1&&u.k!==3||!valid(u.yaw)||!valid(u.v)||!onMap(u.x,u.z,b))continue;
    while(previous[i]?.i<u.i)i++;
    const a=previous[i],dt=now-a?.at;
    const moving=Math.abs(u.v)>1.2;
    const link=a&&a.i===u.i&&a.k===u.k&&a.t===u.t&&dt>=0&&dt<.41&&
      (a.x-u.x)**2+(a.z-u.z)**2<49;
    if(!moving&&(!link||!a.trail.length||now-a.trail.at(-1)[0]>=1))continue;
    if(link&&dt===0){tracks.push(a);continue}
    let trail=link?a.trail:[];
    if(moving&&link){
      const yaw=Math.atan2(Math.sin(u.yaw-a.yaw),Math.cos(u.yaw-a.yaw));
      for(let k=Math.floor(a.at*10+1e-6)+1;k<=now*10+1e-6;k++){
        if(trail===a.trail)trail=trail.slice();
        const t=Math.min(1,(k*.1-a.at)/dt);
        trail.push([k*.1,a.x+(u.x-a.x)*t,a.z+(u.z-a.z)*t,a.yaw+yaw*t,a.v+(u.v-a.v)*t]);
      }
      if(trail.length>10)trail=trail.slice(-10);
    }
    tracks.push({i:u.i,k:u.k,t:u.t,x:u.x,z:u.z,yaw:u.yaw,v:u.v,at:now,trail});
  }
  return tracks;
}
export function captureTraces(P,s,team,previous=null){
  if(!validTeam(team)||!s||!projected(s)||!valid(s.time)||s.time<0)return null;
  const key=board(s),b=fieldBounds(P,s.rules);
  const prior=previous?.team===team&&previous.board===key&&previous.time<=s.time&&
    Array.isArray(previous.marks)&&previous.marks.length<=MARK_LIMIT&&
    Array.isArray(previous.tracks)&&previous.tracks.length<=TRACK_LIMIT?previous:null;
  const marks=groundMarks(P,s,team,b,prior?.marks||[]);
  const tracks=wheelTracks(s,team,b,prior?.tracks||[]);
  return {team,board:key,run:prior?.run||newRun(),time:s.time,marks,tracks};
}
// The final frame is the caller's active game, not necessarily the frame
// nearest the cursor. A different game on the same map cannot contribute
// records. An old event can be first disclosed much later than it happened.
// For a seek between bookmarks, rebuild wheel wakes from the new view only:
// even interpolating a later, visible enemy's path could reveal an unseen turn.
export function tracesAt(team,time,frames){
  const active=frames?.at(-1);
  if(!validTeam(team)||!valid(time)||time<0||active?.team!==team||
    typeof active.run!=='string'||!active.run||!valid(active.time))return null;
  const {board,run}=active,known=new Map();
  let tracks=[];
  for(const f of frames){
    if(!f||f.team!==team||f.board!==board||f.run!==run||!valid(f.time)||
      !Array.isArray(f.marks)||f.marks.length>MARK_LIMIT)continue;
    if(f.time===time&&Array.isArray(f.tracks))tracks=f.tracks.slice(0,TRACK_LIMIT).filter(t=>t.t===team);
    for(const m of f.marks){
      const first=m?.first??f.time;
      if(!m||!valid(first)||first>f.time||first>time||!valid(m.at)||m.at>time||m.at>first+1e-6||
          !valid(m.x)||!valid(m.z)||!groundKinds.includes(m.kind)||!Number.isSafeInteger(m.n)||m.n<0)continue;
      if(!known.has(m.n))known.set(m.n,m);
    }
  }
  const marks=[...known.values()].sort(scarOrder).slice(-MARK_LIMIT);
  return {team,board,run,time,marks,tracks};
}
export function visibleMark(m,time,b){
  return m&&groundKinds.includes(m.kind)&&Number.isSafeInteger(m.n)&&m.n>=0&&
    valid(m.at)&&m.at>=0&&m.at<=time&&onMap(m.x,m.z,b);
}
