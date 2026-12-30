// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {forward,wave} from '../src/kernel/math'
import {enterWorld,postcard} from '../src/app/entry'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {
  DEFAULT_PITCH_DEG,
  DEFAULT_PITCH_RAD,
  applyStreetviewCamera,
  attachStreetviewBridge,
  buildHereFragment,
  buildStreetviewProgress,
  isStreetviewEmbedActive,
  isStreetviewEmbedParams,
  mapYawToCompassDeg,
  mapYawToEngineYaw,
  parseStreetviewControl,
  parseTeleportPayload,
  poseChanged,
  prepareActorForTeleport,
  streetviewBootOptions,
  verticalToHorizontalFovDeg,
  worldDirToMapYawPitch,
  type StreetviewPose,
  type TeleportPrepWorld,
} from '../src/app/streetviewBridge'
import type {Cmd,Transition} from '../src/kernel/protocol'

const angleDiffDeg=(a:number,b:number)=>((a-b+540)%360+360)%360-180

test('cardinal and diagonal directions round-trip between mapYaw, compassDeg, engineYaw and worldDir',()=>{
  const cases:[name:string,mapYaw:number,compass:number,dir:[number,number,number]][]=[
    ['East',0,90,[1,0,0]],
    ['Northeast',45,45,[Math.SQRT1_2,0,-Math.SQRT1_2]],
    ['North',90,0,[0,0,-1]],
    ['Northwest',135,315,[-Math.SQRT1_2,0,-Math.SQRT1_2]],
    ['West',180,270,[-1,0,0]],
    ['West (-180)',-180,270,[-1,0,0]],
    ['Southwest',-135,225,[-Math.SQRT1_2,0,Math.SQRT1_2]],
    ['South',-90,180,[0,0,1]],
    ['South (270)',270,180,[0,0,1]],
    ['Southeast',-45,135,[Math.SQRT1_2,0,Math.SQRT1_2]],
  ]
  for(const [name,mapYaw,expectedCompass,expectedDir] of cases){
    const compass=mapYawToCompassDeg(mapYaw)
    assert.ok(Math.abs(angleDiffDeg(compass,expectedCompass))<1e-6,`${name}: compass ${compass} vs ${expectedCompass}`)

    const engineYaw=mapYawToEngineYaw(mapYaw)
    const f=forward(engineYaw,0)
    assert.ok(Math.abs(f[0]-expectedDir[0])<1e-6,`${name}: fx ${f[0]} vs ${expectedDir[0]}`)
    assert.ok(Math.abs(f[1]-expectedDir[1])<1e-6,`${name}: fy ${f[1]} vs ${expectedDir[1]}`)
    assert.ok(Math.abs(f[2]-expectedDir[2])<1e-6,`${name}: fz ${f[2]} vs ${expectedDir[2]}`)

    const back=worldDirToMapYawPitch(f)
    assert.ok(Math.abs(angleDiffDeg(back.yaw_deg,mapYaw))<1e-6,`${name}: yaw roundtrip ${back.yaw_deg} vs ${mapYaw}`)
    assert.ok(Math.abs(back.pitch_deg)<1e-6,`${name}: pitch ${back.pitch_deg} vs 0`)
  }
})

test('pitch round-trips accurately from forward(engineYaw, pitch) to worldDirToMapYawPitch',()=>{
  for(const yawDeg of [0,45,90,135,180,-135,-90,-45]){
    const engineYaw=mapYawToEngineYaw(yawDeg)
    for(const pitchDeg of [-45,-12,0,12,35]){
      const f=forward(engineYaw,pitchDeg*Math.PI/180)
      const back=worldDirToMapYawPitch(f)
      assert.ok(Math.abs(angleDiffDeg(back.yaw_deg,yawDeg))<1e-6)
      assert.ok(Math.abs(back.pitch_deg-pitchDeg)<1e-6)
    }
  }
})

test('verticalToHorizontalFovDeg converts vertical FOV and aspect properly',()=>{
  const hfov=verticalToHorizontalFovDeg(90,1)
  assert.ok(Math.abs(hfov-90)<1e-6)
  const wide=verticalToHorizontalFovDeg(54,16/9)
  assert.ok(wide>84&&wide<86,`${wide}`)
})

test('buildHereFragment matches entry.ts postcard() decoding exactly',()=>{
  const frag=buildHereFragment({x:123.4,y:-45.6,yaw_deg:90,season:'autumn',hour:16.5})
  assert.equal(frag,'here_1234_-456_0_2_990')
  const parsed=postcard(frag!)
  assert.ok(parsed)
  assert.equal(parsed.x,123.4)
  assert.equal(parsed.z,45.6)
  assert.ok(Math.abs(wave(parsed.yaw-mapYawToEngineYaw(90)))<1e-6)
  assert.equal(parsed.season,'autumn')
  assert.equal(parsed.hour,16.5)

  // Boundary compass rounding: 90.2 deg CCW -> 359.8 deg compass -> wraps to 0 (not 360)
  const wrapFrag=buildHereFragment({x:0,y:0,yaw_deg:90.2,season:'spring',hour:7})
  assert.equal(wrapFrag,'here_0_0_0_0_450')
  assert.ok(postcard(wrapFrag!))

  // Negative/extreme map bounds accepted by postcard()
  const minFrag=buildHereFragment({x:-1565,y:-797,yaw_deg:0,season:'winter',hour:23.5})
  assert.equal(minFrag,'here_-15650_-7970_90_3_1380')
  assert.ok(postcard(minFrag!))

  const maxFrag=buildHereFragment({x:1565,y:1117,yaw_deg:180,season:'summer',hour:12})
  assert.equal(maxFrag,'here_15650_11170_270_1_720')
  assert.ok(postcard(maxFrag!))

  // Campus perimeter roads (e.g. north to 1218.25 m, south to -843.26 m, east to 1700 m)
  // are accepted and gently clamped to entry.ts postcard() limits
  const northEdge=buildHereFragment({x:120,y:1218.25,yaw_deg:90,season:'spring',hour:10})
  assert.equal(northEdge,'here_1200_11170_0_0_600')
  assert.ok(postcard(northEdge!))

  const southEdge=buildHereFragment({x:-200,y:-843.26,yaw_deg:-90,season:'autumn',hour:15})
  assert.equal(southEdge,'here_-2000_-7970_180_2_900')
  assert.ok(postcard(southEdge!))

  const eastEdge=buildHereFragment({x:1680,y:0,yaw_deg:0})
  assert.equal(eastEdge,'here_15650_0_90_0_600')
  assert.ok(postcard(eastEdge!))

  const westEdge=buildHereFragment({x:-1590,y:0,yaw_deg:180})
  assert.equal(westEdge,'here_-15650_0_270_0_600')
  assert.ok(postcard(westEdge!))

  // Clearly out-of-bounds or invalid inputs remain rejected
  assert.equal(buildHereFragment({x:1700.1,y:0,yaw_deg:0}),undefined)
  assert.equal(buildHereFragment({x:-1600.1,y:0,yaw_deg:0}),undefined)
  assert.equal(buildHereFragment({x:0,y:1300.1,yaw_deg:0}),undefined)
  assert.equal(buildHereFragment({x:0,y:-900.1,yaw_deg:0}),undefined)
  assert.equal(buildHereFragment({x:NaN,y:0,yaw_deg:0}),undefined)
  assert.equal(buildHereFragment({x:Infinity,y:0,yaw_deg:0}),undefined)
})

test('parseTeleportPayload validates bounds, types and optional fields',()=>{
  const ok=parseTeleportPayload({
    type:'wushan.streetview.teleport',
    x:100,
    y:-200,
    yaw_deg:45,
    pitch_deg:10,
    season:'summer',
    hour:14.25,
    first_person:true,
  })
  assert.deepEqual(ok,{
    x:100,
    y:-200,
    yaw_deg:45,
    pitch_deg:10,
    season:'summer',
    hour:14.25,
    first_person:true,
  })

  // Campus perimeter roads outside MAP_* but within TELEPORT_* are accepted
  const northRoad=parseTeleportPayload({
    type:'wushan.streetview.teleport',
    x:120,y:1218.25,yaw_deg:90,
  })
  assert.deepEqual(northRoad,{x:120,y:1218.25,yaw_deg:90})

  const southRoad=parseTeleportPayload({
    type:'wushan.streetview.teleport',
    x:-200,y:-843.26,yaw_deg:-90,
  })
  assert.deepEqual(southRoad,{x:-200,y:-843.26,yaw_deg:-90})

  // Pitch is clamped to world limits
  const clamped=parseTeleportPayload({
    type:'wushan.streetview.teleport',
    x:0,y:0,yaw_deg:0,pitch_deg:90,
  })
  assert.ok(clamped&&clamped.pitch_deg!<65&&clamped.pitch_deg!>64)

  // Invalid type / missing / NaN / Infinity / out-of-bounds
  assert.equal(parseTeleportPayload(null),undefined)
  assert.equal(parseTeleportPayload({type:'other',x:0,y:0,yaw_deg:0}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:'0',y:0,yaw_deg:0}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:NaN,y:0,yaw_deg:0}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:Infinity,y:0,yaw_deg:0}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:1701,y:0,yaw_deg:0}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:-1601,y:0,yaw_deg:0}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:0,y:1301,yaw_deg:0}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:0,y:-901,yaw_deg:0}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:0,y:0,yaw_deg:0,season:'monsoon'}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:0,y:0,yaw_deg:0,hour:25}),undefined)
  assert.equal(parseTeleportPayload({type:'wushan.streetview.teleport',x:0,y:0,yaw_deg:0,first_person:'yes'}),undefined)
})

test('poseChanged detects pitch_deg, fov_deg, yaw_deg and position thresholds',()=>{
  const base:StreetviewPose={
    type:'wushan.streetview.pose',
    x:10,y:20,z:1.6,yaw_deg:90,pitch_deg:-5,fov_deg:75,
  }
  assert.equal(poseChanged(undefined,base),true)
  assert.equal(poseChanged(base,{...base}),false)
  assert.equal(poseChanged(base,{...base,x:10.2,y:20.1,yaw_deg:91.5,pitch_deg:-3.5,fov_deg:76}),false)

  // Pure vertical pitch change (> 1.5 deg) triggers even with zero position/yaw delta
  assert.equal(poseChanged(base,{...base,pitch_deg:-3.4}),true)
  assert.equal(poseChanged(base,{...base,pitch_deg:-6.6}),true)

  // Pure FOV change (> 1.0 deg, e.g. fullscreen/aspect change) triggers
  assert.equal(poseChanged(base,{...base,fov_deg:76.1}),true)
  assert.equal(poseChanged(base,{...base,fov_deg:73.9}),true)

  // Position and yaw (including ±180 wrap)
  assert.equal(poseChanged(base,{...base,x:10.26}),true)
  assert.equal(poseChanged({...base,yaw_deg:179.5},{...base,yaw_deg:-178.9}),true)
  assert.equal(poseChanged({...base,yaw_deg:179.5},{...base,yaw_deg:-179.5}),false)
})

function makeTransition(kind:Transition['kind'],host:string,duration=3):Transition{
  return {
    host,id:host,kind,
    walk:[0,0,0],via:[0,0,0],dock:[0,0,0],
    side:1,yaw:0,initialYaw:0,initialBody:0,initialPitch:0,
    index:1,duration,reversing:false,
  }
}

test('prepareActorForTeleport gracefully exits riding, seating and transitions before teleport',()=>{
  // 1. Free walking: no commands, no extra steps
  {
    const cmds:Cmd[]=[]
    let steps=0
    const w:TeleportPrepWorld={
      actor:{riding:null,seated:null,transition:null},
      run(c){cmds.push(c)},
      step(){steps++},
    }
    prepareActorForTeleport(w)
    assert.deepEqual(cmds,[])
    assert.equal(steps,0)
  }

  // 2. Riding a vehicle: sends dismount and steps dismount transition to completion
  {
    const cmds:Cmd[]=[]
    let steps=0
    const w:TeleportPrepWorld={
      actor:{riding:'bike.taishan.1',seated:null,transition:null},
      run(c){
        cmds.push(c)
        if(c.type==='dismount'){
          w.actor.transition=makeTransition('dismount','bike.taishan.1',3)
        }
      },
      step(){
        steps++
        const t=w.actor.transition
        if(t){
          t.index++
          if(t.index>=t.duration){
            w.actor.transition=null
            w.actor.riding=null
          }
        }
      },
    }
    prepareActorForTeleport(w)
    assert.deepEqual(cmds,[{type:'dismount'}])
    assert.equal(steps,2)
    assert.equal(w.actor.riding,null)
    assert.equal(w.actor.transition,null)
  }

  // 3. Seated on a bench: sends stand and steps stand transition to completion
  {
    const cmds:Cmd[]=[]
    let steps=0
    const w:TeleportPrepWorld={
      actor:{
        riding:null,
        seated:{slot:'bench.1.0',host:'bench.1',yaw:0,height:0.45,depth:0.4},
        transition:null,
      },
      run(c){
        cmds.push(c)
        if(c.type==='stand'){
          w.actor.transition=makeTransition('stand','bench.1',3)
        }
      },
      step(){
        steps++
        const t=w.actor.transition
        if(t){
          t.index++
          if(t.index>=t.duration){
            w.actor.transition=null
            w.actor.seated=null
          }
        }
      },
    }
    prepareActorForTeleport(w)
    assert.deepEqual(cmds,[{type:'stand'}])
    assert.equal(steps,2)
    assert.equal(w.actor.seated,null)
    assert.equal(w.actor.transition,null)
  }

  // 4. Mid-mount transition: sends cancel to reverse and steps until cleared
  {
    const cmds:Cmd[]=[]
    let steps=0
    const w:TeleportPrepWorld={
      actor:{riding:null,seated:null,transition:makeTransition('mount','bike.1',4)},
      run(c){
        cmds.push(c)
        if(c.type==='cancel'&&w.actor.transition){
          w.actor.transition.reversing=true
        }
      },
      step(){
        steps++
        const t=w.actor.transition
        if(t){
          t.index+=t.reversing?-1:1
          if(t.index<=0||t.index>=t.duration)w.actor.transition=null
        }
      },
    }
    prepareActorForTeleport(w)
    assert.deepEqual(cmds,[{type:'cancel'}])
    assert.equal(steps,1)
    assert.equal(w.actor.transition,null)
  }

  // 5. Mid-dismount transition: does not cancel, steps directly to completion
  {
    const cmds:Cmd[]=[]
    let steps=0
    const w:TeleportPrepWorld={
      actor:{riding:'bike.1',seated:null,transition:makeTransition('dismount','bike.1',3)},
      run(c){cmds.push(c)},
      step(){
        steps++
        const t=w.actor.transition
        if(t){
          t.index++
          if(t.index>=t.duration){
            w.actor.transition=null
            w.actor.riding=null
          }
        }
      },
    }
    prepareActorForTeleport(w)
    assert.deepEqual(cmds,[])
    assert.equal(steps,2)
    assert.equal(w.actor.riding,null)
    assert.equal(w.actor.transition,null)
  }

  // 6. Obstructed seat (e.g. moving shuttle where stand defers): falls back and releases reservation
  {
    const cmds:Cmd[]=[]
    const released:string[]=[]
    let ridingFlag=true
    const w:TeleportPrepWorld={
      actor:{
        riding:null,
        seated:{slot:'shuttle.1.0',host:'shuttle.1',yaw:0,height:0.5,depth:0.4},
        transition:null,
      },
      run(c){cmds.push(c)},
      step(){},
      physics:{
        reserve(id,reserved){if(!reserved)released.push(id)},
        setRiding(v){ridingFlag=v},
      },
    }
    prepareActorForTeleport(w)
    assert.deepEqual(cmds,[{type:'stand'}])
    assert.equal(w.actor.seated,null)
    assert.deepEqual(released,['shuttle.1'])
    assert.equal(ridingFlag,false)
  }
})

test('parseStreetviewControl validates pause and resume messages',()=>{
  assert.equal(parseStreetviewControl({type:'wushan.streetview.pause'}),'pause')
  assert.equal(parseStreetviewControl({type:'wushan.streetview.resume'}),'resume')
  assert.equal(parseStreetviewControl({type:'wushan.streetview.teleport',x:0,y:0,yaw_deg:0}),undefined)
  assert.equal(parseStreetviewControl({type:'other'}),undefined)
  assert.equal(parseStreetviewControl(null),undefined)
  assert.equal(parseStreetviewControl('wushan.streetview.pause'),undefined)
})

test('applyStreetviewCamera enforces first-person eye-level -4 deg pitch and resets orbit/rear view',()=>{
  const lookCalls:[number,number][]=[],frameCalls:number[]=[]
  const w={
    actor:{yaw:1.2,pitch:-0.7226}, // simulate stale -41.4 deg downward pitch
    movement:{look(yaw:number,pitch:number){lookCalls.push([yaw,pitch])}},
  }
  const view={
    first:false,
    orbit:{angle:0.4,radius:5,height:2} as {angle:number;radius:number;height:number}|undefined,
    lookBehind:true,
    frame(dt:number){frameCalls.push(dt)},
  }
  assert.equal(DEFAULT_PITCH_DEG,-4)
  applyStreetviewCamera({w:w as never,view,firstPerson:true,syncFrame:true})
  assert.equal(view.first,true)
  assert.equal(view.orbit,undefined)
  assert.equal(view.lookBehind,false)
  assert.ok(Math.abs(w.actor.pitch-DEFAULT_PITCH_RAD)<1e-9)
  assert.ok(Math.abs(w.actor.pitch*180/Math.PI-(-4))<1e-6)
  assert.deepEqual(lookCalls,[[1.2,DEFAULT_PITCH_RAD]])
  assert.deepEqual(frameCalls,[0])

  // Extreme pitch input is clamped to engine pitch bounds
  applyStreetviewCamera({w:w as never,view,firstPerson:false,pitchRad:-9})
  assert.equal(view.first,false)
  assert.equal(w.actor.pitch,-1.25)
})

function streetviewHost(){
  const origin='https://campus.example'
  const listeners=new Map<string,Set<(ev:unknown)=>void>>()
  const sent:{msg:unknown;target:string}[]=[]
  const parent={
    postMessage(msg:unknown,target:string){sent.push({msg,target})},
  }
  const styleNodes=new Map<string,unknown>()
  const prevWindow=(globalThis as Record<string,unknown>).window
  const prevDocument=(globalThis as Record<string,unknown>).document
  const prevPerf=(globalThis as Record<string,unknown>).performance
  ;(globalThis as Record<string,unknown>).window={
    parent,
    location:{origin,hash:''},
    addEventListener(type:string,fn:(ev:unknown)=>void){
      if(!listeners.has(type))listeners.set(type,new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type:string,fn:(ev:unknown)=>void){
      listeners.get(type)?.delete(fn)
    },
  }
  ;(globalThis as Record<string,unknown>).document={
    documentElement:{dataset:{}},
    getElementById:(id:string)=>styleNodes.get(id)??null,
    createElement:()=>({id:'',textContent:''}),
    head:{append:(el:{id:string})=>{styleNodes.set(el.id,el)}},
  }
  ;(globalThis as Record<string,unknown>).performance={now:()=>1000}

  function emitMessage(event:{origin:string;source:unknown;data:unknown}){
    for(const fn of listeners.get('message')??[])fn(event)
  }
  function changeHash(hash:string){
    window.location.hash=hash
    for(const fn of listeners.get('hashchange')??[])fn({})
  }
  function restore(){
    if(prevWindow===undefined)delete (globalThis as Record<string,unknown>).window
    else (globalThis as Record<string,unknown>).window=prevWindow
    if(prevDocument===undefined)delete (globalThis as Record<string,unknown>).document
    else (globalThis as Record<string,unknown>).document=prevDocument
    if(prevPerf===undefined)delete (globalThis as Record<string,unknown>).performance
    else (globalThis as Record<string,unknown>).performance=prevPerf
  }
  return {origin,parent,sent,emitMessage,changeHash,restore}
}

test('attachStreetviewBridge forces -4 deg first-person before ready, handles pause/resume and blocks cross-origin',()=>{
  const {origin,parent,sent,emitMessage,restore}=streetviewHost()
  try{
    const dir=forward(0,DEFAULT_PITCH_RAD)
    let pitchOnFrame=NaN
    let frameCount=0
    const lookCalls:[number,number][]=[],pauseEvents:string[]=[]
    const w={
      def:{id:'campus'},
      state:{weather:{season:'spring'},hour:14},
      actor:{p:[10,0,-20] as [number,number,number],yaw:0,pitch:-0.7226,riding:null,seated:null,transition:null},
      movement:{look(yaw:number,pitch:number){lookCalls.push([yaw,pitch])}},
      run(){},
      step(){},
      request(){},
    }
    const view={
      first:false,
      orbit:{angle:0,radius:5,height:2} as {angle:number;radius:number;height:2}|undefined,
      lookBehind:true,
      camera:{
        fov:56,
        aspect:16/9,
        position:{x:10,y:1.6,z:-20},
        getWorldDirection(out:{set?:(x:number,y:number,z:number)=>void;x:number;y:number;z:number}){
          const d=forward(w.actor.yaw,w.actor.pitch)
          out.x=d[0];out.y=d[1];out.z=d[2]
          return out
        },
      },
      frame(){frameCount++;pitchOnFrame=w.actor.pitch},
    }
    const hud={dismissForApp(){}}
    const bridge=attachStreetviewBridge({
      w:w as never,
      view:view as never,
      hud:hud as never,
      params:new URLSearchParams('embed=streetview'),
      onPause:()=>pauseEvents.push('pause'),
      onResume:()=>pauseEvents.push('resume'),
    })

    // First-person -4 deg and view.frame(0) happen before ready message
    assert.equal(view.first,true)
    assert.equal(view.orbit,undefined)
    assert.equal(view.lookBehind,false)
    assert.equal(frameCount,1)
    assert.ok(Math.abs(pitchOnFrame-DEFAULT_PITCH_RAD)<1e-9)
    assert.deepEqual(lookCalls,[[0,DEFAULT_PITCH_RAD]])
    assert.equal(sent.length,1)
    assert.deepEqual(sent[0],{msg:{type:'wushan.streetview.ready',mapId:'campus'},target:origin})

    // Cross-origin and wrong-source pause/resume messages are ignored
    emitMessage({origin:'https://evil.example',source:parent,data:{type:'wushan.streetview.pause'}})
    emitMessage({origin,source:{},data:{type:'wushan.streetview.pause'}})
    assert.deepEqual(pauseEvents,[])

    // Same-origin pause invokes callback
    emitMessage({origin,source:parent,data:{type:'wushan.streetview.pause'}})
    assert.deepEqual(pauseEvents,['pause'])

    // Same-origin resume invokes callback and emits fresh eye-level pose
    w.actor.pitch=DEFAULT_PITCH_RAD
    emitMessage({origin,source:parent,data:{type:'wushan.streetview.resume'}})
    assert.deepEqual(pauseEvents,['pause','resume'])
    assert.equal(sent.length,2)
    const resumed=sent[1].msg as StreetviewPose
    assert.equal(resumed.type,'wushan.streetview.pose')
    assert.ok(Math.abs(resumed.pitch_deg-(-4))<1e-4,`resumed pitch ${resumed.pitch_deg}`)
    assert.ok(Math.abs(worldDirToMapYawPitch(dir).pitch_deg-(-4))<1e-4)

    // dispose removes listeners cleanly
    bridge.dispose()
    emitMessage({origin,source:parent,data:{type:'wushan.streetview.pause'}})
    assert.deepEqual(pauseEvents,['pause','resume'])
  }finally{restore()}
})

test('streetview / follow bridge decks past posts and keep underpasses at ground level',async t=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'))
  t.after(()=>w.dispose())
  const data=w.physics.stream!.data
  const here=buildHereFragment({x:417,y:-480,yaw_deg:0})!
  const zijing=/^surface\.zijing-(deck|walk)\./,ground=/^surface\.ground\./
  const westHump=/^surface\.hump\.zijing-west$/
  const check=(x:number,z:number,surface:RegExp)=>{
    w.advance(6)
    const [u,y,v]=w.actor.p,hit=w.physics.support(w.actor.p)
    assert(Math.hypot(u-x,v-z)<1.1&&w.actor.grounded&&w.physics.canStand(w.actor.p),w.actor.p.join(','))
    assert(hit)
    assert.match(hit.id,surface,w.actor.p.join(','))
    const rise=westHump.test(hit.id)?.06:0
    const expected=ground.test(hit.id)?data.height(u,v):data.roads!.upper(u,v)!+rise
    assert(Math.abs(y-expected)<.04,'expected '+expected+' at '+w.actor.p.join(','))
  }
  enterWorld(w,here,{streetview:true})
  check(417,480,zijing)
  // An ordinary shared link at the very same XZ still reaches the lower road.
  enterWorld(w,here)
  check(417,480,ground)

  const host=streetviewHost()
  const bridge=attachStreetviewBridge({
    w,view:{camera:{fov:56,aspect:16/9}} as never,hud:{dismissForApp(){}} as never,
    params:new URLSearchParams('embed=streetview'),
  })
  t.after(()=>{bridge.dispose();host.restore()})
  const follow=(x:number,y:number,yaw_deg:number,surface:RegExp)=>{
    host.emitMessage({origin:host.origin,source:host.parent,data:{
      type:'wushan.streetview.teleport',x,y,yaw_deg,pitch_deg:-4,
    }})
    const pose=host.sent.at(-1)!.msg as StreetviewPose
    assert.equal(pose.type,'wushan.streetview.pose')
    assert(Math.abs(pose.z-w.actor.p[1]-1.6)<1e-5)
    check(x,-y,surface)
  }
  for(const [x,y] of [[555.6,-478.2],[435.2,-479.3],[433.2,-479.3],[345.9,-480.2],[310.9,-480.5]])follow(x,y,180,zijing)
  await t.test('Zijing west approach / both lanes including the 6 cm hump and deck seam',()=>{
    const west=(x:number)=>{
      if(x===282)return westHump
      if(x===307)return /^surface\.zijing-(approach|deck)\./
      return x<307?/^surface\.zijing-approach\./:zijing
    }
    for(let x=310;x>=259;x--)follow(x,-480-.5*(x-259)/51,180,west(x))
    for(let x=259;x<=310;x++)follow(x,-487-.4*(x-259)/51,0,west(x))
  })
  for(const [x,y] of [[311.5,-487.4],[417,-485.8],[433.2,-485.6],[555,-483.8]])follow(x,y,0,zijing)
  follow(417,-489.5,0,zijing) // covered footway
  follow(416,-476.7,180,zijing) // find a clear spot beside the planter
  await t.test('Yuquan / cross all 40 m and revisit the filmed anchors above the lake bed',()=>{
    // vid-202612-chaohu-rt-01.json: road-snapped map XY, including the south approach.
    const yuquan=/^surface\.relief-steps-(205495144|855268106)\./
    for(let i=0;i<=40;i++)follow(-439.1-2.4*i/40,236.8-40.2*i/40,270,yuquan)
    for(const [x,y] of [[-441.5,196.6],[-440.7,210],[-439.9,223.4],[-439.1,236.8]])follow(x,y,90,yuquan)
    follow(-439.6,228.8,270,yuquan)
  })
  follow(-580,335.5,0,/^surface\.relief-steps-693383709\./) // Xinghu arch
  follow(-346,-302.3,0,/^surface\.relief-steps-962341680\./) // Poyang
  follow(1030,482.1,45,ground) // Qilin crossing is part of the height field
  // Only the surveyed roadway counts, even beside a parapet or under a roof.
  for(const [x,y] of [[417,-474.5],[503.9,219.5],[606.7,236.9],[992.1,451.8],[-476,161]])follow(x,y,90,ground)
  host.changeHash('#'+here)
  check(417,480,zijing)
})

test('buildStreetviewProgress formats message and clamps pct to 0..100',()=>{
  assert.deepEqual(buildStreetviewProgress(12,'正在载入校园地形与模型'),{
    type:'wushan.streetview.progress',
    pct:12,
    text:'正在载入校园地形与模型',
  })
  assert.deepEqual(buildStreetviewProgress(86.9,'绘制街景'),{
    type:'wushan.streetview.progress',
    pct:86,
    text:'绘制街景',
  })
  assert.equal(buildStreetviewProgress(-15,'x').pct,0)
  assert.equal(buildStreetviewProgress(142,'x').pct,100)
  assert.equal(buildStreetviewProgress(NaN,'x').pct,0)
  assert.equal(buildStreetviewProgress(Infinity,'x').pct,0)
  assert.equal(buildStreetviewProgress(50,undefined as never).text,'')
})

test('isStreetviewEmbed helpers and streetviewBootOptions gate optimizations strictly to embedded streetview',()=>{
  const selfWin={} as {parent?:unknown}
  selfWin.parent=selfWin
  const framedWin={parent:{}}

  const embed=new URLSearchParams('embed=streetview')
  const plain=new URLSearchParams('map=campus')
  assert.equal(isStreetviewEmbedParams(embed),true)
  assert.equal(isStreetviewEmbedParams(plain),false)
  assert.equal(isStreetviewEmbedActive(embed,selfWin),false)
  assert.equal(isStreetviewEmbedActive(embed,framedWin),true)
  assert.equal(isStreetviewEmbedActive(plain,framedWin),false)

  assert.deepEqual(streetviewBootOptions(true),{
    warmCast:false,
    warmApproach:false,
    settleCast:false,
    yieldBeforeCompile:true,
  })
  assert.deepEqual(streetviewBootOptions(false),{
    warmCast:true,
    warmApproach:true,
    settleCast:true,
    yieldBeforeCompile:false,
  })
})
