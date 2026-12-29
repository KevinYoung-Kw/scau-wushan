// SPDX-License-Identifier: MIT
import type {ContactPage} from './surface'

// At the Tianhe Archives the 33rd tread and the upper landing both
// resolve to +2.70 m. Their edges round apart by up to 10 mm. Extend
// only the landing's near edge by one contact unit, keeping both widths
// and the lower lobby intact. Its left corner occurs on both triangles.
export function fitArchivesFlight(row:ContactPage,p:Float32Array){
  if(row.key!=='surface.tianhe-flight.-17.-18'||row.layer!=='tianhe'||row.length!==68||p.length!==68*9)return
  const a=65*9,b=66*9,c=67*9,f=Math.fround
  if(p[a+3]!==f(-511.21)||p[a+5]!==f(-571.63)||p[a+6]!==f(-514.17)||p[a+8]!==f(-571.72)||
     p[b]!==f(-514.19)||p[b+2]!==f(-571.73)||p[b+3]!==f(-511.19)||p[b+5]!==f(-571.63)||
     p[c]!==p[b]||p[c+2]!==p[b+2])return
  for(let i=a+4;i<=c+1;i+=3)if(p[i]!==f(2.7))return
  p[c+2]=p[b+2]=-571.72
  p[b+5]=-571.62
}
