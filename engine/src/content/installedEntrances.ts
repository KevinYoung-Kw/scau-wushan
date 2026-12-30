// SPDX-License-Identifier: MIT
import type {Entity} from './schema'

// The original footprint index predates these district packs. They in
// turn require campus.world, so creating a hard reverse pack dependency
// would be a cycle. Resolve only mounted exterior anchors, using the
// signed parcel IDs in content/authoring/districts/index.json. Keep all
// historical shortcuts and omit corridors, roofs and unrelated floors.
const installed:ReadonlyMap<string,readonly string[]>=new Map([
  ['205502513',['maker18.north','maker18.south']],
  ['205485826',['tianjiabing.entry']],
  ['614119183',['archives.entry']],
  ['614119185',['infobldg.entry']],
  ['1159609634',['qilin37.entry','qilin37.yard']],
  ['1159609635',['qilin35.entry']],
  ['1159609636',['qilin31.entry']],
  ['1159609637',['qilin32.entry']],
  ['1159609638',['qilin40.entry']],
  ['1159609640',['qilin36.entry']],
  ['383469182',['house14.arrival','house14.east']],
  ['383469184',['twelve.entry']],
  ['857432476',['thirteen.entry']],
  ['613936877',['ys8.arrival']],
  ['1147537340',['tianhe.arrival']],
  ['1154193763',['hospital.entry']]
])

export function entranceIds(e:Entity,defs:ReadonlyMap<string,Entity>):readonly string[]{
  const p=e.plot
  if(!p)return []
  const reviewed=installed.get(p.key)
  if(!reviewed||e.id!=='campus.plot.'+p.key)return p.entries
  const active:string[]=[]
  for(const suffix of reviewed){
    const asset=suffix.split('.')[0]
    const anchor=defs.get('district.'+suffix)
    if(defs.get('district.'+asset)?.view?.asset===asset&&anchor?.anchor?.travel&&
       !anchor.tags?.includes('interior')&&!p.entries.includes(anchor.id))active.push(anchor.id)
  }
  return active.length?[...active,...p.entries]:p.entries
}
