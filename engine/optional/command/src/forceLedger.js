import {headcount} from './organization.js';

// Establishment is the number of assigned slots. Replacements are people,
// tickets are the attacker's loss budget. Only actual entry spends a place.
export function forceLimit(s,t){
 const b=s.battle;
 return (t===1&&b.defence)?b.defence.at(-1):headcount(s.rules)*(1+s.rules.cycles)
}
// Release only the increase in the defender's cumulative allowance. Slots
// unused in earlier sectors are immediately available. The phase timestamp
// lives on the saved simulation clock, so pausing or restoring never advances
// it. Loads without a timestamp finish the current phase under their old cap.
const opening=120,batch=30,interval=5;
function elapsed(s){
 return Math.max(0,Math.round((s.time-s.battle.phaseStartedAt)*1e6)/1e6)
}
export function admissionLimit(s,t){
 const b=s.battle;
 if(!t||!b.defence)return forceLimit(s,t);
 const cap=b.defence[b.phase];
 if(!b.phase||s.rules.pace!=='realism'||!Number.isFinite(b.phaseStartedAt))return cap;
 const released=b.defence[b.phase-1]+opening+batch*Math.floor(elapsed(s)/interval);
 return Math.min(cap,Math.max(b.arrived[t],released))
}
export function mayReplace(s,u){
 if(!s.battle)return true;
 const b=s.battle,t=u.t;
 return (u.cycles||0)<s.rules.cycles&&b.reserves[t]>=u.cap&&b.arrived[t]+u.cap<=forceLimit(s,t)
}
export function ledger(s,t){
 const b=s.battle,establishment=headcount(s.rules),limit=forceLimit(s,t),arrived=b.arrived[t];
 let field=0,due=0;
 for(const u of s.u)if(u.t===t&&!u.out){
  if(!u.dead)field+=u.people;
  else due+=u.cap
 }
 // A timed defence can have more formations on standby than later stages
 // will admit. Do not present those mutually exclusive slots as extra people.
 due=Math.min(due,Math.max(0,limit-arrived));
 const reserve=Math.max(0,limit-arrived-due);
 const released=admissionLimit(s,t),admission=Math.max(0,released-arrived);
 const report={establishment,limit,field,losses:Math.max(0,arrived-field),due,reserve,arrived,admission};
 if(t&&b.defence&&released<b.defence[b.phase]){
  report.admissionPending=b.defence[b.phase]-released;
  const next=1+Math.floor((released-b.defence[b.phase-1]-opening)/batch);
  report.nextReleaseIn=Math.max(1,Math.ceil(next*interval-elapsed(s)))
 }
 return report
}
