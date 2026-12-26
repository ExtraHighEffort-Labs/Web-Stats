import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {closeSync,openSync,writeFileSync,appendFileSync,mkdtempSync,rmSync,renameSync,readFileSync} from 'node:fs'
import {once} from 'node:events'
import {gzipSync} from 'node:zlib'
import {database,eraseSite,restore,snapshot} from '../src/store.mjs'
import {connectNginx,discoverNginx,readCatalog,nginxStatus} from '../src/nginx.mjs'
import {collectNginx,ready,inheritedLogs} from '../src/jobs.mjs'
import {report} from '../src/reports.mjs'
import {logFact,importLog} from '../src/collect.mjs'
import {httpService,issueSetup} from '../src/server.mjs'
import {token} from '../src/core.mjs'

const sample=`# configuration file /etc/nginx/nginx.conf:
http {
 access_log /var/log/nginx/default.log;
 log_format safe '$remote_addr - $remote_user [$time_local] '
   '"$request_method $uri $server_protocol" $status $body_bytes_sent "-" "$http_user_agent"';
 log_format masked '$remote_addr - - [$time_local] "$request_method $site_access_path $server_protocol" $status $body_bytes_sent "-" "$http_user_agent" rt=$request_time';
 log_format nothing '$time_iso8601 $status $request_time';
 log_format other '$time_local';
 map $server_name $first { default 0; news.example 1; }
 access_log /var/log/nginx/first.log masked if=$first;
 include sites/*;
}
# configuration file /etc/nginx/sites/a:
server { listen 80; server_name shop.example www.shop.example; return 301 https://shop.example; }
server { listen 443 ssl; server_name shop.example; include snippets/log.conf; set $secret "sensitive value # }"; }
server { listen 443 ssl; server_name www.shop.example; return 308 https://shop.example; }
server { listen 443 ssl; server_name news.example; }
server { listen 443 ssl; server_name payments.example; access_log /var/log/nginx/payments.log nothing; }
server { server_name one.example; access_log /var/log/nginx/shared.log; }
server { server_name two.example; access_log /var/log/nginx/shared.log; }
server { server_name private.example; access_log off; }
server { server_name custom.example; access_log /var/log/nginx/nonstandard.log other; }
server { server_name _; access_log /other/catchall.log; }
server { server_name *.example; access_log /var/log/nginx/$host.log; }
# configuration file /etc/nginx/snippets/log.conf:
access_log /var/log/nginx/shop.log safe;
`
const now=Date.UTC(2026,10,30,15)
const fixture=(t)=>{
 const dir=mkdtempSync(join(tmpdir(),'discovery-')),file=join(dir,'work.sqlite'),catalog=join(dir,'sites.json')
 const s=database(file)
 t.after(()=>{s.close();rmSync(dir,{recursive:true,force:true,maxRetries:3})})
 writeFileSync(catalog,JSON.stringify(discoverNginx(sample)))
 const c=readCatalog(catalog),cfg={sources:[],catalog}
 const connect=hosts=>connectNginx(s,c,[],{hosts,privacy:'daily',revision:c.revision},now)
 return {dir,s,c,connect,cfg,file}
}
const line='192.0.2.45 - - [30/Nov/2026:14:59:55 +0000] "GET /docs?private=marker HTTP/1.1" 200 123 "-" "Mozilla/5.0 Chrome/134" rt=0.042\n'
test('nginx inventory follows include context and literal host maps without raw config, aliases, or wildcard sites',()=>{
 const catalog=discoverNginx(sample)
 assert.deepEqual(catalog.sites.map(r=>[r.host,r.log||r.reason]),[
  ['custom.example','unsupported'],['news.example','first.log'],['one.example','shared'],['payments.example','payments.log'],
  ['private.example','no-log'],['shop.example','shop.log'],['two.example','shared']])
 assert(!JSON.stringify(catalog).includes('sensitive'))
 assert.throws(()=>discoverNginx('http { include missing.conf; }'))
 assert.throws(()=>discoverNginx('http { server {'))
 const ambiguous=discoverNginx('http { server {server_name a.example b.example; access_log /var/log/nginx/x.log;} }')
 assert.equal(ambiguous.sites[0].reason,'ambiguous')
 assert.equal(discoverNginx('http { server {server_name a.example; access_log /var/log/nginx/../other/a.log;} }').sites[0].reason,'outside')
})
test('atomic enrollment fails closed on changed, duplicate or unapproved logs and never silently rebinds a host',async t=>{
 const {dir,s,c,connect,cfg}=fixture(t)
 assert.throws(()=>connect(['shop.example','one.example']))
 assert.equal(s.sites().length,0)
 assert.throws(()=>connectNginx(s,c,[],{hosts:['shop.example'],revision:'old',privacy:'counts'}))
 assert.throws(()=>connectNginx(s,c,[{host:'news.example',log:'shop.log'}],{hosts:['shop.example'],revision:c.revision,privacy:'counts'}))
 assert.equal(connect(['shop.example','payments.example']).connected.length,2)
 assert.deepEqual(connect(['shop.example']),{connected:[]})
 assert.equal(s.site(1).privacy,'daily')
 assert.equal(s.site(2).privacy,'counts')
 assert.equal(ready(s,cfg,now),false)
 const changed=structuredClone(c)
 changed.sites.find(r=>r.host==='shop.example').log='replaced.log'
 writeFileSync(cfg.catalog,JSON.stringify({version:1,sites:changed.sites}))
 writeFileSync(join(dir,'replaced.log'),line)
 assert.equal(nginxStatus(s,readCatalog(cfg.catalog)).sites.find(r=>r.host==='shop.example').state,'changed')
 await collectNginx(s,cfg,dir,now)
 assert.equal(s.db.prepare('SELECT count(*) n FROM facts').get().n,0)
 assert.equal(JSON.parse(s.meta('logs:1')).state,'unavailable')
 for(const value of [{version:1,sites:[{host:'a.example',log:'../access.log',format:'combined'}]},
   {version:1,sites:[...c.sites,{host:'b.example',log:'shop.log',format:'combined'}]},
   {version:1,sites:c.sites,expires:1}]){
  writeFileSync(cfg.catalog,JSON.stringify(value))
  assert.throws(()=>readCatalog(cfg.catalog))
 }
 eraseSite(s,1,'shop.example')
 assert.equal(s.meta('nginx:1'),undefined)
})
test('dedicated log ingestion, append, rotation, anonymous timing, privacy and recovery',async t=>{
 const {dir,s,cfg,connect,file}=fixture(t)
 connect(['shop.example','payments.example'])
 const input=join(dir,'shop.log')
 writeFileSync(input,line)
 writeFileSync(join(dir,'payments.log'),'2026-11-30T14:59:59+00:00 503 0.041\n')
 assert.equal((await collectNginx(s,cfg,dir,now)).ready,2)
 assert(ready(s,cfg,now))
 appendFileSync(input,line)
 await collectNginx(s,cfg,dir,now)
 renameSync(input,input+'.1')
 writeFileSync(input,line.replace('14:59:55','14:59:56'))
 writeFileSync(input+'.2.gz',gzipSync(line+line))
 await collectNginx(s,cfg,dir,now)
 const result=report(s,null,{site:1,from:'2026-11-30',to:'2026-11-30'},now)
 assert.equal(result.stats.views,3)
 assert.equal(result.stats.visitors,1)
 assert.equal(result.complete,false)
 const other=report(s,null,{site:2,from:'2026-11-30',to:'2026-11-30'},now)
 assert.equal(other.traffic[0].requests,1)
 assert.equal(other.traffic[0].errors,1)
 assert.equal(other.measures.server.value,41)
 assert.equal(other.stats.visitors,null)
 assert.equal(other.stats.views,null)
 assert.deepEqual(other.sites[0].origin,{requests:1,bots:0,errors:1})
 const fleet=report(s,null,{from:'2026-11-30',to:'2026-11-30',path:'/no-match'},now)
 assert.equal(fleet.stats.visitors,null)
 assert.equal(fleet.stats.views,0)
 assert.equal(fleet.sites[0].origin.requests,3)
 assert.deepEqual(fleet.sites[1].origin,other.sites[0].origin)
 assert.equal(report(s,null,{site:2,from:'2026-11-29',to:'2026-11-29'},now).sites[0].origin,null)
 assert.equal(s.db.prepare('SELECT count(*) n FROM coverage').get().n,0)
 const backup=join(dir,'snapshot'),recovered=join(dir,'restored')
 await snapshot(file,backup)
 assert(!readFileSync(backup).includes('marker'))
 assert(!readFileSync(backup).includes('192.0.2.45'))
 await restore(backup,recovered)
 const r=database(recovered)
 try{assert.equal(r.meta('nginx:1'),undefined)}finally{r.close()}
})
test('a longer replacement of an inherited rotation keeps its descriptor open for replay',async t=>{
 const {s,connect,dir}=fixture(t)
 connect(['shop.example'])
 const name=join(dir,'shop.log.1')
 const rotated=async rows=>{
   writeFileSync(name,rows)
   const fd=openSync(name,'r')
   try{return await importLog(s,1,name,{now,fd,format:'combined'})}
   finally{closeSync(fd)}
 }
 assert.equal((await rotated(line.repeat(800))).inserted,800)
 const next=line.replace('14:59:55','14:59:56').repeat(2400)
 const replay=await rotated(next)
 assert.equal(replay.inserted,2400)
 assert.equal((await rotated(next)).inserted,0)
 assert.equal((await rotated(line)).duplicates,1)
 assert.equal(s.db.prepare('SELECT count(*) n FROM facts').get().n,3200)
})
test('collector can read only the supplied descriptor set with no log directory access',async t=>{
 const {dir,s,cfg,connect}=fixture(t)
 connect(['shop.example','news.example'])
 const file=join(dir,'synthetic')
 writeFileSync(file,line)
 const fd=openSync(file,'r')
 try{
  const files=new Map([['shop.log',fd]])
  assert.equal((await collectNginx(s,cfg,'/inaccessible',now,files)).ready,1)
  await collectNginx(s,cfg,'/different-release',now,files)
  assert.equal(s.db.prepare('SELECT count(*) n FROM inputs').get().n,1)
  assert.equal(JSON.parse(s.meta('logs:2')).state,'unavailable')
  assert.equal(s.db.prepare('SELECT count(*) n FROM facts WHERE site=1').get().n,1)
 }finally{closeSync(fd)}
 assert.throws(()=>inheritedLogs({}))
})
test('nonstandard access formats keep response timing and never invent an identity',t=>{
 const {s}=fixture(t)
 const site=s.add({host:'news.example',privacy:'daily'})
 const fact=logFact(s,site,'GET /docs HTTP/2.0 200 315 0.012 abc 2026-11-30T14:40:01+00:00 192.0.2.1 "Mozilla/5.0 Firefox/122"',now,'extended')
 assert(fact.visitor&&fact.value===12&&fact.kind==='document')
 const a=logFact(s,site,'2026-11-30T14:40:01+00:00 "GET /docs HTTP/2.0" 200 123 rid=xx rt=0.005',now,'anonymous')
 assert.equal(a.visitor,null)
 assert.equal(a.class,'unknown')
 assert.equal(a.value,5)
 assert.equal(logFact(s,site,'bad data',now,'anonymous'),null)
})
test('Nginx missing request fields count only genuine HTTP errors and recover old rejections once',async t=>{
 const {s,connect,cfg,dir}=fixture(t)
 connect(['shop.example'])
 const site=s.site(1)
 const raw=line.replace('GET /docs?private=marker HTTP/1.1','- - -').replace('200 123','400 0')
 const extended='- - - 400 0 0.000 req 2026-11-30T14:40:01+00:00 192.0.2.1 "Mozilla/5.0 Firefox/122"'
 for(const [input,format] of [[raw.trim(),'combined'],[raw.trim().replace('- - -"', '-  -"'),'combined'],[extended,'extended']]){
   const fact=logFact(s,site,input,now,format)
   assert.equal(fact.class,'unknown')
   assert.equal(fact.kind,'request')
   assert.equal(fact.visitor,null)
   assert.equal(fact.path,'(unavailable)')
   assert.equal(fact.status,400)
   assert.equal(logFact(s,site,input.replace('400 0','200 0'),now,format),null)
 }
 writeFileSync(join(dir,'shop.log'),line+raw)
 await collectNginx(s,cfg,dir,now)
 // Model the old checkpoint, retaining the first accepted record.
 s.db.exec("DELETE FROM facts WHERE status=400; UPDATE inputs SET tail=json_remove(tail,'$[2]'),rejected=1")
 const {cycle}=await import('../src/jobs.mjs')
 const manual={sources:[{host:site.host,log:'shop.log'}]}
 await cycle(s,manual,dir,now)
 assert.equal(s.db.prepare('SELECT count(*) n FROM facts').get().n,2)
 assert.equal(s.db.prepare('SELECT rejected FROM inputs').get().rejected,0)
})
test('only an owner can review and enroll hosts, and client paths are never used',async t=>{
 const {s,cfg}=fixture(t)
 const origin='http://127.0.0.1:4317'
 const server=httpService(s,{origin,catalog:cfg.catalog})
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const port=server.address().port
 const {request}=await import('node:http')
 const send=(path,body,auth={},from=origin)=>new Promise((resolve,reject)=>{
  const req=request({hostname:'127.0.0.1',port,path,method:body?'POST':'GET',headers:{Host:'127.0.0.1:4317',Origin:from,'Content-Type':'application/json',...auth}},r=>{
   let text='';r.on('data',x=>text+=x);r.on('end',()=>resolve({status:r.statusCode,data:JSON.parse(text),cookie:r.headers['set-cookie']?.[0].split(';')[0]}))
  })
  req.on('error',reject);req.end(body?JSON.stringify(body):undefined)
 })
 try{
  const path='/api/v1/nginx'
  assert.equal((await send(path)).status,401)
  const owner=await send('/api/setup',{login:'fixture',password:token(),code:issueSetup(s)})
  const auth={Cookie:owner.cookie}
  const listed=await send(path,null,auth)
  assert.equal(listed.status,200)
  assert(!JSON.stringify(listed.data).includes('.log'))
  const batch={revision:listed.data.revision,privacy:'counts',hosts:['shop.example'],log:'../other.log'}
  assert.equal((await send(path,batch,auth,'https://unrelated.example')).status,403)
  assert.equal((await send(path,batch,auth)).status,200)
  assert.deepEqual(JSON.parse(s.meta('nginx:1')),['shop.log','combined'])
  for(const scope of ['read','ingest']){
   const issued=await send('/api/v1/tokens',{scope,site:1,days:1},auth)
   const key={Authorization:'Bearer '+issued.data.secret}
   assert.equal((await send(path,null,key)).status,403)
   assert.equal((await send(path,batch,key)).status,403)
  }
 }finally{server.closeAllConnections();await new Promise(done=>server.close(done))}
})
