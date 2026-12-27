'use strict';
// Read-only access to a known campus build. Never extract arbitrary entries,
// use files from a web request as filesystem paths, or mount a source tree.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
const here=__dirname,source=path.join(here,'campus.idx.gz');
let mount=null;
function check(fd,n){
 const h=crypto.createHash('sha256'),part=Buffer.allocUnsafe(2**20);
 for(let p=0;p<n;){
  const length=fs.readSync(fd,part,0,Math.min(n-p,part.length),p);
  if(!length)throw Error('Incomplete R3 archive');
  h.update(part.subarray(0,length));p+=length
 }
 return h.digest('hex')
}
function open(){
 if(mount)return mount;
 if(!fs.existsSync(source))return null;
 const index=JSON.parse(zlib.gunzipSync(fs.readFileSync(source)));
 const filename='wushan-command-3d-r3.zip';
 const options=[process.env.WUSHAN_R3_ZIP,path.join(here,'../..',filename),path.join(here,'..',filename)];
 let match;
 for(const candidate of options){
  if(!candidate||!fs.existsSync(candidate))continue;
  const fd=fs.openSync(candidate,'r');
  try{
   const n=fs.fstatSync(fd).size;
   if(n===index.size&&check(fd,n)===index.sha256){match=fd;break}
  }finally{if(match!==fd)fs.closeSync(fd)}
 }
 if(match===undefined)throw Error('R5 requires the original '+filename+' next to the extracted R5 folder. Or set WUSHAN_R3_ZIP. R3 SHA-256: '+index.sha256);
 mount={fd:match,entries:index.entries};return mount
}
function file(name){
 const entry=open();
 if(!entry||!Object.hasOwn(entry.entries,name))return null;
 const [offset,compressed,size,method]=entry.entries[name];
 return {filename:name,size,read(){
  const input=Buffer.allocUnsafe(compressed);
  if(fs.readSync(entry.fd,input,0,compressed,offset)!==compressed)throw Error('Truncated asset');
  const bytes=method===8?zlib.inflateRawSync(input,{maxOutputLength:Math.max(1,size)}):input;
  if(bytes.length!==size)throw Error('Bad asset size');
  return bytes
 }}
}
function binary(name){
 const data=path.join(here,'../site',name);
 if(fs.existsSync(data))return fs.readFileSync(data);
 const embedded=file(name);return embedded?.read()
}
module.exports={open,file,binary};