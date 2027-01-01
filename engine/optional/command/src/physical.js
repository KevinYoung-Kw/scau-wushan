// SPDX-License-Identifier: MIT
import {routeFiles} from './terrainRevision.js';
import {armourGrid} from './timber.js';
import {rayField16} from './rayField16.js';
import {unpackContact} from './contactData.js';
// Collision queries on the original Wushan campus contact data.
// X east, Y up, Z south. Distances and radii in metres.
import {campusRoutes} from './campusRoute.js';
export function physics(bytes,pathBytes,{original=false}={}){
 const data=unpackContact(bytes);
 const {version,w,h,n,x0,z0,x1,z1,bounds,H,cost,track}=data;
 const foot=data.foot;
 const files=routeFiles(bytes,pathBytes);
 const armour=original||files.matched===false?track:armourGrid(data);
 const base=version===2?campusRoutes(data,files.paths):null;
 const heavy=armour===track?base:campusRoutes({...data,track:armour});
 // Prepare the two modified profiles at campus load, before an armoured
 // reinforcement can request its first route mid-frame.
 if(heavy!==base){heavy(140);heavy(165)}
 const profile=base?r=>(r===140||r===165?heavy:base)(r):null;
 const index=(x,z)=>x>=x0&&x<=x1&&z>=z0&&z<=z1?Math.round(x)-x0+(Math.round(z)-z0)*w:-1;
 const pos=i=>[i%w+x0,(i/w|0)+z0];
 const clamp=(t,lo,hi)=>Math.max(lo,Math.min(hi,t));
 function height(x,z){
  let a=clamp(x-x0,0,w-1),b=clamp(z-z0,0,h-1),i=Math.min(w-2,a|0),j=Math.min(h-2,b|0);
  const k=i+j*w,y=H[k],u=a-i,v=b-j;
  return (y+(H[k+1]-y)*u+(H[k+w]-y)*v+Math.max(0,u+v-1)*(y+H[k+w+1]-H[k+1]-H[k+w]))*.01;
 }
 const clearance=r=>r<=.55?foot:r===1.4||r===1.65?armour:track;
 function clear(x,z,r=.4){
  return r>0&&clearance(r)[index(x,z)]>=Math.ceil(r*100);
 }
 const dx=[1,0,-1,0,1,1,-1,-1],dz=[0,1,0,-1,1,-1,1,-1];
 const dirs=dx.map((x,j)=>x+dz[j]*w);
 // Store a predecessor direction, rather than a full index, for each cell.
 // Clear only the cells touched by the preceding query.
 const parent=new Uint8Array(n),score=new Int32Array(n),heap=[],dirty=[];
 const key=2**Math.ceil(Math.log2(n));
 function push(k,v){
  let item=v*key+k,i=heap.length;
  while(i){let p=(i-1)>>1;if(heap[p]<=item)break;heap[i]=heap[p];i=p}heap[i]=item;
 }
 function pop(){
  const id=heap[0]%key,tail=heap.pop();
  if(heap.length){
   let i=0;
   while(i*2+1<heap.length){let j=2*i+1;if(j+1<heap.length&&heap[j+1]<heap[j])j++;
    if(heap[j]>=tail)break;heap[i]=heap[j];i=j}
   heap[i]=tail;
  }
  return id;
 }
 // Supercover traversal for shortened segments. Avoid clipping corners or cutting
 // a bend across the verge when the searched path stays on the carriageway.
 function leg(a,b,g,r,preferRoad,heat,blocked){
  return traverse(a[0],a[1],b[0],b[1],g,r,index(...a),index(...b),preferRoad,heat,blocked);
 }
 function traverse(ax,az,bx,bz,g,r,i,end,preferRoad,heat,blocked){
  const sx=bx-ax,sz=bz-az,u=Math.sign(sx),v=Math.sign(sz),row=v*w;
  const slope=g===foot?75:38;
  let x=Math.round(ax),z=Math.round(az);
  const tX=sx?1/Math.abs(sx):Infinity,tZ=sz?1/Math.abs(sz):Infinity;
  let fx=sx?(x+.5*u-ax)/sx:Infinity,fz=sz?(z+.5*v-az)/sz:Infinity;
  for(let rem=w+h+1;rem>0;rem--){
   if(blocked?.has(i)||!(g[i]>=r)||preferRoad&&(cost[i]&63)>22)return false;
   if(i===end)return true;
   if(heat&&heat(x,z)>12&&Math.hypot(x-bx,z-bz)>4&&Math.hypot(x-ax,z-az)>3)return false;
   const prior=i,corner=Math.abs(fx-fz)<1e-8;
   if(corner){
    if(blocked?.has(i+u)||blocked?.has(i+row)||g[i+u]<r||g[i+row]<r)return false;
    x+=u;z+=v;i+=u+row;fx+=tX;fz+=tZ;
   }else if(fx<fz){x+=u;i+=u;fx+=tX}else{z+=v;i+=row;fz+=tZ}
   if(x<x0||x>x1||z<z0||z>z1)return false;
   if(Math.abs(H[i]-H[prior])>slope*(corner&&Math.abs(i-prior)>1?1.41:1))return false;
  }
  return false;
 }
 // Components are computed once per chassis size, on demand for placement.
 // They are independent of congestion and do not consume a route search.
 const components=new Map();
 function connected(x,z,tx,tz,radius=.4){
  const from=index(x,z),to=index(tx,tz),g=clearance(radius),r=Math.ceil(radius*100);
  if(!(r>0&&g[from]>=r&&g[to]>=r))return false;
  const plan=profile?.(r);
  if(plan)return plan.connected(from,to);
  let labels=components.get(r);
  if(!labels){
   if(components.size>5)components.clear();
   labels=new Int32Array(n);components.set(r,labels);
   const q=new Int32Array(n);
   for(let seed=0;seed<n;seed++){
    if(labels[seed]||g[seed]<r)continue;
    let start=0,end=1;q[0]=seed;labels[seed]=seed+1;
    while(start<end){
     const i=q[start++],ix=i%w;
     for(let j=0;j<8;j++){
      const k=i+dirs[j];
      if(ix+dx[j]<0||ix+dx[j]>=w||!(g[k]>=r)||labels[k])continue;
      if(j>=4&&(g[i+dx[j]]<r||g[i+dz[j]*w]<r))continue;
      if(Math.abs(H[k]-H[i])>(g!==foot?38:75)*(j<4?1:1.41))continue;
      labels[k]=seed+1;q[end++]=k;
     }
    }
   }
  }
  return labels[from]===labels[to];
 }
 function segment(x,z,tx,tz,radius=.4){
  // Most single-person steps stay in the same metre cell. Validate both
  // unrounded endpoints before skipping the traversal at the map boundary.
  const g=clearance(radius),r=Math.ceil(radius*100),start=index(x,z),end=index(tx,tz);
  if(!(radius>0&&g[start]>=r&&g[end]>=r))return false;
  return start===end||traverse(x,z,tx,tz,g,r,start,end,false);
 }

 function resetSearch(){
  heap.length=0;
  for(let i=0;i<dirty.length;i++)score[dirty[i]]=0;
  dirty.length=0;
 }
 // Optional multi-tick local searches share the normal A* costs, heap
 // ordering and path simplifier. Keep *only* the touched cells, including
 // closed ones. Another room or unit can use the scratch grid between any
 // two slices. The saved cursor contains no callbacks or global offsets.
 function suspendSearch(cursor,remaining){
  const count=dirty.length;
  let entries=cursor.entries;
  if(!entries||entries.length<3*count)entries=new Int32Array(3*Math.ceil(count/4096)*4096);
  for(let j=0;j<count;j++){
   const i=dirty[j];entries[3*j]=i;entries[3*j+1]=score[i];entries[3*j+2]=parent[i]
  }
  Object.assign(cursor,{entries,count,open:heap.slice(),remaining,pending:true})
 }
 function resumeSearch({entries,count,open}){
  for(let j=0;j<count;j++){
   const i=entries[3*j];dirty[j]=i;score[i]=entries[3*j+1];parent[i]=entries[3*j+2]
  }
  for(let j=0;j<open.length;j++)heap[j]=open[j]
 }
 // A newly placed obstacle can seal the destination's only exit while
 // the static portal graph still reports a long route. Flood backwards
 // through the same symmetric edges as A*. Reject only a fully explored
 // pocket. Hitting the probe budget always falls through to normal routing.
 function sealed(start,end,g,r,blocked){
  const rise=g===foot?75:38;
  dirty.push(end);score[end]=1;
  for(let head=0;head<dirty.length;head++){
   const i=dirty[head],ix=i%w;
   for(let j=0;j<8;j++){
    const k=i+dirs[j];
    if(score[k]||ix+dx[j]<0||ix+dx[j]>=w||!(g[k]>=r)||blocked.has(k))continue;
    if(j>=4&&(g[i+dx[j]]<r||g[i+dz[j]*w]<r||blocked.has(i+dx[j])||blocked.has(i+dz[j]*w)))continue;
    if(Math.abs(H[k]-H[i])>rise*(j<4?1:1.41))continue;
    if(k===start||dirty.length===1024)return false;
    dirty.push(k);score[k]=1;
   }
  }
  return true;
 }
 function route(x,z,tx,tz,radius=.4,opts,forceGraph=false,extra=0){
  const start=index(x,z),end=index(tx,tz),g=clearance(radius),r=Math.ceil(radius*100);
  const blocked=opts?.blocked,cursor=opts?.localOnly&&opts.cursor16;
  if(cursor){
   cursor.pending=false;
   if(cursor.entries&&(cursor.start!==start||cursor.end!==end||cursor.radius!==radius))return null
  }
  if(blocked?.has(end)||!(r>0&&g[start]>=r&&g[end]>=r))return null;
  let vehicle=g!==foot;
  if(start===end)return [[tx,tz]];
  const plan=profile?.(r);
  if(plan&&!plan.connected(start,end))return null;
  const guided=plan&&!cursor&&(forceGraph||opts?.closedPassage||Math.hypot(tx-x,tz-z)>84);
  resetSearch();
  if(guided&&blocked&&!extra&&!opts?.localBudget){
   if(sealed(start,end,g,r,blocked))return null;
   resetSearch();
  }
  const guide=guided?plan.corridor(start,end,opts?.heat,extra,opts?.closedPassage?blocked:null):null;
  if(guided&&!guide)return null;
  // The normal fieldwork mask is a plain Set, fixed for this search.
  // Stamp it in the score grid, reusing the touched-cell reset. Leave
  // custom membership/iteration and exits from blocked starts untouched.
  const fixed=guide&&blocked&&Object.getPrototypeOf(blocked)===Set.prototype&&
   !Object.hasOwn(blocked,'has')&&!Object.hasOwn(blocked,Symbol.iterator)&&!Object.hasOwn(blocked,'size')&&
   blocked.size<=Math.min(65536,guide.length*256)&&!blocked.has(start);
  const barrier=-2147483648,lookup=fixed?null:blocked;
  if(fixed)for(const k of blocked)if(Number.isInteger(k)&&k>=0&&k<n){
   score[k]=barrier;dirty.push(k)
  }
  if(cursor?.entries)resumeSearch(cursor);
  else{
   dirty.push(start);score[start]=1;push(start,1);
   if(cursor)Object.assign(cursor,{start,end,radius})
  }
  const ex=end%w,ez=end/w|0;
  // A failed click in disconnected terrain should not flood the whole map.
  const limit=guide?guide.length*256+1:(opts?.localBudget||32000);
  const remaining=cursor?.remaining??limit;
  const slice=cursor?Math.min(3072,remaining):limit;
  let budget=slice;
  while(heap.length&&budget--){
   const i=pop(),c=score[i];
   if(c<0){if(guide)budget++;continue}
   if(i===end){
    const raw=[];
    for(let k=end;k!==start;k-=dirs[parent[k]&7])raw.push(pos(k));
    raw.reverse();
    const result=[],source=[x,z];
    for(let a=0;a<raw.length;){
     const from=result.at(-1)||source;
     let j=Math.min(a+42,raw.length-1);
     const onRoad=vehicle&&(cost[index(...from)]&63)<=22;
     for(;j>a;j--)if(leg(from,raw[j],g,r,onRoad,opts?.heat,blocked))break;
     if(!leg(from,raw[j],g,r,false,null,blocked)){
      // Starting at a noninteger coordinate can be too close to the next corner.
      if(a===0&&!result.length){result.push(pos(start));continue}
      return null;
     }
     result.push(raw[j]);a=j+1;
    }
    if(Math.abs(tx-Math.round(tx))+.000001<.5&&Math.abs(tz-Math.round(tz))+.000001<.5){
     const before=result.length===1?source:result[result.length-2];
     if(leg(before,[tx,tz],g,r,false,null,blocked))result[result.length-1]=[tx,tz];
     else result.push([tx,tz]);
    }
    return result;
   }
   score[i]=-c;
   const ix=i%w;
   for(let j=0;j<8;j++){
    const k=i+dirs[j];
    if(lookup?.has(k)||score[k]<0||ix+dx[j]<0||ix+dx[j]>=w||!(g[k]>=r))continue;
    if(j>=4){
     const side=i+dx[j],row=i+dz[j]*w;
     if(lookup?.has(side)||lookup?.has(row)||score[side]===barrier||score[row]===barrier||g[side]<r||g[row]<r)continue;
    }
    const region=guide?guide.region(k):0;
    if(guide&&!guide.rank[region])continue;
    const slope=Math.abs(H[k]-H[i]);
    if(slope>(vehicle?38:75)*(j<4?1:1.41))continue;
    const ground=cost[k]&63;
    const weight=9+Math.min(28,ground>>1)+(vehicle&&ground>22?48:0)+(g[k]<r+58?8:0);
    // Heat is stable during one synchronous order. The low three bits
    // hold direction, the upper five hold rounded heat (31 = unknown).
    // Only a positive score belongs to this search and has a parent.
    const memo=fixed&&score[k]>0?parent[k]>>3:31;
    const heat=memo<31?memo:opts?.heat?Math.round(Math.min(14,.64*opts.heat(k%w+x0,(k/w|0)+z0))):0;
    const next=c+(j<4?10:14)*(weight+heat)+slope*3;
    if(score[k]&&score[k]<=next)continue;
    if(!score[k])dirty.push(k);
    parent[k]=j|((heat>=0?heat:31)<<3);score[k]=next;
    // Intermediate portals guide the heuristic only. Every expansion
    // continues to use actual 1 m clearances, slopes, roads and heat.
    const a=Math.abs(k%w-(guide?guide.aimX[region]:ex));
    const b=Math.abs((k/w|0)-(guide?guide.aimZ[region]:ez));
    const bias=guide?266:opts?.heat?214:175;
    const tail=guide?guide.rank[region]*4500:0;
    push(k,next+tail+bias*Math.max(a,b)+Math.round(.415*bias)*Math.min(a,b));
   }
  }
  if(cursor){
   if(heap.length&&remaining>slice)suspendSearch(cursor,remaining-slice);
   return null
  }
  if(guide&&blocked&&!extra&&!opts?.localBudget){
   // A vehicle may need to back out around new fieldworks. Allow one
   // more ring on the existing short-route retry only if the first
   // search explored at most one tile's worth of cells (16 x 16).
   const boxed=vehicle&&guide.length<=16&&limit-budget<=256;
   return route(x,z,tx,tz,radius,opts,true,boxed?3:2);
  }
  // Nearby points can lie on opposite banks and need a long detour.
  // Re-enter once with the graph only if the local search ran out of cells.
  if(plan&&!guided&&budget<0&&!opts?.localOnly)return route(x,z,tx,tz,radius,opts,true);
  return null;
 }

 const {hit,airRise}=rayField16(data,height);
 // Clearance is stored in centimetres per unsigned byte (max 2.55 m).
 // A pedestrian's room must be read from the foot layer, regardless of the
 // radius. clear() intentionally chooses the vehicle grid above 55 cm.
 const walkRoom=(x,z)=>foot[index(x,z)]>=240;
 return files.attach({height,route,clear,walkRoom,hit,bounds,segment,connected,airRise,armour:armour!==track});
}
