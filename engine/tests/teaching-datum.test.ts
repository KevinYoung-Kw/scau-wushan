// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {fourthPlan,hasFourth} from '../src/content/fourthCourt'
import {compileAtlas} from '../src/content/compileAtlas'
import {campusDatum as chart} from '../src/content/campusDatum'

// These sections cross the actual two stair flights and both paved levels.
// The 2.86 m difference is the original architectural model's design rise.
// A DEM sample under a building or this raised pavement is not a floor.
const sections=[552,554,556,558,560,562,564,566,568,570,571,605,607,609,611,613,615,617,619,621]
const treads=(start:number)=>Array.from({length:9},(_,i)=>start+.38*i+.166)
const xline=[797.915,...treads(798.06),802.19,...treads(803.16),806.83,818.2]

test('Teaching 4 / original tread rises survive the final elevation transform on both stair flights',()=>{
  const {surface:s}=compileAtlas('content/campus/atlas.json')
  assert(s.datum)
  const origin=chart.offset(771.81,587.21)
  assert(hasFourth(s))
  for(const originalZ of sections){
    const levels=xline.map(originalX=>{
      const [x,z]=fourthPlan(originalX,originalZ)
      const a=s.levels(x,z).find(l=>l.id.startsWith('surface.relief-steps-205381523.'))
      assert(a,'missing teaching court support at '+[x,z])
      const y=s.datum!.project([x,a.y,z])[1]
      assert(Math.abs(y-a.y-origin)<1e-6,'sheared tread at '+[x,z])
      return y
    })
    assert(Math.abs(levels[0]-levels[20]-2.86)<.001)
    assert(Math.abs(levels[0]-levels[10]-1.43)<.001)
    assert(Math.abs(levels[20]-levels[21])<.001)
    for(let i=1;i<=20;i++){
      const rise=levels[i-1]-levels[i]
      assert(rise>.12&&rise<.17,'bad support increment '+[i,originalZ,rise])
    }
  }
})

test('Teaching 4 / linked lab plinth, clock tower, gallery, halls and classroom share a rigid datum',()=>{
  const d=chart.offset(771.81,587.21)
  const same=(x:number,z:number)=>assert(Math.abs(chart.offset(x,z)-d)<1e-6,'different vertical origin at '+[x,z])
  for(const [x,z] of [[769.76,493.26],[804.6,494.1],[805,526.15],[770.13,544.21],
    [674.88,551.95],[698.47,574.47],[732.4,579.2],[771.81,587.21],[743,611]]){
    same(x,z)
  }
  for(let x=630;x<=806;x+=.5)same(x,558.64)
  for(let z=550.16;z<=622.84;z+=.5){
    same(818.25+(z-569.4)*.0089,z)
    same(822.98,z)
  }
})
