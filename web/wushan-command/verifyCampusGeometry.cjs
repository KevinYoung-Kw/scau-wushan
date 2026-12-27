// node source/verifyCampusGeometry.cjs from an unpacked R5 build, Node.js 24
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {binary}=require('../engine/base.cjs');
const {physics}=require('./physical.js');
const {equipment}=require('./sim.js');
const {layout}=require('./campusLayout.js');
const bytes=require('./campusCodec.js').unpackCampus(binary('campus.dat'));
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),'f3b748528cd084e8e31eea651049998e54d9439457b5e55a86d2f662576de7a6');
const P=physics(bytes,binary('path.bin'));
const {faces,nt,n}=require('./contactData.js').unpackContact(bytes);
let checked=0,least=Infinity,paths=0,legs=0;
for(let i=0;i<faces.length;i+=3){
 const top=faces[i+1];if(top<=68)continue;
 least=Math.min(least,78.68+P.airRise(faces[i],faces[i+2])-top);checked++
}
assert(least>10);
for(const team of layout.spawns)for(const start of team)for(const [x,z] of layout.points)for(const {r} of equipment){
 const path=P.route(...start,x,z,r);
 assert(path?.length>0,'missing ground route');
 let p=start;
 for(const q of path){
  assert(P.segment(...p,...q,r),'ground segment failed clearance');
  legs++;p=q
 }
 assert(Math.hypot(x-p[0],z-p[1])<=1.1);
 paths++
}
assert.equal(paths,1728);
console.log('PASS',JSON.stringify({n,nt,checked,least,paths,legs}));