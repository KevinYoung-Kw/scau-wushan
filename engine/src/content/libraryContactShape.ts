// SPDX-License-Identifier: MIT
import type {Vec} from './schema'
import type {ContactPage,ContactRow,SurfaceData} from './surface'

const angle=11.73*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle)
export const libraryPoint=(x:number,d:number,y:number):Vec=>
  [-496+c*(x-9.92)+s*d,y,-19-s*(x-9.92)+c*d]

type Tile={page:ContactPage;bounds:ContactRow;points:number[]}
type Solid=[number,number,number,number,number,number]
const faces=new WeakMap<ContactPage,Float32Array>()
const solids=new WeakMap<SurfaceData,Solid[]>()
export const libraryFaces=(row:ContactPage)=>faces.get(row)

// A capsule centred inside a large closed mesh may miss all six faces.
export function librarySolid(surface:SurfaceData,[x,y,z]:Vec){
  const boxes=solids.get(surface)
  if(!boxes)return false
  const u=9.92+c*(x+496)-s*(z+19),d=s*(x+496)+c*(z+19)
  return boxes.some(([x0,x1,d0,d1,low,high])=>
    u>=x0&&u<=x1&&d>=d0&&d<=d1&&low<y+1.05&&high>y+.01)
}

export class LibraryContacts{
  private tiles=new Map<string,Tile>()
  private boxes:Solid[]=[]
  constructor(private tile:number){}

  private quad(a:Vec,b:Vec,c:Vec,d:Vec,support=false){
    const x=Math.min(a[0],b[0],c[0],d[0]),z=Math.min(a[2],b[2],c[2],d[2])
    const u=Math.floor(x/this.tile),v=Math.floor(z/this.tile)
    const kind=support?'library-slab':'library-wall',key='surface.'+kind+'.'+u+'.'+v
    let tile=this.tiles.get(key)
    if(!tile){
      const page={key,kind,x:u*this.tile,z:v*this.tile,offset:0,length:0,support}
      tile={page,bounds:[u,v,kind,0,x,z,x,z],points:[]}
      this.tiles.set(key,tile)
    }
    const {points,page,bounds}=tile
    points.push(...a,...b,...c,...a,...c,...d)
    page.length+=2
    bounds[3]=page.length
    bounds[4]=Math.min(bounds[4],x)
    bounds[5]=Math.min(bounds[5],z)
    bounds[6]=Math.max(bounds[6],a[0],b[0],c[0],d[0])
    bounds[7]=Math.max(bounds[7],a[2],b[2],c[2],d[2])
  }

  floor(x0:number,x1:number,d0:number,d1:number,y:number){
    this.quad(libraryPoint(x0,d0,y),libraryPoint(x0,d1,y),libraryPoint(x1,d1,y),libraryPoint(x1,d0,y),true)
  }

  worldWall(x0:number,z0:number,x1:number,z1:number,low:number,high:number){
    this.quad([x0,low,z0],[x1,low,z1],[x1,high,z1],[x0,high,z0])
  }

  wall(x0:number,d0:number,x1:number,d1:number,low:number,high:number){
    this.quad(libraryPoint(x0,d0,low),libraryPoint(x1,d1,low),libraryPoint(x1,d1,high),libraryPoint(x0,d0,high))
  }

  rail(u:number,d0:number,d1:number,y0:number,y1:number,r:number){
    const end=(d:number,y:number)=>[
      libraryPoint(u-r,d,y-r),libraryPoint(u-r,d,y+r),
      libraryPoint(u+r,d,y+r),libraryPoint(u+r,d,y-r)
    ] as const
    const low=end(d0,y0),high=end(d1,y1)
    this.quad(...low)
    this.quad(high[3],high[2],high[1],high[0])
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      this.quad(low[i],high[i],high[j],low[j])
    }
  }

  // Keep the tops of obstacles out of the walkable level index.
  box(x0:number,x1:number,d0:number,d1:number,low:number,high:number){
    const row=(y:number)=>[libraryPoint(x0,d0,y),libraryPoint(x0,d1,y),libraryPoint(x1,d1,y),libraryPoint(x1,d0,y)] as const
    const base=row(low),top=row(high)
    this.boxes.push([x0,x1,d0,d1,low,high])
    this.quad(base[3],base[2],base[1],base[0])
    this.quad(...top)
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      this.quad(base[i],base[j],top[j],top[i])
    }
  }

  mount(s:SurfaceData,attach:(bounds:ContactRow,page:ContactPage)=>void){
    if(this.boxes.length)solids.set(s,this.boxes)
    for(const {bounds,page,points} of this.tiles.values()){
      faces.set(page,new Float32Array(points))
      attach(bounds,page)
    }
  }
}
