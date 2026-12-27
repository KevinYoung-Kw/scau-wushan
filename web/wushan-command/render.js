import {makeDropFX,followDrop} from './dropFX.js';
import {airRenderer} from './airRenderer.js';
import {createGrove} from './grove.js'
import {campusTerrain} from './campusLOD.js'
import {reflections} from './reflections.js'
import {suspension} from './suspension.js'
import {assetURL} from './assets.js';
import * as T from 'three'
import {makeFX} from './vfx.js'
import {makeDemolition} from './demolition.js'
import {dressRoads} from './roads.js'
import {photographic} from './optics.js'
import {makeUnit,releaseUnitAssets} from './units.js'
import {clamp,diff} from './sim.js'
const V=T.Vector3, PI=Math.PI;
const formation=[[0,0],[-.95,-1.45],[.95,-2.35],[-.24,-3.5]];
const shown=(u,lab)=>u&&!u.out&&!u.dead&&!u.hidden&&(!lab||u.i===1||u.i===5)
  &&Number.isFinite(u.x)&&Number.isFinite(u.z);
export function createField(view,P,{session}={}){
 const lamps=reflections(),damped=new URLSearchParams(location.search).get('springs')!=='0';
 const saved={aspect:view.camera.aspect,far:view.camera.far,fov:view.camera.fov,focus:view.commandFocus,witness:view.witness};
 if(session){view.camera.far=Math.max(405,saved.far);view.camera.updateProjectionMatrix()}
 const sc=view.scene,cam=view.camera,ray=new T.Raycaster();
 const aircraft=airRenderer(sc,cam),drops=makeDropFX(sc);
 const rig={flight:-1,x:-669,z:-131,d:12.6,desired:12.6,angle:2.055,tilt:.195,follow:1,tracking:true};
 // Red network IDs move when the team size changes. Cache by team and slot,
 // never by their absolute index. Remove inactive groups from matrix traversal.
 // Ground-only fallback for distant tiles still streaming. Match the
 // original campus overflight image to the contact grid in world metres.
 const relief=new T.PlaneGeometry(980,900,196,180);
 relief.rotateX(-Math.PI/2);relief.translate(-520,0,-145);
 const pos=relief.attributes.position,uv=relief.attributes.uv;
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i),z=pos.getZ(i);
  pos.setY(i,P.height(x,z)-2.25);
  uv.setXY(i,(x+1600)/3200,1-(z+1152)/1984)
 }
 const image=new T.TextureLoader().load(assetURL('radar.webp'));
 image.colorSpace=T.SRGBColorSpace;
 const base=new T.Mesh(relief,new T.MeshBasicMaterial({map:image,color:0xb6c5b7,toneMapped:false}));
 base.name='Wushan / distant terrain';base.renderOrder=15;base.visible=false;sc.add(base);
 const pools=[[],[]];
 let frame=0,prevTime=-1,context='';
 function actors(u,size){
   const pool=pools[u.t],slot=u.slot??(u.i-u.t*size);
   let entry=pool[slot];
   if(!entry){
     const group=new T.Group(),members=[];
     group.name='Field / '+u.t+' / '+slot;
     for(let j=0;j<(u.k===2?4:1);j++){
       const actor=makeUnit(u.k,u.t,slot+1);group.add(actor.root);members.push(actor);
     }
     entry=pool[slot]={group,members};
   }
   if(!entry.group.parent)sc.add(entry.group);
   entry.frame=frame;
   return entry.members;
 }
 const grove=createGrove(view,P),quality=photographic(view), roads=dressRoads(view,P), damage=makeDemolition(view,P),fx=makeFX(view,P);
 let campus=null;
 const zones=Array.from({length:9},()=>{
  let positions=[];
  for(let j=0;j<=120;j++)positions.push(0,0,0);
  let geom=new T.BufferGeometry();geom.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  let o=new T.Line(geom,new T.LineBasicMaterial({color:0xfee882,transparent:true,opacity:.9,toneMapped:false}));
  o.frustumCulled=false;sc.add(o);return o
 });
 function place(obj,x,z,yaw,u,dt,clock){
   let o=obj.root;o.visible=true;
   const y=P.height(x,z),sin=Math.sin(yaw),cos=Math.cos(yaw);
   o.position.set(x,y+.032,z);
   o.rotation.set(0,yaw,0,'YXZ');
   if(u.k!==2){
    const l=u.k===0?1.5:2.15;
    const slope=(P.height(x+sin*l,z+cos*l)-P.height(x-sin*l,z-cos*l))/(2*l);
    const side=(P.height(x+cos,z-sin)-P.height(x-cos,z+sin))*.5;
    const q=suspension(obj,u,clock,-clamp(Math.atan(slope),-.31,.31),clamp(Math.atan(side),-.24,.24),damped);
    o.rotation.x=q.pitch;o.rotation.z=q.roll;o.position.y+=q.heave
   }
   obj.update(dt,u.v,diff(u.gun,yaw),u.flash/.16,clock,cam.position.distanceTo(o.position))
 }
 let framing=0,banking=0,lookDown=0,shake=0,lastBlast=0;
 function draw(game,dt){
  quality(game,dt);
  const {s,lab}=game,size=lab?4:s.rules?.size??s.u.length/2;
  const mode=s.rules?.mode??'control';
  const key=[size,mode,game.team,game.room?.code,lab?game.case||'lab':'play'].join('/');
  const reset=context!==key||prevTime>s.time||s.time-prevTime>1.5;
  context=key;prevTime=s.time;frame++;
  const plane=lab?null:s.air?.find(v=>v.k===rig.flight);
  const mark=rig.tracking&&plane?.k<2&&plane.mark>=0?s.u[plane.mark]:null;
  if(reset||!plane||plane.k===2||!rig.tracking){framing=0;banking=rig.angle;lookDown=rig.tilt}
  if(plane){
   rig.x=plane.x;rig.z=plane.z;
   const tracking=mark&&!mark.dead&&!mark.hidden;
   framing+=(Number(!!tracking)-framing)*(1-Math.exp(-dt*(tracking?4:2.6)));
   if(tracking){
    const dx=mark.x-plane.x,dz=mark.z-plane.z;
    banking=Math.atan2(dx,dz)+.29;
    lookDown=Math.min(1.46,Math.atan2(plane.y-P.height(mark.x,mark.z),Math.hypot(dx,dz))+.12)
   }
   if(rig.tracking){
    const preferred=plane.yaw+.77;
    const to=preferred+diff(banking,preferred)*framing;
    rig.angle+=diff(to,rig.angle)*(1-Math.exp(-dt*(2.4+framing*2)))
   }
  }
  const selected=shown(s.u[rig.follow],lab)?s.u[rig.follow]:null;
  if(selected){rig.x=selected.x;rig.z=selected.z;if(rig.tracking&&rig.d<38)rig.angle+=diff(selected.yaw+.49,rig.angle)*(1-Math.exp(-dt*2))}
  rig.d+=(rig.desired-rig.d)*(1-Math.exp(-dt*10));
  const fall=followDrop(s,plane);
  let {x,z,d,angle}=rig;
  if(framing>0)d+=framing*(Math.max(38,d)-d);
  if(plane&&innerWidth<innerHeight*.87)d=Math.max(d,(plane.k===2?20:23)*innerHeight/innerWidth);
  if(fall){
   const m=Math.min(1,fall.q*3.4),a=fall.heading+1.04;
   x=fall.x;z=fall.z;
   d=d*(1-m)+m*(11+26*fall.q**3);
   angle+=diff(a,angle)*m
  }
  const all=!lab&&s.rules?.field==='campus';
  if(all&&!campus)campus=campusTerrain(view,P,image);
  campus?.update(all,fall?{x,z,d}:rig,plane);
  base.visible=!all&&d>96&&!!image.image;
  const lift=all&&d>115
   ?Math.log(115/17)*.46+Math.log(d/115)*.079+.157*clamp((d-720)/990,0,1)
   :Math.max(0,Math.log(d/17))*.46;
  let pitch=clamp(rig.tilt+lift,.115,1.545);
  if(framing>0)pitch+=(lookDown-pitch)*framing;
  if(fall)pitch+=Math.min(1,fall.q*3)*(.71+.19*fall.q-pitch);
  let h=fall?fall.y:plane?plane.y+(plane.k===2?1.08:1.86):P.height(x,z)+(selected?.k===2?1.1:1.45),target=new V(x,h,z);
  let eye=new V(-Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),-Math.cos(angle)*Math.cos(pitch)).multiplyScalar(d).add(target);
  // Keep the lens inside an unobstructed camera boom near a followed unit.
  if(d<40&&selected){
   const block=P.hit(x,h,z,eye.x,eye.y,eye.z,s.damage);
   if(block){let k=target.distanceTo(new V(block.x,block.y,block.z));eye.lerpVectors(target,eye,clamp((k-.55)/d,.16,1))}
  }
  eye.y=Math.max(P.height(eye.x,eye.z)+.8,eye.y);
  // Subtle physical blast camera shake in 3D view
  if(!game.big&&d<140){
   for(const h0 of s.fx||[])if(h0.done&&(h0.blast||h0.raid)&&h0.n>lastBlast&&h0.b){
    lastBlast=h0.n;
    const distB=Math.hypot(h0.b[0]-x,h0.b[2]-z);
    if(distB<95)shake=Math.min(0.36,Math.max(shake,(1-distB/95)*(h0.raid?0.34:0.22)));
   }
  }
  const aim=new V(x+Math.sin(angle)*Math.min(1.5,d*.085),h,z+Math.cos(angle)*Math.min(1.5,d*.085));
  if(shake>0.005){
   const t0=performance.now()*0.045;
   eye.x+=Math.sin(t0*1.7)*shake;eye.y+=Math.cos(t0*2.3)*shake*0.65;eye.z+=Math.cos(t0*1.3)*shake;
   shake*=Math.exp(-dt*9);
  }else shake=0;
  view.frameFrom({eye:eye.toArray(),target:aim.toArray(),fov:46+3*clamp((d-22)/24,0,1)+13*clamp((d-110)/46,0,1)+clamp((1-innerWidth/innerHeight)*27,0,16)});
  const forward=all&&d>=450?s.u[game.selected?.[0]]:null;
  view.commandFocus=forward&&!forward.dead?[forward.x,P.height(forward.x,forward.z),forward.z,0]:[x,h,z,d<42?2.3:0];
  if(plane)view.commandFocus=[x,P.height(x,z),z,0];
  drops.draw(s,plane);
  aircraft.draw(lab?null:[...(s.air||[]),...(s.sky||[])],s.time,eye,game.quality);
  for(let u of s.u){
   if(!shown(u,lab))continue;
   const group=actors(u,size),sin=Math.sin(u.yaw),cos=Math.cos(u.yaw);
   for(let j=0;j<group.length;j++){
    const obj=group[j],[a,b]=formation[j];
    let x=u.x+a*cos+b*sin,z=u.z-a*sin+b*cos;
    if(j&&(!P.clear(x,z,.31)||P.hit(u.x,P.height(u.x,u.z)+1,u.z,x,P.height(x,z)+1,z,s.damage))){obj.root.visible=false;continue}
    if(reset)obj.suspension=null;
    place(obj,x,z,u.yaw,u,dt,s.time+j*.196)
   }
  }
  for(const pool of pools)for(const entry of pool)
   if(entry?.group.parent&&entry.frame!==frame)sc.remove(entry.group);
  grove(rig,game,dt,reset);roads(rig,game,dt,reset);damage(rig,game,dt);fx(rig,game,dt,reset);
  zones.forEach((ring,j)=>{
   const zone=s.zones[j];
   ring.visible=!!zone&&!lab&&!game.cinema&&mode!=='eliminate'&&d>=27;
   if(!ring.visible)return;
   const {x,z,team}=zone;
   const active=mode!=='rotate'||j===s.activeZone;
   ring.material.opacity=active?(mode==='rotate'?1:.9):.19;
   let a=ring.geometry.attributes.position;
   const radius=s.rules?.radius||20;
   if(ring.userData.x!==x||ring.userData.z!==z||ring.userData.radius!==radius){
    for(let i=0;i<=120;i++){let X=x+radius*Math.cos(i*PI/60),Z=z+radius*Math.sin(i*PI/60);a.setXYZ(i,X,P.height(X,Z)+.16,Z)}
    a.needsUpdate=true;ring.userData.x=x;ring.userData.z=z;ring.userData.radius=radius
   }
   ring.material.color.setHex(!active?0xc1c5c8:team<0?0xffda7b:team?0xff816c:0x44c7ff)
  });
  if(session&&!session.manualFrame){
   // The market host already owns the draw call. Apply this frame's camera
   // before streaming and shading instead of recursively calling View.frame.
   cam.position.copy(eye);cam.lookAt(aim);cam.fov=view.witness.fov;
   cam.updateProjectionMatrix();cam.updateMatrixWorld();
   view.landscape?.focus(view.commandFocus,view.commandFocus[3])
  }else view.frame(dt);
 }
 function project(x,y,z){
  let v=new V(x,y,z).project(cam);if(v.z>1||v.z< -1)return null;
  return [(v.x+1)*innerWidth/2,(1-v.y)*innerHeight/2]
 }
 function pick(x,y,damage){
  ray.setFromCamera({x:x/innerWidth*2-1,y:1-y/innerHeight*2},cam);
  let e=ray.ray.origin,p=ray.ray.at(Math.max(600,cam.far*1.8),new V());return P.hit(e.x,e.y,e.z,p.x,p.y,p.z,damage)
 }
 function go(x,z,d,angle=0,pitch=.45,follow=-1){
   Object.assign(rig,{flight:-1,x,z,d,desired:d,angle,tilt:pitch,follow,tracking:follow>=0});
   view.landscape.prepareArrival([x,P.height(x,z),z])?.catch(()=>{});
 }
 let disposed=false;
 function dispose(){
  if(disposed)return;disposed=true;
  drops.dispose();aircraft.dispose();grove.dispose();damage.dispose();fx.dispose();roads.dispose?.();campus?.dispose();quality.dispose();lamps.dispose();
  const trash=new Set();
  for(const pool of pools)for(const entry of pool)if(entry){
   entry.group.removeFromParent();
   entry.group.traverse(o=>{
    if(o.geometry)trash.add(o.geometry);
    for(const m of [o.material].flat())if(m){
     trash.add(m);for(const value of Object.values(m))if(value?.isTexture)trash.add(value)
    }
    if(o.isInstancedMesh)trash.add(o)
   })
  }
  for(const m of trash)m.dispose();
  releaseUnitAssets();
  for(const m of [base,...zones]){m.removeFromParent();m.geometry.dispose();m.material.dispose()}
  image.dispose();
  view.frameFrom(saved.witness||null);
  if(saved.focus===undefined)delete view.commandFocus;else view.commandFocus=saved.focus;
  cam.far=saved.far;cam.fov=saved.fov;cam.updateProjectionMatrix();
 }
 return {rig,draw,project,pick,go,dispose,camera:cam,get aircraft(){return aircraft.state},get aerial(){return campus?.stats},grove:grove.stats,lighting:lamps.state,wrecks:fx.wreckStats}
}
