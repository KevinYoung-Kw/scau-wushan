// SPDX-License-Identifier: MIT
import {before,test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const load=createRequire(import.meta.url)

before(()=>load('../command/src/testSimulation.cjs').prepare())
test('command / map anchors, frame stalls and proportional zoom',()=>{
  load('../command/src/verifyZoom.cjs')
})
test('command / headless authority has no dependency cycles or imports from the host',()=>{
  load('../command/src/verifyBoundary16.cjs')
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
test('command / live seats survive checkpoint transfer, frame batching and a different host clock',()=>{
  load('../command/src/verifyHandoff16.cjs')(load('../command/src/testSimulation.cjs'))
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

test('command / march orders, replay checkpoints and the seat record',()=>{
  load('../command/src/verifyDesk15.cjs')
  load('../command/src/verifyShortReturn15.cjs')
  load('../command/src/verifyCornerExit15.cjs')
  load('../command/src/verifyMarchWatch15.cjs')
  load('../command/src/verifyAdmission15.cjs')
  load('../command/src/verifyResume15.cjs')
})
test('command / observer distance, camera occlusion and public order receipts',()=>{
  load('../command/src/verifyObserver15.cjs')
  load('../command/src/verifyStep15.cjs')
  load('../command/src/verifyEdgeDeparture15.cjs')
  load('../command/src/verifyForeground15.cjs')
  load('../command/src/verifySolar15.cjs')
  load('../command/src/verifyAccount15.cjs')
  load('../command/src/verifyTrace15.cjs')
})
test('command / personal space, approaching ranks and a narrow turnout',()=>{
  load('../command/src/verifyStaging15.cjs')
  load('../command/src/verifyRelief15.cjs')
  load('../command/src/verifyJunction15.cjs')
  load('../command/src/verifyThrough15.cjs')
  load('../command/src/verifyCrossing15.cjs')
  load('../command/src/verifyPocket15.cjs')
  load('../command/src/verifyRimYield15.cjs')
  load('../command/src/verifyVacate15.cjs')
  load('../command/src/verifyMarch15.cjs')
  load('../command/src/verifyDrop15.cjs')
  load('../command/src/verifyTightYield15.cjs')
  load('../command/src/verifyDelayedPass15.cjs')
  load('../command/src/verifySpacing15.cjs')
  load('../command/src/verifyShortBend15.cjs')
  load('../command/src/verifyBodyBrake15.cjs')
  load('../command/src/verifyReturnRetry15.cjs')
  load('../command/src/verifyCornerStep15.cjs')
  load('../command/src/verifyAlt15.cjs')
  load('../command/src/verifyEdgeShoulder15.cjs')
  load('../command/src/verifySweep15.cjs')
})
test('command / stalled corners, contact spacing and public warning responses',()=>{
  return load('../command/src/verifyContact15.cjs')
})
test('command / per-foot contact on steps, ramps and during a prone turn',()=>{
  return load('../command/src/verifyCoverMotion15.cjs')
})
test('command / deformation and planted boots on moving and stopped rigs',()=>{
  return load('../command/src/verifyMotion15.cjs')
})
test('command / equipment continuity, posture and visible reactions',()=>{
  return load('../command/src/verifyWardrobe15.cjs')
})
test('command / full roster identity in the vehicle pool and number stencils',()=>{
  return load('../command/src/verifyIdentity16.cjs')
})
test('command / impact placement, field memory, mist and contact budgets',()=>{
  return load('../command/src/verifyEffects15.cjs')
})
test('command / positional audio, paused clock and listener visibility',()=>{
  return load('../command/src/verifySound15.cjs')
})
test('command / delegate to first infantry contact and review the opening',()=>{
  return load('../command/src/verifyOpening15.cjs')()
})
test('command / section review, resource carry and campaign retry',()=>{
  load('../command/src/verifyReview15.cjs')
  load('../command/src/verifyFork15.cjs')
  load('../command/src/verifyCampaignDuty15.cjs')
  load('../command/src/verifyMember15.cjs')
  load('../command/src/verifyWorkWatch15.cjs')
  load('../command/src/verifyDefence15.cjs')
  load('../command/src/verifyCampaign15.cjs')
})
test('command / release transient warmup materials and keep stable renderer bindings',()=>{
  return load('../command/src/verifyWarm15.cjs')()
})

test('command / mission receipts, handover and deterministic stages',()=>{
  load('../command/src/verifyAuthority16.cjs')
})
test('command / atomic route changes and saved resumable searches',()=>{
  load('../command/src/verifyRoute16.cjs')
})
test('command / closed crossing, alternative street and command continuity',()=>{
  load('../command/src/verifyCrossing16.cjs')
})
test('command / construction orders keep their destination within reach of the assigned crew',()=>{
  load('../command/src/verifyWorkReach16.cjs')
})
test('command / ordered ray groups preserve seams, horizon crossings and room-specific openings',()=>{
  load('../command/src/verifyRayField16.cjs')
})
test('command / a vehicle stuck turning may rejoin its unchanged transfer after a swept approach',()=>{
  load('../command/src/verifyVehicleGate16.cjs')
})
test('command / queued vehicles reuse an exit only after the lead has cleared it',()=>{
  load('../command/src/verifyBranch16.cjs')
})
test('command / walking and driving respect moving hulls, turns and restored contacts',()=>{
  load('../command/src/verifyVehiclePeople16.cjs')
})
test('command / walking beside a stopped vehicle with a wall at the shoulder',()=>{
  load('../command/src/verifyVehicleShoulder16.cjs')
})
test('command / turning gear checks displaced members and swept hull clearance',()=>{
  load('../command/src/verifyVehicleGear16.cjs')
})
test('command / vehicle acquisition, physical recipients and the public lock line',()=>{
  load('../command/src/verifyFireControl16.cjs')
})
test('command / honour individual locks and re-evaluate visible members within a fixed budget',()=>{
  load('../command/src/verifyMemberAim16.cjs')
})
test('command / hold verified cover during a warning, with priority for physical contact',()=>{
  load('../command/src/verifyHaltCover16.cjs')
})
test('command / ground warning direction, actual footprint and alert click identity',()=>{
  load('../command/src/verifyAlert16.cjs')
})
test('command / reinforcement clearance for both walkers and rotating hulls',()=>{
  load('../command/src/verifyVehicleArrival16.cjs')
})
test('command / walk along a stationary vehicle that still has an active order',()=>{
  load('../command/src/verifyVehicleTangent16.cjs')
})
test('command / validate the whole side step before claiming a passing place',()=>{
  load('../command/src/verifyPassingLeg16.cjs')
})
test('command / blocked turns and two-way physical corner recovery',()=>{
  load('../command/src/verifyPivot16.cjs')
})
test('command / queued vehicles test open routes beside a stationary column',()=>{
  load('../command/src/verifyColumn16.cjs')
})
test('command / short reverse entries respect queue priority without taking over recovery',()=>{
  load('../command/src/verifyDeparture16.cjs')
})
test('command / vehicle negotiation, abort and exact resume',()=>{
  load('../command/src/verifyMeeting16.cjs')
})
test('command / shared corridors, independent actors and retained waypoints',()=>{
  load('../command/src/verifyCorridor16.cjs')
})
test('command / entrances paced by the actual returning members',()=>{
  load('../command/src/verifyMixedTail16.cjs')
})
test('command / short merging files and pressure-sensitive right of way',()=>{
  load('../command/src/verifyMerge16.cjs')
})
test('command / stalled circular waits keep manual and opposite-lane priority',()=>{
  load('../command/src/verifyCycle16.cjs')
})
test('command / an obstructing guard can yield locally without abandoning its order',()=>{
  load('../command/src/verifyEdgePost16.cjs')
})
test('command / oncoming groups try a legal bypass without skipping an order',()=>{
  load('../command/src/verifyFootGate16.cjs')
})
test('command / do not redirect a passing file into an oncoming narrow approach',()=>{
  load('../command/src/verifyApproach16.cjs')
  load('../command/src/verifyActors16.cjs')
})
test('command / returning actors brake for the next shoulder, not through a wall',()=>{
  load('../command/src/verifyReturnBrake16.cjs')
})
test('command / leave the approach to an automatic halt clear',()=>{
  load('../command/src/verifyGuardLane16.cjs')
})
test('command / opposing walkers clear the shoulder and leave room to return',()=>{
  load('../command/src/verifyYield16.cjs')
})
test('command / private sentry bypass, interruptions and saved steps',()=>{
  load('../command/src/verifySentry16.cjs')
})
test('command / rules compatibility, reserves and asymmetric outcomes',()=>{
  load('../command/src/verifyBalance16.cjs')
})
test('command / opponent difficulty, both seats, old saves and room parity',()=>{
  load('../command/src/verifySeat16.cjs')
})
test('command / saved rules prime the original seats from compact journals',()=>{
  load('../command/src/verifySaveEntry16.cjs')
})
test('command / pressure, relief, occupancy and private observations',()=>{
  load('../command/src/verifyRelief16.cjs')
})
test('command / seat-private intent and reasons in the roster',()=>{
  load('../command/src/verifyRoster16.cjs')
})
test('command / first matching campus finish and all material bodies are preserved',()=>{
  const {surfaceSwitch}=load('../command/src/surfaceSwitch16.js')
  const {fragment}=load('../../src/view/campusMaterials.ts') as {fragment:string}
  const routed=surfaceSwitch(fragment) as string
  const declaration=/    int wsFinishKind=(.*);\n/
  const select=declaration.exec(routed)
  assert.ok(select)
  const tests=Array.from(select[1].matchAll(/\(([^()]+)\)\?(\d+):/g))
  assert.equal(tests.length,9)
  tests.forEach((m,i)=>assert.equal(+m[2],i))
  assert.ok(select[1].endsWith(':9'))
  const original=routed.replace(declaration,'')
    .replace(/^(?:    }\n)?    if\(wsFinishKind==(\d+)\)\{/gm,(_,n)=>{
      if(+n===tests.length)return '    }else{'
      return '    '+(+n?'}else ':'')+'if('+tests[+n][1]+'){'
    })
  assert.equal(original,fragment)
  assert.equal(surfaceSwitch(routed),routed)
  for(const change of ['k==4.||k==12.','k==4.&&k==7.','k<4.']){
    const changed=fragment.replace('}else if(k==4.||k==7.||k==8.||k==9.){','}else if('+change+'){')
    assert.notEqual(changed,fragment)
    assert.equal(surfaceSwitch(changed),changed)
  }
})
test('command / keep all original fixture contributions in the bounded shader loop',()=>{
  const {fixtureLoop16}=load('../command/src/surfaceSwitch16.js')
  const {fragment}=load('../../src/view/campusMaterials.ts') as {fragment:string}
  const routed=fixtureLoop16(fragment) as string
  const limit='for(int i=0;i<min(fixtureCount,24);i++){\n'
  assert.ok(routed.includes(limit))
  assert.equal(routed.replace(limit,'for(int i=0;i<24;i++){\n    if(i>=fixtureCount)break;\n'),fragment)
  assert.equal(fixtureLoop16(routed),routed)
  for(const word of ['uniform int fixtureCount;', 'fixtureBase[24]', 'fixtureRadii[24]', 'i>=fixtureCount']){
    const changed=fragment.replace(word,'future')
    assert.notEqual(changed,fragment)
    assert.equal(fixtureLoop16(changed),changed)
  }
})
test('command / bounded campus streaming without changing model geometry',()=>{
  return load('../command/src/verifyCampusStream16.cjs')()
})
test('command / defer the aerial composite until all image tiles are available',()=>{
  return load('../command/src/verifyPlate16.cjs')()
})
test('command / fade only foreground lamp fittings and restore shared campus materials',()=>{
  return load('../command/src/verifyFixture16.cjs')()
})
test('command / camera continuity, nearest teammate, stable course and explicit focus',()=>{
  load('../command/src/verifyFollow16.cjs')
})
test('command / resident paving, grass slopes, altitude bands and streamed support',()=>{
  load('../command/src/verifyFrontage16.cjs')
})
test('command / public room setup and campaign separation',()=>{
  load('../command/src/verifyRoomSetup16.cjs')
})
test('command / bounded audio preparation and teardown',()=>{
  return load('../command/src/verifyAudio16.cjs')
})
