import {physics} from './physical.js';
import {installInfantry} from './infantry.js';
import {exercise} from './sim.js';
import {matchEngine} from './match13.js';
import {packView} from './simulationChannel.js';

let B,engine,version;
const base=[];
self.onmessage=({data})=>{
 const {id,gen,op}=data;
 try{
  const start=performance.now();
  if(op.kind==='start'){
   if(!B){
    const P=physics(op.bytes,op.paths);
    if(op.nav)installInfantry(P,op.nav);
    B=exercise(P)
   }
   base.length=0;version=gen;engine=matchEngine(B,op.config,op.restore);
  }
  if(version!==gen)return;
  const result=engine.perform(op);
  if(data.compact&&result.view){
   const at=performance.now(),packed=packView(result.view,base);
   postMessage({id,gen,...result,packed,packMs:performance.now()-at,workMs:performance.now()-start},[packed.buffer])
  }else postMessage({id,gen,...result,workMs:performance.now()-start})
 }catch(err){
  postMessage({id,gen,error:String(err.stack||err)})
 }
}
