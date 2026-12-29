'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const {fyersCommand}=require('./extension/fyers')

// Exercise the serialized function, including virtual rows that disappear when scrolled.
function chart(options={}){
  let now=0,offset=0,list=options.initial||'Sector picks',layoutOpen=false,menuOpen=false
  let active='NSE:OLD-EQ',marked=options.marked,hit,clicked=[]
  const symbols=options.symbols||['NSE:ABC-EQ','BSE:ABC-EQ','NSE:ABC-EQ','NSE:M&M-EQ','BSE:NEW-EQ']
  function node(text='',attrs={},fields={}){
    return {innerText:text,closest:()=>null,contains(e){return e===this},
      getBoundingClientRect:()=>({left:400,top:120,width:80,height:20,bottom:140}),
      getAttribute:key=>attrs[key]??null,querySelectorAll:()=>[],querySelector:()=>null,
      dispatchEvent(){},scrollIntoView(){},...fields}
  }
  const control=(name,onClick,extra={})=>node(name,{},{
    getBoundingClientRect(){hit=this;return {left:400,top:55,width:80,height:25,bottom:80}},
    dispatchEvent(event){if(event.type==='click'){clicked.push(name);onClick()}},...extra
  })
  const makeRows=items=>items.map(sym=>node(sym,{'data-symbol-full':sym},{
    querySelectorAll:()=>[control(sym.split(':').at(-1).replace(/-EQ$/,''),()=>{active=sym},
      {closest:sel=>options.unsafe&&sel.includes('button')?{}:null})]
  }))
  let rows=makeRows(options.inventory?.[list]||symbols)
  const root=node('',{},{
    clientHeight:100,
    contains:e=>rows.includes(e),querySelectorAll:()=>rows.slice(Math.floor(offset/50),Math.floor(offset/50)+2)
  })
  Object.defineProperty(root,'scrollHeight',{get:()=>50*rows.length})
  Object.defineProperty(root,'scrollTop',{get:()=>offset,set:v=>{if(!options.stalled)offset=Math.max(0,Math.min(v,root.scrollHeight-100))}})
  for(const row of rows)row.parentElement=root
  const grid=node('',{},{querySelectorAll:s=>s==='[role=row]'?[node('Daily\nNSE:ABC-EQ, 1D',{},{
    querySelectorAll:()=>[control('Daily',()=>{layoutOpen=false;active='NSE:ABC-EQ'})]
  })]:[]})
  const dialog=node('',{},{querySelector:sel=>sel==='[role=grid]'?grid:control('Close',()=>{layoutOpen=false})})
  const menu=node('',{},{clientHeight:80,scrollHeight:Object.keys(options.inventory||{}).length*40})
  let menuOffset=0
  Object.defineProperty(menu,'scrollTop',{get:()=>menuOffset,set:v=>{menuOffset=Math.max(0,Math.min(v,menu.scrollHeight-80))}})
  const win={getComputedStyle:e=>({visibility:'visible',overflowY:e===root||e===menu?'auto':'visible'}),
    PointerEvent:class{constructor(type){this.type=type}},MouseEvent:class{constructor(type){this.type=type}}}
  if(options.backdrop)win.KeyboardEvent=class{constructor(type,{key}){this.type=type;this.key=key}}
  const doc={defaultView:win,elementFromPoint:(_,y)=>options.backdrop&&menuOpen&&y<90?node(''):hit,
    activeElement:{dispatchEvent(event){if(event.key==='Escape')menuOpen=false}},
    querySelector:s=>s.includes('Remove')?node('',{'aria-label':'Remove 0 drawings'}):node(),
    querySelectorAll(s){
      if(s==='[data-symbol-full]')return root.querySelectorAll()
      if(s==='button,[role=button]')return [control(options.loading&&now<950?'Loading':list,()=>{menuOpen=!menuOpen;menuOffset=0},{
        closest:k=>options.inventory&&k.includes('widgetbarWidgetHeaderLeftSlot')?{}:null
      })]
      if(s.includes('menu-inner')&&menuOpen&&options.inventory){
        const items=Object.entries(options.inventory).map(([name,items],i)=>{
          const title=control(name,()=>{
            menuOpen=false;offset=0;list=name
            rows=makeRows(items)
            for(const row of rows)row.parentElement=root
          },{getBoundingClientRect(){
            hit=this
            return {top:130+i*40-menuOffset,left:410,width:90,height:20}
          }})
          return node(name,{},{
            parentElement:menu,
            querySelector:k=>k.includes('toolboxCount')?node(String(options.counts?.[name]??items.length)):null,
            querySelectorAll:k=>k.includes('title-')?[title]:[]
          })
        })
        const start=Math.floor(menuOffset/40)
        return items.slice(start,start+2).concat(node('Remove',{},{
          querySelectorAll:()=>[control('Remove',()=>{throw Error('Unsafe menu command')})]
        }))
      }
      if(s.includes('menu-inner')&&menuOpen&&options.plain){
        const title=control('Mixed list',()=>{list='Mixed list';menuOpen=false})
        const row=node('Mixed list\n5',{},{
          querySelector:k=>k.includes('toolboxCount')&&!options.noCount?node('5'):null,
          querySelectorAll:k=>k.includes('title-')?[title]:[]})
        return options.duplicate?[row,row]:[row]
      }
      if(s.includes('menuitemradio'))return menuOpen&&!options.plain?[control('Mixed list',()=>{list='Mixed list';menuOpen=false})]:[]
      if(s==='[role=dialog]')return layoutOpen?[dialog]:[]
      if(s.includes('Watchlist and details'))return [node('',{'aria-pressed':options.closed?'false':'true'})]
      if(s.includes('Manage layouts'))return [control('Manage',()=>{})]
      if(s.includes('Cross'))return [node('',{'aria-pressed':'true'})]
      if(s.includes('Save all charts'))return [node('Daily')]
      if(s.includes('Chart for '))return (options.panes||[[active,'1D']]).map(([symbol,interval],i)=>{
        const rect={top:60,left:i*250,bottom:500,right:i*250+245,width:245,height:440}
        const canvas=control('Chart #'+(i+1),()=>{
          if(!options.ignoreFocus){active=symbol;marked=i+1}
        },{tagName:'CANVAS'})
        return node('',{'aria-label':'Chart for '+symbol+', '+interval},{
          getBoundingClientRect(){hit=canvas;return rect},contains:e=>e===canvas,
          closest:s=>s==='[role=region]'?node('',{'aria-label':'Chart #'+(i+1),'aria-current':marked===i+1?'true':null},{
            getBoundingClientRect:()=>rect
          }):null})
      })
      if(s.includes('Symbol Search'))return [node(active.split(':')[1].replace(/-EQ$/,''))]
      if(s.includes('span, div'))return [control('Open layout…',()=>{layoutOpen=true})]
      return []
    }}
  const context=vm.createContext({location:{origin:'https://trade.fyers.in',pathname:'/'},
    document:{querySelector:()=>({contentDocument:doc})},CSS:{escape:s=>s},Date:{now:()=>now},
    setTimeout(fn,ms){now+=ms;fn()}})
  const run=vm.runInContext('('+fyersCommand.toString()+')',context)
  return {run,clicked,symbols:[...new Set(symbols)],selected:()=>list}
}
test('current watchlist discovery does not open, scroll or change the active chart',async()=>{
  const {run,clicked}=chart({stalled:true})
  assert.equal((await run({kind:'current'})).list,'Sector picks')
  assert.deepEqual(clicked,[])
})
test('a closed sidebar is distinguishable without clicking it',async()=>{
  const {run,clicked}=chart({closed:true})
  assert.equal((await run({kind:'current'})).collapsed,true)
  assert.deepEqual(clicked,[])
})
test('plain menu list title requires a count and a unique match',async()=>{
  for(const options of [{},{duplicate:true},{noCount:true}]){
    const {run,clicked}=chart({plain:true,...options})
    const result=await run({kind:'discover',list:'Mixed list'})
    if(options.duplicate||options.noCount){
      assert.match(result.failure,/Ambiguous|not found/)
      assert.deepEqual(clicked,['Sector picks'])
    }else{
      assert.equal(result.list,'Mixed list',result.failure)
      assert.equal(clicked[1],'Mixed list')
    }
  }
})
test('discovers the selected virtual watchlist by full exchange symbol and includes the bottom page',async()=>{
  const {run,symbols}=chart()
  const result=await run({kind:'discover',list:''})
  assert.equal(result.list,'Sector picks',result.failure)
  assert.deepEqual([...result.symbols],symbols)
  assert.equal(result.layouts[0].name,'Daily')
})
test('exact watchlist selection and end-of-scan membership check reject unexpected stocks',async()=>{
  const {run,symbols}=chart()
  const result=await run({kind:'checkList',list:'Mixed list',symbols})
  assert.equal(result.list,'Mixed list',result.failure)
  assert.match((await run({kind:'checkList',list:'Mixed list',symbols:symbols.slice(1)})).failure,/changed/)
})
test('stock label allows a hidden EQ suffix only inside the requested exchange row',async()=>{
  const {run,symbols,clicked}=chart()
  const response=await run({kind:'read',list:'Sector picks',symbols,symbol:'BSE:NEW-EQ',
    pane:1,layout:{panes:[['NSE:OLD-EQ']],name:'Daily'}})
  assert.equal(response.count,0,response.failure)
  assert.deepEqual(clicked,['NEW'])
})
test('rejects stalled scrolling, trade controls and unsafe menu labels',async()=>{
  const stalled=chart({stalled:true})
  assert.match((await stalled.run({kind:'discover'})).failure,/stalled/)
  const {run,symbols,clicked}=chart({unsafe:true})
  assert.match((await run({kind:'read',list:'Sector picks',symbols,symbol:'BSE:NEW-EQ',
    pane:1,layout:{panes:[['NSE:OLD-EQ']],name:'Daily'}})).failure,/Ticker/)
  assert.match((await run({kind:'discover',list:'Buy'})).failure,/Unsafe/)
  assert.deepEqual(clicked,[])
})

const inventory={
  'First list':['BSE:ABC-EQ','NSE:ABC-EQ','NSE:NEW-EQ','NSE:OLD-EQ','BSE:Z-EQ'],
  'Empty':[],
  'Buy ideas':['NSE:OLD-EQ'],
  'Last list':['NSE:NEW-EQ','NSE:M&M-EQ']
}
test('inventory preserves list names, symbol order and empty lists across both virtual menus and rows',async()=>{
  for(const initial of ['First list','Empty']){
    const {run,clicked,selected}=chart({inventory,initial})
    const result=await run({kind:'inventory'})
    assert.equal(result.initialList,initial,result.failure)
    assert.equal(selected(),initial)
    assert.deepEqual(JSON.parse(JSON.stringify(result.lists)),Object.entries(inventory).map(([name,symbols])=>({name,symbols})))
    assert.equal(result.layouts[0].name,'Daily')
    assert.equal(clicked.includes('Remove'),false)
    assert.equal(clicked.includes('ABC'),false)
  }
})
test('count mismatch aborts inventory and restores initial watchlist',async()=>{
  const {run,selected}=chart({inventory,initial:'Empty',counts:{'Last list':3}})
  assert.match((await run({kind:'inventory'})).failure,/Incomplete.*Last list/)
  assert.equal(selected(),'Empty')
})
test('offscreen watchlist can be restored after switching in the scan tab',async()=>{
  const {run,selected}=chart({inventory,initial:'Empty'})
  const result=await run({kind:'read',migration:true,list:'Last list',symbols:inventory['Last list'],
    symbol:'NSE:NEW-EQ',pane:1,layout:{name:'Daily',panes:[['NSE:OLD-EQ','1D']]}})
  assert.equal(result.count,0,result.failure)
  assert.equal(selected(),'Last list')
  assert.equal((await run({kind:'restoreList',list:'Empty'})).list,'Empty')
  assert.equal(selected(),'Empty')
})
test('opening layout preserves pane geometry, symbol, raw interval labels and active chart when identifiable',async()=>{
  const panes=[['NSE:ABC-EQ','1 day'],['NSE:ABC-EQ','15 minutes']]
  for(const marked of [undefined,2]){
    const {run}=chart({panes,marked})
    const result=await run({kind:'open',layout:{name:'Daily',label:'Daily NSE:ABC-EQ, 1D'}})
    assert.equal(result.name,'Daily',result.failure)
    assert.deepEqual(JSON.parse(JSON.stringify(result.panes)),panes)
    assert.deepEqual(JSON.parse(JSON.stringify(result.bounds)),[
      {top:60,left:0,bottom:500,right:245},{top:60,left:250,bottom:500,right:495}
    ])
    assert.equal(result.activePane,marked??null)
  }
})
test('native capture skips the watchlist and rejects a changed symbol or timeframe',async()=>{
  const {run,clicked}=chart()
  const read=panes=>run({kind:'read',pane:1,layout:{name:'Daily',panes}})
  assert.equal((await read([['NSE:OLD-EQ','1D']])).count,0)
  assert.match((await read([['NSE:OLD-EQ','1 month']])).failure,/interval changed/)
  assert.match((await read([['BSE:OLD-EQ','1D']])).failure,/symbol or interval changed/)
  assert.deepEqual(clicked,[])
})
test('native duplicate symbols focus the requested chart and reject an ignored focus request',async()=>{
  const panes=[['NSE:OLD-EQ','5 minutes'],['NSE:OLD-EQ','15 minutes']]
  for(const ignoreFocus of [false,true]){
    const {run,clicked}=chart({panes,marked:1,ignoreFocus})
    const result=await run({kind:'read',pane:2,layout:{name:'Daily',panes}})
    if(ignoreFocus)assert.match(result.failure,/Wrong chart focus/)
    else assert.equal(result.count,0,result.failure)
    assert.deepEqual(clicked,['Chart #2'])
  }
})

test('close picker through Escape when its backdrop covers the watchlist header',async()=>{
  const {run,selected}=chart({inventory,initial:'First list',backdrop:true})
  const result=await run({kind:'inventory'})
  assert.equal(result.lists?.length,4,result.failure)
  assert.equal(selected(),'First list')
})

test('capacity check inventories oversized lists before scrolling any instrument or switching lists',async()=>{
  const {run,selected}=chart({inventory,initial:'First list',counts:{'Last list':500},backdrop:true})
  const result=await run({kind:'inventory',checkCapacity:true})
  assert.equal(result.capacity?.length,4,result.failure)
  assert.equal(result.capacity.at(-1).count,500)
  assert.equal(selected(),'First list')
  assert.equal(result.layouts[0].name,'Daily')
})

test('exact list scope ignores oversized built-in lists, preserves original selection and rejects missing names',async()=>{
  const {run,selected}=chart({inventory,initial:'Last list',counts:{'Last list':500},backdrop:true})
  const result=await run({kind:'inventory',checkCapacity:true,names:['Empty','First list']})
  assert.deepEqual(Array.from(result.lists,l=>l.name),['First list','Empty'])
  assert.equal(selected(),'Last list')
  assert.match((await run({kind:'inventory',names:['Missing']})).failure,/missing/)
})

test('personal scopes preserve names and skip prefixed broker lists before checking capacity',async()=>{
  const {run}=chart({inventory:{...inventory,'- Index':['NSE:ABC-EQ']},initial:'First list',counts:{'- Index':501}})
  const result=await run({kind:'inventory',personal:true,checkCapacity:true})
  assert.deepEqual(Array.from(result.lists,l=>l.name),Object.keys(inventory))
})

test('wait for the actual opening watchlist after the picker finishes loading',async()=>{
  const {run,selected}=chart({inventory,initial:'First list',loading:true})
  const result=await run({kind:'inventory',names:['Empty']})
  assert.equal(result.initialList,'First list',result.failure)
  assert.equal(selected(),'First list')
  assert.deepEqual(Array.from(result.lists,l=>l.name),['Empty'])
  const unknown=chart({inventory,initial:'Unknown'})
  assert.match((await unknown.run({kind:'inventory'})).failure,/missing from FYERS menu/)
})

test('setup reads counts only, leaving the selected list and chart unchanged',async()=>{
  const {run,selected,clicked}=chart({inventory,initial:'First list',backdrop:true})
  const result=await run({kind:'listNames'})
  assert.deepEqual(Array.from(result.items,i=>i.name),Object.keys(inventory))
  assert.equal(result.items.find(i=>i.name==='Empty').count,0)
  assert.equal(selected(),'First list')
  assert.deepEqual(clicked,['First list'])
  const closed=chart({closed:true})
  assert.match((await closed.run({kind:'listNames'})).failure,/sidebar/)
  assert.deepEqual(closed.clicked,[])
})
