// SPDX-License-Identifier: MIT
// The authority must run identically in the local fallback, the worker
// and a headless match. It cannot depend on the renderer or host modules.
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {preProcessFile}=require('typescript')
const complete=new Set()
function check(file,parents=[]){
 const chain=[...parents,file]
 assert.ok(!parents.includes(file),'Cycle in match core: '+chain.join(' -> '))
 if(complete.has(file))return
 const source=readFileSync(join(__dirname,file),'utf8')
 for(const {fileName} of preProcessFile(source,true,true).importedFiles){
  assert.match(fileName,/^\.\/[\w.-]+\.js$/,chain.join(' -> ')+' imports '+fileName)
  check(fileName.slice(2),chain)
 }
 complete.add(file)
}
for(const root of ['sim.js','physical.js','infantry.js','match13.js','protocol.js'])check(root)
console.log('Independent match modules checked:',complete.size)
