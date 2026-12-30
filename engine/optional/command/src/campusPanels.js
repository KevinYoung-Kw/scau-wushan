// SPDX-License-Identifier: MIT
// The game owns only a secondary material channel. Keep the host's original
// attribute and all render, collision and picking indices intact.
import * as T from 'three';
import {geometry,contact,pages} from './campusBayPlan.js';

export function useExtraBays(land){
 return land?.atlas?.geometry?.sha256===geometry&&land.atlas.contact?.sha256===contact&&
  land.shells?.geometry===geometry&&new URLSearchParams(globalThis.location?.search).get('commandBays')!=='0'
}
const rgb=(ink,i)=>ink[i]*65536+ink[i+1]*256+ink[i+2];
function corners(mesh,rows,prior){
 const {position,ink}=mesh.geometry.attributes;
 if(!position||position.itemSize!==3||ink?.itemSize!==4||!(ink.array instanceof Uint8Array)||
    position.count!==ink.count||prior&&(prior.itemSize!==1||prior.normalized||prior.count!==ink.count))return;
 const values=prior?.array,paint=ink.array;
 for(const row of rows){
  const start=row[0]*3;
  for(let k=0;k<3;k++){
   const i=start+k;
   if(i>=position.count||values?.[i]||paint[i*4+3]!==1||rgb(paint,i*4)!==row[5])return;
   const x=mesh.position.x+position.getX(i)*mesh.scale.x,z=mesh.position.z+position.getZ(i)*mesh.scale.z;
   if(Math.round(x*20)!==row[6+k*2]||Math.round(z*20)!==row[7+k*2])return
  }
 }
 const out=new Float32Array(position.count);
 if(values)out.set(values);
 for(const [face,phase,a,b,c] of rows){
  const j=face*3,seed=phase/256;
  out[j]=a+seed;out[j+1]=b+seed;out[j+2]=c+seed
 }
 return new T.BufferAttribute(out,1)
}

export function campusPanels(land){
 if(!useExtraBays(land)||!land.loaded||!land.paints?.[0]?.vertexShader?.includes('paneCorner'))return;
 const owned=new WeakMap();
 let last=-1;
 function visit(undo){
  for(const entry of land.loaded){
   const page=entry.row[0]===0&&pages[entry.row[11]];
   if(!page)continue;
   for(const key in page){
    const part=entry.resident?.[key],mesh=part?.mesh,g=mesh?.geometry;
    if(part?.material!==0||!g)continue;
    const old=g.getAttribute('paneCorner'),saved=owned.get(g);
    if(undo){
     if(saved&&old===saved.attribute){
      if(saved.old)g.setAttribute('paneCorner',saved.old);
      else g.deleteAttribute('paneCorner')
     }
     owned.delete(g)
    }else if(!saved){
     const attribute=corners(mesh,page[key],old);
     if(!attribute)continue;
     g.setAttribute('paneCorner',attribute);
     owned.set(g,{attribute,old})
    }
   }
  }
 }
 return {connect(){
  if(last===land.groundRevision&&last!==undefined)return;
  last=land.groundRevision;visit(false)
 },dispose(){visit(true)}}
}

// The optional overview flattens packets, but retains the colour and all
// three ordered corners. Reject unsigned, ambiguous or already-dressed faces.
export function overviewPanels(land,g){
 if(!useExtraBays(land))return;
 const {paint,position,paneCorner}=g.attributes;
 if(!paint||!position||!paneCorner)return;
 const lookup=new Map(),ink=paint.array,p=paneCorner.array;
 for(const page of Object.values(pages))for(const rows of Object.values(page))
  for(const row of rows)lookup.set(row.slice(5).join(),row);
 for(let i=0;i<paint.count;i+=3){
  if(ink[4*i+3]!==1||p[i]||p[i+1]||p[i+2])continue;
  const key=[rgb(ink,4*i)];
  for(let k=i;k<i+3;k++)key.push(Math.round(position.getX(k)*20),Math.round(position.getZ(k)*20));
  const row=lookup.get(key.join());
  if(row)p.set(row.slice(2,5),i)
 }
}
