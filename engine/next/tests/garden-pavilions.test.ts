// SPDX-License-Identifier: MIT
import {after,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {surfaceFor} from '../../src/content/surface'
import {gardenParts,gardenSites} from '../../src/content/gardenPavilions'
import {ready} from '../../src/kernel/physics'
import {World} from '../../src/kernel/world'
import {Ground,type Box} from '../src/ground'
import {Game,blank} from '../src/sim'

await ready()
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
const boxes:Box[]=[]
for(const e of def.entities){
  const b=e.body
  if(b?.mode==='fixed'&&b.shape==='box')boxes.push([e.id,...e.p,...b.size,b.rotation??e.yaw??0])
}
const get=(name:string)=>JSON.parse(readFileSync('local/v15/web/'+name+'.json','utf8'))
const g=new Ground(s,boxes,get('apron'),false,get('clearance'))
after(()=>g.world.free())

for(const [i,site] of gardenSites.entries()){
  const {name,x,z,node,r,entry}=site
  const c=Math.cos(entry),d=Math.sin(entry),yaw=Math.atan2(c,d),a=x+c*3.8,b=z+d*3.8
  const at=(u:number,v:number)=>Math.hypot(u-x,v-z)
  test(name+' / walk to centre and back up the bank with both controllers',()=>{
    const {top}=gardenParts(s)[i]
    const w=new World(def,true),p=w.actor
    try{
      p.p=[a,s.height(a,b)+.08,b];p.v=[0,0,0];p.yaw=yaw
      w.physics.place(p.p);w.physics.step(()=>{})
      w.run({type:'look',yaw,pitch:0});w.run({type:'move',forward:1,right:0})
      for(let t=0;t<195&&at(p.p[0],p.p[2])>.2;t++)w.advance(1)
      assert(p.grounded&&at(p.p[0],p.p[2])<=.2&&Math.abs(p.p[1]-top)<.03)
      const angle=entry-Math.PI/8
      assert(w.physics.standBlocker([x+r*.8*Math.cos(angle),top,z+r*.8*Math.sin(angle)],
        ['player'])?.includes('garden-shell-'+node))
      w.run({type:'look',yaw:yaw+Math.PI,pitch:0})
      for(let t=0;t<195&&at(p.p[0],p.p[2])<3.5;t++)w.advance(1)
      assert(p.grounded&&Math.hypot(a-p.p[0],b-p.p[2])<.5)
    }finally{w.dispose()}
    const game=new Game(g,undefined,undefined,false),q=game.p
    q.x=a;q.z=b;q.yaw=yaw+Math.PI;game.refresh()
    q.y=g.floor(a,b,s.height(a,b)+.38,1);q.last=q.point()
    for(let t=0;t<205&&at(q.x,q.z)>.2;t++)game.step({...blank(),move:1,yaw:yaw+Math.PI})
    assert(q.grounded&&at(q.x,q.z)<=.2&&Math.abs(q.y-top)<.03)
    for(let t=0;t<205&&at(q.x,q.z)<3.5;t++)game.step({...blank(),move:1,yaw})
    assert(q.grounded&&Math.hypot(a-q.x,b-q.z)<.5)
  })
}
