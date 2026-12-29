// SPDX-License-Identifier: MIT
import type {ContactPage} from './surface'

// On three of the library's 32 south treads, independently rounded
// corners leave a slit along the diagonal (up to 2.2 mm). Use the outer
// endpoint already present on each side. Neither rise nor run changes.
export function fitLibraryFlight(row:ContactPage,p:Float32Array){
  if(row.key!=='surface.ascent-library.-16.0'||row.layer!=='ascent'||
     row.length!==63||p.length!==63*9)return
  function weld(face:number,corner:number,mate:number,other:number,x:number,y:number,z:number,from:number){
    const a=face*9+corner*3,b=mate*9+other*3
    if(p[a]!==Math.fround(x)||p[b]!==Math.fround(from)||p[a+1]!==Math.fround(y)||
       p[a+2]!==Math.fround(z)||p[a+1]!==p[b+1]||p[a+2]!==p[b+2])return
    p[b]=p[a]
  }
  weld(1,0,39,0,-513.23,5.22,15.70,-513.22)
  weld(6,0,44,0,-513.75,5.95,13.19,-513.74)
  weld(44,2,6,1,-486.43,5.95,7,-486.44)
  weld(23,0,61,0,-515.52,8.43,4.67,-515.51)
}
