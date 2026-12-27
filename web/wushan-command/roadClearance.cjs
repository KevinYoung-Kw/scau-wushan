// A diagonal bridge edge is rasterised as 1 m square obstacles. The
// staircase can consume an extra cell on each side of a legal driving lane.
// Refine only positive, already drivable route cells on surveyed wide roads.
// No addition to the ground mask, no modifying collision faces or sidewalk.
function refine(bytes,roads,wet){
 const P=require('./physical.js').physics(bytes);
 const {n,w,x0,z0,track,cost}=require('./contactData.js').unpackContact(bytes);
 const check=new Map();
 for(const [id,name,width,kind,pts] of roads){
  if(width<7||!['residential','unclassified','tertiary','secondary','service','primary'].includes(kind))continue;
  for(let j=1;j<pts.length;j++){
   const [u,v]=pts[j-1],[tx,tz]=pts[j],dx=tx-u,dz=tz-v,d=Math.hypot(dx,dz);
   if(d<=.1)continue;
   for(let k=0;k<=Math.ceil(d*2);k++){
    const t=Math.min(1,k/(d*2)),px=u+t*dx,pz=v+t*dz;
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
     const x=Math.round(px)+a,z=Math.round(pz)+b,i=x-x0+(z-z0)*w;
     // Only ambiguous 150 or 158 cm raster samples are eligible.
     if(track[i]<150||track[i]>=165||!cost[i]||(cost[i]&128)||(cost[i]&63)>22||check.has(i))continue;
     if(Math.hypot(x-px,z-pz)>Math.min(1.36,width*.5-2.25))continue;
     check.set(i,[x,z,id])
    }
   }
  }
 }
 const fixed={};
 outer:for(const [i,[x,z,id]] of check){
  const y=P.height(x,z);
  for(let a=0;a<24;a++){
   const angle=a*Math.PI/12,ex=x+Math.sin(angle)*1.85,ez=z+Math.cos(angle)*1.85;
   if(wet(ex,ez)||Math.abs(P.height(ex,ez)-y)>.53)continue outer;
   for(const h of [.45,1,1.55]){
    if(P.hit(x,y+h,z,ex,P.height(ex,ez)+h,ez))continue outer;
   }
  }
  track[i]=165;fixed[id]=(fixed[id]||0)+1
 }
 return {tested:check.size,refined:Object.values(fixed).reduce((a,b)=>a+b,0),bridges:[fixed['896046315.0'],fixed['871775482.0'],fixed['256585675.0']]}
}
module.exports={refine}
