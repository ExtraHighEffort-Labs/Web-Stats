import {tmpdir,cpus,platform,release} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,rmSync,appendFileSync,statSync} from 'node:fs'
import assert from 'node:assert/strict'
import {database} from '../src/store.mjs'
import {importLog} from '../src/collect.mjs'
import {report} from '../src/reports.mjs'
import {DAY,percentile} from '../src/core.mjs'
const count=Number(process.argv[2]||10000)
assert([10000,100000,1000000].includes(count))
const dir=mkdtempSync(join(tmpdir(),'ws-bench-'))
const db=join(dir,'test.sqlite'),path=join(dir,'site.log')
const s=database(db)
const start=Date.UTC(2025,0,1),now=start+7*DAY
try{
  s.add({host:'bench.example',privacy:'daily',mode:'logs'},start)
  let chunk=''
  for(let i=0;i<count;i++){
    const date=new Date(start+Math.floor(i*(6*DAY)/count)).toISOString()
    const stamp=date.slice(8,10)+'/Jan/2025:'+date.slice(11,19)+' +0000'
    chunk+='192.0.2.'+(i%250+1)+' - - ['+stamp+'] "GET /about HTTP/1.1" 200 1200 "-" "Mozilla/5.0 Chrome/130"\n'
    if((i+1)%1000===0){appendFileSync(path,chunk);chunk=''}
  }
  const before=performance.now()
  const cold=await importLog(s,1,path,{now})
  const imported=performance.now()
  const warm=await importLog(s,1,path,{now})
  const replay=performance.now()
  assert.equal(cold.inserted,count)
  assert.equal(warm.inserted,0)
  const times=[]
  for(let i=0;i<5;i++){
    const mark=performance.now()
    const result=report(s,null,{from:'2025-01-01',to:'2025-01-06'},now)
    times.push(Math.round(performance.now()-mark))
    assert.equal(result.stats.views,count)
    assert.equal(result.stats.visitors,1500)
  }
  s.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  console.log(JSON.stringify({node:process.version,cpu:cpus()[0].model,system:platform()+' '+release(),count,bytes:statSync(path).size,coldMs:Math.round(imported-before),warmMs:Math.round(replay-imported),queryMs:times,p50:percentile(times,.5),p95:percentile(times,.95),peakKiB:process.resourceUsage().maxRSS,dbBytes:statSync(db).size}))
}finally{s.close();rmSync(dir,{recursive:true,force:true})}
