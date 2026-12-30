// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Group,MeshBasicMaterial,Triangle,Vector3} from 'three'
import {SpatialPages} from '../src/adapters/mapGeometryPages'
import {compile} from '../src/content/compiler'
import {streetAsphalt} from '../src/content/landscape'
import {loadSources} from '../src/content/load'
import {gateCrossings} from '../src/view/gateCrossings'

import {surfaceFor} from '../src/content/surface'
import {gateIsland,islandAt,islandFloor} from '../src/content/gateIsland'
import {addGateIsland,retireGateIsland} from '../src/view/grounds/gateIsland'
import {RoadPlanner} from '../src/systems/roadPlanner'
import {World} from '../src/kernel/world'
import {ready} from '../src/kernel/physics'

await ready()
const def=compile(loadSources('campus'),'campus'),atlas=def.atlas!,s=surfaceFor(def)!

test('Yuezhou junction / every stripe stays on its own asphalt, clear of medians and gate apron',()=>{
  const pages=new SpatialPages(atlas,'.'),road:Triangle[]=[]
  for(const ref of pages.near(-132,475,22)){
    if(ref.level!==0)continue
    for(const {part,position:p,ink} of pages.blocks(ref)){
      const [count,x,,z,step,material]=part
      if(material!==0)continue
      const vertex=(j:number)=>new Vector3(x+step*p[j],0,z+step*p[j+2])
      for(let i=0;i<count;i++){
        const k=i*12
        if(ink[k+3]!==5||!streetAsphalt.includes((ink[k]<<16)+(ink[k+1]<<8)+ink[k+2]))continue
        road.push(new Triangle(vertex(i*9),vertex(i*9+3),vertex(i*9+6)))
      }
    }
  }
  let bars=0
  for(const [x,z,gap,swap,m] of gateCrossings){
    for(const offset of gap?[-gap,gap]:[0])for(let i=-3;i<=3;i++){
      // Invert the shader frame. Sample both ends, the centre and edges.
      for(const u of [-.24,0,.24])for(const v of [-1.85,0,1.85]){
        const a=offset+i+u,dx=(a-v*m)/(1+m*m),dz=(v+a*m)/(1+m*m)
        const p=new Vector3(x+(swap?dz:dx),0,z+(swap?dx:dz))
        assert(Math.abs(p.x+132)<20&&Math.abs(p.z-475)<22)
        assert(road.some(t=>t.containsPoint(p)),`stripe outside road at ${p.x}, ${p.z}`)
      }
      bars++
    }
  }
  assert.equal(bars,49)
})

test('Yuezhou junction / retire only the original low bed on all three WSP tiers',()=>{
  const pages=new SpatialPages(atlas,'.'),counts=[0,0,0]
  for(const ref of pages.near(-134.23,522.22,4))for(const block of pages.blocks(ref)){
    const {part:[,x,,z,step],position:before}=block,after=before.slice()
    retireGateIsland(s,ref.page,block.chunk,after)
    if(before.every((v,i)=>v===after[i]))continue
    for(let j=0;j<before.length;j+=9){
      if(before.subarray(j,j+9).every((v,k)=>v===after[j+k]))continue
      counts[ref.level]++
      for(let k=j;k<j+9;k+=3){
        assert(Math.hypot(x+step*before[k]+134.23,z+step*before[k+2]-522.22)<2.86)
        assert(after[k]===after[j]&&after[k+1]===after[j+1]&&after[k+2]===after[j+2])
      }
    }
  }
  assert.deepEqual(counts,[12,384,746])
})

test('Yuezhou junction / rebuilt island shares its rim with Rapier and leaves all four approaches open',()=>{
  const {x,z,r}=gateIsland,site=islandAt(s)!,stage=new Group()
  addGateIsland(s,stage,new MeshBasicMaterial())
  assert.equal(stage.children.length,1)
  const w=new World(def,true)
  try{
    const g=w.physics,road=new RoadPlanner(s)
    g.ensure([x,site.top,z])
    for(let i=0;i<44;i++){
      const a=(i+.5)*Math.PI/22,u=x+(r-.18)*Math.cos(a),v=z+(r-.18)*Math.sin(a)
      const hit=g.support([u,site.top,v],.06,.1)
      assert(hit?.id.startsWith(islandFloor)&&Math.abs(hit.y-site.top)<.003)
      assert.equal(s.levels(u,v).length,1)
      assert(site.top-s.height(u,v)>.25&&site.top-s.height(u,v)<.34)
    }
    assert(s.levels(-134.23,522.22).every(q=>q.id.startsWith('surface.ground.')))
    for(const riding of [false,true]){
      assert(!road.allowed(road.roads.cell(x,z),{riding}))
      for(const [a,b,c,d] of [[-138,455,-138,502],[-127,502,-127,455],[-159,480,-103,484],[-103,476,-159,480]]){
        const plan=road.route([a,s.height(a,b),b],[c,s.height(c,d),d],{riding})!
        assert(plan&&plan.startGap<2&&plan.endGap<2)
        for(let i=1;i<plan.points.length;i++){
          const [u,,v]=plan.points[i-1],p=plan.points[i],dx=p[0]-u,dz=p[2]-v
          const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz||1)))
          assert(Math.hypot(u+t*dx-x,v+t*dz-z)>r+.3)
        }
      }
    }
  }finally{w.dispose()}
})
