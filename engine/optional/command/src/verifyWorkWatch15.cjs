// SPDX-License-Identifier: MIT
// A stalled escort can watch beside the works. Active assignments, manual
// orders and a moving unit keep their previous destinations.
const assert=require('node:assert/strict');
const {serialize,deserialize}=require('node:v8');
const {workWatch,restPlace}=require('./spacing.js');
const {cell}=require('./shelter.js');
function run(t){
 const sign=t?1:-1,b={id:7,x:0,z:0,dx:2,dz:2,built:false};
 const u={i:1,t,x:0,z:6*sign,mode:'hold',path:[],engage:-1,jobSite:7,heading:0};
 const m={team:t,id:18,j:2,x:0,z:3.05*sign,tx:3,tz:3.05*sign,lateral:0,behind:1,stuck:3};
 const ok=(a={},p={},v={},assigned=false)=>!!workWatch({...u,...a},{...m,...p},{...b,...v},assigned);
 assert.ok(ok());assert.ok(!ok({}, {},{},true));assert.ok(ok({}, {threat:true},{},true));
 for(const x of [{pending:1},{manualOrder:true},{engage:0},{jobSite:8},{path:[[4,2]]},{mode:'push'},{safe:true},{infil:true}])assert.ok(!ok(x));
 for(const x of [{role:1},{work:true},{help:true},{runner:true},{cover:{}},{aiming:true},{avoid:{}},{rejoining:true},{stuck:2.35},{tx:.7}])assert.ok(!ok({},x));
 assert.ok(!ok({}, {},{built:true}));assert.ok(!ok({},{work:true,threat:true},{},true));
 assert.ok(ok({},{stuck:0,post:{workSite:7}}));assert.ok(!ok({},{stuck:0,post:{workSite:8}}));
 const P={segment:(x,z,X,Z,r)=>r===.32&&sign*Z>=2.84&&Math.abs(X)<4,clear:()=>true};
 const ctx=()=>({claims:[new Map(),new Map()],bins:new Map([[cell(m.x,m.z),m]])});
 const before=JSON.stringify([u,m,b]);
 const p=restPlace(P,u,m,100,ctx(),null,b);assert.ok(p);
 assert.equal(JSON.stringify([u,m,b]),before);
 assert.ok(Math.hypot(p.x-m.x,p.z-m.z)<=4.25);
 assert.ok(Math.hypot(p.x-u.x,p.z-u.z)<=16.5);
 assert.ok(sign*p.z>=b.dz+.84+.35&&sign*m.z>=b.dz+.84);
 assert.ok(P.segment(m.x,m.z,p.x,p.z,.32)&&P.segment(u.x,u.z,p.x,p.z,.32));
 const [v,k,b1]=deserialize(serialize([u,m,b]));
 assert.deepEqual(restPlace(P,v,k,100,{claims:[new Map(),new Map()],bins:new Map([[cell(k.x,k.z),k]])},null,b1),p);
 assert.equal(restPlace({segment:()=>false},u,m,100,ctx(),null,b),null)
}
run(0);run(1);
console.log('PASS work detail, nearby post on each side, active tasks and manual orders, sealed route and save');
