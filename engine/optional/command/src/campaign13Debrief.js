// SPDX-License-Identifier: MIT
import {chapters} from './organization.js';
import {chapterCapacity,chapterStars,honours,strength} from './campaign13State.js';
import {reviewTime} from './review15.js';

const letters='ABCDEFGHI';
const posts=['第一声回音','灯下有人','两线点名'];
const staff=i=>Math.ceil(chapterCapacity(i)*.6);
const tools={cover:'掩体',sand:'沙袋墙',aid:'救护站',nest:'机枪阵地',tower:'瞭望塔',stop:'反坦克障碍'};
const postsBrief=[
 'A 点开始稳控前，选 1 至 4 队，右键点 A 信标派驻。收官时原令仍在，圈内至少有一名接令人员，全连至少留下 118 人。',
 '亲自签建工事。收官时稳控至少三点，工事仍在，附近有己方步兵。信标工事查稳控圈，野外工事查周围 32 米。',
 '四点开始同时稳控前，从不同连分别指派两处信标。收官时两处都要稳控，原令仍在且各有接令人员到场。每连保留至少 69 人。'
];
const tips=[
 '先看谁离 A 最近。侦察车组也能报到。选队后可点指挥部里的 A，不要再用全军分线覆盖定点令。',
 '点已稳控的信标签建掩体，或在空地施工。先看第三处信标的进度，再决定何时签建。',
 '点指挥部的信标或右键派驻。留两支队守住各自的点，把其余分队调去补缺。'
];
const late='签令时最后一轮稳控已经开始。下次在倒计时亮起前派驻。';
const miss={group:'一次派了超过 4 队。试着单选最靠近 A 的侦察车，再右键 A。',
 late,replaced:'定点令未保留到交班。换防或重新分线后，检查名单上的任务是否仍是原信标。',
 lost:'接令队已退出或无法值守。下次可同派一队作接替。',
 unsafe:'目标在交班时仍未稳控。留意争夺和封锁，再决定是否增援。',
 outside:'接令名单里没有人在圈内报到。下次先看距离，给在途分队留足时间。',
 split:'只核到一条独立线路。再从另一连选队，给另一处信标单独下令。',
 missing:'未核到同一位置、同类的完工工事。下次先看施工进度，交班前不要拆除。',
 unstaffed:'工事已建，附近没有步兵报到。调一个步兵班留守。'};
const squad=slot=>'蓝'+String(slot+1).padStart(2,'0');
export const dutyName=(row,i)=>row.duty15?posts[i]:honours[i].name;
export const exactTime=row=>row.duty15?reviewTime(row.duty15.end/20):'约 '+Math.floor(row.seconds/60)+'′'+String(row.seconds%60).padStart(2,'0')+'″';
export const awardText=(row,i)=>'★'.repeat(chapterStars(row,i));
export function briefDuty(i){
 return `<div class="duty15"><div class="dutyTitle15"><b>附记 · ${posts[i]}</b><span>可选${i<2?'　下章多提级一队':''}</span></div>
  <p>${postsBrief[i]}</p><small>通过得一星。在场 ≥ ${staff(i)} 人、完成附记，各加一星。</small>
  <details><summary>如何安排值守</summary><p>${tips[i]}</p></details></div>`
}
const clocks=t=>(t/20).toFixed(2).replace(/\.00$/,'');
function locate(t,zone,from){
 const at=t/20,time=reviewTime(at);
 if(!Number.isFinite(from)||at<from)return `<time>${time}</time>`;
 const pin=letters[zone]?` data-review-zone="${zone}"`:'';
 return `<button type="button" class="dutyTime15" data-review-at="${at}"${pin} aria-label="回看签令 ${time}">回看 ${time}</button>`
}
function stamp([slot,z,t,n,kind],from){
 const target=letters[z]?letters[z]+' 点':'野外';
 return `<div class="dutyReceipt15">${locate(t,z,from)}
 <span>${kind?target+' · '+tools[kind]+'　'+squad(slot)+' 附近 '+n+' 人':squad(slot)+' → '+target+'　圈内 '+n+' 人'}</span></div>`
}
function counts(row,i){
 if(i===0)return '全连 '+strength(row)+' / 118 人';
 if(i===1)return '稳控 '+row.zones+' / 3 点';
 const roster=[0,1,2].map(k=>strength({groups:row.groups.slice(k*16,k*16+16)}));
 return '一至三连 '+roster.join(' · ')+' 人，每连需 69 人'
}
function retry(row,i,s,won){
 const d=row.duty15;
 if(!won){
  const min=Math.ceil(chapterCapacity(i)*.35);
  if(strength(row)<min)return '在场人数低于 '+min+' 人。下次先看损失，给减员最多的连留一支预备队。';
  if(i===1&&!s.sites?.some(p=>p.built&&p.team===0&&p.anchor==null)&&
   !s.zones.some(p=>p.work?.built&&p.work.team===0&&p.team===0&&!p.contest&&!(p.closed>s.time)))
   return '收官时未核到有效工事。先在已控制的信标旁留步兵，等完工后再守满 15 秒。';
  const gap=chapters[i].seconds-d.best/20;
  if(gap>0&&d.best>0&&!d.partial)return '最长一段还差 '+clocks(20*chapters[i].seconds-d.best)+' 秒。回看 '+reviewTime(d.bestAt/20)+' 附近的争夺或封锁。';
  return chapters[i].tip
 }
 if(d.why!=='done')return miss[d.why]||[
  '未收到 A 点定点令。展开后选 1 至 4 队，右键 A 信标派驻，或点指挥部里的 A。',
  '未见签建记录。打开工事面板，在信标或空地亲自选址施工。',
  '未见定点调令。选中不同连的分队，分别右键两处信标。'
 ][i];
 if(!honours[i].earned(row))return [
  '回执已到，还差 '+(118-strength(row))+' 人。试着让先遣车组接应，其余分队暂缓前出。',
  '工事有人值守。下一次先派分队守第三点，再完成工事。',
  '两处回执已到。再看三个连的在场人数，优先轮换不足 69 人的连。'
 ][i];
 if(strength(row)<staff(i))return '附记达成。还需多保留 '+(staff(i)-strength(row))+' 人才能拿到第三颗星。';
 return ''
}
export function dutyReport(row,i,s,won,from){
 const d=row.duty15;
 if(!d)return '<div class="c13Fine">旧版记录缺少签令明细，按原章标准结算。</div>';
 const earned=won&&honours[i].earned(row);
 const hint=retry(row,i,s,won);
 const status=earned?'达成':won?'待补':'本章未通过';
 return `<div role="group" class="duty15${earned?' dutyEarned15':''}" aria-label="值守复盘">
  <div class="dutyTitle15"><b>${posts[i]} · ${status}</b><span>${counts(row,i)}</span></div>
  <small>${d.partial?'记录内':''}最多稳控 ${d.peak} 点　连续 ${clocks(d.best)} / ${chapters[i].seconds} 秒　${i===1?'签建':'定点'} ${d.signed} 次</small>
  ${d.replies.map(r=>stamp(r,from)).join('')}
  ${!d.replies.length&&d.signed?`<div class="dutyReceipt15">${locate(d.last,d.point,from)}<span>末次${i===1?'签建':'定点'} · ${letters[d.point]||'野外'}</span></div>`:''}
  ${hint?`<p>${hint}</p>`:''}
  ${d.partial?'<small>过程记录不全。按可核对的签令和收官位置验收。</small>':''}
 </div>`
}
export function archiveDuty(row,i){
 const d=row.duty15;
 if(!d)return '<small>原章计星 · 未记录签令明细</small>';
 return `<small>${posts[i]} · ${honours[i].earned(row)?'达成':'待补'}　${d.replies.length?d.replies.map(([slot,z])=>squad(slot)+' / '+(letters[z]||'野外')).join('、'):'未核到在场回执'}</small>`
}
