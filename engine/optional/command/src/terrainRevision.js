// SPDX-License-Identifier: MIT
// The pack, worker and (when present) room server are built from one survey.
// Node tests populate the same record before constructing the simulation.
export const terrain=typeof __COMMAND_TERRAIN__==='undefined'?{}:__COMMAND_TERRAIN__
export function hostStamp(def){
 const a=def?.atlas
 if(!def?.version||!a?.contact?.sha256||!a.geometry?.sha256||!a.navigation?.sha256)
  throw Error('缺少校园地形版本，请重新加载校园')
 return [def.version,a.geometry,a.contact,a.navigation,a.cover,a.finishes,...a.layers??[]]
  .map(x=>typeof x==='string'?x:x?.sha256??'').join('/')
}
export function checkTerrain(def,record=terrain){
 if(!record.revision||record.host!==hostStamp(def))
  throw Error('校园与兵棋地图版本不一致，请返回应用空间更新五山兵棋')
 return record.revision
}

// The two graph files are also part of the save key. Keep their original
// headers and bind the complete bytes here, in the map's compiled tables.
// The release still checks SHA-256. These checks detect stale sidecars in
// both workers and the client, including changes between old probe points.
function layerStamp(bytes){
 if(bytes instanceof ArrayBuffer)bytes=new Uint8Array(bytes)
 if(!(bytes instanceof Uint8Array)||!bytes.length)return null
 if(bytes.byteOffset%4)bytes=Uint8Array.from(bytes)
 const n=bytes.length,words=new Uint32Array(bytes.buffer,bytes.byteOffset,n>>>2)
 let a=n,b=~n
 for(let i=0;i<words.length;i++){
  const v=words[i]
  a=Math.imul(a^v,16777619)
  b=Math.imul(b+v,0x9e3779b1)^(b>>>16)
 }
 for(let i=4*words.length;i<n;i++){
  a=Math.imul(a^bytes[i],16777619)
  b=Math.imul(b+bytes[i],0x9e3779b1)^(b>>>16)
 }
 return n+'/'+(a>>>0)+'/'+(b>>>0)
}
export function routeCheck(bytes,paths,nav){
 return {contact:layerStamp(bytes),paths:layerStamp(paths),nav:layerStamp(nav)}
}

const bindings=new WeakMap()
export function routeFiles(bytes,paths){
 const check=terrain.routeCheck
 // Pre-existing releases have no table binding. Preserve their own
 // embedded graph checks, including the original v1/v2 infantry format.
 if(check===undefined)return {paths,attach:P=>P}
 const ok=!!check?.contact&&check.contact===layerStamp(bytes)
 return {
  matched:ok,
  paths:ok&&check.paths&&check.paths===layerStamp(paths)?paths:null,
  attach(P){bindings.set(P,ok&&check.nav);return P}
 }
}
export function matchesInfantry(P,bytes){
 if(!bindings.has(P))return terrain.routeCheck===undefined
 const expected=bindings.get(P)
 return !!expected&&expected===layerStamp(bytes)
}

export function slotId(key,record=terrain){
 return record.gameplay?key+'@'+record.gameplay:key
}
