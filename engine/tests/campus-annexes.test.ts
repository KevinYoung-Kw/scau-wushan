// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {compileAtlas} from '../src/content/compileAtlas'
import {campusAnnexes} from '../src/content/campusAnnexes'
import {gardenParts,gardenSites} from '../src/content/gardenPavilions'
import {addGardenPavilions} from '../src/view/grounds/gardenPavilions'
import {SpatialPages} from '../src/adapters/mapGeometryPages'
import {groundProjection} from '../src/adapters/mapGroundProjection'
import {treeID,treeOrigins,treePoint,registeredTree} from '../src/adapters/treeIdentity'
import type {WorldDef} from '../src/content/schema'

const {meta,surface:s}=compileAtlas('content/campus/atlas.json')
const plots=JSON.parse(readFileSync('content/campus/plots.json','utf8'))
const def={id:'campus',atlas:meta,entities:plots.map((plot:{id:string})=>({id:plot.id,plot}))} as WorldDef

test('Building 4 / add three halls and tower only on the original campus survey',()=>{
  const profiles=campusAnnexes(def)
  assert.deepEqual(profiles.map(p=>p.length),[72,72,72,8])
  for(const ring of profiles){
    const datum=s.datum!.offset(...ring[0])
    for(const [x,z] of ring)assert(Math.abs(s.datum!.offset(x,z)-datum)<1e-6)
  }
  assert.equal(campusAnnexes({...def,entities:[]}).length,0)
  assert.equal(campusAnnexes({...def,id:'other'}).length,0)
  assert.equal(campusAnnexes({...def,atlas:{...meta,source:'changed'}}).length,0)
  // The eastern amphitheatre uses a revised shell. Check all control
  // points against the published 3D source with its own sampling interval.
  const pages=new SpatialPages(meta,'.')
  const targets=profiles.flat().map(([x,z])=>({x,z,d2:Infinity}))
  for(const ref of pages.near(738,578,120)){
    if(ref.level!==0)continue
    for(const {position:p,part:[,cx,cy,cz,step]} of pages.blocks(ref)){
      for(let i=0;i<p.length;i+=3){
        const x=cx+p[i]*step,y=cy+p[i+1]*step,z=cz+p[i+2]*step
        if(y<=0||x<660||x>802||z<540||z>616)continue
        for(const q of targets){
          if(Math.abs(q.x-x)<.3)q.d2=Math.min(q.d2,(q.x-x)**2+(q.z-z)**2)
        }
      }
    }
  }
  for(const q of targets)assert(q.d2<.26**2,JSON.stringify(q))
})
test('Garden pavilions / the visible steps and posts use the actual dry contact faces',()=>{
  const stage=new T.Group(),material=new T.MeshBasicMaterial()
  addGardenPavilions(s,stage,material)
  assert.equal(stage.children.length,2)
  for(const [i,{x,z,node,name}] of gardenSites.entries()){
    const {plan,top,points}=gardenParts(s)[i]
    const mesh=stage.children[i] as T.Mesh
    assert.equal(mesh.name,name)
    const positions=mesh.geometry.getAttribute('position')
    assert.equal(positions.count,mesh.geometry.getAttribute('ink').count)
    const seen=new Set<string>()
    for(let k=0;k<positions.array.length;k+=9)seen.add(positions.array.slice(k,k+9).join())
    assert.equal(positions.array.length,points.length)
    const datum=s.datum!.offset(x,z)
    for(let k=0;k<points.length;k+=3)assert(Math.abs(s.datum!.offset(points[k],points[k+2])-datum)<1e-6)
    const levels=s.levels(x,z)
    assert.equal(levels.length,1)
    assert(levels[0].id.includes('garden-floor-'+node)&&Math.abs(levels[0].y-top)<.00001)
    const pages=s.pages.get(s.cell(x,z))!.filter(q=>q.kind.endsWith('-'+node))
    assert.equal(pages.length,2)
    for(const page of pages){
      const faces=s.triangles(page)
      for(let j=0;j<faces.length;j+=9)assert(seen.has(faces.subarray(j,j+9).join()))
    }
    for(let k=0;k<plan.length;k++){
      const [a,b]=plan[k],[u,v]=plan[(k+1)%8]
      for(let j=0;j<=20;j++){
        const e=a+(u-a)*j/20,n=b+(v-b)*j/20
        assert(!s.isWet(e,n)&&s.height(e,n)<top-.21)
      }
    }
    mesh.geometry.dispose()
  }
  material.dispose()
})
test('Roof clearance / old, published and current tree addresses identify the same live trunk',()=>{
  for(const [row,old,published] of [
    [477,treeID(-1079.6,-207.5),treeID(-1080.67,-206.77)],
    [8525,treeID(-1109.5,-209.3),treeID(-1110.72,-207.78)],
    [3635,treeID(1207.9,-617.5),treeID(1207.9,-617.5)]
  ] as const){
    const [x,y,z]=s.trees.slice(6*row,6*row+3),live=treeID(x,z)
    assert.notEqual(live,published)
    assert.equal(treeOrigins(s).get(row)?.id,published)
    for(const id of [old,published,live]){
      assert.equal(registeredTree(s,id),row)
      assert.deepEqual(treePoint(s,id),[x,y,z])
    }
    assert(!s.isWet(x,z)&&Math.abs(y-s.height(x,z))<1e-5)
    assert(s.levels(x,z).every(q=>q.id.startsWith('surface.ground.')))
    assert(s.forest.get(s.cell(x,z))!.includes(6*row))
    assert.equal([...s.forest.values()].flat().filter(v=>v===6*row).length,1)
    for(let j=0;j<s.trees.length;j+=6)if(j!==6*row)
      assert(Math.hypot(s.trees[j]-x,s.trees[j+2]-z)>5)
  }
})

test('Huashan / displaced parcels, eaves and roof contacts share one elevation',()=>{
  const fitted=JSON.parse(readFileSync('src/content/fittedPlots.json','utf8'))
  const contacts=new Set([...s.pages.values()].flat())
  for(const {key,shape} of fitted){
    const [u,v]=shape[0][0][0],height=s.datum!.offset(u,v)
    for(const [x,z] of shape.flat(2))assert.ok(Math.abs(s.datum!.offset(x,z)-height)<1e-6,key)
    if(!['c5925f29','43508609','10658186'].includes(key.slice(0,8)))continue
    const pts=shape.flat(2),xs=pts.map((p:number[])=>p[0]),zs=pts.map((p:number[])=>p[1])
    let count=0
    for(const row of contacts)if(row.kind.endsWith('-'+key)&&/^architecture-(roof|edge)-/.test(row.kind)){
      const p=s.triangles(row)
      for(let i=0;i<p.length;i+=3){
        const x=p[i],z=p[i+2]
        assert.ok(x>Math.min(...xs)-1.2&&x<Math.max(...xs)+1.2,key+' x '+x)
        assert.ok(z>Math.min(...zs)-1.2&&z<Math.max(...zs)+1.2,key+' z '+z)
        assert.ok(s.pages.get(s.cell(x,z))?.includes(row),row.key+' tile '+x+','+z)
        count++
      }
    }
    assert.ok(count>30,key)
  }
})

test('Roof clearance / original soil fans still replay under the relocated planting',()=>{
  const pages=new SpatialPages(meta,'.'),survey=s.west!.survey
  let blocks=0
  for(const i of [477,8525,3635]){
    const k=6*i,x=survey.trees[k],z=survey.trees[k+2]
    assert(survey.forest.get(survey.cell(x,z))?.includes(k))
    assert.equal([...survey.forest.values()].flat().filter(v=>v===k).length,1)
    for(const ref of pages.near(x,z,3)){
      if(ref.level!==0)continue
      const project=groundProjection(meta,s,ref.bounds)
      for(const b of pages.blocks(ref))if(b.ink instanceof Uint8Array){
        project(b.chunk,b.fragment,b.part,b.position.slice(),b.ink.slice())
        blocks++
      }
    }
  }
  assert(blocks>0)
})
