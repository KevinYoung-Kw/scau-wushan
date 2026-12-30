// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {SpatialPages} from '../src/adapters/mapGeometryPages'
import {groundProjection} from '../src/adapters/mapGroundProjection'
import {seatFourthUnderlay} from '../src/view/grounds/fourthFixtures'

test('Teaching 4 / the buried path and grass do not cut through either foot or the apron',t=>{
  const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!,atlas=def.atlas!
  const pages=new SpatialPages(atlas,'.'),page='595642edea0d8482'
  const ref=pages.locate({page,chunk:3,sourceFace:234})
  const project=groundProjection(atlas,s,ref.bounds)
  let changed=0,exposed=0,leaks=0,edges=0
  const east=(x:number,z:number)=>x-791.53+(z-577.18)*.53/32.12
  for(const {chunk,fragment,part,position,ink} of pages.blocks(ref)){
    if(!(ink instanceof Uint8Array))continue
    const layer=project(chunk,fragment,part,position,ink)
    if(!(layer.installed instanceof Float32Array)||!(layer.ink instanceof Uint8Array))continue
    const [,x,y,z,q]=part,col=layer.ink
    const p=layer.installed.slice(),base=layer.installed
    seatFourthUnderlay('another-site',part,p,col)
    assert.deepEqual(p,base)
    seatFourthUnderlay(page,part,p,col)
    const again=p.slice()
    seatFourthUnderlay(page,part,again,col)
    assert.deepEqual(again,p)
    for(let i=0,k=0;i<p.length;i+=9,k+=12){
      const grass=col[k]===153&&col[k+1]===183&&col[k+2]===97&&col[k+3]===4
      const path=col[k]===170&&col[k+1]===148&&col[k+2]===122&&col[k+3]===0
      for(let j=i;j<i+9;j+=3){
        assert.equal(p[j],base[j]);assert.equal(p[j+2],base[j+2])
        if(p[j+1]===base[j+1])continue
        const v=z+p[j+2]*q,d=east(x+p[j]*q,v)
        assert((grass||path)&&d>=0&&d<8&&v>=552.65&&v<=628.68)
        assert(p[j+1]<base[j+1]&&y+p[j+1]*q<-.85)
        changed++
      }
      if(!grass&&!path)continue
      // Inspect the full edge at the boundary, including edges whose
      // vertices both land outside the thin strip of visible leakage.
      for(let j=i;j<i+9;j+=3){
        const a=z+p[j+2]*q,u=east(x+p[j]*q,a)
        if(u<0)continue
        for(let n=i;n<i+9;n+=3){
          const b=z+p[n+2]*q,v=east(x+p[n]*q,b)
          if(n===j?u>=8.3:v>0||v===u)continue
          const f=n===j?0:u/(u-v),along=a+(b-a)*f
          if(along<553.04||along>628.52)continue
          const at=(r:Float32Array)=>y+q*(r[j+1]+(r[n+1]-r[j+1])*f)
          if(at(base)>-.84999)exposed++
          if(at(p)>-.84999)leaks++
          edges++
        }
      }
    }
  }
  t.diagnostic([edges+' probes',changed+' covered vertices',exposed+' original breaches',leaks+' remaining'].join(', '))
  assert(changed>0&&exposed>40)
  assert.equal(leaks,0)
})
