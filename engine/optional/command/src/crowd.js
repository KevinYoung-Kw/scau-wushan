// SPDX-License-Identifier: MIT
import * as T from 'three';
import {makeTrooper,kitScale} from './trooper.js';
import {strideMeters,crawlMeters,poseDuration,ease,stroke} from './trooperIK.js';
import {footShadows} from './footShadows.js';
import {visibleShot,viewTraces} from './fieldMemory.js';
import {diff} from './sim.js';
import {PROJECTS,buildTime} from './fieldworks.js';
import {partHeight} from './terrainStock.js';
import {workGeometry,streetKinds,buildPose} from './workModels.js';

// Bake material colours and part transforms once, keeping the entire middle
// distance battalion down to two draws (torso and swinging legs).
function bake(parts){
 // Preserve the hard edges between faces, share both corners on the diagonal.
 const p=[],c=[],indices=[],v=new T.Vector3(),box=new T.BoxGeometry(),a=box.attributes.position;
 for(const [x,y,z,w,h,d,color] of parts){
  const col=new T.Color(color),offset=p.length/3;
  for(const index of box.index.array)indices.push(offset+index);
  for(let i=0;i<a.count;i++){
   v.fromBufferAttribute(a,i);p.push(x+v.x*w,y+v.y*h,z+v.z*d);c.push(col.r,col.g,col.b)
  }
 }
 box.dispose();
 const b=new T.BufferGeometry();
 b.setIndex(indices);
 b.setAttribute('position',new T.Float32BufferAttribute(p,3));
 b.setAttribute('color',new T.Float32BufferAttribute(c,3));b.computeVertexNormals();return b
}
const green=0x64755a,vest=0x485143,black=0x272c27,sand=0x827c60,tag=0x3090d2;
const body=[[0,1.12,0,.43,.61,.29,green],[0,1.19,.13,.41,.43,.12,vest],[0,1.21,-.2,.36,.45,.22,sand],
 [0,1.54,.04,.205,.24,.22,black],[0,1.68,.02,.296,.163,.306,green],[0,1.57,.147,.21,.065,.04,black],
 [0,1.405,-.279,.27,.111,.104,tag],[0,1.766,-.012,.13,.013,.103,tag],
 [.214,1.21,.125,.148,.29,.42,green],[-.216,1.22,.171,.131,.22,.51,green],[.082,1.32,.421,.082,.106,.775,black],[.082,1.21,.345,.071,.154,.123,black]];
const leg=[[0,-.38,0,.175,.77,.211,green],[0,-.755,.041,.187,.186,.31,black]];
const distant=[[0,.67,0,.39,1.34,.36,green],[0,1.24,0,.55,.46,.5,vest],
 [0,1.58,.05,.29,.31,.32,green],[0,1.449,-.226,.34,.097,.14,tag],
 [.082,1.29,.461,.088,.099,.704,black]];
const proneBody=[[0,.145,-.446,.382,.241,.896,green],[0,.29,.114,.514,.432,.53,vest],
 [0,.427,.524,.284,.285,.326,green],[0,.52,.128,.266,.061,.14,tag],
 [.097,.351,.927,.08,.086,.842,black]];
function otherTeam(parts){
 const colours={[green]:0x968366,[vest]:0x685637,[tag]:0xd65e40,[sand]:0x98835c};
 return parts.map(a=>[...a.slice(0,6),colours[a[6]]??a[6]])
}
// Each soldier blends at most two samples. Pass those indices and weights
// once per instance, avoiding five or nine weight fetches per vertex. Keep
// Three's native texture in sync for other render passes and shader layouts.
function poseMaterial(source){
 const mat=source.clone();
 mat.customProgramCacheKey=()=>'ws-pose-pair-v1';
 mat.onBeforeCompile=shader=>{
  const instance='#include <morphinstance_vertex>',normal='#include <morphnormal_vertex>',position='#include <morphtarget_vertex>';
  const code=shader.vertexShader;
  if(![instance,normal,position].every(s=>code.includes(s)))return;
  const mix=(field,offset)=>`
   ${field} *= wsBase;
   if(wsPose.z!=0.) ${field} += getMorph(gl_VertexID,int(wsPose.x),${offset}).xyz*wsPose.z;
   if(wsPose.w!=0.) ${field} += getMorph(gl_VertexID,int(wsPose.y),${offset}).xyz*wsPose.w;
  `;
  shader.vertexShader='attribute vec4 wsPose;\n'+code
   .replace(instance,'float wsBase=1.-(wsPose.z+wsPose.w);')
   .replace(normal,mix('objectNormal',1)).replace(position,mix('transformed',0))
 };
 return mat
}
export function createCrowd(sc,P){
 const material=new T.MeshLambertMaterial({vertexColors:true});
 const footHeight=P.footHeight||P.height;
 const shadows=footShadows(sc,P);
 const layers=[],matrix=new T.Matrix4(),pool=[[],[]],cache=new Map();let frame=0,focused=null,priority=null;
 const rows=[],watchRows=[],near=[],used=[0,0],forward=new T.Vector3();
 // Local reflexes sample completed, public impacts on the presentation
 // clock. Never remember filtered events across a pause, rewind or seat swap.
 const shocks=new Float64Array(8*4);
 let end=0;
 function impact(point,age){
  if(!(age>=0&&age<.66)||!point||!Number.isFinite(point[0])||
     !Number.isFinite(point[1])||!Number.isFinite(point[2]))return;
  shocks[end++]=point[0];shocks[end++]=point[1];shocks[end++]=point[2];shocks[end++]=age
 }
 function blasts(s,lens){
  end=0;
  const team=lens?.team;
  if(!used[0]&&!used[1]||team!==0&&team!==1||lens.lab||
     'sight' in s||s.traces15&&!viewTraces(s,team))return;
  const shots=s.fx,raids=s.raids;
  for(let i=(shots?.length||0)-1;i>=0&&end<shocks.length;i--){
   const h=shots[i];
   if(h.blast&&h.done&&!h.wall&&h.fort==null&&h.a&&h.duration>0&&
      visibleShot(s,team,h))impact(h.b,s.time-h.t-h.duration)
  }
  for(let i=(raids?.length||0)-1;i>=0&&end<shocks.length;i--){
   const h=raids[i];
   if(h.done&&!h.hidden&&!h.blocked&&!h.stop&&h.fort==null&&
      (h.t===0||h.t===1))impact(h.end,s.time-h.until)
  }
 }
 // Raise the carried rifle while passing an ally. Leave explicit aim
 // and firing entirely to the ordinary grip.
 function passClose(p){
  if(p.aimed)return -1;
  if(p.d>=18||p.pose&&(p.pose!==4||p.last-p.poseAt>.62))return 0;
  const sn=Math.sin(p.yaw),cs=Math.cos(p.yaw);
  let tight=0;
  // The followed member sorts first. The rest can receive up to two
  // metres' priority for an existing rig, so leave that much slack.
  for(let n=0;n<near.length;n++){
   const q=near[n];
   if(n&&q.d>p.d+4)break;
   if(q===p||q.u.t!==p.u.t||q.pose===4)continue;
   const x=q.x-p.x,z=q.z-p.z;
   if(x*x+z*z>3.2||Math.abs(q.y-p.y)>.5)continue;
   const front=x*sn+z*cs,side=Math.abs(x*cs-z*sn-.10);
   if(front<.15||front>1.62||side>.82)continue;
   tight=Math.max(tight,ease((1.62-front)/.60)*ease((.82-side)/.42))
  }
  return tight*ease((18-p.d)/4)
 }
 // Only nearby visible teammates can constrain an outstretched leg.
 // Compare their centres and forearms with the space behind the belt.
 // The actual member position and weapon heading stay authoritative.
 function makeRoom(p){
  if(p.pose!==4||p.d>=22)return 0;
  const sn=Math.sin(p.heading),cs=Math.cos(p.heading);
  let shove=0;
  for(const q of near){
   if(q===p||q.u.t!==p.u.t)continue;
   const X=q.x-p.x,Z=q.z-p.z;
   if(X*X+Z*Z>4.4||Math.abs(q.y-p.y)>.7)continue;
   const lateral=X*cs-Z*sn;
   const direction=Math.abs(lateral)<.08?(q.id<p.id?1:-1):lateral<0?1:-1;
   for(let j=0;j<=(q.pose===4?1:0);j++){
    const dx=j?X+.70*Math.sin(q.heading):X,dz=j?Z+.70*Math.cos(q.heading):Z;
    const side=dx*cs-dz*sn,rear=-dx*sn-dz*cs;
    if(rear<-.03||rear>1.37||Math.abs(side)>.93)continue;
    const amount=ease((rear+.03)/.39)*ease((1.37-rear)/.48)*ease((.93-Math.abs(side))/.39);
    if(amount>Math.abs(shove))shove=direction*amount
   }
  }
  return shove*ease((22-p.d)/6)
 }
 function reflex(p){
  let force=0;
  for(let i=0;i<end;i+=4){
   const r=(p.x-shocks[i])**2+(p.y-shocks[i+1])**2+(p.z-shocks[i+2])**2;
   if(r>=225)continue;
   const t=shocks[i+3]-.029-.013*(p.id%5)-r*.00022;
   if(t>0)force=Math.max(force,(1-r/225)*ease(t/.108)*ease((.52-t)/.397))
  }
  return force
 }
 function batch(parts,capacity){
  const m=new T.InstancedMesh(parts.isBufferGeometry?parts:bake(parts),material,capacity);
  m.count=0;m.frustumCulled=false;m.receiveShadow=true;
  m.instanceMatrix.setUsage(T.DynamicDrawUsage);layers.push(m);sc.add(m);return m
 }
 // Blend adjacent baked positions and normals per instance. An entire
 // moving formation uses one draw per team, even with independent phases.
 const posed=[],poseMaterials=[],marchSpeed=2.05,marchSpan=strideMeters(marchSpeed);
 function patrol(k,kind,style=0){
  const index=(k*4+style)*3+kind;
  if(posed[index])return posed[index];
  const model=makeTrooper(k,true,style),skin=model.root.children[0],v=new T.Vector3();
  const crawl=kind===2,n=kind?8:4,weights=new Float32Array(n);
  const {bones,boneInverses}=skin.skeleton,transforms=bones.map(()=>new T.Matrix4());
  function sample(i){
   const phase=(i-1)*2*Math.PI/n;
   model.update(0,kind&&i?crawl?.7:marchSpeed:0,0,0,1,48,i?phase:0,crawl?4:kind?0:i,true,crawl);
   model.root.updateMatrixWorld(true);
   const source=skin.geometry,geo=new T.BufferGeometry(),p=source.attributes.position.clone();
   // Rigid kit parts share one bone transform across hundreds of vertices.
   const {skinIndex,skinWeight}=source.attributes;
   for(let j=0;j<bones.length;j++)transforms[j].multiplyMatrices(bones[j].matrixWorld,boneInverses[j])
    .multiply(skin.bindMatrix).premultiply(skin.bindMatrixInverse);
   for(let j=0;j<p.count;j++){
    v.fromBufferAttribute(p,j);
    if(skinWeight.getX(j)===1)v.applyMatrix4(transforms[skinIndex.getX(j)]);
    else skin.applyBoneTransform(j,v);
    p.setXYZ(j,v.x,v.y,v.z)
   }
   geo.setAttribute('position',p);geo.setIndex(source.index);geo.computeVertexNormals();return geo
  }
  const geo=sample(0);
  geo.setAttribute('color',skin.geometry.attributes.color);geo.setAttribute('uv',skin.geometry.attributes.uv);
  geo.morphAttributes.position=[];geo.morphAttributes.normal=[];
  for(let j=1;j<=n;j++){
   const pose=sample(j).attributes;
   geo.morphAttributes.position.push(pose.position);geo.morphAttributes.normal.push(pose.normal)
  }
  skin.skeleton.dispose();
  const m=new T.InstancedMesh(geo,poseMaterials[k]??=poseMaterial(skin.material),2304);
  geo.setAttribute('wsPose',new T.InstancedBufferAttribute(new Float32Array(4*m.count),4).setUsage(T.DynamicDrawUsage));
  m.name='Field / infantry '+k+' / '+kind+' / '+style;
  // Three sizes the weight texture from count on first use.
  m.sample={morphTargetInfluences:weights};m.count=16;m.setMorphAt(0,m.sample);
  m.count=0;m.frustumCulled=false;m.receiveShadow=true;m.instanceMatrix.setUsage(T.DynamicDrawUsage);
  layers.push(m);sc.add(m);posed[index]=m;return m
 }
 function animate(p,time){
  const blend=ease((time-p.poseAt)/poseDuration(p.before,p.pose));
  const lowering=blend<1&&(p.pose>=3||p.before>=3);
  const kind=lowering?0:p.crawl&&p.speed>.08?2:p.pose>=3||p.speed<.12?0:1;
  const m=patrol(p.u.t,kind,p.style),w=m.sample.morphTargetInfluences;
  w.fill(0);
  if(kind){
   const q=p.stride*w.length/(2*Math.PI),j=Math.floor(q),t=q-j;
   // Weight the baked stride by distance travelled, so a slow walker
   // does not acquire a runner's reach on crossing the rig boundary.
   const amount=kind===2?Math.min(1,p.speed/.56):
    ease(p.speed/.58)*(.14+.86*Math.min(1,strideMeters(p.speed)/marchSpan));
   w[j%w.length]=amount*(1-t);w[(j+1)%w.length]=amount*t
  }else{
   if(p.before)w[p.before-1]=1-blend;
   if(p.pose)w[p.pose-1]+=blend
  }
  if(m.count===m.morphTexture.image.height){
   const old=m.morphTexture,rows=Math.min(m.count*2,m.instanceMatrix.count),width=w.length+1;
   const data=new Float32Array(width*rows);data.set(old.image.data);
   m.morphTexture=new T.DataTexture(data,width,rows,T.RedFormat,T.FloatType);old.dispose()
  }
  let a=0,b=0,wa=0,wb=0;
  for(let i=0;i<w.length;i++)if(w[i]){
   if(!wa){a=i;wa=w[i]}else{b=i;wb=w[i]}
  }
  m.geometry.attributes.wsPose.setXYZW(m.count,a,b,wa,wb);
  m.setMorphAt(m.count,m.sample);return m
 }
 const teams=(parts,n=2304)=>[batch(parts,n),batch(otherTeam(parts),n)];
 const bodies=teams(body),legs=teams(leg,4608),far=teams(distant),prone=teams(proneBody);
 const jobs=Object.create(null),damaged=Object.create(null);
 function models(kind,reduced){
  const name='Field / infantry works '+kind+(reduced?' damaged':'');
  const near=batch(workGeometry(kind,true,reduced),128);
  const far=batch(workGeometry(kind,false,reduced),128);
  near.name=name;far.name=name+' distant';
  return {near,far}
 }
 for(const k of [...Object.keys(PROJECTS),...streetKinds]){
  // Both seats and the neutral scenery share intact models. Only the
  // observed obstacle state selects an alternative, lower silhouette.
  jobs[k]=models(k,false);
  if(Object.hasOwn(partHeight,k))damaged[k]=models(k,true)
 }
 // YXZ with no roll. Reuse the torso's heading for both legs and mirror
 // the swing without round-tripping each part through an Object3D.
 function place(m,x,y,z,sn,cs,h=1,w=1,sp=0,cp=1){
  matrix.set(cs*w,sn*sp*h,sn*cp*w,x,0,cp*h,-sp*w,y,-sn*w,cs*sp*h,cs*cp*w,z,0,0,0,1);
  m.setMatrixAt(m.count++,matrix)
 }
 const stats={foot:0,rigs:0,posed:0,bodies:0,far:0,instanced:0,works:0,obstacles:0,damaged:0};
 // The slot id is permanent for this life. Sorting is used for LOD only.
 function getRows(u,time,rows){
  const a=u.foot,prev=u.priorFoot,t=u.footTime;
  rows.length=0;
  if(!a)return rows;
  let j=0;
  for(let i=0;i<a.length;i+=7){
   const id=u.i*16+a[i],x=a[i+1]/100,z=a[i+2]/100;
   let p=cache.get(id);
   if(!p){
    // Stable across camera cuts, sorting, pauses and returning from the map.
    const style=Math.imul(id^(u.t*31337),0x9e3779b1)>>>30;
    p={id,style,j:a[i],stride:(id*.618%1)*6.283,speed:0,x,z,yaw:a[i+3]/100,last:-50};cache.set(id,p)
   }
   const dt=time-p.last;
   if(prev)while(j<prev.length&&prev[j]<a[i])j+=7;
   const blend=prev&&j<prev.length&&prev[j]===a[i]&&Math.abs(prev[j+1]-a[i+1])+Math.abs(prev[j+2]-a[i+2])<500;
   const X=blend?(prev[j+1]*(1-t)+a[i+1]*t)/100:x,Z=blend?(prev[j+2]*(1-t)+a[i+2]*t)/100:z;
   const target=blend?prev[j+3]/100+diff(a[i+3]/100,prev[j+3]/100)*t:a[i+3]/100;
   const snap=dt>.48||dt<0||Math.abs(p.x-X)+Math.abs(p.z-Z)>3;
   const k=snap?1:1-Math.exp(-dt*22);
   p.yaw+=diff(target,p.yaw)*k;
   const step=Math.sqrt((X-p.x)**2+(Z-p.z)**2)*k;
   p.x+=(X-p.x)*k;p.z+=(Z-p.z)*k;
   const v=a[i+4]/10;
   if(snap)p.speed=v;
   else if(dt>0)p.speed+=(Math.min(4.5,.33*v+.67*step/dt)-p.speed)*(1-Math.exp(-dt*16));
   p.crawl=!!(a[i+6]&8192);
   if(!snap&&dt>0)p.stride+=Math.min(step,dt*4.5)*2*Math.PI/(p.crawl?crawlMeters:strideMeters(p.speed));
   p.last=time;p.flash=a[i+6]&1;p.aimed=!!(a[i+6]&65);
   p.snap=snap;
   const low=a[i+6]&1024?4:a[i+6]&512?3:(a[i+6]&65)?1:(a[i+6]&258)?2:0;
   if(low||p.pose>=3||p.speed>.5||snap||time>p.lastPose+.52){
    if(p.pose!==low||snap){p.before=snap?low:p.pose;p.poseAt=snap?time-1:time-dt}
    p.pose=low;if(low)p.lastPose=time
   }
   // A soldier inspecting a flank turns his shoulders before moving his
   // feet. Preserve the observed weapon heading throughout the turn.
   if(snap)p.heading=p.yaw;
   else if(dt>0){
    const arc=diff(p.yaw,p.heading),idle=1-ease(p.speed/.82);
    const slack=idle*(p.pose===4?.073:p.pose===3?.17:.265);
    const excess=Math.max(0,Math.abs(arc)-slack);
    p.heading+=Math.sign(arc)*Math.max(excess*(1-Math.exp(-dt*(18-10*idle))),Math.abs(arc)-slack-.19)
   }
   p.u=u;rows.push(p)
  }
  return rows
 }
 function focus(s,reset,u,j){
  if(reset)cache.clear();
  focused=null;priority=null;
  if(!u?.people||!Number.isInteger(j))return null;
  focused={u,rows:getRows(u,s.time,watchRows)};
  const p=priority=focused.rows.find(p=>p.j===j);
  if(p)p.y=footHeight(p.x,p.z);
  return p?{i:u.i,j,x:p.x,y:p.y,z:p.z,yaw:p.yaw,pose:p.pose}:null
 }
 function draw(s,eye,dt,reset,low,shown,aim,lens){
  if(reset&&!focused)cache.clear();
  frame++;
  for(const m of layers)m.count=0;
  near.length=used[0]=used[1]=0;forward.subVectors(aim,eye).normalize();
  const vertical=lens?Math.tan(lens.fov*Math.PI/360):0,horizontal=vertical*(lens?.aspect||1);
  const groundSpan=Math.hypot(forward.x,forward.z),span=groundSpan||1,rx=-forward.z/span,rz=forward.x/span;
  // Bound camera depth before sampling terrain. Along the ground,
  // along/span = dot*span - up*forward.y, with |up| <= dot*vertical+3.
  // At steep angles the upper bound vanishes; retain the full lens test.
  const pitch=Math.abs(forward.y),slope=groundSpan-pitch*vertical;
  const poseRange=low?32:70,bodyRange=low?84:155;
  for(const u of s.u){
   if(!u.people||u.k!==2||!shown(u,false))continue;
   const d2=(u.x-eye.x)**2+(u.z-eye.z)**2;
   if(d2>1000000&&u!==focused?.u)continue;
   for(const p of u===focused?.u?focused.rows:getRows(u,s.time,rows)){
    const {x,z}=p,dx=x-eye.x,dz=z-eye.z;
    const along=dx*forward.x+dz*forward.z,lateral=Math.abs(dx*rx+dz*rz);
    if(lens&&slope>1e-6){
     const maxDepth=(along/span+3*pitch+1e-6)/slope;
     if(maxDepth< -2||lateral>maxDepth*horizontal+3)continue
    }
    const y=p===priority?p.y:footHeight(x,z);
    const dy=y+(p.pose===4?.36:.9)-eye.y,dot=along+dy*forward.y;
    if(dot< -2)continue;
    if(lens){
     // A fixed cone excludes the sides of an ultra-wide lens and spends
     // precious rig slots above the top of a portrait frame.
     if(dot>lens.far+3||lateral>dot*horizontal+3||
       Math.abs(dy*span-forward.y*along/span)>dot*vertical+3)continue
    }
    p.d=Math.sqrt(dx*dx+dz*dz+(y-eye.y)**2);
    if(!lens&&dot<p.d*.46-2)continue;
    // Only the nearest band competes for rigs and contact shadows.
    if(p.d<poseRange){p.y=y;near.push(p);continue}
    const sn=Math.sin(p.yaw),cs=Math.cos(p.yaw),k=u.t;
    if((p.pose>=3&&p.d>poseRange)||p.d>bodyRange){
     if(p.pose===4)place(prone[k],x,y,z,sn,cs);
     else place(far[k],x,y,z,sn,cs,p.pose===3?.77:p.pose===2?.85:1)
    }else{
     // The two rigid legs keep the same phase and support interval as the
     // skeleton. Raise the hip pivot by the rotated boot's lower edge.
     const size=kitScale(p.style),walk=ease((p.speed-.045)/.44),run=ease((p.speed-.95)/2.45);
     const scale=size*(1-(p.pose===2?.15:p.pose===1?.06:0)*(1-walk)-.039*Math.min(1,strideMeters(p.speed)/marchSpan)*walk);
     const phase=p.stride/(2*Math.PI),stance=.565-.225*run,span=strideMeters(p.speed)*walk;
     place(bodies[k],x,y,z,sn,cs,scale,size);
     for(let leg=0;leg<2;leg++){
      const sign=leg?1:-1,f=(phase+.5*leg)%1,t=Math.max(0,(f-stance)/(1-stance));
      const step=stroke(f,stance)*span-sign*.091*(1-walk);
      const sp=Math.max(-.66,Math.min(.66,-step/(.755*scale))),cp=Math.sqrt(1-sp*sp);
      const lift=4*t*(1-t)*walk*(.08+.125*run),edge=(sp>0?.196:-.114)*sp*size;
      place(legs[k],x+sign*cs*.105,y+.848*cp*scale+edge+lift,z-sign*sn*.105,sn,cs,scale,size,sp,cp)
     }
    }
   }
  }
  near.sort((a,b)=>a===priority?-1:b===priority?1:(a.d-(a.actor?2:0))-(b.d-(b.actor?2:0)));
  focused=null;priority=null;
  for(const p of near){
   const k=p.u.t;
   if(p.d<(low?14:32)+(p.actor?2:0)&&used[k]<(low?9:32)){
    used[k]++;p.rig=frame;
    if(p.actor?.owner===p)p.actor.stamp=frame
   }
  }
  blasts(s,lens);
  for(const p of near){
   const {x,y,z,u,j,d}=p,k=u.t,a=p.yaw;
   if(p.rig===frame){
    let actor=p.actor;
    if(!actor||actor.owner!==p){
     actor=pool[k].find(q=>q.stamp!==frame);
     if(!actor){actor=makeTrooper(k,true,p.style);pool[k].push(actor)}
     actor.setStyle(p.style,p.id);
     if(actor.owner)actor.owner.actor=null;
     actor.owner=p;p.actor=actor;actor.stamp=frame;p.snap=true
    }
    if(!actor.root.parent)sc.add(actor.root);
    actor.root.visible=true;actor.root.position.set(x,y,z);actor.root.rotation.y=p.heading;
    actor.update(dt,p.speed,diff(a,p.heading),p.flash,s.time,d,p.stride,p.pose||0,p.snap||actor.lastDraw!==frame-1,p.crawl,footHeight,end?reflex(p):0,
     p.pose===4&&!('sight' in s)?makeRoom(p):0,
     p.u.t===lens?.team&&!lens.lab&&!('sight' in s)?passClose(p):0);
    if(p.flash)lens?.muzzle?.(u,actor.muzzle,j);
    actor.lastDraw=frame;
    shadows.add(p,actor)
   }else{
    const scale=kitScale(p.style);
    place(animate(p,s.time),x,y,z,Math.sin(a),Math.cos(a),scale,scale);shadows.add(p)
   }
  }
  shadows.finish();
  // Invisible skeletons still cost a scene-wide matrix update while attached.
  for(const actors of pool)for(const actor of actors)if(actor.stamp!==frame&&actor.root.parent){
   actor.root.visible=false;actor.root.removeFromParent()
  }
  stats.rigs=used[0]+used[1];stats.bodies=bodies[0].count+bodies[1].count;
  stats.far=far[0].count+far[1].count+prone[0].count+prone[1].count;
  stats.posed=posed.reduce((n,m)=>n+m.count,0);
  stats.instanced=stats.bodies+stats.far+stats.posed;stats.foot=stats.rigs+stats.instanced;
  function drawWork(b,terrain){
   if(!b||!jobs[b.kind]||b.hidden||b.hp===0||!terrain&&!b.built&&b.team===undefined)return;
   const dx=b.x-eye.x,dz=b.z-eye.z,dy=b.y-eye.y;
   const along=dx*forward.x+dz*forward.z,dot=along+dy*forward.y;
   if(lens&&(dot< -8||dot>lens.far+8||Math.abs(dx*rx+dz*rz)>dot*horizontal+9||
      Math.abs(dy*span-forward.y*along/span)>dot*vertical+9))return;
   const broken=terrain&&b.damaged===true&&damaged[b.kind];
   const model=broken||jobs[b.kind],near=dx*dx+dy*dy+dz*dz<(low?42:87)**2;
   const m=near?model.near:model.far;
   if(near)m.castShadow=!low;
   const completion=terrain||b.built?1:.08+.9*Math.min(1,(b.progress||0)/buildTime(b.kind,s.rules));
   const h=completion<1?buildPose(b,completion):1;
   const y=h===completion?b.y:b.y+b.h*(completion-h);
   const turn=(b.turn?Math.PI/2:0)+(b.kind==='nest'&&b.team===1?Math.PI:0);
   place(m,b.x,y,b.z,Math.sin(turn),Math.cos(turn),h);
   if(broken)stats.damaged++;
   if(terrain)stats.obstacles++;else stats.works++
  }
  stats.works=stats.obstacles=stats.damaged=0;
  for(const b of s.sites||[])drawWork(b,false);
  for(const b of s.obstacles||[])drawWork(b,true);
  for(const m of layers){m.visible=m.count>0;if(m.visible){
   m.instanceMatrix.clearUpdateRanges();m.instanceMatrix.addUpdateRange(0,16*m.count);m.instanceMatrix.needsUpdate=true;
   if(m.morphTexture){
    const a=m.geometry.attributes.wsPose;
    a.clearUpdateRanges();a.addUpdateRange(0,4*m.count);a.needsUpdate=true;
    m.morphTexture.needsUpdate=true
   }
  }}
 }
 function dispose(){
  if(preparing)cancelAnimationFrame(preparing);
  for(const m of layers){m.removeFromParent();m.dispose();m.geometry.dispose()}
  for(const mat of poseMaterials)mat?.dispose();
  material.dispose();shadows.dispose();
  for(const {root} of pool.flat()){root.removeFromParent();root.traverse(o=>o.skeleton?.dispose())}
  cache.clear()
 }
 // Two pose layouts (four standing transitions and eight stride samples).
 // Build them while the command map loads so that warm() can link both GPU
 // programs asynchronously. Walking and crawling use the same program.
 // Finish the remaining kits in small slices while the native shaders
 // compile. A view that closes during warmup must leave no scheduled work.
 let preparing=0,started=false;
 function prepare(){
  if(started)return;
  started=true;patrol(0,0);patrol(0,1);
  if(typeof requestAnimationFrame!=='function')return;
  let index=0;
  function more(){
   const until=performance.now()+5;
   do{
    const i=index++,kit=Math.floor(i/3);
    patrol(kit>>2,i%3,kit%4)
   }while(index<24&&performance.now()<until);
   preparing=index<24?requestAnimationFrame(more):0
  }
  preparing=requestAnimationFrame(more)
 }
 return {draw,dispose,stats,focus,prepare}
}
