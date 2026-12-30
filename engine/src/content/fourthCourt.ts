// SPDX-License-Identifier: GPL-3.0-only
// Teaching 4. Survey positions in metres, in the atlas X east, Z south frame.
// See docs/fourth-court.md. Run only on the fully assembled 74.3 courtyard.
// Imported author coordinates, material ordinals and Y courses remain signed.
import type {SurfaceData,ContactPage} from './surface'
import type {Entity,Vec,WorldDef} from './schema'
import type {XZ} from './roads'
import {updateCosts} from './roadCrossing'
import {mountFourthFurniture,fourthLamps,fourthTrees} from './fourthFixtures'
import {courtShoulder} from './teachingCourt'

const geometry='e74b7c7ef72a54c369af5f9863853078583037fc7ad347261bf22000b94cd5f2'
const unit=(f:number)=>Math.max(0,Math.min(1,f))
const lerp=(a:number,b:number,t:number)=>a+(b-a)*unit(t)
const inside=(x:number,z:number)=>x>680&&x<814&&z>546&&z<672
export const fourthBounds=(x:number,z:number,u:number,v:number)=>u>=680&&x<=814&&v>=546&&z<=672

// Relocate the three connected galleries in order. Keep the clock tower,
// occupied lab rooms and the east road immobile. The hall roof is an ellipse,
// not a control line for an isolated stair. The landings must clear its plinth.
// The two better-observed inside toes set the direction of BOTH stair banks.
// Front and rear of the curved teaching wing. Move the inner edge to
// clear the south flight. Carry the outer wall and service lane together.
function rear(x:number){
  return x<699?lerp(606.05,609.70,(x-667)/32):
    x<731.58?lerp(609.70,619.8,(x-699)/32.58):
    x<762.76?lerp(619.8,632.12,(x-731.58)/31.18):lerp(632.12,645,(x-762.76)/25.6)
}
function front(x:number){
  return x<700?lerp(588.9,592,(x-675)/25):
    x<732?lerp(592,600,(x-700)/32):
    x<762?lerp(600,612,(x-732)/30):lerp(612,627,(x-762)/28)
}
function apronRise(z:number){
  return z<550.16?2.87*unit((z-547)/3.16):
    z<572.28?lerp(2.87,4.90,(z-550.16)/22.12):
    z<603.88?lerp(4.90,5.42,(z-572.28)/31.60):lerp(5.42,5.70,(z-603.88)/19.12)
}
function shift(x:number,z:number){
  const skew=.53*(z+apronRise(z)-577.18)/32.12
  const toe=15.05+skew,head=13.68+skew
  const main=x<=714?lerp(0,3.64,(x-680)/34):
    x<=749?lerp(3.64,6.09,(x-714)/35):
    x<=792.30?lerp(6.09,9.93+skew,(x-749)/43.30):
    x<=798.06?lerp(9.93+skew,head,(x-792.30)/5.76):
    x<=808?head+(toe-head)*(x-798.06)/8.52:
    lerp(toe+(toe-head)*1.42/8.52,0,(x-808)/6)
  if(z>=588)return main*unit((rear(x)-z)/(rear(x)-front(x)))
  // The lab ramp ends at X 780.15. Stretch the north masonry header
  // towards its fixed return, never across the stair nosing or the ramp.
  const cap=Math.max(0,Math.min(main,(x-780.15)*.79,(806.43-x)*1.8))
  if(z<=547)return cap*unit(z-546)
  return lerp(cap,main,(z-547)/3.16)
}
function along(x:number,z:number){
  const factor=unit((x-680)/22)*unit((814-x)/21)
  const end=rear(x),start=front(x+Math.min(12,3+unit((x-700)/80)*9))
  // The visible white roof stays about 15–18 m wide in the east run.
  // Preserving the old back edge would pinch this to 10.5 m at X 780.
  // Keep the upper landing fixed, carry the rear curb through the bend
  // and return to the unmodified road before the Taishan junction.
  const span=x<730?lerp(0,2,(x-695)/35):x<762?lerp(2,4.4,(x-730)/32):
    x<780?lerp(4.4,6.3,(x-762)/18):lerp(6.3,0,(x-780)/28)
  const a=x<730?lerp(590,603,(x-695)/35):x<762?lerp(603,615,(x-730)/32):
    x<780?lerp(615,623.25,(x-762)/18):lerp(623.25,631,(x-780)/25)
  const rearShift=span*unit((z-a)/(end-a))*unit((672-z)/(672-end-8))
  return rearShift+factor*apronRise(z)*unit((end-z)/(end-start))
}
export function fourthPlan(x:number,z:number):XZ{
  if(!inside(x,z))return [x,z]
  const u=x-shift(x,z)
  return [u,z+along(u,z)]
}
export function fourthPoint([x,y,z]:Vec):Vec{
  const [u,v]=fourthPlan(x,z)
  return [u,y,v]
}
type Faces=Float32Array
const mounted=new WeakMap<SurfaceData,Map<ContactPage,Faces>>()
export const hasFourth=(s:SurfaceData)=>mounted.has(s)
export const fourthFaces=(s:SurfaceData,row:ContactPage)=>mounted.get(s)?.get(row)
function relocate(v:Faces){
  let changed=false
  for(let j=0;j<v.length;j+=3){
    if(!inside(v[j],v[j+2]))continue
    const [x,z]=fourthPlan(v[j],v[j+2])
    v[j]=x;v[j+2]=z;changed=true
  }
  return changed
}

// The original two-metre bed has metric triangles after remounting. Its
// vertex Y, omitted-cell bits and indices are unchanged. Index *these same*
// triangles by occupied cells for height queries instead of sampling a
// second, rectangular approximation of the new planted slope.
type BedVertex=[number,number,number,number,number]
type Face=[BedVertex,BedVertex,BedVertex]
const beds=new WeakMap<SurfaceData,Map<number,Face[]>>()
const key=(x:number,z:number)=>Math.floor(x*.5)*65536+Math.floor(z*.5)
function indexBed(s:SurfaceData){
  const data=new Map<number,Face[]>()
  const h=s.shape
  const node=(x:number,z:number):BedVertex=>{
    const [u,v]=fourthPlan(x,z)
    return [Math.fround(u),Math.fround(v),(z-h.z)*.5*s.cols+(x-h.x)*.5,x,z]
  }
  const add=(a:BedVertex,b:BedVertex,c:BedVertex)=>{
    const minX=Math.min(a[0],b[0],c[0]),maxX=Math.max(a[0],b[0],c[0])
    const minZ=Math.min(a[1],b[1],c[1]),maxZ=Math.max(a[1],b[1],c[1])
    const det=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
    if(det<=.001)throw Error('Folded teaching bed '+[a[3],a[4],det])
    const tri:Face=[a,b,c]
    for(let x=Math.floor(minX*.5);x<=maxX*.5;x++)for(let z=Math.floor(minZ*.5);z<=maxZ*.5;z++){
      const k=x*65536+z
      let list=data.get(k)
      if(!list)data.set(k,list=[])
      list.push(tri)
    }
  }
  for(let z=546;z<672;z+=2)for(let x=680;x<814;x+=2){
    if(s.omitted((z-h.z)*.5*(s.cols-1)+(x-h.x)*.5))throw Error('Unexpected teaching underpass')
    const a=node(x,z),b=node(x+2,z),c=node(x,z+2),d=node(x+2,z+2)
    add(a,b,c);add(d,c,b)
  }
  beds.set(s,data)
}
export function fourthBed(s:SurfaceData,x:number,z:number,g:Int16Array,without?:ReadonlyMap<number,number>){
  if(!inside(x,z))return
  const index=beds.get(s)
  if(!index)return
  for(const [a,b,c] of index.get(key(x,z))??[]){
    const u=b[0]-a[0],v=b[1]-a[1],w=c[0]-a[0],q=c[1]-a[1],det=u*q-v*w
    const h=((x-a[0])*q-(z-a[1])*w)/det,l=((z-a[1])*u-(x-a[0])*v)/det
    if(h< -1e-7||l< -1e-7||h+l>1.0000001)continue
    const p=g[a[2]]-(without?.get(a[2])??0),r=g[b[2]]-(without?.get(b[2])??0),t=g[c[2]]-(without?.get(c[2])??0)
    return (p+h*(r-p)+l*(t-p))*.01
  }
}
export function fourthTerrain(s:SurfaceData,tx:number,tz:number,vertices:Faces){
  if(tx>=21&&tx<=25&&tz>=17&&tz<=20&&mounted.has(s))relocate(vertices)
}
export function fourthPointInSource(x:number,z:number):XZ{
  if(!inside(x,z))return [x,z]
  // Along is a function of installed X. Invert it before solving the
  // westward offset, whose control lines are keyed by original Z.
  let a=546,b=672
  for(let i=0;i<22;i++){
    const t=(a+b)*.5
    if(t+along(x,t)<z)a=t
    else b=t
  }
  const v=(a+b)*.5
  a=680;b=814
  for(let i=0;i<22;i++){
    const t=(a+b)*.5
    if(t-shift(t,v)<x)a=t
    else b=t
  }
  return [(a+b)*.5,v]
}
const kind='surface.relief-steps-205381523.'
function navigation(s:SurfaceData){
  const g=s.roads!
  const changes=new Map<number,number>()
  for(let z=547;z<672;z++)for(let x=681;x<814;x++){
    const [u,v]=fourthPointInSource(x,z)
    const before=g.cell(u,v),k=g.cell(x,z)
    if(g.cost[k]!==g.cost[before])changes.set(k,g.cost[before])
  }
  const walk=g.walk
  if(walk){
    const stairs=walk.stairs??=new Map<number,Vec>()
    // Use one-metre planning cells and the ACTUAL top of each flight.
    // The lower landing below the steps is neither a car park shortcut
    // nor a drivable continuation of the laboratory path.
    for(let z=554;z<=627;z++){
      if(z>575&&z<611)continue
      for(let x=783;x<814;x++){
        const deck=s.levels(x,z).find(l=>l.id.startsWith(kind))
        if(!deck)continue
        const k=g.cell(x,z)
        changes.set(k,128)
        walk.cells.set(k,17)
        stairs.set(k,[x,deck.y,z])
      }
    }
    const rearLane=g.meta.roads.find(r=>r[0]==='884012649.0')
    if(rearLane)rearLane[4]=rearLane[4].flatMap(([x,z],i,path)=>{
      const out=[fourthPlan(x,z)]
      if(i+1===path.length)return out
      const [u,v]=path[i+1]
      for(const a of [695,730,762,780,808])if(x<a&&a<u)
        out.push(fourthPlan(a,z+(v-z)*(a-x)/(u-x)))
      return out
    })
    const way=g.meta.roads.find(r=>r[0]==='957193786.0')
    if(way&&way[4].length===2){
      const [a,b]=way[4]
      way[4]=[a,...[814,806.58,798.06,784,750,714,680].map(x=>
        fourthPlan(x,a[1]+(a[0]-x)/(a[0]-b[0])*(b[1]-a[1]))),b]
    }
  }
  for(const [x,z] of [...fourthLamps,...fourthTrees.map(r=>[r[3],r[4]])]){
    for(let u=Math.floor(x);u<=Math.ceil(x);u++)for(let v=Math.floor(z);v<=Math.ceil(z);v++){
      if(Math.hypot(x-u,z-v)>.86)continue
      const k=g.cell(u,v)
      changes.set(k,0)
      walk?.cells.delete(k)
      walk?.stairs?.delete(k)
    }
  }
  updateCosts(g,changes)
  if(walk)walk.portals=updateCosts(g,walk.cells,true)
}

// The last 74.3 road strip was a single quad across X 814. Its northern
// neighbour has a shared corner there. Split both triangles on that line
// before fitting the apron so the original T junction stays watertight.
export function fourthApron(key:string,v:Float32Array){
  // Two neighbouring upper landing panels meet along X 793.32. The
  // southeast return changes direction at Z 622.84. Give the long
  // side both intermediate knots so it cannot overlap the short one.
  if(key===kind+'24.19'){
    const a=15*9,b=18*9
    if(v.length!==52*9||Math.abs(v[a]-793.32)>.001||Math.abs(v[a+5]-616.23)>.001||
        Math.abs(v[b+2]-622.84)>.001)throw Error('Changed south landing contact')
    const out=new Float32Array(v.length+18)
    out.set(v)
    const p=(i:number)=>v.slice(i,i+3)
    out.set([...p(a),...p(b),...p(a+6),...p(a+3),...p(b+3),...p(b+6)],v.length)
    out.set(p(b),a)
    out.set(p(a+3),b+6)
    return out
  }
  if(key!==kind+'25.19')return v
  const offset=78*9
  if(v.length!==90*9||Math.abs(v[offset]-806.76)>.001||Math.abs(v[offset+5]-608)>.001)
    throw Error('Changed teaching apron contact')
  const out=new Float32Array(v.length+18)
  out.set(v)
  out.set([806.76,-.84,622.84,814,-.84,608,806.76,-.84,608,
    814,-.84,622.84,814,-.84,608,806.76,-.84,622.84],offset)
  out.set([814,-.84,622.84,821.48,-.84,608,814,-.84,608,
    821.48,-.84,622.84,821.48,-.84,608,814,-.84,622.84],v.length)
  return out
}
export function mountFourth(s:SurfaceData){
  if(!s.datum||!s.roads||s.layers?.geometryHash!==geometry||!courtShoulder(s))return
  const pages=new Map<ContactPage,Faces>(),source=new Set<ContactPage>()
  for(let x=21;x<=25;x++)for(let z=17;z<=20;z++)
    for(const row of s.pages.get(x*65536+z)??[])source.add(row)
  let stairs=0
  for(const row of source){
    const v=fourthApron(row.key,s.triangles(row).slice())
    if(!relocate(v))continue
    if(row.key.startsWith(kind))stairs+=row.length
    pages.set(row,v)
    // Keep signed IDs. Register a moved shape in EVERY touched 32 m tile.
    let x=Infinity,z=Infinity,u=-Infinity,w=-Infinity
    for(let j=0;j<v.length;j+=3){
      x=Math.min(x,v[j]);z=Math.min(z,v[j+2]);u=Math.max(u,v[j]);w=Math.max(w,v[j+2])
    }
    for(let i=Math.floor(x/32);i<=Math.floor(u/32);i++)for(let j=Math.floor(z/32);j<=Math.floor(w/32);j++){
      const k=i*65536+j,rows=s.pages.get(k)??[]
      if(!rows.includes(row))s.pages.set(k,[...rows,row])
    }
  }
  if(stairs!==424)throw Error('Stale east court archive '+stairs)
  mounted.set(s,pages)
  indexBed(s)
  for(let j=0;j<s.trees.length;j+=6){
    const a=s.trees,x=a[j],z=a[j+2]
    if(!inside(x,z))continue
    const [u,v]=fourthPlan(x,z)
    const from=s.cell(x,z),to=s.cell(u,v)
    if(from!==to){
      s.forest.set(from,s.forest.get(from)!.filter(i=>i!==j))
      s.forest.set(to,[...s.forest.get(to)??[],j])
    }
    a[j]=u;a[j+2]=v
  }
  mountFourthFurniture(s,pages)
  s.cover?.remount(fourthPlan,inside)
  navigation(s)
}

const worlds=new WeakSet<WorldDef>()
export const fourthWorldActive=(def:WorldDef)=>worlds.has(def)
export function fourthWorld(def:WorldDef,s?:SurfaceData){
  if(!s||!hasFourth(s)||worlds.has(def))return def
  const entities=def.entities.map((e):Entity=>{
    const [x,,z]=e.p
    if(!inside(x,z))return e
    if(e.id==='campus.plot.205495146'&&e.plot){
      const shape=e.plot.shape.map(poly=>poly.map(r=>r.map(([a,b])=>fourthPlan(a,b))))
      return {...e,p:fourthPoint(e.p),plot:{...e.plot,shape}}
    }
    // The neighbouring laboratory has a separate rigid, interactive
    // interior. Leave its landing, platform, doors and controls untouched.
    if(e.id==='east.south'&&e.anchor){
      // The travel point lies on grass. Its authored 2.044 was seated
      // by an exact XZ override at the old location. Use the relocated
      // terrain triangle rather than carrying that raw height forward.
      const [u,v]=fourthPlan(x,z)
      return {...e,p:[u,s.height(u,v),v]}
    }
    if(e.id.startsWith('street.east.'))return {...e,p:fourthPoint(e.p)}
    if(!e.ride||!e.id.startsWith('fleet.'))return e
    // The north stair must open onto clear paving. Park the five bikes
    // on the low court beside the planted bank (visible as rows from above).
    // This is a usable rack layout, not a claim about individual vehicles.
    if(/^fleet\.stock\.08[4-8]$/.test(e.id)){
      const u=x+12,v=z+22,a=e.ride.access
      const p:Vec=[u,-.84+e.ride.offset[1],v]
      const move=([X,,Z]:Vec):Vec=>[X+12,-.84,Z+22]
      const access=a?{...a,entry:move(a.entry),stand:move(a.stand),trail:a.trail?.map(move)}:undefined
      return {...e,p,ride:{...e.ride,parkPitch:0,access}}
    }
    const p=fourthPoint(e.p),a=e.ride.access
    if(!a)return {...e,p}
    const move=([u,y,v]:Vec):Vec=>[u+p[0]-x,y,v+p[2]-z]
    const access={...a,entry:move(a.entry),stand:move(a.stand),trail:a.trail?.map(move)}
    return {...e,p,ride:{...e.ride,access}}
  })
  const out={...def,entities}
  worlds.add(out)
  return out
}

type Buffer=Float32Array|Int16Array
// Apply after alignment and subdivision. WSP local offsets can exceed
// Int16 when the apron crosses a tile. Keep float offsets in those chunks.
export function fourthVisual(s:SurfaceData,part:number[],p:Buffer):Buffer{
  if(!mounted.has(s))return p
  const [,ox,oy,oz,q]=part
  let out=p
  for(let i=0;i<p.length;i+=3){
    const x=ox+p[i]*q,z=oz+p[i+2]*q
    if(!inside(x,z))continue
    // The occupied lab is a separately assembled object. Only its
    // underlying terrace comes from this WSP.
    if(z<550.06&&x<780.15&&oy+p[i+1]*q>2.031)continue
    const [u,v]=fourthPlan(x,z)
    if(out===p)out=new Float32Array(p)
    out[i]=(u-ox)/q
    out[i+2]=(v-oz)/q
  }
  // Four isolated flat, crossed head plates in the original foreground
  // had no posts. Remove only those 16 facets now that the surveyed
  // positions have actual columns. Keep draw ranges and all face IDs.
  if(out!==p&&Math.abs(ox-810)<38&&Math.abs(oz-582)<68)for(let i=0;i<p.length;i+=9){
    const x=ox+p[i]*q,z=oz+p[i+2]*q
    if(x<809.68||x>810.52||Math.abs(oy+p[i+1]*q-3.6245)>.0006)continue
    if(![555.8,580.82,594.54,608.94].some(v=>Math.abs(z-v)<.35))continue
    if(Math.abs(oy+p[i+4]*q-3.6245)>.0006||Math.abs(oy+p[i+7]*q-3.6245)>.0006)continue
    out.copyWithin(i+3,i,i+3);out.copyWithin(i+6,i,i+3)
  }
  return out
}
