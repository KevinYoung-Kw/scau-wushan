// SPDX-License-Identifier: MIT
// Node 24, no WebGL. Verify the actual geometry submitted to Three as well as
// the observer's UI records. These checks do not measure GPU frame time.
const assert=require('node:assert/strict');
const {captureTraces,visibleShot,viewTraces,tracesAt,TRACK_LIMIT,MARK_LIMIT}=require('./fieldMemory.js');
const {makeFX,fieldWind}=require('./vfx.js');
const {knownWreck}=require('./wrecks.js');
const {makeUnit,releaseUnitAssets}=require('./units.js');
const {suspension}=require('./suspension.js');
const P={bounds:[-40,-40,40,40],height(x,z){
  assert(x>=-40&&x<=40&&z>=-40&&z<=40,'ground sampled beyond contact bounds');
  return .05*x+.02*z;
}};
const vehicle=(i,t=0)=>({i,t,k:1,x:0,z:i===1?22:0,hp:100,maxHp:100,yaw:0,v:0,flash:.11});
const frame=(time=1)=>({time,u:[vehicle(0),vehicle(1,1)],commandLog:[],fx:[],wrecks:[],
  rules:{field:'campus',size:1,operation:'siege'},raids:[],bursts:[],smokes:[]});
const shell=(n,x=2,z=4,at=.95)=>({n,t:at-.04,duration:.04,from:-1,to:-1,a:[x,25,z],
  b:[x,P.height(x,z),z],done:true,blast:true});
const air=(n,x=1,z=7)=>({n,t:1,end:[x,P.height(x,z)+.72,z],until:.91,done:true});
const shot={n:42,t:.99,from:0,to:1,a:[0,1.96,0],b:[0,1.5,22],duration:.29};
const clone=v=>JSON.parse(JSON.stringify(v));
const stored=(s,team=0,old)=>captureTraces(P,s,team,old);
const saved=(s,team=0,old)=>({...s,traces15:stored(s,team,old)});
function checkHistory(){
  const s=frame(),one=shell(1),a=air(2),offset=(p,dy)=>[p[0],p[1]+dy,p[2]];
  s.fx=[one,clone(one),{...one,n:3,b:offset(one.b,2)},{...one,n:4,b:[41,0,2]},
    {...one,n:5,blocked:true},{...one,n:6,done:false},{...one,n:7,hidden:true},
    {...one,n:8,audience:2},{...one,n:9,fort:-5},{...one,n:10,wall:true},
    {...one,n:11,aa:true},{...one,n:12,b:[NaN,0,4]},shell(13,4,3,1.1),
    {...one,n:14,from:1,blocked:true,normal:[1,0,0]},{...one,n:15,from:0,to:1}];
  s.raids=[a,{...a,n:30,end:offset(a.end,2)},{...a,n:31,blocked:true},
    {...a,n:32,stop:[0,0,0]},{...a,n:33,done:false},{...a,n:34,end:[-41,4,2]}];
  s.bursts=[{n:50,t:1,aa:true,high:[3,19,1],low:[0,1],at:.8}];
  const snapshot=structuredClone(s),old=stored(s);
  assert.deepEqual(s,snapshot);
  assert.deepEqual(old.marks.map(m=>m.n),[2,1]);
  assert.deepEqual(old.marks.map(m=>m.kind),['strike','salvo']);
  assert.equal(stored({...s,sight:[]}),null);
  assert.equal(stored({...s,commandLog:[[],[]]}),null);
  assert.equal(stored(s,3),null);
  assert.equal(stored(s,0,old).marks,old.marks);
  const next=frame(2000),resume=stored(next,0,clone(old));
  assert.deepEqual(resume.marks,old.marks);
  assert.equal(viewTraces({...next,traces15:resume},1),null);
  assert.equal(stored(next,1,resume).marks.length,0);
  assert.equal(stored(frame(.9),0,old).marks.length,0);
  assert.equal(stored({...next,rules:{field:'lake'}},0,resume).marks.length,0);
  const long=frame(300);
  long.fx=Array.from({length:160},(_,i)=>shell(100+i,0,4,100+i));
  const full=stored(long,0,resume);
  assert.equal(full.marks.length,MARK_LIMIT);
  assert.deepEqual(full.marks,stored({...long,fx:long.fx.slice().reverse()},0,resume).marks);
  assert.equal(full.marks.at(-1).n,259);
  assert.equal(old.marks.length,2);
  assert(!visibleShot(s,0,{...shot,audience:2}));
  assert(!visibleShot({...s,sight:[[0,0],[0,0]]},0,shot));
  assert(!visibleShot({...s,u:[s.u[0],{...s.u[1],hidden:true}]},0,{...shot,blast:true}));
  assert(!knownWreck({...s,sight:[]},0,{t:1}));
  assert(knownWreck({...s,commandLog:undefined,traces15:old},0,{t:1}));
  assert(!knownWreck({...s,commandLog:undefined,traces15:old},1,{t:0}));
}
function checkTracks(){
  const march=(time,n=2)=>({...frame(time),u:Array.from({length:n},(_,i)=>({
    ...vehicle(i,i%2),x:4*time,z:2,v:4,yaw:Math.PI/2
  }))});
  const run=step=>{
    let old=null;
    for(let k=0;k<=24;k+=step)old=stored(march(k/20),0,old);
    return old;
  };
  const tr=run(1),batch=run(4);
  assert.equal(tr.tracks.length,2);
  assert.equal(tr.tracks[0].trail.length,10);
  for(const [i,p] of tr.tracks[0].trail.entries()){
    const q=batch.tracks[0].trail[i];
    assert(p.every((v,j)=>Math.abs(v-q[j])<1e-6));
  }
  const hidden=march(1.3);
  hidden.u[1].hidden=true;
  const out=stored(hidden,0,tr);
  assert.equal(out.tracks.length,1);
  assert.equal(stored(march(1.4),0,out).tracks[1].trail.length,0);
  assert.equal(stored(march(2),0,out).tracks[0].trail.length,0);
  assert.equal(stored(march(1,80)).tracks.length,TRACK_LIMIT);
  return saved(march(1.3),0,tr);
}
function checkSeeks(){
  const step=(at,fx,old,team=0)=>{
    const s=frame(at);
    for(const u of s.u){u.v=5;u.x=5*(at-2)}
    s.fx=fx;
    return stored(s,team,old);
  };
  const first=step(2,[shell(100,1,4,1.7)]);
  const middle=step(2.2,[shell(101,3,6,2.1)],first);
  const late={...shell(102,7,4,2.15),from:1,blocked:true,normal:[0,1,0]};
  const last=step(2.4,[late,shell(103,7,7,2.35)],middle);
  const other=step(2,[shell(201,5,7,1.9)]);
  const enemy=step(2,[shell(202,5,8,1.95)],null,1);
  assert.notEqual(other.run,last.run);
  const events=clone([other,enemy,first,middle,last]);
  const before=clone(events);
  const seek=at=>tracesAt(0,at,events);
  const ids=at=>seek(at).marks.map(m=>m.n);
  assert.deepEqual(ids(1.99),[]); // 100 is on the ground but not published.
  assert.deepEqual(ids(2),[100]);
  assert.deepEqual(ids(2.12),[100]);
  assert.deepEqual(ids(2.25),[100,101]);
  assert.deepEqual(ids(2.39),[100,101]); // 102 is a late disclosure.
  assert.deepEqual(ids(2.4),[100,101,102,103]);
  assert.deepEqual(seek(2.3).tracks,[]);
  assert(last.tracks.some(t=>t.t===1&&t.trail.length));
  assert.deepEqual(seek(2.4).tracks.map(t=>t.i),[0]);
  assert.deepEqual(tracesAt(0,2.25,[last]).marks.map(m=>m.n),[100,101]);
  assert.equal(tracesAt(1,2.3,events),null);
  assert.equal(tracesAt(0,2.3,[first,null]),null);
  assert.deepEqual(tracesAt(0,2.3,[last,other]).marks.map(m=>m.n),[201]);
  assert.deepEqual(tracesAt(0,2.3,[{...other,run:last.run,board:'other'},last]).marks,seek(2.3).marks);
  const restored=stored(frame(2.3),0,clone(seek(2.3)));
  assert.equal(restored.run,last.run);
  assert.deepEqual(restored.marks,middle.marks);
  assert.deepEqual(events,before);
}
function warningCheck(T){
 const {makeDropFX}=require('./dropFX.js');
 const scene=new T.Scene();
 let reads=0;
 const fx=makeDropFX(scene,{height(x,z){reads++;return P.height(x,z)}});
 const raids=[{t:0,end:[2,7,0],start:[-12,75,2],at:1,until:6},{t:1,end:[-2,3,0],at:2,until:7}];
 const s={time:3,raids,rules:{radius:32}};
 const craft={k:2,t:0};
 fx.draw(s,craft,false,18);
 const [payload,a,b]=scene.children;
 assert(a.visible&&b.visible&&payload.visible);
 const v=a.geometry.attributes.position,w=b.geometry.attributes.position;
 assert.notEqual(v,w);
 for(let i=0;i<v.count;i++){
  const x=v.getX(i),z=v.getZ(i);
  assert(Math.abs(v.getY(i)-P.height(x,z)-.092)<1e-5);
  assert(Math.abs(Math.hypot(x-2,z)-(i%2?31.72:32))<1e-5)
 }
 assert(Math.abs(w.getX(0)-30)<1e-5);
 const warm=reads;
 s.time=4;fx.draw(s,craft,false,20);
 assert.equal(reads,warm,'no resampling for an unchanged warning');
 fx.draw(s,craft,true,20);
 assert(!a.visible&&!b.visible&&payload.visible);
 s.time=6;fx.draw(s,craft,false,18);
 assert(!payload.visible&&a.visible&&b.visible);
 assert(Math.abs(v.getX(0)-2.8)<1e-5);
 s.time=9;fx.draw(s,craft);
 assert(!a.visible&&!b.visible&&!payload.visible);
 s.time=3;fx.draw(s,craft);
 assert(Math.abs(v.getX(0)-34)<1e-5);
 fx.dispose();assert.equal(scene.children.length,0)
}
function renderCheck(T){
  warningCheck(T);
  const scene=new T.Scene(),witness={eye:[-10,4,-9],target:[0,2,5]},view={scene,witness};
  const draw=makeFX(view,P),tank=makeUnit(1,0,1);
  const mist=scene.children.find(m=>m.name==='Field / dust').geometry;
  const light=scene.children.find(m=>m.name==='Field / firing').geometry;
  const traces=checkTracks();
  function render(s,team=0,weather='clear',quality='high'){
    const before=structuredClone(s);
    draw({}, {team,s,weather,quality,paused:true},.13);
    assert.deepEqual(s,before);
    const output=[];
    for(const g of [mist,light]){
      const points=g.drawRange.count*2/3;
      assert(points<=640*4);
      for(const a of Object.values(g.attributes)){
        const v=a.array.slice(0,points*a.itemSize);
        assert(v.every(Number.isFinite));
        output.push(v);
      }
    }
    return output;
  }
  try{
    const fire=frame();fire.fx=[shot];
    const barrel=tank.muzzle,at=()=>barrel.getWorldPosition(new T.Vector3());
    const first=at();tank.update(.01,0,0,.7,1,10);
    assert(at().z<first.z);
    assert.equal(barrel.children.length,0);
    draw.muzzle(fire.u[0],barrel);
    render(fire);
    assert.equal(draw.stats.flashes,1);
    assert.equal(draw.stats.anchored,1);
    const pos=light.attributes.position;
    const start=new T.Vector3().fromBufferAttribute(pos,0).lerp(new T.Vector3().fromBufferAttribute(pos,3),.5);
    assert(start.distanceTo(at())<.0001);
    render(fire);assert.equal(draw.stats.anchored,0);
    const hidden=clone(fire);hidden.u[1].hidden=true;
    render(hidden);
    assert.equal(light.drawRange.count+mist.drawRange.count,0);
    const s=frame();s.fx=[shell(3)];s.raids=[air(5)];s.traces15=stored(s);
    const early=render(s);
    assert.equal(draw.stats.scars,2);
    const later=saved(frame(300),0,clone(s.traces15));
    const old=render(later);
    assert.equal(draw.stats.scars,2);
    assert.equal(light.drawRange.count,0);
    const g=mist.attributes.position;
    for(let i=0;i<mist.drawRange.count*2/3;i++)
      assert(Math.abs(g.getY(i)-P.height(g.getX(i),g.getZ(i))-.025)<1e-5);
    render(later,1);assert.equal(draw.stats.scars,0);
    render(frame(.2));
    assert.deepEqual(render(clone(s)),early);
    assert.deepEqual(render(clone(later)),old);
    const wheel=render(traces);assert(draw.stats.mist>0);
    view.landscape={};assert.deepEqual(render(clone(traces)),wheel);
    const smoke=frame(3);
    smoke.smokes=[{x:2,z:3,y:2,id:30,r:8,at:1,until:14}];
    const clear=render(smoke);
    assert.notDeepEqual(render(smoke,0,'overcast'),clear);
    assert.deepEqual(render(clone(smoke)),clear);
    assert(fieldWind(2,'overcast').x>fieldWind(2,'clear').x);
    const broken=frame(),carrier=broken.u[0];
    carrier.hp=12;
    render(broken);
    assert.equal(draw.stats.damaged,1);
    const q=suspension({},carrier,1,0,0);
    assert(q.heave<0&&Math.abs(q.roll)<.02);
    assert.equal(suspension({},carrier,1,0,0,false).heave,0);
    carrier.hidden=true;
    render(broken);assert.equal(draw.stats.damaged,0);
    const lamps=[new T.Vector4(),new T.Vector4()];
    view.landscape.paints=[{uniforms:{wsBurst:{value:lamps}}}];
    render(fire);
    assert.equal(draw.stats.lamps,1);
    assert(lamps[0].w>0&&lamps[0].w<=8&&lamps[1].w===0);
    render(hidden);
    assert(lamps.every(l=>l.w===0));
    let rays=0;
    P.hit=()=>{rays++;return {x:-5,y:2,z:-4}};
    render(fire);
    assert.equal(draw.stats.lamps,0);
    assert.equal(rays,1);
    const barrage=frame();
    barrage.fx=Array.from({length:12},(_,i)=>shell(200+i,i*.6,3+i*.4));
    rays=0;
    render(barrage);
    assert.equal(draw.stats.lamps,0);
    assert.equal(rays,6);
    delete P.hit;
    render(barrage);
    assert.equal(draw.stats.lamps,2);
    assert(lamps[0].x===0&&Math.abs(lamps[1].x-.6)<1e-5);
    assert(lamps.every(l=>l.y>=P.height(l.x,l.z)+.6));
    const flying=frame();
    flying.bursts=[{n:46,t:0,aa:false,high:[1,10,12],low:[0,1],at:.98}];
    render(flying);assert.equal(draw.stats.lamps,0);
    assert.equal(draw.stats.scars,0);
    const stress=frame();
    stress.fx=Array.from({length:200},(_,i)=>shell(i+100,(i%15)-7,i%11));
    stress.traces15=stored(stress);
    render(stress);assert(draw.stats.mist<=640&&draw.stats.light<=640);
    render(stress,0,'clear','low');assert(draw.stats.scars<=7);
    console.log('PASS barrel alignment, visibility, lights, role switch, bounds, save, rewind, damage, wind and budgets',
      {marks:MARK_LIMIT,tracks:TRACK_LIMIT,maxQuadsPerBatch:640});
  }finally{
    draw.dispose();draw.dispose();releaseUnitAssets();
    assert.equal(scene.children.length,0);
  }
}
checkHistory();
checkSeeks();
module.exports=import('three').then(renderCheck);
