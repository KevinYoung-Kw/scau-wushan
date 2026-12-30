// SPDX-License-Identifier: MIT
// Vertical profiles through the live surface, including indoor floors. The
// declared benchmark remains the bed even when it is invisible from above.
import {readFileSync,writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'

const [from,out,cells]=process.argv.slice(2)
const points=JSON.parse(readFileSync(from,'utf8')) as {rank:number,x:number,z:number}[]
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
const h=(v:number)=>Math.round(v*1000)/1000
await ready()
const w=new World(def,true)
function column(x:number,z:number,full=false){
  const bed=s.height(x,z),off=s.datum!.offset(x,z)
  const levels=s.levels(x,z).map(p=>[p.id,h(p.y)])
  const hits:[string,number][]=[]
  if(full){
    w.physics.refresh([x,bed,z])
    let above=9
    for(let i=0;i<8;i++){
      const f=w.physics.support([x,bed,z],above,9,['player',...hits.map(p=>p[0])])
      if(!f||f.y<bed-8)break
      hits.push([f.id,h(f.y)])
      above=f.y-bed-.013
    }
  }
  return {x,z,bed:h(bed),off:h(off),alt:h(bed+off+s.datum!.zero),levels,hits}
}
try{
  const rows=points.map(({rank,x,z})=>({
    rank,...column(x,z,true),
    neighbours:[[-4,0],[4,0],[0,-4],[0,4],[-10,0],[10,0],[0,-10],[0,10]].map(([i,j])=>column(x+i,z+j))
  }))
  const sites=[[-54,505],[-57,506],[-60,510],[-40,519],[15,533],[0,511],[-9.65,501.67],
    [96,499],[100,505],[97,467],[116.7,508],[120,505],[110,510],[90,505],[-45,503]]
  const west=Array.from({length:23},(_,i)=>[-66+i*3.6,504+i*.056])
  // Use the exact geodetic cell centres, not the centimetre-rounded
  // locations displayed in the navigation index.
  const coords:number[][]=cells?JSON.parse(readFileSync(cells,'utf8')):[]
  const grid=coords.map(([x,z])=>[x,z,s.height(x,z)+s.datum!.offset(x,z)+s.datum!.zero])
  writeFileSync(out,JSON.stringify({version:def.version,rows,grid,arena:[...sites,...west].map(([x,z])=>column(x,z,true))}))
}finally{w.dispose()}
