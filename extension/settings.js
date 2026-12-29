'use strict'
// Runs only in the FYERS Home tab on which the user clicked the toolbar icon.
async function locateAutosave(click) {
  if (location.origin!=='https://fyers.in' || location.pathname!=='/web/home') return null
  const a11y=document.querySelector('flt-semantics-placeholder[aria-label="Enable accessibility"]')
  if (a11y) {
    a11y.click()
    if (a11y.isConnected) a11y.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}))
    await new Promise(resolve=>setTimeout(resolve,600))
  }
  const visible=[...document.querySelectorAll('flt-semantics[role="button"]')]
    .filter(e=>e.getBoundingClientRect().width>0)
  const names=visible.map(e=>e.innerText.trim())
  if (!['General','Customise','Charts','Smart Charts','Reset'].every(n=>names.includes(n))) return null
  const toggles=visible.filter(e=>{
    const b=e.getBoundingClientRect()
    return Math.abs(b.width-32)<1.5 && Math.abs(b.height-16)<1.5 && !e.innerText.trim()
  }).sort((a,b)=>a.getBoundingClientRect().y-b.getBoundingClientRect().y)
  if(toggles.length!==3)return null
  const rects=toggles.map(e=>e.getBoundingClientRect())
  const last=rects[2]
  if(!rects.every((b,i)=>Math.abs(b.x-last.x)<1 && Math.abs(b.y-last.y+39*(2-i))<2))return null
  const x=last.x+last.width/2, y=last.y+last.height/2
  if(document.elementFromPoint(x,y)!==toggles[2])return null
  if(click)toggles[2].click()
  return {x,y,w:innerWidth,h:innerHeight}
}
function switchState(ctx,scaleX,scaleY,x,y) {
  const pixel=dx=>ctx.getImageData(Math.round((x+dx)*scaleX),Math.round(y*scaleY),1,1).data
  const [r,g,b]=pixel(0),left=pixel(-8)[0],right=pixel(8)[0]
  if (b>165 && b-r>95 && b-g>90 && right>155 && right-left>70) return true
  if (Math.max(r,g,b)<125 && Math.max(r,g,b)-Math.min(r,g,b)<28 && left-right>40) return false
  throw Error('Unrecognized autosave switch. Keep the dark Charts settings dialog fully visible.')
}
async function inspectSetting(a) {
  const target={tabId:a.settings}
  const active=async()=> (await chrome.tabs.query({windowId:a.windowId,active:true}))[0]?.id===a.settings
  if(!await active())throw Error('Chart settings tab lost focus')
  const [{result:box}]=await chrome.scripting.executeScript({target,func:locateAutosave,args:[false]})
  if(!box)throw Error('Open FYERS Web Home > Settings > Charts, then click the extension.')
  if(!await active()) throw Error('Settings tab changed')
  const image=await chrome.tabs.captureVisibleTab(a.windowId,{format:'png'})
  if(!await active()) throw Error('Settings tab changed')
  const bitmap=await createImageBitmap(await (await fetch(image)).blob())
  try {
    const canvas=new OffscreenCanvas(bitmap.width,bitmap.height)
    const ctx=canvas.getContext('2d')
    ctx.drawImage(bitmap,0,0)
    return switchState(ctx,bitmap.width/box.w,bitmap.height/box.h,box.x,box.y)
  } finally {bitmap.close()}
}
async function setAutosave(a,wanted) {
  await chrome.tabs.update(a.settings,{active:true})
  const delay=()=>new Promise(resolve=>setTimeout(resolve,850))
  await delay()
  if(await inspectSetting(a)===wanted)return
  const [{result}]=await chrome.scripting.executeScript({target:{tabId:a.settings},func:locateAutosave,args:[true]})
  if(!result) throw Error('Chart Autosave control changed')
  await delay()
  if(await inspectSetting(a)!==wanted)throw Error('Could not confirm Chart Autosave '+(wanted?'on':'off'))
}
if(typeof module!=='undefined')module.exports={switchState}
