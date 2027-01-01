// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const T=require('three');
const {campusStream,cameraArrival}=require('./campusStream16.js');
const {siteBounds,siteNormals}=require('./surfaceGeometry16.js');
const {splitSiteGlb}=require('./surfaceBinary16.cjs');
const {shadeSource}=require('./surfaceSites16.cjs');

function compareShade(){
 // Exercise the adapter on a self-contained radial kernel. Include partial
 // crowns, shared pixels, exact radius ties and trees outside the texture.
 function draw(b,n,x,z,width,trunk,species,level){
  const rr=1/(width*width),density=species===5?.49:species===4?.62:.78;
  const low=Math.max(0,Math.floor(x-width)),end=Math.min(n-1,Math.ceil(x+width));
  const north=Math.max(0,Math.floor(z-width)),south=Math.min(n-1,Math.ceil(z+width));
  for(let v=north;v<=south;v++)for(let u=low;u<=end;u++){
   const d=(u-x)*(u-x)+(v-z)*(v-z),q=1-d*rr;
   if(q<=0)continue;
   const p=4*(v*n+u),shade=q*q*density;
   if(shade*255>b[p]){
    b[p+2]=(species+1)*24;b[p+3]=level
   }
   b[p]+=Math.round((255-b[p])*shade);
   const weight=Math.max(0,1-d/(trunk*trunk));
   b[p+1]=Math.max(b[p+1],Math.round(255*weight*weight*weight))
  }
 }
 const source=draw.toString(),patch=shadeSource(source);
 assert(patch&&patch!==source);
 assert.equal(shadeSource(patch),undefined);
 assert.equal(shadeSource(source.replace('q=1-d*rr','q=d*rr')),undefined);
 assert.equal(shadeSource(source+source),undefined);
 const fast=require('node:vm').runInNewContext('('+patch+')');
 for(const n of [256,512]){
  const expected=new Uint8Array(n*n*4),actual=expected.slice();
  for(let i=0;i<160;i++){
   const x=i<8?[-20,-4,0,.5,7,7,n-1,n+4][i]:n*.5+Math.cos(i*17)*36;
   const z=i<8?9:n*.5+Math.sin(i*13)*27;
   const args=[n,x,z,i<8?8:1.25+i%17,i<8?3:1.1+i%4,i%6,1+i%255];
   draw(expected,...args);fast(actual,...args)
  }
  assert(expected.some(v=>v>0));
  assert.deepEqual(actual,expected)
 }
}

function compareViews(){
 const bytes=new ArrayBuffer(16*1024*1024),v=new DataView(bytes),start=540;
 const words=(at,n)=>v.setUint32(at,n,true);
 words(0,0x46546c67);words(4,2);words(8,bytes.byteLength);
 words(12,start-28);words(16,0x4e4f534a);
 words(start-8,bytes.byteLength-start);words(start-4,0x004e4942);
 const meta={asset:{version:'2.0'},buffers:[{byteLength:bytes.byteLength-start}],
  bufferViews:[{buffer:0,byteLength:4},{buffer:0,byteOffset:20,byteLength:4}]};
 function read(){
  const header=new Uint8Array(bytes,20,start-28);
  header.fill(32);header.set(new TextEncoder().encode(JSON.stringify(meta)));
  return splitSiteGlb(bytes)
 }
 words(start,17);words(start+20,41);
 const {parts}=read();
 assert.equal(parts.length,2);
 assert.deepEqual(parts.map(part=>new DataView(part).getUint32(0,true)),[17,41]);
 words(start,5);assert.equal(new DataView(parts[0]).getUint32(0,true),17);
 meta.extensionsUsed=['unknown'];assert.equal(read(),undefined);
 delete meta.extensionsUsed;
 meta.bufferViews[1].byteOffset=bytes.byteLength;assert.equal(read(),undefined);
 assert.equal(splitSiteGlb(new ArrayBuffer(24)),undefined)
}

function compareGeometry(){
 for(const packed of [false,true]){
  const source=new T.PlaneGeometry(97,58,90,64),p=source.attributes.position;
  for(let i=0;i<p.count;i++)p.setZ(i,Math.sin(i*.07)*.43);
  source.index.setX(17,source.index.getX(16));
  if(packed)source.setAttribute('normal',new T.Int16BufferAttribute(new Int16Array(p.count*3),3,true));
  const staged=source.clone();
  source.computeBoundingBox();source.computeBoundingSphere();source.computeVertexNormals();
  assert([...siteBounds(staged)].length>1);
  assert([...siteNormals(staged)].length>1);
  assert.deepEqual(source.boundingBox,staged.boundingBox);
  assert.deepEqual(source.boundingSphere,staged.boundingSphere);
  assert.deepEqual(source.attributes.normal.array,staged.attributes.normal.array);
  assert.deepEqual(source.attributes.position.array,staged.attributes.position.array);
  assert.deepEqual(source.index.array,staged.index.array);
  source.dispose();staged.dispose()
 }
}

// A camera cut can change only the next eligible site. Preserve retries,
// queue order and the original hooks on failure, a new map, or exit.
async function verifyLanding16(){
 const page=(lod,x,key)=>[lod,0,0,0,x,0,-5,x+5,0,5,0,key];
 const slot=(id,page,count)=>({record:{asset:id,bounds:[-9,-9,9,9],
  source:{render:[{page,lower:Array(count)}]}},distance:0,retry:0});
 const native=slot('native','floor',0),a=slot('edge','floor',1),b=slot('centre','floor',6),
  remote=slot('remote','other',80),lod=slot('lod','far',90);
 const slots=[native,a,b,remote,lod],order=slots.slice(),calls=[];
 let fail=false,clock=0,pauses=0;
 const jobs={ms:3,async pause(){pauses++}},sites={draining:0},atlas={pages:[page(0,-1,'floor'),page(0,60,'other'),page(1,0,'far')]};
 const host={slots,source:{},enter:78,show(){},issue(){
  assert.equal(this.slots.length,order.length);
  assert.deepEqual(new Set(this.slots),new Set(order));
  assert(this.slots.every(s=>s.distance>=0));
  if(fail)throw Error('reader failed');
  if(this.pending)return;
  let first;
  for(const s of this.slots)if(!s.visible&&s.retry<=performance.now()&&s.distance<=this.enter&&(!first||first.distance>s.distance))first=s;
  calls.push(first?.record.asset)
 }};
 const saved=[host.issue,host.show,jobs.pause];
 const land={models:host,atlas,jobs,sites,prepareArrival(){host.issue()}};
 const stream=campusStream(land,{clock:()=>clock}),cut=cameraArrival(land);
 function verify(label){assert.equal(calls.at(-1),label);assert.equal(host.slots,slots);assert.deepEqual(slots,order)}
 host.issue();verify('native');
 cut.prepare([0,0,0]);verify('centre');
 b.retry=Infinity;host.issue();verify('edge');
 b.retry=0;b.visible={};host.issue();verify('edge');
 b.visible=undefined;b.distance=1;host.issue();verify('edge');
 b.distance=0;host.pending={};const n=calls.length;host.issue();assert.equal(calls.length,n);delete host.pending;
 fail=true;assert.throws(()=>host.issue(),/reader failed/);verify('edge');fail=false;
 cut.prepare([61,0,0]);verify('native');
 cut.prepare([0,0,0]);verify('centre');land.contacts={};host.issue();verify('native');
 cut.prepare([0,0,0]);land.atlas={...atlas};host.issue();verify('native');
 cut.prepare([0,0,0]);verify('centre');
 sites.draining=1;stream.frame();
 for(let i=0;i<6;i++)await jobs.pause();
 assert.equal(pauses,6);
 const gate=jobs.pause();assert.equal(stream.stats.waits,1);stream.frame();await gate;
 cut.release();host.issue();verify('native');
 for(let i=0;i<10;i++)await jobs.pause();
 assert.equal(pauses,16);
 stream.dispose();assert.deepEqual([host.issue,host.show,jobs.pause],saved);
 assert.deepEqual(slots,order)
}

async function verifyCampusStream16(){
 await verifyLanding16();
 compareShade();
 compareGeometry();
 compareViews();
 const arrivals=[];
 const arrival=cameraArrival({prepareArrival(at,signal){
  arrivals.push({at,signal});
  if(at[0]===1)return Promise.reject(new Error('optional site unavailable'))
 }});
 arrival.prepare([1,2,3]);assert.equal(arrivals[0].signal.aborted,false);
 arrival.prepare([4,5,6]);assert.equal(arrivals[0].signal.aborted,true);
 assert.equal(arrivals[1].signal.aborted,false);
 assert.deepEqual(arrivals[1].at,[4,5,6]);
 arrival.release();arrival.release();assert.equal(arrivals[1].signal.aborted,true);
 assert.equal(campusStream({}),undefined);
 const scene=new T.Scene(),models=[],loads=[],released=[],events=[];
 let now=200,calls=0;
 const pause=async()=>{calls++};
 class Host{
  enter=78;slots=[];source={};
  show(slot,model){
   for(const mask of slot.masks)mask.set(!!model);
   if(model)scene.add(model.root);
   else if(slot.visible){
    const {root}=slot.visible;
    root.removeFromParent();released.push(root);
    root.traverse(o=>{o.geometry?.dispose();o.material?.dispose()})
   }
   slot.visible=model
  }
  issue(){
   for(const slot of this.slots)if(slot.distance<=this.enter&&!slot.visible)loads.push(slot.record.asset)
  }
 }
 const host=new Host(),jobs={ms:3,pause},land={models:host,jobs,sites:{draining:0},atlas:{geometry:{sha256:'a'}}};
 function add(id,bytes=200){
  const slot={record:{asset:id,sha256:id+'#1',bytes},masks:new Set([{set:value=>events.push([id,value])}]),
   distance:125,verified:true,retry:0};
  const root=new T.Group();root.add(new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial()));
  const model={root,frame(){}};
  host.slots.push(slot);models.push(model);host.show(slot,model);
  return slot
 }
 const stream=campusStream(land,{small:true,clock:()=>now});
 const a=add('lane'),b=add('bank');
 host.show(a);assert.equal(models[0].root.parent,null);assert.equal(released.length,0);
 assert.equal(a.visible,undefined);assert.deepEqual(events.at(-1),['lane',false]);
 a.distance=78;host.issue();
 assert.equal(a.visible,models[0]);assert.equal(a.visible.root.parent,scene);
 assert.deepEqual(loads,[]);assert.equal(stream.stats.hits,1);
 assert.deepEqual(events.at(-1),['lane',true]);
 host.show(a);a.record.sha256='lane#2';host.issue();
 assert.equal(a.visible,undefined);assert.deepEqual(loads,['lane']);assert.equal(released[0],models[0].root);
 a.distance=140;
 host.show(b);land.atlas.geometry.sha256='b';host.issue();
 assert.equal(released[1],models[1].root);
 const c=add('plaza');host.show(c);now+=19000;host.issue();
 assert.equal(released[2],models[2].root);assert.equal(stream.stats.bytes,0);
 const large=add('large',stream.stats.limit+1);
 host.show(large);assert.equal(released[3],models[3].root);
 const one=add('one',11*1024*1024),two=add('two',11*1024*1024);
 host.show(one);host.show(two);
 assert.equal(released[4],models[4].root);assert(stream.stats.peakBytes<=stream.stats.limit);
 stream.frame();await jobs.pause();assert.equal(calls,1);
 const pending=jobs.pause();assert.equal(stream.stats.waits,1);
 stream.frame();await pending;
 // A slow frame yields immediately. A stopped renderer cannot stall the
 // host's own scheduler while the command overlay is hidden.
 now+=13;
 const busy=jobs.pause();assert.equal(stream.stats.waits,2);
 stream.frame();await busy;
 now+=120;await jobs.pause();assert.equal(calls,2);
 stream.frame();
 land.sites.draining=1;await jobs.pause();await jobs.pause();
 assert.equal(calls,4);
 land.sites.draining=0;await jobs.pause();
 const finishing=jobs.pause();stream.dispose();stream.dispose();await finishing;
 assert.equal(stream.stats.waits,3);assert.equal(jobs.pause,pause);
 assert.equal(host.issue,Host.prototype.issue);assert.equal(host.show,Host.prototype.show);
 assert(!Object.hasOwn(host,'issue')&&!Object.hasOwn(host,'show'));
 assert.equal(released.length,6);assert.equal(new Set(released).size,6);
 assert.equal(scene.children.length,0);assert.equal(stream.stats.bytes,0);
 // A new world can reuse the same record hash. Its contacts and asset
 // provider are still distinct inputs to the displayed geometry.
 const replacement=campusStream(land,{clock:()=>now});
 for(const change of [()=>land.contacts={},()=>host.source={},()=>land.atlas={geometry:{sha256:'b'}}]){
  const test=add('replacement');host.show(test);test.distance=30;
  change();host.issue();
  assert.equal(test.visible,undefined);assert.equal(replacement.stats.bytes,0)
 }
 replacement.dispose();
 // Later owners of a hook and still-displayed models survive app closure.
 const keep=add('keep'),next=campusStream(land),owner=()=>{};
 host.show=owner;jobs.pause=owner;next.dispose();
 assert.equal(host.show,owner);assert.equal(jobs.pause,owner);assert.equal(keep.visible.root.parent,scene);
 Host.prototype.show.call(host,keep)
}
module.exports=verifyCampusStream16;
if(require.main===module)verifyCampusStream16().then(()=>console.log('PASS campus stream, geometry and restoration'));
