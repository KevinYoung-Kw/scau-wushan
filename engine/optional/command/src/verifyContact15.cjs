// SPDX-License-Identifier: MIT
const assert=require('node:assert/strict');
const {passContact}=require('./contact.js');
const {turnBend}=require('./actorRoute.js');
const {alertAt,warningFor,evade}=require('./impact15.js');

const now=20;
const s={battle:true,time:now,tasks:[{duty:'入点'}],rules:{pace:'realism',radius:32},damage:[]};
const u={i:0,t:0,x:2,z:2,people:8,men:[],mode:'push',stance:'assault',sup:10,lock:-1,
 path:[[7,2],[9,4]],bound:{go:true,start:16},engage:4,v:0,trail:[{x:0,z:2}]};
const side={x:4,z:20};
assert.equal(passContact(s,u,side),true);
for(const e of [{x:20,z:2},{x:2,z:14},{x:2,z:27}])assert.equal(passContact(s,u,e),false);
for(const p of [{path:[]},{lock:8},{sup:36},{mode:'move'},{safe:true},{infil:true},
 {jobSite:1},{people:3},{bound:{go:false},contactAt:20},{waitLine:30}]){
 assert.equal(passContact(s,{...u,...p},side),false)
}
assert.equal(passContact({...s,battle:false},u,side),false);
assert.equal(passContact({...s,tasks:[]},u,side),false);

// An L, with a solid wall on the diagonal. A personal route must not
// mutate either the group order or a previously visited trail position.
const m={id:4,x:0,z:0,team:0,retry:4,rest:12,blockedUntil:20.7,stuck:.45};
const terrain={segment:(x,z,X,Z)=>x===X||z===Z,height:()=>0,hit:()=>null};
const snapshot=JSON.stringify([u.path,u.trail]);
for(const p of [{focusUntil:21},{cover:{}},{retry:1},{nextTurn:25},{stuck:2},{blockedUntil:19}]){
 assert.equal(turnBend(terrain,u,{...m,...p},now),false)
}
assert.equal(turnBend({...terrain,segment:(x,z,X,Z)=>x===X},u,m,now),false);
assert.equal(turnBend(terrain,u,m,now),true);
assert.deepEqual([m.tx,m.tz],[0,2]);
assert.deepEqual(m.returnPath,[[0,2],[2,2]]);
assert.equal(turnBend(terrain,u,{...m,nextTurn:0,returnPath:null},now),false);
assert.equal(JSON.stringify([u.path,u.trail]),snapshot);

// Public warnings only. Authoritative impact coordinates are private.
const h={n:9,until:24,end:[0,.6,0],get stop(){throw Error('private collision data')}};
const a=alertAt(s,h);
assert.deepEqual(a,{raid:true,id:9,impactAt:24,x:0,y:.6,z:0,radius:32});
const p={id:1,team:0,x:27,z:0};
assert.equal(warningFor([a],{x:33,z:0},now),undefined);
assert.equal(warningFor([a],p,25),undefined);
assert.equal(warningFor([{...a,impactAt:26},{...a,raid:false,impactAt:21},a],p,now),a);
const open={...terrain,segment:()=>true};
const ctx=()=>({claims:[new Map(),new Map()],bins:new Map()});
const k=ctx(),spot=evade(open,s,u,p,a,now,k);
assert.ok(spot.x>32&&spot.pose===0&&spot.until===24.4);
assert.equal(evade(open,s,u,{...p,avoid:spot},a,now+.1,k),spot);
const other=evade(open,s,u,{...p,id:2},a,now,k);
assert(Math.hypot(other.x-spot.x,other.z-spot.z)>1.31);
const wall=evade({...open,hit:()=>true},s,u,p,a,now,ctx());
assert.deepEqual([wall.x,wall.z,wall.pose],[27,0,1]);
assert.equal(evade({...open,hit:(_x,_y,_z,_X,Y)=>Y<.4},s,u,p,a,now,ctx()).pose,2);
assert.equal(evade({...open,segment:()=>false},s,u,{...p,avoid:spot},a,now,ctx()).pose,1);
assert.equal(evade(open,s,u,p,a,23.8,ctx()).pose,2);
