// SPDX-License-Identifier: MIT
// Preserve the host's predicates and first-match priority. In the normal
// campus shader the entire road finish sits under nine preceding branches.
// Select the material once so those independent bodies can stay flat.
// Nothing is rewritten if the host changes a condition or nests them
// differently. In particular, label-only and legacy programs are untouched.
const options=[
 'lathe>.5','k>=108.&&k<=110.','k==107.','k>=104.&&k<=106.','k>=88.&&k<=95.',
 'k==3.','k==1.&&panel.z<-.5','k==6.||k==70.||panel.z>.5',
 'k==4.||k==7.||k==8.||k==9.'
];
const keys=options.map((c,i)=>(i?'}else ':'')+'if('+c+'){').concat('}else{');
const select=options.map((c,i)=>'('+c+')?'+i+':').join('')+options.length;

export function surfaceSwitch(source){
 const anchor='  #ifndef LABEL\n    '+keys[0],start=source.indexOf(anchor);
 if(start<0||source.includes('wsFinishKind'))return source;
 const last=source.indexOf('      int id=pigment(paint.rgb);',start);
 if(last<0)return source;
 const lines=source.slice(start,last).split('\n');
 let level=0,count=0;
 for(let i=1;i<lines.length;i++){
  const code=lines[i].split('//',1)[0].trim();
  if(!code)continue;
  if(code.startsWith('#')||code.includes('/*'))return source;
  if(!count||level===1&&code.startsWith('}')){
   if(code!==keys[count])return source;
   const lead=count?'}':'int wsFinishKind='+select+';';
   lines[i]='    '+lead+'\n    if(wsFinishKind=='+count+'){';
   count++
  }
  for(const ch of code){
   if(ch==='{')level++;
   if(ch==='}')level--;
   if(level<0)return source
  }
 }
 if(level!==1||count!==keys.length)return source;
 return source.slice(0,start)+lines.join('\n')+source.slice(last)
}

// Preserve all contributors and their order. Putting the live count in
// the loop condition helps drivers avoid unrolling 24 full shadow tests.
// Unknown host revisions and differently sized arrays keep native GLSL.
const fixtureHeader='  for(int i=0;i<24;i++){\n    if(i>=fixtureCount)break;\n    vec4 anchor=fixtureBase[i];';
const liveHeader='  for(int i=0;i<min(fixtureCount,24);i++){\n    vec4 anchor=fixtureBase[i];';
export function fixtureLoop16(source){
 if(!source.includes('uniform int fixtureCount;')||!source.includes('uniform vec4 fixtureBase[24];')||
    !source.includes('uniform vec2 fixtureRadii[24];')||!source.includes(fixtureHeader))return source;
 return source.replace(fixtureHeader,liveHeader)
}
