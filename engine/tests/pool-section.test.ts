// SPDX-License-Identifier: MIT
import test from 'node:test'
import * as T from 'three'
import {mapWay} from '../src/ui/mapGeometry'
import {addPoolSection} from '../src/view/grounds/gardenPavilions'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {poolInside,poolLower,poolUpper,poolSection,poolOutline} from '../src/content/poolSection'

const d=compile(loadSources('campus'),'campus'),s=surfaceFor(d)!
const section=poolSection(s)!
test('NQ-016 / both slabs, no surviving soil contact inside, grade preserved outside',()=>{
  assert(section&&section.excavated>1000&&section.piers.length===16)
  assert(section.points.length%9===0&&section.points.length*4===section.ink.length*3)
  const alt=s.datum!.offset(100,505)+.10
  let check=0,inside=0
  for(let z=502.31;z<556;z+=1.5)for(let x=-68.37;x<48;x+=1.5){
    const layers=s.levels(x,z),has=poolInside(x,z)
    if(has){
      assert(layers.some(t=>t.id.startsWith('surface.pool-upper.')&&Math.abs(t.y+s.datum!.offset(x,z)-alt)<1e-5),x+','+z)
      assert(layers.some(t=>t.id.startsWith('surface.pool-lower.')&&Math.abs(t.y-poolLower)<1e-5))
      assert(!layers.some(t=>/^surface\.(ground|pool-grade)\./.test(t.id)))
      inside++
    }else{
      assert(layers.some(t=>/^surface\.(ground|pool-grade)\./.test(t.id)&&Math.abs(t.y-s.height(x,z))<.003),x+','+z)
    }
    check++
  }
  for(const [x,z,b,t] of section.piers){
    assert(b<s.height(x,z)&&t>s.height(x,z))
  }
  console.log('pool survey',{check,inside,cut:section.excavated,faces:section.points.length/9})
})
test('NQ-016 / exterior on the low side is exposed, east is buried, north walk is not cut',()=>{
  const west=s.height(-65,502.3),east=s.height(12,503.4)
  assert(poolLower<west&&west<poolUpper-1&&east>west+1)
  for(let i=0;i<poolOutline.length;i++){
    const [x,z]=poolOutline[i],[u,v]=poolOutline[(i+1)%poolOutline.length]
    for(let j=0;j<100;j++){
      const a=x+(u-x)*j/100,b=z+(v-z)*j/100
      assert(s.height(a,b)>poolLower)
      assert(s.levels(a,b).some(p=>Math.abs(p.y-s.height(a,b))<.005))
    }
  }
  console.log({west,east})
})
test('NQ-016 / lower hall is below grade and upper level flush with competition hall in Rapier',async()=>{
  await ready()
  const w=new World(d,true)
  try{
    function surface(x:number,z:number,y:number,key:string){
      w.physics.refresh([x,y,z])
      const t=w.physics.support([x,y,z],.22,.85,['player'])
      assert(t&&t.id.startsWith(key),JSON.stringify({x,z,y,key,t}))
      return t.y+s.datum!.offset(x,z)
    }
    const ref=surface(100,505,.10,'arena.floor')
    for(const [x,z] of [[-60,510],[-54,505],[-39,520],[0,511],[15,533],[35,548]]){
      const high=surface(x,z,poolUpper,'surface.pool-upper.')
      const low=surface(x,z,poolLower,'surface.pool-lower.')
      assert(Math.abs(high-ref)<.002&&Math.abs(high-low-4.91)<.002)
    }
    console.log('competition 1F and pool upper datum',ref+36.13)
  }finally{w.dispose()}
})

test('NQ-016 / renderer includes the exposed lower wall and gallery foundations',()=>{
  const stage=new T.Group(),paint=new T.MeshBasicMaterial(),part=poolSection(s)!
  addPoolSection(s,stage,paint)
  assert.equal(stage.children.length,1)
  const mesh=stage.children[0] as T.Mesh
  const pos=mesh.geometry.getAttribute('position')
  assert.equal(mesh.name,part.name)
  assert.equal(pos.count,mesh.geometry.getAttribute('ink').count)
  assert.deepEqual(pos.array,Float32Array.from(part.points))
  mesh.geometry.dispose()
  paint.dispose()
})

test('NQ-016 / the two mapped walks join at the end of the north gallery',()=>{
  const g=s.roads!
  const lines=['1492101754.0','1492101765.0'].map(id=>{
    const src=g.meta.roads.find(r=>r[0]===id)!
    const line=mapWay(src,d.paths,s)
    assert.equal(mapWay(src,d.paths),src)
    assert.notEqual(line,src)
    assert.deepEqual(line[4].at(-1),src[4].at(-1))
    return line[4]
  })
  const [main,branch]=lines
  assert(main.some(([x,z])=>x===branch[0][0]&&z===branch[0][1]))
  assert(main.some(([x,z])=>x===42.38&&z>498&&z<500))
  for(let x=20;x<=48;x++){
    const k=g.cell(x,499)
    assert(g.walkCost(k)>0,'no gallery walk at '+x)
    assert(!s.isWet(x,499))
  }
})
