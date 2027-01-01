// SPDX-License-Identifier: MIT
import {detailUnit,role,measure,expanded} from './organization.js';
import {LETTERS} from './battlefield.js';
import {describeOrder16,orderSource16} from './orderAuthority16.js';
import {routeNotice16} from './marchWatch15.js';

export function groupPath(u,r){
 const key='u'+u.i;
 if(!expanded(r))return [['g'+u.group,'第 '+(u.group+1)+' 组'],[key,['侦察','主战','步兵','支援'][u.k]+' '+(u.slot+1)]];
 const wing=r.pace==='realism',a='a'+u.army;
 const tree=[[a,'第 '+(u.army+1)+(wing?' 营':' 连')]];
 if(u.k!==2)tree.push([a+'tank','配属车组']);
 else if(wing){
  const {company,platoon}=detailUnit(u.slot);
  tree.push([a+'c'+company,company+' 连'],['p'+u.group,platoon+' 排'])
 }else tree.push(['p'+u.group,1+Math.floor((u.slot%(4*r.brigades))/4)+' 排']);
 tree.push([key,role(u.slot,r)]);
 return tree
}
const living=u=>!u.out&&!u.dead&&!u.hidden;
export function rollcall(list){
 const raw=measure(list),actors=list.reduce((n,u)=>n+(living(u)&&u.foot?u.foot.length/7:0),0);
 const waiting=list.filter(u=>!u.out&&u.dead&&u.entry).reduce((n,u)=>n+(u.cap||0),0);
 const ready=list.filter(living).length;
 return {...raw,actors,ready,waiting,waitingGroups:list.reduce((n,u)=>n+Number(!!u.dead&&!u.out),0)}
}
export function roster(s,team){
 const all=s.u.filter(u=>u.t===team&&!u.hidden),real=s.rules.pace==='realism';
 const tree=new Map();
 function add(key,name,parent,u){
  let node=tree.get(key);
  if(!node){
   node={key,name,parent,children:[],units:[]};tree.set(key,node);
   if(parent)parent.children.push(node)
  }
  node.units.push(u);return node
 }
 for(const u of all){
  let at=add('all',real?'集团军 · 参演序列':'本方参演序列',null,u);
  if(real)at=add('brigade','合成旅 · 参演梯队',at,u);
  for(const [k,n] of groupPath(u,s.rules))at=add(k,n,at,u)
 }
 for(const node of tree.values())node.count=rollcall(node.units);
 const root=tree.get('all');
 function common(ids){
  const picked=ids.map(id=>tree.get('u'+id)).filter(Boolean);
  if(!picked.length)return root;
  let node=picked[0];
  for(const leaf of picked)while(node!==root&&!node.units.includes(leaf.units[0]))node=node.parent;
  return node
 }
 return {tree,root,common}
}

// Explain only what this player knows: never infer an enemy behind cover.
// Labels distinguish a voluntary, useful pause from a failed route.
export function situation(s,u,team,planning=false){
 if(!u||u.hidden||team!=null&&u.t!==team)return '';
 const task=s.tasks?.[u.i],goal=task?.zone>=0?LETTERS[task.zone]:'';
 if(u.out)return '已退出演习';
 if(u.later15)return '令 '+u.serial15+(u.paused15?' · 入场后待命':' · 等待入场接令');
 if(u.blocked15)return '入场后途经点受阻，请改令';
 if(u.dead)return u.heldBack?'等候进场名额':u.entry?'梯队尚未进场':'补员 / 重编中';
 if(u.jobSite)return '工程任务中';
 if(u.infil)return '正在接入信标';
 if(u.paused15)return '路线已暂停';
 if(u.pending)return '正在计算通路';
 const phase=u.t===team&&u.command16?.state;
 if(phase==='signal')return '等待联络';
 if(phase==='retry')return '正在重选路线';
 if(u.routeFailed)return u.replanning?'正在重选路线':'路线受阻，检查目的地';
 if(u.paceHold==='queue'||phase==='queue')return u.v>.1?'跟队缓行':'等待前队通过';
 if(u.paceHold==='bypass')return '正在绕行';
 const route=routeNotice16(u,team);
 if(route?.state)return route.state;
 if(u.regroup)return '等待同组跟进';
 if(u.engage>=0||u.paceHold==='contact'||phase==='engage')return '接触中'+(goal?' · '+goal:'');
 if(u.occupying)return '控制目标区'+(goal?' · '+goal:'');
 if(u.path?.length)return (u.mode==='push'?'推进':'机动')+(goal?'至 '+goal:'')+(planning?' · 待开战':u.v<.1?' · 暂时停步':'');
 if(phase==='arrived')return '行程结束';
 if(phase==='cancel')return '已撤令';
 if(u.manualOrder)return u.mode==='hold'?'原地驻守':'手动接管';
 if(task?.kind==='reserve')return task.guard?'警戒驻守':'预备待命';
 if(task?.reason)return (goal?goal+' · ':'')+task.reason;
 return goal?'驻控 '+goal:u.covered?'掩护中':'等待命令'
}
export function unitSummary(s,units,team,planning=false){
 const rows=new Map();
 for(const u of units){
  const label=situation(s,u,team,planning);
  if(!label)continue;
  rows.set(label,(rows.get(label)||0)+1)
 }
 return Array.from(rows).sort((a,b)=>b[1]-a[1])
}

// Count the selected units, not just the ones already on the field. A
// reserved order can have a different source from the active advance.
export function commandSummary16(units,team,planning=false){
 if(planning&&units.length===1&&units[0].path?.length)return orderSource16(units[0],team);
 if(units.length===1)return describeOrder16(units[0],team);
 const counts=new Map();
 let unknown=0;
 for(const u of units){
  if(!u||u.t!==team||u.hidden||u.out)continue;
  const source=orderSource16(u,team);
  if(source)counts.set(source,(counts.get(source)||0)+1);
  else unknown++
 }
 if(unknown&&counts.size)counts.set('未标注',unknown);
 return Array.from(counts,([source,n])=>source+' '+n+' 队').join('　')
}
