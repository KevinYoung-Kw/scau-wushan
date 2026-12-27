// Run this only in the disposable build copy of the upstream five-hills engine.
const fs=require('node:fs'),path=require('node:path');
const here=__dirname,root=process.cwd();
const write=(p,s)=>fs.writeFileSync(p,s);
const read=p=>fs.readFileSync(p,'utf8');
const patch=(file,a,b)=>{let s=read(file);if(s.includes(b))return;if(!s.includes(a))throw Error('Unrecognised engine revision: '+file);write(file,s.replace(a,b))};
if(!fs.existsSync('../.wushan-demo-stage')||fs.existsSync('../.git'))throw Error('Use a separate engine staging directory');
if(process.argv.includes('--assets')){
 // The standalone exercise ships neither rhythm tracks nor ambient audio.
 patch('scripts/build.mjs','for(const {rhythm} of def.entities)','for(const {rhythm} of [])');
 patch('scripts/build.mjs',"const {banks:audioFiles}= (await import('./audio/pack.ts')).gameAudio()","const audioFiles=[]");
 patch('src/view/scene.ts','this.landscape?.focus(pivot,(first||this.witness||this.orbit)?0:framingRadius)','if(this.commandFocus)this.landscape?.focus(this.commandFocus,this.commandFocus[3]);else this.landscape?.focus(pivot,(first||this.witness||this.orbit)?0:framingRadius)');
 patch('src/view/campus.ts','software?[143,49,16]:compact?[170,64,21]:[240,90,31]','software?[228,75,24]:compact?[224,85,25]:[310,132,45]');
 patch('src/view/scene.ts','54,1,.055,330','54,1,.055,405');
 patch('src/view/lighting/rangeFog.ts','const reach=Math.min(terrain,forest)','const reach=Math.max(terrain*.89,Math.min(terrain,forest))');
 patch('src/view/lighting/rangeFog.ts','veil.set(density,1.53*.68/terrain,1.53*1.24/reach,1/reach)','veil.set(Math.min(.0025,density),.45/terrain,1.72/reach,1/reach)');
 patch('src/view/lighting/rangeFog.ts','smoothstep(.73,1.06,d*veil.w)','smoothstep(.58,1.03,d*veil.w)');
 // Launch the original asset pipeline using a minimal bootstrap, with no playthrough or desktop controls.
 write('src/app/index.ts',"import './assets';import '../view/scene';import '../kernel/world';");
}
if(process.argv.includes('--bundle')){
 patch('src/app/assets.ts',"export const mapId=params.get('map')||", "export const mapId=params.get('world')||");
 // Preserve the original lakes in elevated command views.
 patch('src/view/water/index.ts','const reach=software?139:compact?175:238','const reach=software?320:compact?350:405');
 const dest='dist/worlds/campus/',esbuild=require(path.join(root,'node_modules/esbuild'));
 const src='src/app/bingqi';fs.mkdirSync(src,{recursive:true});
 for(let f of fs.readdirSync(here))if(/\.(js|css)$/.test(f))fs.copyFileSync(path.join(here,f),src+'/'+f);
 if(fs.existsSync(path.join(here,'assets')))fs.cpSync(path.join(here,'assets'),dest,{recursive:true});
 let html=read(dest+'index.html'),m=html.match(/<script type="application\/json" id="wushan-build">.*?<\/script>/s);
 if(!m)throw Error('No campus build');
 const out=esbuild.buildSync({inject:['src/adapters/campusView.ts'],entryPoints:[src+'/main.js'],bundle:true,platform:'browser',format:'iife',target:'es2022',charset:'utf8',minify:true,legalComments:'eof',define:{__FOOTPRINT_TILE__:'""',__HANDSET_ICONS__:'""',__CONTACT_DECODER__:'""',__BUILTIN_AVATARS__:'true',__HAS_CAST__:'false',__VEHICLE_RIG__:'true',__SPATIAL__:'true',__GLB__:'true'},loader:{'.woff2':'dataurl'},outfile:dest+'command.js'});
 write(dest+'index.html',read(path.join(here,'shell.html')).replace('<!--MANIFEST-->',()=>m[0]));
 esbuild.buildSync({entryPoints:[src+'/fog.worker.js'],bundle:true,platform:'browser',format:'iife',target:'es2022',charset:'utf8',minify:true,legalComments:'eof',outfile:dest+'fog.worker.js'});
 if(fs.existsSync(src+'/sim.js'))esbuild.buildSync({entryPoints:[src+'/host.js'],bundle:true,platform:'node',format:'cjs',external:['./base.cjs'],outfile:'sim.cjs'});
 fs.copyFileSync(here+'/base.cjs','base.cjs');
 if(fs.existsSync(here+'/server.cjs'))fs.copyFileSync(here+'/server.cjs','server.cjs');
}
