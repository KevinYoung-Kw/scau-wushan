// SPDX-License-Identifier: MIT
import type {ContactPage} from './surface'

// Two treads on Teaching Building 6's southwest stairs straddle contact
// pages. Match the outer corners on faces 0 and 3 of the -8.11 page.
export function fitTeachingFlight(row:ContactPage,p:Float32Array){
  if(row.key!=='surface.ascent-r78-teaching.-8.12'||row.layer!=='ascent'||row.length!==37||p.length!==37*9)return
  const a=24*9,b=27*9,f=Math.fround
  if(p[a]===f(-248.45)&&p[a+1]===f(-.05)&&p[a+2]===f(379.85)&&
     p[a+6]===f(-235.53)&&p[a+7]===p[a+1]&&p[a+8]===f(392.1)){
    p[a]=-248.46
    p[a+2]=379.84
  }
  if(p[b]===f(-246.01)&&p[b+1]===f(.79)&&p[b+2]===f(377.37)&&
     p[b+6]===f(-233.09)&&p[b+7]===p[b+1]&&p[b+8]===f(389.63))p[b+8]=389.62
}
