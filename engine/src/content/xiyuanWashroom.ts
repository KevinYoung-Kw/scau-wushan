// SPDX-License-Identifier: MIT
// XY11, lake tower. Local plan metres from models/xiyuan/architecture.js,
// transformed to the survey at fixtures.xiyuan.json. Heights are world Y.
const a=.02519472536,c=Math.cos(a),s=Math.sin(a)
const point=(u:number,v:number,y:number)=>[-1177.56111616+c*u-s*v,y,-421.53458015-s*u-c*v]

export function washroomFloor(){
  // The men's room slab was drawn but the support survey stops at the
  // corridor (v=5.117). Cross that seam by 33 mm under the doorway.
  const near=point(-16.73,1.56,2.15),far=point(-14.8,1.56,2.15)
  const left=point(-16.73,5.15,2.15),right=point(-14.8,5.15,2.15)
  return [...near,...far,...right,...near,...right,...left]
}

export function washroomWalls(){
  const walls:number[]=[]
  function quad(a:number[],b:number[],c:number[],d:number[]){
    walls.push(...a,...b,...c,...a,...c,...d)
  }
  function box(u:number,x:number,v:number,z:number,base:number,top:number){
    const ring=(y:number)=>[point(u,v,y),point(x,v,y),point(x,z,y),point(u,z,y)]
    const lo=ring(base),hi=ring(top)
    quad(lo[0],lo[3],lo[2],lo[1])
    quad(hi[0],hi[1],hi[2],hi[3])
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      quad(lo[i],lo[j],hi[j],hi[i])
    }
  }
  // Side partitions and back wall end before the neighbouring stair.
  box(-16.807,-16.677,1.792,4.972,2.137,6.857)
  box(-14.8,-14.735,1.56,4.976,2.147,6.867)
  box(-16.815,-14.805,1.729,1.855,2.148,6.868)
  // The leaf stands open against the east side. Keep the entrance
  // between the surveyed jambs free up to the lintel.
  box(-16.626,-14.994,4.897,5.047,4.487,6.847)
  box(-16.62,-15,4.877,5.067,4.438,4.492)
  box(-15.09,-15.034,3.7545,4.8615,2.16,4.322)
  box(-15.1335,-15.0785,3.8595,3.9005,3.045,3.283)
  // Pan and raised rim. Keep these contacts off the standing-floor layer.
  box(-15.95,-15.51,1.84,2.386,2.158,2.492)
  const section=(i:number)=>{
    const t=i*2*Math.PI/18
    return [[.183,2.467],[.217,2.529],[.143,2.546],[.146,2.481]].map(([r,y])=>
      point(-15.73+r*Math.cos(t),2.206+r*Math.sin(t),y))
  }
  for(let i=0;i<18;i++){
    const p=section(i),q=section(i+1)
    for(let j=0;j<3;j++)quad(p[j],q[j],q[j+1],p[j+1])
  }
  return walls
}
