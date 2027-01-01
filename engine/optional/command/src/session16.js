// SPDX-License-Identifier: MIT
import {openMatch} from './match13.js';
import {makeRecord} from './chronicle15.js';

// The lobby, a mid-game reset and the replay desk use the same entry.
// Create a world once or attach a checkpoint. Never run a new opening
// just to get a view for the HUD before immediately replacing it.
export function openSession(B,choice,defaults={}){
 const game=choice.entry==='resume13'?choice.resume:null;
 if(choice.entry==='resume13'&&!game?.world)throw Error('无法读取此版本存档');
 const config=game?game.rec.config:{...choice,
  doctrine:choice.doctrine||defaults.doctrine||'balanced',
  exercise:choice.exercise||defaults.exercise||'standard'};
 const {s,team,track}=openMatch(B,config,game?.world);
 return {s,team,track,view:B.perspective(s,team),rec:game?.rec||makeRecord(config),game}
}
