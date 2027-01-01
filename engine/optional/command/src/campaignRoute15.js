// SPDX-License-Identifier: MIT
import {chapters,complement} from './organization.js';
import {validBook,choose,choices,muster,strength,veterans} from './campaign13State.js';
import {archiveDuty,exactTime,awardText} from './campaign13Debrief.js';
import {configFor} from './campaign13Journal.js';

// Regenerate a completed chapter only from its signed predecessors. The
// original outcome is kept separate for comparison and is never an input
// to the simulation. All descendants inherit the no-write marker.
function detached(point,archive){
 const config=configFor(point);
 if(!config)return null;
 config.campaignPractice15=true;
 if(archive&&validBook(archive))config.campaignBaseline15=structuredClone(archive);
 return config
}
export function practiceChapter(book,index,route){
 if(!validBook(book)||!Number.isInteger(index)||index<0||index>=book.rows.length)return null;
 const point={...book,rows:structuredClone(book.rows.slice(0,index))};
 if(route!=null){
  if(!index||!choices.includes(route))return null;
  point.rows.at(-1).choice=route
 }
 return detached(point,book)
}
export function continuePractice(config,result,route){
 if(config.campaignPractice15!==true||!validBook(result)||result.id!==config.campaign13?.id||
   result.rows.length!==config.campaign13.rows.length+1)return null;
 const next=choose(result,route);
 return next?detached(next,config.campaignBaseline15):null
}

const routes={bus:'接人归队',relay:'运送器材'};
export function archivePanel(book){
 if(!book?.rows.length||!validBook(book))return '';
 return '<details class="c15Archive"><summary>重演已完成章节 · 比较整补方案</summary>'+
  '<p>回到原章开头，可沿用当时的整补方案或改走另一条路线。重演和后续推演均不改值班簿。</p>'+
  book.rows.map((row,i)=>{
   const original=book.rows[i-1]?.choice;
   const options=i?[original,original==='bus'?'relay':'bus']:[null];
   return `<div class="archiveRow15"><b>${chapters[i].name}<span>${awardText(row,i)}</span></b>${options.map((choice,k)=>{
    const start=muster(practiceChapter(book,i,choice).campaign13);
    const title=i?(k?'改选':'原选')+' · '+routes[choice]:'按原编制重演';
    return `<button type="button" data-campaign15-practice="${i}"${choice?' data-route="'+choice+'"':''}
     aria-label="重演${chapters[i].name}，${title}，${strength(start)} 人，物资 ${start.supply}">
     <strong>${title}</strong><span>${strength(start)} 人 · 物资 ${start.supply}</span></button>`
   }).join('')}${archiveDuty(row,i)}</div>`
  }).join('')+'</details>'
}

// A veteran squad carries its own slot and people. A newly added company
// is reported separately so reinforcement never looks like resurrection.
export function handover(previous,start){
 const prior=previous.groups.length,added=start.groups.slice(prior).reduce((n,[p])=>n+p,0);
 const replenished=strength(start)-added-strength(previous);
 const missing=start.groups.reduce((n,[p],i)=>n+complement(i)-p,0);
 return `<div class="carry15">上章在场 ${strength(previous)} 人 · 原编补入 ${replenished} 人 · 新连报到 ${added} 人${missing?' · 尚缺 '+missing+' 人':''}。
  章末物资 ${previous.supply}，本章配发 ${start.supply}。${previous.choice==='relay'?'含折入余料 '+Math.min(20,Math.floor(previous.supply/4))+'。':''}</div>`
}

export function comparePractice(config,row,won=true){
 const book=config.campaignBaseline15,i=config.campaign13.rows.length;
 if(!validBook(book)||book.id!==config.campaign13.id||!book.rows[i])return '';
 const old=book.rows[i];
 const pair=(name,a,b)=>`<span>${name} <b>${a} → ${b}</b></span>`;
 return `<div class="practiceStats15"><strong>原章记录 → 本次推演</strong>
  ${pair('用时',exactTime(old),exactTime(row))}${pair('星级',awardText(old,i),won?awardText(row,i):'未通过')}
  ${pair('在场',strength(old),strength(row))}${pair('老练分队',veterans(old),veterans(row))}
  ${pair('工程余料',old.supply,row.supply)}${pair('稳控点',old.zones,row.zones)}
  ${pair('最多稳控',old.duty15?.peak??'—',row.duty15?.peak??'—')}${pair('有效回执',old.duty15?.replies.length??'—',row.duty15?.replies.length??'—')}</div>`
}
