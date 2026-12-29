// SPDX-License-Identifier: MIT
// The campus can remain connected while barriers cut the last few metres
// to a flag. Exercise real gate headings and the actual obstacle layer.
const assert=require('node:assert/strict')
const {P,init,hull}=require('./testSimulation.cjs')
const {equipment}=require('./sim.js')
const {stages,sectorGate,gates,entryPoint,gateHeading,linePoints}=require('./breakthrough.js')
const {siegeConfig}=require('./siege.js')
const {layered}=require('./earthworks.js')
const s=init(siegeConfig(0,'realism')),world=layered(P)
world.use(s)
// The west entrance has a single armoured crossing. Checking just the
// destination missed a solid corner and a false ground hit while turning.
const tested=new Set()
function sweep(from,path,k){
 let last=from,yaw
 for(const point of path){
  const dx=point[0]-last[0],dz=point[1]-last[1],angle=Math.atan2(dx,dz)
  const key=[...last,yaw,...point,k].join(',')
  if(!tested.has(key)){
   const delta=yaw==null?0:Math.atan2(Math.sin(angle-yaw),Math.cos(angle-yaw))
   const steps=Math.ceil(Math.abs(delta)/.06),n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.17))
   for(let j=1;j<steps;j++)
    assert(hull(...last,yaw+delta*j/steps,equipment[k],s.damage),'blocked turn '+key)
   for(let j=0;j<=n;j++)
    assert(hull(last[0]+dx*j/n,last[1]+dz*j/n,angle,equipment[k],s.damage),'blocked chassis '+key)
   tested.add(key)
  }
  last=point
  yaw=angle
 }
}
let routes=0
for(const [phase,targets] of stages.entries())for(const team of [0,1]){
 const pads=sectorGate(team,phase),last=phase===stages.length-1
 assert.equal(new Set(pads.map(p=>p.join(','))).size,36)
 if(team||!last)assert.deepEqual(pads,gates[phase+team])
 else assert(pads.every((p,i)=>i%3===2?!gates[phase].includes(p):gates[phase][i]===p))
 for(const [j,p] of pads.entries()){
  for(const model of equipment){
   assert(world.clear(...p,model.r)&&hull(...p,gateHeading(team),model,s.damage),
    'blocked gate '+[phase,team,j,p])
  }
  if(!team&&last){
   const slot=(j%3)*s.rules.brigades*4+Math.floor(j/3)
   assert.deepEqual(entryPoint(s.rules,slot,team,phase),p)
  }
 }
 for(const target of targets){
  const [x,z]=linePoints[target]
  // One route per column and class is enough to catch a sealed objective.
  // Check all 12 replacement infantry routes for the final river detour.
  for(const [i,p] of pads.entries())for(const [k,model] of equipment.entries()){
   const final=!team&&last&&i%3===2&&k===2
   const crossing=!phase&&!team&&k!==2
   if(i>=3&&!final&&!crossing)continue
   const path=(k===2&&world.footRoute(...p,x,z,model.r))||world.route(...p,x,z,model.r)
   assert.deepEqual(path?.at(-1),[x,z],'cut off '+[phase,team,i,k,target])
   if(crossing)sweep(p,path,k)
   if(final){
    let prev=p,travel=0
    for(const point of path){
     travel+=Math.hypot(point[0]-prev[0],point[1]-prev[1])
     prev=point
    }
    assert(travel<Math.hypot(p[0]-x,p[1]-z)*2,'final gate detour '+i)
   }
   routes++
  }
 }
}
console.log('PASS command gate clearances and obstacle routes',routes)
