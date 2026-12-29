'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {resolveTarget,prepareBatch,verify}=require('./transfer.cjs')
const csv='date,open,close\n2025-01-01,09:15,15:30'
const template={kind:'workspace',version:1,panes:[{id:'p0',exchange:'NSE_INDEX',symbol:'NIFTY',
  interval:'1m',chartType:'candlestick',chart:{version:1,timezone:'Asia/Kolkata'},
  settings:{},volume:true,magnet:'off',stay:false,comparisons:[],comparisonMode:'percent'}]}

function fixture(symbols){
  return {format:'fyers-watchlist-archive',version:1,watchlist:'Research & testing',
    layouts:[{index:0,name:'Morning',panes:[['A']]}],symbols,
    records:symbols.map((symbol,i)=>({id:'line'+i,type:'LineToolHorzLine',state:{symbol,color:'#228844'},
      points:[{offset:0,interval:'5',time_t:1735703100,price:123.0000000001}]})),
    captures:symbols.map((symbol,i)=>({layout:0,pane:1,symbol,refs:[i]}))}
}
test('map exact equity series and index aliases without guessing expired contracts',()=>{
  for(const [source,exchange,symbol] of [
    ['NSE:M&M-EQ','NSE','M&M'],['NSE:BAJAJ-AUTO-EQ','NSE','BAJAJ-AUTO'],['BSE:SBIN-A','BSE','SBIN'],
    ['NSE:NIFTYBANK-INDEX','NSE_INDEX','BANKNIFTY'],['NSE:NIFTYIT-INDEX','NSE_INDEX','NIFTYIT'],
    ['BSE:BANKEX-INDEX','BSE_INDEX','BANKEX'],['BSE:ALLCAP-INDEX','BSE_INDEX','BSEALLCAP']
  ])assert.deepEqual(resolveTarget(source),[exchange,symbol])
  for(const source of ['NSE:UNKNOWN-INDEX','NSE:ABC-N1','NSE:ABC-A','BSE:500112-A','NSE:ABC26APRFUT'])
    assert.throws(()=>resolveTarget(source),/exact OpenAlgo/)
  const raw=fixture(['NSE:ABC26APRFUT'])
  const mapping={'NSE:ABC26APRFUT':['NFO','ABC28APR26FUT']}
  assert.equal(prepareBatch(raw,template,csv,mapping).parts[0].workspace.panes[0].symbol,'ABC28APR26FUT')
  assert.throws(()=>prepareBatch(raw,template,csv,{'NSE:ABC26APRFUT':['NFO','bad ticker']}),/invalid symbol/)
  assert.throws(()=>prepareBatch(fixture(['BSE:SBIN-A','BSE:SBIN-B']),template,csv),/Ambiguous/)
})

test('batch 35 symbols, preserve precision, split only between instruments and verify each workspace',()=>{
  const raw=fixture(Array.from({length:35},(_,i)=>'NSE:EXAMPLE'+i+'-EQ'))
  const {parts,evidence}=prepareBatch(raw,template,csv)
  assert.equal(evidence.unique,35)
  assert.equal(evidence.captured,35)
  assert.equal(new Set(parts.map(p=>p.workspace.name)).size,3)
  assert.deepEqual(parts.map(p=>p.workspace.panes.length),[16,16,3])
  let total=0
  for(const p of parts){
    assert.equal(p.workspace.panes[0].id,'p0')
    assert.equal(p.workspace.panes.at(-1).chart.drawings.drawings[0].points[0].price,123.0000000001)
    const saved=JSON.parse(JSON.stringify(p.workspace))
    total+=verify(p.evidence,saved).count
    saved.panes[0].exchange='BSE'
    assert.throws(()=>verify(p.evidence,saved),/missing/)
  }
  assert.equal(total,35)
})

test('large brush data respects the workspace node budget and never silently drops points',()=>{
  const raw=fixture(['NSE:AB-EQ','BSE:AB-A'])
  for(const d of raw.records){
    d.type='LineToolBrush'
    d.points=Array(16000).fill(d.points[0])
  }
  const {parts}=prepareBatch(raw,template,csv)
  assert.equal(parts.length,2)
  assert.equal(verify(parts[1].evidence,parts[1].workspace).anchors,16000)
  raw.records[0].points=Array(32000).fill(raw.records[0].points[0])
  assert.throws(()=>prepareBatch(raw,template,csv),/one OpenAlgo pane/)
})

test('zero drawing coverage is valid, missing captures and incompatible session offsets fail closed',()=>{
  const raw=fixture(['MCX:EXAMPLE25JANFUT'])
  const mapping={[raw.symbols[0]]:['MCX','EXAMPLE28JAN25FUT']}
  raw.records[0].points[0].offset=1
  assert.throws(()=>prepareBatch(raw,template,csv,mapping),/equity session/)
  raw.captures[0].refs=[]
  raw.records=[]
  const empty=prepareBatch(raw,template,csv)
  assert.equal(empty.evidence.complete,true)
  assert.equal(empty.evidence.unique,0)
  assert.equal(empty.parts.length,0)
  raw.captures=[]
  assert.throws(()=>prepareBatch(raw,template,csv),/scope/)
})

test('stock position ticks follow exact risk inputs and reject fractional paise',()=>{
  const raw=fixture(['NSE:SBIN-EQ'])
  const d=raw.records[0]
  d.type='LineToolRiskRewardLong'
  Object.assign(d.state,{stopLevel:10,profitLevel:21,riskSize:0.4,qty:4,
    profitBackground:'#00ff00',stopBackground:'#ff0000'})
  d.points=Array(3).fill({...d.points[0],price:100.01})
  const {evidence}=prepareBatch(raw,template,csv)
  assert.deepEqual(evidence.charts[0].entries[0].output.map(p=>p.price),[100.01,100.22,99.91])
  d.state.riskSize=0.41
  assert.throws(()=>prepareBatch(raw,template,csv),/tick size/)
})
