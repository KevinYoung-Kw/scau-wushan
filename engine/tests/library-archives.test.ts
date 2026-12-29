// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {look} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'

// Each run starts on a real floor, 3.6 m from the frame or pier centre.
// Jump just before the sill. Check every tick, including the airborne arc.
function attempt(w:World,x:number,y:number,z:number,dx:number,dz:number){
  const yaw=look([x,y,z],[x+dx,y,z+dz]),tag=[x,y,z].join(',')
  w.request({type:'debug.pose',p:[x,y+.18,z],yaw,pitch:0},'debug')
  w.request({type:'move',forward:0,right:0})
  w.advance(41)
  assert.ok(w.actor.grounded&&Math.abs(w.actor.p[1]-y)<.09,tag)
  w.request({type:'look',yaw,pitch:0})
  w.request({type:'move',forward:1,right:0})
  const progress=()=>(w.actor.p[0]-x)*dx+(w.actor.p[2]-z)*dz
  let jumped=false,peak=y,reach=0
  for(let i=0;i<185;i++){
    if(!jumped&&progress()>=2.54)w.request({type:'jump'})
    for(const e of w.step()){
      if(e.type==='actor.jumped')jumped=true
      assert.notEqual(e.type,'actor.recovered',tag)
    }
    peak=Math.max(peak,w.actor.p[1])
    reach=Math.max(reach,progress())
  }
  assert.ok(jumped&&peak>y+.8&&reach>2.7,tag+' never challenged the sill')
  assert.ok(reach<3.45,tag+' crossed the facade at '+reach)
}

test('library annexes / archive glazing and west wing brick corners stop a running jump',async()=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'),true)
  try{
    // Archives, both south and north bays, including the upper galleries.
    attempt(w,-472.195,5.13,-86.169,.20142,.9795)
    attempt(w,-468.766,9.03,-86.874,.20142,.9795)
    attempt(w,-475.186,12.88,-100.718,-.20142,-.9795)
    attempt(w,-471.072,5.18,-101.564,-.20142,-.9795)
    // Information building, west wall and its two south-facing returns.
    attempt(w,-558.282,4.45,31.583,-.97918,.20298)
    attempt(w,-554.653,4.45,49.091,-.97918,.20298)
    attempt(w,-558.191,4.45,47.088,.20298,.97918)
    attempt(w,-546.492,4.45,44.663,.20298,.97918)
  }finally{w.dispose()}
})
