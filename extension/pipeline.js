'use strict'
function createTemplate(){
  return {kind:'workspace',version:1,panes:[{id:'p0',exchange:'NSE_INDEX',symbol:'NIFTY',
    interval:'1m',chartType:'candlestick',chart:{version:1,timezone:'Asia/Kolkata'},
    settings:{},volume:true,magnet:'off',stay:false,comparisons:[],comparisonMode:'percent'}]}
}
function chartTicker(entry){
  const text=entry.label.slice(entry.name.length+1).split(',')[0]
  // This is an observed display-name mapping, not a general futures expiry rule.
  if(text==='NIFTY 25 Apr 24 FUT')return 'NSE:NIFTY25APRFUT'
  return text.replaceAll(' ','')
}
function resumePlan(previous, layouts, base, core){
  if(!previous?.partial || !previous.raw?.captures?.length)return null
  const raw=previous.raw
  if(raw.watchlist!==base.list || JSON.stringify(raw.symbols)!==JSON.stringify(base.symbols) ||
     !Array.isArray(raw.layouts) || !raw.layouts.length || raw.layouts.length>layouts.length ||
     (raw.catalog && JSON.stringify([...raw.catalog].sort())!==JSON.stringify(layouts.map(x=>x.label).sort())))
    throw Error('Checkpoint watchlist or capture scope changed')
  const byLabel=new Map(layouts.map(l=>[l.label,l]))
  const ordered=raw.layouts.map((old,index)=>{
    const item=byLabel.get(old.label)
    if(!item || item.name!==old.name || old.index!==index || !old.panes?.length)
      throw Error('Saved layout changed since checkpoint: '+old.name)
    byLabel.delete(old.label)
    return item
  })
  // The extension appends raw sources and refs in capture order, even on retry.
  // Validate this independently of the per-symbol checks in summarize().
  let next=0
  for(const c of raw.captures){
    for(const i of c.refs)if(i!==next++)throw Error('Invalid checkpoint source reference')
  }
  if(next!==raw.records.length)throw Error('Incomplete checkpoint records')
  core.summarize(raw)
  return {raw,ordered:[...ordered,...byLabel.values()]}
}
async function identify({workspace,evidence}){
  const identity=JSON.stringify(evidence.charts.map(c=>[c.exchange,c.symbol,c.entries.map(e=>[e.id,e.tool,e.output]).sort((a,b)=>a[0].localeCompare(b[0]))]))
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity)))
  workspace.name+=' · '+Array.from(digest.slice(0,6),n=>n.toString(16).padStart(2,'0')).join('')
}
function asArray(value){return Array.isArray(value)?value:[value]}
function oneOrMany(values){return values.length===1?values[0]:values}
// This retry boundary can only reopen and export. It never replays the file submission.
async function automaticRead(name,read,reopen){
  for(let attempt=1;attempt<=3;attempt++){
    try{
      const saved=await read(name)
      if(!saved||saved.name!==name)throw Error('Different workspace exported')
      return saved
    }catch(e){
      if(attempt===3||/Different workspace|Duplicate workspace|oversized|stopped|OpenAlgo reported|sign.in/i.test(e.message))throw e
      await reopen(attempt,e.message)
    }
  }
}
async function completeDownload(downloads,url,filename,bytes,delay){
  const id=await downloads.download({url,filename,saveAs:false,conflictAction:'uniquify'})
  for(let i=0;i<120;i++){
    const [item]=await downloads.search({id})
    if(item?.state==='interrupted')throw Error(item.error||'Download interrupted')
    if(item?.state==='complete'){
      if(!item.exists||item.fileSize!==bytes)throw Error('Downloaded backup size mismatch')
      return item.filename.split(/[\\/]/).pop()
    }
    await delay(500)
  }
  throw Error('Download did not finish within 60 seconds')
}
async function prepareList(record,core,csv,overrides={}){
  const labels=record.layouts.map(l=>l.label)
  if(!record.watchlist?.trim()||!labels.length||new Set(labels).size!==labels.length||
     (record.catalog && JSON.stringify([...record.catalog].sort())!==JSON.stringify(labels.sort()))||
     record.captures.length!==core.plan(record).length)throw Error('Incomplete watchlist backup')
  let next=0
  for(const c of record.captures)for(const index of c.refs)if(index!==next++)throw Error('Invalid source reference')
  if(next!==record.records.length)throw Error('Incomplete source records')
  const batch=core.prepareBatch(record,createTemplate(),csv,overrides)
  if(!batch.evidence.complete||batch.evidence.captured!==record.captures.length)throw Error('Incomplete coverage')
  for(const part of batch.parts)await identify(part)
  if(new Set(batch.parts.map(p=>p.workspace.name)).size!==batch.parts.length)throw Error('Duplicate workspace identity')
  return batch
}
async function checkParts(core,{parts,evidence},read,progress=async()=>{}){
  const exports=[],charts=[],names=[]
  let count=0,anchors=0,reused=true
  for(const [i,{workspace,evidence:expected}] of parts.entries()){
    await progress('Checking workspace '+(i+1)+' of '+parts.length+' · '+workspace.name,evidence.captured,evidence.captured)
    const response=await read(workspace,i)
    if(response.saved?.name!==workspace.name)throw Error('Different workspace exported')
    const check=core.verify(expected,response.saved)
    exports.push(response.saved)
    charts.push(...check.charts)
    names.push(workspace.name)
    count+=check.count
    anchors+=check.anchors
    reused=reused&&!!response.reused
  }
  if(count!==evidence.unique)throw Error('Incomplete workspace verification')
  return {name:names.join(' / ')||'No drawings',reused,count,anchors,charts,conflicts:evidence.conflicts.length,
    tasks:evidence.captured,saved:oneOrMany(exports)}
}
// Recovery accepts only an export callback. It cannot submit a file or run FYERS.
async function verifyExisting(bundle,core,csv,readSaved){
  if(!bundle?.workspace || bundle.partial || !bundle.raw)throw Error('No completed capture in this profile')
  const batch=await prepareList(bundle.raw,core,csv,bundle.overrides)
  const inputs=asArray(bundle.workspace)
  if(inputs.length!==batch.parts.length)throw Error('Incomplete workspace list')
  for(const [i,part] of batch.parts.entries()){
    if(part.workspace.name!==inputs[i].name)throw Error('Capture and workspace identities differ')
    core.verify(part.evidence,inputs[i])
  }
  return checkParts(core,batch,async (w,i)=>({saved:await readSaved(w.name,i),reused:true}))
}
async function executeTransfer(api, core, csv, progress,options={}) {
  core.sessionResolver(csv)
  let record
  let restored=false
  try {
    const wanted=await api.prepare()||options.list||''
    const {list,symbols,layouts}=await api.chart({list:wanted,kind:'discover'})
    if(!list?.trim()||(wanted&&list!==wanted)||!symbols?.length||new Set(symbols).size!==symbols.length)
      throw Error('Unverified watchlist or duplicate symbols')
    if(!layouts?.length||new Set(layouts.map(x=>x.label)).size!==layouts.length)
      throw Error('Missing or ambiguous saved layouts')
    const base={list,symbols}
    const resume=resumePlan(await api.loadCheckpoint?.(base),layouts,base,core)
    record={format:'fyers-watchlist-archive',version:1,capturedAt:new Date().toISOString(),
      watchlist:list,layouts:[],catalog:layouts.map(l=>l.label),symbols,records:[],captures:[]}
    if(resume)record=resume.raw
    let done=record.captures.length
    const key=({layout,pane,symbol})=>JSON.stringify([layout,pane,symbol])
    const completed=new Set(record.captures.map(key))
    await progress(list+' · '+symbols.length+' symbols · '+layouts.length+' layouts'+(resume?' · resuming':''),done)
    for(const [index,entry] of (resume?.ordered||layouts).entries()){
      const prior=record.layouts[index]
      if(prior && record.captures.filter(c=>c.layout===index).length===prior.panes.length*symbols.length)continue
      let opened
      for(let attempt=1;attempt<=2;attempt++){
        await progress((attempt===1?'Opening ':'Reopening ')+(index+1)+'/'+layouts.length+' · '+entry.name,done)
        try {
          opened=await api.chart({...base,kind:'open',layout:entry,chartTicker:chartTicker(entry)})
          if(!opened?.panes?.length)throw Error('No chart panes returned')
          break
        }catch(error){
          if(attempt===2 || /unsafe|stopped|changed|ambiguous/i.test(error.message))
            throw Error('Layout '+(index+1)+' ('+entry.label+'): '+error.message)
        }
      }
      const {panes,name}=opened
      if(name!==entry.name || !panes.length)throw Error('Unexpected layout identity or pane count for '+entry.label)
      if(prior && JSON.stringify(prior.panes)!==JSON.stringify(panes))throw Error('Pane list changed for '+entry.label)
      const layout=prior||{...entry,index,panes}
      if(!prior)record.layouts.push(layout)
      for(let pane=1;pane<=panes.length;pane++){
        let focus=true
        for(const [i,symbol] of symbols.entries()){
          const task={layout:index,pane,symbol}
          if(completed.has(key(task)))continue
          const job={...base,kind:'read',layout,pane,symbol}
          let result
          for(let attempt=0;attempt<3;attempt++){
            try{
              const capture=await api.chart({...job,focus:focus||attempt>0})
              if(!Number.isSafeInteger(capture.count)||capture.count<0)throw Error('Invalid drawing count')
              result=capture.count?core.readDrawings(capture.html,capture.count):{drawings:[]}
              if(capture.count && result.symbol!==symbol)throw Error('Copied symbol mismatch')
              break
            } catch(error){
              if(attempt>=2 || /unsafe|save during|synchronization|layout changed|stopped/i.test(error.message))
                throw Error(entry.name+' / '+pane+' / '+symbol+' — '+error.message)
              await progress('Retrying '+symbol,done)
            }
          }
          record.captures.push({...task,refs:result.drawings.map(d=>record.records.push(d)-1)})
          focus=false
          completed.add(key(task))
          done++
          await progress(list+' · '+(index+1)+'/'+layouts.length+' · '+entry.name+' · '+pane+'/'+panes.length+' · '+symbol,done,
            record.layouts.length===layouts.length?record.layouts.reduce((sum,l)=>sum+l.panes.length*symbols.length,0):0)
          if(i===symbols.length-1)await api.checkpoint(record)
        }
      }
    }
    if(record.layouts.length!==layouts.length||done!==core.plan(record).length||completed.size!==done)
      throw Error('Incomplete capture grid')
    const end=await api.chart({...base,kind:'checkList'})
    if(end.list!==list||end.symbols.length!==symbols.length||symbols.some(s=>!end.symbols.includes(s)))
      throw Error('Watchlist changed before import')
    await api.restore()
    restored=true
    await progress('Converting verified captures',done,done)
    const overrides=Object.fromEntries(Object.entries(options.overrides||{}).filter(([key])=>symbols.includes(key)))
    const batch=await prepareList(record,core,csv,overrides)
    const workspace=oneOrMany(batch.parts.map(p=>p.workspace))
    await api.backup({raw:record,workspace,evidence:batch.evidence,overrides})
    await api.preflight?.(batch.parts.map(p=>p.workspace))
    return checkParts(core,batch,api.importAndRead,progress)
  } finally {
    if(!restored) {
      try {await api.restore()} finally {if(record?.captures.length)await api.checkpoint(record)}
    }
  }
}
if(typeof module!=='undefined')module.exports={createTemplate,executeTransfer,chartTicker,resumePlan,verifyExisting,prepareList,automaticRead,completeDownload}
