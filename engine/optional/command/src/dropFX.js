import * as T from 'three';
// The brief cutaway animates a game token. Only the simulation changes scores.
export function followDrop(s,plane){
 if(!plane||plane.k!==2)return null;
 const h=s.raids?.find(h=>h.start&&h.t===plane.t&&s.time>=h.at&&s.time<h.until+2.6);
 if(!h)return null;
 const q=Math.min(1,(s.time-h.at)/(h.until-h.at)),[x,y,z]=h.start;
 const [ex,ey,ez]=h.end;
 return {x:x+(ex-x)*q,y:y+(ey-y)*q-1.1*(1-q),z:z+(ez-z)*q,q,h,
   heading:Math.atan2(ex-x,ez-z),angle:Math.atan2(ey-y,Math.hypot(ex-x,ez-z))}
}
// A single level disk cuts across hills and floats at eye height over
// lower roads. Both edges follow the same surface as the objective lines.
// Allocate once per seat so simultaneous markers never share a live buffer.
function rangeLine(scene,P){
 const n=256,geometry=new T.BufferGeometry();
 const position=new T.BufferAttribute(new Float32Array((n+1)*6),3);
 position.setUsage(T.DynamicDrawUsage);
 geometry.setAttribute('position',position);
 const index=new Uint16Array(6*n);
 const dx=new Float32Array(n+1),dz=new Float32Array(n+1);
 for(let i=0;i<n;i++){
  const j=i*2;
  index.set([j,j+1,j+2,j+1,j+3,j+2],6*i);
  dx[i]=Math.cos(i*2*Math.PI/n);dz[i]=Math.sin(i*2*Math.PI/n)
 }
 dx[n]=dx[0];dz[n]=dz[0];
 geometry.setIndex(new T.BufferAttribute(index,1));
 const material=new T.MeshBasicMaterial({transparent:true,side:T.DoubleSide,depthWrite:false,
  polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,color:0xffce8a});
 const mesh=new T.Mesh(geometry,material);
 mesh.name='Exercise / ground warning';mesh.visible=false;scene.add(mesh);
 let lastX,lastZ,lastR,lastWidth;
 function place(end,r,range){
  const x=end[0],z=end[2],width=Math.min(r*.36,Math.max(.28,Math.min(1.6,Math.round(range*.1)*.04)));
  mesh.visible=true;
  if(r===lastR&&x===lastX&&z===lastZ&&width===lastWidth)return;
  lastR=r;lastX=x;lastZ=z;lastWidth=width;
  for(let i=0;i<=n;i++)for(let edge=0;edge<2;edge++){
   const radius=edge?r-width:r,px=x+radius*dx[i],pz=z+radius*dz[i];
   position.setXYZ(i*2+edge,px,P.height(px,pz)+.092,pz)
  }
  position.needsUpdate=true;
  geometry.computeBoundingSphere()
 }
 return {mesh,place,dispose(){geometry.dispose();material.dispose();mesh.removeFromParent()}}
}
export function makeDropFX(scene,P){
 const root=new T.Group();root.name='Exercise marker';scene.add(root);
 const body=new T.MeshStandardMaterial({color:0x585c54,metalness:.3,roughness:.54}),trim=new T.MeshStandardMaterial({color:0xf4a53e});
 function part(geo,mat,x,y=0,z=0){
  const obj=new T.Mesh(geo,mat);obj.position.set(x,y,z);root.add(obj);return obj
 }
 part(new T.CapsuleGeometry(.24,1.9,6,14),body,0).rotation.z=Math.PI/2;
 for(const x of [.64,.75])part(new T.CylinderGeometry(.247,.247,.052,14),trim,x).rotation.z=Math.PI/2;
 part(new T.BoxGeometry(.51,.82,.04),body,-.9);part(new T.BoxGeometry(.51,.04,.82),body,-.9);
 const waves=[rangeLine(scene,P),rangeLine(scene,P)];
 function draw(s,plane,cinema=false,range=0){
  const p=followDrop(s,plane);
  root.visible=!!p&&p.q<1;
  if(root.visible){
   root.position.set(p.x,p.y,p.z);
   root.rotation.set(0,p.heading-Math.PI/2,p.angle,'YXZ')
  }
  for(let i=0;i<2;i++){
   const {mesh:w,place}=waves[i],h=s.raids?.find(h=>h.t===i);
   w.visible=false;
   // Tab hides overlays, never the in-world aircraft, impact or ordnance.
   if(cinema||!h)continue;
   const elapsed=s.time-h.until;
   if(elapsed<0){
    w.material.color.setHex(h.start?0xffce8a:0xff654c);place(h.end,s.rules.radius,range);
    w.material.opacity=.48+.32*Math.cos(elapsed*7)
   }else if(elapsed>=0&&elapsed<1.45){
    w.material.color.setHex(h.start?0xffce8a:0xff654c);
    place(h.end,.8+Math.pow(elapsed/1.45,.55)*s.rules.radius,range);
    w.material.opacity=.78*(1-elapsed/1.45)
   }
  }
 }
 function dispose(){
  for(const o of root.children)o.geometry.dispose();body.dispose();trim.dispose();root.removeFromParent();
  for(const w of waves)w.dispose()
 }
 return {draw,dispose}
}
