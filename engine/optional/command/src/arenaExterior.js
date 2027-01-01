// SPDX-License-Identifier: MIT
import * as T from 'three';

// The competition hall is an independent GLB, not a surface page. Its host
// draw list sleeps beyond the street camera's reach. Keep just the two
// exterior meshes at the host's penultimate level for the aerial camera.
export function arenaExterior(view,damage){
 const group=view.partitions?.assemblies?.find(({root})=>
  root.getObjectByName('bowl')&&root.getObjectByName('facade'));
 if(!group?.batches)return;
 const wall=group.root.getObjectByName('facade');
 const shell=new T.Group();
 shell.name='Wushan / competition hall exterior';shell.visible=false;
 for(const {mesh,cells} of group.batches){
  if(mesh.parent!==wall||!['gym-metal','gym-wall'].includes(mesh.material?.name))continue;
  // The live index only contains the last camera's visible triangles.
  // Cell levels are immutable even when the native draw range is empty.
  const chunks=cells.map(c=>c.levels.at(-2)??c.levels[0]);
  const n=chunks.reduce((count,a)=>count+a.length,0);
  if(!n)continue;
  const index=new Uint32Array(n);
  let at=0;
  for(const a of chunks){index.set(a,at);at+=a.length}
  const g=new T.BufferGeometry(),copies={};
  for(const name of ['position','normal','color']){
   const a=mesh.geometry.attributes[name];
   if(a)g.setAttribute(name,a.clone(copies))
  }
  g.setIndex(new T.BufferAttribute(index,1));
  const m=mesh.material.clone();
  damage.bindSite(m);
  const copy=new T.Mesh(g,m);
  copy.matrixAutoUpdate=false;copy.matrix.copy(mesh.matrixWorld);copy.matrixWorldNeedsUpdate=true;
  copy.raycast=()=>{};shell.add(copy)
 }
 if(!shell.children.length)return;
 view.scene.add(shell);
 return {
  sync(active){shell.visible=active&&!group.root.visible&&group.root.parent===view.scene},
  dispose(){
   shell.removeFromParent();
   for(const o of shell.children){o.geometry.dispose();o.material.dispose()}
  }
 }
}
