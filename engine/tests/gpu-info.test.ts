// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {describeGpu,readGpu,shortenGpuLabel} from '../src/view/gpu'

test('gpu / shortens ANGLE D3D11, Metal and software renderer strings',()=>{
  const intel='ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11 vs_5_0 ps_5_0, D3D11)'
  const nvidia='ANGLE (NVIDIA, NVIDIA GeForce RTX 2070 Super (0x00001E91) Direct3D11 vs_5_0 ps_5_0, D3D11)'
  const mac='ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)'
  const swift='ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'
  assert.equal(shortenGpuLabel(intel),'Intel(R) UHD Graphics')
  assert.equal(shortenGpuLabel(nvidia),'NVIDIA GeForce RTX 2070 Super')
  assert.equal(shortenGpuLabel(mac),'Apple M2 Pro')
  assert.equal(shortenGpuLabel(swift),'SwiftShader')
  assert.equal(shortenGpuLabel('llvmpipe (LLVM 15.0.7, 256 bits)'),'llvmpipe')
  assert.equal(shortenGpuLabel('WebKit WebGL'),'')
  assert.equal(shortenGpuLabel('Mozilla'),'')
})

test('gpu / classifies discrete, integrated, software and unknown adapters',()=>{
  const rtx=describeGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 2070 Super (0x00001E91) Direct3D11 vs_5_0 ps_5_0, D3D11)')
  assert.equal(rtx.kind,'discrete')
  assert.equal(rtx.hint,'NVIDIA GeForce RTX 2070 Super')

  const intelDesktop=describeGpu('ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11 vs_5_0 ps_5_0, D3D11)',false)
  assert.equal(intelDesktop.kind,'integrated')
  assert.match(intelDesktop.hint,/Intel\(R\) UHD Graphics/)
  assert.match(intelDesktop.hint,/双显卡可切独显/)

  const intelMobile=describeGpu('ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11 vs_5_0 ps_5_0, D3D11)',true)
  assert.equal(intelMobile.kind,'integrated')
  assert.equal(intelMobile.hint,'Intel(R) UHD Graphics')

  const arc=describeGpu('ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)')
  assert.equal(arc.kind,'discrete')

  const amdApu=describeGpu('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)')
  assert.equal(amdApu.kind,'integrated')

  const amd780m=describeGpu('ANGLE (AMD, AMD Radeon(TM) 780M Direct3D11 vs_5_0 ps_5_0, D3D11)')
  assert.equal(amd780m.kind,'integrated')

  const amdRx=describeGpu('ANGLE (AMD, AMD Radeon RX 7800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)')
  assert.equal(amdRx.kind,'discrete')

  const amdRxMobile=describeGpu('ANGLE (AMD, AMD Radeon RX 6600M Direct3D11 vs_5_0 ps_5_0, D3D11)')
  assert.equal(amdRxMobile.kind,'discrete')

  const mac=describeGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)')
  assert.equal(mac.kind,'unknown')
  assert.equal(mac.hint,'Apple M2 Pro')

  const swift=describeGpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')
  assert.equal(swift.kind,'software')
  assert.equal(swift.label,'SwiftShader')
  assert.match(swift.hint,/软件渲染/)

  const basic=describeGpu('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)')
  assert.equal(basic.kind,'software')
  assert.equal(basic.label,'Microsoft Basic Render Driver')

  const redacted=describeGpu('WebKit WebGL')
  assert.equal(redacted.kind,'unknown')
  assert.equal(redacted.label,'')
  assert.equal(redacted.hint,'')

  const empty=describeGpu('')
  assert.equal(empty.kind,'unknown')
  assert.equal(empty.label,'')
  assert.equal(empty.hint,'')
})

test('gpu / readGpu preserves strict software check and falls back safely',()=>{
  const unmaskedDebug={
    RENDERER:0x1f01,
    getExtension:()=>({UNMASKED_RENDERER_WEBGL:0x9246}),
    getParameter:(k:number)=>k===0x9246?'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader)':'ignored'
  } as unknown as WebGL2RenderingContext
  const soft=readGpu(unmaskedDebug)
  assert.equal(soft.software,true)
  assert.equal(soft.gpu.kind,'software')
  assert.equal(soft.gpu.label,'SwiftShader')

  // Without WEBGL_debug_renderer_info, View.software stays false (matches prior behaviour).
  const fallback={
    RENDERER:0x1f01,
    getExtension:()=>null,
    getParameter:()=>'Apple M3'
  } as unknown as WebGL2RenderingContext
  const m3=readGpu(fallback)
  assert.equal(m3.software,false)
  assert.equal(m3.gpu.label,'Apple M3')
  assert.equal(m3.gpu.kind,'unknown')
  assert.equal(m3.gpu.hint,'Apple M3')

  const broken={
    RENDERER:0x1f01,
    getExtension:()=>{throw Error('blocked')},
    getParameter:()=>''
  } as unknown as WebGL2RenderingContext
  const unknown=readGpu(broken)
  assert.equal(unknown.software,false)
  assert.equal(unknown.gpu.kind,'unknown')
  assert.equal(unknown.gpu.renderer,'')
  assert.equal(unknown.gpu.hint,'')
})
