// SPDX-License-Identifier: MIT
// Compare the ordered index with exhaustive face tests. This fixture uses
// flat land and rays above it, isolating the acceleration structure.
const assert=require('node:assert/strict');
const {rayField16}=require('./rayField16.js');
const {intersectFace}=require('./rayTriangle.js');

const field=faces=>rayField16({x0:-20,x1:20,z0:-20,z1:20,w:41,h:41,faces},()=>0);
const empty=field(new Float32Array());
assert.equal(empty.hit(0,1,0,0,2,0),null);
assert.equal(empty.hit(-26,2,0,-22,3,0),null);
assert.equal(empty.hit(0,3,0,NaN,1,0),null);
assert.deepEqual(empty.hit(0,1,0,0,-1,0),{x:0,y:0,z:0,nx:0,ny:1,nz:0,solid:false});

// Group boundaries, vertical and horizontal casts, equal-distance faces,
// a partial final group and geometry extending across several cells.
const v=[];
for(let j=0;j<49;j++){
 const x=j<16?-12:12;
 v.push(x,20+j,-15,x,21+j,-15,x,20+j,15);
}
v.push(0,0,-10,0,10,-10,0,0,10);
v.push(-2,0,-10,2,10,-10,-2,0,10);
v.push(3,0,-10,3,10,-10,3,0,10);
v.push(-7,12,-7,-7,12,7,7,12,-7);
const f=field(Float32Array.from(v));
const seam=f.hit(-5,5,-5,5,5,-5);
// Two faces meet the ray at x=0. Input order chooses the normal.
assert.equal(seam.x,0);assert.equal(seam.nx,-1);assert(seam.ny===0);
assert.equal(f.hit(5,5,-5,-5,5,-5).x,3);
assert.equal(f.hit(-5,5,-5,5,5,-5,[{x:0,y:5,z:-5,r:1,hp:0}]).x,3);
assert.deepEqual(f.hit(-5,5,-5,5,5,-5),seam);
assert.equal(f.hit(-5,5,-5,5,5,-5,[{x:0,y:5,z:-5,r:1,hp:2}]).x,0);
assert.equal(f.hit(-1,17,-2,-1,5,-2).y,12);
assert(Math.abs(f.hit(-1,5,-2,-1,17,-2).ny+1)<1e-12);
assert(Math.abs(f.hit(-5,2,-10.000005,5,2,-10.000005).x+1.2)<1e-12);
assert.equal(f.hit(-5,2,-10.02,5,2,-10.02),null);
assert.equal(f.hit(-21,5,-5,5,5,-5).x,0);
assert.equal(f.hit(1,1,1,1,1,1),null);

let seed=6247;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const xy=()=>random()*34-17,y=()=>random()*22+.1;
const triangles=new Float32Array(173*9);
for(let i=0;i<triangles.length;i+=3)triangles.set([xy(),y(),xy()],i);
const sweep=field(triangles);
let positives=0;
for(let j=0;j<3072;j++){
 const a=xy(),b=y(),c=xy(),X=j%7?xy():a,Y=j%5?y():b,Z=j%11?xy():c;
 const x=X-a,h=Y-b,z=Z-c;
 const compare=damage=>{
  let t=Infinity;
  for(let i=0;i<triangles.length;i+=9)t=intersectFace(triangles,i,a,b,c,x,h,z,0,1,t,damage);
  const p=sweep.hit(a,b,c,X,Y,Z,damage);
  if(!Number.isFinite(t))assert.equal(p,null);
  else{
   assert(p?.solid);positives++;
   assert.equal(p.x,a+x*t);assert.equal(p.y,b+h*t);assert.equal(p.z,c+z*t);
  }
  return p;
 };
 const p=compare();
 if(p&&j%3===0)compare([{...p,r:3,hp:0}]);
}
assert(positives>2000);
