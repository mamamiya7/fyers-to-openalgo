'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const src=name=>fs.readFileSync(path.join(__dirname,'extension',name),'utf8')
test('install and unconfigured launch open setup without a scan',async()=>{
  let click,installed,opened=0
  const chrome={runtime:{onInstalled:{addListener:f=>installed=f},openOptionsPage:async()=>opened++,onMessage:{addListener(){}}},
    storage:{session:{get:async()=>({})},local:{get:async()=>({})}},
    tabs:{onRemoved:{addListener(){}}},action:{onClicked:{addListener:f=>click=f}}}
  vm.runInNewContext(src('worker.js'),{chrome,importScripts(){}})
  await installed({reason:'install'})
  await installed({reason:'update'})
  await click({url:'https://fyers.in/web/home',id:1})
  assert.equal(opened,2)
})
async function setup(compatible=true,route='/trading'){
  const nodes={},calls=[],local={}
  const make=tag=>({tag,value:'',dataset:{},files:[],children:[],textContent:'',
    append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},
    querySelectorAll(){return this.children.map(i=>i.children[0])}})
  for(const [,name] of src('options.html').matchAll(/ id="([^"]+)"/g))nodes[name]=make('element')
  const chrome={runtime:{getURL:p=>p},storage:{session:{get:async()=>({})},local:{get:async()=>local,set:async data=>Object.assign(local,data)}},
    tabs:{getCurrent:async()=>({id:1,windowId:2}),create:async data=>({id:4,...data}),
      get:async()=>({status:'complete',url:'http://127.0.0.1:5000'+route}),
      query:async()=>[{id:5,url:'https://trade.fyers.in/'}],remove:async id=>assert.equal(id,4),update:async()=>{}},
    scripting:{executeScript:async({target,args})=>{
      calls.push([target.tabId,args[0].kind||args[0].action])
      return [{result:target.tabId===4?{instrumentDrawings:compatible,unavailablePanes:true}:
        {items:[{name:'Empty',count:0},{name:'Wide',count:251},{name:'- Market',count:1}]}}]
    }}}
  await vm.runInNewContext(src('openalgo.js')+'\n;'+src('standard.js')+'\n;'+src('options.js'),{chrome,crypto,document:{getElementById:id=>nodes[id],createElement:make,createTextNode:s=>s},
    fetch:async()=>({text:async()=>'date,open,close\n2026-01-01,09:15,15:30'}),fyersCommand(){},openAlgoCommand(){}})
  const save=()=>nodes.preferences.onsubmit({preventDefault(){}})
  return {nodes,calls,local,save}
}
test('setup accepts a Charts redirect and refuses other routes before inspecting',async()=>{
  for(const route of ['/charts','/charts-other','/login']){
    const {nodes,calls}=await setup(true,route)
    await nodes.check.onclick()
    assert.deepEqual(calls.filter(([id])=>id===4),route==='/charts'?[[4,'ready']]:[])
  }
})
test('check only reads names and compatibility, saves an explicit subset including empty lists',async()=>{
  const {nodes:n,calls,local,save}=await setup()
  assert.equal(n.save.disabled,true)
  await save()
  assert.ok(!local.preferences)
  await n.check.onclick()
  assert.deepEqual(calls,[[4,'ready'],[5,'listNames']])
  assert.match(n.destination.textContent,/Compatible/)
  const [empty,wide,market]=n.picker.querySelectorAll()
  assert.equal(wide.disabled,true)
  assert.equal(market.disabled,true)
  empty.checked=true
  empty.onchange()
  assert.equal(n.save.disabled,false)
  await save()
  assert.deepEqual([...local.preferences.names],['Empty'])
  assert.ok(!local.preferences.all&&!local.preferences.expanded)
})
test('incompatible OpenAlgo prevents a false readiness claim and manual limits stay enforced',async()=>{
  const {nodes:n,local,save}=await setup(false)
  await n.check.onclick()
  assert.match(n.destination.textContent,/saved Workspaces/)
  n.names.value='Wide'
  await save()
  assert.match(n.status.textContent,/250/)
  assert.ok(!local.preferences)
})
