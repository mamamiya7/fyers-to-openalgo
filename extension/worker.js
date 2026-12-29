'use strict'
importScripts('settings.js')
const running = async () => (await chrome.storage.session.get('active')).active
let starting = false
async function launch(tab,fromHistory=false) {
  if (starting) return {busy:true}
  starting = true
  try {
    const previous = await running()
    if (previous && await chrome.tabs.get(previous.runner).catch(()=>null)) {
      await chrome.tabs.update(previous.runner,{active:true})
      return {busy:true}
    }
    const verifyOnly = fromHistory || /^http:\/\/127\.0\.0\.1:5000\/(?:trading|charts)\/?(?:[?#]|$)/.test(tab.url)
    const trader=!verifyOnly && tab.url==='https://trade.fyers.in/'
    const home=/^https:\/\/fyers\.in\/web\/home(?:[?#]|$)/.test(tab.url)
    const settings=trader?(await chrome.storage.session.get('chartsTab')).chartsTab:tab.id
    if (!verifyOnly && !home && !(trader&&settings)) {
      await chrome.tabs.create({url:chrome.runtime.getURL('run.html#instructions')})
      return
    }
    if(!verifyOnly){
      const {preferences:p}=await chrome.storage.local.get('preferences')
      if(!p?.legacy&&!p?.all&&!p?.names?.length){
        await chrome.runtime.openOptionsPage()
        return
      }
    }
    const tabRun = fromHistory ? tab : await chrome.tabs.create({active:false,windowId:tab.windowId,url:'about:blank'})
    const active = {runner:tabRun.id, settings, windowId:tab.windowId,verifyOnly}
    if(trader)active.trader=tab.id
    await chrome.storage.session.set({active})
    if(fromHistory)return {ready:true}
    await chrome.tabs.update(tabRun.id,{url:chrome.runtime.getURL('run.html')})
  } finally { starting = false }
}
chrome.runtime.onInstalled?.addListener(event=>{
  if(event.reason==='install')return chrome.runtime.openOptionsPage()
})
chrome.action.onClicked.addListener(tab=>launch(tab))
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(message?.type!=='verify-latest'||!sender.tab||sender.id!==chrome.runtime.id||
     sender.url?.split(/[?#]/)[0]!==chrome.runtime.getURL('run.html'))return
  launch(sender.tab,true).then(respond,e=>respond({error:e.message}))
  return true
})
// If the progress page was closed, never leave an unsaved chart running during restoration.
chrome.tabs.onRemoved.addListener(async tabId => {
  if((await chrome.storage.session.get('chartsTab')).chartsTab===tabId)await chrome.storage.session.remove('chartsTab')
  const a=await running()
  if (!a || a.runner!==tabId) return
  if(a.scan) await chrome.tabs.remove(a.scan).catch(()=>{})
  try {
    if (a.restore) await setAutosave(a,true)
    await chrome.storage.session.remove('active')
  } catch {
    await chrome.action.setBadgeText({text:'SOS'})
    await chrome.action.setTitle({title:'Check FYERS Chart Autosave before continuing'})
  }
})
