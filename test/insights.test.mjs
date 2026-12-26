import test from 'node:test'
import assert from 'node:assert/strict'
import {httpService} from '../src/server.mjs'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {database,eraseSite} from '../src/store.mjs'
import {countries} from '../src/geo.mjs'
import {hash,token,DAY,calendar} from '../src/core.mjs'
import {route,eventFact} from '../src/collect.mjs'
import {report,weeklyReports,csv} from '../src/reports.mjs'
import {importCost,syncCosts,costsFor} from '../src/costs.mjs'
import {auditLogs,browserEvidence,coverageProgress,ingestChecks,registerObserver,externalStatus,key,sample,observeBuild,recount} from '../src/insights.mjs'
const day='2026-11-29',start=Date.parse(day),now=start+DAY+3600000,minute=60000
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'insights-'))
 const s=database(':memory:')
 t.after(()=>{s.close();rmSync(dir,{recursive:true,force:true})})
 const site=s.add({host:'store.example',mode:'both',privacy:'daily',discover:true,events:['contact_click'],auto:['contact_click']},start-10*DAY)
 const event=(kind,name,value)=>s.write(eventFact(s,site,{id:token(),kind,name,value,path:'/products/user-secret?token=abc'},{ip:'192.0.2.10',ua:'Mozilla/5.0 Chrome/130'},start+100))
 return {s,site,dir,event}
}
test('route classification uses the same fixed vocabulary before and after transit',()=>{
 const fn=p=>readFileSync(new URL(p,import.meta.url),'utf8').match(/function discovered[^]*?\n}/)[0]
 assert.equal(fn('../src/collect.mjs'),fn('../web/tracker.js'))
 for(const path of ['/u/secret','/user-secret/home','/products%2Fprivate','//user','/name@example.org','/reset-password/token'])assert.equal(route(path,[],true),'(other)')
 assert.equal(route('/BLOG/dynamic/slug?value=1',[],true),'/blog/:id')
 assert.equal(route('/blog/first',[]),'(other)')
})
test('country lookup skips private and reserved addresses, rejects partial indexes and handles IPv6',t=>{
 const {dir}=fixture(t),p=join(dir,'db.bin')
 writeFileSync(p,Buffer.from('57534731000000010000000100000000ffffffff5553'+'20'+'00'.repeat(15)+'3f'+'ff'.repeat(15)+'4445','hex'))
 const find=countries(p)
 for(const ip of ['127.0.0.1','100.64.1.1','192.0.2.8','2001:db8::5','::ffff:127.0.0.1','::1','garbage'])assert.equal(find(ip),undefined)
 assert.equal(find('8.8.8.8'),'US');assert.equal(find('2606:4700::1'),'DE')
 writeFileSync(p,'truncated');assert.throws(()=>countries(p))
})
test('independent UTC totals, manual holds, full-day slots, real views and sticky failures',async t=>{
 const {s,dir,event}=fixture(t)
 const entry={log:'web.log',format:'combined'},names=[entry.log]
 const line='192.0.2.1 - - [29/Nov/2026:04:00:00 +0000] "GET / HTTP/1.1" 200 100 "-" "test"\n'
 writeFileSync(join(dir,entry.log),line)
 for(let i=0;i<1440;i+=5)for(const source of ['logs','browser','receiver'])sample(s,1,source,start+i*minute,true)
 const seal=at=>auditLogs(s,1,entry,at,true,dir,names)
 await seal(now);browserEvidence(s,1,now,true)
 const n=()=>s.db.prepare('SELECT count(*) n FROM coverage WHERE complete=1').get().n
 assert.equal(n(),0)
 event('view')
 s.write({site:1,at:start,kind:'request',status:200,dedupe:'test'})
 await seal(now+11*minute);browserEvidence(s,1,now,true)
 assert.equal(n(),2)
 s.db.exec("UPDATE coverage SET complete=0 WHERE source='logs';DELETE FROM coverage WHERE source='browser'")
 sample(s,1,'browser',start,false);sample(s,1,'browser',start,true)
 browserEvidence(s,1,now,true);await seal(now+25*minute)
 assert.equal(n(),0)
 assert.equal(coverageProgress(s,s.site(1),now)[0].yesterday,'On hold')
 for(const [format,row] of [['status',day+'T00:00:00Z 200 0.01'],['anonymous',day+'T00:00:00Z "GET / HTTP/1.1" 200 0 rid=- rt=0.1'],['extended','GET / HTTP/1.1 200 10 0.1 - '+day+'T00:00:00Z 192.0.2.1 "test"']]){
   writeFileSync(join(dir,entry.log),row+'\n')
   assert.equal(await recount(s,day,format,dir,names),1)
 }
 const local={...s,cal:calendar('America/New_York')}
 assert.equal(coverageProgress(local,s.site(1),Date.parse('2026-11-01T12:00Z'))[0].total,300)
})
test('observer is write-only, throttles replays, isolates IDs and opens and closes one incident',t=>{
 const {s}=fixture(t),credential=token()
 registerObserver(s,hash(credential),[1])
 const send=(i,code=503,id=1,bearer=credential)=>ingestChecks(s,'Bearer '+bearer,{at:now+i*minute,samples:[{id,code,ms:8}]},now+i*minute)
 assert.throws(()=>send(0,200,1,token()));assert.throws(()=>send(0,200,2))
 send(0);assert.throws(()=>send(0));send(1);send(2);send(3)
 assert.equal(s.db.prepare('SELECT count(*) n FROM incidents').get().n,1)
 send(4,200);send(5,200)
 assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,2)
 assert.equal(externalStatus(s,1,now+9*minute).stale,true)
 eraseSite(s,1,'store.example');assert.equal(s.meta(key(1,'external')),undefined)
})
test('deployment detection suppresses baselines, one-off changes, and repetitions',t=>{
 const {s}=fixture(t)
 for(const [i,x] of ['a','b','a','b','b','b'].entries())observeBuild(s,1,hash(x),start+i*minute)
 const rows=s.db.prepare('SELECT at FROM deployments').all()
 assert.deepEqual(rows.map(r=>r.at),[start+3*minute])
})
test('conversion cost uses exact daily sums, revisions, excluded periods and protected manual rows',t=>{
 const {s}=fixture(t),mapping={1:['alpha','live']}
 const bill=(d,net)=>({report:'projects',code:'demo',period:{from:d,to:d,running:false},options:{basis:'net'},notes:[],tables:[{id:'projects',rows:[{unit:'USD',project:'Alpha',net}]}]})
 const before='2026-11-28'
 for(const d of [before,day,day])syncCosts(s,mapping,d,bill(d,'2.000000001'),now)
 const ratio=()=>costsFor(s,s.sites(),before,day,4,2)
 assert.equal(ratio().perConversion,'2.000000001')
 assert.throws(()=>syncCosts(s,{1:['alpha'],2:['alpha']},day,bill(day,'1'),now))
 const both=bill(day,'1');both.tables[0].rows.push({unit:'USD',project:'Live',net:'1'})
 syncCosts(s,mapping,day,both,now);assert.equal(ratio().amount,null)
 syncCosts(s,mapping,day,{...bill(day,'1'),partial:true},now);assert.equal(ratio().amount,null)
 importCost(s,1,{report:bill(day,'1'),project:'Alpha',confirm:true},now)
 syncCosts(s,mapping,day,bill(day,'99'),now)
 assert.equal(ratio().amount,'3.000000001')
})
test('weekly snapshots preserve partial coverage and investigation never includes raw values',t=>{
 const {s,event}=fixture(t)
 event('view');event('error','TypeError');event('event','contact_click');event('vital','LCP',321)
 weeklyReports(s,s.sites(),now);weeklyReports(s,s.sites(),now+5000)
 const r=report(s,1,{from:day,to:day},now)
 assert.equal(r.stats.goals,1);assert.equal(r.attribution[0].value,321)
 assert.equal(r.problems[0].client,'Chrome · Desktop');assert.equal(r.sections[0].views,1)
 assert.equal(r.automation[0].weeks.length,1);assert.equal(r.automation[0].weeks[0].complete,false)
 assert.doesNotMatch(JSON.stringify(r)+csv(r),/user-secret|token=abc/)
})

test('observer API rejects cookie and read access, malformed batches, replays and stale measurements',async t=>{
 const {s}=fixture(t),credential=token()
 registerObserver(s,hash(credential),[1])
 const server=httpService(s,{now:()=>now,origin:'https://observe.example'})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>{server.closeAllConnections();server.close()})
 const {request}=await import('node:http')
 const payload={at:now,samples:[{id:1,code:200,ms:24}]}
 function send(data,extra={}){
   return new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port:server.address().port,path:data?'/api/v1/observer':'/api/v1/sites',method:data?'POST':'GET',
      headers:{host:'observe.example',authorization:'Bearer '+credential,'content-type':'application/json',...extra}},res=>{
       res.resume();resolve(res.statusCode)
    })
    req.on('error',reject)
    req.end(data?JSON.stringify(data):undefined)
   })
 }
 assert.equal(await send(payload,{cookie:'test=1'}),403)
 assert.equal(await send(payload,{origin:'https://observe.example'}),403)
 assert.equal(await send(null),401)
 assert.equal(await send({...payload,at:now-180000}),400)
 assert.equal(await send({...payload,samples:[null]}),400)
 assert.equal(await send({...payload,samples:[...payload.samples,{id:2,code:200,ms:24}]}),403)
 assert.equal(await send(payload),204)
 assert.equal(await send(payload),409)
})
