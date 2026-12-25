import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'
const body=readFileSync(new URL('../web/tracker.js',import.meta.url),'utf8')
function tracker(navigator={},prerendering=false,src='https://stats.example/tracker.js'){
 const sent=[],handlers={},attrs={routes:'/,/users/:id,/about',events:'signup',site:'2'}
 const dispatch=(k,v)=>handlers[k]?.(v)
 const listen=(k,fn)=>{handlers[k]=fn}
 const location={pathname:'/users/user-secret',hostname:'news.example'}
 const page={window:{},location,navigator,URL,crypto:{randomUUID},addEventListener:listen,
  history:{pushState(){},replaceState(){}},document:{prerendering,addEventListener:listen,
   currentScript:{dataset:attrs,src,hasAttribute:()=>true},
   referrer:'https://google.com/users/private?click=notretained'},
  webVitals:Object.fromEntries(['LCP','INP','CLS'].map(name=>['on'+name,fn=>listen(name,fn)])),
  fetch:async(url,options)=>{sent.push({url:String(url),...options,body:JSON.parse(options.body)})}}
 runInNewContext('(()=>{'+body+'\n})()',page)
 return {page,sent,dispatch}
}
test('tracker drops dynamic paths, unknown events, sensitive details, and duplicate navigations',()=>{
 const {page,sent,dispatch}=tracker()
 assert.equal(sent.length,1)
 assert.equal(sent[0].body.path,'/users/:id')
 assert.equal(sent[0].body.ref,'https://google.com')
 assert.equal(sent[0].credentials,'omit')
 assert.equal(sent[0].referrerPolicy,'no-referrer')
 assert.equal(sent[0].url,'https://stats.example/collect/2')
 page.window.webStats('signup')
 page.window.webStats('private-event')
 page.history.pushState()
 page.location.pathname='/unknown/secret';page.history.replaceState()
 dispatch('popstate')
 dispatch('error',{error:{name:'TypeError',stack:'private',message:'private'}})
 dispatch('unhandledrejection',{reason:'private'})
 dispatch('LCP',{value:1060,entries:['private']})
 assert.equal(sent.length,6)
 assert.equal(sent[2].body.path,'(other)')
 assert.equal(new Set(sent.map(r=>r.body.id)).size,sent.length)
 assert(!/secret|private|notretained/.test(JSON.stringify(sent)))
})
test('a tracker behind a reverse proxy keeps submissions under its own prefix',()=>{
 const {sent}=tracker({},false,'https://stats.example/tools/analytics/tracker.js?v=1')
 assert.equal(sent[0].url,'https://stats.example/tools/analytics/collect/2')
 assert.equal(sent[0].credentials,'omit')
})
test('DNT and GPC opt out before any event, prerender waits for activation',()=>{
 assert.equal(tracker({globalPrivacyControl:true}).sent.length,0)
 assert.equal(tracker({doNotTrack:'1'}).sent.length,0)
 const {page,sent,dispatch}=tracker({},true)
 assert.equal(sent.length,0)
 page.document.prerendering=false
 dispatch('prerenderingchange')
 assert.equal(sent.length,1)
})
