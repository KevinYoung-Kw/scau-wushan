// SPDX-License-Identifier: GPL-3.0-only
// Snapshot the installed bed AFTER signed road, entry and district revisions.
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {mapWay} from '../../../src/ui/mapGeometry'
import {surfaceFor} from '../../../src/content/surface'

const folder=process.argv[2]
if(!folder)throw Error('Usage: node --import tsx scripts/inspection/gedtm/sample.ts output-directory')
mkdirSync(folder,{recursive:true})
const def=compile(loadSources('campus'),'campus')
const s=surfaceFor(def)!,{x,z,step}=s.shape
const data=new Int16Array(s.grid.length)
for(let j=0,k=0;j<s.rows;j++)for(let i=0;i<s.cols;i++,k++){
  data[k]=Math.round(100*s.height(x+i*step,z+j*step))
}
writeFileSync(join(folder,'bed.bin'),data)
writeFileSync(join(folder,'wet.bin'),s.wet)
writeFileSync(join(folder,'gaps.bin'),s.gaps)
writeFileSync(join(folder,'trees.bin'),s.trees)
const roads=s.roads!.meta.roads.map(way=>mapWay(way,def.paths,s))
writeFileSync(join(folder,'roads.json'),JSON.stringify(roads))
const h={x,z,step,cols:s.cols,rows:s.rows,version:def.version,source:def.atlas?.source}
writeFileSync(join(folder,'frame.json'),JSON.stringify(h))
console.log(h)
