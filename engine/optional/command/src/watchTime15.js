// SPDX-License-Identifier: MIT
// The three exercise briefings and the sky share the same watch clock.
// Overrides only change the presentation, never the engine or the host.
const watches=[
 {name:'watchStorm',minutes:17,title:'暴雨',rain:.82},
 {name:'watchRain',minutes:166,title:'阵雨',rain:.40},
 {name:'watchFirst',minutes:332,title:'雨停',rain:0}
];
export const watchFor=chapter=>Number.isInteger(chapter)?watches[chapter]:null;
export const byWatch=name=>watches.find(a=>a.name===name);
export function watchLabel(chapter,t=0){
 const q=watchFor(chapter);if(!q)return '';
 const at=q.minutes+Math.floor(t/60);
 const two=n=>String(n).padStart(2,'0');
 return two(Math.floor(at/60)%24)+':'+two(at%60)+' '+q.title
}
