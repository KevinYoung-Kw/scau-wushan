// SPDX-License-Identifier: GPL-3.0-only
// Copy this script into the same directory of the old checkout and run it
// with just an output path. Pass that report as the second path on the new
// checkout. Positions are local game metres unless explicitly in chart.
import {readFileSync,writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import type {Vec} from '../../../src/content/schema'
import {dist} from '../../../src/kernel/math'
import {ready} from '../../../src/kernel/physics'
import {World} from '../../../src/kernel/world'

const [file,baseline]=process.argv.slice(2)
if(!file)throw Error('Usage: node --import tsx scripts/inspection/gedtm/arrivals.ts output.json [baseline.json]')
const limits={ticks:30,tail:10,drift:.01,offset:.06,change:.001}
const round=(v:number)=>+v.toFixed(5)
const corrected=new Set(['district.dingying.gable','district.sichuang36.front','district.sichuangfood.front',
  'district.huarui.entry','district.ruting.west','district.ruting.east','east.south','campus.gate'])
type Row={id:string,p:Vec,live?:Vec,to:Vec,stable:boolean,ok:boolean,installedOk?:boolean,offset:number,drift:number}
function compare(rows:Row[],path:string){
  const before=JSON.parse(readFileSync(path,'utf8')) as {version:string,limits:typeof limits,rows:Row[]}
  for(const key of ['ticks','tail','drift','offset'] as const)
    if(before.limits[key]!==limits[key])throw Error('Incompatible baseline '+key)
  const old=new Map(before.rows.map(r=>[r.id,r]))
  if(!old.size||old.size!==before.rows.length)throw Error('Invalid baseline destinations')
  const added:string[]=[],warnings:string[]=[],resolved:string[]=[],changed:string[]=[]
  const adjusted=[],unexpected:string[]=[]
  let maxChange=0,maxOtherChange=0
  for(const r of rows){
    const a=old.get(r.id)
    if(!a){added.push(r.id);continue}
    old.delete(r.id)
    const shift=dist(a.to,r.to)
    maxChange=Math.max(maxChange,shift)
    if(shift>limits.change)changed.push(r.id)
    if(corrected.has(r.id)){
      // The south gate follows its moved bollards. The other seven
      // destinations have vertically adjusted supports.
      adjusted.push({id:r.id,oldLive:a.live??a.p,live:r.live,from:a.to,to:r.to,shift:round(shift),
        dy:round(r.to[1]-a.to[1]),installedOk:r.installedOk})
      if(r.installedOk&&!a.ok)resolved.push(r.id)
      if(!r.installedOk)warnings.push(r.id)
      continue
    }
    maxOtherChange=Math.max(maxOtherChange,shift)
    if(shift>limits.change||dist(a.p,r.p)>limits.change||
       a.live&&r.live&&dist(a.live,r.live)>limits.change)unexpected.push(r.id)
    if((a.ok&&!r.ok)||(a.stable&&!r.stable)||(a.installedOk&&!r.installedOk)||
       r.offset>Math.max(a.offset,limits.offset)+limits.change||
       r.drift>Math.max(a.drift,limits.drift)+limits.change)warnings.push(r.id)
    if(!a.ok&&r.ok)resolved.push(r.id)
  }
  return {version:before.version,added,missing:[...old.keys()],warnings,resolved,changed,adjusted,
    unexpected,maxChange:round(maxChange),maxOtherChange:round(maxOtherChange)}
}
await ready()
const def=compile(loadSources('campus'),'campus'),w=new World(def,true)
try{
  // The original campus has no datum API. A candidate compared to a
  // baseline must always have both the API and an installed correction.
  const physics=w.physics as typeof w.physics & {
    stream?:{data:{datum?:{offset:(x:number,z:number)=>number}}}
    elevation?(p:Vec):{offset:number,metres:number,support?:{id:string,metres:number}|null}|undefined
  }
  const datum=physics.stream?.data.datum
  const localOnly=typeof physics.elevation!=='function'&&!datum
  if(!datum&&(!localOnly||baseline))throw Error('No campus elevation data on candidate')
  w.advance(limits.ticks)
  // World may put the live marker on newer paving, leaving the shared
  // catalogue alone. landing() adds clearance before the first physics tick.
  const anchors=new Map(w.anchors.map(e=>[e.id,e]))
  const rows=def.entities.filter(e=>e.anchor?.travel).map(({id,p})=>{
    const anchor=anchors.get(id)!,live=anchor.p,landing=w.landing(anchor).p
    const events=w.run({type:'travel',id})
    const moved=events.some(e=>e.type==='actor.travelled'&&e.target===id)
    const first:Vec=[...w.actor.p]
    let ref:Vec=[...w.actor.p],drift=0,air=0
    for(let i=1;i<=limits.ticks;i++){
      events.push(...w.step())
      if(i===limits.ticks-limits.tail)ref=[...w.actor.p]
      if(i>limits.ticks-limits.tail){
        drift=Math.max(drift,dist(ref,w.actor.p))
        if(!w.actor.grounded)air++
      }
    }
    const {grounded,p:to}=w.actor
    const stable=!air&&drift<=limits.drift
    const offset=dist(p,to),liveOffset=dist(live,to)
    // Probe the same local floor independently. Escalate a changed support
    // identity or gap even if the actor itself remained grounded.
    const foot=physics.probe(to).support,elevation=physics.elevation?.(to)
    const rise=datum?.offset(to[0],to[2])??0,shift=36.13+rise
    const error=foot&&elevation?.support&&foot.id===elevation.support.id?
      Math.max(Math.abs(elevation.offset-rise),Math.abs(elevation.metres-to[1]-shift),
        Math.abs(elevation.support.metres-foot.y-shift),
        Math.abs((elevation.metres-elevation.support.metres)-(to[1]-foot.y))):null
    const chart=localOnly?undefined:{offset:elevation?.offset,metres:elevation?.metres,localY:foot?.y,
      support:elevation?.support?.metres,error}
    const issues=events.filter(e=>e.type==='command.rejected'||(e.subject==='player'&&
      ['actor.recovered','actor.blocked','water.entered'].includes(e.type)))
      .map(e=>[e.type,e.data?.reason??e.target])
    const passed=moved&&grounded&&stable&&!issues.length
    return {id,p,live,landing,first:first.map(round),to:to.map(round) as Vec,moved,grounded,stable,
      ok:passed&&offset<=limits.offset,installedOk:passed&&liveOffset<=limits.offset,air,drift:round(drift),
      offset:round(offset),dy:round(to[1]-p[1]),liveOffset:round(liveOffset),dyLanding:round(to[1]-landing[1]),
      settle:round(to[1]-first[1]),support:foot?.id,gap:foot?round(to[1]-foot.y):null,chart,issues}
  })
  if(!rows.length)throw Error('No travel destinations')
  const failed=rows.filter(r=>!r.ok)
  const hard=rows.filter(r=>!r.moved||!r.grounded||r.issues.length)
  const invalid=rows.filter(r=>r.chart&&(r.chart.error===null||!(r.chart.error<=1e-7)))
  const unsettled=localOnly?[]:[...corrected].filter(id=>!rows.find(r=>r.id===id)?.installedOk)
  const comparison=baseline?compare(rows,baseline):undefined
  const summary={total:rows.length,moved:rows.filter(r=>r.moved).length,grounded:rows.filter(r=>r.grounded).length,
    stable:rows.filter(r=>r.stable).length,failed:failed.length,maxOffset:Math.max(...rows.map(r=>r.offset)),
    installedFailed:rows.filter(r=>!r.installedOk).length,maxLiveOffset:Math.max(...rows.map(r=>r.liveOffset)),
    localOnly,unsettled,invalidElevation:invalid.length,maxError:localOnly?null:Math.max(...rows.map(r=>r.chart?.error??0)),
    maxDrift:Math.max(...rows.map(r=>r.drift)),maxAbsDy:Math.max(...rows.map(r=>Math.abs(r.dy))),hard:hard.length}
  writeFileSync(file,JSON.stringify({version:def.version,limits,summary,comparison,rows})+'\n',{flag:'wx'})
  console.log(def.version,summary,comparison??'baseline')
  for(const r of failed)console.log(r.id,r.offset,r.liveOffset,r.drift,r.issues)
  for(const r of invalid)console.log('elevation',r.id,r.chart)
  if(hard.length||invalid.length||unsettled.length||comparison&&(comparison.warnings.length||
    comparison.missing.length||comparison.added.length||comparison.unexpected.length))process.exitCode=1
}finally{w.dispose()}
