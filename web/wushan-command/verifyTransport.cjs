// Compare the bytes consumed by the game with and without HTTP gzip.
// This is a local integration check, independent of the WebSocket benchmark.
const http=require('node:http'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const port=Number(process.argv[2]||4410);
function get(path,encoding='identity',range=''){
 return new Promise((resolve,reject)=>{
  http.get({host:'127.0.0.1',port,path:'/'+path,headers:{'Accept-Encoding':encoding,...(range?{range}:{})}},r=>{
   const chunks=[];r.on('data',a=>chunks.push(a));
   r.on('error',reject);r.on('end',()=>resolve({body:Buffer.concat(chunks),code:r.statusCode,headers:r.headers}))
  }).on('error',reject)
 })
}
(async()=>{
 const page=await get('');assert.equal(page.code,200);
 const manifest=JSON.parse(page.body.toString().match(/id="wushan-build">(.+?)<\/script>/s)[1]);
 const files=['index.html','command.css','command.js','fog.worker.js','physics.bin','infantry.bin','campus.dat','path.bin','foot-campus.bin','Z-20.air','UH-1H.air','F-16C.air',manifest.maps.campus.path];
 let plain=0,encoded=0;
 for(const name of files){
  const a=await get(name,'gzip;q=0'),b=await get(name,'br, gzip');
  assert.equal(a.code,200,name);assert.equal(b.code,200,name);
  assert(!a.headers['content-encoding']);assert.equal(b.headers['content-encoding'],'gzip',name);
  assert(zlib.gunzipSync(b.body).equals(a.body),name);
  assert.equal(Number(b.headers['content-length']),b.body.length);
  assert.match(b.headers.vary,/Accept-Encoding/i);
  const slice=await get(name,'gzip','bytes=4-26');
  assert(!slice.headers['content-encoding']);assert.equal(slice.code,206);
  assert(slice.body.equals(a.body.subarray(4,27)),name);
  console.log(name,a.body.length,b.body.length);
  plain+=a.body.length;encoded+=b.body.length
 }
 const sample=Object.keys(manifest.files).find(k=>k.endsWith('.gz')&&k.startsWith('models/'));
 const data=await get(sample,'gzip');assert.equal(data.code,200);assert(!data.headers['content-encoding']);
 assert.equal((await get('server.cjs')).code,404);
 console.log('PASS HTTP transfer, range reads, raw game assets',JSON.stringify({plain,encoded,savedPercent:+((1-encoded/plain)*100).toFixed(2)}))
})().catch(e=>{console.error(e);process.exitCode=1})
