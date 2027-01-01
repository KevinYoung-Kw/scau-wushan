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
 // straight segment would put the pivot inside the wall.
 function across(a,b,damage){
  if(Math.hypot(a.x-b.x,a.z-b.z)<1)return false;
  const h=P.height(a.x,a.z)+1.5,k=P.height(b.x,b.z)+1.5;
  return !!P.hit(a.x,h,a.z,b.x,k,b.z,damage)?.solid
 }
 // The two opposing casts can see different faces of the same corner.
 // Intersect parallels through the subjects, then round that turn. Do not
 // ask the simulation for a path or change the player's bearing or zoom.
 function corner(a,b,damage){
  const {x,z,d,angle,tilt}=a,dx=b.x-x,dz=b.z-z,L=Math.hypot(dx,dz);
  if(!P.segment||L<3||L>19||d<7||d>12||tilt<.18||tilt>.55)return;
  const y=P.height(x,z)+1.5,h=P.height(b.x,b.z)+1.5;
  const r=P.hit(x,y,z,b.x,h,b.z,damage),s=P.hit(b.x,h,b.z,x,y,z,damage);
  if(!r?.solid||!s?.solid||Math.abs(r.ny)>.1||Math.abs(s.ny)>.1)return;
  const det=r.nx*s.nz-r.nz*s.nx;
  if(!(Math.abs(det)>.7))return;
  const u=(s.nx*dx+s.nz*dz)/det,cx=x-r.nz*u,cz=z+r.nx*u;
  const left=Math.abs(u),right=Math.hypot(cx-b.x,cz-b.z);
  if(left<1||right<1||left+right>1.65*L)return;
  const out=Math.min(2,left*.25),inside=Math.min(3,right*.25);
  const ax=cx+r.nx*out,az=cz+r.nz*out,bx=cx-s.nx*inside,bz=cz-s.nz*inside;
  const sn=Math.sin(angle),cs=Math.cos(angle),reach=d*Math.cos(tilt);
  const ex=-sn*reach,ez=-cs*reach,ey=d*Math.sin(tilt);
  function sample(t,p){
   const l=1-t,j=l**3,k=t**3,w=3*l*t;
   return {x:j*x+w*(l*ax+t*bx)+k*p.x,z:j*z+w*(l*az+t*bz)+k*p.z}
  }
  function safe(prev,p,cuts){
   const X=p.x,Z=p.z,Y=p.y=P.height(X,Z)+.86;
   const hit=(x,y,z,X,Y,Z)=>P.hit(x,y,z,X,Y,Z,cuts);
   if(!P.segment(prev.x,prev.z,X,Z,.24)||Y+ey<P.height(X+ex,Z+ez)+1.45||
     hit(prev.x,prev.y,prev.z,X,Y,Z)||
     hit(prev.x+ex,prev.y+ey,prev.z+ez,X+ex,Y+ey,Z+ez)||
     hit(X,Y-.47,Z,X+ex,Y+ey-.47,Z+ez)||hit(X,Y+.36,Z,X+ex,Y+ey+.36,Z+ez))return false;
   for(const w of [-.45,0,.45])if(hit(X,Y,Z,X+ex+w*cs,Y+ey,Z+ez-w*sn))return false;
   return true
  }
  const start={x,y:y-.64,z},n=Math.ceil((left+right)*1.5);
  let prev=start;
  for(let i=0;i<=n;i++){
   const next=sample(i/n,b);
   if(!safe(prev,next,damage))return;
   prev=next
  }
  // Validate the actual interpolated subject and current obstacles again.
  // A newly closed passage falls back to the same direct handover.
  prev=start;
  return (t,p,cuts)=>{
   if(p?.i!==b.i||p.j!==b.j||(p.x-b.x)**2+(p.z-b.z)**2>9)return;
   const next=sample(t,p);
   if(safe(prev,next,cuts))return prev=next
  }
 }
 return {choose,reset,across,corner}
}
