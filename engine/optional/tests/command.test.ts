// SPDX-License-Identifier: MIT
import {before,test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const load=createRequire(import.meta.url)

before(()=>load('../command/src/testSimulation.cjs').prepare())
test('command / map anchors, frame stalls and proportional zoom',()=>{
  load('../command/src/verifyZoom.cjs')
})
test('command / crowded route retries, manual priority and emergency exits',()=>{
  load('../command/src/verifyFootRetry13.cjs')
})
test('command / campus orders, sector handover and scoring locks',()=>{
  load('../command/src/verifyContinuity13.cjs')
})
test('command / command hierarchy and own-team visibility',()=>{
  load('../command/src/verifyCommand13.cjs')
})
test('command / worker stalls, stale replies and actual timeouts',()=>{
  load('../command/src/verifyWorker13.cjs')
})
test('command / shared tickets, sector time bank and contested final objective',()=>{
  load('../command/src/verifyQuickBalance13.cjs')
})

test('command / mounted terrain, connected deployments, matching saves and stale layers',()=>{
  return load('../command/src/verifyGrade13.cjs')
})

test('command / smooth camera travel and persistent soldier appearance',()=>{
  return load('../command/src/verifyCameraContinuity.cjs')
})

test('command / prime audio silently, retry on interaction and release on exit',()=>{
  load('../command/src/verifyAudioStartup.cjs')
})

test('command / hand the regional shader scheduler back to the campus',()=>{
  const {guardSiteLinks}=load('../command/src/warm.js')
  const prime=async()=>{},sites={prime},view={landscape:{sites}}
  const release=guardSiteLinks(view)
  assert.equal(sites.prime,undefined)
  release()
  assert.equal(sites.prime,prime)
  assert.equal(guardSiteLinks({...view,software:true}),undefined)
  assert.equal(sites.prime,prime)
  const again=guardSiteLinks(view)
  const newer=async()=>{}
  sites.prime=newer
  again()
  assert.equal(sites.prime,newer)
  assert.equal(guardSiteLinks({}),undefined)
})

test('command / individual stance, cover, squad bounds and vehicle detours',()=>{
  return load('../command/src/verifyActor14.cjs')
})
test('command / spacing under contention, corner exits and narrow passages',()=>{
  return load('../command/src/verifyCrowd14.cjs')
})
test('command / loaded routes, priority, queue persistence and blocked lanes',()=>{
  return load('../command/src/verifyFlow14.cjs')
})
test('command / split objectives, garrisons and contested sector transitions',()=>{
  return load('../command/src/verifyDirector14.cjs')
})
test('command / instanced soldier poses, detail transitions and bounds',()=>{
  return load('../command/src/verifyRender14.cjs')
})
test('command / worker snapshots, interpolation and bounded backlog',()=>{
  return load('../command/src/verifyChannel14.cjs')
})
test('command / visibility, collision and simulation consistency',()=>{
  return load('../command/src/verifyTick14.cjs')
})
test('command / vehicle footprints, obstacles and final gate approaches',()=>{
  return load('../command/src/verifyGates14.cjs')
})
test('command / retain track detail and release its index',()=>{
  load('../command/src/verifyTrackDetails.cjs')
})
test('command / precompile instanced campus paint without adding scene objects',()=>{
  return load('../command/src/verifyWarm14.cjs')()
})
