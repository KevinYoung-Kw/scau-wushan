// SPDX-License-Identifier: GPL-3.0-only
import type {Roads,Way,XZ} from './roads'

// The unbranched, signed ways stay available for old addresses. Map
// and section consumers use the installed kerb lines. Retain each
// junction, including the short foot crossings and the side streets.
const joins=new Map<string,XZ>()
for(const [a,b] of [
  [-394.83,83.22],[-394.85,85.78],[-395.28,151.94],[-395.77,225.92],[-396.18,289.73],
  [-390.73,289.72],[-390.28,179.94],[-390.19,151.93],[-389.93,85.9],[-389.92,83.34]
]){
  const side=a< -392?-1:1
  const centre=-392.36-(b-82)*.00547
  const offset=b<85?3:b<170?3.45:3.52
  joins.set([a,b].join(),[Math.round((centre+side*offset)*100)/100,b])
}

// Art: the tree well at Z -296.68 and the striped posts at Z -292
// narrow the shared apron. Vet: the two low shrubs straddle a return
// on the raised forecourt. The throat widths are local, the approaching
// service ways retain their own five metre pavements.
const art:XZ[]=[[-596.04,-294.35],[-599.75,-294.35],[-602.9,-294.49],[-607,-295.07],[-611,-295.35]]
const vet:XZ[]=[[-983,-548.93],[-983.22,-545.75],[-983.23,-544],[-982.71,-541.5],[-981.02,-537.1],[-980.08,-531.07]]
export function approachWay(way:Way):Way{
  const [id,name,w,kind,line]=way
  if(id==='858352688.0'&&line[0].join()==='-596.07,-295.17')
    return [id,name,w,kind,[...art,...line.slice(1)]]
  if(id==='871201142.0'&&line[0].join()==='-983,-548.93')
    return [id,name,w,kind,[...vet,...line.slice(1)]]
  if(id==='857432471.0'&&line[3]?.join()==='-596.07,-295.17')
    return [id,name,w,kind,line.map((q,i)=>i===3?art[0]:q)]
  const lane=id==='852603763.0'||id==='855268103.0'
  if(!lane&&!line.some(q=>joins.has(q.join())))return way
  return [id,name,lane?5.32:w,kind,line.map(q=>joins.get(q.join())??q)]
}

export function approachCosts(g:Roads,changes:Map<number,number>){
  function price(x:number,z:number,v:number){
    const k=g.cell(x,z),flags=g.cost[k]
    if((flags&63)&&!(flags&192)&&!changes.has(k))changes.set(k,v)
  }
  // Through traffic follows the two clear sides of the planted strip.
  // Do not turn a footway, wall edge or off-grid cell into a road.
  for(let z=86;z<290;z++){
    const centre=-392.36-(z-82)*.00547
    for(let x=-399;x<=-387;x++){
      const k=g.cell(x,z)
      if(g.cost[k]>14||Math.abs(x-centre)>5.8)continue
      const d=Math.abs(Math.abs(x-centre)-3.46)
      price(x,z,d<.55?10:d<1.45?12:15)
    }
  }
  function mouth(way:XZ[],half:number){
    const [a,b]=way[0],[c,d]=way.at(-1)!
    for(let x=Math.floor(Math.min(a,c)-3);x<=Math.max(a,c)+3;x++)
      for(let z=Math.floor(Math.min(b,d)-3);z<=Math.max(b,d)+3;z++){
        let best=Infinity
        for(let i=1;i<way.length;i++){
          const [u,v]=way[i-1],dx=way[i][0]-u,dz=way[i][1]-v
          const t=((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz)
          if((t<0&&i===1)||(t>1&&i+1===way.length))continue
          const r=Math.min(1,Math.max(0,t))
          best=Math.min(best,Math.hypot(x-u-dx*r,z-v-dz*r))
        }
        if(best<=2.64&&g.at(x,z)<=14)price(x,z,best<.54?10:best<half?14:38)
      }
  }
  mouth(art.slice(1),1.43)
  mouth(vet,1.17)
  // These cells previously routed even a wide chassis directly through
  // the tree or shrub centres. Walkers may still use the adjoining apron.
  for(const [x,z] of [[-600.38,-296.68],[-981.836,-544.029],[-984.636,-544.105]]){
    for(let u=Math.ceil(x-1);u<=x+1;u++)for(let v=Math.ceil(z-1);v<=z+1;v++){
      const k=g.cell(u,v),cost=g.cost[k]
      if(Math.hypot(u-x,v-z)>1||(cost&63)===0||cost&192)continue
      if(g.walk&&!g.walk.cells.has(k))g.walk.cells.set(k,cost)
      changes.set(k,0)
    }
  }
}
