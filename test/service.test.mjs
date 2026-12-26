import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {database,snapshot,restore,migrate,integrity,transaction,eraseSite} from '../src/store.mjs'
import {httpService,issueSetup,rateLimits,createUser} from '../src/server.mjs'
import {token,hash,DAY} from '../src/core.mjs'
import {report,live} from '../src/reports.mjs'
import {settings} from '../src/core.mjs'
import {eventFact} from '../src/collect.mjs'
import {checkStats,probe,recordCheck,startChecks,sealDay,connection,setProbe} from '../src/monitor.mjs'
import {cycle,checkSites,ready} from '../src/jobs.mjs'
import {reader} from '../src/reader.mjs'

function temp(t,dispose){
 const dir=mkdtempSync(join(tmpdir(),'service-'))
 t.after(async()=>{
  try{await dispose?.()}finally{rmSync(dir,{recursive:true,force:true})}
 })
 return dir
}
const now=Date.UTC(2026,10,30)
const host='demo.example'
const spec=JSON.parse(readFileSync(new URL('../docs/openapi.json',import.meta.url),'utf8'))
test('trusted embedding is exact, HTTPS only and limited to the HTML shell',async t=>{
 const dir=temp(t,()=>{server.closeAllConnections();server.close();s.close()})
 const s=database(join(dir,'test.sqlite'))
 const origin='https://stats.example',frameOrigin='https://portal.example'
 for(const invalid of ['*','https://*.example','http://portal.example',frameOrigin+'/','https://user@portal.example',frameOrigin+' https://other.example',frameOrigin+"; default-src *"]){
   assert.throws(()=>httpService(s,{origin,frameOrigin:invalid}))
 }
 assert.throws(()=>httpService(s,{origin:'http://127.0.0.1',frameOrigin}))
 const server=httpService(s,{origin,frameOrigin})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const {get}=await import('node:http')
 for(const path of ['/','/ui.js','/api/status','/api/v1/diagnostics']){
   const headers=await new Promise((resolve,reject)=>{
     get({host:'127.0.0.1',port:server.address().port,path,headers:{Host:'stats.example'}},r=>{
       r.resume();resolve(r.headers)
     }).on('error',reject)
   })
   assert(headers['content-security-policy'].endsWith('frame-ancestors '+(path==='/'?frameOrigin:"'none'")))
   assert.equal(headers['x-frame-options'],path==='/'?undefined:'DENY')
 }
})
test('single use setup, cookie flags, scope, CSRF, origin, collection, APIs, exports, revocation and logout',async t=>{
 const dir=temp(t,async()=>{server.closeAllConnections();server.close();await worker.close();s.close()})
 const file=join(dir,'data.sqlite')
 let time=now
 const s=database(file)
 const worker=reader(file,{})
 const origin='http://127.0.0.1:4317'
 const sources=[{host:'other.example',probe:'/health',seconds:60}]
 const server=httpService(s,{origin,now:()=>time,readReport:worker.read,sources})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const http=await import('node:http')
 async function send(path,body,{cookie,bearer,from=origin,headers={},status=200}={}){
   const result=await new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port:server.address().port,path,method:body?'POST':'GET',
     headers:{host:'127.0.0.1:4317','Content-Type':'application/json',...(from?{Origin:from}:{}),...(cookie?{cookie}:{}),...(bearer?{Authorization:'Bearer '+bearer}:{}),...headers}},res=>{
     let text=''
     res.setEncoding('utf8')
     res.on('data',chunk=>text+=chunk)
     res.on('end',()=>resolve({status:res.statusCode,text,headers:res.headers}))
    })
    req.on('error',reject)
    req.end(body?JSON.stringify(body):undefined)
   })
   assert.equal(result.status,status,path+' status '+result.status)
   if(result.headers['content-type']?.startsWith('application/json')&&result.text)result.json=JSON.parse(result.text)
   if(path.startsWith('/api/')&&status<300){
    const operation=spec.paths[path.split('?')[0]]?.[body?'post':'get']
    assert(operation?.responses[status],'Missing API contract for '+path)
    const shape=operation.responses[status].content?.['application/json']?.schema
    if(result.json)for(const key of shape?.required||[])assert(Object.hasOwn(result.json,key),'Missing response field '+key)
   }
   return result
 }
 const owner={login:'test_owner',password:token()}
 const code=issueSetup(s,time)
 assert.equal((await send('/api/status')).json.setup,true)
 await send('/api/v1/sites',null,{status:401})
 await send('/api/setup',{...owner,code:'wrong'},{status:403})
 const setup=await send('/api/setup',{...owner,code})
 const set=setup.headers['set-cookie'][0],cookie=set.split(';')[0]
 assert.match(set,/HttpOnly; SameSite=Strict/)
 await send('/api/setup',{...owner,code},{status:403})
 assert.throws(()=>issueSetup(s))
 await send('/api/v1/sites',{host},{cookie,from:'https://other.example',status:403})
 await send('/api/v1/sites',{host,mode:'both',privacy:'daily'},{cookie})
 await send('/api/v1/sites',{host:'other.example'},{cookie})
 await send('/api/v1/sites',null,{cookie,headers:{host:'bad.example'},status:400})
 await send('/api/login',{...owner,password:token()},{status:401})
 const user={site:1,login:'reader',password:token()}
 const member=(await send('/api/v1/users',user,{cookie})).json.id
 const readerLogin=await send('/api/login',user)
 const restricted=readerLogin.headers['set-cookie'][0].split(';')[0]
 const opts={cookie:restricted}
 await send('/api/v1/diagnostics',null,{status:401})
 await send('/api/v1/diagnostics',null,{...opts,status:403})
 assert.deepEqual((await send('/api/v1/diagnostics',null,{cookie})).json.reports,{n:0,p50:null,p95:null,slow:0})
 assert.equal((await send('/api/v1/sites',null,opts)).json.sites.length,1)
 await send('/api/v1/sites',{host:'third.example'},{...opts,status:403})
 await send('/api/v1/access',null,{...opts,status:403})
 for(const path of ['report','export','live','alerts'])await send('/api/v1/'+path+'?site=2',null,{...opts,status:404})
 await send('/api/v1/configure',{site:1,events:['signup','activate']},{cookie})
 await send('/api/v1/configure',{site:1,events:['bad event']},{cookie,status:400})
 await send('/api/v1/rules',{site:1,fail:3,recover:2},{cookie,status:204})
 await send('/api/v1/rules',{site:1,fail:1},{...opts,status:403})
 const read=(await send('/api/v1/tokens',{scope:'read',days:1,site:1},{cookie})).json
 const ingest=(await send('/api/v1/tokens',{scope:'ingest',days:1,site:1},{cookie})).json
 await send('/api/logout',{},{bearer:read.secret,status:403})
 await send('/api/logout',{},{cookie,bearer:ingest.secret,status:403})
 await send('/api/v1/sites',null,{cookie})
 const write={bearer:ingest.secret,from:null}
 const connect='/api/v1/connection?site=1',monitor='/api/v1/monitor',enable={site:1,enabled:true}
 for(const actor of [opts,write,{bearer:read.secret}]){
   await send(connect,null,{...actor,status:403})
   await send(monitor,enable,{...actor,status:403})
 }
 await send(connect,null,{status:401})
 await send(monitor,enable,{cookie,from:'https://other.example',status:403})
 await send(monitor,{...enable,site:2},{cookie,status:409})
 await send(monitor,{...enable,host:'other.example'},{cookie,status:400})
 await send(monitor,{...enable,path:'//other.example'},{cookie,status:400})
 await send(monitor,{...enable,seconds:29},{cookie,status:400})
 assert.equal((await send(connect,null,{cookie})).json.monitor.state,'off')
 assert.equal((await send('/api/v1/connection?site=2',null,{cookie})).json.monitor.source,'file')
 await send('/api/v1/report',null,{...write,status:403})
 await send('/api/v1/events',{site:1},{bearer:read.secret,status:403})
 for(const id of [1,2]){
   startChecks(s,id,now-600000,60)
   for(let i=0;i<3;i++)recordCheck(s,id,{at:now-600000+i*60000,code:500,ms:120})
 }
 const alerts=(await send('/api/v1/alerts',null,{bearer:read.secret})).json
 assert.deepEqual(alerts.transitions.map(t=>[t.site,t.phase]),[[1,'opened']])
 assert.equal((await send('/api/v1/alerts?after='+alerts.next,null,opts)).json.transitions.length,0)
 assert.equal((await send('/api/v1/alerts',null,{cookie})).json.transitions.length,2)
 const ack={id:alerts.transitions[0].id,site:1}
 await send('/api/v1/ack',ack,{...opts,status:403})
 await send('/api/v1/ack',ack,{cookie,status:204})
 await send('/api/v1/ack',{...ack,reopen:true},{cookie,status:204})
 await send('/api/v1/coverage',{site:1,day:'2026-11-29',source:'browser'},{...write,status:204})
 await send('/api/v1/coverage',{site:2,day:'2026-11-29',source:'browser'},{...write,status:403})
 const day={site:1,day:'2026-11-29',source:'browser'}
 await send('/api/v1/coverage',{...day,reopen:true},{cookie,status:204})
 await send('/api/v1/coverage',day,{...write,status:403})
 await send('/api/v1/coverage',day,{cookie,status:204})
 const window={site:1,start:time+DAY,end:time+2*DAY}
 await send('/api/v1/maintenance',window,{...opts,status:403})
 await send('/api/v1/maintenance',window,{cookie,status:204})
 await send('/api/v1/maintenance',{site:1,cancel:1},{cookie,status:204})
 assert.equal((await send('/readyz')).json.ok,true)
 const event={site:1,id:token(),kind:'event',name:'signup',at:now-1000}
 assert.equal((await send('/api/v1/events',event,write)).json.accepted,1)
 assert.equal((await send('/api/v1/events',event,write)).json.accepted,0)
 await send('/api/v1/events',{...event,site:2},{...write,status:403})
 const deployment={site:1,at:now-86400000,version:'1.2.3'}
 await send('/api/v1/deployments',deployment,{...write,status:204})
 await send('/api/v1/deployments',deployment,{...write,status:204})
 await send('/api/v1/deployments',{...deployment,version:'2.0'},{...write,status:409})
 const client={id:token(),kind:'view',path:'/x?secret=ignore',title:'never save this'}
 await send('/collect/1',client,{status:403})
 const publicOptions={from:'https://'+host,status:204,headers:{'User-Agent':'Mozilla/5.0 Chrome/131.0','Content-Type':'text/plain'}}
 await send('/collect/1',{...client,id:token()},{...publicOptions,headers:{...publicOptions.headers,'Sec-GPC':'1'}})
 const waiting=(await send(connect,null,{cookie})).json
 assert.equal(waiting.browserAt,null,'Server events, opted-out views and uptime checks must not verify a script')
 assert.equal(waiting.logsAt,null)
 await send('/collect/1',client,publicOptions);await send('/collect/1',client,publicOptions)
 assert.equal((await send(connect,null,{cookie})).json.browserAt,time)
 assert.equal((await send('/api/v1/connection?site=2',null,{cookie})).json.browserAt,null)
 assert.equal((await send(monitor,enable,{cookie})).json.monitor.state,'pending')
 assert.equal((await send(monitor,{site:1,enabled:false},{cookie})).json.monitor.state,'off')
 await send(monitor,enable,{cookie})
 const reportUrl='?site=1&from=2026-11-30&to=2026-11-30'
 const stats=await send('/api/v1/report'+reportUrl,null,{bearer:read.secret})
 assert.match(stats.headers['server-timing'],/^report;dur=\d+\.\d{2}$/)
 await send('/api/v1/diagnostics',null,{bearer:read.secret,status:403})
 const health=(await send('/api/v1/diagnostics',null,{cookie})).json
 assert.equal(health.reports.n,1)
 assert.equal(health.ready,true)
 assert.equal(health.failures,0)
 assert(health.reports.p95>=0)
 assert.equal(JSON.stringify(health).includes(host),false)
 assert.equal(stats.json.stats.views,1)
 assert.equal(stats.json.stats.visitors,null)
 assert.equal((await send('/api/v1/sites',null,{cookie})).json.browserAddress,false)
 assert(!stats.text.includes('never save'))
 assert.equal((await send('/api/v1/export'+reportUrl,null,opts)).json.stats.views,1)
 assert.match((await send('/api/v1/export'+reportUrl+'&format=csv',null,opts)).text,/2026-11-30/)
 assert.equal((await send('/api/v1/live?site=all',null,opts)).json.views,1)
 assert.match((await send('/')).headers['content-security-policy'],/frame-ancestors 'none'/)
 assert.match((await send('/tracker.js')).text,/webVitals/)
 const backup=join(dir,'snapshot.sqlite'),copy=join(dir,'recovery.sqlite')
 const proof=await snapshot(file,backup)
 assert(proof.facts>0)
 assert.deepEqual(await restore(backup,copy),proof)
 const recovery=database(copy)
 try{
  assert.equal(recovery.db.prepare('SELECT count(*) n FROM sessions').get().n,0)
  assert.equal(recovery.db.prepare('SELECT count(*) n FROM tokens').get().n,0)
  assert.equal(recovery.meta('uiProbe:1'),undefined)
  let attempted=false
  await checkSites(recovery,[],now,()=>{attempted=true})
  assert.equal(attempted,false,'No automatic outbound traffic after restore')
  assert.equal(connection(recovery,recovery.site(1),[],time).monitor.enabled,false)
  assert.equal(report(recovery,null,{site:1,from:'2026-11-30',to:'2026-11-30'},time).stats.views,1)
 }finally{recovery.close()}
 await send('/api/v1/revoke',{type:'token',id:read.id},{cookie,status:204})
 await send('/api/v1/report',null,{bearer:read.secret,status:401})
 await send('/api/v1/revoke',{type:'user',id:member},{cookie,status:204})
 await send('/api/v1/report',null,{...opts,status:401})
 await send('/api/logout',{},{cookie,status:204})
 for(let i=0;i<7;i++)await send('/api/setup',{...owner,code},{status:403})
 await send('/api/setup',{...owner,code},{status:429})
 await send('/api/v1/sites',null,{cookie,status:401})
 time+=2*DAY
 await send('/api/v1/events',event,{...write,status:401})
})
test('dashboard checks survive restart, reserve slots, preserve gaps and stop on pause or erase',async t=>{
 let s
 const dir=temp(t,()=>s.close()),file=join(dir,'checks.sqlite')
 s=database(file)
 const site=s.add({host,mode:'both'})
 const cfg={sources:[]},minute=60000
 const status=at=>connection(s,site,[],at).monitor
 let calls=0
 const run=(at,result)=>checkSites(s,[],at,async(domain,path)=>{
   calls++
   assert.equal(domain,host)
   assert.equal(path,'/health')
   if(!result)throw Error('No DNS result')
   return {code:result,ms:140}
 })
 await run(now,200)
 assert.equal(calls,0)
 for(const path of ['http://other.example/','/ok?q=1','//bad','/../private',null]){
   assert.throws(()=>setProbe(s,site.id,[],{enabled:true,path},now))
 }
 setProbe(s,site.id,[],{enabled:true,path:'/health',seconds:60},now)
 assert.equal(ready(s,cfg,now),false)
 assert.equal(status(now).state,'pending')
 await run(now,200)
 assert.equal(status(now).state,'up')
 assert.equal(ready(s,cfg,now),true)
 assert.equal(status(now+2*minute).state,'stale')
 s.close()
 s=database(file)
 await run(now+1,500)
 assert.equal(calls,1)
 await run(now+minute,503)
 assert.equal(status(now+minute).state,'down')
 assert.equal(ready(s,cfg,now+minute),true)
 await run(now+2*minute)
 await run(now+2*minute+5000,200)
 assert.equal(calls,3)
 assert.equal(status(now+2*minute).state,'unavailable')
 assert.equal(ready(s,cfg,now+2*minute),false)
 const pause=async()=>{
   setProbe(s,site.id,[],{enabled:false},now+3*minute)
   return {code:200,ms:1}
 }
 await checkSites(s,[],now+3*minute,pause)
 assert.equal(status(now+3*minute).state,'off')
 assert.equal(ready(s,cfg,now+3*minute),true)
 await run(now+4*minute,200)
 assert.equal(calls,3)
 assert.throws(()=>setProbe(s,site.id,[],{enabled:true,path:'/other'},now+5*minute),/original/)
 setProbe(s,site.id,[],{enabled:true},now+5*minute)
 assert.equal(status(now+5*minute).state,'pending')
 await run(now+5*minute,200)
 const stats=checkStats(s,[site.id],now,now+6*minute)
 assert.equal(stats.checks,3)
 assert.equal(stats.uptime,null)
 assert.equal(s.db.prepare('SELECT count(*) n FROM coverage').get().n,0)
 eraseSite(s,site.id,host)
 assert.equal(s.meta('uiProbe:1'),undefined)
 assert.equal(s.meta('probeSlot:1'),undefined)
 await run(now+6*minute,200)
 assert.equal(calls,4)
})
test('setup reports each source independently and demo never schedules a check',async t=>{
 const dir=temp(t,()=>{demo.close();normal.close()})
 const demo=database(join(dir,'demo.sqlite'),{demo:true})
 const normal=database(join(dir,'real.sqlite'))
 const sample=demo.add({host,mode:'browser'})
 assert.throws(()=>setProbe(demo,sample.id,[],{enabled:true},now),/Demo is isolated/)
 let probes=0
 await checkSites(demo,[{host,probe:'/'}],now,async()=>{probes++})
 assert.equal(probes,0)
 const site=normal.add({host,mode:'both'})
 const status=()=>connection(normal,site,[],now)
 normal.write({site:site.id,kind:'request',at:now-1,dedupe:'request'})
 normal.write({site:site.id,kind:'document',at:now-2,dedupe:'document'})
 normal.write({site:site.id,kind:'view',at:now-360000,dedupe:'old'})
 normal.write({site:site.id,kind:'error',at:now,dedupe:'error'})
 assert.equal(status().logsAt,now-1)
 assert.equal(status().browserAt,now-360000)
 assert.equal(status().monitor.state,'off')
 setProbe(normal,site.id,[],{enabled:true},now)
 const file=[{host,probe:'/health'}],destinations=[]
 await checkSites(normal,file,now,async(domain,path)=>{
   destinations.push([domain,path])
   return {code:200,ms:24}
 })
 assert.deepEqual(destinations,[[host,'/health']])
 assert.equal(connection(normal,site,file,now).monitor.source,'file')
 assert.throws(()=>setProbe(normal,site.id,file,{enabled:false},now),/collector file/)
 assert.equal(status().browserAt,now-360000)
})
test('an isolated runner only gets operator-selected targets, and missing samples fail readiness',async t=>{
 const dir=temp(t,()=>s.close()),s=database(join(dir,'external.sqlite'))
 const a=s.add({host:'private.example'}),b=s.add({host:'public.example'})
 const sources=[{host:a.host,probe:'/health',seconds:60,externalProbe:true}]
 assert.throws(()=>transaction(s.db,()=>{
   setProbe(s,b.id,sources,{site:b.id,enabled:true,path:'/',seconds:60},now)
   setProbe(s,a.id,sources,{site:a.id,enabled:true,path:'/',seconds:60},now)
 }),/managed/)
 assert.equal(s.meta('uiProbe:'+b.id),undefined)
 assert.equal(s.db.prepare('SELECT count(*) n FROM monitors').get().n,0)
 transaction(s.db,()=>setProbe(s,b.id,sources,{site:b.id,enabled:true,path:'/',seconds:60},now))
 assert.throws(()=>setProbe(s,a.id,sources,{site:a.id,enabled:true,path:'/other'},now))
 const called=[]
 const transport=async(h,p)=>{called.push([h,p]);return {code:200,ms:17}}
 await checkSites(s,sources,now,transport)
 assert.deepEqual(called,[[b.host,'/']])
 assert.equal(ready(s,{sources},now),false)
 await checkSites(s,sources,now,transport,{external:true})
 await checkSites(s,sources,now+2,transport,{external:true})
 assert.deepEqual(called,[[b.host,'/'],[a.host,'/health']])
 assert.equal(ready(s,{sources},now),true)
 await checkSites(s,sources,now+120000,transport)
 assert.equal(ready(s,{sources},now+120000),false)
 await assert.rejects(checkSites(s,sources,now,undefined,{external:true}))
})
test('audience reports and live counts never add browser pageviews to document requests',t=>{
 const dir=temp(t,()=>s.close()),s=database(join(dir,'split.sqlite'))
 const a=s.add({host:'both.example',mode:'both'}),b=s.add({host:'logs.example'})
 const at=now-1000
 for(const [site,kind,dedupe]of [[a.id,'view','a'],[a.id,'document','b'],[b.id,'document','c']])
   s.write({site,kind,dedupe,at,class:'likely',src:'Direct',country:'DE',device:'Phone',browser:'Firefox',path:'/'})
 for(const [audience,n]of [['browser',1],['logs',2]]){
   const r=report(s,null,{audience},now)
   assert.equal(r.stats.views,n)
   assert.equal(r.sites.length,n)
   assert.equal(live(s,null,'all',now,audience).views,n)
   assert.equal(r.measurement.audience,audience)
 }
 assert.throws(()=>report(s,b.id,{audience:'browser'},now))
 assert.throws(()=>report(s,null,{audience:'invalid'},now))
 assert.equal(s.site(a.id).mode,'both')
})
test('rate windows expire when quiet and a full collection budget cannot lock out users',()=>{
 let time=now
 const {allow,sweep}=rateLimits(()=>time,1)
 allow('collect','example',1,60000)
 assert.throws(()=>allow('collect','another',1,60000),e=>e.status===429)
 allow('auth','example',1,300000)
 time+=60001
 assert.equal(sweep(),1)
 allow('collect','another',1,60000)
 assert.throws(()=>allow('auth','example',1,300000),e=>e.status===429)
 time+=300000
 assert.equal(sweep(),2)
 assert.equal(sweep(),0)
})
test('browser grouping needs a confirmed proxy address, count totals do not',async t=>{
 for(const proxy of [false,true]){
  const db=database(':memory:')
  db.add({host,mode:'browser',privacy:'daily'})
  const srv=httpService(db,{origin:'http://127.0.0.1:4317',now:()=>now-1,proxy})
  srv.listen(0,'127.0.0.1');await once(srv,'listening')
  try{
   for(const ip of ['192.0.2.13','192.0.2.14']){
    const result=await new Promise((resolve,reject)=>{
     import('node:http').then(({request})=>{
      const req=request({host:'127.0.0.1',port:srv.address().port,path:'/collect/1',method:'POST',headers:{
       Host:'127.0.0.1:4317','Content-type':'text/plain',Origin:'https://'+host,'User-Agent':'Mozilla/5.0 Chrome/135','X-Real-IP':ip
      }},res=>{res.resume();res.on('end',()=>resolve(res.statusCode))})
      req.on('error',reject)
      req.end(JSON.stringify({kind:'view',id:token(),path:'/'}))
     }).catch(reject)
    })
    assert.equal(result,204)
   }
   const r=report(db,null,{from:'2026-11-29',to:'2026-11-29'},now)
   assert.equal(r.stats.views,2)
   assert.equal(r.stats.visitors,proxy?2:null)
   assert.equal(r.stats.visits,proxy?2:null)
  }finally{srv.closeAllConnections();await new Promise(resolve=>srv.close(resolve));db.close()}
 }
})
test('check gaps interrupt sequences, recovered incidents persist and incomplete schedules suppress uptime',async t=>{
 const dir=temp(t),file=join(dir,'monitor.sqlite')
 let s=database(file)
 s.add({host})
 const start=now-DAY
 startChecks(s,1,start,60)
 const check=(i,code,ms=100)=>recordCheck(s,1,{at:start+i*60000,code,ms})
 check(0,500);check(1,500);check(3,500)
 assert.equal(s.db.prepare('SELECT count(*) n FROM incidents').get().n,0)
 check(4,503);check(5,0);check(6,503)
 assert.equal(check(6,200),false)
 const incident=()=>s.db.prepare('SELECT * FROM incidents WHERE kind=?').get('Unavailable')
 assert.equal(incident().opened,start+300000)
 check(7,200);check(9,200)
 assert.equal(incident().recovered,null)
 check(10,200)
 for(let i=11;i<=15;i++)check(i,200,501)
 assert.equal(s.db.prepare("SELECT count(*) n FROM incidents WHERE kind='Slow responses'").get().n,1)
 const a=checkStats(s,[1],start,start+16*60000)
 assert.equal(a.uptime,null);assert.equal(a.p95,501)
 const b=checkStats(s,[1],start+9*60000,start+16*60000)
 assert.equal(b.uptime,100)
 s.close();s=database(file)
 assert.equal(incident().recovered,start+600000)
 assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,3)
 const fake=async()=>({code:200,ms:85})
 await cycle(s,{sources:[{host,probe:'/health'}]},dir,now,fake)
 assert.equal(s.meta('probe:1'),'ok')
 await assert.rejects(()=>probe(host,'/',async()=>({address:'127.0.0.1'})),/publicly routable/)
 s.close()
})
test('deployment windows respect the exact time, source gaps, browser class and overlapping releases',t=>{
 const s=database(':memory:');t.after(()=>s.close())
 s.add({host,mode:'both'})
 const at=now-2*DAY+12*3600000
 const insert=s.db.prepare('INSERT INTO deployments VALUES(?,?,?)')
 insert.run(1,at,'3.0.0')
 const query={site:1,from:'2026-11-25',to:'2026-11-29'}
 const inspect=()=>report(s,null,query,now).monitoring
 const record=(i,kind,status,cls='likely')=>s.write({site:1,kind,status,class:cls,at:at+i,dedupe:hash(i+':'+kind)})
 record(-1,'document',200)
 record(0,'request',503)
 record(1,'view');record(2,'error');record(3,'error',null,'suspected')
 for(const day of ['2026-11-27','2026-11-28','2026-11-29'])sealDay(s,1,day,'logs',now)
 assert.equal(inspect().comparison.after.exceptions,null)
 for(const day of ['2026-11-27','2026-11-28','2026-11-29'])sealDay(s,1,day,'browser',now)
 const m=inspect()
 assert.equal(m.comparison.before.requests,1)
 assert.equal(m.comparison.before.serverErrorPercent,0)
 assert.equal(m.comparison.after.serverErrorPercent,100)
 assert.equal(m.comparison.after.exceptions,1)
 assert.equal(m.comparison.after.views,1)
 assert.equal(m.comparison.before.p95,null)
 assert.equal(m.comparison.after.uptime,null)
 insert.run(1,at+100,'3.0.1')
 assert.equal(inspect().comparison,null)
})
test('daily alerts need volume and comparable evidence',t=>{
 const s=database(':memory:');t.after(()=>s.close())
 s.add({host})
 for(let i=4;i>=0;i--){
   const at=now-DAY*(1+i*7)
   for(let j=0;j<(i?120:340);j++)s.write({at,site:1,kind:'request',class:'unknown',dedupe:hash(i+':'+j),status:!i&&j<10?503:200})
   const day=s.cal.day(at)
   sealDay(s,1,day,'logs',now);sealDay(s,1,day,'logs',now)
 }
 assert.equal(report(s,null,{},now).monitoring.alerts.length,2)
})
test('operator erasure requires an exact site match and cascades without removing other sites',t=>{
 const s=database(':memory:');t.after(()=>s.close())
 for(const name of [host,'other.example']){
   const {id}=s.add({host:name})
   s.db.prepare("INSERT INTO tokens(digest,site,scope,expires) VALUES(?,?,'read',?)").run(hash(name),id,now+DAY)
   s.db.prepare('INSERT INTO users(login,salt,password,site) VALUES(?,?,?,?)').run(name,token(),hash(token()),id)
   s.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(name),id,now+DAY)
   s.write({site:id,kind:'request',at:now-1,dedupe:hash(name)})
   s.set('logs:'+id,'internal')
   startChecks(s,id,now)
   recordCheck(s,id,{at:now,code:200,ms:100})
 }
 assert.throws(()=>eraseSite(s,1,'other.example'))
 assert.equal(s.sites().length,2)
 eraseSite(s,1,host)
 for(const table of ['tokens','sessions','users','facts','sites','monitors','checks']){
   assert.equal(s.db.prepare('SELECT count(*) n FROM '+table).get().n,1)
 }
 assert.equal(s.meta('logs:1'),undefined)
 assert.equal(s.site(2).host,'other.example')
 assert.equal(s.add({host}).id,3)
})
test('revoking the owner during password derivation aborts the reader grant',async t=>{
 const s=database(':memory:');t.after(()=>s.close())
 s.add({host})
 const owner=await createUser(s,'local_owner',token(),null,{code:issueSetup(s,now)},null,()=>now)
 const digest=hash(token())
 s.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest,owner,now+DAY)
 const pending=createUser(s,'pending_reader',token(),1,null,digest,()=>now)
 s.db.prepare('DELETE FROM sessions WHERE digest=?').run(digest)
 await assert.rejects(pending,e=>e.status===401)
 assert.equal(s.db.prepare('SELECT count(*) n FROM users WHERE site IS NOT NULL').get().n,0)
})
test('v4 browser history preserves views, excludes unproven identities and confines gaps to affected days',async t=>{
 const dir=temp(t),file=join(dir,'v4.sqlite'),restored=join(dir,'restored.sqlite')
 const old=new DatabaseSync(file)
 migrate(old,4)
 const cfg=settings({mode:'browser',privacy:'daily'})
 old.prepare('INSERT INTO sites VALUES(1,?,?,?)').run(host,JSON.stringify(cfg),now-4*DAY)
 old.prepare('INSERT INTO definitions VALUES(1,1,?,?,?)').run(now-4*DAY,cfg.goal,JSON.stringify(cfg.funnel))
 old.prepare("INSERT INTO facts(site,at,kind,class,visitor,dedupe) VALUES(1,?,'view','likely','legacy','legacy')").run(now-2*DAY)
 old.close()
 await restore(file,restored)
 for(const path of [file,restored]){
  const s=database(path,{upgrade:true})
  try{
   assert.equal(integrity(path).version,5)
   assert.equal(live(s,null,1,now-2*DAY+10).estimated,null)
   for(const offset of [1,3])s.write(eventFact(s,s.site(1),{kind:'view',id:token(),path:'/'},
     {ip:'192.0.2.5',ua:'Mozilla/5.0 Chrome/134'},now-offset*DAY))
   const r=report(s,null,{from:'2026-11-27',to:'2026-11-29'},now)
   assert.equal(r.stats.views,3)
   assert.equal(r.stats.visitors,null)
   assert.deepEqual(r.timeline.map(d=>d.visitors),[1,null,1])
   assert.deepEqual(r.identityGaps,[{site:1,day:'2026-11-28'}])
   assert.equal(live(s,null,1,now-DAY+10).estimated,1)
  }finally{s.close()}
 }
})
test('upgrade through schema revisions, rollback transaction, snapshot and isolated recovery',async t=>{
 const dir=temp(t),file=join(dir,'old.sqlite')
 const db=new DatabaseSync(file)
 migrate(db,1)
 db.prepare('INSERT INTO sites VALUES(1,?,?,?)').run(host,'{}',now)
 migrate(db,2)
 db.close()
 assert.throws(()=>database(file),/upgrade/)
 const s=database(file,{upgrade:true})
 assert.equal(s.site(1).host,host)
 assert.throws(()=>transaction(s.db,()=>{s.add({host:'temp.example'});throw Error('interrupt')}))
 assert.equal(s.sites().length,1)
 const backup=join(dir,'copy.sqlite'),copy=join(dir,'restore.sqlite')
 assert.equal((await snapshot(file,backup)).sites,1)
 await restore(backup,copy)
 assert.equal(integrity(copy).sites,1)
 await assert.rejects(()=>restore(backup,copy))
 assert.throws(()=>database(file,{demo:true}),/different databases/)
 s.close()
 const foreign=join(dir,'foreign.sqlite')
 writeFileSync(foreign,'not a database')
 await assert.rejects(()=>restore(foreign,join(dir,'bad.sqlite')))
 assert.equal(existsSync(join(dir,'bad.sqlite')),false)
 const newer=new DatabaseSync(copy);newer.exec('PRAGMA user_version=999');newer.close()
 assert.throws(()=>database(copy),/newer/)
})
