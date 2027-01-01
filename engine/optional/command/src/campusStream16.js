// SPDX-License-Identifier: MIT
// Cache only *finished*, detached site models. The host still chooses the
// nearest model, validates each asset and swaps its entire set of masks.
// A pending or cancelled parse never becomes a cache entry.
const MiB=1024*1024;
// A site can replace depressed ground as well as buildings. On a camera
// cut, break ties at zero distance in favour of the largest such repair
// within the native 23 m landing range. No new requests or expanded radii.
const landings=new WeakMap();
function landing(land){
 const v=landings.get(land);
 if(v&&!v.signal.aborted&&v.atlas===land.atlas&&v.contacts===land.contacts&&v.host===land.models)return v
}
function landingSite(land,host){
 if(host.pending)return;
 const target=landing(land);
 if(!target||host!==target.host)return;
 const {x,z}=target,now=performance.now();
 let best,weight=0,first;
 for(let i=0;i<host.slots.length;i++){
  const slot=host.slots[i];
  if(slot.visible||slot.retry>now||slot.distance!==0)continue;
  first??=i;
  const {bounds,source}=slot.record||{};
  if(!bounds||x<bounds[0]||z<bounds[1]||x>bounds[2]||z>bounds[3]||!Array.isArray(source?.render))continue;
  if(!target.near){
   const near=target.near=new Set();
   for(const r of target.atlas.pages){
    if(!r[0]&&x>=r[4]-23&&x<=r[7]+23&&z>=r[6]-23&&z<=r[9]+23)near.add(r[11])
   }
  }
  let n=0;
  for(const row of source.render)if(row.lower?.length&&target.near.has(row.page))n+=row.lower.length;
  if(n>weight){best=i;weight=n}
 }
 if(best!==first)return best
}

// The host can preload without waiting for a paint under a loading screen.
// In a running battle that bypass would let several camera cuts keep every
// subsequent site unbudgeted. End only the cover, never the asset request.
export function cameraArrival(land){
 let cover;
 function release(){
  cover?.abort();
  cover=undefined
 }
 function prepare(at){
  release();
  cover=new AbortController();
  if(Array.isArray(land.atlas?.pages))landings.set(land,{x:at[0],z:at[2],
   atlas:land.atlas,contacts:land.contacts,host:land.models,signal:cover.signal});
  land.prepareArrival(at,cover.signal)?.catch(()=>{})
 }
 return {prepare,release}
}

// Several scheduler.yield() continuations can run before the next paint.
// Keep the native per-slice clock and share up to two slices per frame
// across page decoding and site preparation. Drop the second slice when
// the frame is already busy. A paused flight between two live views can
// use extra slices, but unrelated or hidden loading screens drain normally.
function frameBudget(land,clock,stats){
 const {jobs,sites}=land;
 if(typeof jobs?.pause!=='function'||!(jobs.ms>0)||!sites)return;
 const original=jobs.pause,own=Object.hasOwn(jobs,'pause');
 let last=-Infinity,slices=0,resume,timer,closed=false;
 function unblock(){
  if(!resume)return;
  clearTimeout(timer);
  const done=resume;resume=undefined;done()
 }
 function frame(){
  last=clock();slices=0;unblock()
 }
 function pause(){
  const age=clock()-last;
  if(closed||age>100||resume)return original.call(this);
  if(sites.draining){
   if(sites.draining!==1||!landing(land)||++slices<7)return original.call(this)
  }else if(++slices<2&&age<11)return original.call(this);
  stats.waits++;
  return new Promise(done=>{resume=done;timer=setTimeout(unblock,36)})
 }
 jobs.pause=pause;
 return {frame,dispose(){
  closed=true;
  if(jobs.pause===pause){if(own)jobs.pause=original;else delete jobs.pause}
  unblock()
 }}
}

function storage(root){
 const seen=new Set();
 let bytes=0;
 function count(array){
  const data=array?.buffer;
  if(!data||seen.has(data))return;
  seen.add(data);bytes+=data.byteLength
 }
 function paint(material){
  if(!material||seen.has(material))return;
  seen.add(material);
  for(const value of Object.values(material)){
   if(!value?.isTexture||!value.image||seen.has(value.image))continue;
   seen.add(value.image);
   const {width,height,data}=value.image;
   bytes+=data?.byteLength||Math.ceil((width||0)*(height||0)*16/3)
  }
 }
 root.traverse(o=>{
  const g=o.geometry;
  if(!g)return;
  if(!seen.has(g)){
   seen.add(g);count(g.index?.array);
   for(const attr of Object.values(g.attributes))count(attr.array)
  }
  count(o.instanceMatrix?.array);count(o.instanceColor?.array);
  if(Array.isArray(o.material))o.material.forEach(paint);else paint(o.material)
 });
 return bytes
}

export function campusStream(land,{small=false,clock=()=>performance.now()}={}){
 const host=land?.models;
 if(typeof host?.show!=='function'||typeof host.issue!=='function'||
    !Array.isArray(host.slots)||!Number.isFinite(host.enter)||!host.source)return;
 const {show,issue}=host,ownsShow=Object.hasOwn(host,'show'),ownsIssue=Object.hasOwn(host,'issue');
 const saved=new Map(),weights=new WeakMap();
 const stats={hits:0,stores:0,bytes:0,peakBytes:0,released:0,waits:0,limit:(small?16:64)*MiB};
 const budget=frameBudget(land,clock,stats);
 let disposed=false;
 function take(slot){
  const item=saved.get(slot);
  saved.delete(slot);stats.bytes-=item.bytes;
  return item
 }
 function release(slot){
  const {model}=take(slot);
  // Return the detached group to the host's ordinary disposal path.
  // A cache entry never owns the slot's current shell or terrain masks.
  show.call(host,{...slot,visible:model,shell:undefined,masks:new Set()});
  stats.released++
 }
 function swap(slot,model){
  const old=slot.visible;
  if(saved.has(slot))release(slot);
  if(disposed||model||!old?.root||!slot.verified||!slot.record?.sha256)
   return show.call(this,slot,model);
  let bytes=weights.get(old.root);
  if(bytes==null){
   bytes=Math.max(slot.record.bytes||0,storage(old.root));
   weights.set(old.root,bytes)
  }
  if(!(bytes>0&&bytes<=stats.limit))return show.call(this,slot);
  while(saved.size>=10||stats.bytes+bytes>stats.limit)release(saved.keys().next().value);
  old.root.removeFromParent();slot.visible=undefined;
  saved.set(slot,{model:old,bytes,expires:clock()+18000,record:slot.record,
   hash:slot.record.sha256,source:host.source,atlas:land.atlas,geometry:land.atlas?.geometry?.sha256,contacts:land.contacts});
  stats.stores++;stats.bytes+=bytes;stats.peakBytes=Math.max(stats.peakBytes,stats.bytes);
  return show.call(this,slot)
 }
 function request(){
  if(saved.size){
   const now=clock();
   for(const [slot,item] of saved){
    if(now>=item.expires||land.models!==host||host.source!==item.source||land.atlas!==item.atlas||land.contacts!==item.contacts||
       land.atlas?.geometry?.sha256!==item.geometry||slot.record!==item.record||slot.record.sha256!==item.hash){
     release(slot);continue
    }
    if(slot.distance>host.enter||slot.visible||slot.retry>now)continue;
    show.call(this,slot,take(slot).model);
    stats.hits++
   }
  }
  const first=landingSite(land,host);
  if(!first)return issue.call(this);
  // The native choice is synchronous. Keep all distances and pending
  // work intact, restoring the order even if the reader throws.
  const slots=host.slots,head=slots[0];
  slots[0]=slots[first];slots[first]=head;
  try{return issue.call(this)}finally{slots[first]=slots[0];slots[0]=head}
 }
 host.show=swap;host.issue=request;
 return {stats,frame:budget?.frame,dispose(){
  if(disposed)return;
  disposed=true;budget?.dispose();
  if(host.show===swap){if(ownsShow)host.show=show;else delete host.show}
  if(host.issue===request){if(ownsIssue)host.issue=issue;else delete host.issue}
  for(const slot of saved.keys())release(slot)
 }}
}
