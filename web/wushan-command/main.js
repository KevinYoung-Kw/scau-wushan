import {campusSpawns,isCampus} from './battlefield.js';
import {unpackCampus} from './campusCodec.js';
import * as T from 'three';
import {warm} from './warm.js';
import {World} from '../../kernel/world'
import {ready} from '../../kernel/physics'
import {View} from '../../view/scene'
import {assets} from '../assets'
import {status,handOver} from '../arrival'
import {play} from './play.js'
import './command.css'
import {initial,menu} from './commanders.js'
const mark=label=>{if(new URLSearchParams(location.search).has('perf'))performance.mark('wushan:'+label)};
async function boot(){
 mark('launch');
 const config=initial()||await menu();
 mark('configure');
 const bin=async name=>{const r=await fetch('/'+name);if(!r.ok)throw Error(name+' 加载失败');return new Uint8Array(await r.arrayBuffer())};
 const [data,raw,nav,paths]=await Promise.all([assets(),bin('campus.dat'),bin('foot-campus.bin').catch(e=>{console.warn(e);return null}),bin('path.bin'),ready()]);
 const bytes=unpackCampus(raw);
 mark('assets');
 status(83,'装配原版场景');
 const world=new World(data.def,false);
 world.request({type:'time',hour:10.4});
 mark('world');
 const canvas=document.getElementById('view');
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();status(99,'图形上下文已中断，正在尝试恢复，或请刷新页面')});
 canvas.addEventListener('webglcontextrestored',()=>{status(100,'图形上下文已恢复');location.reload()});
 const view=new View(world,canvas,data,false);
 mark('view');
 const [x,z]=isCampus(config)?campusSpawns(config)[config.team*config.size+1]:[-662,-131];
 await Promise.all([view.player.ready,view.landscape.prime([x,6,z])]);
 mark('prime');
 status(87,'准备三维战区');
 addEventListener('resize',()=>view.resize());
 mark('warmup');
 const start=await play({config,T,view,world,bytes,nav,paths});
 mark('units');
 const frame=()=>new Promise(r=>requestAnimationFrame(()=>r()));
 await frame();await frame();
 try{await warm(view,start.drawOnce,status,mark)}catch(e){console.warn('Warmup failed, use normal draw',e);start.drawOnce()}
 mark('rendered');
 status(98,'载入战区细节');
 await Promise.race([view.landscape.settle(),new Promise(r=>setTimeout(r,4300))]);
 mark('settled');
 start();handOver(true);const bootEl=document.getElementById('boot');if(bootEl)bootEl.hidden=true;requestAnimationFrame(()=>mark('firstFrame'))
}
boot().catch(e=>{console.error(e);status(1,'加载失败 · '+e.message)})
