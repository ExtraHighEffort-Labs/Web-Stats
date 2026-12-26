// Run once per minute on an independent host. Configuration is local only.
// The token on stdin grants write-only access to the listed check IDs.
import {readFileSync} from 'node:fs'
import {hostname,requireThat,integer} from '../src/core.mjs'
import {probePath} from '../src/monitor.mjs'

const {origin,targets}=JSON.parse(readFileSync(process.argv[2],'utf8'))
const secret=readFileSync(0,'utf8').trim()
const base=new URL(origin)
requireThat(origin===base.origin&&base.protocol==='https:'&&/^[\w-]{43}$/.test(secret),'Invalid observer configuration')
requireThat(Array.isArray(targets)&&targets.length>0&&targets.length<=50&&new Set(targets.map(t=>t.id)).size===targets.length,'Invalid target list')
const headers={'user-agent':'Web-Stats-Probe/1 external'}
const at=Date.now()
async function check({id,host,path}){
  integer(id,1,10000000)
  const url='https://'+hostname(host)+probePath(path)
  const start=performance.now()
  let code=0
  try{
    const response=await fetch(url,{method:'HEAD',headers,redirect:'manual',signal:AbortSignal.timeout(8000)})
    code=response.status
  }catch{}
  return {id,code,ms:Math.min(60000,Math.round(performance.now()-start))}
}
const samples=[]
for(let i=0;i<targets.length;i+=6)samples.push(...await Promise.all(targets.slice(i,i+6).map(check)))
let delivered=false,status=0
try{
  const response=await fetch(origin+'/api/v1/observer',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{...headers,'content-type':'application/json',authorization:'Bearer '+secret},body:JSON.stringify({at,samples})})
  status=response.status
  delivered=status===204
  await response.body?.cancel()
}catch{}
console.log(JSON.stringify({at,samples,delivered,status}))
if(!delivered)process.exitCode=1
