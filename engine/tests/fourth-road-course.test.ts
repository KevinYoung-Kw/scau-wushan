// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {fourthVisual,hasFourth} from '../src/content/fourthCourt'
import {SpatialPages} from '../src/adapters/mapGeometryPages'
import {groundProjection} from '../src/adapters/mapGroundProjection'
import {roadCells} from '../scripts/campus/roadCells'
import {roadCourses} from '../src/view/grounds/roadCourses'
import {transferredFace} from '../src/view/sourceRanges'

// These are the three L1 pages rejected on arrival from Taishan Road.
// Each first face is also published on an L0 road strip at long range.
// Verify the native donor, the retired copy and the installed strip against
// the real atlas and in-memory build packets. No prebuilt site is needed.
test('Teaching 4 / retire signed road faces before moving the three shared course draws',async t=>{
  const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!,atlas=def.atlas!
  assert(hasFourth(s))
  const files=new Map<string,ArrayBuffer>()
  const plan=roadCells(def,raw=>{
    const id='campus/courses.'+files.size+'.gz'
    files.set(id,new Uint8Array(raw).buffer)
    return id
  })!
  const courses=roadCourses(atlas,s,plan,async key=>files.get(key)!)!
  const pages=new SpatialPages(atlas,'.'),material=new T.MeshBasicMaterial()
  t.after(()=>material.dispose())
  let checked=0
  for(const [page,chunk] of [['905a268cd0852897',11],['13cbf0019aaa2b2e',32],['0f47990266ffde92',0]] as const){
    const ref=pages.locate({page,chunk,sourceFace:0})
    const {fragment,part,position,ink}=pages.blocks(ref)[chunk]
    assert(ink instanceof Uint8Array)
    const project=groundProjection(atlas,s,ref.bounds)
    const live=project(chunk,fragment,part,position.slice(),ink.slice())
    const retire=courses.donor(page,await courses.load(page))!
    const stamp=page+'/'+chunk
    // Keep validation strict. An already relocated donor is stale.
    assert.throws(()=>retire(chunk,fragment,part,live.installed.slice(),live.ink,live.parents),
      new RegExp('Stale road corner '+stamp+'/0'))
    retire(chunk,fragment,part,live.position,live.ink,live.parents)
    const retired=fourthVisual(s,part,live.position)
    for(let k=3;k<9;k++)assert.equal(retired[k],retired[k%3],stamp+' duplicate donor')

    const ordinal=atlas.pages.indexOf(ref.bounds)
    const owners=plan.packets.flatMap(p=>p.rows.filter(row=>row.slice(3).includes(ordinal)))
    assert.equal(owners.length,1)
    const host=atlas.pages[owners[0][0]][11],parts=await courses.load(host)
    const strip=courses.attach(host,material,parts,fourthVisual)!
    const g=strip.mesh.geometry,attr=g.getAttribute('position')
    const point=new T.Vector3()
    let offset=0,found=0
    for(const source of parts!){
      for(let i=0;i<source.faces.length;i+=5,offset++){
        if(source.page!==page||source.chunk!==chunk)continue
        const face=source.faces[i]
        assert.deepEqual(transferredFace(g,offset),{page,chunk,fragment,sourceFace:source.faces[i+1]})
        if(face===0)found++
        for(let k=0;k<3;k++){
          point.fromBufferAttribute(attr,offset*3+k).applyMatrix4(strip.mesh.matrix)
          assert(strip.box.containsPoint(point),stamp+' invisible host corner')
          const a=face*9+k*3
          const error=Math.hypot(point.x-part[1]-part[4]*live.installed[a],
            point.y-part[2]-part[4]*live.installed[a+1],point.z-part[3]-part[4]*live.installed[a+2])
          assert(error<.0001,stamp+' shifted host corner '+error)
          checked++
        }
      }
    }
    assert.equal(offset,strip.count)
    assert.equal(found,1,stamp+' first face must be published once')
    g.dispose()
  }
  t.diagnostic(checked+' transferred road corners agree with the mounted foreground')
})
