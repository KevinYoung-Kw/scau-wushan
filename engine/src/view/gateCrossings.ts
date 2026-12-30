// SPDX-License-Identifier: MIT
// The four arms of the Yuezhou / Zijing junction north of the arch
// (video 01:22, Esri and Mapbox). Fit the bars to the existing 7.2 m
// carriageways. The two median cuts follow footways 854103408/409
// and the east pair follows 1492101753. Keep the gate apron separate.
export const gateCrossings=[
  // x, z, split-road half separation, swap X and Z, transverse slope
  [-132.00,456.63,5.60,false,-.017],
  [-132.95,494.01,5.48,false, .046],
  [-149.15,480.05,0,   true,  .036],
  [-115.74,480.13,4.08,true,  .009],
] as const

// Compute the signed distance to the nearest of seven 48 cm stripes.
// A divided road mirrors the same pattern across its unpainted median.
const number=(n:number)=>n.toFixed(4)
export const gateCrossingShader=/*glsl*/`
float gateBars(vec2 p,float separation,float slope){
  vec2 q=p+vec2(p.y,-p.x)*slope;
  float across=abs(q.x)-separation;
  float stripe=abs(across-clamp(floor(across+.5),-3.,3.))-.24;
  return max(stripe,abs(q.y)-1.85);
}
float gateCrossingCoverage(vec2 p,float pixel){
  if(any(greaterThan(abs(p-vec2(-132.,475.)),vec2(20.,22.))))return 0.;
  float edge=2.;
${gateCrossings.map(([x,z,gap,swap,slope])=>
  `  edge=min(edge,gateBars((p-vec2(${number(x)},${number(z)})).${swap?'yx':'xy'},${number(gap)},${number(slope)}));`).join('\n')}
  return (1.-smoothstep(-pixel,pixel,edge))*(1.-smoothstep(.22,.57,pixel));
}
`
