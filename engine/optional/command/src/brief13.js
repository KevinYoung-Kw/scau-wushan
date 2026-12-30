// SPDX-License-Identifier: MIT
import {stages,stepName} from './breakthrough.js';
import {headcount} from './organization.js';
import {touchHints} from './dom.js';
import './dialog13.css';

// Everything on the briefing is public match configuration, not an AI
// prediction or a second copy of the player's actual deployments.
export function siegeBrief(s,team){
 const r=s.rules,b=s.battle,long=r.pace==='realism',seat=team?'红方防守':'蓝方进攻';
 const spot=stages.map((ids,i)=>'<li><small>0'+(i+1)+'</small><b>'+stepName[i]+'</b><span>'+ids.map(k=>'ABCDEFGHI'[k]).join('　')+'</span></li>').join('');
 const item=(v,txt)=>'<div><b>'+v+'</b><small>'+txt+'</small></div>';
 const touch=touchHints(),ledger=b.ledger,assigned=headcount(r).toLocaleString('zh-CN');
 const present=ledger?'<div class="briefMuster15">'+item(ledger.field+' 人','我方在场')+item(ledger.due+' 人','等待入场')+item(ledger.reserve+' 人','预备补充')+'</div>':'';
 const first=stages[0].map(i=>'ABCDEFGHI'[i]+' '+s.zones[i].name).join('、');
 return '<div id="brief13" data-side="'+team+'">'+
 '<header><div><small>分区攻防　/　西门 → 启林南操场</small><h2>'+(team?'坚守华山':'向东突破')+'</h2></div>'+
 '<button id="reverseSide" title="对调进攻方与防守方">'+seat+'　⇄</button></header>'+
 '<div class="pace13"><button id="paceQuick" aria-pressed="'+!long+'">快速 <small>可调速</small></button>'+
 '<button id="paceLong" aria-pressed="'+long+'">拟真 <small>实时 1×</small></button></div>'+
 '<div class="facts13">'+item(assigned+' 人','每方编制')+item((r.sectorTime/60)+' 分钟','每区基础时限')+item(b.capacity+' 票','蓝方初始兵力票')+item(r.holdTime+' 秒','单点稳固时间')+'</div>'+
 '<ol>'+spot+'</ol>'+present+
 (team&&!long?'<p>首批 123 人分两处入场。3 个侦察班共 27 人在华山，96 人从启林向西行进。</p>':'')+
 '<p class="briefGoal">'+(team?'守住本区任一点直至超时，或耗尽蓝方兵力票。':'先稳固 '+first+'，再逐区向东攻至 I 点。超时或票数耗尽即败。')+'</p>'+
 '<p>争夺暂停计时，失守清零。稳固后不能夺回。蓝方每损失 1 人扣 1 票。</p>'+
 '<details><summary>梯队、补票与时限</summary><p>每方编制为计划人数，按梯队分批入场。蓝方'+(b.grants?.some(x=>x!==b.grants[0])?'突破前四区依次最多补 '+b.grants.join(' / ')+' 票':'突破前四区时，每区最多补 '+(b.grants?.[0]??b.bonus)+' 票')+'，余票上限 '+b.capacity+'，超出部分不结转。'+(b.defence?'红方到各区为止累计最多入场 '+b.defence.join(' / ')+' 人。':'')+
 '累计节省时间按 15 秒结转，'+(long?'每区最多 4 分钟。':'第二区最多 3 分钟，第三区起每区最多 '+r.sectorTime/60+' 分钟。')+'常规总时限 '+stages.length*r.sectorTime/60+' 分钟。'+
 (long?'':'终点到时，蓝方仍在圈内有效争夺、推进或稳固，可加时一次，最多 60 秒。连续 3 秒未能维持即结束。')+'</p></details>'+
 '<p class="briefHelp">'+(touch?'点部队，再点底栏目标派兵。':'选部队，点底栏目标派兵，右键地面机动。')+'自动协同中可单独接管分队。</p>'+
 '<div class="cutStart15"><button id="firstShot15" aria-describedby="openingNote15">切入交火</button><small id="openingNote15">从开局推演到己方步兵开火后暂停。最多推演 5 分钟，计时和损失照算。</small></div>'+
 '<footer><button id="allSectors">全线图'+(touch?'':'　O')+'</button><button class="primary" id="back">手动部署</button><button id="siegeGo">协同开战</button></footer></div>'
}
