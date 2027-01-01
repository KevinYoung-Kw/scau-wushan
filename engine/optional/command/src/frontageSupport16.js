// SPDX-License-Identifier: MIT
// The campus streams authored paving and banks separately from page meshes.
// Their small faces do not appear in the native page index. Use the visible
// surface itself, at its original resolution. Keep this out of the match
// kernel so that loading a page can never move a unit or alter a sight line.
const {min,max,abs,floor}=Math
const cell=(x,z)=>floor(x/2)+floor(z/2)*4096
const ease=x=>x<=0?0:x>=1?1:x*x*(3-2*x)

function indexFor(row){
 const mesh=row.group.children?.[0]
 const g=mesh?.geometry,{position,ink}=g?.attributes||{}
 const {origin,faces}=row.record?.spec||{}
 // If the host changes the packet layout, keep ordinary page support.
 if(!origin||!Number.isInteger(faces)||!faces||g?.index||!position||!ink||
    position.itemSize!==3||ink.itemSize!==4||position.count!==faces*3||ink.count!==position.count||
    !(position.array instanceof Int16Array)||!(ink.array instanceof Uint8Array)||
    mesh.scale.x!==.002||mesh.scale.y!==.002||mesh.scale.z!==.002)return
 return {p:position.array,c:ink.array,origin,grid:new Map(),start:0}
}
function advance(item,budget){
 const {p,c,grid,origin:[ox,,oz]}=item
 const start=item.start,end=min(start+budget,p.length/9)
 for(let j=start;j<end;j++){
  const tag=c[12*j+3]
  // Only upward lawn and pavement finishes. In particular, never bind feet
  // to the tops of street cabinets, railings, white lines or planters.
  if(tag!==4&&tag!==80&&tag!==92&&tag!==104&&tag!==107)continue
  const i=9*j,ax=p[i],az=p[i+2],bx=p[i+3]-ax,bz=p[i+5]-az,cx=p[i+6]-ax,cz=p[i+8]-az
  const det=bx*cz-bz*cx
  if(det>=-240)continue
  const left=floor((ox+(ax+min(0,bx,cx))*.002)/2),right=floor((ox+(ax+max(0,bx,cx))*.002)/2)
  const top=floor((oz+(az+min(0,bz,cz))*.002)/2),bottom=floor((oz+(az+max(0,bz,cz))*.002)/2)
  if((right-left+1)*(bottom-top+1)>180)continue
  for(let x=left;x<=right;x++)for(let z=top;z<=bottom;z++){
   const k=x+z*4096
   let list=grid.get(k)
   if(!list)grid.set(k,list=[])
   list.push(j)
  }
 }
 item.start=end
 return end-start
}

export function frontageSupport(land){
 const cache=new WeakMap(),near=[]
 function prepare(eye){
  near.length=0
  const rows=land?.aprons?.batches
  if(!Array.isArray(rows))return
  let budget=8192
  for(const row of rows){
   if(!row.group||row.group.visible===false||!row.area)continue
   const {min:a,max:b}=row.area
   const x=max(0,a.x-eye.x,eye.x-b.x),z=max(0,a.z-eye.z,eye.z-b.z)
   if(x*x+z*z>115**2)continue
   if(!cache.has(row.group))cache.set(row.group,indexFor(row))
   const data=cache.get(row.group)
   if(!data)continue
   if(budget>0&&data.start*9<data.p.length)budget-=advance(data,budget)
   if(x*x+z*z<60**2)near.push(data)
  }
 }
 function height(x,z,base,fallback,distance2){
  if(!near.length||distance2>=58**2)return fallback
  const key=cell(x,z)
  let closest=Infinity,value
  for(const data of near){
   const list=data.grid.get(key)
   if(!list)continue
   const {p,c,origin}=data
   const qx=(x-origin[0])*500,qz=(z-origin[2])*500
   for(let n=0;n<list.length;n++){
    const j=list[n],i=9*j,ax=p[i],az=p[i+2],X=qx-ax,Z=qz-az
    const bx=p[i+3]-ax,bz=p[i+5]-az,cx=p[i+6]-ax,cz=p[i+8]-az
    const det=bx*cz-bz*cx,u=X*cz-Z*cx,v=Z*bx-X*bz
    if(u>.001||v>.001||u+v<det-.001)continue
    const ay=p[i+1],by=p[i+4]-ay,cy=p[i+7]-ay
    const dx=by*cz-cy*bz,dz=cy*bx-by*cx
    const lawn=c[12*j+3]===4
    if(dx*dx+dz*dz>det*det*(lawn?.46:.28))continue
    const y=origin[1]+(ay+(u*by+v*cy)/det)*.002,err=abs(y-base)
    const limit=lawn?.9:c[12*j+3]===80?.42:.29
    if(err>=closest||err>=limit)continue
    closest=err
    value=fallback+(y-fallback)*ease((limit-err)/(lawn?.21:.08))
   }
  }
  if(value===undefined)return fallback
  return fallback+(value-fallback)*ease((58**2-distance2)/(58**2-38**2))
 }
 return {prepare,height}
}
