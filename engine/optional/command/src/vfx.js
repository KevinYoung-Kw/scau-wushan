// SPDX-License-Identifier: MIT
// Wushan exercise • two transparent batches, with no per-particle scene nodes.
// Spatial units are metres. All ages follow the simulation, including pause and fast forward.
import * as T from 'three';
import {makeWrecks} from './wrecks.js';
import {seenBy} from './visibility.js';
import {fieldBounds,groundContact,visibleShot,visibleMark,viewTraces} from './fieldMemory.js';

const sat=x=>Math.max(0,Math.min(1,x));
const smooth=t=>t*t*(3-2*t);
function rand(n){
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}
function noise(x,y){
  const i=Math.floor(x),j=Math.floor(y),u=smooth(x-i),v=smooth(y-j),n=i+j*997;
  return (rand(n)*(1-u)+rand(n+1)*u)*(1-v)+(rand(n+997)*(1-u)+rand(n+998)*u)*v;
}

// A single atlas for vapour, flame, tracers and the scorched ground.
// The directional shading follows the noise ridges, keeping the curls legible up close.
function atlas(){
  const N=96,bytes=new Uint8Array(N*N*12*4);
  for(let tile=0;tile<12;tile++)for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const x=(i+.5)*2/N-1,y=(j+.5)*2/N-1,d=x*x+y*y;
    const off=4*((tile&3)*N+i+((tile>>2)*N+j)*4*N);
    if(d>=1&&tile!==11&&tile!==7)continue;
    let a=0,r=1,g=1,b=1;
    if(tile===11){
      // A collimated white core opens into a ragged amber plume. Keep
      // transparent space around every edge, including the barrel end.
      const q=(x+1)*.5,curl=noise(4*x+88,4*y+77)-.5;
      const swirl=noise(6*x+44,14*y+curl)-.5;
      const edge=Math.abs(y+(.11*curl+.22*swirl)*q);
      const width=.095+.39*smooth(sat(q*3.6))+.21*q;
      const heat=sat(1.25-q-1.38*edge/width);
      a=smooth(sat((1-q+curl*.18-edge/width+.17*swirl)*2.4))*
        smooth(sat((q-.01)*19))*smooth(sat((.99-q)*9));
      g=.12+.85*heat;b=.034+.76*heat**3;
    }else if(tile>=8){
      // The depressed centre, chipped rim and radial soot share one
      // footprint. Offset the lobes to break up circular silhouettes.
      const seed=tile*91,rock=noise(4*x+seed,4*y)-.5;
      const grit=noise(21*x-seed,21*y)-.5,grain=rand(off)-.5;
      const r0=Math.sqrt(d),u=x/(r0+.015),v=y/(r0+.015);
      const ray=noise(16*u+seed,16*v)-.5;
      const radius=r0*(1+.45*rock+.25*grit+.45*ray);
      const inside=sat((.36-radius)*7),rim=sat(1-Math.abs(radius-.355)*9);
      const soot=sat(1-radius+.12*grain+.18*grit);
      const hotEdge=rim*(.3+.44*grit+.27*grain-.18*v);
      const tone=.02+hotEdge+(.03+.05*grain)*soot;
      const base=tile===8?.84:tile===9?.94:.63;
      r=Math.max(0,tone);g=r*(tile===8?.84:.67);b=r*(tile===8?.74:.43);
      a=smooth(sat((1-d)*2.7))*base*sat(inside*.42+rim*.19+soot*(.86+ray*.59+.22*grain));
    }else if(tile===7){
      a=Math.pow(1-y*y,6)*smooth(sat((x+1)*.66))*smooth(sat((1-x)*5));
    }else if(tile===6){
      a=Math.pow(sat(1-Math.sqrt(d)),2.85);
    }else if(tile===3){
      const curl=y+.2*x*x,edge=.72-.21*x;
      const shape=x*x*1.21+curl*curl/(edge*edge);
      a=smooth(sat((1-shape)*12));
      r=g=b=sat(.8+.23*y-.11*x+.13*Math.exp(-44*curl*curl));
    }else if(d<1){
      const u=2.55*x+tile*37.5+5,v=2.55*y+10;
      const p=u+noise(u,v)*.88,q=v+noise(v,u)*.88;
      const coarse=noise(p,q);
      const f=coarse*.47+noise(p*2.08,q*2.08)*.28+noise(p*4,q*4)*.15+
              noise(p*9,q*9)*.07+noise(p*19,q*19)*.03;
      const edge=smooth(sat((1-d)*3.5)),body=sat(1-d*1.47+(f-.54)*2.5);
      a=edge*body*(.43+.73*f);
      if(tile<=3){
        const relief=coarse-noise(p-.11,q+.16);
        r=g=b=sat(.45+.32*f+.18*y+relief*1.25);
      }else{
        const hot=sat(.5+f*1.5-d*1.1);
        r=1;g=.06+hot*hot*.56;b=hot**5*.23;
        a=edge*sat(body*1.35-.07)*(.6+.45*f);
      }
    }
    bytes[off]=255*r;bytes[off+1]=255*g;bytes[off+2]=255*b;bytes[off+3]=255*sat(a);
  }
  const t=new T.DataTexture(bytes,4*N,3*N,T.RGBAFormat);
  t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;
  t.generateMipmaps=true;t.needsUpdate=true;t.name='Field / vapour atlas';
  return t;
}

function batch(scene,map,cap,hot){
  const geo=new T.BufferGeometry(),index=new Uint16Array(cap*6);
  for(let i=0;i<cap;i++){const k=i*4;index.set([k,k+1,k+2,k,k+2,k+3],6*i)}
  geo.setIndex(new T.BufferAttribute(index,1));
  function buffer(name,n){
    const a=new T.BufferAttribute(new Float32Array(cap*4*n),n).setUsage(T.DynamicDrawUsage);
    geo.setAttribute(name,a);return a;
  }
  const pos=buffer('position',3),uv=buffer('uv',2),col=buffer('color',4);
  const mat=new T.MeshBasicMaterial({map,vertexColors:true,transparent:true,depthWrite:false,
    fog:false,toneMapped:false,blending:hot?T.AdditiveBlending:T.NormalBlending});
  const mesh=new T.Mesh(geo,mat);
  mesh.name=hot?'Field / firing':'Field / dust';mesh.renderOrder=hot?32:31;
  mesh.frustumCulled=false;mesh.visible=false;scene.add(mesh);
  let n=0;
  function quad(x,y,z,ax,ay,az,bx,by,bz,tile,r,g,b,alpha){
    if(n===cap||alpha<.003)return;
    const i=n++*4,t=(tile&3)*.25,v=(tile>>2)/3;
    pos.setXYZ(i,x-ax-bx,y-ay-by,z-az-bz);
    pos.setXYZ(i+1,x+ax-bx,y+ay-by,z+az-bz);
    pos.setXYZ(i+2,x+ax+bx,y+ay+by,z+az+bz);
    pos.setXYZ(i+3,x-ax+bx,y-ay+by,z-az+bz);
    uv.setXY(i,t+.002,v+.003);uv.setXY(i+1,t+.248,v+.003);
    uv.setXY(i+2,t+.248,v+.33);uv.setXY(i+3,t+.002,v+.33);
    for(let j=i;j<i+4;j++)col.setXYZW(j,r,g,b,alpha);
  }
  // Draped patches share the mist draw call. The normal points up and the
  // centre follows the same terrain as the tracks, even on crowned roads.
  const grid=new Float32Array(25*3);
  function patch(x,z,size,angle,cells,height,bounds,tile,alpha){
    if(n+cells*cells>cap||alpha<.003)return false;
    const c=Math.cos(angle)*size,s=Math.sin(angle)*size,step=cells+1;
    let k=0;
    for(let j=0;j<step;j++)for(let i=0;i<step;i++){
      const u=2*i/cells-1,v=1-2*j/cells,X=x+u*c-v*s,Z=z+u*s+v*c;
      if(X<bounds[0]||X>bounds[2]||Z<bounds[1]||Z>bounds[3])return false;
      const y=height(X,Z);
      if(!Number.isFinite(y))return false;
      grid[k++]=X;grid[k++]=y+.025;grid[k++]=Z;
    }
    const base=(tile&3)*.25+.002;
    const write=(i,k,u,v)=>{
      pos.setXYZ(i,grid[k],grid[k+1],grid[k+2]);col.setXYZW(i,1,1,1,alpha);
      uv.setXY(i,base+.246*u/cells,.67+.327*v/cells);
    };
    for(let j=0;j<cells;j++)for(let i=0;i<cells;i++){
      const a=3*(j*step+i),b=a+3*step,k=n++*4;
      write(k,a,i,j);write(k+1,a+3,i+1,j);write(k+2,b+3,i+1,j+1);write(k+3,b,i,j+1);
    }
    return true;
  }
  function finish(){
    mesh.visible=n>0;
    geo.setDrawRange(0,n*6);
    if(n)for(const a of [pos,uv,col]){
      a.clearUpdateRanges();a.addUpdateRange(0,n*4*a.itemSize);a.needsUpdate=true;
    }
    n=0;
  }
  function dispose(){
    mesh.removeFromParent();geo.dispose();mat.dispose();
  }
  return {quad,patch,finish,dispose,get count(){return n}};
}

// Squad IDs are stable across waves, but have no relation to equipment.
// Use only the already disclosed snapshot. A nest starts at the emplacement.
const styles=[
  {muzzle:.96,power:.43,inset:1.1},
  {muzzle:4.4,power:1,inset:1.68},
  {muzzle:.84,power:.32,inset:.21},
  {muzzle:2,power:.74,inset:1.44}
];
const nest={muzzle:0,power:.43};
export function firingStyle(units,p){
  if(p.station!=null)return nest;
  if(p.man!=null)return styles[2];
  return styles[units[p.from]?.k]??styles[2];
}
export function impactInset(units,p){
  if(p.blocked)return .13;
  if(p.blast)return 0;
  const target=p.toMan!=null?styles[2]:styles[units[p.to]?.k];
  return target?.inset??0;
}
const rear=[1.58,2.73,0,2.25],rim=[.94,1.39,0,1.11];
export function fieldWind(t,weather,out={}){
  const gust=weather==='overcast'?1.37:weather==='dusk'?.78:1;
  out.x=gust*(1.16+.32*Math.sin(.41*t)+.18*Math.sin(1.04*t));
  out.z=gust*(.32+.43*Math.sin(.29*t+.4)+.07*Math.sin(1.19*t));
  return out;
}
export function makeFX(view,P,ground=P){
  const wind={x:1,z:.3},muzzles=new Map(),roads=view.landscape?.contacts?.roads;
  const stats={marks:0,scars:0,flashes:0,anchored:0,mist:0,light:0,lamps:0,damaged:0,wind};
  const tip=new T.Vector3(),axis=new T.Vector3();
  const paved=(x,z)=>{
    const cost=roads?.at?.(x,z)&63;
    return cost>0&&cost<27;
  };
  let bounds,vertical,horizontal;
  // Cull an entire emitter only when its expanded bounds miss the view.
  // The margin includes the largest wisp or the full length of a streak.
  function outside(x,y,z,d,r){
    const X=eye.x-x,Y=eye.y-y,Z=eye.z-z;
    return Math.abs(X*side.x+Y*side.y+Z*side.z)>d*horizontal+r||
      Math.abs(X*up.x+Y*up.y+Z*up.z)>d*vertical+r;
  }
  const map=atlas(),mist=batch(view.scene,map,640,false),light=batch(view.scene,map,640,true);
  const wrecks=new URLSearchParams(globalThis.location?.search||'').get('wrecks')==='0'
    ?null:makeWrecks(view.scene,P,{sprite,mist,light,rand,wind});
  const eye=new T.Vector3(),back=new T.Vector3(),side=new T.Vector3(),up=new T.Vector3();
  const Y=new T.Vector3(0,1,0);
  function sprite(batch,x,y,z,size,aspect,spin,tile,r,g,b,a){
    // Fade before the camera can enter a cloud or a flash.
    const d=(eye.x-x)*back.x+(eye.y-y)*back.y+(eye.z-z)*back.z;
    a*=sat((d-.7)/Math.max(1.5,size*4.6));
    if(a<.003||d>256||outside(x,y,z,d,size*(1+aspect)))return;
    const c=size*Math.cos(spin),s=size*Math.sin(spin);
    batch.quad(x,y,z,c*side.x+s*up.x,c*side.y+s*up.y,c*side.z+s*up.z,
      aspect*(c*up.x-s*side.x),aspect*(c*up.y-s*side.y),aspect*(c*up.z-s*side.z),
      tile,r,g,b,a);
  }
  function streak(x,y,z,dx,dy,dz,width,r,g,b,a,tile=7){
    let cx=back.y*dz-back.z*dy,cy=back.z*dx-back.x*dz,cz=back.x*dy-back.y*dx;
    const f=width/Math.max(.0001,Math.sqrt(cx*cx+cy*cy+cz*cz));
    light.quad(x-.5*dx,y-.5*dy,z-.5*dz,.5*dx,.5*dy,.5*dz,f*cx,f*cy,f*cz,tile,r,g,b,a);
  }
  let low=false,now=0;
  const inBounds=(x,z)=>x>=bounds[0]&&x<=bounds[2]&&z>=bounds[1]&&z<=bounds[3];
  // Offer the nearby surface shader two brief, observer-visible lights.
  // Sort before testing occlusion to bound the number of rays even in a salvo.
  const sources=Array.from({length:6},()=>({}));
  let lamps,sourceCount=0;
  function resetLamps(){
    lamps=view.landscape?.paints?.[0]?.uniforms?.wsBurst?.value;
    if(lamps)for(const p of lamps)p.set(0,0,0,0);
    sourceCount=stats.lamps=0;
  }
  function illuminate(x,y,z,strength){
    if(!lamps||strength<.04||!inBounds(x,z))return;
    const X=eye.x-x,Y=eye.y-y,Z=eye.z-z,d2=X*X+Y*Y+Z*Z;
    const d=X*back.x+Y*back.y+Z*back.z;
    if(d<.8||d2>54*54)return;
    if(outside(x,y,z,d,0))return;
    const floor=P.height(x,z);
    if(!(y>=floor-.04&&y<=floor+4.8))return;
    let k=sourceCount;
    if(k===sources.length&&d2>=sources[k-1].d2)return;
    const p=sources[Math.min(k,sources.length-1)];
    while(k&&d2<sources[k-1].d2){
      if(k<sources.length)sources[k]=sources[k-1];
      k--;
    }
    sources[k]=p;p.x=x;p.y=Math.max(floor+.6,y);p.z=z;p.strength=strength;p.d2=d2;
    if(sourceCount<sources.length)sourceCount++;
  }
  function lightSurfaces(s){
    for(let i=0;i<sourceCount&&stats.lamps<Math.min(2,lamps.length);i++){
      const {x,y,z,strength}=sources[i];
      const wall=P.hit?.(eye.x,eye.y,eye.z,x,y,z,s.damage);
      if(wall&&(wall.x-x)**2+(wall.y-y)**2+(wall.z-z)**2>.015)continue;
      lamps[stats.lamps++].set(x,y,z,strength);
    }
  }
  function wheels(u,tr){
    const k=u.k,limit=low?1100:4800;
    const d2=(eye.x-u.x)**2+(eye.z-u.z)**2;
    if(d2>limit)return;
    const y=P.height(u.x,u.z),d=(eye.x-u.x)*back.x+(eye.y-y)*back.y+(eye.z-u.z)*back.z;
    if(d< -15||outside(u.x,y,u.z,d,16))return;
    const fade=sat((1-(d2+(eye.y-y)**2)/limit)*1.6);
    if(!fade)return;
    for(const [at,x,z,yaw,v] of tr.trail){
      const t=now-at,id=Math.round(at*10)+u.i*127;
      if(t<0||t>=1||low&&id%2)continue;
      const sn=Math.sin(yaw),cs=Math.cos(yaw),X=x-sn*rear[k],Z=z-cs*rear[k];
      if(!inBounds(X,Z))continue;
      const y=ground.height(X,Z),hard=paved(X,Z);
      const f=(1-t)**1.65*fade*sat((Math.abs(v)-1)/6)*(.75+.25*rand(id));
      const size=(.25+t*.66)*(hard?.76:1);
      for(let j=-1;j<=1;j+=2){
        const n=id*7+j,spread=j*(rim[k]+t*(.09+rand(n)*.49));
        sprite(mist,X+spread*cs+wind.x*t*.4,y+.105+t*.36,Z-spread*sn+wind.z*t*.4,
          size*(1+rand(n)*.4),.63,rand(n+1)-.5,Math.abs(n)%3,
          hard?.52:.69,hard?.52:.56,hard?.5:.39,(k===1?.28:.17)*f*(hard?.53:1));
      }
      if(k===1&&!low&&id%2===0){
        sprite(mist,X-cs*.73+wind.x*t*.64,y+.86+t*.53,Z+sn*.73+wind.z*t*.64,
          .27+t*.59,.87,t*.43,id%3,.17,.174,.185,f*.18);
      }
    }
  }

  function engineSmoke(u){
    const wear=sat((.48-u.hp/u.maxHp)/.4);
    if(!(wear>0)||!inBounds(u.x,u.z))return;
    const dx=eye.x-u.x,dz=eye.z-u.z,d2=dx*dx+dz*dz;
    if(d2>(low?1225:4356)||dx*back.x+dz*back.z+(eye.y-P.height(u.x,u.z))*back.y< -3)return;
    const sn=Math.sin(u.yaw),cs=Math.cos(u.yaw),k=u.k;
    const x=u.x-sn*rear[k]*.72-cs*.28,z=u.z-cs*rear[k]*.72+sn*.28;
    if(!inBounds(x,z))return;
    const y=ground.height(x,z)+(k===1?1.37:k===3?1.61:1.39),phase=now*3.1+u.i*.419;
    stats.damaged++;
    for(let i=low?2:4;i>=0;i--){
      const tick=Math.floor(phase)-i,t=(phase-tick)*.2;
      const key=Math.abs(tick+u.i*127),s=.29+.67*t;
      const grey=.095+.1*t+.085*(1-wear);
      const wake=sat(Math.abs(u.v)/7)*.85*t;
      sprite(mist,x+wind.x*t*.69-sn*wake,y+t*(.88+wear*.81),z+wind.z*t*.69-cs*wake,
        s,.97,rand(key)*4+t*.48,key%3,grey,grey*.985,grey*.956,
        wear*.68*sat(t*11)*(1-t)**1.4);
    }
  }

  // Reuse the near crown transforms and species codes. No second vegetation
  // database, no independent simulation clock, and no petals on bare streets.
  function petals(){
    const groups=view.landscape?.woods?.model;
    if(!groups||low||view.sky?.season!=='spring')return;
    let count=0;
    for(let slot=0;slot<Math.min(5,groups.length);slot++){
      const {wood}=groups[slot];
      const m=wood.instanceMatrix.array,traits=wood.instanceColor.array;
      for(let i=0;i<wood.count;i++){
        const code=traits[i*3];if(code!==3&&code!==6&&code!==7)continue;
        const base=i*16,x=m[base+12],y=m[base+13],z=m[base+14];
        const fade=sat((324-eye.distanceToSquared(point.set(x,y+2,z)))/164);
        if(!fade)continue;
        const crown=Math.hypot(m[base],m[base+2])*4;
        for(let j=0;j<4;j++){
          const key=(traits[i*3+1]*1000000|0)+j*11;
          const cycle=now*(.124+.056*rand(key))+rand(key+1);
          const t=cycle%1,id=key+Math.floor(cycle)*143;
          const spin=now*(1.9+1.8*rand(id+2))+id;
          const px=x+crown*(rand(id+4)-.5)*1.55+wind.x*1.84*t+.58*Math.sin(spin*.79);
          const py=y+m[base+5]*6.4*(1-t)+.06*Math.cos(spin);
          const pz=z+crown*(rand(id+3)-.5)*1.74+wind.z*1.84*t+.31*Math.cos(spin*.68);
          if((eye.x-px)**2+(eye.y-py)**2+(eye.z-pz)**2<2.25)continue;
          sprite(mist,px,py,pz,.028+.012*rand(id+5),.25+.61*Math.abs(Math.cos(spin)),
            spin*.67,3,1.12,code===3?.48:code===6?.72:.98,code===6?.15:.77,
            fade*sat(Math.min(t,1-t)*7)*.94);
          if(++count>=52)return;
        }
      }
    }
  }
  const point=new T.Vector3();
  // Attach the brief flash to a rendered, recoiling bore. Gas already
  // ejected and the projectile follow the published shot in world space.
  function firing(p,style,u){
    const a=p.a,b=p.b,amp=style.power;
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],dist=Math.hypot(dx,dy,dz);
    if(!(dist>.1))return;
    const t=now-p.t,d=p.duration,arc=p.arc||0;
    const q=t/d,m=Math.min(.8,style.muzzle/dist);
    if(t<.86){
      const x=a[0]+dx*m,y=a[1]+dy*m+4*arc*m*(1-m),z=a[2]+dz*m;
      const flash=sat(1-t/(amp>.7?.145:.109));
      if(flash>0){
        const obj=u&&p.station==null&&muzzles.get(u.i*32+(p.man??31));
        if(obj&&obj.u===u){
          obj.tip.getWorldPosition(tip);
          axis.set(0,0,1).transformDirection(obj.tip.matrixWorld);
          stats.anchored++;
        }else{
          tip.set(x,y,z);axis.set(dx,dy+4*arc*(1-2*m),dz).normalize();
        }
        const depth=(eye.x-tip.x)*back.x+(eye.y-tip.y)*back.y+(eye.z-tip.z)*back.z;
        if(depth>.75&&depth<225&&!outside(tip.x,tip.y,tip.z,depth,3.5*amp)){
          stats.flashes++;
          const k=amp*(.77+.33*rand(p.n))*(.61+.39*flash);
          const length=k*(amp>.7?2.17:1.58),w=k*(.42+.26*rand(p.n+1));
          const a=flash*sat((depth-.75)/1.45);
          if(!p.aerial)illuminate(tip.x,tip.y,tip.z,(amp>.7?8*amp:1.25)*a*a);
          const jet=(len,width,alpha)=>streak(tip.x+len*axis.x,tip.y+len*axis.y,tip.z+len*axis.z,
            len*axis.x,len*axis.y,len*axis.z,width,3.4,1.92,.93,a*alpha,11);
          jet(length,w,1);
          if(!low&&amp>.7)jet(length*.65,w*1.32,.48);
          sprite(light,tip.x,tip.y,tip.z,amp*1.74,.93,.4,6,1.91,.81,.18,.69*a);
          sprite(light,tip.x+axis.x*k*.26,tip.y+axis.y*k*.26,tip.z+axis.z*k*.26,
            k*.47,1,p.n,4+(p.n&1),2.67,1.66,.78,a);
        }
      }
      const f=1-t/.86;
      for(let i=0;i<(low?2:4);i++){
        const id=p.n*17+i*3,flank=(i%2?1:-1)*t*amp*1.9;
        const spread=Math.min(.63,3.7*t)*amp*(rand(id)+.34);
        sprite(mist,x+spread*dx/dist+flank*dz/dist+wind.x*t*.6,y+t*(.31+rand(id+1)*.74),
          z+spread*dz/dist-flank*dx/dist+wind.z*t*.6,amp*(.25+t*1.48),.82,id*.84+t,i%3,
          .55,.53,.49,.58*f*f*(.39+.61*amp));
      }
    }
    if(q>=1||q<m)return;
    const delta=Math.min(q-m,(1.5+amp*2.8)/dist);
    const x=a[0]+dx*q,y=a[1]+dy*q+4*arc*q*(1-q),z=a[2]+dz*q;
    const depth=(eye.x-x)*back.x+(eye.y-y)*back.y+(eye.z-z)*back.z;
    if(depth<.8||depth>260||outside(x,y,z,depth,5))return;
    const w=Math.min(.122,Math.max(.021*amp+.012,depth*.00104)),cuts=low||depth>88?1:3;
    const gain=sat((260-depth)/77)*sat((depth-.8)/1.4);
    for(let i=0;i<cuts;i++){
      const hi=q-delta*i/cuts,lo=hi-delta/cuts;
      streak(a[0]+dx*hi,a[1]+dy*hi+4*arc*hi*(1-hi),a[2]+dz*hi,
        dx*(hi-lo),(hi-lo)*(dy+4*arc*(1-hi-lo)),dz*(hi-lo),w*(1+.17*i),2.1,1.19-.2*i,.36-.1*i,gain*(.99-.25*i));
    }
    sprite(light,x,y,z,6.7*w,1,0,6,2.8,1.34,.26,.85*gain);
  }

  // No mutable hit cache. Actor impacts end with their disclosed event.
  // Ground bursts can continue from an anonymous, confirmed mark.
  const hit={};
  function impact(p,style,units,soil){
    const h=hit;
    h.n=p.n;h.t=p.t+p.duration;h.heavy=!!p.blast;h.wall=!!p.blocked&&!soil;h.soil=soil;
    h.soft=!h.heavy&&!p.blocked&&(p.toMan!=null||units[p.to]?.k===2);
    h.amp=p.raid?4.7:h.heavy?(h.wall?1.78:2.05):style.power;
    const dx=p.a[0]-p.b[0],dy=p.a[1]-p.b[1],dz=p.a[2]-p.b[2];
    const d=Math.max(.01,Math.hypot(dx,dy,dz));
    h.dx=p.normal?.[0]??dx/d;h.dy=p.normal?.[1]??dy/d;h.dz=p.normal?.[2]??dz/d;
    const offset=impactInset(units,p);
    h.x=p.b[0]+h.dx*offset;h.y=p.b[1]+h.dy*offset;h.z=p.b[2]+h.dz*offset;
    if(!inBounds(h.x,h.z))return;
    h.ground=P.height(h.x,h.z);
    h.life=h.heavy?(soil?3.6:h.wall?1.45:1.4):.56;
    burst(h);
  }
  function burst(h){
    const t=now-h.t;
    if(t<0||t>=h.life)return;
    const {x,y,z,amp,wall,heavy}=h;
    const depth=(eye.x-x)*back.x+(eye.y-y)*back.y+(eye.z-z)*back.z;
    if(depth<-.5||depth>240||outside(x,y,z,depth,amp*7))return;
    const simple=low||depth>95;
    // Small personnel contacts raise a muted puff. Reserve hot showers
    // for hard surfaces, engine bays and actual explosions.
    if(h.soft){
      const q=t/h.life;
      sprite(mist,x+wind.x*t*.42,y+t*.46,z+wind.z*t*.42,.17+q*.45,.78,h.n,h.n%3,.45,.4,.34,.58*(1-q));
      return;
    }
    if(h.soil&&heavy&&t<1.28){
      const hard=paved(x,z),r=t/1.28,count=simple?5:11;
      for(let j=0;j<count;j++){
        const seed=h.n*23+j,a=(j+.54*rand(seed))*6.283/count;
        const radius=amp*(.25+1.42*Math.sqrt(r))*(.74+.45*rand(seed+19));
        const X=x+radius*Math.cos(a)+wind.x*t*.51,Z=z+radius*Math.sin(a)+wind.z*t*.51;
        if(!inBounds(X,Z))continue;
        const Y=ground.height(X,Z);
        if(Math.abs(Y-h.ground)>1.5)continue;
        sprite(mist,X,Y+.15+r*.72,Z,amp*(.27+.61*r),.55,rand(seed+1)-.5,seed%3,
          hard?.44:.58,hard?.44:.44,hard?.43:.29,(1-r)**1.4*.91);
      }
    }
    const f=t/h.life,id=h.n*119,flash=sat(1-t/(heavy?.4:.2));
    if(flash>0){
      if(heavy||wall)illuminate(x,y,z,(heavy?30:2.4)*flash*flash);
      sprite(light,x,y,z,amp*2.7,1,0,6,2.2,1.06,.32,.8*flash);
      sprite(light,x,y,z,amp*(.55+t*2),1,id,6,4.2,3.5,2.1,flash);
    }
    const glow=sat(1-t/(heavy?(wall?.48:1.06):.25));
    for(let j=0;j<(simple?3:heavy?10:6);j++){
      const n=id+j*11,theta=rand(n)*6.283,rx=Math.cos(theta),rz=Math.sin(theta);
      const roll=rand(n+2)*2+t*(rand(n+3)-.5);
      const width=amp*(.36+1.9*f+.56*Math.sqrt(f))*(.73+rand(n+4)*.45);
      const radius=amp*(.16+.66*Math.sqrt(f))*(.34+rand(n+5));
      const push=amp*(.08+.42*Math.sqrt(f));
      const cx=x+rx*radius+h.dx*push+wind.x*t*(.34+f*.6);
      const cy=y+(.35+rand(n+6))*t*(heavy&&!wall?1.53:.86)+h.dy*push;
      const cz=z+rz*radius+h.dz*push+wind.z*t*(.34+f*.6);
      const a=(1-f)**1.55*(heavy?.92:.71);
      if(wall){
        sprite(mist,cx,cy,cz,width*1.48,.9,roll,n%3,.51,.45,.392,a);
      }else{
        const shade=.081+f*.159+rand(n+7)*.056;
        sprite(mist,cx,cy,cz,width*1.28,1.08,roll,n%3,shade,shade*.965,shade*.96,a);
      }
      if(glow>0&&j<5){
        sprite(light,cx,cy-t*.25,cz,width*(.75+glow*.63),1.14,roll,
          4+(n&1),2.17,1.26,.85,glow*glow);
      }
    }
    if(t>.97)return;
    // A brief anisotropic shower thrown back into the open half-space.
    for(let j=0;j<(simple?7:heavy?27:15);j++){
      const n=id+j*13,age=t/(.15+rand(n)*.48+(heavy?.26:0));
      if(age>=1)continue;
      const theta=rand(n+1)*6.283,energy=(1.3+rand(n+2)*5.7)*Math.sqrt(amp);
      let vx=Math.sin(theta),vy=rand(n+3)*1.75-.44,vz=Math.cos(theta);
      const along=Math.min(0,vx*h.dx+vy*h.dy+vz*h.dz)-.27;
      vx=(vx-along*h.dx)*energy;vy=(vy-along*h.dy)*energy;vz=(vz-along*h.dz)*energy;
      const span=t*(1-.29*t),px=x+vx*span,py=y+vy*span-6.8*t*t,pz=z+vz*span;
      if(!inBounds(px,pz)||py<(simple?h.ground:P.height(px,pz))+.04)continue;
      const length=.012+rand(n+4)*.029;
      streak(px,py,pz,vx*length,(vy-13.6*t)*length,vz*length,
        Math.max(.015,depth*.00065),2,.45+.61*(1-age),.136,1-age);
    }
  }

  const active=new Set(),near=[];
  function scars(marks){
    const range=low?54:98;
    near.length=0;active.clear();
    for(const m of marks){
      if(!visibleMark(m,now,bounds))continue;
      stats.marks++;
      if(m.kind!=='chip'&&now-m.at<3.6)active.add(m.n);
      const dx=eye.x-m.x,dz=eye.z-m.z,dist=dx*dx+dz*dz;
      if(dist>range*range)continue;
      const dy=eye.y-P.height(m.x,m.z),d2=dist+dy*dy;
      const depth=dx*back.x+dy*back.y+dz*back.z;
      if(d2>range*range||depth< -6||outside(m.x,eye.y-dy,m.z,depth,6))continue;
      near.push({m,d2});
    }
    near.sort((a,b)=>a.d2-b.d2);
    for(const {m,d2} of near){
      const {x,z,n,kind}=m,age=now-m.at;
      const hard=paved(x,z),size=(kind==='strike'?4.2:kind==='salvo'?2.65:.73)*(.84+.29*rand(n));
      const fade=sat(age*8)*sat((1-d2/(range*range))*3)*(.74+.26*sat(1-age/140));
      const cells=low||d2>1900||size<1?2:kind==='strike'?4:3;
      if(mist.count+cells*cells>(low?28:128))break;
      if(mist.patch(x,z,size,rand(n*13)*6.283,cells,ground.height,bounds,
          kind==='chip'?10:hard?8:9,fade))stats.scars++;
    }
    // The mark outlives the simulation's salvo object, so it can supply
    // the last two seconds of curling smoke after loading or a review cut.
    for(const m of marks)if(active.has(m.n)&&visibleMark(m,now,bounds)){
      const {x,z,n}=m,y=P.height(x,z),strike=m.kind==='strike';
      impact({n,t:m.at,duration:0,a:[x,y+1,z],b:[x,y+(strike?.72:0),z],
        from:-1,to:-1,blast:true,raid:strike},styles[3],[],true);
    }
  }
  let disposed=false;
  function drawEffects(rig,game,dt,changed=false){
    if(disposed)return;
    const {s,lab}=game,pose=view.witness;
    if(pose){
      eye.fromArray(pose.eye);back.fromArray(pose.target).sub(eye).normalize().negate();
      side.crossVectors(Y,back).normalize();up.crossVectors(back,side);
    }else{
      const cam=view.camera;eye.copy(cam.position);
      back.set(0,0,1).applyQuaternion(cam.quaternion);
      side.set(1,0,0).applyQuaternion(cam.quaternion);up.crossVectors(back,side);
    }
    // play.js has already sampled the presentation clock. Reintegrating
    // dt here would make paused and scrubbed frames depend on playback rate.
    now=s.time;
    vertical=Math.tan((pose?.fov||view.camera?.fov||54)*Math.PI/360);
    horizontal=vertical*(view.camera?.aspect||1.78);
    bounds=fieldBounds(P,s.rules);
    low=game.quality==='low'||(view.software&&game.quality!=='high');
    fieldWind(now,game.weather,wind);
    stats.marks=stats.scars=stats.flashes=stats.anchored=stats.damaged=0;
    resetLamps();
    if(changed)wrecks?.reset(true);
    const traces=lab?null:viewTraces(s,game.team);
    if(!lab&&s.traces15&&!traces){
      muzzles.clear();wrecks?.reset(true);stats.mist=stats.light=0;
      mist.finish();light.finish();return;
    }
    scars(traces?.marks||[]);
    for(const p of s.fx||[]){
      if(!p.a||!p.b||!(p.duration>0)||!(p.t<=now)||!visibleShot(s,game.team,p,lab))continue;
      const style=firingStyle(s.u,p);
      if(p.from>=0)firing(p,style,s.u[p.from]);
      if(p.done&&!active.has(p.n))impact(p,style,s.u,!p.wall&&p.fort==null&&
        (p.from===-1&&!p.blocked||p.blocked&&p.normal?.[1]>.84)&&groundContact(P,bounds,p.b));
    }
    muzzles.clear();
    for(const h of s.bursts||[]){
      if(!lab&&s.sight&&h.t!==game.team)continue;
      if(now<h.at||h.hidden||!h.high||!h.low||!inBounds(...h.low))continue;
      const [x,z]=h.low,lowPoint=[x,P.height(x,z)+1.64,z],high=h.high;
      const a=h.aa?lowPoint:high,b=h.aa?high:lowPoint;
      for(let i=0;i<3;i++){
        const t=h.at+i*.082;
        if(now>=t)firing({a,b,n:h.n*4+i,t,duration:.29,aerial:true},styles[3])
      }
      const q=(now-h.at-.29)/.35;
      if(q>=0&&q<1)sprite(light,...b,1.2+q*2,1,h.n,6,2,1,.32,1-q)
    }
    for(const a of s.raids||[]){
      if(!a.done||a.hidden||active.has(a.n)||a.until>now||now-a.until>=3.6||!a.end)continue;
      const [x,y,z]=a.end;
      impact({n:a.n,t:a.until,duration:0,a:[x,y+1,z],b:a.end,from:-1,to:-1,
        blast:true,raid:true,blocked:a.blocked},styles[3],s.u,
        !a.blocked&&!a.stop&&!a.fort&&groundContact(P,bounds,a.end,.72));
    }
    for(const m of s.smokes||[]){
      if(m.hidden||m.until<=now)continue;
      const age=now-m.at,left=m.until-now;
      if(age<0)continue;
      const depth=(eye.x-m.x)*back.x+(eye.y-m.y)*back.y+(eye.z-m.z)*back.z;
      if(depth<-m.r||depth>420||outside(m.x,m.y,m.z,depth,m.r+15))continue;
      const grow=sat(age/1.25),fade=sat(left/2.2),alpha=grow*fade*0.74;
      const count=low||depth>160?5:11;
      for(let j=0;j<count;j++){
        const n=m.id*31+j*17,ang=rand(n)*6.283+age*(0.06+rand(n+1)*0.08);
        const rad=m.r*(0.15+0.55*rand(n+2))*grow;
        // Keep the lower bank over the simulation's smoke screen.
        // The crown peels off in the same breeze as nearby wrecks.
        const lift=rand(n+3),flow=Math.min(3.5,age)*lift*lift*grow;
        const cx=m.x+Math.cos(ang)*rad+wind.x*flow,cz=m.z+Math.sin(ang)*rad+wind.z*flow;
        if(!inBounds(cx,cz))continue;
        const cy=ground.height(cx,cz)+1.04+(lift*4.7+.44*Math.sin(age*.71+n))*grow;
        const size=(4.5+rand(n+4)*4.8)*(0.55+0.55*grow);
        const shade=0.72+rand(n+5)*0.16;
        sprite(mist,cx,cy,cz,size,0.92,ang*0.4,n%3,shade,shade*0.99,shade*0.97,alpha);
      }
    }
    wrecks?.draw(game,now,low,eye,back);
    if(!lab)for(const u of s.u||[]){
      if(stats.damaged>=(low?4:10))break;
      if(!u||u.k===2||u.hidden||u.out||u.dead||!(u.maxHp>0&&u.hp>0&&u.hp<u.maxHp*.48))continue;
      if(u.t===game.team||seenBy(s,game.team,u.i))engineSmoke(u);
    }
    for(const tr of traces?.tracks||[]){
      const u=s.u[tr.i];
      if(u&&!u.out&&!u.dead&&!u.hidden&&u.k===tr.k&&u.t===tr.t&&
          (u.t===game.team||seenBy(s,game.team,u.i)))wheels(u,tr);
    }
    lightSurfaces(s);petals();
    stats.mist=mist.count;stats.light=light.count;
    mist.finish();light.finish();
  }
  drawEffects.muzzle=(u,tip,man=31)=>{
    if(!disposed&&tip&&u&&!u.hidden&&!u.out&&!u.dead&&(man!==31||u.flash>0))
      muzzles.set(u.i*32+man,{u,tip});
  };
  drawEffects.stats=stats;
  drawEffects.wreckStats=wrecks?.stats;
  drawEffects.dispose=()=>{
    if(disposed)return;
    disposed=true;resetLamps();muzzles.clear();active.clear();near.length=0;
    wrecks?.dispose();mist.dispose();light.dispose();map.dispose();
  };
  return drawEffects;
}
