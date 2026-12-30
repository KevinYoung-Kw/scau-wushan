// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {campusDatum as chart} from '../src/content/campusDatum'
import manifest from '../src/content/campusDatumGrid.json'
import type {Vec} from '../src/content/schema'

const read=(name:string)=>JSON.parse(readFileSync(name,'utf8'))
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)
test('GEDTM30 / reference, installed revision, metre units, finite values and per-axis grade limits',()=>{
  const ref=readFileSync('../src/campus/terrain74/inputs/terrain74/refs/gedtm30-v1.2.tif')
  assert.equal(createHash('sha256').update(ref).digest('hex'),manifest.gedtm)
  assert.equal(read('content/campus/atlas.json').source,chart.source)
  const v=chart.values
  assert.equal(v.length,chart.rows*chart.cols)
  let min=0,max=0
  for(let k=0;k<v.length;k++){
    if(k%chart.cols)assert(Math.abs(v[k]-v[k-1])<.16001)
    if(k>=chart.cols)assert(Math.abs(v[k]-v[k-chart.cols])<.16001)
    min=Math.min(min,v[k]);max=Math.max(max,v[k])
  }
  assert(min< -2&&max>1)
  near(chart.offset(-1e4,-1e4),v[0])
  near(chart.offset(1e4,1e4),v.at(-1)!)
})
test('GEDTM30 / attached building outlines, installed district floors and level water sheets remain rigid',()=>{
  let count=0
  for(const b of read('content/campus/plots.json')){
    const [a,c]=b.shape[0][0][0],d=chart.offset(a,c)
    for(const [x,z] of b.shape.flat(2))near(chart.offset(x,z),d)
    count++
  }
  assert.equal(count,574)
  const sites=read('content/authoring/districts/index.json').sites
  for(const {bounds:[[x,,z],[u,,v]]} of sites){
    const d=chart.offset(x,z)
    for(let i=x;i<=u;i+=1.5)for(let j=z;j<=v;j+=1.5)near(chart.offset(i,j),d)
  }
  assert.equal(sites.length,60)
  let sheets=0
  for(const {p:[x,,z],water,name} of read('content/campus/hydrology.json')){
    if(name==='水道')continue
    const [a,,b]=water.faces[0][0],d=chart.offset(x+a,z+b)
    for(const [u,,v] of water.faces.flat())near(chart.offset(x+u,z+v),d)
    sheets++
  }
  assert.equal(sheets,9)
})
test('GEDTM30 / all columns preserve contact, headroom and underwater depth and round-trip to the same save',()=>{
  for(let z=chart.z;z<=832;z+=7.7)for(let x=chart.x;x<=1600;x+=8.3){
    const a:Vec=[x,-5,z],b:Vec=[x,4.17,z]
    const q=chart.project(a),t=chart.project(b)
    near(t[1]-q[1],9.17);near(chart.local(q)[1],a[1])
    near(chart.describe(a).metres,q[1]+36.13)
    near(chart.rise(x,z,.4,2.2),-chart.rise(x,z,.4+Math.PI,2.2))
  }
})
test('GEDTM30 / bridge joints and wheel grade, slope and length are expressed in the same chart',()=>{
  const p:Vec=[-409,4,-145],q:Vec=[-409,4,-149]
  const a=chart.project(p),b=chart.project(q)
  near(chart.rise(-409,-147,0,4),(b[1]-a[1])/4)
  near(chart.length([p,q]),Math.hypot(4,b[1]-a[1]))
  near(Math.hypot(...chart.normal(p[0],p[2],[0,1,0])),1)
  const deck=chart.offset(309,484)
  for(let i=309;i<=558;i++)near(chart.offset(i,484),deck)
  for(const p of read('content/campus/locations.json')){
    const a=chart.describe(p.p)
    near((a.longitude-113.353)*102400,p.p[0])
    near((23.16-a.latitude)*110750,p.p[2])
  }
})
