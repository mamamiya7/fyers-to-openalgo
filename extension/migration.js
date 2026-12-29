'use strict'
// The durable identity is a saved layout, a slot in its grid and an instrument.
// Watchlist membership is independent and never decides which drawings to combine.
function requireMigration(ok,reason){if(!ok)throw Error(reason)}
function timeframe(text){
  const m=/^(\d+)\s*(seconds?|minutes?|hours?|days?|weeks?|months?)$/i.exec(text)
  if(!m||+m[1]<1||+m[1]>1440)throw Error('Unsupported FYERS interval '+text)
  const unit=m[2].toLowerCase().replace(/s$/,'')
  if(unit==='hour')return m[1]+'h'
  if(+m[1]===1&&['day','week','month'].includes(unit))return {day:'D',week:'W',month:'M'}[unit]
  return m[1]+({second:'s',minute:'m',day:'D',week:'W',month:'M'})[unit]
}
function gridFor(bounds){
  requireMigration(bounds?.length>0&&bounds.length<=16,'Expected 1 to 16 chart regions')
  // Collapse opposing divider edges, retaining pane spans and relative widths.
  function axis(start,end){
    const cuts=[]
    for(const x of bounds.flatMap(b=>[b[start],b[end]]).sort((a,b)=>a-b)){
      requireMigration(Number.isFinite(x),'Invalid pane geometry')
      if(!cuts.length||x-cuts.at(-1)>12)cuts.push(x)
      else cuts[cuts.length-1]=(cuts.at(-1)+x)/2
    }
    const weights=cuts.slice(1).map((x,i)=>Math.round((x-cuts[i])*100)/100)
    // The workspace library caps each relative weight at 1000.
    // Scale the entire axis together to keep all proportions unchanged.
    const max=Math.max(...weights)
    if(max>1000)for(let i=0;i<weights.length;i++)weights[i]=weights[i]*1000/max
    const at=x=>cuts.findIndex(y=>Math.abs(x-y)<=12)
    return {weights,at}
  }
  const x=axis('left','right'),y=axis('top','bottom')
  const rows=y.weights.length,columns=x.weights.length,used=new Set()
  const slots=bounds.map((b,i)=>{
    const row=y.at(b.top),column=x.at(b.left),rowSpan=y.at(b.bottom)-row,columnSpan=x.at(b.right)-column
    requireMigration(row>=0&&column>=0&&rowSpan>0&&columnSpan>0,'Invalid pane bounds')
    for(let r=row;r<row+rowSpan;r++)for(let c=column;c<column+columnSpan;c++){
      const pos=r*columns+c
      requireMigration(!used.has(pos),'Overlapping FYERS chart regions')
      used.add(pos)
    }
    return {paneId:'p'+i,row,column,rowSpan,columnSpan}
  })
  requireMigration(used.size===rows*columns,'Incomplete FYERS chart grid')
  return {rows,columns,slots,rowWeights:y.weights,columnWeights:x.weights}
}
function sourcesFor(lists){
  const bySymbol=new Map()
  for(const list of lists)for(const symbol of list.symbols)
    if(!bySymbol.has(symbol))bySymbol.set(symbol,list)
  return bySymbol
}
// Saved panes do not depend on any list. Earlier backups used the expanded scope.
function drawingSources(raw){
  const scope=raw.drawingScope??'expanded'
  requireMigration(['saved','expanded'].includes(scope),'Unknown drawing scope')
  return scope==='saved'?new Map():sourcesFor(raw.lists)
}
function* migrationJobs(layout,bySymbol){
  for(const [i,[original]] of layout.panes.entries()){
    const pane=i+1
    yield {pane,symbol:original,native:true}
    for(const symbol of bySymbol.keys())if(symbol!==original)yield {pane,symbol,native:false}
  }
}
function nativeNames(layouts){
  const used=new Set(layouts.map(l=>l.name)),duplicates=new Set()
  for(const {name} of layouts)if(layouts.filter(l=>l.name===name).length>1)duplicates.add(name)
  return layouts.map(({name,label})=>{
    let result=name
    if(duplicates.has(name)){
      const suffix=label.slice(name.length).trim()
      result=name+' · '+suffix
      requireMigration(!used.has(result),'Ambiguous layout name '+result)
      used.add(result)
    }
    requireMigration(result.trim()===result&&result.length>0&&result.length<=100,'Invalid workspace name '+result)
    return result
  })
}
// A layout containing a retired contract cannot open in OpenAlgo. Keep its
// original panes and native captures in the archive, never substitute tickers.
function availableScope(raw){
  if(!raw.deferred?.length)return raw
  const indices=raw.layouts.map((_,i)=>i).filter(i=>!raw.deferred.includes(i))
  const fullNames=nativeNames(raw.layouts)
  return {...raw,layouts:indices.map(i=>raw.layouts[i]),catalog:indices.map(i=>raw.catalog[i]),
    originalNames:indices.map(i=>fullNames[i]),
    captures:raw.captures.filter(c=>indices.includes(c.layout)).map(c=>({...c,layout:indices.indexOf(c.layout)}))}
}
function planMigration(raw,core,csv){
  raw=availableScope(raw)
  const {lists,layouts,catalog,captures,mapping}=raw
  requireMigration(raw.format==='fyers-migration-v1'&&layouts.length===catalog.length&&
    new Set(catalog.map(l=>l.label)).size===catalog.length,'Incomplete layout inventory')
  const bySymbol=drawingSources(raw),destinations=new Map(),names=raw.originalNames||nativeNames(layouts)
  function target(source){
    const [exchange,symbol]=core.resolveTarget(source,mapping)
    const key=exchange+':'+symbol
    requireMigration(!destinations.has(key)||destinations.get(key)===source,'Ambiguous mapping for '+key)
    destinations.set(key,source)
    return {exchange,symbol}
  }
  const watchlists=lists.map(l=>({name:l.name,items:l.symbols.map(target)}))
  const resolve=core.sessionResolver(csv)
  let cursor=0,count=0,anchors=0
  const notes=[],unavailable=[],workspaces=layouts.map((layout,index)=>{
    requireMigration(layout.label===catalog[index].label&&layout.name===catalog[index].name&&
      layout.bounds.length===layout.panes.length,'Changed layout identity')
    const grid=gridFor(layout.bounds),panes=[],other=[]
    for(const {pane,symbol,native} of migrationJobs(layout,bySymbol)){
      const capture=captures[cursor++]
      requireMigration(capture?.layout===index&&capture.pane===pane&&capture.symbol===symbol,
        'Missing or misfiled capture in '+layout.name+' pane '+pane+' '+symbol)
      const records=core.validateDrawings(capture.drawings)
      const archived=native&&raw.unavailablePanes===true&&raw.unresolved.includes(symbol)&&!raw.mapping[symbol]
      if(archived)requireMigration(/^[A-Z0-9_]+:[A-Z0-9_.& -]+$/.test(symbol),'Invalid unavailable ticker')
      const t=archived?{exchange:symbol.split(':')[0],symbol:symbol.split(':')[1]}:target(symbol)
      requireMigration(records.count===capture.count&&(!records.count||records.symbol===symbol),'Source symbol or count changed')
      requireMigration(!records.offsets||['NSE','BSE','NSE_INDEX','BSE_INDEX','NFO','BFO'].includes(t.exchange),
        'No verified offset calendar for '+symbol)
      const doc={version:2,drawings:records.drawings.map((d,i)=>{
        requireMigration(/^[a-zA-Z0-9_-]{1,96}$/.test(d.id),'Unsupported drawing ID')
        const {drawing,note}=core.translateDrawing(d,d.points.map(resolve),i+1)
        if(note)notes.push({layout:index,pane,symbol,id:d.id,note})
        count++
        anchors+=drawing.points.length
        return drawing
      })}
      if(native){
        const p=createTemplate().panes[0]
        p.chart.drawings=doc
        if(archived){
          p.settings.fyersUnavailableV1=symbol
          unavailable.push({layout:index,pane,symbol})
        }
        panes.push({...p,...t,id:'p'+(pane-1),interval:timeframe(layout.panes[pane-1][1])})
        other.push([])
      }else if(records.count){
        other[pane-1].push([encodeURIComponent(t.exchange)+':'+encodeURIComponent(t.symbol),doc])
      }
    }
    panes.forEach((p,i)=>{
      other[i].sort(([a],[b])=>a<b?-1:a>b?1:0)
      if(raw.standard){
        requireMigration(raw.drawingScope==='saved'&&!other[i].length,'Standard mode accepts saved charts only')
        delete p.settings.fyersUnavailableV1
      }else p.settings.instrumentDrawingsV1=JSON.stringify(other[i])
    })
    const active=layout.activePane??1
    requireMigration(Number.isInteger(active)&&active>=1&&active<=panes.length,'Invalid active pane')
    if(layout.activePane==null)notes.push({layout:index,note:'FYERS did not identify the active pane. Selected the first pane.'})
    const now=Date.parse(raw.capturedAt)
    const workspace={kind:'workspace',version:1,id:'migration-'+now+'-'+index,name:names[index],
      createdAt:now,updatedAt:now,activePaneId:'p'+(active-1),layout:grid,panes,
      sync:{crosshair:false,symbol:false,interval:false,viewport:false}}
    requireMigration(new TextEncoder().encode(JSON.stringify(workspace)).length<5*1024*1024-128,
      'Workspace exceeds OpenAlgo file limit · '+workspace.name)
    return workspace
  })
  requireMigration(cursor===captures.length,'Unexpected or repeated chart captures')
  // A single expired contract can prevent the entire stock grid from opening.
  // Keep the originals first. Extra views are derived only from these same captures.
  const views=[]
  if(raw.standard&&raw.availableViews){
    const used=new Set(names.map(n=>n.toLowerCase()))
    for(const [index,w] of workspaces.slice().entries()){
      const missing=new Set(unavailable.filter(u=>u.layout===index).map(u=>'p'+(u.pane-1)))
      const panes=w.panes.filter(p=>!missing.has(p.id))
      if(!missing.size||!panes.length)continue
      const name=w.name.slice(0,84).trimEnd()+' · Available'
      requireMigration(!used.has(name.toLowerCase()),'Available view name conflict · '+name)
      used.add(name.toLowerCase())
      const activePaneId=missing.has(w.activePaneId)?panes[0].id:w.activePaneId
      const layout={rows:1,columns:panes.length,rowWeights:[1],columnWeights:panes.map(()=>1),
        slots:panes.map((p,column)=>({paneId:p.id,row:0,column,rowSpan:1,columnSpan:1}))}
      const view={...w,id:w.id+'-available',name,activePaneId,layout,panes}
      requireMigration(new TextEncoder().encode(JSON.stringify(view)).length<5*1024*1024-128,'Available view exceeds file limit')
      workspaces.push(view)
      views.push({layout:index,name,panes:panes.map(p=>p.id)})
    }
  }
  return {workspaces,watchlists,evidence:{tasks:cursor,count,anchors,notes,unavailable,...(raw.standard?{views}:{})}}
}
function verifyWorkspace(expected,saved,core){
  const equal=(a,b,msg)=>requireMigration(core.stable(a)===core.stable(b),expected.name+' · '+msg)
  requireMigration(saved?.kind==='workspace'&&saved.name===expected.name&&saved.version===1,'Wrong saved workspace')
  for(const k of ['symbol','interval','crosshair','viewport'])equal(saved.sync?.[k],expected.sync[k],'Sync changed · '+k)
  equal(saved.activePaneId,expected.activePaneId,'Active chart changed')
  for(const k of ['rows','columns','slots','rowWeights','columnWeights'])equal(saved.layout?.[k],expected.layout[k],'Grid differs · '+k)
  equal(saved.panes.length,expected.panes.length,'Pane count differs')
  for(const p of expected.panes){
    const got=saved.panes.find(s=>s.id===p.id)
    for(const k of ['symbol','exchange','interval','chartType'])equal(got?.[k],p[k],p.id+' · '+k+' changed')
    equal(got.chart.drawings,p.chart.drawings,p.id+' · Displayed drawings differ')
    equal(got.settings?.fyersUnavailableV1??null,p.settings.fyersUnavailableV1??null,'Unavailable ticker changed')
    const other=got.settings?.instrumentDrawingsV1
    if(p.settings.instrumentDrawingsV1===undefined){
      requireMigration(other==null||typeof other==='string'&&core.stable(JSON.parse(other))==='[]','Unexpected extra drawing sets')
      continue
    }
    requireMigration(typeof other==='string','OpenAlgo discarded instrument drawings')
    equal(JSON.parse(other),JSON.parse(p.settings.instrumentDrawingsV1),p.id+' · Other instrument drawings differ')
  }
}
async function verifyMigration(raw,core,csv,api){
  const {workspaces,watchlists,evidence}=planMigration(raw,core,csv)
  const lists=await api.lists('verify',watchlists)
  requireMigration(core.stable(lists.lists)===core.stable(watchlists),'Saved watchlists differ')
  const saved=[]
  for(const w of workspaces){
    const actual=await api.readSaved(w.name)
    verifyWorkspace(w,actual,core)
    saved.push(actual)
  }
  return {saved,lists:lists.lists,...evidence,deferred:raw.deferred||[]}
}
// One runner handles capture, then one create-only commit after restoration and backup.
async function migrateAll(api,core,csv,progress,options={}){
  let initialList,raw,pending
  const personal=options.personal===true
  const expanded=options.expanded===true
  try{
    await api.prepare()
    await progress(options.names?.length?'Reading '+options.names.length+' selected lists and all layouts':'Reading all watchlists and saved layouts',0,0)
    const inventory=await api.chart({kind:'inventory',checkCapacity:true,names:options.names,personal})
    if(inventory.capacity){
      const size=inventory.capacity.length,large=inventory.capacity.filter(l=>l.count>250).length
      raw={format:'fyers-migration-v1',capturedAt:new Date().toISOString(),lists:[],layouts:[],
        catalog:inventory.layouts,captures:[],listCatalog:inventory.capacity,inventoryOnly:true}
      throw Error('FYERS has '+size+' lists, '+large+' over 250 symbols. OpenAlgo supports 50 lists, 250 symbols each and names up to 64 characters. Inventory only.')
    }
    const {lists,layouts:catalog}=inventory
    if(expanded)initialList=inventory.initialList
    const bySymbol=sourcesFor(lists)
    raw={format:'fyers-migration-v1',capturedAt:new Date().toISOString(),lists,catalog,layouts:[],captures:[],mapping:{}}
    raw.drawingScope=expanded?'expanded':'saved'
    if(api.standard){
      raw.standard=true
      raw.availableViews=options.availableViews!==false
    }
    // A completed source snapshot can outlive an interrupted destination
    // import. Restrict continuation to the same short-lived, named scope.
    if(!expanded&&personal&&options.names?.length&&api.unavailablePanes&&api.pendingImport){
      const candidate=await api.pendingImport()
      const source=candidate?.raw,age=Date.now()-Date.parse(source?.capturedAt)
      if(source?.format===raw.format&&!!source.standard===!!raw.standard&&source.availableViews===raw.availableViews&&source.drawingScope==='saved'&&source.personal&&source.unavailablePanes&&
        !source.deferred?.length&&!candidate.partial&&!candidate.verification&&candidate.before&&
        Array.isArray(candidate.workspaces)&&candidate.calendar===csv&&age>=0&&age<30*60000&&
        core.stable(source.lists)===core.stable(lists)&&core.stable(source.catalog)===core.stable(catalog)&&
        !Object.keys(options.overrides||{}).length){
        const original=planMigration(source,core,csv)
        requireMigration(core.stable(original.workspaces)===core.stable(candidate.workspaces)&&
          core.stable(original.watchlists)===core.stable(candidate.watchlists),'Interrupted snapshot changed')
        const savedNames=await api.preflight(original.workspaces)
        if(original.workspaces.some(w=>savedNames.includes(w.name)&&!candidate.before.workspaceNames.includes(w.name))){
          pending=candidate
          raw=source
          await progress('Source already captured. Checking saved OpenAlgo data',raw.captures.length,raw.captures.length)
        }
      }
    }
    if(!pending){
      const chartSymbols=drawingSources(raw)
      // Only a recent interrupted migration with identical, explicitly chosen
      // lists and layout catalog can supply a prefix. Reopen each layout and
      // re-read the native chart and a non-empty document before reusing a pane.
      const previous=expanded&&personal&&options.names?.length&&api.interrupted?await api.interrupted():null
      const prior=previous?.raw
      const age=Date.now()-Date.parse(prior?.resumedFrom||prior?.capturedAt)
      const canResume=previous?.partial&&prior?.format===raw.format&&prior.drawingScope!=='saved'&&prior.personal===true&&
        prior.unavailablePanes===true&&api.unavailablePanes===true&&age>=0&&age<2*3600000&&
        core.stable(prior.lists)===core.stable(lists)&&core.stable(prior.catalog)===core.stable(catalog)
      if(!canResume)await api.checkpoint(raw)
      requireMigration(lists.length<=50&&lists.every(l=>l.name.length<=64&&l.symbols.length<=250),
        'FYERS inventory exceeds OpenAlgo list limits')
      requireMigration(catalog.length&&catalog.length<=100,'No saved layouts or more than 100 layouts')
      nativeNames(catalog)
      if(personal||raw.standard){
        raw.personal=personal
        raw.unavailablePanes=api.unavailablePanes===true
        raw.unresolved=[]
        raw.deferred=[]
        for(const source of bySymbol.keys()){
          try{raw.mapping[source]=core.resolveTarget(source,options.overrides)}
          catch{
            const pair=await api.lookup(source)
            if(!pair)throw Error('No exact OpenAlgo watchlist contract for '+source)
            raw.mapping[source]=core.resolveTarget(source,{[source]:pair})
          }
        }
        const listsForCheck=lists.map(l=>({name:l.name,items:l.symbols.map(s=>{
          const [exchange,symbol]=raw.mapping[s]
          return {exchange,symbol}
        })}))
        await api.lists('preflight',listsForCheck)
      }
      await progress(lists.length+' watchlists · '+bySymbol.size+' distinct instruments · '+catalog.length+' layouts',0,0)
      for(const [index,entry] of catalog.entries()){
        const prefix='Layout '+(index+1)+'/'+catalog.length+' · '+entry.name
        await progress(prefix,raw.captures.length,0)
        const opened=await api.chart({kind:'open',layout:entry,chartTicker:chartTicker(entry)})
        const {name,panes,bounds,activePane}=opened
        requireMigration(name===entry.name&&panes?.length&&bounds?.length===panes.length,'Missing pane geometry · '+name)
        gridFor(bounds)
        const layout={...entry,panes,bounds,activePane}
        raw.layouts.push(layout)
        let deferred=false
        if(personal||raw.standard){
          for(const [source] of panes){
            if(!raw.mapping[source]&&!raw.unresolved.includes(source)){
              try{raw.mapping[source]=core.resolveTarget(source,options.overrides)}
              catch{
                const pair=await api.lookup(source)
                if(pair)raw.mapping[source]=core.resolveTarget(source,{[source]:pair})
                else raw.unresolved.push(source)
              }
            }
            if(!raw.mapping[source]&&!raw.unavailablePanes)deferred=true
          }
          if(deferred){
            raw.deferred.push(index)
            await progress(prefix+' · unavailable contract, preserving original charts in backup',raw.captures.length,0)
          }
        }
        const old=canResume&&prior.layouts[index]
        const reuse=old&&core.stable(old.panes)===core.stable(panes)&&old.label===entry.label
        let matching=false,confirmed=false
        for(const job of migrationJobs(layout,deferred?new Map():chartSymbols)){
          const {symbol,pane,native}=job,source=native?null:chartSymbols.get(symbol)
          if(native){matching=!!reuse;confirmed=false}
          const cached=matching&&prior.captures[raw.captures.length]
          if(!cached||cached.pane!==pane||cached.symbol!==symbol||cached.layout!==index)matching=false
          if(!native&&matching&&confirmed){
            raw.captures.push(cached)
            raw.resumedFrom=prior.resumedFrom||prior.capturedAt
            raw.reused=(raw.reused||0)+1
            continue
          }
          let drawings
          for(let attempt=0;attempt<3;attempt++){
            try{
              const capture=await api.chart({...job,layout,kind:'read',migration:true,focus:native||attempt>0,
                ...(source?{list:source.name,symbols:source.symbols}:{})})
              requireMigration(Number.isSafeInteger(capture.count)&&capture.count>=0,'Invalid drawing count')
              const result=capture.count?core.readDrawings(capture.html,capture.count):{drawings:[]}
              requireMigration(!capture.count||result.symbol===symbol,'Copied symbol mismatch')
              drawings=result.drawings
              break
            }catch(e){
              if(attempt===2||/unsafe|save during|synchronization|changed|stopped/i.test(e.message))
                throw Error(prefix+' · pane '+pane+' · '+symbol+' · '+e.message)
            }
          }
          if(matching){
            if(core.stable(cached.drawings)!==core.stable(drawings))matching=false
            else if(drawings.length)confirmed=true
          }
          raw.captures.push({layout:index,pane,symbol,drawings,count:drawings.length})
          await progress(prefix+' · pane '+pane+' · '+symbol+' · '+drawings.length+' drawings',raw.captures.length,0)
          if(raw.captures.length%25===0)await api.checkpoint(raw)
        }
        if(raw.reused)await progress(prefix+' · '+raw.reused+' checks reused from the interrupted scan so far',raw.captures.length,0)
        await api.checkpoint(raw)
      }
      if(expanded){
        await api.chart({kind:'restoreList',list:initialList})
        initialList=null
        const end=await api.chart({kind:'inventory',names:options.names,personal})
        requireMigration(core.stable(lists)===core.stable(end.lists)&&core.stable(catalog)===core.stable(end.layouts),
          'FYERS lists or layouts changed during capture')
      }else{
        const end=await api.chart({kind:'layoutCatalog'})
        requireMigration(core.stable(catalog)===core.stable(end.layouts),'FYERS layouts changed during capture')
      }
    }
  }finally{
    try{if(initialList)await api.restoreList(initialList)}
    finally{try{await api.restore()}finally{if(raw&&!pending)await api.checkpoint(raw)}}
  }
  const n=raw.captures.length
  await progress('Resolving exact OpenAlgo instruments',n,n)
  const all=new Set(personal||raw.standard?[]:[...sourcesFor(raw.lists).keys(),...raw.captures.map(c=>c.symbol)])
  const unresolved=[]
  for(const source of all){
    try{raw.mapping[source]=core.resolveTarget(source,options.overrides)}
    catch{
      if(Object.hasOwn(options.overrides||{},source))throw Error('Invalid override · '+source)
      const match=await api.lookup(source)
      if(match)raw.mapping[source]=core.resolveTarget(source,{[source]:match})
      else unresolved.push(source)
    }
  }
  if(!personal&&!raw.standard)raw.unresolved=unresolved
  if(unresolved.length){
    await api.snapshot({raw,partial:true})
    throw Error('No exact OpenAlgo match for '+unresolved.length+' instruments. See unresolved in backup · '+unresolved.slice(0,3).join(', '))
  }
  const plan=planMigration(raw,core,csv)
  const {workspaces,watchlists}=plan
  const before=await api.lists('preflight',watchlists)
  const names=await api.preflight(workspaces)
  for(const w of workspaces)if(names.includes(w.name))verifyWorkspace(w,await api.readSaved(w.name),core)
  if(pending){
    requireMigration(workspaces.some(w=>names.includes(w.name)&&!pending.before.workspaceNames.includes(w.name)),
      'No previously submitted matching workspace. Start with a fresh capture.')
  }
  await api.snapshot({raw,before:pending?.before||{lists:before.existing,workspaceNames:names},...plan,
    ...(pending?{continued:true}:{})})
  await progress('Backup confirmed. Creating missing lists and workspaces',n,n)
  await api.lists('apply',watchlists)
  for(const w of workspaces){
    await progress('Saving '+w.name,n,n)
    if(!names.includes(w.name))verifyWorkspace(w,(await api.importAndRead(w)).saved,core)
  }
  await progress('Reopening OpenAlgo and checking every list, pane and drawing',n,n)
  await api.reopen()
  return verifyMigration(raw,core,csv,api)
}
if(typeof module!=='undefined')module.exports={planMigration,verifyWorkspace,verifyMigration,migrateAll,gridFor,timeframe}
