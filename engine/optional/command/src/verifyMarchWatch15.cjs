// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict')
const {formations15,marchWatch15}=require('./marchWatch15.js')
const {siegeConfig}=require('./siege.js')
const B=require('./testSimulation.cjs')
for(const pace of ['realism','quick']){
 const game=B.init(siegeConfig(0,pace))
 for(const team of [0,1]){
  const s=B.perspective(game,team)
  const groups=formations15(s,team)
  const mine=s.u.filter(u=>u.t===team).map(u=>u.i)
  assert.deepEqual(groups.flatMap(g=>g.units.map(v=>v.i)),mine)
  assert.equal(new Set(groups.map(g=>g.title)).size,groups.length)
  if(pace==='realism'){
   assert.equal(groups.length,51)
   assert.equal(groups.filter(g=>g.units.length===3).length,48)
   assert.equal(groups[50].title,'3营配属车组')
   assert.equal(groups[49].title,'3营4连4排')
  }
  for(const g of groups)assert(g.units.every(u=>u.t===team&&!u.hidden&&u.group===g.units[0].group))
 }
}
function frame(time,changes={}){
 const base={x:20,z:4,mode:'push',path:[[90,0]],slot:0,i:0,k:2,t:0}
 const enemy={...base,i:156,t:1,hidden:true}
 return {time,win:-1,rules:{roster:'battalion',pace:'realism',operation:'siege',brigades:13},
  u:[{...base,army:0,...changes},enemy],battle:{phase:0}}
}
const watch=marchWatch15()
function march(change={},end=15){
 watch.clear()
 for(let j=0;j<end;j++)assert.deepEqual(watch.observe(frame(j,change),0),[])
 return watch.observe(frame(end,change),0)
}
const queue=march({paceHold:'queue',regroup:true})
assert.equal(queue.length,1)
assert.equal(queue[0].reason,'等前队通过')
assert.equal(queue[0].elapsed,15)
assert.equal(watch.observe(frame(15),0)[0].elapsed,15) // paused
assert.equal(watch.observe(frame(16,{x:22}),0).length,0)
for(const mask of [{dead:3},{out:true},{hidden:true},{paused15:true},{occupying:1},{engage:0},{contact:0},
 {jobSite:1},{regroup:true},{sup:22},{infil:true},{breach:{}},{path:[]},{mode:'hold'},{paceHold:'contact'}])
 assert.deepEqual(march(mask),[])
for(const mask of [{serial15:2},{manualOrder:true},{path:[[110,0]]},{mode:'move'}]){
 march()
 assert.deepEqual(watch.observe(frame(16,mask),0),[])
}
assert.equal(march({blocked15:true,path:[]})[0].reason,'入场接令失败')
assert.equal(march({pending:true})[0].reason,'等待选路')
for(const t of [0,20]){march();assert.deepEqual(watch.observe(frame(t),0),[])}
march();assert.deepEqual(watch.observe({...frame(16),battle:{phase:1}},0),[])
march();assert.deepEqual(watch.observe(frame(16),1),[])
assert.deepEqual(watch.observe(frame(17),0),[])
march();watch.clear();assert.deepEqual(watch.observe(frame(16),0),[])
// An automatic queue held by a regroup flag can wait at the very same
// junction through a change of parking offset and a route retry.
watch.clear()
for(let j=0;j<=17;j++){
 const state=frame(j,j===13?{routeFailed:true,replanning:true,mode:'hold',path:[]}:
  {regroup:true,paceHold:'queue',path:[[j>10?137:98,20]]})
 state.tasks=[{zone:0}]
 const notes=watch.observe(state,0)
 assert.equal(notes.length,j<15?0:1)
}
// A vehicle backing and returning 4 m at the same bend never trips the
// narrow stationary test. A public, nearby friendly can explain the delay.
const {roadAhead,alternate15}=require('./alternate15.js');
{
 const setup=j=>{
  const row=frame(j,{k:1,x:j%4<2?20:16,z:4,v:0,path:[[70,4]]});
  row.u.push({i:2,k:0,x:29,z:4,v:0,engage:1,t:0});
  return row
 };
 watch.clear();
 for(let i=0;i<20;i++)assert.deepEqual(watch.observe(setup(i),0),[]);
 const s=setup(20),u=s.u[0],lead=s.u[2];
 const notices=watch.observe(s,0);
 assert.equal(notices.length,1);assert.equal(notices[0].elapsed,20);
 assert.equal(notices[0].reason,'前方友车交战');
 assert.equal(notices[0].span,7);assert.equal(roadAhead(s,u),lead);
 const eq=[{r:1.4,length:7},{r:1.65,length:9}];
 const P={bounds:[0,0,300,400],clear:()=>true,segment:()=>true,
   route(x,z,X,Z,r,opts){
    assert(opts.localOnly&&opts.blocked.has(29+4*301)&&!opts.blocked.has(20+4*301));
    return [[20,24],[70,24],[70,4]]
   }};
 const snapshot=JSON.stringify(s);
 const out=alternate15(P,s,u,eq);
 assert.deepEqual(out.via,[20,24]);assert.equal(out.total,90);
 assert.equal(JSON.stringify(s),snapshot);
 for(const patch of [{route:()=>null},{segment:()=>false},{clear:()=>false},
   {route:()=>[[20,83],[70,4]]},{route:()=>[[70,4]]}]){
  assert(!alternate15({...P,...patch},s,u,eq).via)
 }
 for(const patch of [{t:1},{out:true},{dead:1},{hidden:true},{k:2},{v:4},{x:10},{z:20}]){
  const input={...s,u:[u,{...lead,...patch}]};
  assert.equal(roadAhead(input,u),undefined);
  assert(!alternate15(P,input,u,eq).via)
 }
 assert.equal(watch.observe(frame(21,{x:30,z:4,k:1}),0).length,0)
}
console.log('Roster and local march observations OK')
