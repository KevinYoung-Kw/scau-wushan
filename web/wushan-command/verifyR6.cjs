'use strict';
const path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const B=require(path.join(root,'engine/sim.cjs'));
const {encoder,decoder}=require('./protocol.js');

function ticks(s,sec){for(let i=0;i<Math.round(sec*20);i++)B.step(s,.05,false)}
function setupDuel(){
 const s=B.init(),a=s.u[1],b=s.u[5];
 for(const u of s.u){u.safe=true;if(u!==a&&u!==b)u.dead=1e6}
 Object.assign(a,{x:-669,z:-131,yaw:Math.PI/2,gun:Math.PI/2});
 Object.assign(b,{x:-608,z:-130,yaw:-Math.PI/2,gun:-Math.PI/2});
 B.sight(s);
 return {s,a,b};
}

// 1. Directional armor: front=1.0x (48), side=1.25x (60), rear=1.6x (77)
{
 const {s,a,b}=setupDuel();
 assert(B.fire(s,a,b,true));ticks(s,1);
 assert.equal(b.hp,320-48,'Frontal tank hit must stay exact 272');
 const frontFx=s.fx.find(h=>h.done);
 assert.equal(frontFx.dmg,48);
 assert(!frontFx.tag||frontFx.tag==='suppress');

 // Flank (90 deg)
 b.hp=320;b.yaw=0;a.cd=0;s.fx=[];
 assert(B.fire(s,a,b,true));ticks(s,1);
 assert.equal(b.hp,320-60,'Flank hit should apply 1.25x (60)');
 assert.equal(s.fx.find(h=>h.done).tag,'flank');

 // Rear (180 deg)
 b.hp=320;b.yaw=Math.PI/2;a.cd=0;s.fx=[];
 assert(B.fire(s,a,b,true));ticks(s,1);
 assert.equal(b.hp,320-77,'Rear hit should apply 1.6x (77)');
 assert.equal(s.fx.find(h=>h.done).tag,'rear');
 console.log('Directional armor (front 48 / flank 60 / rear 77) OK');
}

// 2. Infantry cover mitigation & suppression effects
{
 const s=B.init(),att=s.u[3],inf=s.u[6]; // blue support vs red infantry
 for(const u of s.u){u.safe=true;if(u!==att&&u!==inf)u.dead=1e6}
 Object.assign(att,{x:-669,z:-131,yaw:Math.PI/2});
 Object.assign(inf,{x:-635,z:-130,yaw:-Math.PI/2,stance:'assault',covered:false});
 B.sight(s);
 assert(B.fire(s,att,inf,true));ticks(s,1);
 const openDmg=116-inf.hp; // 23 * 1.35 = 31
 assert.equal(openDmg,31,'Support autocannon vs open infantry = 31');

 inf.hp=116;inf.covered=true;att.cd=0;s.fx=[];
 assert(B.fire(s,att,inf,true));ticks(s,1);
 const coverDmg=116-inf.hp; // 23 * 1.35 * 0.65 = 20
 assert.equal(coverDmg,20,'Covered infantry should mitigate 35% damage');
 assert.equal(s.fx.find(h=>h.done).tag,'cover');

 // Suppression slows reload & decays over time
 inf.sup=80;inf.cd=0;inf.safe=false;
 assert(B.fire(s,inf,att,true));
 assert(inf.cd>0.52*1.3,'Suppressed unit reload should be slower');
 ticks(s,5);
 assert(inf.sup<25,'Suppression should decay over time');
 console.log('Infantry cover mitigation (31 -> 20) and suppression OK');
}

// 3. Tactical smoke blocks LOS & direct fire, enforces cooldown, expires cleanly, syncs over protocol
{
 const {s,a,b}=setupDuel();
 assert(B.seenBy(s,0,b.i));
 assert.equal(B.order(s,0,{mode:'smoke',ids:[a.i]}),1);
 assert.equal(s.smokes.length,1);
 assert.equal(B.order(s,0,{mode:'smoke',ids:[a.i]}),0,'Smoke cooldown should block immediate reuse');
 // Smoke deployed 4.5m in front of a (towards b), blocking LOS
 assert.equal(B.seenBy(s,0,b.i),false,'Smoke should break sight');
 assert.equal(B.fire(s,a,b,false),false,'Smoke should block direct fire');

 // Verify wire protocol delta sync includes smokes
 const enc=encoder(),dec=decoder();
 const p1=dec(enc({type:'state',team:0,code:'123456',s:B.perspective(s,0)}));
 assert.equal(p1.s.smokes.length,1);

 // Advance past 14s smoke duration
 ticks(s,15);
 assert.equal(s.smokes.length,0,'Expired smoke should be cleaned up');
 assert.equal(B.seenBy(s,0,b.i),true,'Sight should restore after smoke fades');
 const p2=dec(enc({type:'state',team:0,code:'123456',s:B.perspective(s,0)}));
 assert.equal(p2.s.smokes.length,0);
 console.log('Tactical smoke LOS block, cooldown, expiry and protocol sync OK');
}

// 4. Veterancy promotion, MVP tracking and post-match history privacy
{
 const s=B.init({size:4,mode:'eliminate'}),a=s.u[1],b=s.u[5];
 for(const u of s.u){u.safe=true;if(u!==a&&u!==b)u.dead=1e6}
 Object.assign(a,{x:-669,z:-131,yaw:Math.PI/2,gun:Math.PI/2});
 Object.assign(b,{x:-608,z:-130,yaw:-Math.PI/2,gun:-Math.PI/2,hp:10});
 B.sight(s);
 const baseVision=a.vision;
 assert.equal(B.perspective(s,0).history.length,0,'History must stay hidden during match');
 assert(B.fire(s,a,b,true));ticks(s,1);
 assert.equal(a.kills,1);
 assert.equal(a.vet,1,'First kill should promote unit to Veteran (1 star)');
 assert(a.vision>baseVision,'Veteran should gain vision bonus');
 assert.equal(s.mvp.length,1);
 assert.equal(s.mvp[0].kills,1);
 ticks(s,12);
 assert(s.history.length>=1,'History should record samples');
 s.win=0;s.reason='test';
 assert(B.perspective(s,0).history.length>=1,'History should be published after match end');
 assert.equal(B.perspective(s,0).mvp.length,1,'MVP should be published after match end');
 console.log('Veterancy promotion, MVP tracking and history privacy OK');
}

// 5. Battlegroup doctrines (armor / aircav / infantry)
{
 const sArm=B.init({size:4,doctrine:'armor',enemyDoctrine:'infantry'});
 assert.equal(sArm.u[1].maxHp,Math.round(320*1.15),'Armor doctrine tank HP +15%');
 assert.equal(sArm.u[6].maxHp,Math.round(116*1.22),'Infantry doctrine infantry HP +22%');
 const sAir=B.init({size:4,doctrine:'aircav'});
 assert(sAir.u[0].vision>127,'AirCav doctrine boosts recon vision');
 console.log('Battlegroup doctrines (armor / aircav / infantry) OK');
}

// 6. Full realistic brigade scale (48 vs 48 = 96 units) + real no-respawn exercise mode
{
 const s48=B.init({field:'campus',size:48,mode:'control',exercise:'real'});
 assert.equal(s48.u.length,96,'48v48 brigade scale must have 96 active units');
 assert.equal(s48.rules.armies,3,'48 units = 3 battalions');
 assert.equal(s48.rules.brigades,4,'Each battalion = 4 companies');
 assert.equal(s48.rules.stock,0,'Real exercise mode has zero respawn stock');
 assert.equal(B.order(s48,0,{mode:'front',front:-1,ids:s48.u.filter(u=>u.t===0).map(u=>u.i)}),48);
 for(let i=0;i<60&&B.pendingCount(s48);i++)B.pump(s48);
 assert.equal(B.pendingCount(s48),0,'All 48 blue brigade routes should complete');
 ticks(s48,2);
 assert(s48.u.filter(u=>u.t===0&&u.path.length>0).length>=40,'Brigade units should actively march out');
 console.log('48v48 full brigade scale (96 units) & real no-respawn exercise OK');
}

// 7. R7 Real PLA Wargame: 155mm Artillery, Remote Smoke, Director Random Event & 35% Loss Redline
{
 const s=B.init({field:'campus',size:16,mode:'control',exercise:'real'});
 const target=s.zones[1];
 const foe=s.u.find(u=>u.t===1&&!u.dead);
 foe.x=target.x;foe.z=target.z;foe.hp=8;
 assert.equal(B.order(s,0,{mode:'artillery',kind:'he',x:target.x,z:target.z,ids:[0]}),1,'155mm HE artillery should launch');
 assert.equal(B.order(s,0,{mode:'artillery',kind:'he',x:target.x,z:target.z,ids:[0]}),0,'155mm HE cooldown should block immediate reuse');
 assert.equal(B.order(s,0,{mode:'artillery',kind:'smoke',x:target.x,z:target.z,ids:[0]}),1,'Remote smoke barrage should launch');
 ticks(s,5.5);
 assert(foe.dead&&s.kills[0]>=1,'155mm HE artillery should lethally destroy enemy unit in blast zone without crashing');
 assert(s.smokes.length>=3,'Remote smoke barrage should deploy 3 connected smoke clouds');
 // Fast-forward to T+76s to verify Director random event
 s.time=74.8;
 ticks(s,1);
 assert(s.wg.directorAlert&&s.wg.directorAlert.title.includes('导演部'),'Director random event should trigger at T+75s');
 // Verify 35% loss redline adjudication
 for(const u of s.u)if(u.t===1&&u.slot>=4){u.dead=1;u.out=true;u.hp=0}
 ticks(s,0.5);
 assert.equal(s.win,0,'Red below 35% intact strength should trigger Director blue victory');
 console.log('R7 PLA real-exercise (155mm artillery, remote smoke, director event, 35% redline) OK');
}
