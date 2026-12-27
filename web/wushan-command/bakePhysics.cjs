// From the Wushan engine checkout: node path/to/bakePhysics.cjs output/physics.bin [path/to/esbuild]
// This extracts actual assembled contact triangles, navigation masks and ground from the same atlas.
const fs=require('node:fs');
const esbuild=require(process.argv[3]||'esbuild');
if(!process.argv[2])throw Error('Specify output physics.bin');
const mod={exports:{}};
const code=esbuild.buildSync({stdin:{contents:"export {compileAtlas} from './src/content/compileAtlas';export {RoadPlanner} from './src/systems/roadPlanner'",resolveDir:process.cwd()},platform:'node',bundle:true,write:false,format:'cjs'});
new Function('module','exports','require',code.outputFiles[0].text)(mod,mod.exports,require);
const {compileAtlas,RoadPlanner}=mod.exports;
const {surface:s,meta}=compileAtlas('content/campus/atlas.json'),g=s.roads,planner=new RoadPlanner(s);
const full=process.argv.includes('--campus'),metaGrid=g.meta;
const bounds=full?[metaGrid.x,metaGrid.z,metaGrid.x+metaGrid.cols-1,metaGrid.z+metaGrid.rows-1]:[-880,-470,-160,180], [x0,z0,x1,z1]=bounds;
const w=x1-x0+1,n=w*(z1-z0+1),index=(x,z)=>x-x0+(z-z0)*w;
const H=new Int16Array(n),cost=new Uint8Array(n),blocked=new Uint8Array(n),clearance=new Uint8Array(n),foot=new Uint8Array(n);
const inside=(x,z)=>x>=x0&&x<=x1&&z>=z0&&z<=z1;
const plots=JSON.parse(fs.readFileSync('content/campus/plots.json'));
const triangles=[];
function add(ax,ay,az,bx,by,bz,cx,cy,cz){
 if(Math.min(ax,bx,cx)>x1||Math.max(ax,bx,cx)<x0||Math.min(az,bz,cz)>z1||Math.max(az,bz,cz)<z0)return;
 triangles.push(ax,ay,az,bx,by,bz,cx,cy,cz);
}
for(let p of plots)for(let poly of p.shape){
 const points=poly.flat(),zs=points.map(p=>p[1]),xs=points.map(p=>p[0]);
 if(Math.min(...xs)>x1||Math.max(...xs)<x0||Math.min(...zs)>z1||Math.max(...zs)<z0)continue;
 for(let z=Math.max(z0,Math.ceil(Math.min(...zs)));z<=Math.min(z1,Math.max(...zs));z++){
  const cuts=[];
  for(const a of poly)for(let i=0;i<a.length;i++){
   let [x,zA]=a[i],[xB,zB]=a[(i+1)%a.length];
   if((zA>z)!==(zB>z))cuts.push(x+(xB-x)*(z-zA)/(zB-zA));
  }
  cuts.sort((a,b)=>a-b);
  for(let i=0;i+1<cuts.length;i+=2)for(let x=Math.max(x0,Math.ceil(cuts[i]));x<=Math.min(x1,cuts[i+1]);x++)blocked[index(x,z)]=1;
 }
 // Treat the closed ground-floor envelope as opaque, including glazing and unmodelled doorways.
 for(let ring of poly)for(let i=0;i<ring.length;i++){
  const [x,z]=ring[i],[u,v]=ring[(i+1)%ring.length];
  const y=s.height(x,z),b=s.height(u,v);
  add(x,y-1,z,u,b-1,v,u,b+3.6,v);add(x,y-1,z,u,b+3.6,v,x,y+3.6,z);
 }
}
const seen=new Set();
function mesh(a){for(let i=0;i<a.length;i+=9)add(a[i],a[i+1],a[i+2],a[i+3],a[i+4],a[i+5],a[i+6],a[i+7],a[i+8])}
for(let i=x0;i<=x1+32;i+=32)for(let j=z0;j<=z1+32;j+=32)for(let row of s.pages.get(s.cell(i,j))??[]){
 if(seen.has(row))continue;seen.add(row);mesh(s.triangles(row));
}
if(s.cover)mesh(s.cover.faces);
for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
 const k=g.cell(x,z),p=index(x,z),c=g.cost[k];
 H[p]=Math.round(planner.surfaceAt(x,z)*100);
 if(blocked[p]||!planner.allowed(k,{walkClearance:true})||s.isWet(x,z))continue;
 cost[p]=(c&63)|((c&128||planner.flags[k]&16)?128:0);
}
for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
 const p=index(x,z),k=g.cell(x,z);
 if(planner.flags[k]&(32|64))cost[p]=0;
 if(!cost[p])continue;
 for(let i of [-1,1,-w,w]){
  if(!cost[p+i]||full&&(i===1&&x===x1||i===-1&&x===x0))continue;
  let rise=Math.abs(H[p]-H[p+i]);
  if(rise>74)cost[p]=0;
  else if(rise>34)cost[p]|=128;
 }
}
// Distance to the nearest inaccessible grid square, in centimetres, up to 2.55 m.
for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
 let p=index(x,z);if(!cost[p])continue;
 let cr=6.51,fr=6.51;
 for(let b=-3;b<=3;b++)for(let a=-3;a<=3;a++){
  let q=inside(x+a,z+b)?cost[p+a+b*w]:0;
  if(q&&!(q&128))continue;
  let r=Math.max(0,Math.abs(a)-.5)**2+Math.max(0,Math.abs(b)-.5)**2;
  if(r<cr)cr=r;if(!q&&r<fr)fr=r;
 }
 clearance[p]=Math.floor(Math.sqrt(cr)*100);foot[p]=Math.floor(Math.sqrt(fr)*100);
}
// Coordinates relative to the centre of the level, 2 cm horizontal / 1 cm vertical.
const packed=new Int16Array(triangles.length),tiles=new Uint8Array(full?triangles.length/9:0);
for(let i=0;i<triangles.length;i+=9){
 const tile=axis=>Math.round((Math.max(triangles[i+axis],triangles[i+axis+3],triangles[i+axis+6])+Math.min(triangles[i+axis],triangles[i+axis+3],triangles[i+axis+6]))/2048);
 const x=tile(0),z=tile(2);
 if(full)tiles[i/9]=(x+8)+16*(z+8);
 const ox=full?x*1024:(x0+x1)*.5,oz=full?z*1024:(z0+z1)*.5;
 for(let k=0;k<9;k++){
  const v=Math.round(k%3===1?triangles[i+k]*100:(triangles[i+k]-(k%3===0?ox:oz))*50);
  if(!Number.isSafeInteger(v)||v>32767||v< -32768)throw Error('contact coordinate overflow at '+(i+k));
  packed[i+k]=v
 }
}
const header=new Int32Array([0x57535048,full?2:1,...bounds,n,packed.length/9]);
const result=Buffer.concat([header,H,cost,clearance,foot,packed,tiles].map(a=>Buffer.from(a.buffer)));
if(full)console.log('Surveyed road checks',require('./roadClearance.cjs').refine(result,g.meta.roads,(x,z)=>s.isWet(x,z)));
fs.writeFileSync(process.argv[2],result,{flag:'wx'});
console.log({geometry:meta.geometry.sha256,bounds,triangles:packed.length/9,bytes:result.length,walk:foot.filter(x=>x>=40).length,tank:result.subarray(32+3*n,32+4*n).filter(x=>x>=165).length});

