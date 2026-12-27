// Run once in a new, disposable market/prepare.py engine. Copy only the
// matching map data and infrastructure required by the full-campus layer set.
// Never run on the parent game checkout or an existing build.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=process.cwd(),src=path.resolve(process.argv[2]||'');
if(!fs.existsSync('../.wushan-market-stage')||fs.existsSync('../.git')||fs.existsSync('.git')||src===root||
   fs.existsSync('dist')||!process.argv[2]||fs.realpathSync(root).toLowerCase()!==root.toLowerCase())throw Error('Use a fresh market staging copy');
const atlas=JSON.parse(fs.readFileSync(path.join(src,'content/campus/atlas.json')));
if(atlas.layers?.length!==28||!fs.existsSync('src/app/marketSpec.ts'))throw Error('Use a 4f1dcb6 campus and a PR #54 market host');
function copy(name){
 const dest=path.resolve(name);
 if(!dest.startsWith(root+path.sep))throw Error('Invalid destination');
 const file=path.join(src,name);
 fs.cpSync(file,dest,{recursive:true,force:true,filter:item=>!/[.](?:mp3|wav|flac|m4a|ogg|opus|aac|mid|midi|webm)(?:[.]gz)?$/i.test(item)})
}
for(const name of ['content/campus','content/vehicles/links.json','content/lighting','content/authoring/overflight.json',
 'content/authoring/flight-regions.json','public/campus','public/models','src/systems/roadPlanner.ts','src/systems/streetWalls.ts'])copy(name);
for(const name of fs.readdirSync(path.join(src,'src/content')))if(/^(?:contactLayers|roads|surface|huashan.*|xiyuan.*|siteCuts|speedHumps)[.]ts$/.test(name))copy('src/content/'+name);
for(const name of ['eastapproach','hn001','hsroads','northfield','parcel42','taishan','tsexpress','zijing'])copy('content/packs/campus.'+name+'.json');
// The newer parked vehicle has three additional cabin animation parameters.
// This market host predates them. Keep its mesh, parking and road references.
const file='content/packs/campus.parcel42.json';
const vehicle=JSON.parse(fs.readFileSync(file,'utf8')),cab=vehicle.entities[0].ride.cabin;
delete cab.door.span;delete cab.loadHeight;delete cab.rearTrack;
fs.writeFileSync(file,JSON.stringify(vehicle));
console.log('Full-campus host sources prepared. Build and compare campus-all.bin before signing the catalog.');
