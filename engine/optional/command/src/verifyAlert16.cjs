// SPDX-License-Identifier: MIT
// node verifyAlert16.cjs — no browser, WebGL, terrain or private battlefield.
const assert=require('node:assert/strict');
const {createAlerts16}=require('./alert16.js');
const {publicRaids}=require('./airSupport.js');

function node(){
 const flags=new Set();
 return {hidden:true,textContent:'',classList:{toggle:(m,on)=>on?flags.add(m):flags.delete(m),contains:m=>flags.has(m)}}
}
function fixture(team=0){
 const watched={i:17,j:4,x:0,z:0},unit={i:17,k:2,t:team,x:230,z:420};
 const rig={d:9,angle:Math.PI,follow:17,flight:-1},f={rig,watched};
 const s={u:[],time:5,win:-1,rules:{field:'campus',radius:20},zones:[{x:0,z:0,name:'华山'}],raids:[],wg:{barrages:[]}};
 s.u[17]=unit;s.u[114]={t:team,x:390,z:220};
 const g={s,team,selected:[114],air:-1,big:false,mode:'move',viewSubject16:{i:17,j:4}};
 const raid=node(),he=node(),dismiss=node(),el={firstElementChild:he,lastElementChild:dismiss};
 const old=global.document;
 global.document={createElement:()=>el};
 const notify=createAlerts16(g,f,{append:()=>{}},raid);
 if(old===undefined)delete global.document;else global.document=old;
 const drop=(x,z,n=1,t=1-team,until=6.6)=>({n,t,until,end:[x,0,z],zone:-1,done:false});
 const gun=(x,z,id=1,t=1-team,impactAt=7)=>({id,t,x,z,impactAt,kind:'he',radius:28,done:false});
 return {g,s,rig,f,unit,watched,notify,drop,gun,raid,he,dismiss,el}
}
for(const team of [0,1]){
 const {g,s,f,rig,unit,watched,notify,drop,raid}=fixture(team);
 // yaw=pi looks north. World +x must be on screen right.
 for(const [dx,dz,dir] of [[0,-1,'↑前方'],[1,-1,'↗右前'],[1,0,'→右侧'],[1,1,'↘右后'],[0,1,'↓后方'],[-1,1,'↙左后'],[-1,0,'←左侧'],[-1,-1,'↖左前']]){
  s.raids=[drop(dx*10,dz*10)];notify();
  assert.ok(raid.textContent.includes('镜头'+dir),raid.textContent);
  assert.match(raid.textContent,/5号圈内/);assert.match(raid.title,/半径 20 米/);
 }
 rig.angle=0;s.raids=[drop(20,0)];notify();
 assert.match(raid.textContent,/镜头←左侧 20米 · 5号圈内/);
 s.raids=[drop(20.01,0)];notify();assert.match(raid.textContent,/5号圈外/);
 s.raids=[drop(0,0)];notify();assert.match(raid.textContent,/脚下 0米/);
 watched.x=3;watched.z=4;notify();assert.match(raid.textContent,/5米 · 5号圈内/);
 g.viewSubject16.j=null;notify();assert.match(raid.textContent,/队心圈外/);
 unit.k=0;notify();assert.match(raid.textContent,/车辆圈外/);
 unit.k=2;g.viewSubject16.j=4;
 for(const [a,k,v] of [[g,'big',true],[g,'air',0],[f,'travelling',true],[g,'observer15',{}],[rig,'flight',0],[rig,'follow',114],[rig,'d',470],[unit,'t',1-team],[unit,'out',true],[unit,'hidden',true],[unit,'dead',true],[watched,'j',2],[g,'viewSubject16',null]]){
  const saved=a[k];a[k]=v;notify();assert.equal(raid.textContent,'自由落点　投弹预警 · 点此定位　1.6 s',k);
  assert(!raid.classList.contains('relative16'));a[k]=saved;
 }
 assert.deepEqual(g.selected,[114]);assert.equal(g.mode,'move');assert.equal(g.big,false)
}
{
 const {g,s,rig,notify,drop,raid}=fixture();
 const shot={...drop(10,0),start:[880,88,880],stop:[-500,10,825]};
 s.raids=publicRaids({raids:[shot]},0);
 assert(!('start' in s.raids[0])&&!('stop' in s.raids[0]));
 Object.defineProperty(s.raids[0],'stop',{get(){throw Error('private obstruction')}});
 Object.defineProperty(s.raids[0],'start',{get(){throw Error('private aircraft')}});
 s.u[3]={t:1,get x(){throw Error('enemy position')}};
 s.raids.unshift(drop(0,0,2,0,5.1),drop(-88,0,3,1,5.4));
 notify();assert.match(raid.textContent,/投弹×2 1\.6秒.*右侧 10米/);
 const before={...rig};s.raids.unshift(drop(2,3,99,1,5.2));
 raid.onclick();assert.deepEqual([g.big,g.mx,g.mz0,g.mz,g.mode],[true,10,0,4.5,'']);
 assert.deepEqual(rig,before);assert.deepEqual(g.selected,[114]);
 g.big=false;s.raids=[drop(9,9,98)];raid.onclick();assert.equal(g.big,false);
 s.raids=[drop(9,9,3,0)];notify();assert.match(raid.textContent,/己方投弹/);
 assert(!raid.classList.contains('danger'));
 s.raids[0].done=true;s.time=6.6;notify();assert.equal(raid.textContent,'自由落点　演习弹落地');
 s.raids[0].blocked=true;notify();assert.match(raid.textContent,/地形或建筑遮挡/);
 assert(!raid.classList.contains('relative16'));
 s.time=6.6+2.6;raid.onclick();assert.equal(g.big,false);notify();assert(raid.hidden&&raid.disabled);
 assert.equal(raid.textContent,'');assert.equal(raid.title,'');
 notify({k:0,hp:70,hurt:s.time,evac:true});assert.match(raid.textContent,/遭遇防空 · 70% · 自动返航/);
 assert(!raid.hidden&&raid.disabled);raid.onclick();assert.equal(g.big,false);
 notify();assert(raid.hidden&&!raid.classList.contains('danger'))
}
{
 const {g,s,notify,gun,drop,raid,he,dismiss,el}=fixture();
 s.u[4]={t:1,get x(){throw Error('enemy position')}};
 s.u[5]={t:0,out:true,x:0,z:0};s.u[6]={t:0,hidden:true,x:0,z:0};
 s.raids=[drop(120,8)];
 s.wg.alert={kind:'warn',at:3};
 s.wg.barrages=[gun(0,0,1,0),{...gun(3,5,2),kind:'smoke'},{...gun(1,0,3),done:true},gun(70,0,4,1,6),{...gun(-28,0,5,-1),at:3}];
 notify();assert(!raid.hidden&&!el.hidden);assert.match(he.textContent,/155×2 2\.0秒.*左侧 28米 · 5号圈内/);
 assert.match(he.title,/0 队在圈内/);assert(he.classList.contains('sameWarning16'));he.onclick();
 assert.deepEqual([g.big,g.mx,g.mz0,g.mz,g.mode],[true,-28,0,5,'']);
 notify();assert(!he.classList.contains('sameWarning16'));assert.match(he.textContent,/155 来袭.*定位/);assert(!he.classList.contains('relative16'));
 g.big=false;notify();dismiss.onclick();assert.match(he.textContent,/右侧 70米 · 5号圈外/);
 dismiss.onclick();assert.match(he.textContent,/着弹结束/);
 dismiss.onclick();notify();assert(el.hidden);assert.equal(he.textContent,'');
 he.onclick();assert.equal(g.big,false);
 s.time=4.5;notify();assert(!el.hidden);assert.match(he.textContent,/5号圈内/);
 s.wg.barrages=[gun(1,0)];s.time=7.25;notify();assert.match(he.textContent,/155 着弹/);
 s.time=12;he.onclick();assert(!g.big);notify();assert(el.hidden);
 s.wg.barrages=[gun(1,1,9,1,15)];s.raids=[drop(8,9,3,1,16)];notify();assert(!el.hidden&&!raid.hidden);
 for(const [a,k,v] of [[g,'lab',true],[g,'cinema',true],[s,'win',1]]){
  const saved=a[k];a[k]=v;notify();assert(el.hidden&&raid.hidden&&raid.disabled);
  assert.equal(he.title+raid.title+raid.textContent+he.textContent,'');a[k]=saved
 }
 notify();g.team=1;raid.onclick();he.onclick();assert.equal(g.big,false);
 s.raids=[];s.wg.barrages=[];notify();assert(raid.hidden&&el.hidden)
}
for(const team of [0,1]){
 const {s,unit,notify,he,gun}=fixture(team);
 s.wg.barrages=[gun(0,0)];
 unit.foot=[4,2800,0,0,0,90,0,7,-200,25,0,0,100,0];
 notify();assert.match(he.title,/1 队在圈内/);
 unit.x=unit.z=0;unit.foot[1]=2801;unit.foot[12]=0;
 notify();assert.match(he.title,/0 队在圈内/)
}
console.log('PASS public alert bearings, seat isolation, priorities, click identity, dismissal, expiry and fallback');
