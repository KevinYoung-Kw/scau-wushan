// SPDX-License-Identifier: GPL-3.0-only
// Capture all support candidates rather than interpreting hidden ground as
// the road through an underpass. Positions and heights here are in local m.
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import type {Vec} from '../../../src/content/schema'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {mapWay} from '../../../src/ui/mapGeometry'

const [output,physicsFile]=process.argv.slice(2)
if(!output)throw Error('Usage: node --import tsx scripts/inspection/gedtm/grade.ts samples.json [physics.json]')
const d=compile(loadSources('campus'),'campus'),s=surfaceFor(d)!,g=s.roads!
if(!s.datum)throw Error('Missing grade correction')
const q=(v:number)=>Math.round(v*1e5)/1e5
const ids=new Map<string,number>()
const index=(s:string)=>{if(!ids.has(s))ids.set(s,ids.size);return ids.get(s)!}
const roads=g.meta.roads.map(w=>{
 const [id,name,width,kind,line]=mapWay(w,d.paths,s)
 const rows:[number,number,number,number,number,number,unknown,number,number,number,number|null,number[][]][]=[]
 let distance=0
 function inspect(x:number,z:number,r:number){
   const k=g.cell(x,z),step=g.walk?.stairs?.get(k)
   const levels=s.levels(x,z).map(h=>[index(h.id),q(h.y)])
   const y=g.upper(x,z)??s.roadHeight(x,z)
   rows.push([q(r),q(x),q(z),q(s.height(x,z)),q(y),q(s.datum!.offset(x,z)),
      g.crossingAt(x,z)??null,+s.isWet(x,z),g.cost[k],g.walkCost(k),step?q(step[1]):null,levels])
 }
 inspect(...line[0],0)
 for(let i=1;i<line.length;i++){
   const [a,b]=line[i-1],[u,v]=line[i]
   const len=Math.hypot(u-a,v-b),steps=Math.ceil(len)
   for(let j=1;j<=steps;j++)inspect(a+(u-a)*j/steps,b+(v-b)*j/steps,distance+len*j/steps)
   distance+=len
 }
 return {id,name,width,kind,distance,rows}
})
// Use the same exterior approach and replacement exclusions as entries/walk.ts.
// This yields an independent height check if a walking replay is unavailable.
type Entry={row:number,key:string,index:number,status:string,category:string,
  route:{centers:Vec[],outside:[number,number],halfDepth:number}}
const entries=JSON.parse(gunzipSync(readFileSync('content/authoring/structures/entrances.json.gz')).toString()).items as Entry[]
const replaced=s.layers?.cuts?.renewal?.entries??[]
const withdrawn=new Set(replaced.map(e=>e.row))
const entrances=entries.filter(e=>e.status==='exterior'&&!withdrawn.has(e.row)).map(e=>{
 const {centers,outside,halfDepth}=e.route,last=centers.at(-1)!
 const x=last[0]+outside[0]*(halfDepth+.94),z=last[2]+outside[1]*(halfDepth+.94)
 return {id:'campus.plot.'+e.key+'.entry-'+e.index,row:e.row,category:e.category,
   door:centers[0],approach:[x,s.height(x,z),z]}
})
writeFileSync(output,JSON.stringify({version:d.version,zero:s.datum.zero,columns:[
 'chainage','x','z','ground','planner','offset','crossing','wet','cost','walkCost','stair','levels'],ids:[...ids.keys()],roads,entrances,replaced,
 paths:d.paths.map(({id,points})=>({id,points})),districts:g.meta.districts}))
console.log(d.version,roads.length,roads.reduce((n,r)=>n+r.rows.length,0))

// Supplement missing analytic surfaces with resident physics, including
// multiple coincident floors around the stadium. Never select by height alone.
if(physicsFile){
 await ready()
 const world=new World(d,true)
 const hits:Record<string,[number,[string,number][]][] >={}
 try{
   for(const r of roads){
     const out:[number,[string,number][]][]=[]
     for(const [j,[,x,z,,h,,,,,,,levels]]of r.rows.entries()){
       if(levels.length&&r.kind!=='steps'&&Math.abs(x-115)>160&&
          !['755197934.0','613986259.0','283585449.0','653664023.0','865860595.0',
            '613986273.0','854396418.0','854396419.0','442162171.0','856284160.0'].includes(r.id))continue
       world.physics.refresh([x,h,z])
       const cols:[string,number][]=[]
       let limit=10
       for(let i=0;i<7;i++){
         const v=world.physics.support([x,h,z],limit,5,['player',...cols.map(t=>t[0])])
         if(!v||v.y<h-4)break
         cols.push([v.id,q(v.y)])
         limit=v.y-h-.015
       }
       out.push([j,cols])
     }
     if(out.length)hits[r.id]=out
   }
   writeFileSync(physicsFile,JSON.stringify(hits))
 }finally{world.dispose()}
}
