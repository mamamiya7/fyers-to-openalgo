'use strict'
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {sessionResolver}=require('./convert')
const assets=['standard.js','oa-charts.js','oa-workspace.js','oa-license.txt','oa-notice.txt','manifest.json','worker.js','settings.js','run.html','run.css','run.js','pipeline.js','migration.js','lists.js','fyers.js','openalgo.js','options.html','options.js']

function browserCore() {
  const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n')
  function part(file,first,end){
    const src=read(file),left=src.indexOf(first),right=src.indexOf(end,left+first.length)
    assert(left>=0 && right>left,'Update browser bundle boundaries for '+file)
    return src.slice(left,right)
  }
  const bundle=[
    "'use strict'\nconst core=(()=>{",
    part('drawings.js','function readDrawings','if (typeof module'),
    part('convert.js','function requireValue','function convertWorkspace'),
    part('batch.js','const key =','function writeReport'),
    'const assert=(ok,message)=>requireValue(ok,message||"Invalid transfer data")',
    'assert.equal=(a,b,m)=>assert(a===b,m)',
    'assert.match=(value,re)=>assert(re.test(value),"Unexpected drawing identifier")',
    'assert.deepEqual=(left,right,message)=>assert(stable(left)===stable(right),message)',
    part('transfer.cjs','const targets','module.exports'),
    'return {stable,validateDrawings,translateDrawing,plan,sessionResolver,readDrawings,prepare,prepareBatch,resolveTarget,verify,summarize}\n})()',
    "if(typeof module!=='undefined')module.exports=core"
  ].join('\n')
  assert(!/\brequire\(|\bBuffer\.|\bprocess\./.test(bundle))
  return bundle
}
function build(calendar,directory) {
  const csv=fs.readFileSync(calendar,'utf8')
  sessionResolver(csv)
  const files=assets.map(name=>[name,fs.readFileSync(path.join(__dirname,'extension',name))])
  files.push(['core.js',browserCore()],['sessions.csv',csv])
  fs.mkdirSync(directory,{recursive:true})
  for(const [name,body] of files)fs.writeFileSync(path.join(directory,name),body,{flag:'wx'})
  return files.map(([name])=>name)
}
module.exports={browserCore,build,assets}
if(require.main===module)console.log(build(process.argv[2],process.argv[3]))
