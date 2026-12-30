// SPDX-License-Identifier: GPL-3.0-only
// Snapshot the map that the two clients actually draw, including replacements
// of older parcels, the viaduct, the island walk and the eleven wet basins.
import {readFileSync,writeFileSync} from 'node:fs'
import {compileAtlas} from '../../../src/content/compileAtlas'
import {gardenParts} from '../../../src/content/gardenPavilions'
import {WaterField} from '../../../src/content/water'
import {mapWay,shoreline} from '../../../src/ui/mapGeometry'
import type {WorldDef} from '../../../src/content/schema'
import {treeID,treePoint} from '../../../src/adapters/treeIdentity'
import {gateCrossings} from '../../../src/view/gateCrossings'
const path=process.argv[2]
if(!path)throw Error('Usage: node --import tsx scripts/inspection/gedtm/installed.ts output.json')
const read=(name:string)=>JSON.parse(readFileSync(name,'utf8'))
const {surface:s}=compileAtlas('content/campus/atlas.json'),r=s.roads!.meta
const water=new WaterField(read('content/campus/hydrology.json'))
const paths:WorldDef['paths']=read('content/packs/campus.district.paths.json').paths
const roads=r.roads.map(way=>mapWay(way,paths,s))
const basins=water.bodies.map(b=>({id:b.id,name:b.name,rings:shoreline(b)}))
const gardens=gardenParts(s).map(({name,plan,top})=>({name,plan,top}))
const roofIntersections=[],missingRoots=[]
for(const entries of s.forest.values())for(const i of entries){
  const [x,y,z,w,h]=s.trees.subarray(i,i+5)
  if(!treePoint(s,treeID(x,z)))missingRoots.push(i/6)
  for(const {id,y:level} of s.levels(x,z))
    if(id.includes('roof')&&level>y+.5&&level<=y+h)
      roofIntersections.push({row:i/6,x,y,z,w,h,id,level})
}
const data={roads,basins,gardens,gateCrossings,roofIntersections,missingRoots}
writeFileSync(path,JSON.stringify(data))
console.log({roads:roads.length,basins:basins.length,gardens:gardens.length,roots:s.trees.length/6,
  roofIntersections:roofIntersections.length,missingRoots:missingRoots.length})
