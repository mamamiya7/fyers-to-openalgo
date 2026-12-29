'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const {browserCore}=require('./build-extension.cjs')
const {completeDownload}=require('./extension/pipeline')

// Run the actual toolbar listener, progress page and generated browser core.
// The browser, on-screen FYERS responses and OpenAlgo file controls are simulated.
async function simulate({redirect=false,lostFocus=false,full=false,standard=false,unsupported=false,size=19,empty=false,changed=false,blocked=false,wrongTime=false,trader=false,sidebars}={}){
  const list='Quality & Growth',symbols=Array.from({length:size},(_,i)=>'NSE:TEST'+i+'-EQ')
  const layouts=['Swing','Monthly'].map(name=>({name,label:name+' NSE:TEST0-EQ, 5m'}))
  const files=[],events=[],catalog=new Map(),local={preferences:{legacy:!full,all:full}},session={},tabs=new Map(),elements={}
  const settings=1
  let onClick,tabId=2,latest,objectURL,exportAttempts=0,autosave=true
  const el=id=>elements[id]??={hidden:true,textContent:'',append(){}}
  const getURL=p=>'chrome-extension://test/'+p
  const storage=obj=>({get:async k=>({[k]:obj[k]}),set:async m=>Object.assign(obj,m),remove:async k=>delete obj[k]})
  const chrome={
    runtime:{getURL,getManifest:()=>({version:'test'}),onMessage:{addListener(){}}},
    storage:{session:storage(session),local:storage(local)},
    action:{onClicked:{addListener:f=>{onClick=f}},setBadgeText:async({text})=>{events.push(text)}},
    windows:{update:async(id,opts)=>{assert.equal(id,1);assert.equal(opts.focused,true);events.push("refocus")}},
    tabs:{
      create:async data=>{const t={...data,id:++tabId,status:'complete'};if(redirect&&t.url==='http://127.0.0.1:5000/trading')t.url='http://127.0.0.1:5000/charts';tabs.set(t.id,t);return t},
      update:async(id,data)=>Object.assign(tabs.get(id)||{},data),get:async id=>tabs.get(id),
      query:async()=>sidebars?sidebars.map((_,id)=>({id:id+20})):[{id:2}],getCurrent:async()=>tabs.get(session.active.runner),
      remove:async id=>tabs.delete(id),onRemoved:{addListener(){}}
    },
    downloads:{
      download:async opts=>{files.push(JSON.parse(await objectURL.text()));events.push('download');return 123},
      search:async({id})=>[{id,state:blocked?'interrupted':'complete',exists:true,fileSize:objectURL.size,filename:'transfer.json'}]
    }
  }
  const src=name=>fs.readFileSync(path.join(__dirname,'extension',name),'utf8')
  vm.runInNewContext(src('worker.js'),{chrome,importScripts(){}})
  if(trader){
    session.chartsTab=settings
    tabs.set(settings,{windowId:1})
    await onClick({id:2,windowId:1,url:'https://trade.fyers.in/'})
  }else await onClick({id:settings,windowId:1,url:'https://fyers.in/web/home'})
  const env=vm.createContext({chrome,crypto,TextEncoder,structuredClone,Blob,
    URL:{createObjectURL:blob=>{objectURL=blob;return 'blob:example'}},document:{getElementById:el,createElement:()=>({})},
    location:{hash:''},window:{addEventListener(){}},setTimeout:fn=>fn(),
    fetch:async()=>({text:async()=>'date,open,close\n2025-01-01,09:15,15:30'}),
    getBackup:async data=>{if(data)latest=structuredClone(data);return latest},
    inspectSetting:async()=>autosave,setAutosave:async(_,value)=>{autosave=value},
    fyersCommand(){},openAlgoCommand(){},nativeLists(){}})
  chrome.scripting={executeScript:async({args:[j]=[],target,files:injected,world})=>{
    if(injected){
      assert.equal(world,'ISOLATED')
      return []
    }
    const ok=result=>[{result:structuredClone(result)}]
    if(j.kind==='layoutCatalog')return ok({layouts})
    if(j.kind==='inventory')return ok({initialList:list,lists:[
      {name:list,symbols},{name:'Second',symbols:symbols.slice(0,1)},{name:'Empty',symbols:[]}],layouts})
    if(j.kind==='restoreList')return ok({list})
    if(['preflight','verify','apply'].includes(j.kind)){
      if(j.kind!=='preflight'&&!autosave)throw Error('Settings not restored')
      events.push(j.kind)
      if(j.kind==='apply'&&!files.length)throw Error('No source backup')
      return ok({lists:j.lists,existing:[]})
    }
    if(j.kind==='open'&&full){
      const panes=Array.from({length:j.layout.name==='Swing'?2:1},()=>[symbols[0],'5 minutes'])
      return ok({name:j.layout.name,panes,activePane:panes.length,
        bounds:panes.map((_,i)=>({top:0,bottom:250,left:i*300,right:i*300+298}))})
    }
    if(j.kind==='foreground')return ok({ready:true})
    if(j.kind==='current')return ok(sidebars?sidebars[target.tabId-20]:{list})
    if(j.kind==='discover')return j.list===list?ok({list,symbols,layouts}):ok({failure:'wrong list'})
    if(j.kind==='open')return ok({name:j.layout.name,panes:j.layout.name==='Swing'?[['A'],['B']]:[['A']]})
    if(j.kind==='checkList')return ok({list,symbols:changed?symbols.slice(1):symbols})
    if(j.kind==='read'){
      if(lostFocus){lostFocus=false;return ok({failure:'FYERS tab lost focus'})}
      events.push('read')
      if(empty)return ok({count:0})
      const source={type:'LineToolHorzLine',id:'id'+symbols.indexOf(j.symbol),state:{symbol:j.symbol,color:'#ffffff'},
        points:[{price:125.75,time_t:1735703100,interval:'5',offset:0}]}
      const data=JSON.stringify({sources:[{source,type:'drawing'}]}).replaceAll('"','&quot;')
      return ok({count:1,html:'<span data-tradingview-clip="'+data+'"></span>'})
    }
    const entries=[...catalog.values()].map(w=>[w.id,w.name])
    if(j.action==='ready')return ok({instrumentDrawings:!unsupported&&!standard,names:[...catalog.keys()],entries:unsupported?undefined:entries,clicks:1})
    if(j.kind==='check')return ok({entries,owner:'test',revision:entries.length})
    if(j.kind==='confirm')return ok({ready:true})
    if(j.kind==='append'){
      assert.equal(world,'ISOLATED')
      assert.equal(autosave,true)
      assert.equal(files.length,1)
      assert.ok(events.includes('apply'))
      assert.equal(j.revision,entries.length)
      events.push('append')
      catalog.set(j.workspace.name,structuredClone(j.workspace))
      return ok({saved:j.workspace,revision:entries.length+1})
    }
    if(j.action==='transfer'){
      if(!autosave||latest?.raw?.captures?.length!==(full?3:3*size))throw Error('Premature submission')
      events.push('submit')
      catalog.set(j.workspace.name,structuredClone(j.workspace))
      return ok({reused:false})
    }
    if(j.action==='export'){
      if(!exportAttempts++)return [{result:null}]
      const saved=structuredClone(catalog.get(j.workspace.name))
      if(wrongTime)saved.panes[0].chart.drawings.drawings[0].points[0].time++
      return ok({text:JSON.stringify(saved)})
    }
    throw Error('Unexpected job')
  }}
  const runner=src('run.js')
  await vm.runInContext([browserCore(),src('openalgo.js'),src('pipeline.js'),src('standard.js'),src('migration.js'),runner.slice(0,runner.indexOf('main().catch(')),
    'storeBackup=getBackup;main()'].join('\n;\n'),env)
  return {files,events,latest,exportAttempts,autosave,session,status:el('detail').textContent}
}
test('one toolbar launch handles 57 jobs, two imports, a lost export response and one confirmed download',async()=>{
  const r=await simulate()
  assert.equal(r.events.at(-1),'OK',r.status)
  assert.equal(r.events.filter(x=>x==='submit').length,2)
  assert.equal(r.events.filter(x=>x==='read').length,57)
  assert.equal(r.exportAttempts,3)
  assert.equal(r.files.length,1)
  assert.equal(r.files[0].verification.count,19)
  assert.equal(r.files[0].verification.anchors,19)
  assert.equal(r.files[0].verification.tasks,57)
  assert.equal(r.files[0].saved.length,2)
  assert.equal(r.session.active,undefined)
})
test('empty list of drawings still backs up every checked pane and submits nothing',async()=>{
  const r=await simulate({size:2,empty:true})
  assert.equal(r.events.at(-1),'OK',r.status)
  assert.equal(r.files[0].verification.tasks,6)
  assert.equal(r.files[0].verification.count,0)
  assert(!r.events.includes('submit'))
})
test('subsequent launch directly from Trader uses the existing settings tab',async()=>{
  const r=await simulate({trader:true,size:4})
  assert.equal(r.events.at(-1),'OK',r.status)
  assert.equal(r.files[0].raw.watchlist,'Quality & Growth')
  assert.equal(r.files[0].verification.tasks,12)
})
test('a visible list and a collapsed tab work in either order, without a recovery click',async()=>{
  const choices=[{collapsed:true},{list:'Quality & Growth'}]
  for(const sidebars of [choices,[...choices].reverse()]){
    const r=await simulate({size:1,sidebars})
    assert.equal(r.events.at(-1),'OK',r.status)
    assert.equal(r.files[0].run.mode,'transfer')
    assert.equal(r.files[0].run.submitted,1)
    assert.equal(r.files[0].verification.count,1)
  }
})
test('all closed, conflicting or unreadable sidebars never start the capture',async()=>{
  for(const sidebars of [[{collapsed:true},{collapsed:true}],[{list:'A'},{list:'B'}],[{list:'A'},{failure:'Unknown selector'}]]){
    const r=await simulate({size:1,sidebars})
    assert.equal(r.events.at(-1),'ERR')
    assert.match(r.status,/closed|Different watchlists|Unknown selector/)
    assert(!r.events.includes('read'))
    assert(!r.events.includes('submit'))
    assert.equal(r.files.length,0)
  }
})
test('changed membership stops before import and restores autosave',async()=>{
  const r=await simulate({size:3,changed:true})
  assert.match(r.status,/Watchlist changed/)
  assert.equal(r.autosave,true)
  assert(!r.events.includes('submit'))
  assert(r.latest.partial)
})
test('a mismatched saved timestamp cannot earn a verified backup',async()=>{
  const r=await simulate({size:2,wrongTime:true})
  assert.equal(r.events.at(-1),'ERR',r.status)
  assert.equal(r.files.length,0)
  assert.equal(r.events.filter(x=>x==='submit').length,1)
})
test('interrupted download retains verification locally and reports file status',async()=>{
  const r=await simulate({size:2,blocked:true})
  assert.equal(r.events.at(-1),'FILE',r.status)
  assert.equal(r.latest.verification.count,2)
  assert.match(r.status,/unconfirmed/)
})
test('a different byte count is not download success',async()=>{
  await assert.rejects(completeDownload({download:async()=>7,search:async()=>[{exists:true,state:'complete',fileSize:1}]},
    'blob:test','test.json',2,async()=>{}),/size mismatch/)
})

test('one click tolerates the Trading to Charts redirect for both migration and fresh readback',async()=>{
  const r=await simulate({full:true,size:3,redirect:true})
  assert.equal(r.events.at(-1),'OK',r.status)
  assert.equal(r.files.length,2)
  assert.equal(r.files[1].verification.count,3)
})
test('full toolbar launch exports source before writes and verifies all native data after reopening',async()=>{
  const r=await simulate({full:true,size:3})
  assert.equal(r.events.at(-1),'OK',r.status)
  assert.equal(r.files.length,2)
  assert.equal(r.files[0].verification,undefined)
  assert.deepEqual(r.files[0].before,{lists:[],workspaceNames:[]})
  assert.equal(r.events.filter(e=>e==='read').length,3)
  assert.equal(r.events.filter(e=>e==='submit').length,2)
  assert.ok(r.events.indexOf('download')<r.events.indexOf('apply'))
  assert.ok(r.events.indexOf('verify')>r.events.lastIndexOf('submit'))
  const v=r.files[1]
  assert.equal(v.verification.lists.length,3)
  assert.equal(v.verification.count,3)
  assert.equal(v.saved[0].panes.length,2)
  assert.equal(v.saved[0].activePaneId,'p1')
  assert.equal(JSON.parse(v.saved[0].panes[1].settings.instrumentDrawingsV1).length,0)
  assert.equal(v.run.mode,'transfer')
})
test('full migration stops before scanning incompatible OpenAlgo or writing without a backup',async()=>{
  for(const opt of [{unsupported:true},{blocked:true}]){
    const r=await simulate({full:true,size:3,...opt})
    assert.equal(r.events.at(-1),'ERR',r.status)
    assert.equal(r.events.includes('apply'),false)
    assert.equal(r.events.includes('submit'),false)
    if(opt.unsupported)assert.equal(r.events.includes('read'),false)
    assert.equal(r.autosave,true)
  }
})

test('one missed clipboard focus recovers automatically before another capture',async()=>{
  const r=await simulate({full:true,size:3,lostFocus:true})
  assert.equal(r.events.at(-1),'OK',r.status)
  assert.equal(r.events.filter(e=>e==='refocus').length,1)
  assert.equal(r.files[1].verification.count,3)
  assert.equal(r.events.filter(e=>e==='submit').length,2)
})

test('one click on stock OpenAlgo saves native charts, reopens, verifies and downloads twice',async()=>{
  const r=await simulate({full:true,standard:true,size:3})
  assert.equal(r.events.at(-1),'OK',r.status)
  assert.equal(r.events.filter(e=>e==='append').length,2)
  assert.ok(!r.events.includes('submit'))
  assert.equal(r.files.length,2)
  assert.equal(r.files[0].raw.standard,true)
  assert.equal(r.files[1].verification.count,3)
  assert.equal(r.files[1].saved[0].panes[0].settings.instrumentDrawingsV1,undefined)
  const bad=await simulate({full:true,standard:true,size:3,wrongTime:true})
  assert.equal(bad.events.at(-1),'ERR')
  assert.equal(bad.files.length,1)
})
