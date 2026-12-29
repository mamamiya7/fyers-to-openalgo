'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const {nativeLists}=require('./extension/lists.js')

const pair=[{exchange:'NSE',symbol:'DEMO'},{exchange:'BSE',symbol:'DEMO'}]
const source=[{name:'Ideas',items:pair},{name:'Empty',items:[]}]
const other={name:'Existing',items:[pair[0]]}
function fixture(initial=[],hooks={}) {
  const stored=structuredClone(initial),calls=[]
  function response(data,status=200){return {ok:status===200||status===201,status,json:async()=>data}}
  async function fetch(url,opts){
    assert.equal(opts.credentials,'same-origin')
    assert.equal(opts.mode,'same-origin')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.cache,'no-store')
    assert.ok(opts.signal instanceof AbortSignal)
    calls.push(opts.method||'GET')
    if(url==='/auth/csrf-token'){
      assert.equal(opts.method,undefined)
      return response({csrf_token:hooks.noSession?'':'mock-only'})
    }
    assert.equal(url,'/watchlist/api/lists')
    if(!opts.method){
      if(hooks.expired)return response(null,401)
      const data=structuredClone(stored)
      return response({status:'success',data})
    }
    assert.equal(opts.method,'POST')
    assert.equal(opts.headers['X-CSRFToken'],'mock-only')
    const list=JSON.parse(opts.body)
    assert.ok(!stored.some(row=>row.name===list.name))
    const saved={...structuredClone(list),position:stored.length,id:stored.length+1}
    stored.push(saved)
    if(hooks.lost)throw Error('lost response')
    if(hooks.drift)saved.items.reverse()
    return response({status:'success',data:list},201)
  }
  const context=vm.createContext({location:new URL(hooks.url||'http://127.0.0.1:5000/trading'),fetch,AbortSignal})
  const run=vm.runInContext('('+nativeLists.toString()+')',context)
  return {stored,calls,async send(kind,lists=source){
    const res=await run({kind,lists})
    assert.ok(!JSON.stringify(res).includes('mock-only'))
    return structuredClone(res)
  }}
}

test('watchlist checks accept the exact local Charts route only alongside Trading',async()=>{
  for(const url of ['http://127.0.0.1:5000/charts','http://127.0.0.1:5001/charts','http://127.0.0.1:5000/charts-old']){
    const f=fixture([],{url})
    await f.send('preflight')
    assert.deepEqual(f.calls,url==='http://127.0.0.1:5000/charts'?['GET']:[])
  }
})
test('native list migration snapshots old lists, creates empty and ordered lists, verifies and reuses',async()=>{
  const f=fixture([other])
  assert.deepEqual(await f.send('preflight'),{ok:true,existing:[other],lists:source,missing:['Ideas','Empty']})
  assert.deepEqual(f.calls,['GET'])
  assert.deepEqual(await f.send('apply'),{ok:true,lists:source,created:['Ideas','Empty']})
  assert.deepEqual(f.calls,['GET','GET','GET','POST','GET','POST','GET'])
  assert.deepEqual(f.stored[0],other)
  assert.deepEqual(await f.send('apply'),{ok:true,lists:source,created:[]})
  assert.deepEqual(await f.send('verify'),{ok:true,lists:source,created:[]})
  assert.equal(f.calls.filter(m=>m==='POST').length,2)
})

test('preflight and apply catch name, capacity, order and membership conflicts before writing',async()=>{
  for(const [existing,reason] of [
    [[{name:'Empty',items:pair}],/different instruments/],
    [[{name:'Ideas',items:[...pair].reverse()}],/different instruments/],
    [[source[1]],/preserve FYERS watchlist order/],
    [Array.from({length:49},(_,i)=>({name:'List '+i,items:[]})),/50 watchlists/]
  ]){
    const f=fixture(existing)
    for(const action of ['preflight','apply'])assert.match((await f.send(action)).failure,reason)
    assert.deepEqual(f.calls,['GET','GET'])
  }
})

test('invalid source data cannot trigger a request',async()=>{
  const f=fixture()
  for(const lists of [
    [other,other],[{name:' ',items:[]}],[{name:'x'.repeat(65),items:[]}],
    [{name:'Too big',items:Array(251).fill(pair[0])}],
    [{name:'Dup',items:[pair[0],pair[0]]}],
    [{name:'Bad',items:[{exchange:'NSE',symbol:'lowercase'}]}]
  ])assert.ok((await f.send('apply',lists)).failure)
  assert.deepEqual(f.calls,[])
})

test('no cross-origin access, expired sessions, missing CSRF and no retries after a lost response',async()=>{
  const foreign=fixture([],{url:'https://example.com/trading'})
  assert.ok((await foreign.send('apply')).failure)
  assert.deepEqual(foreign.calls,[])
  for(const hooks of [{expired:true},{noSession:true}]){
    const f=fixture([],hooks)
    assert.ok((await f.send('apply')).failure)
    assert.ok(!f.calls.includes('POST'))
  }
  const f=fixture([],{lost:true})
  assert.match((await f.send('apply')).failure,/lost response/)
  assert.equal(f.calls.filter(m=>m==='POST').length,1)
  assert.deepEqual((await fixture(f.stored).send('apply')).created,['Empty'])
})

test('fresh list read catches a misleading create response and verification never repairs drift',async()=>{
  const f=fixture([],{drift:true})
  assert.match((await f.send('apply')).failure,/order differ/)
  const check=fixture(f.stored)
  assert.ok((await check.send('verify')).failure)
  assert.deepEqual(check.calls,['GET'])
  assert.ok((await fixture().send('verify')).failure)
})
