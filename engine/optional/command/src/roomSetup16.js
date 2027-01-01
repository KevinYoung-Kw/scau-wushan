// SPDX-License-Identifier: MIT
import {rules,areaTerms,siegeTerms,usesAreaClock,REINFORCE} from './matchRules16.js';
import {headcount,expanded,chapters} from './organization.js';
import {cycle,openFor,rate} from './initiative.js';
import {watchFor} from './watchTime15.js';

export const chapterWeather16=chapter=>['afterrain','rain','dawn'][chapter];

// Only a confirmed first room state ends the solo chapter. A reconnect
// keeps its current view, including any manual lighting selection.
export function clearChapterView16(g){
 if(g.room)return;
 const preset=watchFor(g.storyWatch15)?.name??chapterWeather16(g.s.rules.chapter);
 if(preset&&g.weather===preset)g.weather='clear';
 g.storyWatch15=null
}

// A new room takes the public match choices only. The server assigns seats
// and applies the two players' doctrines independently. Clocks, campaign
// progress, old save terms and current deployment never travel in config.
export function roomSetup16(source){
 const {field,mode,size,exercise,difficulty,operation,pace,roster}=source;
 const config={field,mode,size,exercise,difficulty,
  ...(roster==='battalion'?{roster}:{}),...(operation==='siege'?{operation,pace}:{})};
 const r=rules(config),siege=r.operation==='siege',long=r.pace==='realism';
 const layout=siege?(long?'拟真攻防':'快速攻防'):
  (r.field==='campus'?'全图':'湖区')+(usesAreaClock(r)?'实兵占点':({control:'积分占点',rotate:'轮换',eliminate:'全歼'})[r.mode]);
 const units=expanded(r)?r.armies+(long?' 个加强营':siege?' 个加强连':' 个连')+'，共 '+headcount(r)+' 人':r.size+' 支分队';
 const goal=usesAreaClock(r)?'稳控 '+areaTerms.points+' 点 '+areaTerms.holdTime+' 秒，或开局 '+areaTerms.grace+' 秒后使对方剩余兵力不足 '+areaTerms.minimumPercent+'%。':
  r.mode==='eliminate'?'全歼对方或到时击退数领先。':'目标 '+r.target+' 分。';
 const format=siege?'每区 '+r.sectorTime/60+' 分钟，稳固 '+r.holdTime+' 秒。蓝方初始 '+siegeTerms(r.pace).capacity+' 票，补员不返票。':
  '时限 '+r.limit/60+' 分钟，'+goal+(r.stock?'每方可补员 '+r.stock+' 次。':'双方均无补员。');
 const note=source.chapter!=null?'单人章节进度不带入房间。':'';
 return {request:{type:'create',config},summary:note+layout+'，每方 '+units+'。'+format}
}

// The manual describes the current match, including a resumed save's own
// values. Bonus windows and simultaneous front orders are separate features.
export function matchGuide16(s,touch){
 const r=s.rules,c=chapters[r.chapter],{points,holdTime,minimumPercent,grace}=areaTerms;
 if(s.battle){
  const mission='蓝方从西向东逐区推进，每区基础时限 '+r.sectorTime/60+' 分钟。夺点后稳固 '+r.holdTime+
   ' 秒，争夺暂停，失守清零。蓝方稳固 I 点获胜。任一区超时或蓝方兵力票归零，红方获胜。';
  const extra=siegeTerms(r.pace);
  return {mission:mission+(extra.overtime?'终点仍有蓝方有效争夺、推进或稳固时，可加时一次，最多 '+extra.overtime+' 秒。连续 '+extra.interruption+' 秒未能维持即结束。':'')}
 }
 const timed=usesAreaClock(r),lines=r.field==='campus'&&r.mode==='control';
 let mission;
 if(c)mission=c.goal+'。'+c.tip+'开局 '+grace+' 秒后，蓝方剩余兵力不足 '+minimumPercent+'% 或超时未完成任务即败。';
 else if(timed)mission='连续稳控 '+points+' 处据点 '+holdTime+' 秒，或开局 '+grace+' 秒后令对方在场兵力不足 '+minimumPercent+'% 即胜。争夺或封锁中的据点不计入稳控。到时按有效控点数和在场兵力比例裁决。';
 else if(r.mode==='eliminate')mission='令对方分队全部退出或到时击退数领先即胜。击退数相同时，在场分队较多的一方获胜。';
 else mission=(r.mode==='rotate'?'只有高亮据点计分，每 '+r.rotation+' 秒轮换。':s.zones.length+' 处据点各每秒积 1 分，争夺时暂停计分。')+
  '先得 '+r.target+' 分获胜。到时积分相同，依次比较击退数和在场分队数。';
 mission+='时限 '+r.limit/60+' 分钟。'+(r.stock?'每方可补员 '+r.stock+' 次，分队退出后 '+REINFORCE+' 秒返回。':'双方均无补员。');
 if(!lines)return {mission};
 const bonus=timed?'':'从己方起点每多连一处无争夺据点，额外 +0.5 分/秒。每 '+cycle+' 秒一轮，最后 '+openFor+' 秒控制指定目标每秒额外 +'+rate+' 分。';
 const order=(touch?'点「更多 → 全军分线」':'按 U ')+'下令全军分线推进。选连后点「战线」中的「增援」，接替该线任务。'+bonus;
 const support=(touch?'在「战线」中派所选部队临时增援。':'按 O 派所选部队临时增援，再按 O 撤回。')+
  '已签发计划的分队自动跳过。每 '+cycle+' 秒有一次保障机会，'+(r.stock?'可为最多 4 支待补分队缩短 10 秒，或':'')+
  '让等待最久的飞机最多提前 20 秒整备。未用机会不累计。';
 return {mission,order,support}
}
