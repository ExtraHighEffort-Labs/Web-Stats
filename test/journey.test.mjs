import test from 'node:test'
import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {readFileSync,mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {runInNewContext} from 'node:vm'
import {readConfiguration,publicConfig} from '../src/releases.mjs'

const file=fileURLToPath(new URL('../distribution.example.json',import.meta.url))
const cfg={...publicConfig(readConfiguration(file)),delivery:true,estimates:true,campaigns:['launch']}
const code=readFileSync(new URL('../web/journey.js',import.meta.url),'utf8')
function page(p,{storage=new Map(),navigator={},search='',referrer='',status=204,estimates=true,delivery=true}={}){
 const sent=[],handlers={},destinations=[]
 let copy
 const context={navigator,location:{hostname:cfg.host,protocol:'https:',pathname:p?.path||'/',search,assign:url=>destinations.push(url)},
  document:{referrer,addEventListener:(key,handler)=>{handlers[key]=handler},documentElement:{}},
  sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
  crypto:webcrypto,URL,URLSearchParams,MutationObserver:class{constructor(fn){copy=fn}observe(){}},
  config:{...cfg,estimates,delivery},setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),
  fetch:async(url,init)=>{sent.push({url,...init,body:JSON.parse(init.body)});return {status}}}
 runInNewContext(code+'\ntrackDistribution(config)',context)
 const demo=()=>handlers.change({isTrusted:true,target:{closest:()=>true}})
 const click=(href,modifier=false)=>{
  let prevented=false
  const link={href,matches:()=>true,hasAttribute:()=>false}
  handlers.click({target:{closest:s=>s==='a[href]'?link:null},isTrusted:true,button:0,ctrlKey:modifier,preventDefault:()=>{prevented=true}})
  return prevented
 }
 return {sent,copy,click,demo,destinations,storage}
}
test('all six marketing pages, demo once, confirmed copy, approved campaigns and session privacy',async()=>{
 const storage=new Map(),home=page(null,{storage,search:'?utm_source=x&utm_campaign=launch&utm_medium=paid&email=private@example.org'})
 const first=home.sent[0].body
 assert.deepEqual([first.product,first.source,first.medium,first.campaign],['landing','x','paid','launch'])
 for(const p of cfg.products){
  const {sent,copy,demo,click,destinations}=page(p,{storage,search:'?utm_campaign=sensitive&utm_content=private',
   referrer:'https://news.ycombinator.com/item?id=hidden'})
  demo();demo()
  copy([{target:{matches:()=>false}}])
  copy([{target:{matches:()=>true}}])
  const tag=p.tag||'v1.2.3',name=p.assets[0].file.replace('{version}',tag.slice(1))
  const url='https://github.com/'+p.repo+'/releases/download/'+tag+'/'+name
  assert.equal(click(url+'.sig'),false)
  assert.equal(click(url),true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(sent.map(x=>x.body.action),['view','demo','copy','click'])
  assert.equal(sent[0].body.source,'hackernews')
  assert(sent.every(e=>e.body.journey===first.journey&&e.body.product===p.id&&e.credentials==='omit'&&e.referrerPolicy==='no-referrer'&&e.keepalive))
  assert(!/hidden|sensitive|email=|private|prompt/i.test(JSON.stringify(sent)))
  assert.equal(destinations[0],cfg.origin+'/files/'+p.id+'/'+tag+'/'+name+'?t='+sent.at(-1).body.ticket)
  assert(!destinations[0].includes(first.journey))
 }
 assert.equal(storage.size,1)
 storage.set('web-stats:journey',JSON.stringify({until:1,id:first.journey}))
 assert.notEqual(page(cfg.products[0],{storage}).sent[0].body.journey,first.journey)
})
test('GPC, DNT, direct links, offline fallback, counts-only file ticket and modifiers',async()=>{
 const p=cfg.products[1],url='https://github.com/'+p.repo+'/releases/download/v1.2.3/myBurnRate_1.2.3_x64-setup.exe'
 for(const navigator of [{globalPrivacyControl:true},{doNotTrack:'1'}]){
  const a=page(p,{navigator});assert.equal(a.sent.length,0);assert.equal(a.storage.size,0)
 }
 const a=page(p,{status:503}),b=page(p,{estimates:false})
 assert.equal(page(p,{delivery:false}).click(url),false)
 assert.equal(a.click(url,true),false)
 assert.equal(a.click(url),true)
 b.click(url);b.click(url)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(a.destinations[0],url)
 assert.equal(b.destinations[0],b.destinations[1]);assert.equal(b.storage.size,0)
 assert(b.sent.every(x=>!x.body.journey))
})
test('Pages staging preserves each original link and each existing CSP source in a fresh directory',t=>{
 const root=mkdtempSync(join(tmpdir(),'ws-pages-')),dest=join(root,'overlay')
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const paths=['','effortkit/','costwire/demo/',...cfg.products.map(p=>p.path.slice(1))]
 for(const folder of paths){
  mkdirSync(join(root,folder),{recursive:true})
  const product=cfg.products.find(p=>p.path==='/'+folder)
  const tag=product?.tag?'https://github.com/'+product.repo+'/releases/tag/'+product.tag:'https://github.com/'
  writeFileSync(join(root,folder,'index.html'),'<head><meta http-equiv="Content-Security-Policy" content="connect-src https://api.github.com; script-src \'self\'"></head><main><a href="'+tag+'">Get</a></main>')
 }
 const script=fileURLToPath(new URL('../scripts/pages.mjs',import.meta.url))
 execFileSync(process.execPath,[script,file,root,dest,'--estimates','--delivery'])
 for(const path of paths){
  const read=d=>readFileSync(join(d,path,'index.html'),'utf8')
  assert(!read(root).includes('web-stats-journey'))
  assert(read(dest).includes('connect-src https://api.github.com '+cfg.origin))
  assert(read(dest).includes(read(root).match(/<a href=.*?<\/a>/)[0]))
 }
 assert(!readFileSync(join(dest,'web-stats-journey.js'),'utf8').includes('PUBLIC KEY'))
})
