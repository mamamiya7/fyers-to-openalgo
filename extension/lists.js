'use strict'

// Self-contained for chrome.scripting.executeScript in the local trading tab.
// Only create complete lists. Never edit existing lists or replay an uncertain POST.
async function nativeLists(job) {
  try {
    if(location.origin!=='http://127.0.0.1:5000'||!['/trading','/charts'].includes(location.pathname))
      throw Error('Local OpenAlgo trading page required')
    if(!['preflight','apply','verify'].includes(job?.kind))throw Error('Unknown watchlist operation')

    // blueprints/watchlist.py and database/watchlist_db.py. The store silently
    // slices oversized imports and uppercases instruments, so reject these first.
    function field(value,max) {
      return typeof value==='string'&&value.length>0&&value.trim()===value&&
        [...value].length<=max&&!/[\x00-\x1f\x7f]/.test(value)
    }
    function clean(lists) {
      if(!Array.isArray(lists)||lists.length>50)throw Error('Expected at most 50 OpenAlgo watchlists')
      const names=new Set()
      return lists.map(list=>{
        if(!field(list?.name,64))throw Error('Invalid watchlist name. OpenAlgo allows up to 64 characters')
        const {name,items}=list
        if(names.has(name))throw Error('Duplicate watchlist name · '+name)
        names.add(name)
        if(!Array.isArray(items)||items.length>250)throw Error('Expected up to 250 instruments in '+name)
        const keys=new Set()
        return {name,items:items.map(item=>{
          if(!field(item?.exchange,16)||!field(item.symbol,64)||
             item.exchange!==item.exchange.toUpperCase()||item.symbol!==item.symbol.toUpperCase())
            throw Error('Invalid OpenAlgo instrument in '+name)
          const {exchange,symbol}=item,key=JSON.stringify([exchange,symbol])
          if(keys.has(key))throw Error('Duplicate instrument in '+name)
          keys.add(key)
          return {exchange,symbol}
        })}
      })
    }
    const expected=clean(job.lists)
    const path='/watchlist/api/lists'
    async function request(url,options={}) {
      const response=await fetch(url,{credentials:'same-origin',mode:'same-origin',redirect:'error',
        cache:'no-store',signal:AbortSignal.timeout(15000),...options})
      const data=await response.json().catch(()=>null)
      if(!response.ok||!data||typeof data!=='object')
        throw Error('OpenAlgo watchlist request failed (HTTP '+response.status+'). Check local sign-in.')
      return data
    }
    async function read() {
      const result=await request(path)
      if(result.status!=='success')throw Error('Cannot read OpenAlgo watchlists')
      const lists=clean(result.data)
      return lists.map((list,i)=>({...list,position:result.data[i].position}))
    }
    function plan(current) {
      const index=new Map(current.map(list=>[list.name,list]))
      const missing=[]
      for(const list of expected){
        const found=index.get(list.name)
        if(!found)missing.push(list)
        else if(JSON.stringify(list.items)!==JSON.stringify(found.items))
          throw Error('OpenAlgo watchlist has different instruments or order · '+list.name)
      }
      if(current.length+missing.length>50)throw Error('OpenAlgo would exceed 50 watchlists')
      // New lists are assigned position=count. Existing positions may be
      // sparse following deletions. The API cannot reorder named lists.
      const predicted=current.map(({name,position},i)=>({name,position:position??i}))
      for(const {name} of missing)predicted.push({name,position:predicted.length})
      const names=new Set(expected.map(list=>list.name))
      const ordered=predicted.sort((a,b)=>a.position-b.position).filter(list=>names.has(list.name))
      if(ordered.some(({name},i)=>name!==expected[i].name))
        throw Error('Cannot preserve FYERS watchlist order without changing existing OpenAlgo lists')
      return missing
    }
    const before=await read()
    const missing=plan(before)
    if(job.kind==='preflight')
      return {ok:true,lists:expected,existing:clean(before),missing:missing.map(list=>list.name)}
    const created=[]
    if(job.kind==='apply'){
      for(const list of missing){
        const {csrf_token:token}=await request('/auth/csrf-token')
        if(typeof token!=='string'||!token.trim())throw Error('OpenAlgo session check failed')
        const result=await request(path,{method:'POST',
          headers:{'Content-Type':'application/json','X-CSRFToken':token},body:JSON.stringify(list)})
        if(result.status!=='success'||JSON.stringify(clean([result.data])[0])!==JSON.stringify(list))
          throw Error('Could not confirm creation of '+list.name)
        created.push(list.name)
      }
    }
    const saved=created.length?await read():before
    const names=new Set(expected.map(list=>list.name))
    const lists=clean(saved.filter(list=>names.has(list.name)))
    if(JSON.stringify(lists)!==JSON.stringify(expected))
      throw Error('Saved OpenAlgo watchlists or instrument order differ from FYERS')
    return {ok:true,lists,created}
  }catch(error){return {failure:error.message}}
}
if(typeof module!=='undefined')module.exports={nativeLists}
