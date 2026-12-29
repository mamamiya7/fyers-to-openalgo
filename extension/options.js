'use strict'
const field=id=>document.getElementById(id)
let calendar=''
const selected=()=>field('names').value.split(/\r?\n/).map(n=>n.trim()).filter(Boolean)
let items=[],ready=false
function updateScope(){
  const names=new Set(selected()),legacy=field('legacy').checked,all=field('all').checked
  const personal=field('personal').checked
  field('manual').hidden=legacy||all
  field('names').disabled=legacy||all
  field('list').disabled=!legacy
  for(const id of ['personal','expanded','all'])field(id).disabled=legacy
  field('scope').textContent=legacy?'Legacy mode · Combined drawings for one list':
    (all?'All eligible watchlists':names.size+' selected')+' · All saved layouts · '+
    (field('expanded').checked?'Expanded scan on every pane':'Saved charts only')
  field('save').disabled=!ready||(!legacy&&!all&&!names.size)
  field('picker').hidden=legacy||all
  for(const box of field('picker').querySelectorAll('input')){
    box.checked=names.has(box.value)
    box.disabled=!box.checked&&(box.dataset.limit==='yes'||(personal&&box.value.startsWith('- ')))
  }
}
function renderPicker(){
  const root=field('picker')
  root.replaceChildren()
  const byName=new Map(items.map(row=>[row.name,row]))
  for(const name of selected())if(!byName.has(name))byName.set(name,{name})
  for(const {name,count} of byName.values()){
    const label=document.createElement('label'),input=document.createElement('input'),hint=document.createElement('small')
    input.type='checkbox'
    input.value=name
    input.dataset.limit=count>250||name.length>64?'yes':'no'
    hint.textContent=count==null?'Saved name':input.dataset.limit==='yes'?'Over limit':count+' symbols'
    input.onchange=()=>{
      const names=new Set(selected())
      if(input.checked)names.add(name)
      else names.delete(name)
      field('names').value=[...names].join('\n')
      updateScope()
    }
    label.append(input,document.createTextNode(name),hint)
    root.append(label)
  }
  updateScope()
}
async function inspect(tab,func,arg){
  const [r]=await chrome.scripting.executeScript({target:{tabId:tab.id},func,args:[arg]})
  if(!r?.result||r.result.failure)throw Error(r?.result?.failure||'The page changed. Check sign-in and retry.')
  return r.result
}
const localURL='http://127.0.0.1:5000/trading'
async function checkDestination(windowId){
  const tab=await chrome.tabs.create({windowId,url:localURL,active:true})
  try{
    const end=Date.now()+30000
    while(Date.now()<end){
      const current=await chrome.tabs.get(tab.id)
      if(current.status==='complete'&&current.url===localURL){
        const result=await inspect(tab,openAlgoCommand,{action:'ready'})
        if(!result.instrumentDrawings){
          await standardRequest(tab.id,{kind:'check',nonce:crypto.randomUUID(),entries:result.entries})
          return 'Standard OpenAlgo is ready. Keep Expanded scan off. No frontend changes needed.'
        }
        return result.unavailablePanes?'Compatible frontend detected.':'Older frontend. Unavailable layouts may be skipped.'
      }
      if(current.status==='complete'&&current.url&&current.url!==localURL&&current.url!=='about:blank')break
      await new Promise(resolve=>setTimeout(resolve,350))
    }
    throw Error('Sign in at 127.0.0.1:5000/trading and retry.')
  }finally{
    const current=await chrome.tabs.get(tab.id).catch(()=>null)
    if(current?.url===localURL)await chrome.tabs.remove(tab.id).catch(()=>{})
  }
}
async function checkSource(windowId){
  const tabs=await chrome.tabs.query({windowId,url:'https://trade.fyers.in/*'})
  const tab=tabs.filter(t=>t.url==='https://trade.fyers.in/').sort((a,b)=>b.lastAccessed-a.lastAccessed)[0]
  if(!tab)throw Error('Sign in to FYERS Trader in this window and show your watchlist.')
  await chrome.tabs.update(tab.id,{active:true})
  const result=await inspect(tab,fyersCommand,{kind:'listNames'})
  if(!Array.isArray(result.items)||!result.items.length)throw Error('No watchlists found. Try entering names manually.')
  items=result.items
  renderPicker()
  return items.length+' watchlists found. Select yours below.'
}
field('check').onclick=async()=>{
  const button=field('check')
  button.disabled=true
  field('source').textContent=field('destination').textContent=''
  try{
    const tab=await chrome.tabs.getCurrent()
    for(const [id,title,check] of [['destination','OpenAlgo',checkDestination],['source','FYERS',checkSource]]){
      if((await chrome.storage.session.get('active')).active)throw Error('Wait for the active migration to finish.')
      const row=field(id)
      row.textContent='Checking '+title+'…'
      try{row.textContent=title+' · '+await check(tab.windowId);row.className='good'}
      catch(e){row.textContent=title+' · '+e.message;row.className='issue'}
      finally{await chrome.tabs.update(tab.id,{active:true})}
    }
  }catch(e){field('source').textContent=e.message}
  finally{button.disabled=false}
}
field('preferences').oninput=event=>{
  field('status').textContent='Unsaved changes'
  if(event.target.type!=='checkbox'||!field('picker').contains(event.target))updateScope()
}
field('names').onchange=renderPicker

async function showRange(){
  const rows=(calendar||await (await fetch(chrome.runtime.getURL('sessions.csv'))).text()).trim().split(/\r?\n/)
  field('range').textContent=(calendar?'Custom':'Bundled')+' calendar · '+rows[1].slice(0,10)+' through '+rows.at(-1).slice(0,10)
}
async function load(){
  const {preferences={}}=await chrome.storage.local.get('preferences')
  field('personal').checked=preferences.personal!==false
  field('names').value=(preferences.names||[]).join('\n')
  field('expanded').checked=preferences.expanded===true
  field('legacy').checked=preferences.legacy===true
  field('list').value=preferences.list||''
  field('mapping').value=JSON.stringify(preferences.overrides||{},null,2)
  field('views').checked=preferences.availableViews!==false
  field('all').checked=!!preferences.all
  if(field('all').checked||field('legacy').checked||field('expanded').checked)field('advanced').open=true
  calendar=preferences.calendar||''
  renderPicker()
  await showRange()
  ready=true
  updateScope()
}
field('preferences').onsubmit=async event=>{
  event.preventDefault()
  try{
    const legacy=field('legacy').checked,all=field('all').checked,personal=field('personal').checked
    const names=all?[]:selected()
    if(!legacy&&!all&&!names.length)throw Error('Select a watchlist or explicitly enable all lists.')
    if(!legacy&&personal&&names.some(n=>n.startsWith('- ')))throw Error('Remove excluded names or change the dash filter.')
    if(!legacy&&names.some(n=>n.length>64||items.find(i=>i.name===n)?.count>250))throw Error('Remove lists over 250 symbols or 64 characters.')
    if(new Set(names).size!==names.length||names.length>50)throw Error('Use up to 50 distinct list names')
    const list=field('list').value.trim()
    const overrides=JSON.parse(field('mapping').value.trim()||'{}')
    if(!overrides||Array.isArray(overrides)||typeof overrides!=='object')throw Error('Enter a JSON object')
    for(const source of Object.keys(overrides)){
      if(!/^[A-Z0-9_]+:[A-Z0-9_.& -]+$/.test(source))throw Error('Use the full FYERS exchange and symbol')
      core.resolveTarget(source,overrides)
    }
    const file=field('sessions').files[0]
    if(file?.size>600000)throw Error('Calendar is too large')
    const csv=field('reset').checked?'':file?await file.text():calendar
    if(csv||file&&!field('reset').checked)core.sessionResolver(csv)
    await chrome.storage.local.set({preferences:{names,all,availableViews:field('views').checked,expanded:field('expanded').checked,personal,legacy,list,overrides,calendar:csv}})
    calendar=csv
    field('sessions').value=''
    field('reset').checked=false
    await showRange()
    renderPicker()
    field('status').textContent='Saved in Chrome. Open FYERS Web Home → Settings → Charts and click the extension.'
  }catch(e){field('status').textContent=e.message}
}
load().catch(e=>{field('status').textContent=e.message})
