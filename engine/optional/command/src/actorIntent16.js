// SPDX-License-Identifier: MIT
import {AT_QUEUE,AT_WATCH,MAKING_ROOM,marchSignal} from './marchSignals15.js';

// A decision stores only a value. Activating a route, entering cover or
// interrupting a march never retains another soldier or a hidden contact.
export const Intent=Object.freeze({
 evade:'e',build:'w',runner:'b',aid:'h',coverFire:'a',aim:'t',shift:'s',
 support:'p',bound:'d',shelter:'c',peek:'k',post:'G',observe:'H',
 search:'n',route:'R',trail:'T',follow:'m',return:'J',gap:'D',file:'L',march:'M',
 form:'P',skirt:'S',blocked:'B'
});

// A seat receives one printable byte per original slot. Reasons describe the
// actor's own decision. No target, contact, destination or timings are sent.
const reasons={
 F:'已开火，正在掩护队友推进',f:'已经开火',
 e:'收到危险警报，优先避险',
 w:'受命参与工事施工',b:'受命接入信标',h:'受命前往救护伤员',
 a:'瞄准并掩护队友推进',t:'已瞄准，等待射击时机',
 s:'调整观察和射击位置',p:'留在原位掩护队友',d:'趁队友掩护分段推进',
 c:'前往选定的掩体',l:'已到掩体，保持隐蔽',
 k:'在掩体边缘观察',K:'前往掩体边缘观察',
 y:'侧移给队友让出通路',o:'借旁侧空位绕行归队',
 q:'前往个人等候位置，避开通道',Q:'已到等候位置，等待通行',
 g:'已到个人警戒位，观察周围',G:'前往个人警戒位',
 v:'绕过车辆，保持通行间距',n:'正寻找可通行的归队路线',
 R:'沿个人绕行路线归队',T:'沿班组走过的路线归队',m:'跟随本班通过的路线前进',J:'离队较远，正赶回本班',
 A:'归队受阻，缩短跟进间距',D:'正通过窄口跟上本班',L:'经过狭窄路段，按纵队跟进',
 M:'跟随班组，调整个人间距',P:'正在返回个人队形位置',
 S:'前方受阻，尝试就近绕行',B:'暂时没有可走的方向，等待重新选路',
 H:'留在原地观察',C:'降低姿态通过接敌区'
};

function reasonCode(u,m,now){
 if(m.flash>now)return m.role===1?'F':'f';
 const intent=m.intent16;
 // The live signals can change between two decisions. A pre-R16 save
 // without a decision still has all seven pose fields for the older UI.
 if(m.avoid)return Intent.evade;
 if(m.work)return Intent.build;
 if(m.runner)return Intent.runner;
 if(m.help)return Intent.aid;
 if(m.relocating)return Intent.shift;
 if(m.aiming)return m.role===1?Intent.coverFire:Intent.aim;
 if(m.role===1)return Intent.support;
 if(m.role===2)return Intent.bound;
 if(m.cover?.peek)return m.cover.peek.ready?'k':'K';
 if(m.cover)return m.cover.arrived?'l':'c';
 const signal=marchSignal(u,m,now);
 if(signal===MAKING_ROOM)return m.rejoining?'o':'y';
 if(signal===AT_QUEUE)return (m.x-m.tx)**2+(m.z-m.tz)**2<.5**2?'Q':'q';
 if(signal===AT_WATCH)return 'g';
 if(m.crawling)return 'C';
 if(m.passing16)return 'v';
 if(m.rejoining){
  if(m.requestAt||intent===Intent.search)return Intent.search;
  if(m.sentry16?.until>=now)return 'o';
  if(m.recover16)return 'A';
  if(!intent&&m.returnPath?.length)return Intent.route
 }
 if(m.post?.arrived)return Intent.observe;
 return intent||'-'
}

export function packIntent16(u,now){
 if(u.dead||u.out||!u.men)return '';
 let codes='';
 for(const m of u.men)codes+=m?.hp?reasonCode(u,m,now):'-';
 return codes
}

export function actorReason16(row,j,team){
 if((team!==0&&team!==1)||!row||row.t!==team||row.hidden||row.dead||row.out||
    !Number.isInteger(j)||j<0||j>=row.cap||typeof row.intent16!=='string')return '';
 return reasons[row.intent16[j]]||''
}
