// SPDX-License-Identifier: MIT
import {Vector3} from 'three'
import type {Cmd} from '../kernel/protocol'
import type {World} from '../kernel/world'
import type {View} from '../view/scene'
import type {HUD} from '../ui/hud'
import {clamp,forward,wave} from '../kernel/math'
import {isSeason,seasons,type Season} from '../systems/weather'
import {enterWorld} from './entry'

export const MAP_X_MIN=-1565
export const MAP_X_MAX=1565
export const MAP_Y_MIN=-797
export const MAP_Y_MAX=1117

// Matches tools/fieldwork/common.py CAMPUS_XY_BOUNDS (-1600, -900, 1700, 1300)
// covering all 5 campus perimeter roads (north to 1218.25 m, south to -843.26 m).
export const TELEPORT_X_MIN=-1600
export const TELEPORT_X_MAX=1700
export const TELEPORT_Y_MIN=-900
export const TELEPORT_Y_MAX=1300

const MIN_MINUTES=450
const MAX_MINUTES=1380
const DEFAULT_MINUTES=600
export const DEFAULT_PITCH_DEG=-4
export const DEFAULT_PITCH_RAD=DEFAULT_PITCH_DEG*Math.PI/180
const MIN_PITCH_RAD=-1.25
const MAX_PITCH_RAD=1.12
const MIN_PITCH_DEG=MIN_PITCH_RAD*180/Math.PI
const MAX_PITCH_DEG=MAX_PITCH_RAD*180/Math.PI
const DEFAULT_EYE_HEIGHT=1.6
const THROTTLE_MS=100
const POS_EPS=0.25
const YAW_EPS_DEG=1.5
const PITCH_EPS_DEG=1.5
const FOV_EPS_DEG=1.0
const MAX_EXIT_STEPS=400
const STYLE_ID='wushan-streetview-style'

const EMBED_CSS=`
html[data-embed="streetview"] #place,
html[data-embed="streetview"] #quick,
html[data-embed="streetview"] #guide,
html[data-embed="streetview"] #goal,
html[data-embed="streetview"] #radar,
html[data-embed="streetview"] #keys,
html[data-embed="streetview"] #status,
html[data-embed="streetview"] #score,
html[data-embed="streetview"] #interaction,
html[data-embed="streetview"] #vehicle-title,
html[data-embed="streetview"] .look-intro,
html[data-embed="streetview"] #play::before,
html[data-embed="streetview"] #play::after{
  display:none!important
}
`

export type TeleportPayload={
  x:number
  y:number
  yaw_deg:number
  pitch_deg?:number
  season?:Season
  hour?:number
  first_person?:boolean
}

export type StreetviewPose={
  type:'wushan.streetview.pose'
  x:number
  y:number
  z:number
  yaw_deg:number
  pitch_deg:number
  fov_deg:number
}

export type StreetviewControl='pause'|'resume'

export type StreetviewProgress={
  type:'wushan.streetview.progress'
  pct:number
  text:string
}

export type StreetviewBootOptions={
  warmCast:boolean
  warmApproach:boolean
  settleCast:boolean
  yieldBeforeCompile:boolean
}

export function isStreetviewEmbedParams(params:URLSearchParams):boolean{
  return params.get('embed')==='streetview'
}

export function isStreetviewEmbedActive(params:URLSearchParams,win?:{parent?:unknown}):boolean{
  const target=win??(typeof window==='undefined'?undefined:window)
  return isStreetviewEmbedParams(params)&&!!target?.parent&&target.parent!==target
}

/** Build a normalized wushan.streetview.progress message with pct clamped to 0..100. */
export function buildStreetviewProgress(pct:number,text:string):StreetviewProgress{
  const clamped=isFiniteNumber(pct)?clamp(Math.floor(pct),0,100):0
  return {
    type:'wushan.streetview.progress',
    pct:clamped,
    text:typeof text==='string'?text:'',
  }
}

/** Return startup warmup options for streetview embed vs normal launch. */
export function streetviewBootOptions(active:boolean):StreetviewBootOptions{
  return active
    ?{warmCast:false,warmApproach:false,settleCast:false,yieldBeforeCompile:true}
    :{warmCast:true,warmApproach:true,settleCast:true,yieldBeforeCompile:false}
}

export type StreetviewCameraView={
  first:boolean
  orbit?:View['orbit']
  lookBehind?:boolean
  frame?:(dt:number,fraction?:number)=>void
}

export type StreetviewBridge={
  tick:()=>void
  dispose:()=>void
}

const isFiniteNumber=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)

const angleDiffDeg=(a:number,b:number)=>((a-b+540)%360+360)%360-180

/** Convert mathematical CCW angle (0=East, 90=North, 180=West, -90=South)
 * to clockwise compass bearing (0=North, 90=East, 180=South, 270=West). */
export function mapYawToCompassDeg(yawDeg:number):number{
  return ((90-yawDeg)%360+360)%360
}

/** Convert mathematical CCW angle (degrees) to engine yaw (radians),
 * matching entry.ts postcard() and kernel/math.ts forward(). */
export function mapYawToEngineYaw(yawDeg:number):number{
  return wave(-mapYawToCompassDeg(yawDeg)*Math.PI/180)
}

/** Convert Three.js world forward direction (fx, fy, fz) to external map
 * yaw (CCW degrees, 0=East, 90=North) and pitch (degrees). */
export function worldDirToMapYawPitch(dir:readonly [number,number,number]):{yaw_deg:number;pitch_deg:number}{
  const [fx,fy,fz]=dir
  const len=Math.hypot(fx,fy,fz)
  const nfy=len>0?clamp(fy/len,-1,1):0
  return {
    yaw_deg:Math.atan2(-fz,fx)*180/Math.PI,
    pitch_deg:Math.asin(nfy)*180/Math.PI,
  }
}

/** Convert vertical camera FOV (degrees) and aspect ratio to horizontal FOV (degrees). */
export function verticalToHorizontalFovDeg(vfovDeg:number,aspect:number):number{
  const safeAspect=isFiniteNumber(aspect)&&aspect>0?aspect:1
  const vRad=clamp(vfovDeg,1,179)*Math.PI/180
  return 2*Math.atan(Math.tan(vRad/2)*safeAspect)*180/Math.PI
}

/** Return true when pose moved, rotated (yaw or pitch), or changed FOV beyond telemetry thresholds. */
export function poseChanged(prev:StreetviewPose|undefined,next:StreetviewPose):boolean{
  if(!prev)return true
  const moved=Math.hypot(next.x-prev.x,next.y-prev.y)
  const turned=Math.abs(angleDiffDeg(next.yaw_deg,prev.yaw_deg))
  const pitched=Math.abs(next.pitch_deg-prev.pitch_deg)
  const zoomed=Math.abs(next.fov_deg-prev.fov_deg)
  return moved>POS_EPS||turned>YAW_EPS_DEG||pitched>PITCH_EPS_DEG||zoomed>FOV_EPS_DEG
}

export type TeleportPrepWorld={
  actor:Pick<World['actor'],'riding'|'seated'|'transition'>
  run:(cmd:Cmd)=>unknown
  step:()=>unknown
  binRide?:{seat?:unknown}
  movement?:Pick<NonNullable<World['movement']>,'ridingLocal'|'driver'|'transfer'|'exitRide'>
  physics?:Pick<World['physics'],'setRiding'|'reserve'>
  state?:{vehicles?:Record<string,{cartSeat?:unknown}>}
}

function drainTransition(w:TeleportPrepWorld){
  let steps=0
  while((w.actor.transition||w.movement?.transfer?.())&&steps<MAX_EXIT_STEPS){
    w.step()
    steps++
  }
}

/** Gracefully exit any active riding, seating or mount/sit transition before
 * issuing enterWorld()/visit, so teleport is never rejected with dismount-first,
 * stand-first or in-transition. */
export function prepareActorForTeleport(w:TeleportPrepWorld):void{
  const a=w.actor
  if(a.transition||w.movement?.transfer?.()){
    const t=a.transition
    if(t&&(t.kind==='mount'||t.kind==='sit')&&!t.reversing){
      w.run({type:'cancel'})
    }
    drainTransition(w)
  }
  if(a.riding||w.binRide?.seat||w.movement?.ridingLocal?.()||w.movement?.driver?.()){
    w.run({type:'dismount'})
    drainTransition(w)
  }
  if(a.seated){
    w.run({type:'stand'})
    drainTransition(w)
  }
  // Fallback if an obstructed exit or moving shuttle prevented graceful exit:
  // clear remaining occupancy/transition so teleport always succeeds.
  if(a.transition){
    const t=a.transition
    a.transition=null
    if(t.kind==='sit'||t.kind==='stand')w.physics?.reserve(t.host,false)
    w.physics?.setRiding(false)
  }
  if(a.seated){
    const host=a.seated.host
    a.seated=null
    w.physics?.reserve(host,false)
    w.physics?.setRiding(false)
  }
  if(a.riding){
    const id=a.riding
    a.riding=null
    const vehicle=w.state?.vehicles?.[id]
    if(vehicle&&'cartSeat' in vehicle)delete vehicle.cartSeat
    w.physics?.setRiding(false)
  }
}

/** Build a #here_... fragment (without leading '#') compatible with entry.ts postcard().
 * Accepts coordinates across the full campus basemap (TELEPORT_* bounds) and clamps them
 * into entry.ts postcard() limits (MAP_* bounds) while rejecting clearly invalid inputs. */
export function buildHereFragment(opts:{
  x:number
  y:number
  yaw_deg:number
  season?:Season
  hour?:number
}):string|undefined{
  if(!isFiniteNumber(opts.x)||!isFiniteNumber(opts.y)||!isFiniteNumber(opts.yaw_deg))return
  if(opts.x<TELEPORT_X_MIN||opts.x>TELEPORT_X_MAX||opts.y<TELEPORT_Y_MIN||opts.y>TELEPORT_Y_MAX)return
  if(opts.season!==undefined&&!isSeason(opts.season))return
  const clampedX=clamp(opts.x,MAP_X_MIN,MAP_X_MAX)
  const clampedY=clamp(opts.y,MAP_Y_MIN,MAP_Y_MAX)
  const dmX=Math.round(clamp(Math.round(clampedX*10),MAP_X_MIN*10,MAP_X_MAX*10))||0
  const dmY=Math.round(clamp(Math.round(clampedY*10),MAP_Y_MIN*10,MAP_Y_MAX*10))||0
  const compassDeg=Math.round(mapYawToCompassDeg(opts.yaw_deg))%360
  const seasonIdx=opts.season?seasons.indexOf(opts.season):0
  const rawMinutes=opts.hour!==undefined&&isFiniteNumber(opts.hour)?Math.round(opts.hour*60):DEFAULT_MINUTES
  const minutes=Math.round(clamp(rawMinutes,MIN_MINUTES,MAX_MINUTES))
  return `here_${dmX}_${dmY}_${compassDeg}_${seasonIdx}_${minutes}`
}

/** Validate and normalize a wushan.streetview.teleport message payload. */
export function parseTeleportPayload(raw:unknown):TeleportPayload|undefined{
  if(!raw||typeof raw!=='object')return
  const data=raw as Record<string,unknown>
  if(data.type!=='wushan.streetview.teleport')return
  const {x,y,yaw_deg,pitch_deg,season,hour,first_person}=data
  if(!isFiniteNumber(x)||!isFiniteNumber(y)||!isFiniteNumber(yaw_deg))return
  if(x<TELEPORT_X_MIN||x>TELEPORT_X_MAX||y<TELEPORT_Y_MIN||y>TELEPORT_Y_MAX)return
  const out:TeleportPayload={x,y,yaw_deg}
  if(pitch_deg!==undefined){
    if(!isFiniteNumber(pitch_deg))return
    out.pitch_deg=clamp(pitch_deg,MIN_PITCH_DEG,MAX_PITCH_DEG)
  }
  if(season!==undefined){
    if(!isSeason(season))return
    out.season=season
  }
  if(hour!==undefined){
    if(!isFiniteNumber(hour)||hour<0||hour>24)return
    out.hour=hour
  }
  if(first_person!==undefined){
    if(typeof first_person!=='boolean')return
    out.first_person=first_person
  }
  return out
}

/** Validate a wushan.streetview.pause or wushan.streetview.resume control message. */
export function parseStreetviewControl(raw:unknown):StreetviewControl|undefined{
  if(!raw||typeof raw!=='object')return
  const type=(raw as Record<string,unknown>).type
  if(type==='wushan.streetview.pause')return 'pause'
  if(type==='wushan.streetview.resume')return 'resume'
  return
}

/** Force camera mode, clear any orbit/rear-view override, reset actor & movement
 * pitch to the requested eye-level angle (default -4 deg), and optionally sync
 * the camera transform immediately before emitting ready/pose messages. */
export function applyStreetviewCamera(ctx:{
  w:Pick<World,'actor'|'movement'>
  view:StreetviewCameraView
  firstPerson:boolean
  pitchRad?:number
  syncFrame?:boolean
}):void{
  const {w,view,firstPerson,syncFrame=false}=ctx
  const pitchRad=clamp(ctx.pitchRad??DEFAULT_PITCH_RAD,MIN_PITCH_RAD,MAX_PITCH_RAD)
  view.first=firstPerson
  view.orbit=undefined
  if('lookBehind' in view)view.lookBehind=false
  w.actor.pitch=pitchRad
  w.movement?.look?.(w.actor.yaw,pitchRad)
  if(syncFrame)view.frame?.(0)
}

const noop:StreetviewBridge={tick(){},dispose(){}}

function installEmbedStyles(){
  document.documentElement.dataset.embed='streetview'
  if(document.getElementById(STYLE_ID))return
  const style=document.createElement('style')
  style.id=STYLE_ID
  style.textContent=EMBED_CSS
  document.head.append(style)
}

export function attachStreetviewBridge(ctx:{
  w:World
  view:View
  hud:HUD
  params:URLSearchParams
  onPause?:()=>void
  onResume?:()=>void
}):StreetviewBridge{
  const {w,view,hud,params,onPause,onResume}=ctx
  if(!isStreetviewEmbedActive(params))return noop
  installEmbedStyles()
  hud.dismissForApp()
  const defaultFirstPerson=params.get('first_person')!=='false'
  // Enter first-person eye-level view and sync camera before emitting ready/pose
  // so no third-person chase-camera downward pitch leaks to the parent page.
  applyStreetviewCamera({
    w,view,
    firstPerson:defaultFirstPerson,
    pitchRad:DEFAULT_PITCH_RAD,
    syncFrame:true,
  })

  const targetOrigin=window.location.origin
  const dir=new Vector3()
  let lastCheck=0
  let lastPose:StreetviewPose|undefined
  let paused=false
  let disposed=false

  function samplePose(useActor=false):StreetviewPose{
    const fov_deg=verticalToHorizontalFovDeg(view.camera.fov,view.camera.aspect)
    if(useActor){
      const [wx,wy,wz]=w.actor.p
      const fwd=forward(w.actor.yaw,w.actor.pitch)
      const {yaw_deg,pitch_deg}=worldDirToMapYawPitch(fwd)
      return {
        type:'wushan.streetview.pose',
        x:wx,
        y:-wz,
        z:wy+DEFAULT_EYE_HEIGHT,
        yaw_deg,
        pitch_deg,
        fov_deg,
      }
    }
    view.camera.getWorldDirection(dir)
    const {yaw_deg,pitch_deg}=worldDirToMapYawPitch([dir.x,dir.y,dir.z])
    const pos=view.camera.position
    return {
      type:'wushan.streetview.pose',
      x:pos.x,
      y:-pos.z,
      z:pos.y,
      yaw_deg,
      pitch_deg,
      fov_deg,
    }
  }

  function postPose(force=false,useActor=false){
    if(disposed)return
    const pose=samplePose(useActor)
    if(!force&&!poseChanged(lastPose,pose))return
    lastPose=pose
    lastCheck=performance.now()
    window.parent.postMessage(pose,targetOrigin)
  }

  function applyTeleport(payload:TeleportPayload){
    if(view.transit?.active)view.transit.skip()
    hud.dismissForApp()
    prepareActorForTeleport(w)
    const firstPerson=payload.first_person??true
    view.first=firstPerson
    view.orbit=undefined
    view.lookBehind=false
    const fragment=buildHereFragment({
      x:payload.x,
      y:payload.y,
      yaw_deg:payload.yaw_deg,
      season:payload.season??w.state.weather.season,
      hour:payload.hour??w.state.hour,
    })
    if(fragment)enterWorld(w,fragment,{streetview:true})
    let needsStep=false
    if(payload.season!==undefined&&w.state.weather.season!==payload.season){
      w.request({type:'season',value:payload.season})
      needsStep=true
    }
    if(payload.hour!==undefined&&Math.abs(w.state.hour-payload.hour)>1e-3){
      w.request({type:'time',hour:payload.hour})
      needsStep=true
    }
    const exactYaw=mapYawToEngineYaw(payload.yaw_deg)
    const exactPitch=payload.pitch_deg!==undefined
      ?clamp(payload.pitch_deg*Math.PI/180,MIN_PITCH_RAD,MAX_PITCH_RAD)
      :DEFAULT_PITCH_RAD
    if(payload.pitch_deg!==undefined||Math.abs(wave(w.actor.yaw-exactYaw))>1e-4||Math.abs(w.actor.pitch-exactPitch)>1e-4){
      w.run({type:'visit',p:[...w.actor.p],yaw:exactYaw,pitch:exactPitch})
    }else if(needsStep){
      w.step()
    }
    // Re-apply yaw/pitch and sync camera immediately so no stale pitch
    // or third-person offset survives even if visit() was rejected.
    w.actor.yaw=exactYaw
    applyStreetviewCamera({
      w,view,
      firstPerson,
      pitchRad:exactPitch,
      syncFrame:true,
    })
    void view.landscape?.prime(w.actor.p)
    postPose(true,true)
  }

  const onMessage=(event:MessageEvent)=>{
    if(event.origin!==targetOrigin||event.source!==window.parent)return
    const control=parseStreetviewControl(event.data)
    if(control==='pause'){
      paused=true
      onPause?.()
      return
    }
    if(control==='resume'){
      paused=false
      onResume?.()
      lastCheck=performance.now()
      postPose(true,false)
      return
    }
    const payload=parseTeleportPayload(event.data)
    if(!payload)return
    applyTeleport(payload)
  }

  const onHashChange=()=>{
    const raw=window.location.hash.startsWith('#')?window.location.hash.slice(1):window.location.hash
    if(!raw.startsWith('here_'))return
    if(view.transit?.active)view.transit.skip()
    hud.dismissForApp()
    prepareActorForTeleport(w)
    enterWorld(w,raw,{streetview:true})
    applyStreetviewCamera({
      w,view,
      firstPerson:defaultFirstPerson,
      pitchRad:DEFAULT_PITCH_RAD,
      syncFrame:true,
    })
    void view.landscape?.prime(w.actor.p)
    postPose(true,true)
  }

  window.addEventListener('message',onMessage)
  window.addEventListener('hashchange',onHashChange)
  window.parent.postMessage({type:'wushan.streetview.ready',mapId:w.def.id},targetOrigin)

  return {
    tick(){
      if(disposed||paused)return
      const now=performance.now()
      if(now-lastCheck<THROTTLE_MS)return
      lastCheck=now
      postPose(false,false)
    },
    dispose(){
      if(disposed)return
      disposed=true
      window.removeEventListener('message',onMessage)
      window.removeEventListener('hashchange',onHashChange)
    },
  }
}
