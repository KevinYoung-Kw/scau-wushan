// SPDX-License-Identifier: MIT
// Original burnt-out hulls. The simulation owns all visibility and lifetime data.
// Only models, shared mesh pools and short-lived particle vertices live here.
import * as T from 'three';
import {seenBy} from './visibility.js';
import {viewTraces,fieldBounds} from './fieldMemory.js';

const CAP=40,MAX_CLOSE=8,MAX_BURN=12,SCRAP=2;
const clamp=v=>Math.min(1,Math.max(0,v));
const halfWidth=[.99,1.55,0,1.25],length=[2.09,3.01,0,2.68];
const deck=[1.34,1.33,0,1.52],exhaust=[-1.31,-1.97,0,-1.73];
const liveWidth=[1.09,1.65,0,1.4],liveLength=[2.22,3.22,0,2.93];
const formation=[[0,0],[-.95,-1.45],[.95,-2.35],[-.24,-3.5]];
const SETTLE=.38;
const filtered=(state,team)=>!('sight' in state)&&!('wreckId' in state)&&
  (state.commandLog==null?!!viewTraces(state,team):
    Array.isArray(state.commandLog)&&!state.commandLog.some(Array.isArray));

// Wreck ids are not unit ids. A raw simulation must always have a sight bit.
// Both offline play and network clients normally consume logic.perspective,
// which removes undiscovered hulls, THEN strips the bits and simulation fields.
export function knownWreck(state,team,w){
  if(!w||(team!==0&&team!==1)||(w.t!==0&&w.t!==1)||w.hidden)return false;
  if(w.t===team)return true;
  if(w.seen!==undefined)return Number.isInteger(w.seen)&&!!(w.seen&(1<<team));
  return filtered(state,team);
}

// Separating axes in metres, with +Z forward. A circular exclusion zone
// also clears undamaged rows parked parallel to the road.
function overlaps(a,x,z,c,s,w,l){
  const dx=x-a.x,dz=z-a.z;
  const u=Math.abs(c*a.c+s*a.s),v=Math.abs(s*a.c-c*a.s);
  return Math.abs(dx*a.c-dz*a.s)<=a.w+u*w+v*l&&
    Math.abs(dx*a.s+dz*a.c)<=a.l+v*w+u*l&&
    Math.abs(dx*c-dz*s)<=w+u*a.w+v*a.l&&
    Math.abs(dx*s+dz*c)<=l+v*a.w+u*a.l;
}
function touches(a,x,z,c,s,w,l){
  return overlaps(a,x,z,c,s,w,l)||a.barrel&&overlaps(a.barrel,x,z,c,s,w,l);
}

// 2 = touching now, 1 = the swept footprint reaches it during the short
// settling animation. Never interpolate through an occupied hull on a seek.
function contact(a,x,z,yaw,w,l,speed){
  const travel=Number.isFinite(speed)?Math.min(5,Math.max(-5,speed*SETTLE)):0;
  const r=4.6+w+l+Math.abs(travel);
  if(!(Math.abs(x-a.x)<r&&Math.abs(z-a.z)<r))return 0;
  const c=Math.cos(yaw),s=Math.sin(yaw);
  if(touches(a,x,z,c,s,w,l))return 2;
  const d=travel*.5;
  return d&&touches(a,x+s*d,z+c*d,c,s,w,l+Math.abs(d))?1:0;
}

function occupation(a,units){
  let hit=0;
  for(const u of units){
    if(u.k!==2){
      hit=Math.max(hit,contact(a,u.x,u.z,u.yaw,liveWidth[u.k],liveLength[u.k],u.v));
    }else if(u.foot){
      // The squad centre can be on the other side of the road from its
      // survivors. Match crowd.js' interpolation by persistent member id.
      const f=u.foot,p=u.priorFoot,t=u.footTime;
      for(let i=0,j=0;i+6<f.length;i+=7){
        if(f[i+5]<=0)continue;
        let x=f[i+1],z=f[i+2];
        if(p&&t>=0&&t<1){
          while(j<p.length&&p[j]<f[i])j+=7;
          if(p[j]===f[i]&&Math.abs(p[j+1]-x)+Math.abs(p[j+2]-z)<500){
            x=p[j+1]*(1-t)+x*t;z=p[j+2]*(1-t)+z*t;
          }
        }
        if(Math.abs(x*.01-a.x)>8||Math.abs(z*.01-a.z)>8)continue;
        hit=Math.max(hit,contact(a,x*.01,z*.01,f[i+3]*.01,.39,f[i+6]&1024?1.14:.39,f[i+4]*.1));
        if(hit===2)return hit;
      }
    }else if(u.men){
      for(const m of u.men)if(m.hp>0){
        hit=Math.max(hit,contact(a,m.x,m.z,m.yaw,.39,m.pose===2?1.14:.39,m.speed));
        if(hit===2)return hit;
      }
    }else if(u.people==null){
      const c=Math.cos(u.yaw),s=Math.sin(u.yaw);
      for(const [dx,dz] of formation)
        hit=Math.max(hit,contact(a,u.x+c*dx+s*dz,u.z+c*dz-s*dx,u.yaw,.39,.39,u.v));
    }
    if(hit===2)break;
  }
  return hit;
}

// Four small islands for fire scale, ash deposits, wheel ends and narrow
// strips. RGBA holds reflectance, roughness, metalness and chalking. Generate
// once per pool, with wear following the seams and the edges of the burn.
function carbonFinish(){
  const data=new Uint8Array(128*128*4),grid=new Float32Array(32*32);
  let seed=19141;
  for(let i=0;i<grid.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;grid[i]=seed/4294967296-.5;
  }
  function grain(x,y){
    const i=Math.floor(x),j=Math.floor(y),s=x-i,t=y-j,a=(i+j*32)&1023;
    return (1-t)*(grid[a]*(1-s)+grid[(a+1)&1023]*s)+t*(grid[(a+32)&1023]*(1-s)+grid[(a+33)&1023]*s);
  }
  const ridge=(v,w)=>clamp(1-Math.abs(v)/w);
  for(let y=0,i=0;y<128;y++)for(let x=0;x<128;x++,i+=4){
    const tile=(x>>6)+(y>>6)*2,u=clamp(((x&63)-4)/55),v=clamp(((y&63)-4)/55);
    const a=Math.min(u,1-u),b=Math.min(v,1-v),e=Math.min(a,b);
    const f=grain(x*.111,y*.111),p=grain(x*.51,y*.51);
    let gray=1,ash=0,chip=0,joint=0,metal=.16,rough=.83;
    if(tile<2){
      const plume=tile===0?v+.41*u-.69:.55-.9*u+v*.29;
      const front=plume+.69*f+.23*p;
      ash=clamp(.35+2.3*front)*(.48+.53*f)+.46*ridge(front,.047);
      chip=ridge(e-.019,.026)*clamp(.55+2.6*p+f)+.37*ridge(front-.06,.043);
      joint=.38*ridge(e-.054,.023)+.46*ridge(front+.025,.068);
      gray=.64+.3*f+.21*clamp(front*5+.4);
      // Heat has lifted the coating around the two upper anchoring bolts.
      if(v>.71&&a<.24){
        const d=Math.hypot(a-.133,v-.86);
        joint+=.71*ridge(d-.049,.022);chip+=.72*ridge(d-.022,.023);
      }
    }else if(tile===2){
      const r=2*Math.hypot(u-.5,v-.5),angle=Math.atan2(v-.5,u-.5);
      const bolt=ridge(r-.612,.109)*clamp(2.7*Math.cos(8*angle)-1.56);
      joint=.56*ridge(r-.49,.08)+.49*ridge(r-.795,.052)+.68*bolt;
      chip=.8*ridge(r-.865,.052)+.62*ridge(r-.394,.052)+.46*ridge(r-.67,.054)*bolt;
      ash=clamp(.74*f+.36*p+.17-v*.12);
      gray=.92+.22*f;metal=.24;
    }else{
      const flow=grain(7*u,26*v);
      ash=clamp(.43*flow+.22*p+.57*ridge(b-.14,.095)-.08);
      chip=ridge(b-.06,.049)*clamp(.68+f+2*p);
      joint=.52*ridge(b-.252,.038)+.32*ridge(b-.015,.033);
      gray=.88+.29*flow;rough=.9;metal=.1;
    }
    data[i]=Math.max(21,Math.min(255,Math.round(100*(gray+ash+1.31*chip-joint))));
    data[i+1]=Math.round(255*clamp(rough+.15*ash-.39*chip+.1*joint));
    data[i+2]=Math.round(255*clamp(metal+.41*chip-.15*ash-.09*joint));
    data[i+3]=Math.round(255*clamp(ash+chip));
  }
  // The constant zero UV used by distant hulls, debris and deep cavities.
  data.set([100,237,59,0]);
  const map=new T.DataTexture(data,128,128);
  map.name='Wreck / scale, roughness, steel, ash';
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughnessMap:map,metalness:.23});
  mat.onBeforeCompile=shader=>{
    const rough='#include <roughnessmap_fragment>',metal='#include <metalnessmap_fragment>';
    if(!shader.fragmentShader.includes(rough)||!shader.fragmentShader.includes(metal))return;
    shader.fragmentShader=shader.fragmentShader.replace(rough,`
      vec4 fired = texture2D(roughnessMap, vRoughnessMapUv);
      float roughnessFactor = fired.g;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.28,.58,.14))), fired.a*.75)
                         * (2.55*fired.r);
    `).replace(metal,'float metalnessFactor = fired.b;');
  };
  mat.customProgramCacheKey=()=>'ws-wreck-finish-v1';
  return mat;
}

// Loft chamfered plates and broken pipe sections straight into one buffer.
// Colours are baked per facet and darken towards the underside. There is no
// separate wheel, vent, loose plate or turret draw call.
function shell(k,close){
  const tank=k===1,scout=k===0,W=halfWidth[k],L=length[k],H=deck[k];
  const vertices=[],colors=[],uv=[],color=new T.Color();
  const rubber=0x242222,iron=0x353536,ash=0x54514c,lip=0x70695e,soot=0x211f1e,scale=0x403b38,rust=0x754631;
  // Engine end is stripped, the opposite end keeps some dull green primer.
  // Distinguish baked ceramic ash, exposed rims and carbon in the cavities.
  // This is model-space shading shared by both sides and both distances.
  const fired={[rubber]:0x302f2d,[iron]:0x565351,[ash]:0x716d64,[lip]:0x928e82,
    [soot]:0x1d1c1b,[scale]:0x51514d,[rust]:0x645143};
  let seed=3619+k*7;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  function tri(a,b,c,hex){
    color.setHex(k===SCRAP?hex:fired[hex]);
    // Keep the original random sequence for every displaced piece.
    const light=.86+.21*random();
    const y=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
    const slope=y>0?1.09:y<0?.8:1;
    for(const p of [a,b,c]){
      vertices.push(p[0],p[1],p[2]);
      if(k===SCRAP||hex===soot){
        const v=light*(.68+.32*Math.min(1,p[1]));
        colors.push(color.r*v,color.g*v,color.b*v);
        continue;
      }
      const [x,h,z]=p;
      const hot=clamp(1-Math.abs(z-exhaust[k])/(.78*L)-Math.abs(x+.19)*.17);
      const oxide=hot*(hex===rubber?.12:.66),rim=clamp(1-Math.abs(h-.57)*2.1);
      const primer=(hex===scale||hex===ash)&&z<L-.1?
        clamp((h-.62)*3)*clamp(z/L*1.35+.13*x-.12):0;
      const edge=hex===lip?1.2:hex===scale&&h<.65?.66+.62*rim:1;
      const v=(.57+.43*clamp(h*1.68))*slope*(.68+.32*light)*edge;
      colors.push(color.r*v*(1+.13*oxide-.11*primer),
        color.g*v*(1-.16*oxide+.085*primer),color.b*v*(1-.33*oxide-.26*primer));
    }
  }
  function tex(tile,u,v){
    if(tile<0)uv.push(0,0);
    else uv.push(Math.round(((tile&1)*64+4.5+55*u)*255/128),
      Math.round(((tile>>1)*64+4.5+55*v)*255/128));
  }
  // cap flags let nested castings share the same rim without buried triangles.
  function bridge(a,b,paint,cap=paint,round=0,ends=3){
    const n=a.length;
    const phase=Math.round((a[0][2]+a[n>>1][2])*.643)+Math.round(a[0][0]*2.1)+Math.floor(a[0][1]*5);
    const face=round===2?2:round?3:(phase&1);
    for(let i=0;i<n;i++){
      const j=(i+1)%n;
      tri(a[i],a[j],b[j],paint);tri(a[i],b[j],b[i],paint);
      if(close){
        const w=Math.abs(a[i][0]-a[j][0])+Math.abs(a[i][2]-a[j][2]),h=Math.abs(a[i][1]-b[i][1]);
        const narrow=round||h<.19||w<.29;
        const t=paint===soot?-1:narrow?3:((phase+i)&1);
        const u=round?i/n:((phase>>1)&1),v=round?(i+1)/n:1-u;
        // Keep the spall front in proportion on long tapered hull cheeks.
        const span=narrow?1:Math.min(1,2.1*h/w);
        const lo=(1-span)*(.26+.16*(phase&3)),hi=lo+span;
        tex(t,u,lo);tex(t,v,lo);tex(t,v,hi);tex(t,u,lo);tex(t,v,hi);tex(t,u,hi);
      }
      if(i>0&&i+1<n&&ends){
        if(ends&1){
          tri(a[0],a[j],a[i],paint);
          if(close){
            const t=paint===soot?-1:face;
            tex(t,a[0][3],a[0][4]);tex(t,a[j][3],a[j][4]);tex(t,a[i][3],a[i][4]);
          }
        }
        if(ends&2){
          tri(b[0],b[i],b[j],cap);
          if(close){
            const q=cap===soot?-1:face;
            tex(q,b[0][3],b[0][4]);tex(q,b[i][3],b[i][4]);tex(q,b[j][3],b[j][4]);
          }
        }
      }
    }
  }
  function plate(x,y,z,w,h,l,paint,bevel=0,taper=1,drift=0,yaw=0,lean=0,top=paint){
    const cs=Math.cos(yaw),sn=Math.sin(yaw);
    function level(up){
      const f=up?taper:1,u=w*.5*f,v=l*.5*f,c=bevel*f;
      const pts=c?[[-u+c,v],[u-c,v],[u,v-c],[u,-v+c],[u-c,-v],[-u+c,-v],[-u,-v+c],[-u,v-c]]
        :[[-u,v],[u,v],[u,-v],[-u,-v]];
      return pts.map(([a,b])=>[x+a*cs+b*sn,y+(up?h:0)+lean*b,z+b*cs-a*sn+(up?drift:0),
        .5+.5*a/Math.max(u,v*.39),.5+.5*b/Math.max(v,u*.39)]);
    }
    bridge(level(0),level(1),paint,top);
  }
  function tube(a,b,r,paint,sides=7,end=r,cap=paint,ends=3){
    const axis=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
    const U=(Math.abs(axis.y)>.998?new T.Vector3(1,0,0):new T.Vector3(0,1,0)).cross(axis).normalize();
    const V=new T.Vector3().crossVectors(axis,U);
    function rim(p,r){
      return Array.from({length:sides},(_,i)=>{
        const q=i*Math.PI*2/sides,co=Math.cos(q)*r,si=Math.sin(q)*r;
        return [p[0]+U.x*co+V.x*si,p[1]+U.y*co+V.y*si,p[2]+U.z*co+V.z*si,.5+.5*co/r,.5+.5*si/r];
      });
    }
    bridge(rim(a,r),rim(b,end),paint,cap,r>.17&&Math.abs(axis.x)>.91?2:1,ends);
  }
  function finish(){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geo.setAttribute('uv',new T.Uint8BufferAttribute(close?uv:vertices.length*2/3,2,true));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geo.computeVertexNormals();geo.computeBoundingSphere();
    return geo;
  }
  if(k===SCRAP){
    // One shared patch of split plates and track links, normalized to the
    // original footprint. Height stays below the ankle on level ground.
    for(let j=0;j<18;j++){
      const a=j*2.4,r=.32+random()*.64;
      plate(Math.cos(a)*r,0,Math.sin(a)*r,.046+random()*.14,.009+random()*.026,
        .037+random()*.13,j%5===0?rust:j%3?iron:ash,0,.85,0,a+random(),.106);
    }
    return finish();
  }
  // Far and close shells share the same material, bent barrel and vent origin.
  function weapon(){
    if(tank){
      tube([.18,1.78,.81],[.52,1.54,1.95],.22,close?iron:ash,close?10:6,.16);
      tube([.49,1.56,1.85],[1.12,.93,4.08],.111,iron,close?10:5,.086);
      tube([1.04,1.01,3.81],[1.14,.91,4.16],.137,ash,close?10:5,.135,soot);
    }else tube([.11,H+.69,.11],[-.41,H+.42,scout?1.33:2.14],scout?.049:.092,ash,6);
  }
  const bay=exhaust[k],w=W*1.04;
  if(!close){
    plate(0,.16,0,W*1.56,.65,L*1.83,rubber,.23,1.09);
    plate(0,.7,0,W*1.94,H-.7,L*2,scale,.38,.82,-.16,0,0,iron);
    for(const sign of [-1,1]){
      const rimX=(W-.23)*sign;
      if(tank){
        plate(rimX,.035,0,.56,.15,L*1.7,rubber,.065);
        plate(rimX,.65,0,.56,.22,L*1.83,iron);
        plate(rimX,.18,0,.51,.48,L*1.73,soot);
      }else{
        const n=scout?2:4;
        for(let i=0;i<n;i++){
          const z=(i/(n-1)-.5)*L*1.28,x=W*sign,r=i===0&&sign===1?.43*.72:.43;
          tube([x-sign*.49,r,z],[x,r,z],r,rubber,6,r*.99,iron);
        }
      }
    }
    if(tank){
      plate(.067,H-.025,.13,2.37,.61,2.84,scale,.49,.75,-.14,.25,-.043,soot);
      plate(-.18,H+.52,.017,1.71,.126,1.97,ash,.29,.9,0,.25,-.052,iron);
    }else{
      plate(0,H-.018,.31,W*1.54,.59,L*1.27,scale,.21,.77,-.18,0,.023,ash);
      plate(.04,H+.18,L*.62,W*1.18,.23,.124,soot,0,.83,-.064);
      plate(.12,H+.52,-.12,scout?.79:1.18,scout?.29:.37,.97,iron,.18,.82,-.15,-.38,-.12,soot);
    }
    weapon();
    plate(0,H-.01,bay,w,.076,.79,soot,.065);
    return finish();
  }

  // Loft the keel, glacis and turret through continuous bands. Only the
  // uppermost and lowermost rings are closed; the intermediate seams share
  // vertices in model space instead of intersecting complete boxes.
  function casting(rows,yaw=0){
    const cs=Math.cos(yaw),sn=Math.sin(yaw);
    let last;
    for(let i=0;i<rows.length;i++){
      const [y,width,depth,z,c,paint]=rows[i],u=width*.5,v=depth*.5;
      const ring=[[-u+c,v],[u-c,v],[u,v-c],[u,-v+c],[u-c,-v],[-u+c,-v],[-u,-v+c],[-u,v-c]]
        .map(([a,b])=>[a*cs+b*sn,y,z+b*cs-a*sn,.5+.5*a/u,.5+.5*b/v]);
      if(i)bridge(last,ring,paint,iron,0,(i===1?1:0)|(i===rows.length-1?2:0));
      last=ring;
    }
  }

  // Lower two corners of a skirt are broken away. Bend an entire panel
  // about its top edge; the bearing stays attached even when it hangs low.
  function skirt(s,x,y,z,d,h,paint,lean,twist=0,fall=0){
    const cut=Math.min(.086,h*.26)/d;
    function face(offset){
      return [[cut,0],[1-cut,0],[1,.18],[1,1],[0,1],[0,.18]].map(([u,v])=>{
        const a=(.5-u)*d*s;
        return [s*(x+offset+lean*(1-v)+twist*a),y-h*(1-v)+fall*a,z+a,u,v];
      });
    }
    bridge(face(-.118),face(0),paint,paint,0,twist?3:2);
  }

  function wheel(s,z,y,r,idler,collapsed){
    const x=s*(W-(tank?.031:0)),n=tank?(idler?13:11):15;
    const at=t=>[x+s*t,y,z];
    // Outer shoulder, steel pressing and short hub. Lose the hub when a
    // wheel has collapsed and leave the centre dark inside its worn lip.
    tube(at(tank?-.48:-.41),at(-.023),r,rubber,n,r*.99,iron,2);
    tube(at(-.029),at(.024),r*.774,idler?ash:iron,n,r*.67,collapsed?rubber:scale,2);
    if(!collapsed)tube(at(.023),at(idler?.088:.067),r*(idler?.41:.29),scale,7,r*(idler?.29:.21),iron,2);
  }

  // Two continuous ribbons wrap the raised end wheels. Only the exposed
  // face and the leading edge of each tread shoe need separate triangles.
  function belt(s){
    const route=[],x=s*(W+.048),inside=s*(W-.48);
    for(const side of [1,-1])for(let j=0;j<=7;j++){
      const a=Math.PI*j/7,nz=side*Math.sin(a),ny=-side*Math.cos(a);
      route.push([side*2.35+.392*nz,.443+.392*ny,nz,ny]);
    }
    function quad(a,b,c,d,paint){
      if(s<0){const p=b;b=d;d=p}
      tri(a,b,c,paint);tri(a,c,d,paint);
      tex(3,0,0);tex(3,1,0);tex(3,1,1);tex(3,0,0);tex(3,1,1);tex(3,0,1);
    }
    function point([z,y,nz,ny],u,r=0){return [u,y+r*ny,z+r*nz]}
    for(let i=0;i<route.length;i++){
      const a=route[i],b=route[(i+1)%route.length];
      const A=point(a,x),B=point(b,x),C=point(a,x,-.073),D=point(b,x,-.073);
      quad(A,B,point(b,inside),point(a,inside),scale);
      quad(A,C,D,B,iron);
      quad(C,point(a,inside,-.073),point(b,inside,-.073),D,rubber);
      if(i===7)continue;
      const bottom=i===route.length-1,count=bottom?21:1;
      for(let j=0;j<count;j++){
        const from=(j+.12)/count,to=(j+.74)/count;
        const lo=a.map((v,k)=>v+(b[k]-v)*from),hi=a.map((v,k)=>v+(b[k]-v)*to);
        const rim=x+s*.019,p=point(lo,rim,.027),q=point(hi,rim,.027);
        quad(p,point(lo,x-s*.009,-.041),point(hi,x-s*.009,-.041),q,j%4?scale:iron);
        if(!bottom){
          quad(p,q,point(hi,inside,.027),point(lo,inside,.027),iron);
          quad(p,point(lo,inside,.027),point(lo,inside),point(lo,rim),ash);
        }
      }
    }
    for(let i=0;i<7;i++){
      const end=i===0||i===6,flat=i===4&&s===1;
      wheel(s,(i-3)*2.35/3,end?.443:flat?.36:.415,end?.311:flat?.243:.345,end,flat);
    }
    for(let i=-3;i<=3;i++){
      if(s===1&&i===1||s===-1&&i===-2)continue;
      const loose=s===1&&i===0,z=i*.778;
      const drop=loose?.81:1.148-.027*Math.abs(i);
      if(loose)tube([1.503,1.089,-.204],[1.581,.791,-.093],.046,iron,5,.04,iron,0);
      skirt(s,W+(loose?.056:.087),drop,z,.738,loose?.385:.445,i===-2?rust:ash,
        loose?.033:.032,loose?.146:0,loose?-.31:.034*(i%3));
      plate(s*(W+.039),drop-.017,z,.136,.048,.53,iron,0,.94,0,0,loose?-.31:.034*(i%3));
    }
  }

  function lamp(s){
    const x=s*(tank?1.118:.739*W),z=L-(tank?.241:.068),y=tank?1.119:1.092;
    // The live lamps have been burnt out. Leave one torn housing, a dark
    // socket and a dull outer ring; never restore lenses or team markings.
    plate(x,y-.161,z-.118,.427,.208,.403,scale,0,.92,.035,0,s*.087,iron);
    tube([x,y,z-.019],[x,y,z+.14],.1,iron,8,s===1?.076:.092,rubber,2);
    plate(x,y+.067,z-.048,.422,.056,.361,s===1?iron:scale,0,.91,0,.03*s,-.107);
  }

  function hatch(x,y,z,size){
    // A soot-filled opening, raised coaming and a lid propped against its hinge.
    tube([x,y-.045,z],[x,y+.056,z],size,scale,12,size*.96,iron,2);
    tube([x,y+.055,z],[x,y+.061,z],size*.803,iron,12,size*.79,soot,2);
    const hinge=z-size*.86,cz=hinge-.614*size,cy=y+.052+.757*size;
    tube([x-.166,y+.064,hinge],[x+.166,y+.064,hinge],.047,iron,6);
    tube([x,cy,cz],[x,cy+.034,cz+.04],size*.92,iron,12,size*.883,scale);
    tube([x,cy+.032,cz+.038],[x,cy+.044,cz+.052],size*.72,scale,10,size*.63,iron,2);
  }

  if(tank){
    casting([[.18,2.13,5.48,-.043,.23],[.69,2.748,5.99,0,.32,rubber],
      [.936,2.82,5.95,-.035,.28,scale],[H,2.42,5.098,-.362,.22,iron]]);
    for(const s of [-1,1]){
      belt(s);lamp(s);
      for(let j=-1;j<=1;j++){
        const lift=j<0?.042:j>0?-.044:s*.071;
        plate(s*1.304,1.038,j*1.79-.073,.541,.116,1.763,j?iron:scale,0,.98,0,0,lift);
      }
      plate(s*1.288,.856,2.673,.588,.127,.568,scale,0,.93,0,0,-.38);
      plate(s*1.304,.448,-2.799,.529,.62,.141,rubber,0,.91,-.048);
      plate(s*1.271,1.077,-2.567,.455,.134,.663,rust,0,.84,-.064);
      tube([s*1.286,1.19,-2.606],[s*1.431,1.163,1.69],.027,ash,5);
      tube([s*1.431,1.163,1.69],[s*1.315,1.093,1.796],.027,iron,5,.028,iron,0);
      plate(s*.534,.807,-2.978,.78,.234,.112,rubber,0,.862,.071);
      for(let j=0;j<3;j++)plate(s*.534,.841+j*.075,-3.032+j*.018,.683,.033,.087,iron,0,.96,0,0,.24);
    }
    casting([[H-.018,2.025,2.61,.057,.32],[1.49,2.531,2.884,.045,.438,iron],
      [1.891,2.008,2.487,-.062,.402,scale],[1.966,1.948,2.316,-.073,.354,iron]],.25);
    for(const s of [-1,1]){
      for(let i=-1;i<=1;i++){
        const z=i*.597,slip=i===-1&&s<0;
        skirt(s,1.161+s*.25*z,slip?1.761:1.861,z,.535,.358,i===1&&s===-1?rust:scale,
          slip?.227:.219,s*.25,slip?.179:-.043);
      }
      plate(s*.773+.243,1.471,.846-s*.187,.61,.378,.774,scale,.136,.746,-.118,.25+s*.192,.018,iron);
      plate(s*.496-.32,1.457,-1.274,.824,.276,.379,scale,0,.86,.034,.25,-.067);
      const x=s*.741-.318;
      tube([x,1.607,-1.319],[x,1.854,-1.403],.022,iron,5,.021,iron,0);
      tube([x,1.854,-1.403],[-.313,1.797,-1.479],.022,iron,5,.022,iron,0);
    }
    plate(.348,1.881,.204,.391,.22,.573,scale,.06,.82,-.035,.25);
    plate(.393,1.951,.474,.289,.091,.12,rubber,0,.88,0,.25);
    hatch(-.452,1.971,-.082,.292);
    weapon();
    tube([.518,1.54,1.949],[.582,1.482,2.161],.149,iron,9,.137,iron,2);
  }else{
    casting([[.288,W*1.283,L*1.71,-.047,.177],[.739,W*1.774,L*1.961,0,.205,scale],
      [1.081,W*1.933,L*1.958,-.033,.236,iron],[H,W*1.74,L*1.665,-.197,.188,scale]]);
    casting([[H-.082,W*1.753,L*1.294,.228,.158],[H+.042,W*1.682,L*1.266,.187,.202,iron],
      [H+.506,W*1.341,L*.959,-.018,.132,scale],[H+.557,W*1.239,L*.877,-.021,.101,iron]]);
    for(const s of [-1,1]){
      const axes=scout?[-1.36,1.36]:[-1.871,-.626,.626,1.871];
      for(const z of axes){
        const flat=z===axes[0]&&s===1;
        wheel(s,z,flat?.327:.426,flat?.32:.424,false,flat);
        plate(s*(W-.101),.879,z,.408,.112,.758,iron,0,.927);
        for(const d of [-1,1])plate(s*(W-.099),.793,z+d*.462,.396,.088,.305,scale,0,.947,0,0,-d*.624);
      }
      lamp(s);
      if(scout){
        plate(s*(W-.114),.391,-.018,.307,.068,.991,iron,0,.9);
        for(const d of [-1,1])tube([s*.735,.718,d*.37],[s*.923,.414,d*.37],.036,scale,5);
      }
      for(let i=-1;i<=1;i++)skirt(s,W*.927,H+.037,i*L*.407,.374*L,.342,i===-1?iron:scale,.112*W);
      const front=.585*L+.129;
      plate(s*W*.316,H+.176,front,W*.564,.206,.104,rubber,0,.909,-.216);
      plate(s*W*.316,H+.38,front-.198,W*.601,.052,.185,iron,0,.905);
      for(const z of [-.279,.42])skirt(s,W*.766,H+.431,z,.574,.214,rubber,.085*W);
      tube([s*W*.889,H+.036,-L*.57],[s*W*.913,H+.071,.613],.025,iron,5);
    }
    plate(.119,H+.518,-.12,scout?.812:1.172,scout?.242:.311,.942,iron,.16,.793,-.094,-.38,-.082,scale);
    hatch(-.047,H+(scout?.752:.801),-.142,.192);
    weapon();
  }

  plate(0,H-.01,bay,w,.076,.79,soot,.065);
  for(let j=-3;j<=3;j++)if(j!==1)
    plate(0,H+.064,bay+j*.104,w*.96,.04,.065,j===-1?rust:ash,0,1,0,j===0?.083:0,.13);
  // Local fragments retain the exact pre-refit sample stream for old saves.
  seed=3619+k*7;
  const skip=tank?2930:scout?916:1284;
  for(let i=0;i<skip;i++)random();
  for(let j=0;j<12;j++){
    const a=random()*6.283;
    plate(Math.cos(a)*(W+.43),.014,Math.sin(a)*(L+.14),.09+random()*.23,.023+random()*.061,
      .095+random()*.4,j%2?scale:iron,0,.77,0,a,.075);
  }
  return finish();
}

function closer(a,b){return a.rank-b.rank}
export function makeWrecks(scene,P,{sprite,mist,light,rand,wind={x:1,z:.3}}){
  const pools=Array(8).fill(null);
  const records=Array.from({length:CAP},()=>({})),visible=[];
  const sites=new Map(),known=[],units=[];
  let seat,room,lastTime=-1,stamp=0;
  const mat=carbonFinish();
  const pose=new T.Object3D(),tint=new T.Color(),vent=new T.Vector3();
  const stats={visible:0,close:0,burning:0,smoking:0,batches:0,debris:0,settling:0};
  let closed=false;
  function pool(k,detail){
    const key=k+(detail?4:0);
    if(!pools[key]){
      const mesh=new T.InstancedMesh(shell(k,detail),mat,detail?MAX_CLOSE:CAP);
      mesh.name=k===SCRAP?'Field / wreck debris':'Field / wreck '+k+(detail?' close':' distant');
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.visible=false;mesh.count=0;mesh.frustumCulled=false;
      mesh.receiveShadow=detail;
      pools[key]=mesh;scene.add(mesh);
    }
    return pools[key];
  }
  // Warm the instanced, vertex-coloured vehicle debris program before the
  // first casualty is visible. Count stays zero until a real wreck arrives.
  pool(1,false).setColorAt(0,tint);
  function combustion(w,age,distant){
    const k=w.k,seed=w.id*761,amp=k===1?1:k===3?.87:.7;
    const heat=clamp((18*amp-age)/(12*amp))*clamp(age*4);
    const smoke=clamp((51*amp-age)/(32*amp))*clamp(age*2.1);
    if(!smoke)return;
    stats.smoking++;
    vent.set(-.14,deck[k]+.12,exhaust[k]).applyMatrix4(pose.matrix);
    const {x,y,z}=vent;
    // Smoke segments are laid down oldest first, drifting downwind as they rise.
    const n=distant?5:12;
    for(let j=n-1;j>=0;j--){
      const interval=4.6/n,step=Math.floor(age/interval)-j;
      if(step<0)continue;
      const life=age-step*interval,f=life/4.6,seed2=seed+step*19;
      const alpha=smoke*(distant?1:.78)*(1-f)**1.42*clamp(life*4.2);
      const width=(.61+3.45*f)*(.87+.33*rand(seed2+1))*amp;
      const drift=life*(.19+.68*f);
      const shiftX=wind.x*drift+.49*Math.sin(life*1.37+seed)*f;
      const shiftZ=wind.z*drift+.59*Math.sin(life*1.56+seed2)*f;
      const height=(1.78+.41*heat)*amp*life;
      const grey=.053+.24*f+.09*(1-smoke)+rand(seed2+2)*.041;
      sprite(mist,x+shiftX,y+height,z+shiftZ,width,1.22,
        .73*rand(seed2+3)-life*.33,seed2%3,grey,grey*.98,grey*.93,alpha);
    }
    if(!heat)return;
    stats.burning++;
    const flicker=.83+.17*Math.sin(seed+age*18.6)*Math.cos(age*6.4);
    sprite(light,x,y+.18,z,amp*1.76,.82,0,6,1.9,.39,.038,heat*flicker);
    for(let j=0;j<(distant?2:7);j++){
      const key=seed+31*j;
      const q=(age*(1.23+rand(key))+rand(key+1))%1;
      const flow=Math.sin(q*Math.PI),width=amp*(.31+.23*rand(key+3))*(.53+heat*.55);
      const dx=(rand(key+4)-.5)*.87*amp,dz=(rand(key+5)-.5)*.62;
      const rise=q*(.62+1.15*rand(key+6))*amp*(.47+.53*heat);
      const hotspot=vent.set(dx,deck[k]+.135,exhaust[k]+dz).applyMatrix4(pose.matrix);
      const px=hotspot.x+q*(.21*wind.x+Math.sin(age*7+key)*.13);
      const pz=hotspot.z+q*(.21*wind.z+.17*Math.cos(age*5.9+key));
      sprite(light,px,hotspot.y+rise,pz,width,1.42+.7*q,-.17+.18*Math.sin(key+age*5),4+(key&1),
        2.42,.74*(1-q*.65),.19,heat*flow*(1-q*.47));
      if(!distant)sprite(light,hotspot.x,hotspot.y,hotspot.z,width*.86,.56,.06,6,
        2.35,.84,.062,heat*flicker);
    }
    if(!distant&&heat>.18)for(let j=0;j<5;j++){
      const q=(age*(.62+.23*rand(seed+j))+j*.211)%1;
      sprite(light,x+q*(.65*wind.x+.48*Math.sin(age*1.83+j)),y+q*3.4*amp,z+q*(.65*wind.z+Math.sin(j*7.2+q)),
        .039,2.34,-.44+.23*Math.cos(seed+j+age*4),6,3.5,.86,.09,clamp(1-q)*heat);
    }
  }
  function reset(cut=false){
    if(cut)sites.clear();
    for(const mesh of pools)if(mesh){mesh.count=0;mesh.visible=false}
    stats.visible=stats.close=stats.smoking=stats.burning=stats.batches=stats.debris=stats.settling=0;
    visible.length=known.length=units.length=0;
  }
  function draw(game,time,low,eye,back){
    reset();
    const s=game.s;
    if(closed||game.lab||!s.wrecks?.length){sites.clear();return}
    if(seat!==game.team||room!==game.room?.code||time<lastTime)sites.clear();
    seat=game.team;room=game.room?.code;lastTime=time;stamp++;
    const cap=low?20:CAP,b=fieldBounds(P,s.rules);
    // State belongs to this observer and follows wreck ids across network
    // snapshots, changes in draw budget and camera cuts. Never write to s.
    let changed=false;
    for(const w of s.wrecks){
      if(!knownWreck(s,game.team,w)||!Number.isInteger(w.id)||w.id<0||
        (w.k!==0&&w.k!==1&&w.k!==3)||!Number.isFinite(w.x)||!Number.isFinite(w.z)||
        !Number.isFinite(w.yaw)||!Number.isFinite(w.at)||w.at>time||
        w.x<b[0]||w.x>b[2]||w.z<b[1]||w.z>b[3]||
        w.y!=null&&!Number.isFinite(w.y))continue;
      let a=sites.get(w.id);
      if(!a||a.at!==w.at||a.x!==w.x||a.z!==w.z||a.yaw!==w.yaw||a.k!==w.k||a.t!==w.t){
        a={id:w.id,t:w.t,k:w.k,at:w.at,x:w.x,z:w.z,yaw:w.yaw,c:Math.cos(w.yaw),s:Math.sin(w.yaw),
          w:halfWidth[w.k]+.14,l:length[w.k]+.15,start:Infinity,merged:false};
        // The bent barrel extends beyond the tank's front plate at chest
        // height. Protect its narrow outline without widening the tank.
        if(w.k===1)a.barrel={x:w.x+3.55*a.s+.965*a.c,z:w.z+3.55*a.c-.965*a.s,
          c:Math.cos(w.yaw+.28),s:Math.sin(w.yaw+.28),w:.2,l:.8};
        sites.set(w.id,a);changed=true;
      }
      a.y=w.y;a.stamp=stamp;known.push(a);
    }
    if(known.length!==sites.size)for(const [id,a] of sites)if(a.stamp!==stamp)sites.delete(id);
    if(!known.length)return;
    // Both lists are filtered before intersections. Unknown actors cannot
    // leave a trail of flattened hulls or displace anything in the pool.
    const disclosed=s.sight||filtered(s,seat);
    for(const u of s.u||[])if(u&&!u.hidden&&!u.dead&&!u.out&&(u.hp==null||u.hp>0)&&
      (u.t===seat||disclosed&&seenBy(s,seat,u.i))&&Number.isFinite(u.x)&&Number.isFinite(u.z))units.push(u);
    if(changed)for(const a of known)for(const b of known){
      const p=b.barrel;
      if((b.at>a.at||b.at===a.at&&b.id>a.id)&&Math.abs(a.x-b.x)<9&&Math.abs(a.z-b.z)<9&&
        (touches(a,b.x,b.z,b.c,b.s,b.w,b.l)||p&&touches(a,p.x,p.z,p.c,p.s,p.w,p.l))){
        // The newest loss owns the silhouette. Coalesce cold marks at the
        // same impact site but keep both sources while either is burning.
        a.start=-Infinity;
        if((a.x-b.x)**2+(a.z-b.z)**2<1.44)a.merged=true;
      }
    }
    for(const w of known){
      const age=time-w.at;
      if(w.merged&&age>=51)continue;
      if(time-w.start<SETTLE){
        const hit=occupation(w,units);
        if(hit===2)w.start=-Infinity;
        else if(hit===1)w.start=Math.min(w.start,time);
      }
      const q=clamp((time-w.start)/SETTLE);
      const y=Number.isFinite(w.y)?w.y:P.height(w.x,w.z);
      const dx=eye.x-w.x,dy=eye.y-y,dz=eye.z-w.z,d2=dx*dx+dy*dy+dz*dz;
      if(!Number.isFinite(d2)||d2>(low?36864:59536)||dx*back.x+dy*back.y+dz*back.z< -6)continue;
      const rank=d2+Math.min(50,age)*6+(q===1&&age>=51?625:0);
      let slot;
      if(visible.length<cap){
        slot=records[visible.length];visible.push(slot);
      }else{
        let last=visible[0];
        for(const entry of visible)if(entry.rank>last.rank)last=entry;
        if(rank>=last.rank)continue;
        slot=last;
      }
      slot.w=w;slot.y=y;slot.age=age;slot.d2=d2;slot.rank=rank;slot.sink=q*q*(3-2*q);
    }
    visible.sort(closer);
    // Keep the original six draw-call ceiling even when all three classes
    // need both LODs and the common scrap pool is in use.
    let mask=0,close=0,lastKind=-1;
    for(const rec of visible){
      const kind=rec.sink===1?SCRAP:rec.w.k;
      rec.detail=kind!==SCRAP&&rec.d2<(low?676:2916)&&close<(low?3:MAX_CLOSE);
      const bit=1<<(kind+(rec.detail?4:0));
      if(rec.detail){close++;if(!(mask&bit))lastKind=kind}
      mask|=bit;
    }
    const demote=mask===0xbf?lastKind:-1;
    for(const rec of visible){
      const {w,y,age,d2,sink}=rec,{k,x,z,yaw,c:cs,s:sn}=w;
      const detailed=rec.detail&&k!==demote,debris=sink===1;
      const mesh=pool(debris?SCRAP:k,detailed),index=mesh.count++;
      const l=length[k]*.73;
      const along=Math.max(-.28,Math.min(.28,(P.height(x+sn*l,z+cs*l)-P.height(x-sn*l,z-cs*l))/(2*l)));
      const cross=Math.max(-.22,Math.min(.22,(P.height(x+cs,z-sn)-P.height(x-cs,z+sn))*.5));
      pose.position.set(x,y+.028,z);
      pose.rotation.set(-Math.atan(along),yaw,Math.atan(cross),'YXZ');
      if(debris)pose.scale.set(halfWidth[k],1,length[k]);
      else pose.scale.set(1,1-.96*sink,1);
      pose.updateMatrix();
      mesh.setMatrixAt(index,pose.matrix);
      const burn=(.88+.23*rand(w.id*11))*(debris?1:1-.69*sink);
      mesh.setColorAt(index,tint.setRGB(burn,burn*.988,burn*.956));
      stats.visible++;if(detailed)stats.close++;
      if(debris)stats.debris++;else if(sink>0)stats.settling++;
      // A recorded hull keeps its original height. Only stamp contact soot
      // where the local ground really supports that hull.
      if(d2<7700&&Math.abs(y-P.height(x,z))<.25){
        const radius=halfWidth[k]*(1.79-.46*sink),size=length[k]*(1.59-.44*sink);
        mist.quad(x,y+.049,z,cs*radius,cross*radius,-sn*radius,
          -sn*size,-along*size,-cs*size,debris?w.id%3:6,.013,.011,.011,.86);
      }
      if(stats.smoking<(low?5:MAX_BURN)&&age<51&&d2<42025){
        if(debris){pose.scale.set(1,.04,1);pose.updateMatrix()}
        combustion(w,age,low||d2>5776);
      }
      rec.w=null;
    }
    for(const mesh of pools)if(mesh?.count){
      mesh.visible=true;mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;
      stats.batches++;
    }
  }
  function dispose(){
    if(closed)return;
    closed=true;reset();sites.clear();
    for(const mesh of pools)if(mesh){
      mesh.removeFromParent();mesh.geometry.dispose();mesh.dispose();
    }
    pools.fill(null);mat.roughnessMap.dispose();mat.dispose();
  }
  return {draw,reset,dispose,stats};
}
