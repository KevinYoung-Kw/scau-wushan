// SPDX-License-Identifier: MIT

export type GpuKind='software'|'integrated'|'discrete'|'unknown'

export type GpuInfo={
  /** Raw WebGL renderer string, empty when unavailable. */
  renderer:string
  /** Shortened human-readable GPU name for settings and diagnostics. */
  label:string
  /** Coarse adapter classification used only for optional user hints. */
  kind:GpuKind
  /** Concise hint displayed beneath the quality preference row. */
  hint:string
}

const softwarePattern=/swiftshader|llvmpipe|software rasterizer|microsoft basic render/i
const strictSoftwarePattern=/swiftshader|llvmpipe|software rasterizer/i
const discretePattern=/\b(nvidia|geforce|quadro|tesla|rtx|gtx)\b|\bradeon\s+(?:rx|pro)\b|\bintel\b.*\barc\b/i
const integratedPattern=/\bintel\b|\bradeon(?:\(tm\))?\s+(?:graphics|vega\b|\d{3}m\b)/i
const genericRendererPattern=/^(?:webkit\s+webgl|mozilla|webgl(?:\s*2(?:\.0)?)?|google\s+inc\.?)$/i

/** Strip ANGLE wrapper, PCI device ID and shader/backend suffixes for display. */
export function shortenGpuLabel(raw:string){
  const text=raw.trim()
  if(!text||genericRendererPattern.test(text))return ''
  if(/swiftshader/i.test(text))return 'SwiftShader'
  if(/llvmpipe/i.test(text))return 'llvmpipe'
  if(/microsoft basic render/i.test(text))return 'Microsoft Basic Render Driver'
  if(/software rasterizer/i.test(text))return 'Software Rasterizer'
  const angle=/^ANGLE\s*\((.*)\)$/i.exec(text)
  let name=angle?angle[1]:text
  if(angle){
    const parts=name.split(',').map(s=>s.trim()).filter(Boolean)
    // Common ANGLE format: "VENDOR, DEVICE (0x...) Direct3D11 vs_5_0 ps_5_0, D3D11"
    name=parts.length>=2?parts[1]:parts[0]??name
  }
  name=name
    .replace(/^ANGLE\s+\w+\s+Renderer:\s*/i,'')
    .replace(/\s*\(0x[0-9a-f]+\)/ig,'')
    .replace(/\s+Direct3D\d+.*$/i,'')
    .replace(/\s+vs_\d+_\d+.*$/i,'')
    .replace(/\s+OpenGL\s+ES.*$/i,'')
    .replace(/\s+Vulkan.*$/i,'')
    .replace(/\s+Metal.*$/i,'')
    .replace(/\s+/g,' ')
    .trim()
  if(!name||genericRendererPattern.test(name))return ''
  return name.slice(0,64)
}

export function describeGpu(raw:string|null|undefined,compact=false):GpuInfo{
  const renderer=(raw??'').trim()
  const label=shortenGpuLabel(renderer)
  let kind:GpuKind='unknown'
  if(softwarePattern.test(renderer))kind='software'
  else if(discretePattern.test(renderer))kind='discrete'
  else if(integratedPattern.test(renderer))kind='integrated'

  let hint=''
  if(kind==='software')hint='当前使用软件渲染 · 请开启硬件加速'
  else if(kind==='integrated'&&!compact)hint=(label||'核显')+' · 双显卡可切独显'
  else hint=label

  return {renderer,label,kind,hint}
}

export function readGpu(gl:WebGL2RenderingContext,compact=false):{gpu:GpuInfo;software:boolean}{
  let unmasked=''
  let fallback=''
  try{
    const info=gl.getExtension('WEBGL_debug_renderer_info')
    if(info){
      const value=gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
      if(typeof value==='string')unmasked=value
    }
    if(!unmasked){
      const value=gl.getParameter(gl.RENDERER)
      if(typeof value==='string')fallback=value
    }
  }catch{
    // Leave empty when privacy settings or context loss block renderer queries.
  }
  const software=!!unmasked&&strictSoftwarePattern.test(unmasked)
  return {gpu:describeGpu(unmasked||fallback,compact),software}
}
