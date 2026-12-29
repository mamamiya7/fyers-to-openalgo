'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { summarize } = require('./batch')
const { sessionResolver, translateDrawing } = require('./convert')

const targets = new Map([
  ['NSE:NIFTY50-INDEX', ['NSE_INDEX', 'NIFTY']],
  ['NSE:NIFTYBANK-INDEX', ['NSE_INDEX', 'BANKNIFTY']],
  ['NSE:FINNIFTY-INDEX', ['NSE_INDEX', 'FINNIFTY']],
  ['NSE:MIDCPNIFTY-INDEX', ['NSE_INDEX', 'MIDCPNIFTY']],
  ['BSE:SENSEX-INDEX', ['BSE_INDEX', 'SENSEX']],
  ['NSE:NIFTYMID50-INDEX', ['NSE_INDEX','NIFTYMIDCAP50']],
  ['NSE:NIFTYNEXT50-INDEX', ['NSE_INDEX','NIFTYNXT50']]
])
// Exact aliases from broker/fyers/database/master_contract_db.py and
// docs/prompt/symbol-format.md. Never infer an expiry or strip an unknown series.
for(const index of [
  'INDIAVIX','NIFTYNXT50','NIFTY100','NIFTY200','NIFTY500','NIFTYIT','NIFTYAUTO',
  'NIFTYFMCG','NIFTYMETAL','NIFTYMEDIA','NIFTYENERGY','NIFTYREALTY','NIFTYPHARMA',
  'NIFTYPSUBANK','NIFTYPVTBANK','NIFTYINFRA','NIFTYMIDCAP50','NIFTYMIDCAP100',
  'NIFTYMIDCAP150','NIFTYCOMMODITIES','NIFTYCONSUMPTION','NIFTYCPSE'
])targets.set('NSE:'+index+'-INDEX',['NSE_INDEX',index])
for(const [stem,index] of Object.entries({
  SENSEX50:'SENSEX50',BANKEX:'BANKEX',SNXT50:'BSESENSEXNEXT50',100:'BSE100',
  200:'BSE200',500:'BSE500',ALLCAP:'BSEALLCAP',AUTO:'BSEAUTO',MIDCAP:'BSEMIDCAP',
  SMLCAP:'BSESMALLCAP',METAL:'BSEMETAL',PSU:'BSEPSU',UTILS:'BSEUTILITIES',
  IT:'BSEINFORMATIONTECHNOLOGY',REALTY:'BSEREALTY',POWER:'BSEPOWER'
}))targets.set('BSE:'+stem+'-INDEX',['BSE_INDEX',index])

function resolveTarget(source,overrides={}){
  assert(overrides && typeof overrides==='object' && !Array.isArray(overrides),'Expected a symbol mapping object')
  let pair=targets.get(source)
  if(Object.hasOwn(overrides,source))pair=overrides[source]
  else if(/^NSE:[A-Z0-9]+-(GS|GB)$/.test(source))pair=['NSE',source.slice(4)]
  else if(!pair){
    const m=/^(NSE|BSE):([A-Z0-9][A-Z0-9&._-]*)-(EQ|A|B)$/.exec(source)
    if(m && (m[1]==='BSE'||m[3]==='EQ') && !/^\d+$/.test(m[2]))pair=[m[1],m[2]]
  }
  assert(Array.isArray(pair)&&pair.length===2&&pair.every(s=>typeof s==='string')&&
    /^(NSE|BSE|NSE_INDEX|BSE_INDEX|NFO|BFO|CDS|BCD|MCX|NCDEX)$/.test(pair[0])&&
    /^[A-Z0-9][A-Z0-9&._-]{0,99}$/.test(pair[1]),
    'Unmapped or invalid symbol '+source+'. Provide its exact OpenAlgo [exchange, symbol] mapping.')
  return [...pair]
}

function verify(report, workspace) {
  assert.equal(workspace.kind,'workspace')
  assert.equal(workspace.panes.length, report.charts.length)
  let count=0, anchors=0
  for (const chart of report.charts) {
    const panes=workspace.panes.filter(p=>p.symbol===chart.symbol && p.exchange===chart.exchange)
    assert.equal(panes.length,1,chart.symbol+' pane missing or repeated')
    const rows=panes[0].chart.drawings.drawings
    const byId=new Map(rows.map(d=>[d.id,d]))
    assert.equal(byId.size,rows.length)
    assert.equal(rows.length,chart.entries.length)
    for (const {id,tool,output} of chart.entries) {
      const d=byId.get(id)
      assert.equal(d?.tool,tool,id)
      assert.deepEqual(d.points.map(({time,price})=>({time,price})),output,id)
      anchors+=output.length
      count++
    }
  }
  assert.equal(count,report.unique)
  return {count,anchors,charts:report.charts.map(c=>[c.symbol,c.entries.length])}
}

function convertSets(raw, template, csv, scope, overrides) {
  const {report,exports:sets}=summarize(raw)
  const selected=scope || raw.layouts.map(l=>l.index)
  const actual=[...new Set(raw.captures.map(t=>t.layout))].sort((a,b)=>a-b)
  assert.deepEqual(actual,selected,'The requested scope must match the captured layouts exactly')
  assert(selected.length && report.coverage.every(t=>!selected.includes(t.layout)||t.status==='captured'),
    'Missing full captures inside the requested layouts')
  assert.equal(template.kind,'workspace')
  assert.equal(template.version,1)
  const original=template.panes.find(p=>p.exchange==='NSE_INDEX' && p.symbol==='NIFTY')
  assert(original && !original.chart.indicators?.length && !original.chart.alerts?.alerts?.length &&
    !original.chart.drawings?.drawings?.length && !original.comparisons?.length,
    'Choose an empty NIFTY chart template without alerts, indicators, comparisons or drawings')
  const resolve=sessionResolver(csv)
  const panes=[],charts=[],used=new Set()
  for (const set of sets) {
    if(!set.count) continue
    const [exchange,symbol]=resolveTarget(set.symbol,overrides)
    const destination=exchange+':'+symbol
    assert(!used.has(destination),'Ambiguous mapping: multiple instruments target '+destination)
    used.add(destination)
    assert(!set.offsets || ['NSE','BSE','NSE_INDEX','BSE_INDEX','NFO','BFO'].includes(exchange),
      'Cannot resolve offsets on '+set.symbol+' with an equity session calendar')
    const pane={...structuredClone(original),id:'p'+panes.length,exchange,symbol}
    const chart=pane.chart
    delete chart.viewport
    delete chart.barSpacing
    const scale=chart.panes?.[0]?.priceScale
    if(scale) {
      assert(!scale.mode||scale.mode==='linear')
      scale.autoScale=true
      scale.fixedRange=null
      delete scale.range
    }
    const entries=[]
    chart.drawings={version:2,drawings:set.drawings.map((d,i)=>{
      assert.match(d.id,/^[a-zA-Z0-9_-]{1,96}$/)
      const anchors=d.points.map(resolve)
      const {drawing,note}=translateDrawing(d,anchors,i+1)
      entries.push({id:drawing.id,tool:drawing.tool,source:d.type,raw:d.points,anchors,output:drawing.points,note})
      return drawing
    })}
    panes.push(pane)
    charts.push({symbol,exchange,entries})
  }
  return {panes,evidence:{...report,scope:selected,charts}}
}

function makeWorkspace(panes,watchlist,count,now,index,total){
  const columns=Math.ceil(Math.sqrt(panes.length))
  const rows=Math.ceil(panes.length/columns)
  const slots=panes.map((p,i)=>({paneId:p.id,row:Math.floor(i/columns),column:i%columns,
    rowSpan:1,columnSpan:i===panes.length-1 && panes.length%columns ? columns-i%columns:1}))
  const layout={columns,rows,slots,rowWeights:Array(rows).fill(1),columnWeights:Array(columns).fill(1)}
  if(panes.length===4)layout.preset='grid4'
  if(panes.length===1)layout.preset='single'
  const suffix=total===1?'':' · '+(index+1)+'/'+total
  const title=watchlist.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,60).replace(/[\uD800-\uDBFF]$/,'')
  const workspace={kind:'workspace',version:1,name:'FYERS '+title+' · '+count+' drawings'+suffix,
    id:'fyers-watchlist-'+now+(total===1?'':'-'+index),createdAt:now,updatedAt:now,activePaneId:'p0',layout,panes,
    sync:{crosshair:true,viewport:false,interval:false,symbol:false}}
  assert(new TextEncoder().encode(JSON.stringify(workspace)).length<=5*1024*1024-128,'Workspace exceeds 5 MiB')
  return workspace
}

function prepare(raw,template,csv,scope,now=Date.now()){
  const {panes,evidence}=convertSets(raw,template,csv,scope,{})
  assert(panes.length>=1 && panes.length<=16,'Use prepareBatch for multiple workspaces or empty scans')
  const workspace=makeWorkspace(panes,raw.watchlist,evidence.unique,now,0,1)
  verify(evidence,workspace)
  return {workspace,evidence}
}

function prepareBatch(raw,template,csv,overrides={}){
  const {panes,evidence}=convertSets(raw,template,csv,undefined,overrides)
  // Leave room for layout, name digest, and extra defaults on read-back.
  // Keep a symbol together. Splitting its drawing set would hide part of the chart.
  const groups=[],encoder=new TextEncoder(),now=Date.now()
  const maxBytes=4500000,maxNodes=90000
  let group,bytes=0,nodes=0,totalBytes=0,totalNodes=0
  for(const [i,pane] of panes.entries()){
    let size=0
    const length=encoder.encode(JSON.stringify(pane,(_,v)=>{size++;return v})).length
    assert(size<=maxNodes&&length<=maxBytes,'Too many drawings for one OpenAlgo pane: '+pane.symbol)
    if(!group||group.panes.length===16||bytes+length>maxBytes||nodes+size>maxNodes){
      group={panes:[],charts:[],unique:0}
      groups.push(group)
      bytes=nodes=0
    }
    group.panes.push({...pane,id:'p'+group.panes.length})
    group.charts.push(evidence.charts[i])
    group.unique+=evidence.charts[i].entries.length
    bytes+=length
    nodes+=size
    totalBytes+=length
    totalNodes+=size
  }
  assert(groups.length<=100&&totalBytes<=maxBytes*10&&totalNodes<=maxNodes*10,
    'The drawings exceed the OpenAlgo workspace catalog capacity')
  const parts=groups.map(({panes,charts,unique},index)=>{
    const workspace=makeWorkspace(panes,raw.watchlist,unique,now,index,groups.length)
    const part={charts,unique}
    verify(part,workspace)
    return {workspace,evidence:part}
  })
  return {parts,evidence}
}
module.exports={prepare,prepareBatch,resolveTarget,verify}
if(require.main===module) {
  const [mode,a,b,c,d,e]=process.argv.slice(2)
  const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
  if(mode==='verify') console.log(verify(read(a),read(b)))
  else if(mode==='verify-backup'){
    assert(a&&b&&c&&d&&!e,'Expected capture backup, OpenAlgo export, session CSV and new output file')
    const {verifyExisting}=require('./extension/pipeline')
    const bundle=read(a)
    const core={prepareBatch,verify,plan:require('./batch').plan}
    const inputs=[read(b)].flat()
    assert.equal(inputs.length,[bundle.workspace].flat().length,'Expected one export per workspace')
    verifyExisting(bundle,core,fs.readFileSync(c,'utf8'),async name=>inputs.find(x=>x.name===name)).then(({saved,...verification})=>{
      assert.deepEqual(verify(bundle.evidence,{kind:'workspace',panes:inputs.flatMap(w=>w.panes)}),{
        count:verification.count,anchors:verification.anchors,charts:verification.charts
      })
      const result={...bundle,saved,verification,verifiedAt:new Date().toISOString(),
        verificationSource:'offline-workspace-export'}
      fs.writeFileSync(d,JSON.stringify(result),{flag:'wx',mode:0o600})
      console.log(verification)
    }).catch(error=>{console.error(error.message);process.exitCode=1})
  }
  else {
    assert.equal(mode,'prepare')
    const result=prepare(read(a),read(b),fs.readFileSync(c,'utf8'),e?e.split(',').map(Number):undefined)
    fs.mkdirSync(d,{recursive:true})
    for(const [name,data] of Object.entries(result)) {
      fs.writeFileSync(path.join(d,name+'.json'),JSON.stringify(data),{flag:'wx',mode:0o600})
    }
    console.log(verify(result.evidence,result.workspace))
  }
}
