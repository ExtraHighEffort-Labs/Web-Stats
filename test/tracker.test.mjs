import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'
const body=readFileSync(new URL('../web/tracker.js',import.meta.url),'utf8')
function tracker(navigator={},prerendering=false,src='https://stats.example/tracker.js',extra={},cookie='',pathname='/users/user-secret'){
 const sent=[],handlers={},attrs={routes:'/,/users/:id,/about',events:'signup',site:'2',...extra}
 const dispatch=(k,v)=>handlers[k]?.(v)
 const listen=(k,fn)=>{handlers[k]=fn}
 const location={pathname,hostname:'news.example'}
 let ready=false,notify
 class MutationObserver{
   constructor(fn){this.fn=fn}
   observe(){notify=this.fn}
   disconnect(){notify=null}
 }
 const page={window:{},location,navigator,URL,crypto:{randomUUID},addEventListener:listen,
  history:{pushState(){},replaceState(){}},MutationObserver,document:{cookie,prerendering,addEventListener:listen,
   querySelector(selector){if(selector==='[')throw new Error('Invalid selector');return ready},
   currentScript:{dataset:attrs,src,hasAttribute:()=>true},
   referrer:'https://google.com/users/private?click=notretained'},
  webVitals:Object.fromEntries(['LCP','INP','CLS'].map(name=>['on'+name,fn=>listen(name,fn)])),
  fetch:async(url,options)=>{sent.push({url:String(url),...options,body:JSON.parse(options.body)})}}
 runInNewContext('(()=>{'+body+'\n})()',page)
 return {page,sent,dispatch,show(){ready=true;notify?.()},observing:()=>!!notify}
}
test('redirect shells do not create views and a rendered destination is counted once',()=>{
 const options={waitPaths:'/,/app',waitFor:'[data-workspace]'}
 const start=()=>tracker({},false,undefined,options,'','/')
 const signedOut=start()
 assert.equal(signedOut.sent.length,0)
 signedOut.page.location.pathname='/app'
 signedOut.page.history.replaceState()
 assert.equal(signedOut.sent.length,0)
 assert(signedOut.observing())
 signedOut.page.location.pathname='/login'
 signedOut.page.history.replaceState()
 signedOut.show()
 assert.equal(signedOut.sent.length,1)
 assert(!signedOut.observing())
 const signedIn=start()
 signedIn.page.location.pathname='/app'
 signedIn.page.history.replaceState()
 signedIn.show();signedIn.show()
 assert.equal(signedIn.sent.length,1)
 assert(!signedIn.observing())
 signedIn.page.history.replaceState()
 signedIn.page.location.pathname='/app/users'
 signedIn.page.history.pushState()
 signedIn.page.location.pathname='/app'
 signedIn.dispatch('popstate')
 assert.equal(signedIn.sent.length,3)
 assert(!JSON.stringify(signedIn.sent).includes('[data-workspace]'))
})
test('readiness checks respect opt-outs, exclusions and invalid selectors',()=>{
 const options={waitPaths:'/,/app',waitFor:'[data-workspace]',exclude:'/account'}
 const pending=tracker({},false,undefined,options,'','/app/orders')
 pending.page.navigator.doNotTrack='1'
 pending.show()
 assert.equal(pending.sent.length,0)
 const cancelled=tracker({},false,undefined,options,'','/')
 cancelled.page.location.pathname='/account'
 cancelled.page.history.replaceState()
 cancelled.show()
 assert.equal(cancelled.sent.length,0)
 assert(!cancelled.observing())
 const returnVisit=tracker({},false,undefined,options,'','/about')
 for(const path of ['/account','/about']){
   returnVisit.page.location.pathname=path
   returnVisit.page.history.pushState()
 }
 assert.equal(returnVisit.sent.length,2)
 const invalid=tracker({},false,undefined,{...options,waitFor:'['},'','/')
 assert.equal(invalid.sent.length,0)
 assert(!invalid.observing())
 assert.equal(tracker({},false,undefined,options,'','/login').sent.length,1)
 assert.equal(tracker({},false,undefined,options,'','/applet').sent.length,1)
})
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
test('proxy tracking respects existing opt-in, revocation and excluded routes on client-side navigation',()=>{
 const run=cookie=>tracker({},false,'https://news.example/_webstats/tracker.js',
   {consent:'analytics=v1.yes',exclude:'/u,/email-events',source:'off'},cookie)
 for(const denied of ['', 'analytics=v1.no','unrelated=analytics=v1.yes'])assert.equal(run(denied).sent.length,0)
 const {page,sent,dispatch}=run('session=private; analytics=v1.yes')
 assert.equal(sent.length,1)
 assert.equal(sent[0].body.ref,'')
 assert(!/analytics|private|google/.test(JSON.stringify(sent)))
 page.location.pathname='/U/hidden'
 page.history.pushState()
 dispatch('error',{error:{name:'TypeError'}})
 page.location.pathname='/about';page.document.cookie='analytics=v1.no'
 page.history.replaceState()
 dispatch('LCP',{value:10})
 assert.equal(sent.length,1)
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

test('automatic actions require opt-in and trusted interaction without attributes or form values',()=>{
 const {sent,dispatch}=tracker({},false,undefined,{events:'contact_click,form_submit',auto:'contact_click,form_submit',discover:''},'','/products/user-private')
 const target={closest:()=>({protocol:'tel:',href:'tel:secret'})}
 dispatch('click',{isTrusted:false,button:0,target})
 dispatch('click',{isTrusted:true,button:0,target})
 dispatch('submit',{isTrusted:true,target})
 assert.deepEqual(sent.map(x=>x.body.name),[undefined,'contact_click','form_submit'])
 assert.equal(sent[0].body.path,'/products/:id')
 assert.doesNotMatch(JSON.stringify(sent),/user-private|secret/)
})
