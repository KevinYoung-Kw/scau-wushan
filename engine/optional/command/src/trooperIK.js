// SPDX-License-Identifier: MIT
import * as T from 'three';
const {sin,cos,sqrt,abs,min,max,hypot,PI}=Math;
const clamp=(n,a,b)=>min(b,max(a,n));
const arc=n=>Math.atan2(sin(n),cos(n));
export const ease=n=>(n=clamp(n,0,1),n*n*(3-2*n));
export const legLength=.443,bootHeight=.091;

// One full left/right cycle, measured along the path. The return curve has
// unit negative velocity at both ends so the toe meets the ground at rest.
export const strideMeters=v=>min(2.2,.46+.53*abs(v));
export const crawlMeters=.54;
export const poseDuration=(before,after)=>after===4?.585:before===4?.525:.385;
export const stroke=(f,stance)=>stance*.5-f+ease((f-stance)/(1-stance));

// Solve in the pelvis frame. Boot contacts live in the world, independent
// of the view, so the shoulders can turn without dragging the supporting leg.
export function legSolver(parts,skin,root){
 const L=legLength,D=new T.Vector3(),F=new T.Vector3(),B=new T.Vector3(),
   X=new T.Vector3(),Y=new T.Vector3(),Z=new T.Vector3(),basis=new T.Matrix4(),
   parent=new T.Quaternion(),boot=new T.Euler(0,0,0,'YXZ');
 const hip=parts[0],feet=[{},{}],origin=root.position;
 let lastX=0,lastZ=0,vx=0,vz=1,swing=-1,cursor=0,previousHeight=0,previousShift=0;
 return function legs(delta,phase,speed,move,run,knee,prone,crouch,pull,snap,ground,spread=0,stagger=0,tuck=0){
  const scale=skin.scale.x;
  const upright=1-knee-prone,stance=.565-.225*run;
  const kneeling=knee/max(.00001,1-prone);
  const span=strideMeters(speed)/scale,worldYaw=root.rotation.y+hip.rotation.y;
  const sn=sin(worldYaw),cs=cos(worldYaw),sp=sin(hip.rotation.y),cp=cos(hip.rotation.y);
  const level=origin.y;
  let grade=0,cross=0,shift=0;
  if(ground){
   // A short baseline avoids looking across the road to the opposite kerb.
   const x=origin.x,z=origin.z;
   grade=clamp(ground(x+sn*.5,z+cs*.5)-ground(x-sn*.5,z-cs*.5),-.27,.27);
   cross=clamp((ground(x+cs*.3,z-sn*.3)-ground(x-cs*.3,z+sn*.3))/.6,-.25,.25);
   root.rotation.set(-Math.atan(grade)*prone,root.rotation.y,Math.atan(cross)*prone,'YXZ')
  }
  feet.grade=grade;feet.cross=cross;feet.yaw=worldYaw;
  // Aim and travel can differ, especially when sidestepping into cover.
  const mx=origin.x-lastX,mz=origin.z-lastZ,dist=hypot(mx,mz);
  lastX=origin.x;lastZ=origin.z;
  if(snap){vx=sn;vz=cs}
  else if(dist>.0001&&delta>0){
   const k=1-Math.exp(-delta*23);
   vx+=(mx/dist-vx)*k;vz+=(mz/dist-vz)*k
  }
  const side=vx*cs-vz*sn,ahead=vx*sn+vz*cs;
  // A kneeling pivot is supported by the rear knee. The trailing foot
  // must follow the shin instead of staying nailed down through the turn.
  if(snap||knee<.45)feet.pivotYaw=worldYaw;
  const turning=knee>=.45&&abs(arc(worldYaw-feet.pivotYaw))>.12;
  const pivotKnee=knee>.94&&turning;
  const idle=!snap&&speed<.09&&(upright>.999||pivotKnee)&&move<.17;
  const gate=.574-.081*kneeling;
  const sweep=.585*tuck,bank=tuck?sin(sweep):0,straight=tuck?cos(sweep):1;
  if(!idle)swing=-1;
  else if(swing<0){
   // The turning foot steps around a planted boot, then they trade roles.
   let best=.23;
   for(let j=0;j<(pivotKnee?1:2);j++){
    const state=feet[j],yaw=abs(arc(worldYaw-state.yaw));
    if(yaw>best){best=yaw;swing=j;cursor=0}
   }
   if(swing>=0){
    const foot=feet[swing];
    foot.startX=foot.ax;foot.startZ=foot.az;foot.startYaw=foot.yaw
   }
  }
  if(swing>=0)cursor=min(1,cursor+delta/.157);
  for(let leg=0;leg<2;leg++){
   const id=4+3*leg,thigh=parts[id],state=feet[leg];
   const sign=leg?1:-1,f=(phase+.5*leg)%1;
   const t=clamp((f-stance)/(1-stance),0,1),air=sin(PI*t),q=min(1,f/stance);
   const step=stroke(f,stance)*span,heel=sin(2*PI*t);
   // Extend the trailing boot first. On recovery the leading one comes
   // forward while the other toe is still braced against the terrain.
   const kp=leg?ease(kneeling/.55):ease((kneeling-.45)/.55);
   const pp=leg?ease(prone/gate):ease((prone-gate+.065)/(1.065-gate));
   const kneel=kp*(1-pp),stand=1-pp-kneel,walk=move*stand;
   const cf=max(0,2*f-1),draw=stroke(f,.5)*crawlMeters/scale;
   const drawAir=sin(PI*cf);
   // The back leg extends farther on one side. Keep that knee closer to
   // the body and let the opposite knee carry more of the turn.
   const relaxed=1-.88*pull;
   const reach=sign*stagger*pp*relaxed;
   let x=sign*(.14-.032*walk+.026*crouch*stand+.036*kneel+(.128+spread*relaxed)*pp
    -.62*reach+(.054+.058*drawAir*drawAir)*pull+.088*abs(side)*walk)+step*side*walk;
   // Keep the returning ankle under its hip as it passes the pelvis.
   // Bending out from a nearly horizontal leg would otherwise flip the pad.
   const through=leg?0:4*pp*(1-pp);
   x-=sign*.104*through;
   state.through=through;
   let z=step*ahead*walk-sign*((.091+.118*crouch)*(stand-walk)+.095*abs(side)*walk)
    +(leg?-.412:.402)*kneel-(.783+(.028-.36*spread)*(1-pull))*pp-reach+(.13+draw)*pull;
   if(pp&&tuck){
    // Sweep both legs through the hips, keeping their lengths and the
    // occupied side's knee tucked in. Release one boot per crawl stroke.
    const offset=x-sign*.098;
    x+=pp*((straight-1)*offset-bank*z)-sign*.095*abs(tuck)*pp;
    z+=pp*((straight-1)*z+bank*offset)
   }
   // Roll onto the heel, then over the toe. Offset the ankle about the
   // actual point on the outsole; rotating in place would scrape the road.
   const toeRoll=(.33*ease((q-.72)/.28)*(1-ease(t/.54))-.15*(1-ease(q/.19)+ease((t-.52)/.44))+.34*air*air)*walk*(.76+.24*run)*ahead;
   const toe=toeRoll+.96*pp+(leg?.32:0)*kneel;
   let lift=walk*air*(.56+.44*air)*(.057+.114*run+.031*heel)+.062*pull*pull*drawAir;
   lift+=.18*pp*(1-pp)+.19*kp*(1-kp)*(1-pp);
   const braced=speed<.21&&lift<.006&&walk<.08&&pull<.44;
   // Finish braking on the same support before the trailing knee folds.
   const transfer=lift<.008&&state.weight>.92&&speed<.62&&upright<1;
   const support=walk>.35&&f<stance||pull>.08&&f<.5;
   const resting=idle&&state.idle,turnStep=resting&&swing===leg;
   const off=walk>.35?t:pull>.08?cf:0;
   const release=!snap&&off>0&&off<.22&&state.held;
   let yaw=worldYaw;
   if(snap||knee<.48)state.pivot=false;
   else if(leg&&turning)state.pivot=true;
   if(!snap&&!state.pivot&&(transfer||resting||support&&state.planted||braced&&state.braced||release)){
    const dx=((turnStep?state.startX:state.ax)-origin.x)/scale;
    const dz=((turnStep?state.startZ:state.az)-origin.z)/scale;
    const px=dx*cs-dz*sn,pz=dx*sn+dz*cs;
    // On a short reversing step the next stride can swap sides before
    // the supporting foot has lifted. Hold only reachable, uncrossed boots.
    const shift=max(hypot(px-x,pz-z),.001);
    let w=min(1,(transfer?.47:.26)/shift);
    if((support&&state.planted||release)&&upright>.88&&w<1){
     const far=max(0,hypot(px-sign*.098,pz)-.36);
     const across=max(0,-.06-sign*px);
     w=max(w,1-delta*(.39+far*5+across*7)/shift)
    }
    if(release&&!transfer)w*=1-ease(off/.22);
    if(pp&&tuck)w*=1-pp*ease((abs(tuck)-.06)/.59);
    if(turnStep){
     w*=1-ease(cursor);lift+=.055*sin(PI*cursor)**2
    }
    x+=(px-x)*w;z+=(pz-z)*w;
    yaw+=clamp(arc((turnStep?state.startYaw:state.yaw)-worldYaw),-.84,.84)*w
   }
   if(!snap&&state.x!==undefined){
    if(!delta)yaw=state.yaw;
    const travel=hypot(x-state.x,z-state.z);
    const allowed=delta*(2.75+speed*2.6+22*pp*(1-pp)+15*kp*(1-kp));
    if(travel>allowed){
     const w=allowed/travel;
     x=state.x+(x-state.x)*w;z=state.z+(z-state.z)*w
    }
   }
   state.x=x;state.z=z;state.planted=support;state.braced=braced;state.idle=idle;state.yaw=yaw;
   state.held=!!(support||release);
   if(snap||!release){
    state.ax=origin.x+(x*cs+z*sn)*scale;state.az=origin.z+(z*cs-x*sn)*scale
   }
   const turn=yaw-worldYaw-sweep*pp+sign*(.08*(1-walk)+(.22+spread*1.4*relaxed)*pp-reach);
   const pivot=toeRoll>=0?.181:-.087,rollZ=bootHeight*sin(toeRoll)+pivot*(1-cos(toeRoll));
   x+=sin(turn)*rollZ;z+=cos(turn)*rollZ;
   state.wx=origin.x+(x*cs+z*sn)*scale;state.wz=origin.z+(z*cs-x*sn)*scale;
   const plane=grade*z+cross*x;
   const surface=ground?clamp((ground(state.wx,state.wz)-level)/scale-plane*prone,-.14,.14):0;
   // On a continuous incline the outsole thickness is measured along
   // the surface normal. Only check individual toe/heel heights where
   // the support plane stops agreeing with the ankle sample.
   let clearance=bootHeight*cos(toe)+(toe>=0?.181:-.087)*sin(toe);
   const mismatch=abs(surface-plane*(1-prone));
   if(ground&&prone<.2&&lift<.095&&mismatch>.002){
    const sa=sin(turn),ca=cos(turn),angle=toe-Math.atan(grade*ca+cross*sa);
    const u=sin(angle),v=cos(angle),X=(sn*ca+cs*sa)*scale,Z=(cs*ca-sn*sa)*scale;
    const roll=Math.atan(cross*ca-grade*sa),sr=sin(roll),cr=cos(roll);
    let diff=0;
    for(let end=0;end<2;end++){
     if(end?toe>.15:toe<-.12)continue;
     const length=end?-.07:.156;
     for(let side=-.053;side<.054;side+=.106){
      const h=bootHeight*cr-side*sr;
      const dz=length*v-h*u,dx=side*cr+bootHeight*sr;
      const contact=ground(state.wx+dz*X+dx*Z,state.wz+dz*Z-dx*X);
      diff=max(diff,(contact-level)/scale+h*v+length*u-surface-clearance)
     }
    }
    clearance+=min(.052,diff)*ease((mismatch-.002)/.006)*(1-ease(prone/.2))*(1-ease((lift-.043)/.052))
   }
   const y=surface+clearance+lift+.004*prone;
   const dx=x-thigh.position.x-hip.position.x*cp+hip.position.z*sp;
   const dz=z-hip.position.z*cp-hip.position.x*sp;
   state.dx=dx;state.dy=y;state.dz=dz;state.toe=toe;state.turn=turn;
   state.y=level+scale*(surface+plane*prone);
   state.contact=(.046+.54*toeRoll)*scale;
   state.weight=clamp(1-lift*7,0,1);
   // A downslope step can otherwise exceed both leg segments. Lower the
   // pelvis before solving either knee. A small bend avoids a hard snap.
   if(prone<.32){
    const reach=sqrt(max(.32,(2*L-.008)**2-dx*dx-dz*dz))+y;
    hip.position.y=min(hip.position.y,reach)
   }else if(prone>.75&&dz<-.68){
    // Starting a pull from an asymmetric rest can leave the rear ankle
    // just beyond reach. Shift the belt back over the support, then let
    // the torso catch up without moving the formation's actual position.
    const reach=sqrt(max(.36,(2*L-.008)**2-dx*dx-(y-hip.position.y)**2));
    shift=max(shift,-dz-reach)
   }
  }
  if(!snap)shift=max(shift,previousShift-delta*.78);
  previousShift=shift=min(.106,shift);
  if(shift){
   hip.position.x-=shift*sp;hip.position.z-=shift*cp;
   feet[0].dz+=shift;feet[1].dz+=shift
  }
  // Do not pop up as soon as the extended leg leaves the ground.
  if(!snap&&upright>.99&&previousHeight>.72)hip.position.y=min(hip.position.y,previousHeight+delta*.94);
  previousHeight=hip.position.y;
  if(cursor===1)swing=-1;
  for(let leg=0;leg<2;leg++){
   const id=4+3*leg,thigh=parts[id],shin=parts[id+1],shoe=parts[id+2],state=feet[leg];
   const sign=leg?1:-1,y=state.dy;
   D.set(state.dx,y-hip.position.y,state.dz);
   const length=max(.0001,D.length());
   D.multiplyScalar(1/length);
   const c=min(.999999,length/(2*L)),s=sqrt(1-c*c);
   F.set(0,D.z,-D.y).normalize();
   B.crossVectors(F,D);
   const angle=.105+.108*crouch+.18*knee+1.32*prone-.305*ease((prone-.67)/.33)+.046*pull+.32*state.through;
   let forward=cos(min(PI*.5,angle));
   if(F.y<-.01){
    // A planted knee carries weight through the pad. The returning leg
    // gets extra clearance until the outsole comes down again.
    const pad=.136-.043*prone*state.weight;
    const margin=((y+hip.position.y)*.5-pad)/max(.0001,L*s);
    forward=min(forward,clamp((margin+min(0,B.y*sign))/-F.y,0,1))
   }
   if(leg&&knee>.55){
    // Put the rear pad on the same local plane as the boots. Solving
    // the pole direction against its slope avoids bending through a bank.
    const k=L*s,midX=.098+state.dx*.5,midZ=state.dz*.5;
    const a=-F.y+grade*F.z,b=B.y-grade*B.z-cross*B.x;
    const margin=((y+hip.position.y)*.5-(.131+grade*midZ+cross*midX))/max(.001,k);
    const n=max(.001,a*a+b*b);
    const reach=clamp((margin*a+b*sqrt(max(0,n-margin*margin)))/n,0,.999);
    forward+=(reach-forward)*ease((knee-.55)/.4)
   }
   B.multiplyScalar(sign*sqrt(max(0,1-forward*forward))).addScaledVector(F,forward);
   X.crossVectors(B,D);Y.copy(D).multiplyScalar(-c).addScaledVector(B,-s);
   Z.copy(B).multiplyScalar(c).addScaledVector(D,-s);
   thigh.quaternion.setFromRotationMatrix(basis.makeBasis(X,Y,Z));
   shin.rotation.x=2*Math.acos(c);
   parent.copy(thigh.quaternion).multiply(shin.quaternion).invert();
   const a=sin(state.turn),b=cos(state.turn);
   const pitch=-Math.atan(grade*b+cross*a)*(1-prone),roll=Math.atan(cross*b-grade*a)*(1-prone);
   boot.set(state.toe+pitch,state.turn,roll,'YXZ');
   shoe.quaternion.setFromEuler(boot).premultiply(parent)
  }
  return feet
 }
}
