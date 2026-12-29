'use strict'
// One isolated-world invocation per capture. Only the extension's new chart tab is targeted.
async function fyersCommand(job) {
  try {
  if (location.origin!=='https://trade.fyers.in' || location.pathname!=='/') throw Error('Expected signed-in FYERS Trader')
  if(job.kind==='foreground')return {ready:document.visibilityState==='visible'&&document.hasFocus()}
  if(job.migration&&job.kind==='read'&&document.visibilityState==='hidden')throw Error('FYERS tab lost focus')
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  async function wait(fn,message,timeout=12000) {
    const until=Date.now()+timeout
    do {
      const result=fn()
      if(result)return result
      await delay(120)
    }while(Date.now()<until)
    throw Error(message)
  }
  const doc=await wait(()=>{
    const d=document.querySelector('iframe[title="Financial Chart"]')?.contentDocument
    return d?.querySelector('[aria-label="Symbol Search"]') && d
  },'FYERS chart unavailable. Sign in to FYERS Trader first.',40000)
  const win=doc.defaultView
  const visible=e=>e && e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0 &&
    win.getComputedStyle(e).visibility==='visible' && !e.closest('[aria-hidden="true"]')
  const all=(s,base=doc)=>[...base.querySelectorAll(s)].filter(visible)
  const label=(value,base=doc)=>all('[aria-label="'+CSS.escape(value)+'"]',base).at(-1)
  const exact=(name,base=doc)=>all('button, [role=button], [role=menuitem], span, div',base)
    .filter(e=>e.innerText?.trim()===name).at(-1)
  function click(el,shiftKey=false) {
    if(!visible(el)||el.closest('[disabled],[aria-disabled="true"]'))throw Error('Control not available')
    const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2
    const hit=doc.elementFromPoint(x,y)
    if(!hit || (!el.contains(hit)&&!hit.contains(el)))throw Error('Control is obscured · '+
      (el.getAttribute('aria-label')||el.innerText||el.tagName||'control').slice(0,40)+' · '+
      String(hit?.className||hit?.tagName||'outside chart').slice(0,60))
    const opts={bubbles:true,cancelable:true,composed:true,view:win,clientX:x,clientY:y,button:0,shiftKey}
    for(const event of ['pointerdown','mousedown','pointerup','mouseup','click']){
      const Type=event.startsWith('pointer')?win.PointerEvent:win.MouseEvent
      el.dispatchEvent(new Type(event,{...opts,pointerType:'mouse',isPrimary:true,pointerId:1,
        buttons:event.endsWith('down')?1:0,detail:1}))
    }
  }
  const watch='Watchlist and details and news',tree='Show Object tree'
  const pressed=n=>label(n)?.getAttribute('aria-pressed')==='true'
  const dialog=()=>all('[role=dialog]')[0]
  async function show(n) {
    if(!pressed(n)) click(label(n))
    await wait(()=>pressed(n),'Could not open '+n)
  }
  const charts=()=>all('[aria-label^="Chart for "]')
  function state(){
    const names=all('[aria-label^="Save all charts"],[aria-label="All changes saved"]').filter(e=>e.innerText.trim())
    const save=names.at(-1)
    const count=doc.querySelector('[aria-label^="Remove "][aria-label*="drawing"]')?.getAttribute('aria-label')?.match(/^Remove ([\d,]+) drawings?$/)
    const cells=charts(),active=label('Symbol Search')?.innerText.trim()
    const panes=cells.map(e=>e.getAttribute('aria-label').slice(10).split(/,\s*/))
    const bounds=cells.map(e=>{
      const region=e.closest('[role=region]')?.getBoundingClientRect()
      const b=region?.width&&region.height?region:e.getBoundingClientRect()
      return {left:b.left,top:b.top,right:b.right??b.left+b.width,bottom:b.bottom??b.top+b.height}
    })
    const matches=[],marked=[]
    cells.forEach((e,i)=>{
      if(!tickerMatches(panes[i][0],active))return
      matches.push(i+1)
      const region=e.closest('[role=region]')
      if([e,region].some(n=>n?.getAttribute('aria-current')==='true'||n?.getAttribute('aria-selected')==='true'))
        marked.push(i+1)
    })
    const activePane=marked.length===1?marked[0]:matches.length===1?matches[0]:null
    return {name:save?.innerText.split('\n')[0].trim(),saved:save?.getAttribute('aria-label')==='All changes saved',
      active,activePane,bounds,count:count?Number(count[1].replaceAll(',','')):-1,panes}
  }
  const instruments=()=>all('[data-symbol-full]')
  const full=e=>e.getAttribute('data-symbol-full')
  const danger=/\b(buy|sell|trade|order|delete|remove|rename|clear|create|import|export|add|manage)\b/i
  function watchRoot(){
    let root=instruments()[0]?.parentElement
    while(root&&root!==doc.body){
      if(root.clientHeight>0&&/auto|scroll/.test(win.getComputedStyle(root).overflowY))return root
      root=root.parentElement
    }
    throw Error('Cannot verify the watchlist scrolling area')
  }
  function selector(){
    const first=instruments()[0],root=first&&watchRoot(),row=root?.getBoundingClientRect()
    const firstTop=first&&first.getBoundingClientRect().top+root.scrollTop
    const choices=all('button,[role=button]').filter(e=>{
      const r=e.getBoundingClientRect()
      return e.innerText?.trim() && (!row||(r.left>=row.left-15 && r.left<row.left+65 &&
        r.bottom<=Math.max(row.top,firstTop)+1)) && r.top>=40 && r.top<106 && r.height>=20 &&
        !e.closest('[data-symbol-full],a,[role=dialog]') &&
        !danger.test(e.getAttribute('aria-label')||'')
    })
    const header=choices.filter(e=>e.closest('[class*="widgetbarWidgetHeaderLeftSlot-"]'))
    if(header.length===1)return header[0]
    if(!first)throw Error('Cannot identify the empty watchlist header')
    if(choices.length!==1)throw Error('Cannot identify the FYERS watchlist selector')
    return choices[0]
  }
  function watchHeader(){
    if(!pressed(watch)||dialog())return null
    try{return selector()}catch{return null}
  }
  // Only saved-list rows have a title beside a numeric toolbar. Do not use
  // text alone to click a command such as "Delete" or "Import".
  const menuRows=()=>all('[data-name="menu-inner"] > div')
  function countedRows(){
    const page=new Map()
    for(const row of menuRows()){
      const count=row.querySelector('[role="toolbar"] [class*="toolboxCount-"]')
      const titles=all('span[class*="title-"]',row)
        .filter(e=>!e.closest('button,[role=button],a,input,[role=toolbar]'))
      if(!count){
        if(titles.length&&row.querySelector('[role=toolbar]'))throw Error('Missing watchlist count')
        continue
      }
      const name=titles[0]?.innerText.trim(),text=count.innerText.trim()
      if(titles.length!==1||!name||!/^\d+(?:,\d{3})*$/.test(text))throw Error('Unrecognized FYERS watchlist row')
      if(page.has(name))throw Error('Ambiguous watchlist name '+name)
      page.set(name,{name,count:Number(text.replaceAll(',','')),title:titles[0]})
    }
    return [...page.values()]
  }
  async function menu(target){
    const trigger=await wait(watchHeader,'Cannot identify the watchlist selector')
    if(menuRows().length)throw Error('Unexpected FYERS menu')
    click(trigger)
    try{
      await wait(()=>countedRows().length,'No verifiable FYERS watchlists')
      let scroll=menuRows()[0]?.parentElement
      while(scroll&&scroll!==doc.body&&!(scroll.clientHeight>0&&scroll.scrollHeight>scroll.clientHeight+1&&
        /auto|scroll/.test(win.getComputedStyle(scroll).overflowY)))scroll=scroll.parentElement
      if(scroll===doc.body)scroll=null
      if(scroll)scroll.scrollTop=0
      const result=new Map()
      for(let i=0;i<250;i++){
        await delay(240)
        for(const {name,count,title} of countedRows()){
          const y=title.getBoundingClientRect().top+(scroll?.scrollTop||0)
          const previous=result.get(name)
          if(previous&&(count!==previous.count||Math.abs(y-previous.y)>2))
            throw Error('Duplicate or changing FYERS list '+name)
          result.set(name,{name,count,y})
          if(name!==target?.name)continue
          if(target.count!=null&&count!==target.count)throw Error('Watchlist count changed for '+name)
          title.scrollIntoView({block:'nearest'})
          await delay(140)
          const current=countedRows().find(row=>row.name===name&&row.count===count)
          if(!current)throw Error('Watchlist menu changed')
          click(current.title)
          await delay(450)
          await wait(()=>!menuRows().length&&watchHeader()?.innerText.trim()===name&&
            !!instruments().length===(count>0),'Watchlist activation failed for '+name)
          return
        }
        if(!scroll||scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-1)break
        const before=scroll.scrollTop
        scroll.scrollTop+=Math.max(1,Math.floor(scroll.clientHeight*0.75))
        if(scroll.scrollTop<=before||i===249)throw Error('Watchlist menu scrolling stalled or exceeded limit')
      }
      if(target)throw Error('Watchlist disappeared '+target.name)
      return [...result.values()].map(({name,count})=>({name,count}))
    }finally{
      if(menuRows().length){
        // A menu backdrop may cover the trigger. Dismiss the menu from
        // its own focused element before considering a second header click.
        if(win.KeyboardEvent){
          const focus=doc.activeElement||doc.body
          for(const type of ['keydown','keyup'])
            focus.dispatchEvent(new win.KeyboardEvent(type,{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true}))
          await delay(360)
        }
        if(menuRows().length)click(trigger)
        await wait(()=>!menuRows().length,'Cannot close FYERS watchlist menu')
      }
    }
  }
  async function restoreList(name){
    if(!name?.trim())throw Error('Missing original watchlist name')
    await show(watch)
    const trigger=await wait(watchHeader,'Cannot restore FYERS watchlist')
    if(trigger.innerText.trim()!==name)await menu({name})
    return {list:name}
  }
  async function inventory(){
    if(dialog())throw Error('Close the FYERS dialog before inventory')
    await show(watch)
    await wait(watchHeader,'Could not read initial watchlist')
    await delay(700)
    const catalog=await menu(),lists=[]
    // A newly opened Trader can still display a placeholder until its picker
    // loads. No list has been selected yet. Confirm the live header twice.
    let last='',since=0
    const initialList=await wait(()=>{
      const name=watchHeader()?.innerText.trim()
      if(!name||!catalog.some(item=>item.name===name)){last='';return false}
      if(name!==last){last=name;since=Date.now();return false}
      return Date.now()-since>=360&&name
    },'Initial watchlist missing from FYERS menu')
    // The picker exposes counts before any scroll through the instruments.
    // If capacity is already exceeded, return its inventory for a diagnostic
    // backup without changing the selected list or scanning thousands of rows.
    const requested=new Set(job.names||[])
    const chosen=catalog.filter(item=>(!job.personal||!item.name.startsWith('- '))&&(!requested.size||requested.has(item.name)))
    if(chosen.length!==requested.size&&requested.size)throw Error('A requested FYERS list is missing')
    if(job.checkCapacity&&(chosen.length>50||chosen.some(c=>c.count>250||c.name.length>64)))
      return {initialList,capacity:chosen,layouts:await layouts()}
    try{
      for(const item of chosen){
        if(selector().innerText.trim()!==item.name)await menu(item)
        if(item.count===0){
          if(instruments().length)throw Error('Unexpected symbols in empty watchlist '+item.name)
          lists.push({name:item.name,symbols:[]})
          continue
        }
        const {symbols}=await openList(null,item.name)
        if(symbols.length!==item.count)throw Error('Incomplete or duplicate watchlist rows for '+item.name+
          ' ('+symbols.length+' of '+item.count+')')
        lists.push({name:item.name,symbols})
      }
    }finally{
      await restoreList(initialList)
    }
    if(JSON.stringify(await menu())!==JSON.stringify(catalog))throw Error('Watchlist menu changed during inventory')
    return {initialList,lists,layouts:await layouts()}
  }
  async function openList(wanted,requested=job.list){
    await show(watch)
    const trigger=await wait(watchHeader,'No visible FYERS watchlist')
    const list=requested||trigger.innerText.trim()
    if(trigger.innerText.trim()!==list&&job.migration){
      await menu({name:list,count:job.symbols?.length})
    }else if(trigger.innerText.trim()!==list){
      if(danger.test(trigger.innerText)||danger.test(list))
        throw Error('Unsafe watchlist selector. Select the list in FYERS Trader before starting.')
      click(trigger)
      const item=await wait(()=>{
        // FYERS also renders plain menu rows. A list has a title and its own
        // numeric count. Command rows (rename, clear, etc.) do not have both.
        const rows=all('[data-name="menu-inner"] > div')
        const titles=rows.flatMap(row=>{
          const count=row.querySelector('[role="toolbar"] [class*="toolboxCount-"]')
          if(!count||!/^\d[\d,]*$/.test(count.innerText.trim()))return []
          return all('span[class*="title-"]',row).filter(e=>e.innerText.trim()===list&&
            !e.closest('button,[role=button],a,input,[role=toolbar]'))
        })
        if(titles.length>1)throw Error('Ambiguous watchlist name')
        if(titles.length)return titles[0]
        const items=all('[role=menuitem],[role=menuitemradio],[role=option],[role=menu] [role=row]')
          .filter(e=>(e.innerText.trim()===list||exact(list,e))&&!e.closest('button,a,input,[data-symbol-full]'))
        if(items.length>1)throw Error('Ambiguous watchlist name')
        return items[0]
      },'Exact watchlist not found. Select the list in FYERS Trader before starting.')
      const target=exact(list,item)||item
      if(target.closest('button,[role=button],a,input')||danger.test(item.getAttribute('aria-label')||''))
        throw Error('Unsafe watchlist item')
      click(target)
      await delay(450)
      await wait(()=>instruments().length&&selector().innerText.trim()===list,'Watchlist activation failed')
    }
    const root=watchRoot(),seen=new Set(),expected=job.symbols&&new Set(job.symbols)
    const rows=()=>all('[data-symbol-full]',root)
    // For sequential captures reuse the current viewport, then try the approximate
    // position. Always re-read the exchange-qualified row after any scroll.
    if(wanted){
      if(!expected?.has(wanted))throw Error('Unknown watchlist symbol')
      if(!rows().some(e=>full(e)===wanted)){
        root.scrollTop=Math.max(0,root.scrollHeight*job.symbols.indexOf(wanted)/expected.size-root.clientHeight/2)
        await delay(250)
      }
    }
    const rewind=!wanted||!rows().some(e=>full(e)===wanted)
    if(rewind)root.scrollTop=0
    for(let page=0;page<250;page++){
      if(rewind||page)await delay(240)
      const visibleRows=await wait(()=>rows().length&&rows(),'Watchlist rows unavailable')
      visibleRows.sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top)
      if(selector().innerText.trim()!==list||root!==watchRoot()||instruments().some(e=>!root.contains(e)))
        throw Error('Watchlist changed during discovery')
      for(const row of visibleRows){
        const symbol=full(row)
        if(!/^[A-Z0-9_]+:[A-Z0-9_.& -]+$/i.test(symbol))throw Error('Missing exchange or invalid watchlist symbol')
        if(expected&&!expected.has(symbol))throw Error('Watchlist changed during capture')
        seen.add(symbol)
      }
      if(wanted&&visibleRows.some(e=>full(e)===wanted)){
        visibleRows.find(e=>full(e)===wanted).scrollIntoView({block:'nearest'})
        await delay(140)
        const row=rows().find(e=>full(e)===wanted)
        if(!row||selector().innerText.trim()!==list)throw Error('Watchlist row changed')
        return row
      }
      if(root.scrollTop+root.clientHeight>=root.scrollHeight-1){
        if(wanted)throw Error('Symbol disappeared from watchlist')
        if(expected&&seen.size!==expected.size)throw Error('Watchlist membership changed')
        return {list,symbols:[...seen]}
      }
      const before=root.scrollTop
      root.scrollTop+=Math.max(1,Math.floor(root.clientHeight*0.75))
      if(root.scrollTop<=before)throw Error('Watchlist scrolling stalled')
    }
    throw Error('Watchlist exceeds the scan limit')
  }
  async function layouts(wanted) {
    if(!dialog()){
      click(label('Manage layouts'))
      click(await wait(()=>exact('Open layout…'),'No Open layout menu item'))
    }
    const grid=await wait(()=>dialog()?.querySelector('[role=grid]'),'No saved layout list')
    const rows=()=>all('[role=row]',grid).filter(e=>e.innerText.includes(','))
    const entry=e=>({label:e.innerText.trim().replace(/\s*\([^()]*\)\s*$/,'').replace(/\s+/g,' '),name:e.innerText.split('\n')[0].trim()})
    await wait(()=>rows().length,'No layout rows')
    await delay(600)
    const scroll=[grid,...grid.querySelectorAll('*')].find(e=>e.clientHeight>0&&e.scrollHeight>e.clientHeight+2&&
      e.querySelector('[role=row]')&&/auto|scroll/.test(win.getComputedStyle(e).overflowY))
    if(scroll)scroll.scrollTop=0
    const found=new Map(),positions=new Map()
    for(let i=0;i<250;i++){
      await delay(340)
      const page=new Set()
      for(const r of rows()){
        const item=entry(r)
        if(!item.name||!item.label.startsWith(item.name+' ')||page.has(item.label))throw Error('Ambiguous layout label')
        const y=r.getBoundingClientRect().top+(scroll?.scrollTop||0)
        if(positions.has(item.label)&&Math.abs(y-positions.get(item.label))>2)
          throw Error('Duplicate layout label '+item.label)
        positions.set(item.label,y)
        page.add(item.label)
        found.set(item.label,item)
        if(wanted && item.label===wanted.label){
          r.scrollIntoView({block:'nearest'})
          await delay(180)
          const current=rows().find(e=>entry(e).label===item.label)
          if(!current)throw Error('Layout scrolled out of view')
          const title=exact(item.name,current)
          if(!title || title.closest('button,[role=button]'))throw Error('Unrecognized layout row')
          click(title)
          await delay(450)
          break
        }
      }
      if(wanted && found.has(wanted.label))break
      if(!scroll || scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-1)break
      if(i===249)throw Error('Saved layout list exceeds the scan limit')
      const before=scroll.scrollTop
      scroll.scrollTop+=Math.floor(scroll.clientHeight*0.75)
      if(scroll.scrollTop<=before)throw Error('Layout scrolling stalled')
    }
    if(dialog())click(dialog().querySelector('button[data-name="close"]')||label('Close menu',dialog()))
    await wait(()=>!dialog(),'Layout picker did not close')
    if(!wanted)return [...found.values()]
    if(!found.has(wanted.label))throw Error('Saved layout disappeared')
    const ticker=wanted.label.slice(wanted.name.length+1).split(',')[0]
    // Compare the full saved display label first. Some archived futures have a
    // human date in the picker and a different legacy ticker in the pane.
    const expected=job.chartTicker || ticker.replaceAll(' ','')
    let previous='',since=0
    return wait(()=>{
      const s=state(),k=JSON.stringify([s.panes,s.bounds,s.activePane])
      if(previous!==k){previous=k;since=Date.now()}
      return s.name===wanted.name && s.panes.length && Date.now()-since>700 &&
        s.panes.some(([sym])=>sym===expected||(!expected.includes(':')&&tickerMatches(sym,expected))) && s
    },'Could not verify saved layout '+wanted.label,18000)
  }
  function tickerMatches(symbol,text){
    const code=symbol.split(':')[1]
    return !!code&&(code===text||displayTicker(symbol)===text)
  }
  function displayTicker(symbol){
    const [exchange,code]=symbol.split(':')
    return code?.replace(exchange==='BSE'?/-(EQ|A|B)$/:/-EQ$/,'')
  }
  if(job.kind==='current'){
    if(label(watch)?.getAttribute('aria-pressed')==='false')return {collapsed:true}
    if(dialog()||!pressed(watch)||!instruments().length)throw Error('Watchlist unavailable. Close any Trader dialog and show the watchlist.')
    return {list:selector().innerText.trim()}
  }
  if(job.kind==='listNames'){
    if(!pressed(watch)||dialog())throw Error('Open the watchlist sidebar in FYERS Trader and close any dialogs.')
    return {items:await menu()}
  }
  if(job.kind==='inventory')return await inventory()
  if(job.kind==='layoutCatalog')return {layouts:await layouts()}
  if(job.kind==='restoreList')return await restoreList(job.list)
  if(job.kind==='discover'){
    const list=await openList()
    return {...list,layouts:await layouts(),original:state()}
  }
  if(job.kind==='checkList')return await openList()
  // Await here so a rejected promise also reaches the structured error handler.
  if(job.kind==='open')return await layouts(job.layout)
  if(job.kind!=='read')throw Error('Unknown FYERS operation')
  const {pane,layout}=job
  const original=layout.panes[pane-1],native=job.native||job.symbol===undefined
  const symbol=job.symbol??original?.[0]
  const isNative=s=>JSON.stringify(s.panes[pane-1])===JSON.stringify(original)
  if(native&&(!symbol||symbol!==original?.[0]))throw Error('Invalid native chart symbol')
  if(dialog()||state().name!==layout.name||state().panes.length!==layout.panes.length)throw Error('Layout changed')
  const el=charts()[pane-1]
  if(!el || el.closest('[role=region]')?.getAttribute('aria-label')!=='Chart #'+pane)throw Error('Chart identity changed')
  if((job.focus||native) && layout.panes.length>1){
    if(!pressed('Cross'))throw Error('Cross cursor required for pane selection')
    const b=el.getBoundingClientRect(),hit=doc.elementFromPoint(b.left+b.width/2,b.top+b.height/2)
    const empty=hit?.closest('[class*="errorCardRendererContainer-"]')?.innerText.trim()==='No data here' &&
      hit.closest('[role=region]')===el.closest('[role=region]')
    if(b.width<180||b.height<160||(!empty && !(hit?.tagName==='CANVAS'&&el.contains(hit)))||
       hit.closest('button,input,a,[role=button]'))throw Error('Unsafe chart focus target')
    // Click at the verified chart center, including noninteractive expired-chart placeholders.
    const opts={bubbles:true,cancelable:true,view:win,clientX:b.left+b.width/2,clientY:b.top+b.height/2,button:0}
    for(const type of ['pointerdown','mousedown','pointerup','mouseup','click']){
      const Type=type.startsWith('pointer')?win.PointerEvent:win.MouseEvent
      hit.dispatchEvent(new Type(type,{...opts,pointerType:'mouse',isPrimary:true,buttons:type.endsWith('down')?1:0}))
    }
    await delay(220)
  }
  const before=state()
  if(native&&!isNative(before))throw Error('Native chart symbol or interval changed')
  if((before.activePane&&before.activePane!==pane)||!tickerMatches(before.panes[pane-1][0],before.active))throw Error('Wrong chart focus')
  const changed=before.panes[pane-1][0]!==symbol
  if(changed){
    const row=await openList(symbol)
    const code=symbol.split(':')[1]
    const ticker=exact(code,row)||exact(displayTicker(symbol),row)
    if(!ticker||ticker.closest('button,a,input,[role=button]'))throw Error('Ticker label unavailable')
    click(ticker)
  }
  let since=0,last=-1
  const active=await wait(()=>{
    const s=state()
    if(dialog()||s.name!==layout.name||!tickerMatches(symbol,s.active)||s.panes[pane-1]?.[0]!==symbol||
      (s.activePane&&s.activePane!==pane)||(native&&!isNative(s))||s.count<0){last=-1;return false}
    if(s.count!==last){last=s.count;since=Date.now()}
    if(Date.now()-since<(s.count===0?1500:650))return false
    return s
  },'Symbol or drawing count did not settle')
  if(changed && active.saved)throw Error('Unexpected save during symbol change')
  if(before.panes.some(([s],i)=>i!==pane-1&&s!==active.panes[i]?.[0]))throw Error('Unexpected chart synchronization')
  if(!active.count)return {count:0}
  await show(tree)
  const root=await wait(()=>all('[data-name="tree"] [class*="listContainer-"]')[0],'No Object Tree list')
  async function edge(last){
    root.scrollTop=last?root.scrollHeight:0
    await delay(350)
    const titles=all('[data-name="tree"] [class*="title-"]').filter(e=>
      e.parentElement.querySelector('[class*="syncIconWrap-"]')||
      /^(Trend Line|Vertical Line|Horizontal Line|Horizontal Ray|Rectangle|Long Position|Short Position|Parallel Channel|Fib Retracement|Brush|Ray|Text|Anchored VWAP|Disjoint Channel|Arrow|Path|Triangle|Ellipse|Extended Line|Cross Line)$/.test(e.innerText.trim()))
    const target=last?titles.at(-1):titles[0]
    if(!target)throw Error('Empty drawing range')
    target.scrollIntoView({block:'nearest'})
    await delay(120)
    click(target,last)
    await delay(180)
  }
  await edge(false)
  if(active.count>1)await edge(true)
  if(!doc.hasFocus())throw Error('FYERS tab lost focus')
  const clipboard=win.navigator.clipboard
  await clipboard.writeText('FYERS drawing selection')
  doc.execCommand('copy')
  await delay(180)
  let html=''
  for(const item of await clipboard.read()){
    if(!item.types.includes('text/html'))continue
    const blob=await item.getType('text/html')
    if(blob.size>16*1024*1024)throw Error('Selection exceeds size limit')
    const value=await blob.text()
    if(value.includes('data-tradingview-clip'))html=value
  }
  if(!html)throw Error('No fresh chart selection in clipboard')
  const after=state()
  if(after.count!==active.count||after.name!==active.name||after.active!==active.active||
    after.panes[pane-1][0]!==symbol||(after.activePane&&after.activePane!==pane)||
    (native&&!isNative(after))||dialog())throw Error('Chart changed while copying')
  await clipboard.writeText('FYERS drawing backup')
  return {count:active.count,html}
  }catch(error){return {failure:error.message}}
}
if(typeof module!=='undefined')module.exports={fyersCommand}
