// Keep the optical axis on the near side of campus geometry. The user's
// orbit, requested distance and scroll spring are never edited. A temporary
// obstruction shortens the rendered arm only, then recedes over a few frames.
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
const smooth=x=>(x=clamp(x,0,1),x*x*(3-2*x));
const range=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
export function cameraBoom(P){
 let extra=0,reach=1,linger=0,lastClear=0;
 function reset(){extra=0;reach=1;linger=lastClear=0}
 // The movement grid includes a clearance margin. A camera pivot in that
 // margin is still outside unless a real wall separates it from the street.
 const offsets=[1,0,-1,0,0,1,0,-1,1,1,-1,1,1,-1,-1,-1,2,0,-2,0,0,2,0,-2];
 function outside({x,y,z},damage){
  if(P.clear(x,z,.24))return true;
  for(let i=0;i<offsets.length;i+=2){
   const a=x+offsets[i],b=z+offsets[i+1];
   if(P.clear(a,b,.24)&&!P.hit(x,y,z,a,y,b,damage))return true
  }
  return false
 }
 function solve(at,eye,d,dt,damage,snap=false,floor=null,street=false){
  if(snap)reset();
  if(d>205){reset();return 1}
  const step=clamp(dt,0,.05);
  // Seen from above, a roof near the pivot may obscure the ground without
  // touching the camera. Check from the lens back to the pivot as well,
  // so a second, taller facade at the eye cannot hide behind that roof.
  const cruise=smooth((d-29)/31)*smooth((eye.y-at.y-12)/19);
  const cast=()=>P.hit(at.x,at.y,at.z,eye.x,eye.y,eye.z,damage);
  let initial=cast();
  // A thin horizontal face on a sloping pavement can sit a few
  // centimetres above the pivot. Pitching up under that face only
  // shrinks the boom further. Recheck from above the low surface,
  // without changing actor heights, map geometry or gameplay rays.
  if(initial?.solid&&initial.fort==null&&initial.ny<-.95&&range(initial,at)<2.6&&P.clear?.(at.x,at.z,.24)){
   const top=P.hit(at.x,at.y+2.2,at.z,at.x,at.y-.04,at.z,damage);
   if(top?.solid&&top.fort==null&&top.ny>.95&&Math.abs(top.y-initial.y)<.14&&top.y<at.y+1.19){
    const rise=Math.max(0,top.y+.13-at.y);
    at.y+=rise;eye.y+=rise;initial=cast()
   }
  }
  const aboveRoof=()=>{
   if(!cruise)return false;
   const back=P.hit(eye.x,eye.y,eye.z,at.x,at.y,at.z,damage);
   // Avoid classifying an eye inside a tall building as open air.
   return back&&eye.y-back.y>13&&!P.hit(eye.x,eye.y,eye.z,eye.x,eye.y+100,eye.z,damage);
  };
  const direct=initial&&cruise===1&&aboveRoof()?null:initial;
  const distance=direct?range(direct,at):d;
  const pitch=Math.asin(clamp((eye.y-at.y)/d,-1,1));
  // When pulling back towards the map, lift over the facade instead of
  // keeping the eye stuck at street level until the last pixel clears.
  const influence=Math.max(smooth((d-12)/19),smooth((3.8-distance)/2.8));
  let wanted=direct?influence*clamp(Math.acos(clamp((distance-.86)*Math.cos(pitch)/d,0,1))-pitch,0,1.553-pitch):0;
  if(d<35&&pitch<1.23){
   // Check the low silhouette as well. A railing that intercepts the
   // line to a knee but not to a helmet must not swing the boom through
   // 70 degrees every time the selected soldier changes posture.
   const low=floor==null?at.y:Math.min(at.y,floor);
   const dx=(eye.x-at.x)/Math.cos(pitch),dz=(eye.z-at.z)/Math.cos(pitch);
   const castAt=(v,y=low)=>P.hit(at.x,y,at.z,at.x+dx*Math.cos(v),y+d*Math.sin(v),at.z+dz*Math.cos(v),damage);
   const near=low<at.y-.005?castAt(pitch):direct;
   if(near||direct){
    // First find a shallow, unobstructed interval. Distinct objects
    // can overlap on screen, so always check the final optical axis.
    let lo=pitch,hi=0;
    for(let n=0;n<4;n++){
     const v=Math.min(1.445,pitch+.0875*(1<<n));
     if(!castAt(v)){hi=v;break}
     lo=v;if(lo>=1.445)break
    }
    if(hi){
     for(let n=0;n<4;n++){
      const v=(lo+hi)*.5;
      if(castAt(v))lo=v;else hi=v
     }
     const lift=Math.min(1.465,hi+.032)-pitch;
     if(direct||lift<.53){
      wanted=lift*(1-smooth((d-26)/9))+wanted*smooth((d-26)/9);
      if(wanted>=lastClear||linger<=0){lastClear=wanted;linger=.24}
     }
    }
   }
   // A detailed entrance can extend above its solid street wall. Use
   // the low silhouette even when tilting manually over that wall. The
   // clearance margin alone (water, roadsides) never triggers a lift.
   if(street&&P.clear&&pitch<1.16){
    const edge=direct?.solid?direct:pitch>.215&&castAt(.215);
    if(edge?.solid&&range(at,edge)<12.5){
     const occupied=r=>!outside({x:at.x+dx*r/d,y:at.y+2,z:at.z+dz*r/d},damage);
     let a=0,b=Math.min(12,d);
     if(occupied(b)){
      for(let n=0;n<7;n++){
       const r=(a+b)*.5;
       if(occupied(r))b=r;else a=r
      }
      // Hold a stable viewing angle as the boom rises further,
      // then let the regular long-range solver take over.
      const slope=Math.min(1.105,Math.acos(clamp((a-.31)/d,0,1)));
      wanted+=Math.max(0,slope-pitch-wanted)*(1-smooth((d-31)/4))
     }
    }
   }
  }
  if(linger>0){
   linger-=step;
   wanted=Math.max(wanted,lastClear*(1-smooth((d-26)/9)))
  }
  extra=snap?wanted:extra+(wanted-extra)*(1-Math.exp(-step*(wanted>extra?11:5.5)));
  if(extra<.0001)extra=0;
  let block=direct;
  if(extra&&cruise<1){
   const angle=Math.min(1.553,pitch+extra*(1-cruise)),q=Math.cos(angle)/Math.max(.0001,Math.cos(pitch));
   eye.x=at.x+(eye.x-at.x)*q;eye.z=at.z+(eye.z-at.z)*q;eye.y=at.y+Math.sin(angle)*d;
   block=cast();
   if(block&&aboveRoof())block=null;
   if(block&&extra<wanted&&d<26&&wanted<.78){
    // Walking into a low rail used to collapse a nine metre follow
    // shot to half a metre, and only then start lifting the camera.
    const upper=Math.min(1.5,pitch+wanted),delta=Math.cos(upper)/Math.cos(angle);
    const peek={x:at.x+(eye.x-at.x)*delta,y:at.y+Math.sin(upper)*d,z:at.z+(eye.z-at.z)*delta};
    if(!P.hit(at.x,at.y,at.z,peek.x,peek.y,peek.z,damage)){
     extra=upper-pitch;eye.x=peek.x;eye.y=peek.y;eye.z=peek.z;block=null
    }
   }
  }
  // The previous proportional minimum put the lens through a nearby wall
  // at long focal distances. Use a world-space margin, even at full zoom.
  const safe=block?clamp((range(block,at)-.54)/d,.06/d,1):1;
  reach=safe<=reach?safe:reach+(safe-reach)*(1-Math.exp(-step*7.5));
  if(reach>.99999)reach=1;
  if(reach<1){
   eye.x=at.x+(eye.x-at.x)*reach;eye.z=at.z+(eye.z-at.z)*reach;
   eye.y=at.y+(eye.y-at.y)*reach
  }
  return reach
 }
 return {solve,reset,outside}
}
