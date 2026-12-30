// SPDX-License-Identifier: MIT
'use strict';
const assert=require('node:assert/strict');
const {ledger}=require('./forceLedger.js');
const {defenceGap,defenceReminder}=require('./defence15.js');
const {focusSector}=require('./breakthrough.js');
const rules={operation:'siege',pace:'realism',roster:'battalion',cycles:1,armies:3};
const defence=[510,930,1350,1770,2205];
function seat(time=3660,phase=3,arrived=1770,field=0,start=2323.35){
 const battle={defence,phase,phaseStartedAt:start,arrived:[0,arrived]};
 const u=Array.from({length:(2205-arrived)/15},()=>({t:1,dead:60,cap:15}));
 if(field)u.push({t:1,dead:0,people:field});
 const own=ledger({time,rules,u,battle},1);
 return {time,win:-1,rules,battle:{defence,phase,arrived,ledger:own}}
}
const idle=seat(),pending=seat(3763.35,4,1770,0,3763.35),here=seat(3768.35,4,1785,15,3763.35);
assert.deepEqual(idle.battle.ledger,{establishment:2205,limit:2205,field:0,losses:1770,due:435,reserve:0,arrived:1770,admission:0});
assert.deepEqual(defenceGap(idle,1),{phase:3,due:435,slots:435,line:'I'});
assert.deepEqual(defenceGap(seat(1200,0,510,0,0),1),{phase:0,due:1695,slots:420,line:'C/D'});
const held=seat(2201,2,1050,0,2200);
assert.equal(held.battle.ledger.admission,0);
assert(held.battle.ledger.admissionPending>0);
for(const v of [held,pending,here,seat(3700,3,1770,1),seat(3700,3,1755,0),seat(5500,4,2205,0),
 {...idle,win:1},{...idle,rules:{...rules,pace:'quick'}},{...idle,battle:{}},{...idle,rules:{operation:'control'}}])
 assert.equal(defenceGap(v,1),undefined);
assert.equal(defenceGap(idle,0),undefined);
let reviewing=false,clicks=0;
const button={children:[{},{},{}],setAttribute(k,v){this[k]=v}};
const log={ownerDocument:{createElement:()=>button},querySelector(){},insertBefore(b){assert.equal(b,button)}};
const g={team:1,s:idle,air:-1,selected:[44],big:false,mx:415,mz0:128,mz:2.6,mode:''};
const view=()=>[g.big,g.mx,g.mz0,g.mz];
const start=view(),before=structuredClone(idle);
const api={locateFlag(z){clicks++;g.big=true;g.mx=z.x;g.mz0=z.z;g.mz=6}};
const ui=defenceReminder(g,api,log,()=>reviewing);
Object.defineProperty(idle,'u',{get(){throw Error('seat projection only')}});
ui.update();assert(!button.hidden);assert.match(button.title,/待进 435 人/);
assert.deepEqual(view(),start);assert.equal(clicks,0);
button.onclick();const target={team:1};focusSector(target,pending);
assert.deepEqual(view(),[true,target.mx,target.mz0,target.mz]);
assert.match(button.title,/返回原位/);
button.onclick();assert.deepEqual(view(),start);assert.deepEqual(g.selected,[44]);
assert.deepEqual(idle,before);
button.onclick();g.mx=170;const panned=view();
g.s=pending;ui.update();assert.deepEqual(view(),panned);assert.match(button.title,/等待入场/);
g.s=here;ui.update();assert.deepEqual(view(),panned);assert.match(button.title,/已进场/);
button.onclick();assert.deepEqual(view(),[true,target.mx,target.mz0,target.mz]);assert(button.hidden);
g.s=idle;ui.reset();ui.update();g.s=here;button.onclick();assert.equal(clicks,4);
g.s={...here,time:here.time+25};ui.update();assert(button.hidden);
g.s=idle;ui.reset();ui.update();reviewing=true;button.onclick();assert.equal(clicks,4);assert(button.hidden);
reviewing=false;g.room={phase:'running'};ui.update();assert(!button.hidden);
for(const flag of [{mode:'art_he'},{drag:{}},{team:0},{editing:true},{observer15:{}},{planning:true},{air:2},{room:{phase:'waiting'}}]){
 const keep={...g};Object.assign(g,flag);ui.update();assert(button.hidden);button.onclick();assert.equal(clicks,4);
 Object.assign(g,keep);for(const k of Object.keys(flag))if(!(k in keep))delete g[k]
}
ui.reset();assert(button.hidden);

// A nominal place is not a usable one until a whole waiting group fits.
for(const pace of ['quick','realism']){
 const {admissionShortfall}=require('./defence15.js');
 const a=seat(3660,3,1762);
 a.rules={...rules,pace};a.battle.waiting=2;
 a.u=[14,9].map(cap=>({t:1,cap,dead:2,people:0}));
 assert.deepEqual(admissionShortfall(a,1),{left:8,min:9});
 assert.deepEqual(defenceGap(a,1)?.short,{left:8,min:9});
 assert.equal(defenceGap(a,0),undefined);
 const small={t:1,cap:3,dead:4,people:0};
 a.u.push(small);a.battle.waiting=3;
 assert.equal(defenceGap(a,1),undefined);
 a.battle.waiting=2;a.u.pop();
 a.u[1].hidden=true;assert.equal(defenceGap(a,1),undefined);
 delete a.u[1].hidden;
 a.battle.ledger.admissionPending=1;assert.equal(defenceGap(a,1),undefined)
}
console.log('PASS red-seat ledger, 435 waiting, phased admission, stale click, preview/return, arrival, expiry, input and review guards');
