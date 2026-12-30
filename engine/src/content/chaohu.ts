// SPDX-License-Identifier: GPL-3.0-only
// Chaohu × Zhujiang at Lurong, then south to Poyang. Local coordinates
// remain on the signed road axes. See docs/chaohu.md for sight lines.
import type {ContactPage,ContactRow,SurfaceData} from './surface'
import type {Vec} from './schema'
import {gateSurvey} from './gateIsland'
import {updateCosts} from './roadCrossing'
import {approachCosts} from './streetApproach'

export const bed={x:-392.73,z:72.37,r:2.06}
export const dividers=[
  // End cuts clear the pedestrian and side-road openings. Half-width
  // is relative to the paved section, not to a nominal OSM road buffer.
  [-8,57.6,.73],[86.4,148.5,.86],[155.4,174.5,.86],
  [185.5,215.4,.86],[232.4,287.1,.86]
] as const
export const mid=(z:number)=>z<63?-394.36+(z-62)*.131:-392.36-(z-82)*.00547
export const dividerWidth=(z:number,a:number,b:number,w:number)=>{
  const d=Math.max(0,Math.min(z-a,b-z,w))
  return Math.sqrt(d*(2*w-d))
}
type Tree={p:Vec;radius:number;h:number;code:number;white:number}
type Part={points:number[],ink:number[],name:string}
type Site={parts:Part[],trees:Tree[],rim:number,restored:number}
const sites=new WeakMap<SurfaceData,Site>(),pages=new WeakMap<ContactPage,Float32Array>()
export const chaohuAt=(s:SurfaceData)=>sites.get(s)
export const chaohuFaces=(p:ContactPage)=>pages.get(p)
export const chaohuFloor='surface.chaohu-top-'
type Attach=(bounds:ContactRow,row:ContactPage)=>void

class Batch{
  points:number[]=[]
  ink:number[]=[]
  top:number[]=[]
  side:number[]=[]
  constructor(readonly name:string){}
  tri(a:Vec,b:Vec,c:Vec,colour:number,contact?:number[]){
    this.points.push(...a,...b,...c)
    contact?.push(...a,...b,...c)
    for(let i=0;i<3;i++)this.ink.push(colour>>16,colour>>8&255,colour&255,0)
  }
  quad(a:Vec,b:Vec,c:Vec,d:Vec,colour:number,contact?:number[]){
    this.tri(a,b,c,colour,contact);this.tri(a,c,d,colour,contact)
  }
  mount(s:SurfaceData,attach:Attach,site:Site){
    site.parts.push({points:this.points,ink:this.ink,name:this.name})
    const n=site.parts.length
    for(const p of [this.top,this.side]){
      const support=p===this.top,kind='chaohu-'+(support?'top-':'edge-')+n
      let x=Infinity,z=Infinity,u=-Infinity,v=-Infinity
      for(let j=0;j<p.length;j+=3){
        x=Math.min(x,p[j]);z=Math.min(z,p[j+2]);u=Math.max(u,p[j]);v=Math.max(v,p[j+2])
      }
      const step=s.shape.tile,i=Math.floor(x/step),j=Math.floor(z/step)
      const row={key:'surface.'+kind+'.'+i+'.'+j,kind,x:i*step,z:j*step,
        offset:0,length:p.length/9,support}
      pages.set(row,Float32Array.from(p))
      attach([i,j,kind,row.length,x,z,u,v],row)
    }
  }
}
const foliage=[0x506833,0x5a7635,0x668335,0x566e2e,0x819841,0x536d34]

function roundBed(s:SurfaceData,attach:Attach,site:Site){
  const {x,z,r}=bed,m=new Batch('绿榕园路口 · 花池与反光导向牌'),n=56
  const point=(a:number,d:number,y:number):Vec=>[x+Math.cos(a)*d,y,z+Math.sin(a)*d]
  const rim=(i:number,d:number,y:number)=>point(2*Math.PI*i/n,d,y)
  const base=Array.from({length:n},(_,i)=>{
    const [u,,v]=rim(i,r,0)
    return s.height(u,v)
  })
  const top=site.rim=Math.max(...base)+.465,low=Math.min(...base)-.11
  for(let i=0;i<n;i++){
    const band=(a:number,y:number,b:number,h:number,col:number,dest:number[])=>{
      m.quad(rim(i,a,y),rim(i,b,h),rim(i+1,b,h),rim(i+1,a,y),col,dest)
    }
    // Clinker brick, light stone cap, inset soil. The level cap spans
    // sloping ground without imposing a constant grade on the junction.
    band(r,low,r,top-.087,i%5?0x854636:0x783d30,m.side)
    band(r,top-.087,r+.015,top-.012,0xc9c1af,m.side)
    band(r+.015,top-.012,r-.014,top,0xe3decf,m.top)
    band(r-.014,top,r-.27,top,i%4?0xddd9ca:0xcfcab9,m.top)
    band(r-.27,top,r-.31,top-.052,0x99917d,m.top)
    m.tri(rim(i,r-.31,top-.052),[x,top+.088,z],rim(i+1,r-.31,top-.052),0x566a2d,m.top)
  }
  // The four short blue chevron panels face approaching traffic.
  for(const a of [-1.72,.47,1.57,3.22]){
    const at=(u:number,h:number,d=r+.012)=>point(a-u/r,d,top+h)
    m.quad(at(-.461,-.438),at(.461,-.438),at(.461,-.103),at(-.461,-.103),0x225488)
    for(const off of [-.27,0,.27])for(const sign of [-1,1]){
      const y=-.27,u=off-.11,v=u+.11,w=off+.013,t=w+.11
      const q=(k:number,h:number)=>at(k,h,r+.022)
      const a=q(u,y+sign*.143),b=q(v,y+sign*.143),c=q(t,y),d=q(w,y)
      if(sign===1)m.quad(a,b,c,d,0xf5f1dc)
      else m.quad(d,c,b,a,0xf5f1dc)
    }
  }
  for(let j=0;j<5;j++){
    const count=j*7+1
    for(let i=0;i<count;i++){
      const a=(i+j*.33)*Math.PI*2/count
      const h=top-.016+.116*(4-j),[u,,v]=point(a,j*.362,h)
      const leaf=(k:number):Vec=>[u+.324*Math.cos(k*Math.PI/3+a),h-.16,v+.324*Math.sin(k*Math.PI/3+a)]
      const apex:Vec=[u,h+.335+.055*Math.sin(i*3.7+j),v]
      for(let k=0;k<6;k++)m.tri(leaf(k),apex,leaf(k+1),foliage[(i+k+j)%6])
    }
  }
  m.mount(s,attach,site)
}

// Each metre of hedge follows both kerbs. Eight small closing stations
// round each nose. Use the installed, triangular bed for every station.
function divider(s:SurfaceData,attach:Attach,site:Site,a:number,b:number,w:number){
  const m=new Batch('巢湖路 · 分隔带 '+(site.parts.length))
  const rows=[a,a+.04,a+.15,a+.36,a+.6,a+w]
  for(let z=Math.ceil(a+w);z<b-w;z++)if(z>rows.at(-1)!)rows.push(z)
  rows.push(b-w,b-.6,b-.36,b-.15,b-.04,b)
  function section(z:number){
    const d=dividerWidth(z,a,b,w),x=mid(z)
    const pt=(u:number,y:number):Vec=>[x+u,s.height(x+u,z)+y,z]
    return [pt(-d,-.095),pt(-d,.145),pt(-d*.824,.145),pt(0,.163),
      pt(d*.824,.145),pt(d,.145),pt(d,-.095)]
  }
  let p=section(a)
  for(const [i,z] of rows.entries()){
    if(i===0)continue
    const q=section(z)
    for(let j=0;j<6;j++){
      // Left edge -> right edge, ascending Z. Caps face upwards.
      const edge=j===0||j===5
      const col=edge?0x827f73:j===2||j===3?0x4f5e2d:i%5?0xb4ae9b:0xa39d91
      if(i>1||edge)m.tri(p[j],q[j+1],p[j+1],col,edge?m.side:m.top)
      if(i+1<rows.length||edge)m.tri(p[j],q[j],q[j+1],col,edge?m.side:m.top)
    }
    const bush=(i:number,u:number):Vec=>{
      const z=rows[i],d=dividerWidth(z,a,b,w)*.78
      const x=mid(z)+u*d,t=Math.min(1,d/.5)
      return [x,s.height(x,z)+.116+(.242+.055*Math.cos(i*19+u*4)-.092*Math.abs(u))*t,z]
    }
    for(let j=-1;j<=0;j++){
      const u=bush(i-1,j),v=bush(i,j),r=bush(i,j+1),t=bush(i-1,j+1)
      if(i>1)m.tri(u,r,t,foliage[(i+1+j)%6])
      if(i+1<rows.length)m.tri(u,v,r,foliage[(i*3+j+4)%6])
    }
    for(const j of [0,2]){
      const k=j===0?2:4,l=j-1
      const u=bush(i-1,l),v=bush(i,l)
      if(j===0)m.quad(p[k],q[k],v,u,foliage[i%6])
      else m.quad(p[k],u,v,q[k],foliage[(i+2)%6])
    }
    p=q
  }
  // Small broadleaf avenue trees. Their roots are part of this strip,
  // unlike a second application of the generated campus forest.
  const count=Math.max(1,Math.floor((b-a)/8.2))
  for(let i=0;i<count;i++){
    const z=a+(b-a)*(i+.5)/count,x=mid(z),y=s.height(x,z)+.163
    const seed=Math.sin(z*2.9),h=7.74+seed*.79
    site.trees.push({p:[x,y,z],radius:2.92+seed*.28,h,code:0,white:.82})
    const pt=(j:number,t:number):Vec=>[x+Math.cos(j*Math.PI/4)*(.119-t*.033),y-.1+t*h*.68,z+Math.sin(j*Math.PI/4)*(.119-t*.033)]
    for(let j=0;j<8;j++){
      const a=pt(j,0),b=pt(j,1),c=pt(j+1,1),d=pt(j+1,0)
      m.side.push(...a,...b,...c,...a,...c,...d)
    }
  }
  m.mount(s,attach,site)
}

function retirePoles(s:SurfaceData){
  const row=s.pages.get(s.cell(bed.x,bed.z))!.find(q=>q.key==='surface.wall-urban_near.-13.2')!
  const p=s.triangles(row),out:number[]=[]
  for(let i=0;i<p.length;i+=9){
    const x=p[i],z=p[i+2]
    if(Math.hypot(x+390.41,z-70.36)<.14||Math.hypot(x+393.05,z-75.38)<.14)continue
    out.push(...p.subarray(i,i+9))
  }
  if(p.length-out.length!==16*9)throw Error('Check Chaohu lamp contacts')
  pages.set(row,Float32Array.from(out))
}

export function mountChaohu(s:SurfaceData,attach:Attach){
  const g=s.roads
  if(!g||!s.datum||s.layers?.geometryHash!==gateSurvey||!s.west?.court)return
  const site:Site={trees:[],parts:[],rim:0,restored:0}
  retirePoles(s)
  const changes=new Map<number,number>()
  // The corner of the old dining room plate still excluded both lanes
  // near Z=100. The installed forecourt stops before the kerb. Reprice
  // only dry asphalt cells wholly inside the two paved carriageways.
  for(let z=90;z<=110;z++)for(let x=-397;x<=-388;x++){
    const k=g.cell(x,z)
    if(g.cost[k]&63||s.isWet(x,z))continue
    const floor=s.levels(x,z)
    if(floor.length!==1||!floor[0].id.startsWith('surface.ground.'))continue
    changes.set(k,Math.abs(Math.abs(x-mid(z))-3.4)<.69?10:12)
  }
  const close=(x:number,z:number)=>{
    const k=g.cell(x,z)
    g.walk?.cells.delete(k)
    changes.set(k,0)
  }
  roundBed(s,attach,site)
  for(let x=-397;x<=-389;x++)for(let z=68;z<=76;z++){
    const d=Math.hypot(x-bed.x,z-bed.z)
    if(d<bed.r+.76)close(x,z)
    else if(d<4.16)changes.set(g.cell(x,z),d<3.5?29:16)
  }
  for(const [a,b,w] of dividers){
    divider(s,attach,site,a,b,w)
    for(let j=Math.ceil(a);j<=b;j++)for(let i=Math.floor(mid(j)-2);i<=mid(j)+2;i++)
      if(Math.abs(i-mid(j))<dividerWidth(j,a,b,w)+1.08)close(i,j)
  }
  for(const [k,cost] of changes)if(cost&&!(g.cost[k]&63)&&g.z(k)>=90)site.restored++
  approachCosts(g,changes)
  updateCosts(g,changes)
  if(g.walk)g.walk.portals=updateCosts(g,g.walk.cells,true)
  sites.set(s,site)
}
