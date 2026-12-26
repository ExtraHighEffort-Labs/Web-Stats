'use strict'
const script=document.currentScript
if(!script||!script.dataset.site||window.webStats||typeof globalThis.crypto?.randomUUID!=='function'||typeof fetch!=='function')return
const excluded=(script.dataset.exclude||'').split(',').filter(Boolean).map(x=>x.toLowerCase())
function permitted(){
  if(navigator.globalPrivacyControl||navigator.doNotTrack==='1')return false
  const current=location.pathname.toLowerCase()
  if(excluded.some(p=>current===p||current.startsWith(p+'/')))return false
  const consent=script.dataset.consent
  if(consent!==undefined){
    // Compare only the site's explicit consent marker. Never copy it to an event.
    try{return /^[\w-]+=[\w.-]+$/.test(consent)&&document.cookie.split(';').some(c=>c.trim()===consent)}
    catch{return false}
  }
  return true
}
if(!permitted())return
const target=new URL('collect/'+encodeURIComponent(script.dataset.site),script.src)
const routes=(script.dataset.routes||'/').split(',')
const events=(script.dataset.events||'').split(',').filter(Boolean)
const campaigns=(script.dataset.campaigns||'').split(',').filter(Boolean)
const sources=['google.com','bing.com','github.com','news.ycombinator.com','linkedin.com','reddit.com','duckduckgo.com',...(script.dataset.referrers||'').split(',').filter(Boolean)]
let ref=''
if(script.dataset.source!=='off'&&document.referrer)try{
  const host=new URL(document.referrer).hostname.replace(/^www\./,'')
  const match=sources.find(d=>host===d||host.endsWith('.'+d))
  ref='https://'+(host===location.hostname.replace(/^www\./,'')?location.hostname:match||'referral.invalid')
}catch{}
function safePath(){
  const parts=location.pathname.split('/')
  return routes.find(route=>{
    const pattern=route.split('/')
    return pattern.length===parts.length&&pattern.every((p,i)=>p===':id'?!!parts[i]:p===parts[i])
  })||'(other)'
}
function send(kind,name,value){
  if(document.prerendering||!permitted())return
  const data={kind,name,value,id:crypto.randomUUID(),path:safePath(),ref}
  if(campaigns.length){
    const tag=new URLSearchParams(location.search).get('utm_campaign')
    if(campaigns.includes(tag))data.campaign=tag
  }
  fetch(target,{method:'POST',body:JSON.stringify(data),mode:'cors',credentials:'omit',
    keepalive:true,referrerPolicy:'no-referrer',redirect:'error'}).catch(()=>{})
}
window.webStats=function(name){if(events.includes(name))send('event',name)}
// Optional for apps that render an empty shell while deciding where to send
// a visitor. Only the presence of the configured element is examined.
const waitPaths=(script.dataset.waitPaths||'').split(',').filter(p=>p.startsWith('/'))
const waitFor=script.dataset.waitFor
let last,observer
function stopWaiting(){
  observer?.disconnect()
  observer=undefined
}
function view(){
  const path=location.pathname
  if(document.prerendering||last===path){stopWaiting();return}
  if(waitFor&&waitPaths.some(p=>path===p||path.startsWith(p+'/'))){
    if(!permitted()){stopWaiting();last=path;return}
    try{
      if(!document.querySelector(waitFor)){
        if(!observer){
          observer=new MutationObserver(view)
          observer.observe(document,{childList:true,subtree:true,attributes:true})
        }
        return
      }
    }catch{stopWaiting();return}
  }
  stopWaiting()
  last=path
  send('view')
}
if(document.prerendering)document.addEventListener('prerenderingchange',view,{once:true})
else view()
if(script.hasAttribute('data-spa')){
  for(const key of ['pushState','replaceState']){
    const original=history[key]
    history[key]=function(...args){
      const result=Reflect.apply(original,this,args)
      view()
      return result
    }
  }
  addEventListener('popstate',view)
}
if(script.hasAttribute('data-errors')){
  let remaining=12
  addEventListener('error',e=>{
    if(!e.error||remaining--<=0)return
    const name=e.error.name
    send('error',['TypeError','RangeError','ReferenceError','SyntaxError'].includes(name)?name:'Error')
  })
  addEventListener('unhandledrejection',()=>{if(remaining-->0)send('error','UnhandledRejection')})
}
if(script.hasAttribute('data-vitals')){
  for(const metric of ['LCP','INP','CLS'])webVitals['on'+metric](entry=>send('vital',metric,entry.value))
}
