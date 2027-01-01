// SPDX-License-Identifier: MIT
// The same packed public fields feed the unit drawer, command bar and ledger.
const assert=require('node:assert/strict');
const {packFoot}=require('./members.js');
const {Intent,packIntent16}=require('./actorIntent16.js');
const {orderView16}=require('./orderAuthority16.js');
const {trackRoute,reviseRoute,routeStatus}=require('./routeTransaction.js');
const {roster,decision,trafficStatus,viewTrack16,scopeRoutes16}=require('./directorData.js');
const {unitContext15}=require('./memberNotes15.js');
const {routeNotice16,marchWatch15}=require('./marchWatch15.js');
const {commandSummary16,situation,unitSummary}=require('./hierarchy15.js');

for(const team of [0,1]){
 const routeState={zones:[{},{}],tasks:[{zone:0},{zone:1}]};
 const at=(n,flags={})=>({t:team,i:0,x:0,z:0,path:[[0,n]],...flags});
 const routes=(units,planning=false)=>scopeRoutes16(routeState,units,team,planning);
 const spread=[at(2279.69),at(2264.27),at(2237.55),at(189.89),at(0,{dead:120})];
 assert.equal(routes(spread,true).line,'计划路程　A 4队 190–2280 米');
 assert.equal(routes(spread.reverse()).line,'本段余程　A 4队 190–2280 米');
 assert.equal(routes([at(0,{path:[[3,0],[3,4]]})]).line,'本段余程　A 1队 7 米');
 assert.equal(routes([at(.3),at(.8)]).line,'本段余程　A 2队 <1 米');
 const mixed=routes([at(8,{i:1}),at(3),at(25,{pending:true}),at(0,{path:[]}),at(2,{routeFailed:true})]);
 assert.match(mixed.line,/A\/B 2队 3–8 米/);
 assert.match(mixed.detail,/A 1队 3 米\nB 1队 8 米\n1队选路中\n1队受阻\n1队暂无路线/);
 assert.equal(routes([at(5,{routeFailed:true}),at(8,{pending:true})]).line,'1队选路中 · 1队受阻');
 assert.equal(routes([at(5,{paused15:true}),at(5,{out:true})]).line,'');
 assert.equal(routes([at(1,{i:3})]).line,'本段余程　机动 1队 1 米');
 assert.equal(routes([at(NaN)]).line,'1队暂无路线');
 assert.equal(scopeRoutes16(routeState,spread,null).line,'');
 const s={time:4,win:-1,rules:{pace:'realism',brigades:13,operation:'siege'},tasks:[],zones:[]};
 const model={i:0,t:team,k:2,army:0,slot:0,cap:5,maxHp:50,engage:-1,contact:-1,mode:'push',x:0,z:0,
  path:[[32,0]],flowing:true,stagingAt:1,waitLine:10,v:0,manualOrder:true};
 const base={x:0,z:0,hp:10,stamina:1,yaw:0,speed:0,tx:1,tz:0,waitPlace:{x:1,z:0,at:1}};
 model.men=[{...base,j:0,hp:0},{...base,j:1},{...base,j:2,x:1,speed:1},
  {...base,j:3,rejoining:true,intent16:Intent.route},{...base,j:4,rejoining:true,requestAt:1}];
 const {men,...row}=model;
 row.foot=packFoot(model,s.time);
 row.intent16=packIntent16(model,s.time);
 row.command16=orderView16(s,model,row);
 const slots=roster(row,s.rules,team);
 assert.equal(slots[0],null);
 // Arrival follows the personal target, even at zero or residual speed.
 assert.equal(slots[1].action,'前往等候位');
 assert.match(slots[1].why,/前往个人等候位置/);
 assert.equal(slots[2].action,'等候通行');
 assert.match(slots[2].why,/已到等候位置/);
 assert.match(slots[3].why,/沿个人绕行路线归队/);
 assert.match(slots[4].why,/寻找可通行的归队路线/);
 assert.equal(roster({...row,intent16:undefined},s.rules,team)[1].action,'等候通行');
 const special=roster({...row,intent16:'-BSDK'},s.rules,team);
 assert.deepEqual(special.slice(1).map(m=>m.action),['等待选路','就近绕行','通过窄口','靠近掩体边']);
 assert.match(commandSummary16([row],team),/^手令.*让行/);
 const staff={...row,i:1,command16:{source:'staff',state:'move'}};
 assert.equal(commandSummary16([row,staff],team),'手令 1 队　协同 1 队');
 assert.equal(commandSummary16([row,staff,{...row,command16:undefined}],team),'手令 1 队　协同 1 队　未标注 1 队');
 assert.equal(commandSummary16([{...row,command16:undefined}],team),'');
 assert.equal(decision(s,row,team).state,'等待让行');
 assert.equal(unitContext15(row,team),'本队等待前队通过');
 assert.equal(situation(s,row,team),'等待前队通过');
 const ready={...row,paceHold:'',command16:{source:'hand',state:'push'}};
 const prep={...s,tasks:[{zone:0}]};
 assert.equal(situation(prep,ready,team,true),'推进至 A · 待开战');
 assert.equal(situation(prep,ready,team,false),'推进至 A · 暂时停步');
 assert.equal(unitSummary(prep,[ready],team,true)[0][0],'推进至 A · 待开战');
 assert.equal(commandSummary16([ready],team,true),'手令');
 assert.equal(situation(prep,{...ready,paused15:true},team,true),'路线已暂停');
 const watched={i:0,j:1},api={watched:()=>watched},g={team,s:{u:[row]},selected:[1]};
 const name=(team?'红':'蓝')+'01';
 assert.deepEqual(viewTrack16(g,api),{i:0,j:1,name:name+'·02号'});
 assert.equal(viewTrack16({...g,viewSubject16:null},api),null);
 assert.equal(viewTrack16({...g,viewSubject16:{i:0,j:null}},api).name,name);
 assert.equal(viewTrack16({...g,viewSubject16:{i:0,j:0}},api).name,name);
 for(const change of [{team:1-team},{big:true},{air:0},{viewSubject16:{i:1,j:0}}]){
  assert.equal(viewTrack16({...g,...change},api),null)
 }
 for(const change of [{dead:3},{out:true},{hidden:true}]){
  assert.equal(viewTrack16({...g,s:{u:[{...row,...change}]}},api),null)
 }
 assert.deepEqual(g.selected,[1]);

 trackRoute(model,0,model.path.at(-1));
 assert(reviseRoute(model,4,0,[[2,3]],'foot-shoulder'));
 row.route16=routeStatus(model,4);
 const original=structuredClone(row);
 assert.match(decision(s,row,team).why,/受阻 4 秒.*退至路肩让行.*1 人移动/);
 const blocked={...row,route16:{...row.route16,retryIn:3,age:2}};
 assert.match(routeNotice16(blocked,team).note,/2 秒前.*3 秒后可重试/);
 const lost={...blocked,command16:{source:'hand',state:'signal'}};
 assert.equal(decision(s,lost,team).state,'等待联络');
 assert.equal(trafficStatus(lost,team),'');
 assert.equal(unitContext15(lost,team),'本队等待联络');
 assert.deepEqual(unitSummary(s,[lost,staff],team)[0],['等待联络',1]);
 for(const changes of [{paused15:true},{out:true},{dead:2},{jobSite:4},{infil:true},
  {engage:0},{paceHold:'contact'},{path:[]},{command16:{source:'staff',state:'engage'}}]){
  assert.equal(routeNotice16({...row,...changes},team),undefined)
 }
 assert.equal(decision(s,{...row,paused15:true,blocked15:true},team).state,'接令受阻');
 assert.equal(decision(s,{...row,paused15:true},team).state,'余程暂停');
 assert.equal(decision(s,{...row,dead:1,later15:true,paused15:true},team).state,'预令暂停');
 const watch=marchWatch15();
 for(let time=0;time<=15;time++){
  const notices=watch.observe({...s,time,u:[blocked]},team);
  assert.equal(notices.length,Number(time===15));
  if(notices.length)assert.equal(notices[0].elapsed,15)
 }
 assert.deepEqual(row,original);
 watch.clear();
 for(let time=0;time<=15;time++){
  const entry={...blocked,path:[],mode:'hold',blocked15:true,paused15:true};
  const notices=watch.observe({...s,time,u:[entry]},team);
  if(time===15)assert.equal(notices[0].reason,'入场接令失败')
 }
 model.x=3;trackRoute(model,5,model.path.at(-1));
 const moving={...row,v:1,command16:{source:'hand',state:'push'},route16:routeStatus(model,5)};
 assert.match(decision(s,moving,team).why,/已移开 2 米/);
 assert.equal(trafficStatus(moving,team),'');
 assert.equal(routeNotice16({...moving,route16:{...moving.route16,age:9}},team),undefined);
 assert.equal(routeNotice16({...moving,route16:{reason:'constructor',age:0}},team),undefined);
 for(const forbidden of [{...row,t:1-team},{...row,hidden:true}]){
  for(const key of ['intent16','route16','command16','foot']){
   Object.defineProperty(forbidden,key,{get(){throw Error('private '+key)}})
  }
  assert.equal(routes([forbidden]).line,'');
  assert.deepEqual(roster(forbidden,s.rules,team),[]);
  assert.equal(decision(s,forbidden,team),undefined);
  assert.equal(routeNotice16(forbidden,team),undefined);
  assert.equal(trafficStatus(forbidden,team),'');
  assert.equal(commandSummary16([forbidden],team),'');
  assert.equal(commandSummary16([row,forbidden],team),'手令 1 队');
  assert.equal(unitContext15(forbidden,team),'');
  assert.equal(situation(s,forbidden,team),'')
 }
}
console.log('PASS both seats, actor slots, order ownership, observed march, live reroute, contact, recovery and legacy snapshots');
