// SPDX-License-Identifier: MIT
// Build with the actual world, including contact layers and fixed entities.
// Do not keep a second, frozen copy of the school just for the test suite.
const assert=require('node:assert/strict')
const {unpackCampus}=require('./campusCodec.js')
const {physics}=require('./physical.js')
const {installInfantry}=require('./infantry.js')
const {terrain,routeFiles,matchesInfantry}=require('./terrainRevision.js')
const {exercise}=require('./sim.js')
const {linePoints,gates}=require('./breakthrough.js')
const {layout}=require('./campusLayout.js')

exports.prepare=async()=>{
 const {compile}=await import('../../../src/content/compiler.ts')
 const {loadSources}=await import('../../../src/content/load.ts')
 const {communityInputs}=await import('../../../src/content/community.ts')
 const {buildTerrain}=await import('../tools/terrain.mjs')
 const def=compile([...loadSources('campus'),...communityInputs('..')],'campus')
 // Exercise the reduced build too. The regular build uses the checked plate.
 const {data,nav,paths,tables,report,image}=await buildTerrain(def)
 const {scenario}=tables
 Object.assign(terrain,tables)
 linePoints.splice(0,linePoints.length,...scenario.linePoints)
 gates.splice(0,gates.length,...scenario.gates)
 Object.assign(layout,scenario.layout)
 // Only this private test buffer is changed. The old header probes the
 // lattice at 13 by 11 m intervals, so it misses this one-cell edit.
 const raw=unpackCampus(data),cells=new DataView(raw.buffer,raw.byteOffset).getUint32(24,true)
 const k=32+4*cells+1
 raw[k]^=255
 const stale=routeFiles(raw,paths)
 raw[k]^=255
 assert.equal(stale.paths,null)
 assert.equal(matchesInfantry(stale.attach({}),nav),false)
 const damaged=Uint8Array.from(paths)
 damaged[damaged.length-1]^=1
 const fresh=routeFiles(raw,damaged)
 assert.equal(fresh.matched,true)
 assert.equal(fresh.paths,null)
 const target=fresh.attach({})
 assert.equal(matchesInfantry(target,nav),true)
 const mixed=Uint8Array.from(nav)
 mixed[40]^=1
 assert.equal(matchesInfantry(target,mixed),false)
 const P=installInfantry(physics(raw,paths),nav)
 assert.equal(P.infantryStats?.nodes,report.nodes)
 Object.assign(exports,exercise(P),{def,P,report,image})
}
