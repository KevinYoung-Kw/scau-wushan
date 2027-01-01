// SPDX-License-Identifier: MIT
// Solo entry points supply an explicit numeric player seat. A room is
// created from a server-side allowlist with neither seat in the options.
// setup is a visibility/deployment switch shared by both kinds of game.
export function opponentSeat16(config){
 const team=config&&Object.hasOwn(config,'team')?config.team:null;
 return team===0||team===1?1-team:null
}

// The interval is measured in simulation seconds. Only the time between
// command reviews changes. Observation and command budgets stay fixed.
export const reviewSeconds16=level=>level==='easy'?10:level==='hard'?3:5;

// The authority sets this once, outside the public rules and order payload.
// No field means a legacy checkpoint with one shared difficulty. Null means
// two equal seats, even if an offline driver delegates both of them.
export function difficultyFor16(s,t){
 if(s.opponent16!==undefined&&s.opponent16!==t)return 'normal';
 const level=s.rules?.difficulty;
 return level==='easy'||level==='hard'?level:'normal'
}
