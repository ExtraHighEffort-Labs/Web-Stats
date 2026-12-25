import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {execFileSync,spawnSync} from 'node:child_process'
import {createHmac} from 'node:crypto'
import {createServer,request} from 'node:https'
import {mkdtempSync,readFileSync,readdirSync,writeFileSync,appendFileSync,rmSync} from 'node:fs'
import {database,transaction,snapshot,restore,integrity} from '../src/store.mjs'
import {cycle,ready} from '../src/jobs.mjs'
import {report,csv,listSites} from '../src/reports.mjs'
import {importCost,costsFor} from '../src/costs.mjs'
import {classify,eventFact,vendorRanges} from '../src/collect.mjs'
import {DAY,token} from '../src/core.mjs'
import {startChecks,recordCheck,scheduleMaintenance,checkStats,probe} from '../src/monitor.mjs'
import {activateWebhook,deliver,webhookConfig,postNotification} from '../src/notifications.mjs'

const host='shop.example',now=Date.UTC(2026,10,30),day='2026-11-29',query={from:day,to:day}
const minute=60000
function fixture(t,config={}){
 const dir=mkdtempSync(join(tmpdir(),'rc-'))
 const file=join(dir,'db.sqlite')
 const s=database(file)
 s.add({host,mode:'both',privacy:'daily',campaigns:['winter'],...config},now-4*DAY)
 t.after(()=>{s.close();rmSync(dir,{recursive:true,force:true,maxRetries:4})})
 return {s,dir,file}
}
test('campaign allowlist, dated definitions and reproducible filtered exports',t=>{
 const {s}=fixture(t)
 function emit(offset,data){
  s.write(eventFact(s,s.site(1),{kind:'view',path:'/',id:token(),...data},
   {ip:'192.0.2.1',ua:'Mozilla/5.0 Chrome/135'},now-DAY+offset))
 }
 emit(1,{campaign:'winter'})
 emit(2,{kind:'event',name:'activate'})
 emit(1900000,{campaign:'forbidden-campaign'})
 const a=report(s,null,query,now)
 assert.deepEqual(a.groups.campaign.map(x=>x.label).sort(),['Untagged','winter'])
 assert.equal(a.stats.goals,1)
 s.configure(1,{goal:'signup',funnel:['signup']},now)
 s.configure(1,{routes:['/']},now+1)
 assert.equal(s.site(1).definitions.length,2)
 assert.equal(report(s,null,query,now).stats.goals,1)
 const r=report(s,null,{...query,definition:'2',campaign:'winter'},now)
 assert.equal(r.stats.views,1)
 assert.equal(r.stats.goals,0)
 assert.equal(r.measurement.definitions[0].goal,'signup')
 assert.match(csv(r),/"filter","campaign","winter"/)
 assert.match(csv(r),/"definition","1","2","signup"/)
 assert.throws(()=>report(s,null,{...query,definition:'9'},now),/version/)
 assert(!JSON.stringify(a).includes('forbidden-campaign'))
 assert.throws(()=>s.configure(1,{campaigns:['user@example.com']}))
})
test('a closed log requires independent totals, later records invalidate the attestation',async t=>{
 const {s,dir}=fixture(t,{mode:'logs'})
 const log='demo.log',file=join(dir,log)
 const cfg={sources:[{host,log,dailyCounts:true}]}
 const line='192.0.2.14 - - [29/Nov/2026:13:09:40 +0000] "GET /?utm_campaign=winter&user=redact HTTP/1.1" 200 87 "-" "Mozilla/5.0 Chrome/131"'+ '\n'
 const count=n=>writeFileSync(file+'.coverage.json',JSON.stringify({complete:true,days:[{day,requests:n}]}))
 const check=async()=>{await cycle(s,cfg,dir,now);return report(s,null,query,now)}
 writeFileSync(file,line)
 assert.equal((await check()).complete,false)
 count(2)
 assert.equal((await check()).complete,false)
 assert.equal(listSites(s,null)[0].collector.state,'count check failed')
 count(1)
 const r=await check()
 assert.equal(r.complete,true)
 assert.equal(ready(s,cfg,now),true)
 assert.equal(ready(s,cfg,now+91000),false)
 assert.equal(r.groups.campaign[0].label,'winter')
 appendFileSync(file,line)
 assert.equal((await check()).complete,false)
 count(2)
 assert.equal((await check()).complete,true)
 count(3)
 assert.equal((await check()).complete,false)
 s.db.prepare("INSERT OR REPLACE INTO coverage VALUES(?,?,'logs',0)").run(1,day)
 count(2)
 assert.equal((await check()).complete,false)
 appendFileSync(file,line+'bad\n')
 count(3)
 assert.equal((await check()).complete,false)
})
test('every contradicted day loses confirmation in the same cycle and remains unconfirmed',async t=>{
 const {s,dir}=fixture(t,{mode:'logs'})
 const log='traffic.log',file=join(dir,log)
 const cfg={sources:[{host,log,dailyCounts:true}]}
 const dates=['2026-11-27','2026-11-28','2026-11-29']
 writeFileSync(file,'')
 const counts=(rows)=>writeFileSync(file+'.coverage.json',JSON.stringify({complete:true,days:rows}))
 counts(dates.map(day=>({day,requests:0})))
 await cycle(s,cfg,dir,now)
 assert.equal(report(s,null,query,now).measurement.comparable,true)
 counts(dates.map((day,i)=>({day,requests:i===0?0:92})))
 for(let i=0;i<2;i++){
   await cycle(s,cfg,dir,now+i*1000)
   const r=report(s,null,query,now)
   assert.equal(r.complete,false)
   assert.equal(r.previous,null)
   assert.equal(r.stats.views,null)
   assert.equal(listSites(s,null)[0].collector.mismatches,2)
   assert.equal(s.db.prepare('SELECT count(*) n FROM coverage WHERE complete=1').get().n,1)
 }
 counts(dates.map(day=>({day,requests:0})))
 await cycle(s,cfg,dir,now)
 assert.equal(report(s,null,query,now).measurement.comparable,true)
 counts([null,{day:dates[1],requests:-1},{day:dates[2],requests:20}])
 await cycle(s,cfg,dir,now)
 assert.equal(listSites(s,null)[0].collector.mismatches,3)
 assert.equal(report(s,null,query,now).complete,false)
})
test('readable count contradictions invalidate a missing log set and a failed rotation without confirming new days',async t=>{
 const {s,dir}=fixture(t,{mode:'logs'})
 const file=join(dir,'missing.log')
 const cfg={sources:[{host,log:'missing.log',dailyCounts:true}]}
 writeFileSync(file+'.coverage.json',JSON.stringify({complete:true,days:[{day,requests:3},{day:'2026-11-28',requests:0}]}))
 for(const broken of [false,true]){
  s.db.prepare("INSERT OR REPLACE INTO coverage VALUES(1,?,'logs',1)").run(day)
  if(broken)writeFileSync(file+'.1.gz','not a valid rotation')
  await cycle(s,cfg,dir,now)
  assert.equal(s.db.prepare('SELECT count(*) n FROM coverage').get().n,0)
  const info=listSites(s,null)[0].collector
  assert.equal(info.state,'unavailable')
  assert.equal(info.mismatches,1)
 }
})
test('the documented inclusive 16 KiB count-file boundary applies to both confirmation and withdrawal',async t=>{
 const {s,dir}=fixture(t,{mode:'logs'})
 const log='bounded.log',file=join(dir,log)
 const cfg={sources:[{host,log,dailyCounts:true}]}
 writeFileSync(file,'')
 async function submit(size,requests){
   const payload=JSON.stringify({complete:true,days:[{day,requests}]}).padEnd(size,' ')
   assert.equal(Buffer.byteLength(payload),size)
   writeFileSync(file+'.coverage.json',payload)
   await cycle(s,cfg,dir,now)
   return report(s,null,query,now).complete
 }
 assert.equal(await submit(16385,0),false)
 assert.equal(ready(s,cfg,now),false)
 assert.equal(await submit(16383,0),true)
 assert.equal(await submit(16384,3),false)
 assert.equal(listSites(s,null)[0].collector.mismatches,1)
 assert.equal(await submit(16384,0),true)
})
test('counts-only filters use the actual event, error and vital without creating a visit',t=>{
 const {s}=fixture(t,{privacy:'counts',mode:'browser'})
 const client={ua:'Mozilla/5.0 Chrome/135',ip:'192.0.2.3'}
 for(const [path,ms] of [['/docs',900],['/',1800]]){
  for(const data of [{kind:'view'},{kind:'event',name:'signup'},{kind:'error',name:'TypeError'},{kind:'vital',name:'LCP',value:ms}]){
   s.write(eventFact(s,s.site(1),{id:token(),path,campaign:'winter',...data},client,now-DAY+ms))
  }
 }
 const r=report(s,null,{...query,path:'/docs',campaign:'winter'},now)
 assert.equal(r.stats.views,1)
 assert.equal(r.stats.visits,null)
 assert.equal(r.stats.goals,null)
 assert.equal(r.stats.errors,1)
 assert.deepEqual(r.events,[['signup',1]])
 assert.deepEqual(r.measures.LCP,{n:1,value:900})
 assert.deepEqual(r.exceptions,[['TypeError · /docs',1]])
 assert(!csv(r).includes('1800'))
 assert(csv(r).includes('"events","signup","1"'))
 assert(csv(r).includes('"exceptions","TypeError · /docs","1"'))
 assert(csv(r).includes('"LCP","samples","1","percentile","900"'))
 const empty=report(s,null,{...query,path:'/about'},now)
 assert.deepEqual(empty.events,[])
 assert.equal(empty.stats.errors,0)
 assert.equal(empty.measures.LCP.value,null)
})
test('divergent post-restore deliveries use a fresh identity while retries retain theirs',async t=>{
 const {dir,s,file}=fixture(t)
 const cfg={host:'alerts.example',path:'/notify',key:token()}
 activateWebhook(s,cfg)
 const snap=join(dir,'before.sqlite'),copy=join(dir,'branch.sqlite')
 await snapshot(file,snap)
 async function emit(db){
   activateWebhook(db,cfg)
   startChecks(db,1,now)
   for(let i=0;i<3;i++)recordCheck(db,1,{at:now+i*minute,code:502,ms:15})
   const ids=[]
   const post=async(c,body)=>{ids.push(JSON.parse(body).id);return ids.length>1}
   await deliver(db,cfg,now+3*minute,post)
   await deliver(db,cfg,now+4*minute,post)
   assert.equal(ids.length,2)
   assert.equal(ids[0],ids[1])
   return ids[0]
 }
 const first=await emit(s)
 await restore(snap,copy)
 const restored=database(copy)
 try{assert.notEqual(await emit(restored),first)}
 finally{restored.close()}
})
test('unknown billing coverage, mixed currency, partial tables and credits stay explicit',t=>{
 const {s}=fixture(t)
 s.add({host:'second.example',privacy:'daily'})
 const bill=(project,unit,net)=>({project,confirm:true,report:{report:'projects',code:'fixture-code',
  period:{from:day,to:day,through:day,running:false},options:{basis:'net'},notes:[],
  tables:[{id:'projects',count:1,rows:[{unit,net,project}]}]}})
 const incomplete=bill('a','USD','1.121')
 incomplete.report.tables[0].count=2
 assert.throws(()=>importCost(s,1,incomplete,now),/truncation/)
 incomplete.report.tables[0].count=1
 incomplete.report.period.through='2026-11-27'
 assert.throws(()=>importCost(s,1,incomplete,now))
 importCost(s,1,bill('a','USD','-0.010000001'),now)
 importCost(s,2,bill('b','GBP','2'),now)
 assert.equal(costsFor(s,s.sites(),day,day,1).amount,null)
 assert.equal(costsFor(s,[s.site(1)],day,day,2).perVisitorDay,'-0.005000001')
 assert.equal(costsFor(s,[s.site(1)],'2026-11-25',day,2).amount,null)
})
test('labeled synthetic agents include ambiguous and deliberately misleading signatures',()=>{
 const trusted=vendorRanges([{vendor:'Googlebot',cidr:'192.0.2.0/24',expires:'2090-01-01'}])
 const rows=[
  ['human','Mozilla/5.0 Chrome/130','likely'],['human','Mozilla/5.0 Safari/17','likely'],
  ['human','Mozilla/5.0 Firefox/124','likely'],['human','Screen reader','unknown'],
  ['human','Mozilla/5.0 HeadlessChrome/133','suspected'],
  ['bot','Googlebot/2.1','verified'],['bot','GPTBot/1','declared'],['bot','bingbot/2','declared'],
  ['bot','Mozilla/5.0 Chrome/130','likely'],['bot','python-requests/2','suspected'],
  ['bot','Web-Stats-Probe/1','monitor'],['bot','Custom fetcher','unknown']
 ]
 const counts={human:[0,0,0],bot:[0,0,0]}
 for(const [label,ua,expected] of rows){
  const [cls]=classify(ua,'192.0.2.8',now,trusted)
  assert.equal(cls,expected)
  counts[label][cls==='likely'?0:cls==='unknown'?2:1]++
 }
 assert.deepEqual(counts,{human:[3,1,1],bot:[1,5,1]})
})
test('maintenance excludes planned slots only and cannot retroactively change uptime',t=>{
 const {s}=fixture(t)
 startChecks(s,1,now,60)
 const maintenance={start:now+3*minute,end:now+6*minute}
 scheduleMaintenance(s,1,maintenance,now)
 assert.throws(()=>scheduleMaintenance(s,1,maintenance,now),/Overlapping/)
 assert.throws(()=>scheduleMaintenance(s,1,maintenance,now+4*minute),/future/)
 for(let i=0;i<8;i++)recordCheck(s,1,{at:now+i*minute,code:i<3?503:200,ms:90})
 const incident=()=>s.db.prepare('SELECT * FROM incidents WHERE site=1').get()
 assert.equal(incident().recovered,now+7*minute)
 const m=checkStats(s,[1],now,now+8*minute)
 assert.equal(m.excluded,3)
 assert.equal(m.uptime,40)
 assert.equal(checkStats(s,[1],maintenance.start,maintenance.end).uptime,null)
 assert.equal(checkStats(s,[1],now,now+9*minute).uptime,null)
})
test('TLS checks and signed alert retries stay on a loopback test receiver',async t=>{
 const {dir,s}=fixture(t)
 const fixtureDir=process.env.WS_TEST_TLS_FIXTURE||dir
 const key=join(fixtureDir,'key.pem'),cert=join(fixtureDir,'cert.pem')
 if(fixtureDir===dir){
  const exe=process.env.WS_TEST_OPENSSL||'openssl'
  if(spawnSync(exe,['version'],{windowsHide:true}).status!==0){t.skip('OpenSSL is required for local TLS fixtures');return}
  execFileSync(exe,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=checks.example','-addext','subjectAltName=DNS:checks.example','-keyout',key,'-out',cert],{stdio:'ignore',windowsHide:true})
 }
 const received=[]
 const tls=createServer({key:readFileSync(key),cert:readFileSync(cert)},async(req,res)=>{
  if(req.url==='/slow')return
  if(req.method==='HEAD'){res.writeHead(302,{location:'/unfollowed'});res.end();return}
  const chunks=[]
  for await(const chunk of req)chunks.push(chunk)
  received.push({body:Buffer.concat(chunks).toString(),headers:req.headers})
  res.writeHead(received.length===1?503:204);res.end()
 })
 tls.listen(0,'127.0.0.1')
 await once(tls,'listening')
 t.after(()=>{tls.closeAllConnections();tls.close()})
 const fakeDns=async()=>({address:'11.0.0.1'})
 const loopback=(opts,cb)=>request({...opts,hostname:'127.0.0.1',servername:'checks.example',port:tls.address().port,lookup:undefined,ca:readFileSync(cert)},cb)
 assert.equal((await probe('checks.example','/health',fakeDns,loopback)).code,302)
 assert.equal((await probe('checks.example','/slow',fakeDns,loopback,100)).code,0)
 await assert.rejects(()=>probe('checks.example','/',async()=>({address:'10.0.0.1'}),loopback),/publicly routable/)
 const secret=join(dir,'signing'),value=token()
 writeFileSync(secret,value)
 const config=webhookConfig('https://checks.example/alerts',secret)
 assert.throws(()=>webhookConfig('http://checks.example/alerts',secret))
 activateWebhook(s,config)
 startChecks(s,1,now)
 for(let i=0;i<5;i++)recordCheck(s,1,{at:now+i*minute,code:i<3?503:200,ms:50})
 const send=(...args)=>postNotification(...args,fakeDns,loopback)
 const time=now+6*minute
 assert.equal(await deliver(s,config,time,send),1)
 assert.equal(await deliver(s,config,time+1,send),0)
 assert.equal(await deliver(s,config,time+31000,send),1)
 assert.equal(await deliver(s,config,time+35000,send),1)
 assert.equal(await deliver(s,config,time+36000,send),0)
 assert.deepEqual(received.map(r=>JSON.parse(r.body).phase),['opened','opened','recovered'])
 assert.equal(received[0].headers['idempotency-key'],received[1].headers['idempotency-key'])
 for(const {body,headers} of received){
  const signature=createHmac('sha256',value).update(headers['x-web-stats-time']+'.'+body).digest('hex')
  assert.equal(headers['x-web-stats-signature'],'sha256='+signature)
  assert(!body.includes(value))
 }
 assert.equal(listSites(s,null)[0].delivery.pending,0)
})
test('out of space rolls back a write, backup is exclusive and keeps prior data',async t=>{
 const {s,dir,file}=fixture(t)
 const dest=join(dir,'safe.sqlite'),copy=join(dir,'copy.sqlite')
 s.write({site:1,at:now,dedupe:'base',kind:'document',status:200})
 const size=s.db.prepare('PRAGMA page_count').get().page_count
 s.db.exec('PRAGMA max_page_count='+size)
 assert.throws(()=>transaction(s.db,()=>{
   s.set('oversized','x'.repeat(1024*256))
 }),/full/i)
 assert.equal(s.meta('oversized'),undefined)
 assert.equal((await snapshot(file,dest)).facts,1)
 await assert.rejects(()=>snapshot(file,dest))
 await restore(dest,copy)
 assert.equal(integrity(copy).facts,1)
 assert(!readdirSync(dir).some(name=>name.includes('.stage-')))
})
test('an interrupted writer leaves only the committed batch after restart',t=>{
 const {file,s}=fixture(t)
 const script=[
  "const {DatabaseSync}=require('node:sqlite')",
  "const db=new DatabaseSync(process.argv[1])",
  "db.exec(\"INSERT INTO facts(site,kind,at,dedupe) VALUES(1,'document',1,'first'); BEGIN IMMEDIATE; INSERT INTO facts(site,kind,at,dedupe) VALUES(1,'document',2,'interrupted')\")",
  "process.exit(42)"
 ].join(';')
 const child=spawnSync(process.execPath,['-e',script,file],{windowsHide:true,timeout:12000})
 assert.equal(child.status,42)
 const other=database(file)
 try{
   assert.deepEqual(other.db.prepare('SELECT dedupe FROM facts').all().map(r=>r.dedupe),['first'])
   assert.equal(s.db.prepare('PRAGMA quick_check').get().quick_check,'ok')
 }finally{other.close()}
})
