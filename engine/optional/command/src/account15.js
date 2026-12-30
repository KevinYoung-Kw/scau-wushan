// SPDX-License-Identifier: MIT
// Only public score data and the current seat's filtered ledger are used.
// Never count opponents from the roster, even at the end of a match.
const count=x=>Number.isSafeInteger(x)&&x>=0;

export function account15(s){
 const b=s.battle;
 if(!b||!count(b.tickets))return null;
 const {tickets,spent,capacity,phase,bonus}=b,ledger=b.ledger;
 const low=count(capacity)&&tickets<=capacity/4;
 // A simultaneous final loss can exceed the remaining tickets. At zero the
 // amount granted cannot be recovered by reversing a clamped subtraction.
 const paid=count(spent)&&count(capacity)&&tickets>0?tickets+spent-capacity:null;
 const sums=paid!=null&&paid>=0?'初始 '+capacity+' ＋ 实补 '+paid+' − 损失 '+spent+' ＝ '+tickets+' 票':
  count(spent)?'蓝方累计损失 '+spent+' 人':'每损失 1 人扣 1 票';
 const notes=tickets?'本区再损失 '+tickets+' 人，蓝方即败。':'兵力票已耗尽。';
 const next=phase===4?'最后一区不再补票。':
  count(bonus)&&count(capacity)?'突破本区最多补 '+bonus+' 票，上限 '+capacity+' 票。':'';
 const field=ledger&&['field','arrived','due','reserve','losses'].every(k=>count(ledger[k]))?ledger:null;
 const own=field?[['在场',field.field],['累计损失',field.losses],['待入场',field.due],['补员池',field.reserve]]:[];
 const flow=field?'累计入场 '+field.arrived+' 人，含补员。'+
  (field.admissionPending>0&&count(field.nextReleaseIn)?'下一批名额在 '+field.nextReleaseIn+' 秒后开放。':'待入场和补员均不增加兵力票。'):'';
 return {tickets,low,sums,notes,next,own,flow}
}

export function drawAccount15(root,s,team){
 const a=account15(s);
 if(!a){root.replaceChildren();return}
 if(!root.firstElementChild){
  root.innerHTML='<section><strong></strong><p></p><p></p></section>'+
   '<section><strong></strong><dl>'+Array(4).fill('<div><dt></dt><dd></dd></div>').join('')+'</dl><p></p></section>'
 }
 const put=(e,t)=>{if(e.textContent!==t)e.textContent=t};
 const [score,own]=root.children;
 score.classList.toggle('low',a.low);
 put(score.children[0],'蓝方兵力票　'+a.tickets);
 put(score.children[1],a.sums);put(score.children[2],a.notes+a.next);
 own.hidden=!a.own.length;
 if(own.hidden)return;
 put(own.children[0],(team?'红方':'蓝方')+'兵力　·　人');
 for(let i=0;i<a.own.length;i++){
  const el=own.children[1].children[i],[name,value]=a.own[i];
  put(el.firstChild,name);put(el.lastChild,String(value))
 }
 put(own.children[2],a.flow)
}
