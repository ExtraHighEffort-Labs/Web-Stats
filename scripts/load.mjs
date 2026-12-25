// A loopback-only integration workload. Each run creates its own empty directory.
import {tmpdir,cpus} from 'node:os'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {once} from 'node:events'
import {createServer} from 'node:net'
import assert from 'node:assert/strict'
import {database,transaction} from '../src/store.mjs'
import {reader} from '../src/reader.mjs'
import {accessToken,httpService} from '../src/server.mjs'
import {percentile,token} from '../src/core.mjs'

const root=mkdtempSync(join(tmpdir(),'reader-')),file=join(root,'synthetic.sqlite')
const now=Date.UTC(2026,0,4),start=now-86400000
const s=database(file)
const query={site:'1',from:'2026-01-03',to:'2026-01-03'}
let service,worker
try{
 const count=100000
 transaction(s.db,()=>{
  for(const host of ['large.example','small.example'])s.add({host,mode:'browser',privacy:'daily'},start)
  for(let i=0;i<count;i++)s.write({site:1,at:start+500*i,kind:'view',class:'likely',path:'/docs',
    country:'DE',src:'Direct / unknown',browser:'Chrome',device:'Desktop',identitySource:'synthetic',visitor:'day-'+i%1000,dedupe:'view-'+i})
 })
 const secret=scope=>accessToken(s,1,scope,1,now).secret
 const auth=secret('read'),ingest=secret('ingest')
 const net=createServer()
 net.listen(0,'127.0.0.1');await once(net,'listening')
 const port=net.address().port,origin='http://127.0.0.1:'+port
 await new Promise(resolve=>net.close(resolve))
 worker=reader(file,{})
 service=httpService(s,{origin,readReport:worker.read,now:()=>now})
 service.listen(port,'127.0.0.1');await once(service,'listening')
 async function send(path,body){
   const res=await fetch(origin+'/api/v1/'+path,{method:body?'POST':'GET',redirect:'error',
     headers:{Authorization:'Bearer '+(body?ingest:auth),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
   assert.equal(res.status,200)
   return res.json()
 }
 const times={reads:[],writes:[]}
 async function get(){
   const before=performance.now()
   const report=await send('report?'+new URLSearchParams(query))
   times.reads.push(performance.now()-before)
   assert.equal(report.stats.views,count)
   assert.equal(report.stats.visitors,1000)
   return report.events[0]?.[1]??0
 }
 async function write(offset){
   const before=performance.now()
   const r=await send('events',{site:1,at:start+offset,id:token(),kind:'event',name:'signup'})
   times.writes.push(performance.now()-before)
   assert.equal(r.accepted,1)
 }
 assert.equal(await get(),0)
 const cold=times.reads.pop()
 assert.equal(await get(),0)
 const repeated=times.reads.pop()
 for(let round=0;round<6;round++){
   const n=round*10
   const results=await Promise.all([get(),get(),get(),get(),
     (async()=>{for(let i=0;i<10;i++)await write(n+i)})()])
   for(const value of results.slice(0,4))assert(value>=n&&value<=n+10)
   assert.equal(await get(),n+10)
 }
 await assert.rejects(worker.read(2,query,now),e=>e.status===404)
 const summary=a=>({n:a.length,p50ms:Math.round(percentile(a,.5)),p95ms:Math.round(percentile(a,.95))})
 console.log(JSON.stringify({node:process.version,cpu:cpus()[0].model.trim(),count,coldMs:Math.round(cold),
  repeatedMs:Math.round(repeated),reads:summary(times.reads),writes:summary(times.writes),peakKiB:process.resourceUsage().maxRSS}))
}finally{
 if(service){service.closeAllConnections();await new Promise(resolve=>service.close(resolve))}
 await worker?.close()
 s.close()
 rmSync(root,{recursive:true,force:true,maxRetries:3})
}
