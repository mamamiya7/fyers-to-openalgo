'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {build}=require('./build-extension.cjs')
const {executeTransfer,chartTicker,verifyExisting}=require('./extension/pipeline')
const {switchState}=require('./extension/settings')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const vm=require('node:vm')
const csv='date,open,close\n2025-01-01,09:15,15:30'
function fixture(){
  const calls=[], layouts=Array.from({length:14},(_,i)=>({label:'layout '+i,name:'L'+i}))
  const api={
    calls,async prepare(){calls.push('ready')},
    async restore(){calls.push('restored')},
    async checkpoint(){calls.push('checkpoint')},
    async backup({raw}){assert.equal(raw.captures.length,190);calls.push('backup')},
    async chart(job){
      if(job.kind==='discover')return {list:'today',layouts,symbols:['NSE:NIFTY50-INDEX','NSE:NIFTYBANK-INDEX','NSE:FINNIFTY-INDEX','NSE:MIDCPNIFTY-INDEX','BSE:SENSEX-INDEX']}
      if(job.kind==='checkList')return {list:job.list,symbols:job.symbols}
      if(job.kind==='open')return {name:job.layout.name,panes:[['a'],['b'],['c']].slice(0,layouts.indexOf(job.layout)<2?1:3)}
      calls.push('capture')
      if(job.symbol.includes('MIDCP'))return {count:0}
      const source={id:'ex'+job.symbols.indexOf(job.symbol),type:'LineToolHorzLine',state:{symbol:job.symbol,color:'#448844'},
        points:[{price:100.0100000001,time_t:1735703100,interval:'5',offset:1}]}
      const data=JSON.stringify({sources:[{source,type:'drawing'}]}).replaceAll('"','&quot;')
      return {count:1,html:'<span data-tradingview-clip="'+data+'"></span>'}
    },
    async importAndRead(workspace){
      calls.push('import')
      return {saved:JSON.parse(JSON.stringify(workspace)),reused:false}
    }
  }
  return api
}
function browser(t){
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'fyers-extension-test-'))
  const calendar=path.join(folder,'test.csv')
  fs.writeFileSync(calendar,csv)
  const names=build(calendar,folder)
  t.after(()=>{
    for(const name of [...names,'test.csv'])fs.unlinkSync(path.join(folder,name))
    fs.rmdirSync(folder)
  })
  return require(path.join(folder,'core.js'))
}
function historyPage(core){
  const nodes=new Map(),local={},files=[]
  const byId=id=>{
    if(!nodes.has(id))nodes.set(id,{textContent:'',hidden:true,append:a=>files.push(a.download)})
    return nodes.get(id)
  }
  const chrome={
    storage:{local:{get:async()=>local,set:async data=>Object.assign(local,data)}},
    runtime:{getManifest:()=>({version:'test'}),getURL:p=>p}
  }
  const env=vm.createContext({chrome,core,document:{getElementById:byId,createElement:()=>({})},
    window:{addEventListener(){}},Blob,URL:{createObjectURL:()=>''},fetch:async()=>({text:async()=>csv}),
    verifyExisting,location:{replace:url=>{env.next=url}}})
  const src=fs.readFileSync(path.join(__dirname,'extension/run.js'),'utf8')
  vm.runInContext(src.slice(0,src.indexOf('main().catch('))+'\nstoreBackup=async()=>record',env)
  return {env,byId,local,files,chrome}
}
test('show a legacy capture on reopen and offer only verification from the history button',async t=>{
  const core=browser(t),api=fixture(),{env,byId,chrome,files}=historyPage(core)
  api.backup=async b=>{env.record=b}
  const {saved,...verification}=await executeTransfer(api,core,csv,async()=>{})
  await env.showHistory()
  assert.equal(byId('stage').textContent,'Captured 4 drawings')
  assert.match(byId('log').textContent,/No saved verification result/)
  assert.equal(byId('verify').hidden,false)
  assert.deepEqual(files,['FYERS-Today-latest.json'])
  chrome.runtime.sendMessage=async msg=>{assert.equal(msg.type,'verify-latest');return {ready:true}}
  await byId('verify').onclick()
  assert.equal(env.next,'run.html?verify')
  env.record={...env.record,saved,verification}
  await env.showHistory()
  assert.match(byId('stage').textContent,/Previously verified 4/)
  assert.equal(files.at(-1),'FYERS-Today-verified.json')
  env.record.saved.panes[0].chart.drawings.drawings[0].points[0].price++
  await env.showHistory()
  assert.match(byId('detail').textContent,/could not be confirmed/)
  assert.equal(files.at(-1),'FYERS-Today-latest.json')
})
test('history is bounded, replaces the current checkpoint and displays on a partial capture',async t=>{
  const {env,byId,local}=historyPage(browser(t))
  for(let i=0;i<10;i++)await env.saveRun(i,'Transfer','Started')
  await env.saveRun(9,'Transfer','Stopped')
  assert.equal(local.runs.length,8)
  assert.equal(local.runs[1].id,8)
  env.record={partial:true,raw:{captures:[{}],capturedAt:new Date().toISOString()}}
  await env.showHistory()
  assert.match(byId('log').textContent,/Stopped/)
  assert.equal(byId('counts').textContent,'1 capture')
  assert.equal(byId('verify').hidden,true)
})
test('the history page claims its existing tab for verification only and respects an active run',async()=>{
  let receive,active,focused
  const origin='chrome-extension://example/'
  const chrome={
    runtime:{id:'example',getURL:p=>origin+p,onMessage:{addListener:fn=>{receive=fn}}},
    storage:{session:{get:async()=>({active}),set:async value=>{active=value.active}}},
    action:{onClicked:{addListener(){}}},
    tabs:{onRemoved:{addListener(){}},get:async id=>({id}),update:async id=>{focused=id}}
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'extension/worker.js'),'utf8'),{chrome,importScripts(){}})
  const sender={id:'example',url:origin+'run.html#instructions',tab:{id:3,windowId:2}}
  const request=()=>new Promise(resolve=>receive({type:'verify-latest'},sender,resolve))
  assert.equal((await request()).ready,true)
  assert.equal(active.verifyOnly,true)
  assert.equal(active.runner,3)
  sender.tab.id=4
  assert.equal((await request()).busy,true)
  assert.equal(focused,3)
  assert.equal(receive({type:'verify-latest'},{...sender,url:'https://example.org/run.html'},()=>{}),undefined)
})
test('packaged core completes 190 checks before exactly one import and read-back',async t=>{
  const api=fixture()
  const r=await executeTransfer(api,browser(t),csv,async()=>{})
  assert.equal(r.tasks,190)
  assert.equal(r.count,4)
  assert.equal(r.anchors,4)
  assert.equal(api.calls.filter(x=>x==='capture').length,190)
  assert.deepEqual(api.calls.slice(-3),['restored','backup','import'])
  assert.equal(api.calls.filter(x=>x==='import').length,1)
})
test('failed selection stops after bounded retries, restores settings, skips import',async t=>{
  const api=fixture(),read=api.chart
  let attempts=0
  api.chart=j=>j.kind==='read'?(attempts++,{count:2,html:'invalid'}):read(j)
  await assert.rejects(executeTransfer(api,browser(t),csv,async()=>{}),/selection/)
  assert.equal(attempts,3)
  assert.deepEqual(api.calls,['ready','restored'])
})
test('an altered price fails the saved export check',async t=>{
  const api=fixture()
  api.importAndRead=async w=>{const saved=structuredClone(w);saved.panes[0].chart.drawings.drawings[0].points[0].price+=0.01;return {saved}}
  await assert.rejects(executeTransfer(api,browser(t),csv,async()=>{}),/ex0/)
})
test('recover an unverified full capture using only a saved export and reject altered dates',async t=>{
  const core=browser(t),api=fixture()
  let bundle,reads=0
  api.backup=async b=>{bundle=structuredClone(b)}
  api.importAndRead=async()=>{api.calls.push('submit');throw Error('No response from watchExport')}
  await assert.rejects(executeTransfer(api,core,csv,async()=>{}),/watchExport/)
  const calls=api.calls.slice()
  const result=await verifyExisting(bundle,core,csv,async name=>{
    reads++
    assert.equal(name,bundle.workspace.name)
    return structuredClone(bundle.workspace)
  })
  assert.equal(result.count,4)
  assert.equal(result.tasks,190)
  assert.equal(result.reused,true)
  assert.equal(reads,1)
  assert.deepEqual(api.calls,calls)
  await assert.rejects(verifyExisting(bundle,core,csv,async()=>{
    const changed=structuredClone(bundle.workspace)
    changed.panes[0].chart.drawings.drawings[0].points[0].time++
    return changed
  }),/ex0/)
  await assert.rejects(verifyExisting(bundle,core,csv,async()=>({...bundle.workspace,name:'other'})),/Different/)
  bundle.raw.captures.pop()
  await assert.rejects(verifyExisting(bundle,core,csv,async()=>{reads++}),/Incomplete/)
  assert.equal(reads,1)
})
test('switch recognition rejects ambiguous or obscured states',()=>{
  const ctx=(left,mid,right)=>({getImageData:x=>({data:x<20?[left]:x>20?[right]:mid})})
  assert.equal(switchState(ctx(44,[39,58,250],245),1,1,20,10),true)
  assert.equal(switchState(ctx(153,[37,37,37],40),1,1,20,10),false)
  assert.throws(()=>switchState(ctx(60,[84,83,82],70),1,1,20,10))
})

test('the legacy April display label uses its observed ticker and preserves exchange prefixes',()=>{
  assert.equal(chartTicker({name:'Example',label:'Example NIFTY 25 Apr 24 FUT, 2m'}),'NSE:NIFTY25APRFUT')
  assert.equal(chartTicker({name:'Example',label:'Example NSE:DEMO23D29FUT, 15m'}),'NSE:DEMO23D29FUT')
  assert.notEqual(chartTicker({name:'Example',label:'Example NIFTY 25 Apr 25 FUT, 2m'}),'NSE:NIFTY25APRFUT')
})

async function interrupted(core,n){
  const api=fixture(),chart=api.chart
  let snapshot
  api.checkpoint=async raw=>{snapshot={partial:true,raw:structuredClone(raw)}}
  api.chart=async job=>{
    if(job.kind==='open'&&job.layout.name==='L12'&&n===160)throw Error('missing response')
    return chart(job)
  }
  await assert.rejects(executeTransfer(api,core,csv,async(_,count)=>{
    if(n!==160 && count===n)throw Error('interrupted')
  }),n===160?/Layout 13 .*missing response/:/interrupted/)
  assert.equal(snapshot.raw.captures.length,n)
  assert(!api.calls.includes('import'))
  return snapshot
}
test('resume a version 0.2.1 checkpoint at 160 and read only the last 30 jobs',async t=>{
  const core=browser(t),saved=await interrupted(core,160),api=fixture(),read=api.chart
  api.loadCheckpoint=async()=>structuredClone(saved)
  const opened=[]
  api.chart=async job=>{
    const response=await read(job)
    if(job.kind==='discover')response.layouts=[...response.layouts].reverse()
    if(job.kind==='open')opened.push(job.layout.name)
    return response
  }
  const result=await executeTransfer(api,core,csv,async()=>{})
  assert.equal(result.tasks,190)
  assert.deepEqual(opened,['L13','L12'])
  assert.equal(api.calls.filter(c=>c==='capture').length,30)
  assert.equal(api.calls.filter(c=>c==='import').length,1)
})
test('resume in the middle of a pane refocuses the first unfinished symbol',async t=>{
  const core=browser(t),saved=await interrupted(core,163),api=fixture(),read=api.chart
  api.loadCheckpoint=async()=>structuredClone(saved)
  const reads=[]
  api.chart=job=>{if(job.kind==='read')reads.push(job);return read(job)}
  await executeTransfer(api,core,csv,async()=>{})
  assert.equal(reads.length,27)
  assert.equal(reads[0].focus,true)
  assert.equal(reads[0].symbol,saved.raw.symbols[3])
})
test('reject a changed layout or damaged source before writing over the checkpoint',async t=>{
  const core=browser(t),snapshot=await interrupted(core,160)
  for(const mutate of [raw=>raw.layouts[0].label='unrelated',raw=>raw.captures[0].refs[0]=1]){
    const api=fixture(),saved=structuredClone(snapshot)
    mutate(saved.raw)
    api.loadCheckpoint=async()=>saved
    await assert.rejects(executeTransfer(api,core,csv,async()=>{}),/checkpoint/)
    assert.deepEqual(api.calls,['ready','restored'])
  }
})
