'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {browserCore}=require('./build-extension.cjs')
const vm=require('node:vm')
const fs=require('node:fs')
const read=name=>fs.readFileSync(__dirname+'/extension/'+name+'.js','utf8')
const {core,planMigration,verifyWorkspace,migrateAll,gridFor,timeframe}=vm.runInThisContext(
  ['(function(){',browserCore(),read('pipeline'),read('migration'),
    'return {core,planMigration,verifyWorkspace,migrateAll,gridFor,timeframe}})()'].join('\n;\n'))
const csv='date,open,close\n2025-01-01,09:15,15:30'
const bounds=[{top:0,left:0,right:395,bottom:600},{top:0,left:400,right:900,bottom:300},
  {top:305,left:400,right:900,bottom:600}]
const native='NSE:ABC-EQ',second='NSE:DEF-EQ',third='BSE:TEST-A'
const layouts=['5m','3m'].map(v=>({name:'My layout',label:'My layout ABC, '+v}))
const lists=[{name:'One',symbols:[native,second]},{name:'Two',symbols:[second]},{name:'Empty',symbols:[]}]
function fixture(){
  const events=[],catalog=new Map()
  let backup
  const api={
    async prepare(){events.push('prepare')},
    async chart(job){
      if(job.kind==='inventory')return {initialList:'One',lists,layouts}
      if(job.kind==='open')return {name:job.layout.name,panes:[
        [native,job.layout.label.endsWith('5m')?'5 minutes':'3 minutes'],[native,'1 day'],[third,'1 hour']
      ],bounds,activePane:2}
      if(job.kind==='restoreList')return
      events.push('read')
      const {symbol,pane,layout}=job
      if(pane===3&&symbol===third)return {count:0}
      const source={type:'LineToolHorzLine',id:'same',linkKey:'shared',state:{symbol,color:'#ffffff'},
        points:[{price:(layout.label.endsWith('5m')?100:200)+pane+0.35,time_t:1735703100,interval:'5',offset:0}]}
      const html='<span data-tradingview-clip="'+JSON.stringify({sources:[{type:'drawing',source}]}).replaceAll('"','&quot;')+'"></span>'
      return {count:1,html}
    },
    async restoreList(){events.push('restoreList')},
    async restore(){events.push('restore')},
    async checkpoint(){},
    async lists(kind,lists){events.push(kind);return {existing:[],lists}},
    async preflight(){return [...catalog.keys()]},
    async readSaved(name){return structuredClone(catalog.get(name))},
    async snapshot(data){events.push('backup');backup=structuredClone(data)},
    async importAndRead(w){events.push('write');catalog.set(w.name,structuredClone(w));return {saved:structuredClone(w)}},
    async reopen(){events.push('reopen')}
  }
  return {api,events,catalog,backup:()=>backup,run:()=>migrateAll(api,core,csv,async()=>{},{expanded:true})}
}
test('same drawing ID on repeated tickers survives independently, including other instruments and empty panes',async()=>{
  const f=fixture(),result=await f.run()
  assert.equal(result.tasks,14)
  assert.equal(result.count,12)
  assert.equal(result.anchors,12)
  assert.equal(result.lists.length,3)
  const [a,b]=result.saved
  assert.notEqual(a.name,b.name)
  assert.deepEqual(a.panes.map(p=>p.interval),['5m','D','1h'])
  assert.deepEqual(a.panes.map(p=>p.chart.drawings.drawings.length),[1,1,0])
  assert.equal(a.layout.slots[0].rowSpan,2)
  assert.equal(a.activePaneId,'p1')
  assert.deepEqual([a,b].flatMap(w=>w.panes.slice(0,2).map(p=>p.chart.drawings.drawings[0].points[0].price)),
    [101.35,102.35,201.35,202.35])
  assert.equal(JSON.parse(a.panes[2].settings.instrumentDrawingsV1).length,2)
  assert.deepEqual(f.events.slice(-8),['restore','preflight','backup','apply','write','write','reopen','verify'])
  await f.run()
  assert.equal(f.events.filter(e=>e==='write').length,2)
})
test('wrong geometry, changed time, hidden price, missing pane, altered ticker or timeframe all fail verification',async()=>{
  const {saved:[w]}=await fixture().run()
  for(const change of [
    v=>v.layout.slots[0].row++,v=>v.panes[0].chart.drawings.drawings[0].points[0].time++,
    v=>{const s=v.panes[1].settings,docs=JSON.parse(s.instrumentDrawingsV1)
      docs[0][1].drawings[0].points[0].price+=0.01;s.instrumentDrawingsV1=JSON.stringify(docs)},
    v=>v.panes.pop(),v=>v.panes[0].symbol='BAD',v=>v.panes[0].interval='7m'
  ]){
    const different=structuredClone(w)
    change(different)
    assert.throws(()=>verifyWorkspace(w,different,core))
  }
})
test('changed destination workspace blocks list creation and all workspace imports',async()=>{
  const f=fixture()
  await f.run()
  const existing=[...f.catalog.values()][0]
  existing.panes[0].symbol='DIFFERENT'
  f.events.length=0
  await assert.rejects(f.run(),/changed/)
  assert.equal(f.events.includes('apply'),false)
  assert.equal(f.events.includes('write'),false)
})
test('cannot convert incomplete coverage, overlapping grid or unsupported timeframe',async()=>{
  const f=fixture()
  await f.run()
  const raw=f.backup().raw
  raw.captures.pop()
  assert.throws(()=>planMigration(raw,core,csv),/Missing/)
  assert.throws(()=>gridFor([bounds[0],bounds[0]]),/Overlapping/)
  assert.throws(()=>timeframe('5 range'),/Unsupported/)
})
test('unresolved contract is backed up and never replaced by a guessed expiry',async()=>{
  const f=fixture(),read=f.api.chart
  const expired='NSE:EXAMPLE24MARFUT'
  f.api.chart=async j=>{
    const result=await read(j)
    if(j.kind==='open')result.panes[2][0]=expired
    return result
  }
  f.api.lookup=async symbol=>{assert.equal(symbol,expired);return null}
  await assert.rejects(f.run(),/No exact/)
  assert.deepEqual(f.backup().raw.unresolved,[expired])
  assert.equal(f.events.includes('write'),false)
})
test('stopping restores FYERS and never begins a destination change',async()=>{
  const f=fixture(),read=f.api.chart
  f.api.chart=j=>{if(j.kind==='read')throw Error('Stopped by user');return read(j)}
  await assert.rejects(f.run(),/Stopped/)
  assert.deepEqual(f.events,['prepare','restoreList','restore'])
})

test('capacity issue checkpoints the menu and layout names and never reaches the import path',async()=>{
  const f=fixture()
  let raw
  f.api.checkpoint=async r=>{raw=r}
  f.api.chart=async job=>{
    assert.equal(job.kind,'inventory')
    assert.equal(job.checkCapacity,true)
    return {capacity:[{name:'Market',count:500}],layouts}
  }
  await assert.rejects(f.run(),/Inventory only/)
  assert.equal(raw.inventoryOnly,true)
  assert.equal(raw.listCatalog[0].count,500)
  assert.deepEqual(f.events,['prepare','restore'])
})

test('personal lists stay independent of layouts with retired contracts and native charts stay in the backup',async()=>{
  const f=fixture(),read=f.api.chart
  const expired='NSE:EXAMPLE24MARFUT'
  f.api.chart=async j=>{
    const result=await read(j)
    if(j.kind==='open'&&j.layout.label.endsWith('3m'))result.panes[2][0]=expired
    return result
  }
  f.api.lookup=async symbol=>{assert.equal(symbol,expired);return null}
  const v=await migrateAll(f.api,core,csv,async()=>{},{personal:true,expanded:true})
  assert.equal(v.saved.length,1)
  assert.equal(v.lists.length,3)
  assert.deepEqual(v.deferred,[1])
  assert.equal(f.backup().raw.captures.filter(c=>c.layout===1).length,3)
  assert.deepEqual(f.backup().raw.unresolved,[expired])
  assert.deepEqual(core.resolveTarget('NSE:ABC-GB'),['NSE','ABC-GB'])
})

test('capable frontend preserves the original unavailable pane and all watchlist drawings',async()=>{
  const f=fixture(),read=f.api.chart
  const expired='NSE:EXAMPLE24MARFUT'
  f.api.unavailablePanes=true
  f.api.chart=async j=>{
    const result=await read(j)
    if(j.kind==='open'&&j.layout.label.endsWith('3m'))result.panes[2][0]=expired
    return result
  }
  f.api.lookup=async symbol=>{assert.equal(symbol,expired);return null}
  const result=await migrateAll(f.api,core,csv,async()=>{},{personal:true,expanded:true})
  assert.deepEqual(result.deferred,[])
  assert.deepEqual(result.unavailable,[{layout:1,pane:3,symbol:expired}])
  assert.equal(result.tasks,14)
  assert.equal(result.saved.length,2)
  const p=result.saved[1].panes[2]
  assert.equal(p.settings.fyersUnavailableV1,expired)
  assert.equal(p.chart.drawings.drawings.length,1)
  assert.equal(JSON.parse(p.settings.instrumentDrawingsV1).length,2)
  delete p.settings.fyersUnavailableV1
  assert.throws(()=>verifyWorkspace(f.backup().workspaces[1],result.saved[1],core),/Unavailable ticker changed/)
})

test('large monitor widths stay proportional and within OpenAlgo bounds',()=>{
  const g=gridFor([{top:0,left:0,right:1280,bottom:768},{top:0,left:1280,right:1920,bottom:768}])
  assert.deepEqual(g.columnWeights,[1000,500])
})
test('legacy position cursor and single brush points retain source coordinates in backup',()=>{
  const d={id:'example',type:'LineToolRiskRewardLong',state:{symbol:'NSE:TEST-EQ',linecolor:'#112233',
    riskSize:10,qty:10,stopLevel:20,profitLevel:30,accountSize:100,amountStop:90,amountTarget:115,
    lotSize:1,profitBackground:'#00ff00',stopBackground:'#ff0000'}}
  const p=[{time:1000,price:150},{time:2000,price:153}]
  assert.deepEqual(core.translateDrawing(d,p,1).drawing.points.map(x=>x.price),[150,151.5,149])
  assert.equal(p[1].price,153)
  d.state.amountTarget=114
  assert.throws(()=>core.translateDrawing(d,p,1),/tick size/)
  d.type='LineToolBrush'
  assert.deepEqual(core.translateDrawing(d,[p[0]],1).drawing.points,[p[0],p[0]])
})

test('resume rechecks original charts, skips matching suffixes, and rejects stale, changed or unselected scope',async()=>{
  const f=fixture(),read=f.api.chart
  f.api.unavailablePanes=true
  const options={personal:true,expanded:true,names:lists.map(l=>l.name)}
  await migrateAll(f.api,core,csv,async()=>{},options)
  const prior=f.backup().raw
  f.api.interrupted=async()=>({partial:true,raw:prior})
  let reads=0
  f.api.chart=async j=>{if(j.kind==='read')reads++;return read(j)}
  const resume=async opts=>{
    reads=0
    await migrateAll(f.api,core,csv,async()=>{},opts)
    return reads
  }
  assert.equal(await resume(options),8)
  assert.equal(f.backup().raw.reused,6)
  assert.deepEqual(f.backup().raw.captures,prior.captures)
  assert.equal(await resume({personal:true,expanded:true}),14)
  prior.captures[0].drawings[0].points[0].price+=1
  assert.equal(await resume(options),9)
  prior.catalog[0].label='Other layout'
  assert.equal(await resume(options),14)
  prior.catalog=layouts
  prior.capturedAt='2020-01-01T00:00:00Z'
  assert.equal(await resume(options),14)
})

test('default migration reads lists once and reads only each saved pane, independent of list size',async()=>{
  const f=fixture(),read=f.api.chart,calls=[]
  f.api.unavailablePanes=true
  f.api.chart=async job=>{
    calls.push(job.kind)
    if(job.kind==='layoutCatalog')return {layouts}
    if(job.kind==='read'){
      assert.equal(job.native,true)
      assert.equal(job.symbol,job.layout.panes[job.pane-1][0])
      assert.ok(!('list' in job)&&!('symbols' in job))
    }
    return read(job)
  }
  f.api.interrupted=async()=>{throw Error('Must not resume an expanded scan')}
  const v=await migrateAll(f.api,core,csv,async()=>{},{personal:true,names:lists.map(l=>l.name)})
  assert.deepEqual(calls,['inventory','open','read','read','read','open','read','read','read','layoutCatalog'])
  assert.equal(v.tasks,6)
  assert.equal(v.lists.length,3)
  assert.equal(v.lists[0].items.length,2)
  assert.equal(f.backup().raw.drawingScope,'saved')
  const corrupt=structuredClone(f.backup().raw)
  corrupt.captures.push(corrupt.captures[0])
  assert.throws(()=>planMigration(corrupt,core,csv),/Unexpected/)
})
test('saved pane migration checks the final layout catalog before writing',async()=>{
  const f=fixture(),read=f.api.chart
  f.api.chart=j=>j.kind==='layoutCatalog'?{layouts:[]}:read(j)
  await assert.rejects(migrateAll(f.api,core,csv,async()=>{}),/layouts changed/)
  assert.ok(!f.events.includes('apply'))
})

test('continue after a submitted workspace without repeating saved panes or duplicating imports',async()=>{
  const f=fixture(),read=f.api.chart,options={personal:true,names:lists.map(l=>l.name)}
  f.api.unavailablePanes=true
  f.api.chart=j=>j.kind==='layoutCatalog'?{layouts}:read(j)
  const run=()=>migrateAll(f.api,core,csv,async()=>{},options)
  await run()
  const source={...f.backup(),calendar:csv}
  f.catalog.delete(source.workspaces[1].name)
  f.api.pendingImport=async()=>source
  f.events.length=0
  const result=await run()
  assert.equal(result.saved.length,2)
  assert.equal(f.events.includes('read'),false)
  assert.equal(f.events.filter(e=>e==='write').length,1)
  assert.equal(f.backup().continued,true)
  f.events.length=0
  f.catalog.values().next().value.panes[0].symbol='OTHER'
  await assert.rejects(run(),/changed/)
  assert.equal(f.events.includes('apply'),false)
  assert.equal(f.events.includes('write'),false)
})

test('standard mode preserves original contracts and verifies optional views without more FYERS reads',async()=>{
  for(const availableViews of [true,false]){
    const f=fixture(),read=f.api.chart
    f.api.standard=f.api.unavailablePanes=true
    f.api.lookup=async()=>null
    f.api.chart=async job=>{
      if(job.kind==='layoutCatalog')return {layouts}
      const response=await read(job)
      if(job.kind==='open'){
        if(job.layout.label.endsWith('3m'))response.panes[1][0]='NSE:DEMO24MARFUT'
        else for(const p of response.panes)p[0]='NSE:DEMO24MARFUT'
      }
      return response
    }
    const result=await migrateAll(f.api,core,csv,async()=>{},{personal:true,availableViews})
    assert.equal(result.tasks,6)
    assert.equal(result.count,5)
    assert.equal(result.unavailable.length,4)
    assert.equal(result.saved.length,availableViews?3:2)
    assert.equal(result.saved[1].panes[1].symbol,'DEMO24MARFUT')
    assert.equal(result.saved[1].panes[1].settings.fyersUnavailableV1,undefined)
    if(availableViews){
      const view=result.saved[2]
      assert.equal(view.panes.length,2)
      assert.equal(view.activePaneId,'p0')
      assert.ok(view.name.endsWith(' · Available'))
      assert.deepEqual(view.panes,[result.saved[1].panes[0],result.saved[1].panes[2]])
      assert.equal(result.views.length,1)
    }
  }
})
