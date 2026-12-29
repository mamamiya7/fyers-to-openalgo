'use strict'
// Runs in Chrome's isolated world on the local Trading tab. Only this function
// sees the account name. No authentication response or session secret leaves it.
async function standardCatalog(job){
  let storage
  try{
    if(location.origin!=='http://127.0.0.1:5000'||!['/trading','/charts'].includes(location.pathname)||!job.nonce)
      throw Error('Local OpenAlgo Trading required')
    const {WorkspaceRepository,createIndexedDbWorkspaceStorage}=OpenAlgoCharts.workspace
    async function owner(){
      const res=await fetch('/auth/session-status',{credentials:'same-origin',mode:'same-origin',
        redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
      if(!res.ok)throw Error('Check OpenAlgo sign-in')
      const {user,logged_in,authenticated,broker_session_expired}=await res.json()
      if(!logged_in||!authenticated||broker_session_expired||typeof user!=='string'||!user.trim())
        throw Error('Sign in to OpenAlgo and reconnect your broker.')
      return user
    }
    const user=await owner()
    const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
      new TextEncoder().encode(job.nonce+'\n'+user)))).join('.')
    if(job.owner&&fingerprint!==job.owner)throw Error('OpenAlgo account changed. No further imports.')
    const key='oa-trading:'+user
    storage=createIndexedDbWorkspaceStorage(indexedDB)
    const repo=new WorkspaceRepository(storage,key)
    const catalog=await repo.load()
    const entries=catalog.workspaces.map(w=>[w.id,w.name])
    if(job.entries&&JSON.stringify(entries)!==JSON.stringify(job.entries))
      throw Error('OpenAlgo workspace list changed. Refresh Trading and retry.')
    if(job.kind==='check'){
      if(!job.entries)throw Error('OpenAlgo workspace list unavailable')
      return {owner:fingerprint,revision:catalog.revision,entries}
    }
    if(!job.owner||!job.entries||job.revision!==catalog.revision)
      throw Error('OpenAlgo changed after the check. Stop editing and retry.')
    if(job.kind==='confirm')return {ready:true}
    const w=job.workspace
    if(job.kind!=='append'||w?.kind!=='workspace'||w.version!==1||!w.name||
       !w.panes?.length||w.panes.some(p=>p.settings?.instrumentDrawingsV1!=null||p.settings?.fyersUnavailableV1!=null))
      throw Error('Expected a standard saved-chart workspace')
    if(entries.some(([,name])=>name===w.name)||entries.length>=100)
      throw Error('Workspace already exists or storage is full')
    // Let the upstream repository validate and construct the entire next revision.
    // Reject any loss of unknown fields in a newer catalog before committing.
    function canonical(value){
      if(Array.isArray(value))return value.map(canonical)
      if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]))
      return value
    }
    const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
    const guarded=new WorkspaceRepository({
      read:ns=>storage.read(ns),
      async write(ns,next,expected,options){
        const prior=await storage.read(ns)
        if(ns!==key||expected!==job.revision||next.revision!==expected+1||
          next.workspaces.length!==entries.length+1||
          !same({...next,revision:expected,workspaces:next.workspaces.slice(0,-1)},prior??catalog))
          throw Error('OpenAlgo catalog changed or contains unsupported data. No workspace written.')
        const added=next.workspaces.at(-1)
        if(!same({...added,id:w.id,createdAt:w.createdAt,updatedAt:w.updatedAt},w))
          throw Error('OpenAlgo would change the converted chart. No workspace written.')
        if(await owner()!==user)throw Error('OpenAlgo account changed')
        return storage.write(ns,next,expected,options)
      }
    },key)
    const created=await guarded.importDocument(w,{expectedRevision:job.revision})
    const saved=JSON.parse(await repo.exportDocument('workspace',created.id))
    return {saved,revision:job.revision+1}
  }catch(e){return {failure:e.message||'Standard workspace storage unavailable'}}
  finally{if(storage)await storage.close()}
}
async function standardRequest(tabId,job){
  if(job.kind==='check'){
    if(!Array.isArray(job.entries))throw Error('OpenAlgo needs a Trading page with saved Workspaces.')
    await chrome.scripting.executeScript({target:{tabId},world:'ISOLATED',
      files:['oa-charts.js','oa-workspace.js']})
  }
  const [r]=await chrome.scripting.executeScript({target:{tabId},world:'ISOLATED',func:standardCatalog,args:[job]})
  if(!r?.result||r.result.failure)throw Error(r?.result?.failure||'OpenAlgo did not confirm workspace storage. Check the saved result before retrying.')
  return r.result
}
if(typeof module!=='undefined')module.exports={standardCatalog,standardRequest}
