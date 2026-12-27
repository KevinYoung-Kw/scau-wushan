'use strict';
// node source/verifyScenarios.cjs
// Runs 45 complete AI matches and deployment/command probes in three other seat configurations.
// --full plays every scenario to the end. --bots runs just the AI matches.
// --size=24, --difficulty=normal and --mode=control narrow the matrix.
// Developers can pass the staging root as a positional argument to test the source modules.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const args=process.argv.slice(2),stage=args.find(a=>!a.startsWith('--'));
const flag=key=>args.find(a=>a.startsWith('--'+key+'='))?.split('=')[1];
const variants=(key,values)=>values.filter(v=>!flag(key)||String(v)===flag(key));
const B=stage?sourceGame():require(path.join(__dirname,'../engine/sim.cjs'));
function sourceGame(){
 const read=name=>fs.readFileSync(path.join(stage,'site',name));
 const P=require('./physical.js').physics(read('physics.bin'));
 require('./infantry.js').installInfantry(P,read('infantry.bin'));
 return require('./sim.js').exercise(P);
}
function privateState(s,t){
 const f=B.perspective(s,t);
 assert.equal(f.u.length,2*s.rules.size);
 assert(!('sight' in f||'tickStats' in f||'aiPlans' in f));
 assert.deepEqual(f.commandLog,s.commandLog[t]);
 for(const v of f.u){
  if(v.t===t)continue;
  assert.equal(!v.hidden,B.seenBy(s,t,v.i));
  if(v.hidden)assert(!('x' in v||'z' in v||'hp' in v));
  assert(!('home' in v||'path' in v||'contact' in v||'lock' in v||'pending' in v));
  assert(!f.tasks[v.i]&&!f.plans[v.i]);
 }
}
function prepare(s,t){
 const {size,mode}=s.rules;
 for(let j=0;j<size/4;j++){
  const ids=Array.from({length:4},(_,k)=>t*size+j*4+k);
  const goal={kind:mode==='control'?'zone':mode==='rotate'?'focus':'rally',zone:j%3};
  const cmd=j===0?{ids,mode:'plan',first:{kind:'reserve'},trigger:{kind:'time',at:3},second:goal}:
   {ids,mode:'assign',...goal};
  assert.equal(B.order(s,t,cmd),4);
 }
}
const round=x=>Math.round(x*100)/100;
const percentile=(a,q)=>round(a[Math.min(a.length-1,Math.floor(a.length*q))]);
function run(size,mode,difficulty,bot){
 const s=B.init({size,mode,difficulty});
 const users=bot===0?[0,1]:bot===2?[]:[bot===3?1:0];
 const full=bot===2||args.includes('--full');
 for(let t of users)prepare(s,t);
 privateState(s,0);privateState(s,1);
 const from=s.u.map(a=>[a.x,a.z]);
 const waits=from.map(()=>0),queued=from.map(()=>0);
 const history=from.map(()=>[]),loopIds=new Set();
 let worstWait=0,waitId=-1,worstQueue=0,peakBacklog=0,slow=0,over=0;
 const samples=[];
 const duration=full?s.rules.limit:8;
 for(let k=0;k<Math.ceil(duration/.05)&&s.win<0;k++){
  const started=performance.now();
  B.step(s,.05,bot);
  const elapsed=performance.now()-started;
  samples.push(elapsed);
  if(elapsed>16.67)slow++;
  if(elapsed>50)over++;
  if(k%20===19||s.win>=0){
   for(let t=0;t<2;t++){
    const pending=s.u.filter(a=>a.t===t&&a.dead&&!a.out).length;
    assert.equal(s.stock[t]+s.stats[t].reinforced+pending,s.rules.stock);
    privateState(s,t);
   }
   for(const u of s.u){
    const i=u.i;
    assert(Number.isFinite(u.x+u.z+u.hp+u.v+u.dead+u.yaw));
    const progress=Math.hypot(u.x-from[i][0],u.z-from[i][1]);
    from[i]=[u.x,u.z];
    const unopposed=!u.dead&&u.engage<0&&u.contact<0;
    // Flag repeated round trips toward the same destination, not intentional
    // rotations or a single turn around a blocked junction.
    const h=history[i],end=u.path.at(-1),last=h.at(-1);
    if(!unopposed||!end||last&&Math.hypot(last.goal[0]-end[0],last.goal[1]-end[1])>1)h.length=0;
    if(unopposed&&end){
     const at=s.time,metres=h.length?last.metres+progress:0;
     let repeats=0,stamp=at,length=metres;
     for(let j=h.length-1;j>=0;j--){
      const p=h[j];
      if(stamp-p.at<5||length-p.metres<8||Math.hypot(u.x-p.x,u.z-p.z)>1.5)continue;
      stamp=p.at;length=p.metres;
      if(++repeats>=2){loopIds.add(i);break}
     }
     h.push({x:u.x,z:u.z,at,metres,goal:end});
     if(h.length>30)h.shift();
    }
    waits[i]=unopposed&&(u.path.length||u.pending)&&progress<.2?waits[i]+1:0;
    queued[i]=unopposed&&u.pending?queued[i]+1:0;
    if(waits[i]>worstWait){worstWait=waits[i];waitId=i}
    worstQueue=Math.max(worstQueue,queued[i]);
   }
  }
  if(k%10===0)peakBacklog=Math.max(peakBacklog,B.pendingCount(s));
 }
 for(const [t,m] of s.stats.entries()){
  assert(m.orders>0);
  if(users.includes(t))assert(m.transitions>0||s.time<3);
 }
 if(full){
  assert(s.win>=0&&s.reason&&s.time<=s.rules.limit);
  const end=s.time;B.step(s,.05,bot);assert.equal(end,s.time);
 }
 const {vision:v,navigation:q}=B.metrics(s);
 samples.sort((a,b)=>a-b);
 assert(q.peak<=3);
 return {size,mode,difficulty,bot,full,win:s.win,time:s.time,reason:s.reason,
  score:s.score,kills:s.kills,orders:s.stats.map(a=>a.orders),shots:s.stats.map(a=>a.shots),
  ticks:samples.length,ms:round(samples.reduce((a,b)=>a+b,0)),
  p95:percentile(samples,.95),p99:percentile(samples,.99),peak:percentile(samples,1),slow,over,
  worstWait,waitId,worstQueue,loopIds:[...loopIds],peakBacklog,routes:q.completed,failed:q.failed,searchPeak:q.peak,
  scans:v.scans,quick:v.checks,los:v.los,arcs:v.arcs,hits:v.hits,cache:v.cached};
}
let count=0;
for(const bot of args.includes('--bots')?[2]:[2,0,1,3])
for(const size of variants('size',[24,16,12,8,4]))
for(const difficulty of variants('difficulty',['normal','hard','easy']))
for(const mode of variants('mode',['control','rotate','eliminate'])){
 const result=run(size,mode,difficulty,bot);
 console.log(JSON.stringify(result));count++;
}
assert(count>0,'No scenarios matched the supplied filters');
