'use strict'
// OpenAlgo may redirect Trading to Charts before or after the tab finishes loading.
const tradingURL='http://127.0.0.1:5000/trading'
const isWorkspaceURL=url=>url===tradingURL||url==='http://127.0.0.1:5000/charts'

// Execute only on the new local trading tab. Import uses the regular workspace file input.
async function openAlgoCommand({action,workspace}) {
  try {
  if(location.origin!=='http://127.0.0.1:5000'||!['/trading','/charts'].includes(location.pathname))throw Error('OpenAlgo trading page required')
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const visible=e=>e?.isConnected && e.getBoundingClientRect().width>0 && e.getAttribute('data-state')!=='closed'
  const matches=select=>[...select.options].filter(e=>e.textContent===workspace?.name)
  // The toolbar mounts before grid restoration and can be replaced on completion.
  // Retry only the closed dialog trigger. Never issue a second file change.
  async function menu(mode){
    const deadline=Date.now()+(mode==='ready'?75000:90000)
    let nextClick=0,clicks=0,lastSelect,lastFile,since=0,reason='Waiting for OpenAlgo Workspaces'
    while(Date.now()<deadline){
      const box=[...document.querySelectorAll('[role="dialog"][data-workspace-control]')].find(visible)
      if(!box){
        lastSelect=lastFile=null
        const trigger=document.querySelector('button[data-workspace-control][aria-label="Workspaces"]')
        if(trigger && !trigger.disabled && trigger.getBoundingClientRect().width &&
           trigger.getAttribute('aria-expanded')!=='true' && !document.querySelector('[role=dialog],[role=alertdialog]') &&
           Date.now()>=nextClick && clicks<6){
          trigger.click()
          clicks++
          nextClick=Date.now()+1500
        }
        reason=trigger?'OpenAlgo closed the workspace dialog during startup':'Workspaces button unavailable. Check OpenAlgo sign-in'
      }else{
        const issue=box.querySelector('[role=alert]')?.textContent?.trim()
        if(issue)throw Error('OpenAlgo reported: '+issue.slice(0,160))
        const select=box.querySelector('select[id$="-saved"]')
        const file=box.querySelector('input[type="file"][id$="-import"]')
        if(!select || !file || select.disabled || file.disabled){
          lastSelect=lastFile=null
          reason=select && file?'OpenAlgo is still loading the chart grid':'Saved workspace or import control missing'
        }else{
          if(select!==lastSelect || file!==lastFile){
            since=Date.now()
            lastSelect=select
            lastFile=file
          }
          const options=matches(select)
          if(options.length>1)throw Error('Duplicate workspace names')
          if(Date.now()-since>=900){
            if(mode==='ready'||mode==='transfer')return {file,options,clicks,unavailablePanes:box.getAttribute('data-unavailable-panes')==='1',instrumentDrawings:box.getAttribute('data-instrument-drawings')==='1',
              entries:[...select.options].filter(e=>e.value).map(e=>[e.value,e.textContent]),
              names:[...select.options].filter(e=>e.value).map(e=>e.textContent)}
            if(options.length){
              const choice=options[0]
              if(select.value!==choice.value){
                select.value=choice.value
                select.dispatchEvent(new Event('change',{bubbles:true}))
              }else{
                const exportButton=[...box.querySelectorAll('button')].find(e=>
                  e.textContent.trim()==='Export JSON' && !e.disabled && visible(e))
                if(exportButton)return {exportButton,clicks}
              }
            }
            reason=options.length?'Workspace export control unavailable':'Imported workspace not listed'
          }
        }
      }
      await delay(180)
    }
    throw Error(reason+' ('+clicks+' menu openings)')
  }
  if(action==='lookup'){
    const source=workspace?.source
    if(!/^[A-Z0-9_]+:[A-Z0-9_.& -]+$/.test(source))throw Error('Invalid ticker')
    const res=await fetch('/search/api/search?q='+encodeURIComponent(source),{
      credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
    if(!res.ok)throw Error('OpenAlgo contract lookup failed')
    const matches=(await res.json()).results.filter(r=>r.brsymbol===source)
    return {pair:matches.length===1?[matches[0].exchange,matches[0].symbol]:null}
  }
  if(action==='ready'){
    const {clicks,names,entries,instrumentDrawings,unavailablePanes}=await menu('ready')
    return {ready:true,clicks,names,entries,instrumentDrawings,unavailablePanes}
  }
  if(action==='export'){
    if(!workspace?.name)throw Error('Saved workspace name required')
    const {exportButton}=await menu('export')
    // Run the click and observation in the same page-world call. WorkspaceMenu
    // revokes the URL synchronously. Keep the actual Blob through that click,
    // then read it directly without a fetch or a second download.
    const proto=HTMLAnchorElement.prototype,click=proto.click,create=URL.createObjectURL
    let candidate,timer,blob,accept
    function remember(value){
      const url=create.call(URL,value)
      if(value instanceof Blob && value.type==='application/json')candidate={url,value}
      return url
    }
    function capture(...args){
      if(!candidate || this.download!=='chart-workspace.json' || this.href!==candidate.url)
        return click.apply(this,args)
      accept(candidate.value)
    }
    try {
      blob=await new Promise((resolve,reject)=>{
        accept=resolve
        timer=setTimeout(()=>reject(Error('Timed out waiting for chart-workspace.json')),15000)
        URL.createObjectURL=remember
        proto.click=capture
        exportButton.click()
      })
    }finally{
      clearTimeout(timer)
      if(proto.click===capture)proto.click=click
      if(URL.createObjectURL===remember)URL.createObjectURL=create
    }
    if(!blob.size || blob.size>5*1024*1024)throw Error('Empty or oversized saved workspace')
    return {text:await blob.text()}
  }
  if(action!=='transfer'||!workspace?.name)throw Error('Unknown workspace operation')
  const {file,options,instrumentDrawings,unavailablePanes}=await menu('transfer')
  if(!unavailablePanes&&workspace.panes.some(p=>p.settings?.fyersUnavailableV1))
    throw Error('OpenAlgo unavailable pane support changed')
  if(!instrumentDrawings&&workspace.panes.some(p=>p.settings?.instrumentDrawingsV1!==undefined))
    throw Error('OpenAlgo workspace support changed')
  if(!options.length){
    const transfer=new DataTransfer()
    transfer.items.add(new File([JSON.stringify(workspace)],'workspace.json',{type:'application/json'}))
    file.files=transfer.files
    file.dispatchEvent(new Event('change',{bubbles:true}))
  }
  return {reused:!!options.length}
  }catch(error){return {failure:error.message}}
}

if(typeof module!=='undefined')module.exports={openAlgoCommand}
