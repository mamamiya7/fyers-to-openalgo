'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
const {createTemplate}=require('./extension/pipeline')
const {standardRequest}=require('./extension/standard')
const src=name=>fs.readFileSync(path.join(__dirname,'extension',name+'.js'),'utf8')
function standardFixture(){
  const env=vm.createContext({crypto,TextEncoder,AbortSignal,indexedDB:{},
    location:{origin:'http://127.0.0.1:5000',pathname:'/trading'}})
  for(const name of ['oa-charts','oa-workspace','standard'])vm.runInContext(src(name),env)
  vm.runInContext(`
    let user='test-account', writes=0, closed=0, snapshot=null
    const fetch=async path=>{
      if(path!=='/auth/session-status')throw Error('Unexpected network request')
      return {ok:true,json:async()=>({authenticated:true,logged_in:true,user,api_key:'never-return'})}
    }
    const copy=x=>JSON.parse(JSON.stringify(x))
    OpenAlgoCharts.workspace.createIndexedDbWorkspaceStorage=()=>({
      read:async()=>copy(snapshot),
      async write(key,next,expected){
        if(key!=='oa-trading:test-account'||expected!==(snapshot?.revision||0))throw Error('Wrong destination')
        snapshot=copy(next);writes++
      },
      async close(){closed++}
    })
  `,env)
  return {read:expression=>vm.runInContext(expression,env),call:async job=>{
    const value=await vm.runInContext('standardCatalog('+JSON.stringify({nonce:'test',...job})+')',env)
    const json=JSON.stringify(value)
    assert.ok(!json.includes('test-account')&&!json.includes('never-return'))
    return JSON.parse(json)
  }}
}
function example(name){
  const p=createTemplate().panes[0]
  p.chart.drawings={version:2,drawings:[]}
  return {version:1,kind:'workspace',name,id:'fixture',createdAt:1,updatedAt:1,panes:[p],activePaneId:'p0',
    layout:{rows:1,columns:1,rowWeights:[1],columnWeights:[1],slots:[{paneId:'p0',row:0,column:0,rowSpan:1,columnSpan:1}]},
    sync:{symbol:false,interval:false,crosshair:false,viewport:false}}
}
test('standard import survives a redirect to Charts and refuses writes after navigating away',async()=>{
  const {read,call}=standardFixture()
  const state=await call({kind:'check',entries:[]})
  read("location.pathname='/charts'")
  const first=await call({...state,kind:'append',workspace:example('Morning')})
  assert.equal(first.saved?.name,'Morning',first.failure)
  read("location.pathname='/charts-other'")
  const next=await call({...first,kind:'append',workspace:example('Evening')})
  assert.match(next.failure,/Local OpenAlgo/)
  assert.equal(read('writes'),1)
})
test('stock repository appends with a revision guard and preserves already saved charts',async()=>{
  const {read,call}=standardFixture()
  const state=await call({kind:'check',entries:[]})
  assert.equal(read('writes'),0)
  const first=await call({...state,kind:'append',workspace:example('Morning')})
  assert.equal(first.saved?.name,'Morning',first.failure)
  const stale=await call({...state,kind:'append',workspace:example('Evening')})
  assert.match(stale.failure,/changed/)
  const fresh=await call({kind:'check',entries:[[first.saved.id,'Morning']]})
  assert.match((await call({...fresh,kind:'append',workspace:example('Morning')})).failure,/exists/)
  const second=await call({...fresh,kind:'append',workspace:example('Evening')})
  assert.equal(second.saved?.name,'Evening',second.failure)
  assert.equal(read('snapshot.workspaces.length'),2)
  assert.equal(read('snapshot.activeWorkspaceId'),null)
  assert.deepEqual(JSON.parse(read('JSON.stringify(snapshot.workspaces[0])')),first.saved)
  assert.equal(read('closed'),6)
})
test('a different user, mismatched Trading menu or an unsupported field blocks writing',async()=>{
  const {read,call}=standardFixture()
  assert.match((await call({kind:'check',entries:[['other','Elsewhere']]})).failure,/list changed/)
  const state=await call({kind:'check',entries:[]})
  const w=example('Example')
  const bad=await call({...state,kind:'append',workspace:{...w,unrecognized:'data'}})
  assert.ok(bad.failure)
  read("user='second'")
  assert.match((await call({...state,kind:'append',workspace:w})).failure,/account changed/)
  assert.equal(read('writes'),0)
})
test('no standard import on incompatible Trading pages',async()=>{
  await assert.rejects(standardRequest(1,{kind:'check'}),/saved Workspaces/)
})
