// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Group,MeshBasicMaterial,Triangle,Vector3} from 'three'
import {SpatialPages} from '../src/adapters/mapGeometryPages'
import {treeOrigins,treePoint,retiredTrees,treeID} from '../src/adapters/treeIdentity'
import {bed,chaohuAt,chaohuFloor,dividers,mid} from '../src/content/chaohu'
import {compile} from '../src/content/compiler'
import {streetAsphalt} from '../src/content/landscape'
import {loadSources} from '../src/content/load'
import {doorVerge,archivedFrontage} from '../src/content/roofTrees'
import type {Vec} from '../src/content/schema'
import {surfaceFor} from '../src/content/surface'
import {World} from '../src/kernel/world'
import {ready} from '../src/kernel/physics'
import {RoadPlanner} from '../src/systems/roadPlanner'
import {mapWay} from '../src/ui/mapGeometry'
import {chaohuBars} from '../src/view/chaohuPaint'
import {addChaohu,chaohuLamps,chaohuPaving} from '../src/view/grounds/chaohu'

await ready()
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!,site=chaohuAt(s)!
const pages=new SpatialPages(def.atlas!,'.')

test('Chaohu / the phantom trees leave the live bins and old doorway IDs still resolve',()=>{
  const live=new Set(Array.from(s.forest.values()).flat())
  for(const [row,x,z] of archivedFrontage){
    assert(!live.has(6*row)&&retiredTrees(s).has(row))
    assert.deepEqual(treePoint(s,treeID(x,z)),Array.from(s.trees.slice(row*6,row*6+3)))
  }
  for(const [row,a,b,x,z] of doorVerge){
    const i=row*6,key=treeID(a,b),p=treePoint(s,key)!
    assert.equal(treeOrigins(s).get(row)!.id,key)
    assert(s.forest.get(s.cell(x,z))!.includes(i))
    assert(Math.hypot(p[0]-x,p[2]-z)<.001)
    assert(Math.abs(p[1]-s.height(x,z))<.001)
    assert(!s.isWet(x,z)&&s.levels(x,z).every(v=>v.id.startsWith('surface.ground.')))
    assert.deepEqual(treePoint(s,treeID(x,z)),p)
  }
})

test('Chaohu / only the lamp bodies, light sources and island infill change',()=>{
  const changed=[0,0,0]
  for(const ref of pages.near(bed.x,bed.z,12))for(const block of pages.blocks(ref)){
    const {chunk,position,ink,part:[,x,,z,q]}=block
    if(!(ink instanceof Uint8Array))continue
    const p=position.slice(),c=ink.slice()
    chaohuLamps(s,ref.page,chunk,p)
    chaohuPaving(s,ref.page,chunk,c)
    for(let i=0;i<position.length/9;i++){
      const j=i*9,k=i*12
      if(p.subarray(j,j+9).every((v,h)=>v===position[j+h])&&c.subarray(k,k+12).every((v,h)=>v===ink[k+h]))continue
      changed[ref.level]++
      for(let a=j;a<j+9;a+=3){
        const u=x+position[a]*q,v=z+position[a+2]*q
        if(ref.level){
          assert(Math.min(Math.hypot(u+390.41,v-70.36),Math.hypot(u+393.05,v-75.38))<1.23)
          assert(p[a]===0&&p[a+1]===0&&p[a+2]===0)
        }else{
          assert(Math.hypot(u-bed.x,v-bed.z)<3.9)
          assert.equal(c[k+3],5)
        }
      }
    }
  }
  assert.deepEqual(changed,[22,40,56])
})

test('Chaohu / every bar stays on the signed asphalt at its own skew angle',()=>{
  let n=0
  for(const [x,z,flip,m,count,d,w,h] of chaohuBars){
    const road:Triangle[]=[]
    for(const ref of pages.near(x,z,10)){
      if(ref.level!==0)continue
      for(const {part,position:p,ink} of pages.blocks(ref)){
        const [len,a,,b,q,material]=part
        if(material!==0)continue
        const vertex=(j:number)=>new Vector3(a+q*p[j],0,b+q*p[j+2])
        for(let i=0;i<len;i++){
          const k=12*i
          if(ink[k+3]!==5||!streetAsphalt.includes((ink[k]<<16)+(ink[k+1]<<8)+ink[k+2]))continue
          road.push(new Triangle(vertex(i*9),vertex(i*9+3),vertex(i*9+6)))
        }
      }
    }
    const len=Math.hypot(1,m)
    for(let i=0;i<count;i++){
      for(const dx of [-w/2,0,w/2])for(const j of [-h/2,0,h/2]){
        const f=d*(i-(count-1)/2)+dx,u=(f-j*m)/len,v=(j+f*m)/len
        const q=new Vector3(x+(flip?v:u),0,z+(flip?u:v))
        assert(road.some(t=>t.containsPoint(q)),q.x+', '+q.z)
      }
      n++
    }
  }
  assert.equal(n,95)
})

test('Chaohu / opposite lanes clear the restored steps, hedge and traffic island',()=>{
  const w=new World(def,true),p=new RoadPlanner(s,def.entities),g=p.roads,stage=new Group()
  addChaohu(s,stage,new MeshBasicMaterial())
  assert.equal(stage.children.length,6)
  assert.equal(site.trees.length,26)
  assert(site.restored>40)
  try{
    const physics=w.physics
    for(const {p:[x,y,z]} of site.trees){
      const u=x+.39
      physics.refresh([x,y,z])
      const q=physics.support([u,y+.03,z],.1,.3)
      assert(q&&q.id.startsWith(chaohuFloor))
      const levels=s.levels(u,z)
      assert.equal(levels.length,1)
      assert(Math.abs(levels[0].y-q.y)<.004)
      assert(!p.allowed(g.cell(x,z),{riding:true}))
    }
    for(let z=85;z<299;z+=.5)for(const u of [-3.35,3.35]){
      const x=mid(z)+u,y=s.height(x,z)
      physics.refresh([x,y,z])
      const q=physics.support([x,y+.03,z],.1,.3)
      assert(q&&Math.abs(y-q.y)<.005&&p.allowed(g.cell(x,z),{riding:true}))
    }
    for(let i=0;i<56;i++){
      const t=(i+.5)*Math.PI/28,x=bed.x+(bed.r-.121)*Math.cos(t),z=bed.z+(bed.r-.121)*Math.sin(t)
      physics.refresh([x,site.rim,z])
      const q=physics.support([x,site.rim+.04,z],.1,.1)
      assert(q?.id.startsWith(chaohuFloor)&&Math.abs(site.rim-q.y)<.004)
    }
    const pin=(x:number,z:number):Vec=>[x,s.height(x,z),z]
    for(const riding of [false,true]){
      for(const [a,b,c,d] of [[-399,52,-397,279],[-390,279,-389,51],[-422,70,-365,84],[-365,84,-422,70]]){
        const plan=p.route(pin(a,b),pin(c,d),{riding,walkClearance:!riding})!
        assert(plan&&plan.startGap<.25&&plan.endGap<.25)
        for(let i=1;i<plan.points.length;i++){
          const [u,,v]=plan.points[i-1],[x1,,z1]=plan.points[i]
          for(let j=0;j<=300;j++){
            const x=u+(x1-u)*j/300,z=v+(z1-v)*j/300
            assert(Math.hypot(x-bed.x,z-bed.z)>bed.r+.96)
            for(const [a,b,w] of dividers)if(z>=a&&z<=b)assert(Math.abs(x-mid(z))>w+.85)
          }
        }
      }
    }
  }finally{w.dispose()}
})

test('Street approaches / the revised axes share ties and leave the two narrow entrances open',()=>{
  const g=s.roads!,p=new RoadPlanner(s,def.entities)
  const ways=new Map(g.meta.roads.map(w=>[w[0],mapWay(w,def.paths,s)]))
  function line(id:string){return ways.get(id)![4]}
  for(const [road,index,spur,tie] of [
    ['852603763.0',1,'884012027.0',0],['855268103.0',5,'884012027.0',1],
    ['852603763.0',3,'865561486.0',0],['855268103.0',3,'865561486.0',1],
    ['852603763.0',4,'614119168.0',2],['855268103.0',2,'962341678.0',2],
    ['852603763.0',5,'855268104.0',0],['855268103.0',1,'855268104.0',1],
    ['857432471.0',3,'858352688.0',0]
  ] as const)assert.deepEqual(line(road)[index],line(spur)[tie])
  for(const id of ['852603763.0','855268103.0']){
    assert.equal(ways.get(id)![2],5.32)
    for(const [x,z] of line(id))if(z>85&&z<290)
      assert(Math.abs(Math.abs(x-mid(z))-3.46)<.07)
  }
  for(const [x,z] of [[-600,-297],[-982,-544],[-985,-544]]){
    assert(!p.allowed(g.cell(x,z),{riding:true}))
  }
  for(const [a,b,c,d] of [[-596,-315,-632,-295],[-596,-285,-624,-295],
    [-966,-552,-967,-470],[-985,-549,-967,-474]]){
    const pin=(x:number,z:number):Vec=>[x,p.surfaceAt(x,z),z]
    for(const wide of [false,true]){
      const route=p.route(pin(a,b),pin(c,d),{riding:true,wide})
      assert(route&&route.startGap===0&&route.endGap===0)
      for(let i=1;i<route.points.length;i++){
        const [u,,v]=route.points[i-1],[x,,z]=route.points[i]
        for(let j=0;j<=100;j++){
          const X=u+(x-u)*j/100,Z=v+(z-v)*j/100
          assert(Math.hypot(X+600.38,Z+296.68)>1.05)
          assert(Math.hypot(X+981.836,Z+544.029)>.85)
          assert(Math.hypot(X+984.636,Z+544.105)>.85)
        }
      }
    }
  }
})
