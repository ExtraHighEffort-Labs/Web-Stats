import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {mkdtempSync,rmSync,readdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {request} from 'node:http'
import {createServer} from 'node:net'
import {Readable} from 'node:stream'
import {configuration,releaseCache,readConfiguration,matchAsset} from '../src/releases.mjs'
import {database,cleanup,eraseSite,migrate} from '../src/store.mjs'
import {DatabaseSync} from 'node:sqlite'
import {deliveryService,startDelivery} from '../src/delivery.mjs'
import {downloadsReport,downloadJobs,saveInfo,record} from '../src/downloads.mjs'
import {httpService,accessToken} from '../src/server.mjs'
import {importCost} from '../src/costs.mjs'
import {DAY,shift} from '../src/core.mjs'

const host='app.example',origin='https://files.example',date='2026-12-13',start=Date.parse(date)
const sha=b=>createHash('sha256').update(b).digest('hex')
const repo='owner/app',tag='v1.2.3',name='app-1.2.3.zip',path='/files/app/'+tag+'/'+name
const product={id:'app',name:'App',repo,path:'/app/',assets:[{file:'app-{version}.zip',os:'Windows'}]}
const github='https://github.com/'+repo+'/releases/download/'+tag+'/'
const ua='Mozilla/5.0 Chrome/135.0'
const journey='b'.repeat(32),ticket='a'.repeat(32)
function fixture(t,options={}){
 const dir=mkdtempSync(join(tmpdir(),'dist-')),s=database(':memory:')
 const site=s.add({host,mode:'browser',campaigns:['launch'],privacy:options.privacy||'daily',routes:['/','/app'],events:['setup_copy','demo_engage','download_click']},start-DAY)
 t.after(()=>{s.close();rmSync(dir,{force:true,recursive:true,maxRetries:4})})
 const cfg=configuration({origin,host,products:[{...product,...options.product}],...options.cfg})
 const file=Buffer.alloc(options.size??65536,113)
 const contents={[name]:file}
 const release={draft:false,prerelease:false,tag_name:tag,assets:[]}
 function publish(){
  release.assets=Object.entries(contents).map(([n,bytes])=>({name:n,state:'uploaded',size:bytes.length,
   digest:'sha256:'+sha(bytes),browser_download_url:github+n,download_count:42}))
 }
 publish()
 let now=start+3600000
 const clock=()=>now
 const get=async(url,api)=>{
  if(api){assert.equal(url,'https://api.github.com/repos/'+repo+'/releases/latest');return Readable.from([JSON.stringify(release)])}
  assert(url.startsWith(github))
  return Readable.from([contents[url.slice(github.length)]])
 }
 return {site,s,dir,file,contents,release,publish,cfg,clock,get,advance:ms=>{now+=ms},cache:()=>releaseCache(cfg,dir,{clock,get})}
}
async function listen(t,server,serviceHost='files.example'){
 server.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))})
 return (path,headers={},body,abort=false)=>new Promise((resolve,reject)=>{
  const r=request({host:'127.0.0.1',port:server.address().port,path,method:body?'POST':headers.head?'HEAD':'GET',
   headers:{host:serviceHost,'user-agent':ua,'x-real-ip':'192.0.2.19','x-country-code':'DE',...headers}},res=>{
    const parts=[]
    res.on('data',b=>{parts.push(b);if(abort){res.destroy();resolve(b.length)}})
    res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}))
   })
  r.on('error',reject);r.end(body)
 })
}
async function setup(t,options){
 const f=fixture(t,options),cache=await f.cache()
 assert.deepEqual((await cache.refresh()).errors,[])
 const call=await listen(t,deliveryService(f.s,f.cfg,cache,{clock:f.clock,proxy:true,geo:true}))
 const send=(action,data={},headers={})=>call('/events',{'content-type':'text/plain',origin:'https://'+host,...headers},
  JSON.stringify({action,product:'app',journey,...data}))
 const rows=()=>downloadsReport(f.s,null,{site:'1',from:date,to:date},f.clock()).rows
 const count=k=>rows().reduce((n,r)=>n+r[k],0)
 return {...f,call,send,rows,count,cache}
}
test('Labs profile allows six products, exact assets and only the pinned beta',()=>{
 const cfg=readConfiguration(new URL('../distribution.example.json',import.meta.url))
 assert.equal(cfg.products.length,6)
 const [beta,burn]=cfg.products
 assert(matchAsset(beta,beta.tag,'codeQomposer-Setup-0.1.0-x64.exe'))
 assert(!matchAsset(beta,'v0.0.35','codeQomposer-Setup-0.0.35-x64.exe'))
 assert(!matchAsset(burn,'v1.0.1','setup.exe'))
 assert.throws(()=>configuration({host,origin,products:[{...product,prerelease:true}]}))
 assert.throws(()=>configuration({host,origin,products:[{...product,repo:'other/../app'}]}))
})
test('loopback: click attribution, HEAD, overlapping/reordered/suffix ranges, replay and expiry',async t=>{
 const {call,send,count,file,rows,s,advance}=await setup(t)
 assert.equal((await send('view',{product:'landing',source:'reddit',campaign:'launch',medium:'organic'})).status,204)
 for(const action of ['view','demo','copy','click'])assert.equal((await send(action,{ticket,version:tag,name})).status,204)
 assert.equal(s.db.prepare('SELECT count(*) n FROM facts').get().n,5)
 const url=path+'?t='+ticket
 const head=await call(url,{head:1})
 assert.equal(head.status,200);assert.equal(head.body.length,0);assert.equal(count('requests'),0)
 const a=await call(url,{range:'bytes=0-9999'})
 assert.equal(a.status,206);assert.equal(a.headers['content-range'],'bytes 0-9999/65536')
 assert.deepEqual(a.body,file.subarray(0,10000))
 await call(url,{range:'bytes=0-9999'})
 await call(url,{range:'bytes=-25536'})
 assert.equal(count('completed'),0)
 await call(url,{range:'bytes=9000-39999'})
 assert.equal(count('completed'),1)
 const full=await call(url,{'if-range':'"obsolete"',range:'bytes=1024-'})
 assert.equal(full.status,200);assert.deepEqual(full.body,file)
 assert.equal(count('starts'),1);assert.equal(count('converted'),1);assert.equal(count('duplicates'),1)
 assert.equal(count('uniques'),1);assert.equal(count('resumed'),1);assert.equal(count('retries'),3)
 assert.equal(count('bytes'),10000*2+25536+31000+65536)
 assert.equal(count('clicks'),1);assert.equal(count('demos'),1);assert.equal(count('copies'),1)
 const row=rows().find(x=>x.completed)
 assert.deepEqual([row.source,row.campaign,row.channel,row.country,row.landing],['reddit','launch','Organic','DE','landing'])
 assert(!JSON.stringify(rows()).includes(journey))
 advance(1800001)
 await call(url)
 assert.equal(count('completed'),2);assert.equal(count('converted'),1)
 assert.equal(rows().find(r=>r.source==='Unknown').purpose,'Unknown')
})
test('loopback: interrupted streaming body, real full retry and repeated transfer',async t=>{
 const {call,count,file}=await setup(t,{size:16*1024**2})
 assert((await call(path,{},undefined,true))<file.length)
 for(let i=0;i<50&&!count('failed');i++)await new Promise(resolve=>setTimeout(resolve,10))
 assert.equal(count('failed'),1);assert.equal(count('interrupted'),1);assert.equal(count('completed'),0)
 assert(count('bytes')<file.length)
 const response=await call(path)
 assert.equal(sha(response.body),sha(file))
 await call(path)
 assert.equal(count('completed'),1);assert.equal(count('starts'),1);assert.equal(count('retries'),2)
 assert.equal(count('duplicates'),1);assert(count('bytes')>=2*file.length)
})
test('invalid requests, privacy signals, no raw inputs, purpose evidence and unknowns',async t=>{
 const {call,send,count,rows,s}=await setup(t)
 assert.equal((await send('view',{}, {origin:'https://other.example'})).status,403)
 await send('view',{}, {dnt:'1'})
 assert.equal(count('views'),0)
 await send('view',{source:'not-permitted',campaign:'person@example.test',other:'https://private.example/path?q=X'})
 assert.equal(rows()[0].campaign,'Unknown')
 assert(!JSON.stringify(s.db.prepare('SELECT * FROM distribution').all()).includes('example'))
 assert.equal((await call(path,{'sec-gpc':'1'})).status,302)
 assert.equal(count('requests'),0)
 for(const range of ['bytes=0-3,4-5','bytes=999999-','bytes=10-3','bytes=-0']){
  assert.equal((await call(path,{range})).status,416)
 }
 assert.equal(count('failed'),4)
 assert.equal((await call('/api/v1/sites')).status,404)
 assert.equal((await call(path+'.sig')).status,404)
 const kinds=[['github-actions','CI/CD'],['electron-updater/2','Update'],['codex-cli','Agent-assisted'],['Googlebot','Suspected bot'],['webstats-internal-test','Internal test'],['Browser','Unknown']]
 for(const [agent,label] of kinds){
  await call(path,{'user-agent':agent});assert(rows().some(r=>r.completed&&r.purpose===label))
 }
 await call(path,{'x-webstats-purpose':'new'})
 assert(rows().some(r=>r.completed&&r.purpose==='New download'))
 await call(path,{'x-webstats-purpose':'ci','user-agent':'curl/8.1'})
 assert.equal(rows().find(r=>r.purpose==='CI/CD').completed,2)
})
test('counts only excludes journey estimates and allows anonymous retry tickets',async t=>{
 const {send,call,count}=await setup(t,{privacy:'counts'})
 await send('view');await send('click',{ticket,version:tag,name});await call(path+'?t='+ticket)
 await call(path+'?t='+ticket)
 assert.equal(count('duplicates'),1)
 assert.equal(count('completed'),1);assert.equal(count('uniques'),0);assert.equal(count('converted'),0);assert.equal(count('visitors'),0)
})
test('bandwidth budget keeps a fixed direct fallback without leaking a ticket',async t=>{
 const {call,count}=await setup(t,{cfg:{monthlyBytes:65536}})
 await call(path)
 const r=await call(path+'?t='+ticket)
 assert.equal(r.status,302);assert.equal(r.headers.location,github+name);assert.equal(count('redirects'),1);assert.equal(count('completed'),1)
})
test('signed checksum manifest, direct digest, disk change, wrong key, duplicate entry and size cap',async t=>{
 const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const pub=pair.publicKey.export({format:'pem',type:'spki'})
 const f=fixture(t,{product:{publicKey:pub,manifest:'SHA256SUMS'}}),cache=await f.cache()
 const manifest=Buffer.from(sha(f.file)+'  '+name+'\n')
 f.contents.SHA256SUMS=manifest
 f.contents['SHA256SUMS.sig']=sign('sha256',manifest,pair.privateKey)
 f.publish()
 const sync=await cache.refresh()
 assert.equal(sync.assets[0].verification,'Signed manifest')
 assert.equal((await cache.refresh()).used,f.file.length)
 const got=await cache.acquire('app',tag,name);await got.close()
 writeFileSync(join(f.dir,sync.assets[0].key),Buffer.from('bad'))
 await assert.rejects(cache.acquire('app',tag,name))
 assert.equal((await cache.refresh()).assets.length,1)
 assert.equal(sha(readFileSync(join(f.dir,sync.assets[0].key))),sha(f.file))
 f.contents['SHA256SUMS.sig'][0]^=1;f.publish()
 assert.deepEqual((await cache.refresh()).errors,['app'])
 await assert.rejects(cache.acquire('app',tag,name),/Verification failed/)
 const dup=Buffer.concat([manifest,manifest])
 f.contents.SHA256SUMS=dup
 f.contents['SHA256SUMS.sig']=sign('sha256',dup,pair.privateKey);f.publish()
 assert.deepEqual((await cache.refresh()).errors,['app'])
 const tiny=fixture(t,{cfg:{cacheBytes:128}})
 assert.deepEqual((await (await tiny.cache()).refresh()).errors,['app'])
 assert.equal(readdirSync(tiny.dir).length,0)
})
test('sidecars, oversized bytes, bad URLs, missing verification, drafts, stale catalogue and cache cleanup',async t=>{
 const f=fixture(t),cache=await f.cache()
 f.release.assets[0].digest=null
 assert.deepEqual((await cache.refresh()).errors,['app'])
 f.contents[name+'.sha256']=Buffer.from(sha(f.file)+' *'+name);f.publish()
 assert.equal((await cache.refresh()).assets.length,1)
 f.advance(49*3600000)
 assert.equal((await cache.acquire('app',tag,name)).fallback,github+name)
 f.release.draft=true
 assert.deepEqual((await cache.refresh()).errors,['app']);assert.equal(readdirSync(f.dir).length,0)
 f.release.draft=false;f.release.assets[0].browser_download_url='https://elsewhere.example/private'
 assert.deepEqual((await cache.refresh()).errors,['app'])
 f.publish();f.release.assets[0].size--
 assert.deepEqual((await cache.refresh()).errors,['app']);assert.equal(readdirSync(f.dir).length,0)
 f.publish();f.contents[name+'.sha256']=Buffer.from('f'.repeat(64));f.publish()
 assert.deepEqual((await cache.refresh()).errors,['app'])
})
test('Tauri minisign checks payload, key identity, trusted comment and filename',async t=>{
 const pair=generateKeyPairSync('ed25519')
 const pub=pair.publicKey.export({format:'der',type:'spki'}).subarray(-32)
 const pin=Buffer.concat([Buffer.from('Ed12345678'),pub]).toString('base64')
 const f=fixture(t,{product:{minisign:pin}}),cache=await f.cache()
 const sig=sign(null,createHash('blake2b512').update(f.file).digest(),pair.privateKey)
 const packet=Buffer.concat([Buffer.from('ED12345678'),sig]).toString('base64')
 for(const n of [name,'different.zip']){
  const comment='timestamp:1\tfile:'+n
  const proof=sign(null,Buffer.concat([sig,Buffer.from(comment)]),pair.privateKey)
  const body=['untrusted comment: sample',packet,'trusted comment: '+comment,proof.toString('base64')].join('\n')
  f.contents[name+'.sig']=Buffer.from(Buffer.from(body).toString('base64'));f.publish()
  assert.equal((await cache.refresh()).assets.length,n===name?1:0)
 }
})
test('closed coverage, exact cost allocation, snapshots, idempotent weekly jobs and alert transitions',t=>{
 const {s}=fixture(t)
 saveInfo(s,1,'','profile',{host})
 const now=start+DAY
 const view=()=>downloadsReport(s,null,{site:'1',from:date,to:date},now)
 assert.equal(view().cost.amount,null)
 record(s,1,date,{product:'app'},{starts:11,completed:3,failed:7,requests:12,bytes:810})
 for(let slot=0;slot<288;slot++)downloadJobs(s,1,start+slot*300000,1000)
 assert.equal(view().alerts.length,2)
 importCost(s,1,{project:'web',confirm:true,report:{report:'projects',period:{from:date,to:date,running:false},code:'usd',options:{basis:'net'},notes:[],tables:[{id:'projects',rows:[{project:'web',unit:'USD',net:'0.20'}]}]}},now)
 assert.equal(view().cost.perDownload,'0.066666667')
 for(const [day,count] of [[shift(date,-1),31],[date,46]])saveInfo(s,1,day,'github',[{product:'app',name,version:tag,count}])
 assert.equal(view().github[0].change,15)
 downloadJobs(s,1,now,1000);downloadJobs(s,1,now,1000)
 assert.equal(view().weeks[0].completed,3);assert.equal(view().weeks[0].days,1)
 assert.equal(view().alerts.length,1)
 assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,3)
 cleanup(s,now+100*DAY);assert.equal(view().rows.length,0)
 eraseSite(s,1,host);assert.equal(s.db.prepare('SELECT count(*) n FROM distribution_info').get().n,0)
})
test('Downloads API enforces site scope, reader rights and authentication',async t=>{
 const {s,clock}=fixture(t)
 s.add({host:'else.example'});saveInfo(s,1,'','profile',{host})
 const call=await listen(t,httpService(s,{origin,now:clock}))
 const path='/api/v1/downloads?site=1'
 assert.equal((await call(path)).status,401)
 for(const [site,role,status] of [[1,'read',200],[2,'read',404],[1,'ingest',403]]){
  const auth=accessToken(s,site,role,1,clock())
  const response=await call(path,{authorization:'Bearer '+auth.secret})
  assert.equal(response.status,status)
 }
})
test('explicit schema upgrade preserves the old website and channel data',t=>{
 const f=fixture(t),file=join(f.dir,'before.sqlite')
 const db=new DatabaseSync(file)
 migrate(db,5);db.exec("INSERT INTO sites(host,config,created) VALUES('original.example','{}',1)");db.close()
 assert.throws(()=>database(file),/upgrade/)
 const upgraded=database(file,{upgrade:true})
 try{assert.equal(upgraded.site(1).host,'original.example');assert.equal(upgraded.db.prepare('SELECT count(*) n FROM distribution').get().n,0)}
 finally{upgraded.close()}
})
test('optional worker discovers on startup, persists the release snapshot, exposes readiness and closes cleanly',async t=>{
 const f=fixture(t),file=join(f.dir,'profile.json')
 writeFileSync(file,JSON.stringify(f.cfg))
 const worker=database(join(f.dir,'worker.sqlite'))
 worker.add({host,mode:'browser',privacy:'daily'})
 const reserve=createServer()
 reserve.listen(0,'127.0.0.1');await once(reserve,'listening')
 const {port}=reserve.address()
 await new Promise(resolve=>reserve.close(resolve))
 const {srv,stop}=await startDelivery(worker,f.dir,{WS_DISTRIBUTION:file,WS_DELIVERY_PORT:port},{get:f.get})
 try{
  await once(srv,'listening')
  const ready=()=>new Promise((resolve,reject)=>{
   const req=request({host:'127.0.0.1',port,path:'/readyz',headers:{host:'files.example'}},res=>{
    res.resume();resolve(res.statusCode)
   })
   req.on('error',reject);req.end()
  })
  let status=503
  for(let n=0;n<50&&status!==204;n++){status=await ready();if(status===503)await new Promise(resolve=>setTimeout(resolve,10))}
  assert.equal(status,204)
  const today=worker.cal.day(Date.now())
  const result=downloadsReport(worker,null,{from:today,to:today},Date.now())
  assert.equal(result.github[0].count,42);assert.equal(result.cache.used,f.file.length)
  assert.equal(result.weeks.length,0)
 }finally{
  const done=once(srv,'close');stop();await done
  await new Promise(resolve=>setImmediate(resolve))
 }
})
test('concurrent ranges and duplicate requests credit one file, a separate declared update stays separate',async t=>{
 const {call,count,rows}=await setup(t)
 const pieces=await Promise.all(['0-19999','20000-39999','40000-'].map(x=>call(path,{range:'bytes='+x})))
 assert(pieces.every(x=>x.status===206))
 assert.equal(count('completed'),1);assert.equal(count('bytes'),65536)
 await Promise.all([call(path),call(path)])
 assert.equal(count('starts'),1);assert.equal(count('duplicates'),2)
 await call(path,{'x-webstats-purpose':'update'})
 assert.equal(count('completed'),2);assert.equal(rows().find(r=>r.purpose==='Update').completed,1)
})
test('signed release checks fail closed on a different trusted key and an unavailable proof',async t=>{
 const {publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const f=fixture(t,{product:{publicKey:publicKey.export({format:'pem',type:'spki'}),manifest:'SHA256SUMS'}})
 const manifest=Buffer.from(sha(f.file)+'  '+name+'\n')
 f.contents.SHA256SUMS=manifest;f.contents['SHA256SUMS.sig']=sign('sha256',manifest,privateKey)
 f.publish()
 const cache=await f.cache()
 assert.deepEqual((await cache.refresh()).errors,['app'])
 await assert.rejects(cache.acquire('app',tag,name),/Verification failed/)
 delete f.contents['SHA256SUMS.sig'];f.publish()
 assert.deepEqual((await cache.refresh()).errors,['app'])
 assert.deepEqual(readdirSync(f.dir),[])
})
test('spike requires a full baseline, discovery alerts recover once, and untrusted country headers are dropped',async t=>{
 const f=fixture(t),cache=await f.cache()
 await cache.refresh()
 const call=await listen(t,deliveryService(f.s,f.cfg,cache,{clock:f.clock}))
 await call(path)
 const siteReport=()=>downloadsReport(f.s,null,{from:date,to:date},f.clock())
 assert.equal(siteReport().rows[0].country,'Unknown')
 for(let i=1;i<=7;i++){
  record(f.s,1,shift(date,-i),{product:'app'},{completed:10})
  if(i<7)saveInfo(f.s,1,shift(date,-i),'heartbeat',Array.from({length:288},(_,n)=>n))
 }
 record(f.s,1,date,{product:'app'},{completed:65})
 saveInfo(f.s,1,'','sync',{errors:['app'],at:f.clock()})
 downloadJobs(f.s,1,f.clock(),1e9)
 assert.deepEqual(siteReport().alerts.map(a=>a.kind),['Release verification'])
 saveInfo(f.s,1,shift(date,-7),'heartbeat',Array.from({length:288},(_,n)=>n))
 saveInfo(f.s,1,'','sync',{errors:[],at:f.clock()})
 downloadJobs(f.s,1,f.clock(),1e9);downloadJobs(f.s,1,f.clock(),1e9)
 assert.deepEqual(siteReport().alerts.map(a=>a.kind),['Download spike'])
 assert.equal(f.s.db.prepare('SELECT count(*) n FROM deliveries').get().n,3)
})
