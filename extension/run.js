'use strict'
const el=id=>document.getElementById(id)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const urls=[]
let stopped=false,completed=0,total=0
const coverage=(n,max)=>n+(max?' / '+max:'')+(n===1&&!max?' capture':' captures')
function backupName(bundle,suffix){
  const stem=(bundle.raw.format==='fyers-migration-v1'?'migration':bundle.raw.watchlist||'watchlist').replace(/[^a-z0-9_-]+/gi,'-').slice(0,60).replace(/^today$/,'Today')
  return 'FYERS-'+stem+'-'+suffix+'.json'
}
el('stop').onclick=()=>{stopped=true;el('stop').disabled=true}
function log(message) {
  el('log').textContent+=new Date().toLocaleTimeString()+'  '+message+'\n'
  el('log').scrollTop=el('log').scrollHeight
}
async function calendar(){
  return (await fetch(chrome.runtime.getURL('sessions.csv'))).text()
}
function counts(bundle){
  if(bundle.raw.inventoryOnly)return bundle.raw.listCatalog.length+' lists · '+bundle.raw.catalog.length+' saved layouts · Inventory only'
  if(bundle.raw.format==='fyers-migration-v1')return bundle.raw.lists.length+' watchlists · '+
    (bundle.raw.drawingScope==='saved'?'Saved charts only · ':'Expanded scan · ')+bundle.raw.layouts.length+' layouts · '+bundle.raw.captures.length+' chart captures · '+
    (bundle.evidence?.notes?.length||0)+' conversion notes in backup'
  return coverage(bundle.raw.captures.length,bundle.evidence.tasks)+' · '+bundle.raw.watchlist+'\n'+
    bundle.evidence.instruments.map(i=>i.symbol+'   '+i.unique).join('\n')+
    '\nSource IDs with variants   '+bundle.evidence.conflicts.length
}
// Only store bounded local summaries separately from the single private backup.
async function saveRun(id,mode,status){
  try{
    const {runs=[]}=await chrome.storage.local.get('runs')
    const summary=[new Date().toLocaleString()+' · '+mode+' · v'+chrome.runtime.getManifest().version,
      status,el('detail').textContent.slice(0,320),coverage(completed,total)].join('\n')
    await chrome.storage.local.set({runs:[{id,summary},...runs.filter(r=>r.id!==id)].slice(0,8)})
  }catch{log('Could not save run history in this browser.')}
}
function enableVerification(){
  const button=el('verify')
  button.hidden=false
  button.onclick=async()=>{
    button.disabled=true
    try{
      const reply=await chrome.runtime.sendMessage({type:'verify-latest'})
      if(!reply?.ready)throw Error(reply?.error||'A run is already active. Check its progress tab.')
      location.replace(chrome.runtime.getURL('run.html?verify'))
    }catch(e){
      el('detail').textContent=e.message
      button.disabled=false
    }
  }
}
async function showHistory(){
  el('instructions').hidden=false
  el('history').open=true
  const {runs=[]}=await chrome.storage.local.get('runs').catch(()=>({}))
  const latest=await storeBackup()
  const rows=runs.map(r=>r.summary)
  let stage='Start from FYERS Web',detail='Use the Charts settings tab to launch the transfer.'
  if(!latest){el('progress').hidden=true;el('history').open=!!rows.length}
  if(latest){
    const n=latest.raw?.captures?.length||0
    const max=latest.evidence?.tasks||0
    if(max){el('progress').max=max;el('progress').value=n}
    el('counts').textContent=coverage(n,max)
    stage='Saved capture'
    detail='Open FYERS Charts settings to resume the scan.'
    let checked=false
    if(latest.raw?.format==='fyers-migration-v1'){
      el('counts').textContent=counts(latest)
      stage=latest.partial?'Incomplete migration':'Captured migration'
      detail=latest.partial?'Source backup only. See run history for the last step.':'Saved data has not been verified.'
      if(!latest.partial){
        enableVerification()
        if(latest.verification&&latest.saved)try{
          const v=await verifyMigration(latest.raw,core,latest.calendar,{
            lists:async()=>({lists:latest.verification.lists}),
            readSaved:async name=>latest.saved.find(w=>w.name===name)})
          checked=true
          stage=(v.deferred.length?'Partial migration · ':'Previously ')+ 'verified '+v.count+' drawings'
          detail=v.anchors+' anchors matched the stored exports. '+v.deferred.length+' layouts deferred. '+(v.unavailable?.length||0)+' unavailable panes.'
        }catch(e){detail='Stored verification failed · '+e.message}
      }
    }else if(!latest.partial&&latest.workspace&&n===max&&n>0){
      stage='Captured '+latest.evidence?.unique+' drawings'
      detail='No saved verification result. Check the existing OpenAlgo workspace without importing again.'
      enableVerification()
      try{
        el('counts').textContent=counts(latest)
        if(latest.verification && latest.saved){
          const v=await verifyExisting(latest,core,latest.calendar||await calendar(),async(_,i)=>[latest.saved].flat()[i])
          if(['count','anchors','tasks','name'].some(k=>v[k]!==latest.verification[k]))
            throw Error('Verification totals differ')
          checked=true
          stage='Previously verified '+v.count+' drawings'
          detail=v.anchors+' anchors matched the stored export. Download the verified backup here.'
          el('verify').textContent='Verify again'
        }
      }catch(e){detail='Stored verification could not be confirmed. '+e.message}
    }
    download(latest,backupName(latest,checked?'verified':'latest'),checked?'Verified backup':'Last backup')
    rows.unshift(['Saved capture · '+new Date(latest.raw.capturedAt).toLocaleString(),
      latest.raw.watchlist,latest.workspace?.name,stage+' · '+coverage(n,max),detail].filter(Boolean).join('\n'))
  }
  el('stage').textContent=stage
  el('detail').textContent=detail
  el('log').textContent=rows.join('\n\n')||'No saved runs in this Chrome profile yet.'
}
async function progress(text,done=completed,max=total) {
  completed=done
  total=max
  el('detail').textContent=text
  if(max){el('progress').max=max;el('progress').value=done}
  el('counts').textContent=coverage(done,max)
  log(coverage(done,max)+'   '+text)
  if(el('log').textContent.length>50000)el('log').textContent=el('log').textContent.slice(-40000)
  await chrome.action.setBadgeText({text:done<10000?String(done):Math.floor(done/1000)+'k'})
  if(stopped)throw Error('Stopped by user')
}
function download(data,filename,caption) {
  const a=document.createElement('a')
  const blob=new Blob([JSON.stringify(data)],{type:'application/json'})
  a.href=URL.createObjectURL(blob)
  urls.push(a.href)
  a.download=filename
  a.textContent=caption
  el('files').append(a)
  return {url:a.href,bytes:blob.size}
}
window.addEventListener('pagehide',()=>urls.forEach(u=>URL.revokeObjectURL(u)))
// Store only the current private run. The extension never reads website storage.
async function storeBackup(value,key='latest') {
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('private-transfer',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('backup')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>resolve(request.result)
  })
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('backup',value?'readwrite':'readonly')
      const table=tx.objectStore('backup')
      const work=value?table.put(value,key):table.get(key)
      tx.oncomplete=()=>resolve(work.result)
      tx.onabort=()=>reject(tx.error)
    })
  }finally{db.close()}
}
async function invoke(id,func,arg,world='ISOLATED') {
  const [r]=await chrome.scripting.executeScript({target:{tabId:id},world,func,args:arg===undefined?[]:[arg]})
  if(!r||r.error||r.result==null)throw Error(r?.error?.message||'No response from '+func.name)
  if(r.result.failure)throw Error(r.result.failure)
  return r.result
}
async function newPage(url,windowId) {
  const tab=await chrome.tabs.create({url,windowId,active:true})
  const start=Date.now()
  try {
    while(Date.now()-start<45000){
      const current=await chrome.tabs.get(tab.id)
      if(current.status==='complete' && (current.url===url || (url===tradingURL && isWorkspaceURL(current.url))))return tab.id
      await sleep(350)
    }
    throw Error('Sign in first, then retry '+new URL(url).hostname)
  }catch(e){await chrome.tabs.remove(tab.id).catch(()=>{});throw e}
}
async function main(){
  const tab=await chrome.tabs.getCurrent()
  const {active:a}=await chrome.storage.session.get('active')
  if(!a||a.runner!==tab.id||location.hash==='#instructions'){
    return showHistory()
  }
  const id=crypto.randomUUID()
  let mode=a.verifyOnly?'Verification only':'Full migration',migration=false,preDownloaded=false,sourceAttempted=false
  const remember=status=>saveRun(id,mode,status)
  const persist=()=>chrome.storage.session.set({active:a})
  const activate=id=>chrome.tabs.update(id,{active:true})
  const chart=async job=>{
    if(stopped)throw Error('Stopped by user')
    const info=await chrome.tabs.get(a.scan)
    if(!info.active)await activate(a.scan)
    if(info.url!=='https://trade.fyers.in/')throw Error('FYERS tab changed')
    try{return await invoke(a.scan,fyersCommand,job)}
    catch(e){
      if(job.kind!=='read'||!/tab lost focus|document is not focused/i.test(e.message)||stopped)throw e
      const current=await chrome.tabs.get(a.scan)
      if(current.windowId!==a.windowId||current.url!=='https://trade.fyers.in/')throw Error('Scan tab changed')
      log('Restoring FYERS focus to retry the same chart capture')
      await chrome.windows.update(a.windowId,{focused:true})
      await activate(a.scan)
      await sleep(550)
      // A locked desktop cannot supply a clipboard. Wait for an ordinary
      // foreground return without touching chart data or changing OS settings.
      for(let i=0;i<300;i++){
        if(stopped)throw Error('Stopped by user')
        const state=await invoke(a.scan,fyersCommand,{kind:'foreground'})
        if(state.ready)throw e // retry the same job after checking its identity
        if(!i)log('Waiting for the FYERS window to be visible and focused')
        await sleep(2000)
      }
      throw Error('FYERS was not visible for ten minutes. Scan stopped with checkpoint.')
    }
  }
  let standardState
  let backup,oa,importStarted=false,preferences={},csv,submitted=0
  const trading=tradingURL
  async function selectedList(){
    if(preferences.list)return preferences.list
    const traders=a.trader?[{id:a.trader}]:await chrome.tabs.query({windowId:a.windowId,url:'https://trade.fyers.in/'})
    if(!traders.length)throw Error('Show your watchlist in FYERS Trader or pin its exact name in Watchlist settings.')
    const lists=new Set()
    for(const source of traders){
      const current=await invoke(source.id,fyersCommand,{kind:'current'})
      if(current.collapsed)continue
      if(!current.list)throw Error('Could not read the Trader watchlist name.')
      lists.add(current.list)
    }
    if(!lists.size)throw Error('All Trader watchlists are closed. Show the desired list in one Trader tab or pin its name in Options.')
    if(lists.size>1)throw Error('Different watchlists are visible. Leave only the desired sidebar open or pin its name in Options.')
    return [...lists][0]
  }
  async function readSaved(name){
    return automaticRead(name,async()=>{
      const result=await invoke(oa,openAlgoCommand,{action:'export',workspace:{name}},'MAIN')
      try{return JSON.parse(result.text)}catch{throw Error('OpenAlgo exported invalid JSON')}
    },async(attempt,reason)=>{
      log('Retrying export only · '+attempt+' / 2 · '+reason)
      await sleep(1000*attempt)
      const prior=oa
      oa=await newPage(trading,a.windowId)
      await chrome.tabs.remove(prior).catch(()=>{})
    })
  }
  async function checkStandard(ready){
    const state=await standardRequest(oa,{kind:'check',nonce:id,entries:ready.entries,owner:standardState?.owner})
    if(standardState&&core.stable(standardState.entries)!==core.stable(state.entries))
      throw Error('Saved workspaces changed during migration. Check OpenAlgo.')
    standardState=state
  }
  const api={
    async prepare(){
      const list=migration?(preferences.names?.length?preferences.names.length+' lists and all layouts':preferences.personal?'Personal watchlists and all layouts':'All watchlists and layouts'):await selectedList()
      log(migration?list:'Selected watchlist · '+list)
      if(a.trader){
        const settings=await chrome.tabs.get(a.settings)
        if(settings.windowId!==a.windowId)throw Error('Use the same window as the FYERS Charts settings tab.')
        await activate(a.settings)
        await sleep(900)
      }
      const original=await inspectSetting(a)
      await chrome.storage.session.set({chartsTab:a.settings})
      log('Initial chart autosave '+(original?'on':'off'))
      oa=await newPage(trading,a.windowId)
      log('Waiting for the OpenAlgo workspace grid')
      const ready=await invoke(oa,openAlgoCommand,{action:'ready'})
      api.standard=migration&&!ready.instrumentDrawings
      if(api.standard){
        if(preferences.expanded)throw Error('Standard OpenAlgo supports saved charts. Turn off Expanded scan in Options.')
        await checkStandard(ready)
        log('Standard OpenAlgo · importing saved layouts without opening charts')
      }
      api.unavailablePanes=api.standard||ready.unavailablePanes
      log('Workspace controls ready after '+ready.clicks+' menu openings')
      if(original) {
        a.restore=true
        await persist()
        await setAutosave(a,false)
      } else {
        await activate(a.settings)
        await sleep(900)
        if(await inspectSetting(a))throw Error('Chart Autosave changed')
      }
      a.scanStarted=true
      a.scan=await newPage('https://trade.fyers.in/',a.windowId)
      await persist()
      el('stop').hidden=false
      return list
    },
    chart,readSaved,
    async restoreList(list){
      if(a.scan)await invoke(a.scan,fyersCommand,{kind:'restoreList',list})
    },
    async lookup(source){
      if(stopped)throw Error('Stopped by user')
      return (await invoke(oa,openAlgoCommand,{action:'lookup',workspace:{source}})).pair
    },
    async reopen(){
      const old=oa
      oa=await newPage(trading,a.windowId)
      if(old)await chrome.tabs.remove(old).catch(()=>{})
      const ready=await invoke(oa,openAlgoCommand,{action:'ready'})
      if(standardState)await checkStandard(ready)
      else if(!ready.instrumentDrawings&&!backup?.raw?.standard)throw Error('OpenAlgo workspace support changed')
    },
    async lists(kind,lists){
      if(stopped)throw Error('Stopped by user')
      if(standardState)await standardRequest(oa,{kind:'confirm',nonce:id,...standardState})
      if(kind==='apply'){
        if(!preDownloaded)throw Error('Waiting for confirmed backup')
        importStarted=true
        el('stop').hidden=true
      }
      return invoke(oa,nativeLists,{kind,lists})
    },
    async snapshot(bundle){
      sourceAttempted=true
      await api.backup(bundle)
      const filename=backupName(backup,'source')
      const {url,bytes}=download(backup,filename,'Source backup')
      const file=await completeDownload(chrome.downloads,url,filename,bytes,sleep)
      preDownloaded=true
      log('Downloaded '+file)
    },
    async restore(){
      if(a.scan){
        await chrome.tabs.remove(a.scan).catch(async e=>{
          if(await chrome.tabs.get(a.scan).catch(()=>null))throw e
        })
        delete a.scan
        await persist()
      }
      if(a.restore) {
        await setAutosave(a,true)
        a.restore=false
        await persist()
      }
      if(oa&&a.scanStarted)log('Chart settings restored')
    },
    async pendingImport(){
      return storeBackup()
    },
    async interrupted(){
      return storeBackup()
    },
    async loadCheckpoint(base){
      const prior=await storeBackup()
      if(prior?.raw?.watchlist!==base.list||JSON.stringify(prior.raw.symbols)!==JSON.stringify(base.symbols)||
         !Number.isFinite(Date.parse(prior.raw.capturedAt))||
         Date.now()-Date.parse(prior.raw.capturedAt)>86400000)return null
      if(prior?.partial)log('Checking '+prior.raw.captures.length+' stored captures against the live layout list')
      return prior?.partial?prior:null
    },
    async checkpoint(raw){
      if(migration)backup={raw,partial:true}
      await storeBackup({raw,partial:true})
      await remember('Last checkpoint')
    },
    async backup(bundle){
      backup={...bundle,calendar:csv}
      await storeBackup(backup)
    },
    async preflight(workspaces){
      if(!workspaces.length)return []
      await activate(oa)
      const ready=await invoke(oa,openAlgoCommand,{action:'ready'})
      const {names,instrumentDrawings,unavailablePanes}=ready
      if(standardState)await checkStandard(ready)
      if(!unavailablePanes&&workspaces.some(w=>w.panes.some(p=>p.settings?.fyersUnavailableV1)))
        throw Error('OpenAlgo unavailable pane support changed')
      if(migration&&!instrumentDrawings&&!standardState)throw Error('OpenAlgo workspace support changed')
      if(names.length+workspaces.filter(w=>!names.includes(w.name)).length>100)throw Error('Not enough free OpenAlgo workspace slots')
      for(const w of workspaces)if(names.filter(n=>n===w.name).length>1)throw Error('Duplicate workspace names')
      return names
    },
    async importAndRead(workspace){
      if(stopped)throw Error('Stopped by user')
      el('stop').hidden=true
      await activate(oa)
      if(standardState){
        if(!preDownloaded)throw Error('Waiting for confirmed source backup')
        const {saved,revision}=await standardRequest(oa,{kind:'append',nonce:id,...standardState,workspace})
        submitted++
        standardState.entries.push([saved.id,saved.name])
        standardState.revision=revision
        return {saved,reused:false}
      }
      let result
      try{
        result=await invoke(oa,openAlgoCommand,{action:'transfer',workspace})
      }catch(e){
        if(!/No response|frame was removed|tab was closed/i.test(e.message))throw e
        importStarted=true
        log('Submission uncertain. Checking only the saved export.')
        return {saved:await readSaved(workspace.name),reused:false}
      }
      if(!result.reused){importStarted=true;submitted++}
      log(result.reused?'Verifying existing workspace':'Workspace submitted once. Waiting for the saved export.')
      const saved=await readSaved(workspace.name)
      return {...result,saved}
    }
  }
  try {
    preferences=(await chrome.storage.local.get('preferences')).preferences||{}
    if(!a.verifyOnly&&!preferences.legacy&&!preferences.all&&!preferences.names?.length)
      throw Error('Choose watchlists in setup before starting a migration.')
    preferences.personal=preferences.personal!==false
    migration=!a.verifyOnly&&preferences.legacy!==true
    if(!migration&&!a.verifyOnly)mode='Single-list transfer'
    if(migration)mode=preferences.expanded?'Expanded symbol scan':'Saved charts and watchlists'
    el('stage').textContent=mode
    log(mode+' v'+chrome.runtime.getManifest().version)
    await remember('Started')
    csv=preferences.calendar||await calendar()
    let outcome
    if(a.verifyOnly){
      el('stage').textContent='Verifying saved workspace'
      backup=await storeBackup()
      csv=backup?.calendar||await calendar()
      migration=backup?.raw?.format==='fyers-migration-v1'
      if(migration){
        if(backup.partial)throw Error('Partial capture only')
        await api.reopen()
        outcome=await verifyMigration(backup.raw,core,csv,api)
      }else outcome=await verifyExisting(backup,core,csv,async name=>{
        await progress('Reading '+name+' without importing',backup.raw.captures.length,backup.raw.captures.length)
        if(!oa)oa=await newPage(trading,a.windowId)
        return readSaved(name)
      })
    }else{
      outcome=migration?await migrateAll(api,core,csv,progress,preferences):
        await executeTransfer(api,core,csv,progress,preferences)
    }
    const {saved,...result}=outcome
    const deferred=result.deferred?.length||0
    completed=total=result.tasks
    const verified={...backup,calendar:csv,saved,verification:result,verifiedAt:new Date().toISOString(),
      run:{id,version:chrome.runtime.getManifest().version,mode:a.verifyOnly?'verification-only':'transfer',submitted}}
    await storeBackup(verified)
    el('stage').textContent=migration?'Verified '+result.lists.length+' lists, '+(saved.length-(result.views?.length||0))+' layouts and '+result.count+' drawings':result.count?'Verified '+result.count+' drawings':'No drawings found'
    el('detail').textContent=(migration?(backup.raw.drawingScope==='saved'?'Saved charts':'Expanded symbol scan'):backup.raw.watchlist)+' · '+result.anchors+' anchors matched · '+[saved].flat().length+' workspaces · '+submitted+' submitted'
    if(result.unavailable?.length)
      el('detail').textContent+=' · '+result.unavailable.length+' unavailable panes preserved without live data'
    if(backup.raw.standard){
      el('detail').textContent+=' · Verified saved data. Opening charts requires working history.'
      if(result.unavailable.length)el('detail').textContent+=' OpenAlgo may not open layouts with unavailable contracts.'
      if(result.views?.length)el('detail').textContent+=' Open the '+result.views.length+' extra “Available” views for matched charts.'
    }
    if(deferred){
      el('stage').textContent='Partial migration · '+result.lists.length+' lists and '+saved.length+' layouts verified'
      el('detail').textContent=deferred+' layouts need unavailable contracts. Original charts retained in backup. '+result.count+' drawings verified in imported layouts.'
    }
    el('counts').textContent=counts(backup)
    if(backup.raw.standard&&result.unavailable.length)
      el('counts').textContent+='\nUnavailable contracts in '+[...new Set(result.unavailable.map(x=>saved[x.layout].name))].join(', ')
    try{
      const filename=backupName(verified,deferred?'partial-verified':'verified')
      const {url,bytes}=download(verified,filename,deferred?'Partial migration backup':'Verified backup')
      const file=await completeDownload(chrome.downloads,url,filename,bytes,sleep)
      el('detail').textContent+=' · Downloaded '+file
    }catch(e){
      el('detail').textContent+=' · Backup download unconfirmed. '+e.message+'. Use Verified backup.'
      await remember(el('stage').textContent)
      await chrome.action.setBadgeText({text:'FILE'})
      return
    }
    await remember(el('stage').textContent)
    await chrome.action.setBadgeText({text:deferred?'PART':'OK'})
    log('Verified saved export')
  } catch(e) {
    if(migration&&!a.verifyOnly&&backup?.raw&&!sourceAttempted){
      try{await api.snapshot({...backup,interruption:String(e.message).slice(0,240)})}catch(reason){log('Source download unconfirmed · '+reason.message)}
    }
    el('stage').textContent=a.restore?'Check Chart Autosave now':a.verifyOnly?'Verification stopped':'Transfer stopped'
    el('detail').textContent=String(e.message)+(a.restore?' · Restore Chart Autosave in FYERS settings.':'')+
      (importStarted&&migration?' · Some lists or workspaces may have been saved. Verification incomplete.':
        importStarted?' · Workspace submitted. Click the extension on OpenAlgo Trading to retry verification only.':
        a.verifyOnly?' · Verification only. No workspace was imported.':' · No import attempted.')
    if(backup?.raw?.inventoryOnly)el('counts').textContent=counts(backup)
    el('instructions').hidden=false
    log(el('detail').textContent)
    await remember(el('stage').textContent)
    await chrome.action.setBadgeText({text:a.restore?'SOS':'ERR'})
    const last=await storeBackup().catch(()=>null)
    const same=last&&last.raw?.capturedAt===backup?.raw?.capturedAt&&!!backup
    if(last&&!preDownloaded)download(last,backupName(last,'last-backup'),'Backup · '+(last.raw.watchlist||'migration'))
    if(same&&(last.workspace||last.workspaces)&&!a.restore)enableVerification()
    if(!completed)el('progress').value=0
    if(oa&&!importStarted&&!a.verifyOnly)await chrome.tabs.remove(oa).catch(()=>{})
  } finally {
    if(oa&&(a.verifyOnly||backup?.evidence?.unique===0))await chrome.tabs.remove(oa).catch(()=>{})
    el('stop').hidden=true
    if(!a.restore)await chrome.storage.session.remove('active')
    await activate(a.runner)
  }
}
main().catch(e=>{el('stage').textContent='Setup failed';el('detail').textContent=e.message})
