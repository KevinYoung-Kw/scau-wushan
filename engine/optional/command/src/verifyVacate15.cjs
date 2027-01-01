// SPDX-License-Identifier: MIT
// An automatic stop inside the arrival tolerance can be a failed approach.
// A commander's parked crew must stay put. Clearance includes every swept pose.
const assert=require('node:assert/strict')
const {arrival,stranded}=require('./vehicleQueue.js')
const {advanceFile}=require('./vehicleTurnout.js')
function tryRow(t,mode){
 const sign=t?-1:1
 const u={i:0,t,k:1,mode:'hold',x:0,z:-28*sign,yaw:t?Math.PI:0,path:[],v:0,
  engage:-1,sup:0,lock:-1,routeFailed:true,contact:-1}
 const next={i:1,t,k:1,x:0,z:-37*sign,mode:'push'}
 const zone={i:0,x:0,z:0},task={kind:'zone',autoSector:true,zone:0}
 const s={time:120,battle:{},u:[u,next],rules:{radius:32},zones:[zone],tasks:[task],plans:[]}
 if(mode==='manual')u.manualOrder=true
 if(mode==='pause')u.paused15=[]
 if(mode==='crew')u.serial15=2
 if(mode==='hold')u.stance='guard'
 if(mode==='plan')s.plans[0]={id:1}
 if(mode==='post')task.post={x:u.x,z:u.z}
 if(mode==='quiet')u.routeFailed=false
 if(mode==='contact')u.contact=2
 if(mode==='close')u.engage=2
 if(mode==='immobile')u.sup=35
 if(mode==='occupied')s.u.push({t,z:-23*sign,x:0,k:1})
 if(mode==='pending')u.pending=true
 if(mode==='assisted')task.autoSector=false
 if(mode==='duty')task.duty='留守'
 if(mode==='outside')u.z*=2
 if(mode==='working')u.jobSite=9
 if(arrival(s,u)!==zone||!stranded(s,u,zone))return false
 const memory=new Map(),args={u:next,other:u,history:{},now:s.time,queue:{},
  relief:{zone,radius:32,heads:[u],state:s,memory}}
 const road={segment:()=>mode!=='wall'},nav={local:()=>mode!=='busy'}
 const ok=advanceFile(road,nav,args,s.u,[null,{length:6.2,r:1.6}],
  (x,z)=>mode!=='corner'||Math.abs(z)>27.5,null)
 assert.equal(u.z,-28*sign)
 assert.equal(u.path.length,ok?1:0)
 if(ok){
  assert(Math.hypot(...u.path[0])<=26)
  assert.equal(memory.get(u.path).clearBy,129)
  assert.equal(next.waitLine,125)
 }
 return ok
}
for(const t of [0,1]){
 assert(tryRow(t,'open'))
 for(const k of ['manual','pause','crew','hold','plan','post','quiet','contact','close','immobile','occupied',
  'pending','assisted','duty','outside','working','wall','busy','corner'])assert(!tryRow(t,k),k)
}
console.log('PASS automatic arrival, two seats, manual guards, wall, budget and swept clearance')
