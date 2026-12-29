// Run from a trusted OpenAlgo source checkout. Default to a read-only check.
'use strict'
const {spawnSync}=require('node:child_process')
const path=require('node:path')
const fs=require('node:fs')
const patch=path.join(__dirname,'openalgo.patch')
const args=process.argv.slice(2)
function stop(message){console.error(message);process.exit(1)}
if(args.length>1||args.length===1&&args[0]!=='--build')stop('Use no arguments to check or --build to apply and build.')
const run=(exe,args,options={})=>spawnSync(exe,args,{encoding:'utf8',...options})
const git=(...args)=>run('git',args)
const root=git('rev-parse','--show-toplevel')
if(root.status!==0||path.resolve(root.stdout.trim())!==process.cwd()||
   !fs.existsSync('frontend/src/components/trading/WorkspaceMenu.tsx')||
   !fs.existsSync('frontend/package-lock.json'))stop('Run this command in the root of an OpenAlgo Git checkout.')
const already=git('apply','--reverse','--check',patch).status===0
if(!already&&git('apply','--check',patch).status!==0)stop('This source is incompatible. No changes made. Check the supported OpenAlgo revision in the guide.')
const status=git('status','--porcelain','--untracked-files=normal','--','frontend')
if(status.status!==0)stop('Cannot verify the frontend working tree.')
const targets=new Set([...fs.readFileSync(patch,'utf8').matchAll(/^\+\+\+ b\/(frontend\/src\/\S+)$/gm)].map(m=>m[1]))
if(status.stdout.split(/\r?\n/).some(line=>line&&!(already&&line.startsWith(' M ')&&targets.has(line.slice(3)))))
  stop('Save your frontend work and use a clean checkout before building. No changes made.')
console.log(already?'Companion source already present.':'The companion patch applies cleanly.')
if(!args.length){
  console.log('Check only. Use --build in a trusted checkout to patch, run tests and rebuild frontend/dist.')
  process.exit(0)
}
if(!fs.existsSync('frontend/node_modules/vitest/package.json'))stop('Install the OpenAlgo frontend dependencies first with npm ci --prefix frontend.')
if(!already&&git('apply',patch).status!==0)stop('Patch failed. Review git status before continuing.')
function npm(args){
  // Fixed commands only. No user-provided shell arguments.
  const result=process.platform==='win32'
    ?run('cmd.exe',['/d','/c','npm.cmd',...args],{cwd:'frontend',stdio:'inherit'})
    :run('npm',args,{cwd:'frontend',stdio:'inherit'})
  if(result.status!==0)stop('Stopped. The patch remains in this checkout. Review the output and git diff before deploying.')
}
npm(['run','test:run','--','src/lib/trading/terminalStoredDrawings.test.ts','src/lib/trading/workspaceState.test.ts','src/components/trading/WorkspaceMenu.test.tsx'])
npm(['run','build'])
console.log('Built frontend/dist. Serve this build from OpenAlgo, refresh Trading and use Check setup.')
