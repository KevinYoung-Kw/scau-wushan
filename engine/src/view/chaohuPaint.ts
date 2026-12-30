// SPDX-License-Identifier: GPL-3.0-only
// Frames in the mounted asphalt survey. Axis is X for a north/south
// carriageway. Tangent is measured in the road's transverse section.
export const chaohuBars=[
  // x, z, swapped, tangent, number, pitch, bar width, length, amber
  [-405,71.01,1,-.1,8,.89,.43,3.65,0],[-380.32,76.5,1,-.515,8,.89,.43,3.8,0],
  [-398.54,64,0,-.134,7,.97,.46,3.86,0],[-389.87,62.8,0,-.134,7,.97,.46,3.86,0],
  [-392.35,83.72,0,.006,13,.9,.442,3.71,0],
  [-392.75,151.93,0,.006,13,.9,.44,3.75,0],[-393.48,292.2,0,.006,13,.9,.44,3.77,0],
  [-384,180,1,-.009,6,.82,.4,2.65,0],
  [-399.45,55.7,0,-.134,7,.97,.46,3.1,1],[-389.23,88.93,0,.006,6,.74,.4,3.1,1],
  [-332.2,100,1,-.4,7,.91,.43,3.7,0]
] as const
const f=(n:number)=>n.toFixed(5)
const stripe=(j:number)=>{
  const [x,z,flip,s,n,d,w,h,amber]=chaohuBars[j]
  const k=Math.hypot(1,s),key=amber?'m.y':'m.x'
  return `    ${key}=min(${key},chaohuBarsAt((p-vec2(${f(x)},${f(z)})).${flip?'yx':'xy'},
      vec2(${f(1/k)},${f(s/k)}),vec4(${f((n-1)/2)},${f(d)},${f(w/2)},${f(h/2)})));`
}
const lines=(...ids:number[])=>ids.map(stripe).join('\n')
export const chaohuPaint=/*glsl*/`
float chaohuBarsAt(vec2 p,vec2 n,vec4 b){
  float t=abs(dot(p,n)),i=clamp(floor(t/b.y+b.x+.5),0.,2.*b.x)-b.x;
  return max(abs(t-i*b.y)-b.z,abs(dot(p,vec2(-n.y,n.x)))-b.w);
}
vec2 chaohuInk(vec2 p,float pixel){
  if(p.x< -413.||p.x> -325.||p.y< -9.||p.y>296.||pixel>.6)return vec2(0.);
  vec2 m=vec2(2.);
  if(p.x< -373.&&p.y>49.&&p.y<95.){
${lines(0,1,2,3,4,8,9)}
    m.y=min(m.y,abs(length(p-vec2(-392.73,72.37))-2.25)-.064);
  }
  if(p.x> -340.&&abs(p.y-100.)<6.){
${lines(10)}
  }
  if(abs(p.y-151.93)<3.){
${lines(5)}
  }
  if(abs(p.y-180.)<4.){
${lines(7)}
  }
  if(abs(p.y-292.2)<3.){
${lines(6)}
  }
  // A low, amber edge line around each planted nose. The narrow
  // outside lane ends at the crossings and resumes after the cut.
  if(p.x< -384.){
    bool north=p.y<62.;
    float u=abs(p.x+(north?394.36-(p.y-62.)*.131:392.36+(p.y-82.)*.00547));
    float halfStrip=north?.73:.86;
    float t=north?max(-8.-p.y,p.y-57.6):
      min(min(max(86.4-p.y,p.y-148.5),max(155.4-p.y,p.y-174.5)),
          min(max(185.5-p.y,p.y-215.4),max(232.4-p.y,p.y-287.1)));
    float nose=length(vec2(u,max(0.,t+halfStrip)))-halfStrip;
    m.y=min(m.y,abs(nose-.23)-.059);
    if(!north)m.x=min(m.x,max(t+.50,abs(u-4.70)-.054));
  }
  return (1.-smoothstep(vec2(-pixel),vec2(pixel),m))*(1.-smoothstep(.22,.56,pixel));
}
`
