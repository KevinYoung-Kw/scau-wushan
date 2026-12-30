// SPDX-License-Identifier: MIT
import {clipPortal,lining,panel} from '../../content/yanshanPassage'
import type {Vec} from '../../content/schema'
import type {Fragment} from '../pageGeometry'

// The north facade is split across two archived pages. Cut the shell,
// plinth, glazing and near-detail glazing bars at their original addresses.
const west='d0f972317e5f5fdb'
const source:Record<string,Record<number,number[]>>={
  [west]:{8:[9],9:[346,383,384,459,460,483,484,571,572],
    12:[198,199,1013,1292,1323,1324,1325,1326,1409,1410,1441,1442]},
  '6fac7ef8eb6ff2c6':{0:[0],1:[84]},
  '5192b7afa8d828d2':{0:[16,17],7:[3,4]}
}
export const passageReserve=(key:string)=>source[key]?96:0

export function fitPassage(key:string,chunk:number,part:Fragment,p:Int16Array,c:Uint8Array,split?:Uint32Array){
  const faces=source[key]?.[chunk]
  if(!faces)return
  const [,x,y,z,step]=part,extra:number[]=[],colors:number[]=[],from:number[]=[]
  const quant=(v:Vec)=>v.map((n,i)=>{
    const a=Math.round((n-part[i+1])/step)
    if(a< -32768||a>32767)throw Error('Yanshan passage outside source bounds')
    return a
  })
  function append(parent:number,points:Vec[],color:number[]){
    for(const v of points){extra.push(...quant(v));colors.push(...color)}
    if(extra.length%18===0)from.push(parent)
  }
  for(const f of faces){
    const k=f*9
    const t=[k,k+3,k+6].map((j):Vec=>[x+step*p[j],y+step*p[j+1],z+step*p[j+2]])
    const pieces=clipPortal(t)
    if(!pieces)continue
    // Retire an entire pane in place. Keep all source face IDs, including
    // the rest of the building and its original high-detail pick indices.
    if(!pieces.length){
      p.copyWithin(k+3,k,k+3);p.copyWithin(k+6,k,k+3)
      continue
    }
    p.set(pieces[0].flatMap(quant),k)
    const color=Array.from(c.subarray(12*f,12*f+4))
    for(const piece of pieces.slice(1))append(f,piece,color)
    // Additional geometry uses pairs of faces sharing one source index.
    if(pieces.length%2===0){
      const a=pieces.at(-1)![0]
      append(f,[a,a,a],color)
    }
  }
  if(key===west&&chunk===9){
    for(const [i,quad] of lining.entries()){
      const color=i===2?[168,163,151,0]:[188,181,166,0]
      append(346,panel(quad),color)
    }
  }
  if(!extra.length)return
  const position=new Int16Array(p.length+extra.length),ink=new Uint8Array(c.length+colors.length)
  position.set(p);position.set(extra,p.length)
  ink.set(c);ink.set(colors,c.length)
  const parents=new Uint32Array((split?.length??0)+from.length)
  if(split)parents.set(split)
  parents.set(from,split?.length??0)
  return {position,ink,parents,extra:position.length/9-p.length/9}
}
