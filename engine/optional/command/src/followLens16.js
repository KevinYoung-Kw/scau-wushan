// SPDX-License-Identifier: MIT
// Decide the automatic bearing before the camera starts to turn. The
// ordinary boom still owns the exact optical axis and collision margin.
const gap=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
export function followLens16(P){
 let last,age=0;
 function reset(){last=undefined;age=0}
 function choose(p,d,tilt,course,dt,damage){
  if(!p||d>23||tilt>.86){reset();return course}
  age+=Math.max(0,dt);
  const old=last&&last.i===p.i&&last.j===p.j&&
   (p.x-last.x)**2+(p.z-last.z)**2<14**2?last:null;
  if(old&&age<.15&&(p.x-old.x)**2+(p.z-old.z)**2<.68&&
     Math.abs(d-old.d)<.75&&gap(course,old.course)<.17)return old.angle;
  const {x,z}=p,y=(p.y??P.height(x,z))+.86;
  const span=Math.cos(tilt)*d,top=y+Math.sin(tilt)*d;
  // The centre line on its own can leave half the screen inside a
  // facade. Reserve a little space on both sides of the near plane.
  function score(a){
   const sn=Math.sin(a),cs=Math.cos(a),X=x-sn*span,Z=z-cs*span;
   const block=P.hit(x,y,z,X,top,Z,damage);
   if(block)return -8+Math.min(1,Math.hypot(block.x-x,block.z-z)/span);
   let loss=P.hit(x,y-.41,z,X,top-.41,Z,damage)?.solid?2.1:0;
   const w=Math.min(.98,span*.155);
   for(const h of [w,-w]){
    if(P.hit(x,y,z,X+cs*h,top,Z-sn*h,damage))loss+=1.15
   }
   return -loss
  }
  let angle=course,value=score(course);
  if(value<0||old&&old.angle!==old.course){
   const turn=old?old.angle:course;
   const check=a=>{
    const v=score(a)-gap(a,course)*.85-gap(a,turn)*.38;
    if(v>value+.025){value=v;angle=a}
   };
   value-=gap(course,turn)*.38;
   if(old&&gap(turn,course)>.01)check(turn);
   if(value<-.095)for(let n=1;n<=12;n++){
    const r=n*.145;
    if(value>-.85*r)break;
    check(course-r);check(course+r)
   }
   if(value<-6)angle=course
  }
  last={i:p.i,j:p.j,x,z,d,angle,course};age=0;
  return angle
 }
 // When an automatic handover crosses a closed building, a continuous
 // flight would put the pivot inside the wall. Cut to the new target.
 function across(a,b,damage){
  if(Math.hypot(a.x-b.x,a.z-b.z)<1)return false;
  const h=P.height(a.x,a.z)+1.5,k=P.height(b.x,b.z)+1.5;
  return !!P.hit(a.x,h,a.z,b.x,k,b.z,damage)?.solid
 }
 return {choose,reset,across}
}
