// Run in a dedicated, disposable PR #54 market host. No public upload or
// change to the campus repository. Keep the stock, fail-closed approval step.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {createRequire} from 'node:module';
const root=process.cwd(),here=path.dirname(fileURLToPath(import.meta.url)),source=path.dirname(here);
const sourceEngine=path.resolve(process.argv[2]||'../engine');
const statics=path.resolve(sourceEngine,'../site');
const req=createRequire(path.join(root,'package.json'));
const read=p=>fs.readFileSync(p,'utf8'),write=(p,x)=>fs.writeFileSync(p,x);
const stage=path.join(root,'optional/wushan-command');
if(!fs.existsSync('../.wushan-market-stage')||fs.existsSync('../.git')||!fs.existsSync('scripts/market.mjs')||!fs.existsSync('src/app/extraApi.ts'))throw Error('Use an isolated market staging engine (PR #54)');
const {publishLocalCatalog}=await import(pathToFileURL(path.join(root,'scripts/market.mjs')));
const configFile=fs.readdirSync('dist/worlds/campus/maps').find(n=>/^campus[.].*[.]json$/.test(n));
const world=JSON.parse(read('dist/worlds/campus/maps/'+configFile)).version;
if(!world)throw Error('Build the unmodified campus world first');
const same=(a,b)=>fs.readFileSync(a).equals(fs.readFileSync(b));
if(!same('../campus-all.bin',path.join(statics,'campus-all.bin')))throw Error('World geometry changed; rebake physics and infantry together');
fs.mkdirSync(path.join(stage,'market'),{recursive:true});
for(const name of fs.readdirSync(source))if(/\.(css|js)$/.test(name)&&name!=='main.js'&&name!=='host.js')fs.copyFileSync(path.join(source,name),path.join(stage,name));
for(const name of ['manifest.json','cover.svg','entry.js'])fs.copyFileSync(path.join(here,name),path.join(stage,'market',name));
const esbuild=req('esbuild');
// ExtraHost.gfx must provide the same THREE classes as the host canvas.
// Add only the missing named re-exports to this build of its graphics adapter.
const graphics='src/app/extraGraphics.ts',tag='// Wushan Command / shared renderer exports';
const api=read(graphics).split(tag)[0].trimEnd()+'\n';
const imports=new Set(['DataTextureLoader','DataUtils','FloatType','HalfFloatType','LinearFilter','LinearSRGBColorSpace']);
for(const name of fs.readdirSync(stage))if(name.endsWith('.js')){
 for(const [,k] of read(path.join(stage,name)).matchAll(/\bT\.(\w+)/g))imports.add(k)
}
const exposed=api.match(/export\s*\{([^}]+)\}\s*from 'three'/)[1].split(',').map(v=>v.trim());
const all=[...imports].sort(),more=all.filter(k=>!exposed.includes(k));
write(graphics,api+'\n'+tag+'\nexport {'+more.join(',')+"} from 'three'\n");
// The host captures keydown before the Shadow DOM. Respect native editing in
// this activity's controls (room code, time, dropdowns) without forwarding
// their keystrokes to the roaming avatar. Escape still goes to the activity.
const bag='src/app/backpack.ts',inputMark='// Wushan Command / native form fields';
const original=read(bag);
if(!original.includes(inputMark)){
 const marker='      if(!installed?.session.key(e)&&!shown)return';
 if(!original.includes(marker))throw Error('Unexpected backpack keyboard adapter');
 write(bag,original.replace(marker,[
  '      '+inputMark,
  '      const field=e.composedPath()[0]',
  "      if(shown&&key!=='Escape'&&e.target instanceof HTMLElement&&e.target.classList.contains('wsc-root')&&panel.contains(e.target)&&",
  '        (field instanceof HTMLInputElement||field instanceof HTMLSelectElement||field instanceof HTMLTextAreaElement)){',
  '        e.stopImmediatePropagation();return',
  '      }',marker
 ].join('\n')))
}
const plugin={name:'reuse-view',setup(build){
 build.onResolve({filter:/^three$/},()=>({path:'host-gfx',namespace:'host'}));
 build.onLoad({filter:/.*/,namespace:'host'},()=>({loader:'js',contents:'const {'+all.join(',')+'}=__hostGfx; export {'+all.join(',')+'}'}))
}};
const out=await esbuild.build({entryPoints:[path.join(stage,'market/entry.js')],plugins:[plugin],bundle:true,platform:'browser',minify:true,write:false,
 format:'iife',target:'es2022',globalName:'__WushanCommand',charset:'utf8',outfile:'command.js',legalComments:'eof'});
const entry=out.outputFiles.find(f=>f.path.endsWith('.js')).text;
const sheet=out.outputFiles.find(f=>f.path.endsWith('.css')).text.replace(/\bbody\s*\{/g,'.wsc-surface{')+
'.wsc-surface,#game,#view,#overlay{position:absolute;inset:0;width:100%;height:100%;overflow:hidden}#overlay{pointer-events:none}#opening{position:absolute;inset:0;z-index:220;display:grid;place-items:center;color:#beedff;background:#0d2331;margin:0}#campusExit{position:fixed;z-index:245;right:var(--edge);top:104px;background:#101e2bf5;color:#d7eaf6;padding:7px 12px}.wsc-surface:has(#prep) #campusExit,.wsc-surface:has(#opening) #campusExit{top:15px}.wsc-surface:has(#game.cinematic,#journal:not([hidden]),#modal:not([hidden]),#planSheet:not([hidden])) #campusExit{display:none}@media(max-width:740px){#campusExit{top:84px;right:auto;left:45%;padding:6px}}';
const style='body.campus-extra:has(.wsc-shell) #game > #hud{visibility:hidden}#campus-bag .bag-panel.wsc-shell{padding:0;display:block;overflow:hidden;background:transparent}#campus-bag .wsc-root{position:absolute;inset:0;pointer-events:auto}';
const files={};
function add(name,file,type,compress){
 const raw=fs.readFileSync(file);
 const data=compress?gzipSync(raw,{level:9}):raw;
 files[name]=[compress?1:0,data.toString('base64'),type];
 console.log(name,raw.length,data.length)
}
for(const name of ['campus.dat','foot-campus.bin','path.bin','radar.webp'])add(name,path.join(statics,name),name.endsWith('.webp')?'image/webp':'application/octet-stream',!name.endsWith('.webp'));
for(const name of fs.readdirSync(path.join(source,'assets')).sort())add(name,path.join(source,'assets',name),name.endsWith('.webp')?'image/webp':name.endsWith('.air')?'application/octet-stream':'image/vnd.radiance',!name.endsWith('.webp'));
add('fog.worker.js',path.join(sourceEngine,'dist/worlds/campus/fog.worker.js'),'text/javascript',true);
const module='export function activate(host){const __hostGfx=host.gfx;\n'+entry+'\nreturn __WushanCommand.launch(host,'+JSON.stringify(files)+','+JSON.stringify(sheet)+')}';
const notice=['五山兵棋 R5 · 本地试验版。校园、世界数据及原始地图遵循宿主 NOTICE.txt。© OpenStreetMap contributors, ODbL.',
 'Asphalt 01 / Charlotte Baglioni and Dario Barresi, CC0 https://polyhaven.com/a/asphalt_01',
 'Park Parking / Andreas Mischok, CC0 https://polyhaven.com/a/park_parking',
 ...['GROVE.md','INFANTRY.md','FRAGMENTS.md','AIRCRAFT.md','aircraft/COPYING'].map(n=>read(path.join(source,n))),
 ...['three','three-mesh-bvh'].map(n=>read(path.join(sourceEngine,'node_modules',n,'LICENSE')))].join('\n\n');
const copy=path.resolve('../wushan-command-r5.wspack');
publishLocalCatalog([{manifest:path.join(stage,'market/manifest.json'),world,module,style,notice,cover:path.join(stage,'market/cover.svg'),copy}]);
console.log(world,copy);
