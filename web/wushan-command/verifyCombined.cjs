'use strict';
const A=require('node:assert/strict'),B=require('../engine/sim.cjs');
const {opportunity,objective}=require('./initiative.js');
const {airEffects}=require('./airSupport.js');
const {airBattle,airContact}=require('./airCombat.js');
const {fly,airSight}=require('./aviation.js');
const {encoder,decoder}=require('./protocol.js');
const init=(size=24,mode='control')=>B.init({field:'campus',size,mode});
const step=(s,n)=>{for(let i=0;i<n;i++)B.step(s,.05,0)};
const order=(s,t,air,action,props={})=>B.order(s,t,{mode:'air',ids:[s.rules.size*t],air,action,...props});
const shot=(s,x,z,t=0)=>order(s,t,2,'drop',{x,z});
const zero={height:()=>0,hit:()=>null},wall={height:()=>0,hit:()=>({solid:true,x:3,y:6,z:2})};
const noop=()=>{};
const g=init();
for(const v of [[-1601,1],[2,-1153],[1600,833],[1601,831],[null,0],[Infinity,9],['12',0],[0,NaN],[false,true],[0,undefined]])A.equal(shot(g,...v),0);
for(const v of [{x:1,zone:99},{x:1,z:2,zone:-1},{zone:0.45},{zone:null}])A.equal(order(g,0,2,'drop',v),0);
A.equal(order(g,0,0,'drop',{x:0,z:0}),0);A.equal(order(g,0,2,'hunt',{x:0,z:0}),0);
A.equal(order(g,0,1,'hunt',{x:0,z:0,enemy:24}),0);
A.equal(order(g,0,1,'hunt',{x:0,z:0,enemy:0}),0);
A.equal(shot(g,1121.75,-544.25),1);A.equal(g.air[2].zone,-1);
A.equal(B.perspective(g,1).raids.length,0);A.equal(B.perspective(g,1).sky.length,0);
step(g,1);A.equal(g.raids[0].zone,-1);
A.deepEqual(g.raids[0].end.filter((_,i)=>i!==1),[1121.75,-544.25]);
A(!B.perspective(g,1).raids[0].start);A.equal(shot(g,1,2),0);
step(g,91);A(g.raids[0].done);A(g.zones.every(z=>!z.closed));
const target=init(),p=target.zones[6];
A.equal(shot(target,p.x+12,p.z-8),1);step(target,1);
A.equal(target.raids[0].zone,6);A.equal(target.raids[0].end[0],p.x+12);
const mock=init();A.equal(shot(mock,1183,-516),1);
Object.assign(mock.u[24],{x:1182,z:-516});
Object.assign(mock.u[0],{x:1181,z:-516});
let victims=[];const hit=(u,t,n)=>victims.push([u.i,t,n]);
airEffects(zero,mock,noop,hit);mock.time=4.5;
airEffects(zero,mock,noop,hit);airEffects(zero,mock,noop,hit);
A.deepEqual(victims,[[24,0,110]]);A(mock.zones.every(z=>!z.closed));
const clipped=init();shot(clipped,1183,-516);
airEffects(wall,clipped,noop,hit);clipped.time=4.5;airEffects(zero,clipped,noop,hit);
A(clipped.raids[0].blocked);A.deepEqual(clipped.raids[0].end,[3,6,2]);A.equal(victims.length,1);
let approaches=0,maxSeconds=0;
for(const t of [0,1])for(const x of [-1600,-1540,-800,-3,870,1510,1600])for(const z of [-1152,-1040,-8,766,832]){
 const s=init(),a=s.air[t*3+2];A.equal(shot(s,x,z,t),1);
 for(let n=0;n<1700&&!s.raids.length;n++){
  s.time+=.05;fly(s,.05,0,noop,zero);airEffects(zero,s,noop,noop);
  A(a.x>=-1600&&a.x<=1600&&a.z>=-1152&&a.z<=832,'flight crossed map edge')
 }
 A(s.raids.length,'unable to reach '+[x,z,t]);maxSeconds=Math.max(maxSeconds,s.time);
 A.deepEqual(s.raids[0].end,[x,.72,z]);approaches++;
 for(let n=0;n<150;n++){
  s.time+=.05;fly(s,.05,0,noop,zero);
  A(a.x>=-1600&&a.x<=1600&&a.z>=-1152&&a.z<=832,'turn crossed map edge '+[x,z,t,a.x,a.z])
 }
}
console.log('PASS free aim, chip offsets, clipping, bounds, privacy, team safety, exact once',approaches,'approaches. Longest',maxSeconds.toFixed(1));
function setup(k=0,unit=3){
 const s=init(),u=s.u[24+unit],a=s.air[k];
 Object.assign(u,{x:25,z:0});Object.assign(a,{mode:'orbit',x:0,z:0,goal:[0,0]});
 B.sight(s);
 return {s,a,u}
}
for(const k of [0,1]){
 const {s,a,u}=setup(k);s.time=1;
 const stat={los:0,hits:0};airSight(zero,s,true,noop,stat);
 const own=B.perspective(s,0),enemy=B.perspective(s,1);
 A(!own.u[u.i].hidden);A.equal(enemy.sky.length,1);
 A(!('goal' in enemy.sky[0]||'ammo' in enemy.sky[0]||'manual' in enemy.sky[0]));
 A.equal(order(s,0,k,'hunt',{enemy:u.i}),1);A.equal(a.focus,u.i);
 const before=u.hp;
 const harm=(v,t,n)=>{A.equal(v.i,u.i);A.equal(t,0);v.hp-=n};
 airBattle(wall,s,noop,harm);A.equal(u.hp,before);A.equal(a.hp,100);
 airBattle(zero,s,noop,harm);A.equal(s.stats[0].airShots,1);A.equal(s.stats[1].aaShots,1);
 A(a.hp<100&&u.hp<before);A.equal(a.ammo,[8,11][k]);
 const fx=B.perspective(s,1);A.equal(fx.bursts.length,2);
 const pack=encoder(),read=decoder(),frame=()=>read(pack({team:1,code:'mock',s:B.perspective(s,1)}));
 A.equal(frame().s.sky.length,1);
 s.sight[0][u.i]=0;airSight(wall,s,false,noop,stat);
 A.equal(a.seen,false);A.equal(frame().s.sky.length,0);
 A.equal(B.perspective(s,1).bursts.filter(b=>!b.aa).length,0);
 fly(s,.05,false,noop,zero);A.equal(a.focus,-1);
 A.equal(order(s,0,k,'quiet'),1);s.time+=4;u.safe=true;u.cd=0;
 airBattle(zero,s,noop,harm);A.equal(s.stats[0].airShots,1);A.equal(s.stats[1].aaShots,1);
 A.equal(order(s,0,k,'quiet'),1);a.ammo=1;
 airBattle(zero,s,noop,harm);A.equal(a.mode,'rtb');A(a.evac);
 A.equal(order(s,0,k,'patrol',{x:0,z:1}),0);
 a.x=a.home[0];a.z=a.home[1];a.v=0;
 for(let i=0;i<220;i++)fly(s,.05,false,noop,zero);
 A.equal(a.mode,'ready');A.equal(a.hp,100);A(!a.evac);A(a.ammo>1)
}
{
 const {s,a,u}=setup(2);const guard=(ids,action)=>B.order(s,1,{mode:'defense',ids,action});
 A.equal(guard([3],'guard'),0);A.equal(guard([26],'guard'),0);A.equal(guard([27],'x'),0);
 A.equal(guard([27],'guard'),1);A.equal(u.aa,true);A(!('aa' in B.perspective(s,0).u[u.i]));
 u.x=183;a.mode='run';a.goal=[0,0];a.hp=8;
 airBattle(zero,s,noop,noop);airEffects(zero,s,noop,noop);A.equal(s.raids.length,0);
 A.equal(a.mode,'down');A.equal(s.stats[1].intercepts,1);A.equal(s.kills[1],0);
 A(!B.perspective(s,1).sky.length);A.equal(order(s,0,2,'patrol',{x:0,z:0}),0);
 s.time=a.recover;fly(s,.05,false,noop,zero);A.equal(a.hp,100);A.equal(a.mode,'ready');
 A.equal(guard([27],'auto'),1);A(!u.aa)
}
{
 const {s,a,u}=setup(0,2);u.stance='scout';airBattle(zero,s,noop,noop);A.equal(a.hp,100);
 u.stance='assault';airBattle(zero,s,noop,noop);A(a.hp<100)
}
console.log('PASS gunships, direct designation, AA, stance, line of sight, wire redaction, loss, repair and cancellation');
{
 const s=init();const all=s.u.slice(0,24).map(u=>u.i);
 A.equal(B.order(s,0,{mode:'front',front:-1,ids:all}),24);
 const op={mode:'op',action:'send',zone:1,until:100,ids:[0,1,2,3]};
 A.equal(B.order(s,0,{...op,until:200}),0);A.equal(B.order(s,1,op),0);
 A.equal(B.order(s,0,op),4);A.equal(B.order(s,0,op),0);
 A(B.perspective(s,0).tasks[0].until===100);
 A(!('prior' in B.perspective(s,0).tasks[0]));
 A.equal(B.order(s,0,{...op,action:'recall'}),4);
 A.equal(s.tasks[0].front,0);
 A.equal(B.order(s,0,op),4);
 B.order(s,0,{mode:'hold',ids:[1]});s.time=99.95;step(s,1);
 A.equal(s.tasks[0].front,0);A.equal(s.tasks[1],null);
 A.equal(B.order(s,0,op),0);
 A.equal(objective(s.rules,100).zone,7);
 const v=init();v.zones[1].team=0;
 for(let n=1;n<=2000;n++){
  v.time=n*.05;opportunity(v,.05,noop,noop)
 }
 A.equal(v.score[0],60);A.equal(v.stats[0].bonus,60);
 v.zones[1].contest=true;v.time=80;opportunity(v,.05,noop,noop);
 A.equal(v.score[0],60);
 A.equal(objective(B.rules({field:'lake'}),0),null);
 A.equal(objective(init(24,'eliminate').rules,0),null)
}
console.log('PASS temporary reinforcement, auto return, order precedence, contested and capped bonus');

{
 const s=init(),blue=s.u[16],ids=[16,17,18];
 const o={ids,mode:'line',action:'push',x:blue.x,z:blue.z,x2:blue.x+30,z2:blue.z};
 for(const p of [{x2:NaN},{z2:22000},{action:'deploy'},{x2:blue.x},{ids:[24]}])A.equal(B.order(s,0,{...o,...p}),0);
 A.equal(B.order(s,0,o),3);
 while(B.pendingCount(s))B.pump(s);
 const list=ids.map(i=>s.u[i]);
 A(list.every(u=>!u.routeFailed&&u.mode==='push'&&u.path.length));
 A.equal(new Set(list.map(u=>u.path.at(-1).join(','))).size,3);
 console.log('PASS right-drag slot distribution, movement queue, invalid inputs')
}

{
 const s=init();
 const supply=(t,action,air,round=0)=>B.order(s,t,{mode:'rush',action,ids:[24*t],air,round});
 A.equal(supply(0,'air',2),0);s.time=5;
 A.equal(supply(0,'land'),0);A.equal(supply(0,'air',2),0);
 const jet=s.air[2];jet.available=80;
 A.equal(supply(0,'air',0),0);A.equal(supply(0,'air',2,1),0);
 A.equal(supply(1,'air',2),0);
 A.equal(supply(0,'air',2),1);A.equal(jet.available,60);
 A(B.perspective(s,0).logistics.spent);A(!B.perspective(s,1).logistics.spent);
 A.equal(B.perspective(s,1).stats[0].rushRound,undefined);
 for(const u of s.u.slice(0,5))u.dead=17;
 A.equal(supply(0,'land'),0);s.time=102;
 A.equal(supply(0,'land',null,1),1);
 A.deepEqual(s.u.slice(0,5).map(v=>v.dead),[7,7,7,7,17]);
 A.equal(s.stock[0],24);A.equal(s.stats[0].supplies,2);
 const v=init();v.time=90;v.air[0].mode='down';v.air[0].recover=136;
 const req={mode:'rush',ids:[0],air:0,action:'air',round:0};
 A.equal(B.order(v,0,req),1);v.time=100;A.equal(B.order(v,0,{...req,round:1}),0);
 A.equal(v.air[0].recover,116);
 console.log('PASS private supply allocation, share, expiry, one use per cycle, stock invariant')
}
