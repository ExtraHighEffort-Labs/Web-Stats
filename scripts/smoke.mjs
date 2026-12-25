import {spawn,execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import net from 'node:net'
import assert from 'node:assert/strict'

const home=mkdtempSync(join(tmpdir(),'ws-install-'))
const listen=net.createServer()
listen.listen(0,'127.0.0.1')
await once(listen,'listening')
const {port}=listen.address()
await new Promise(resolve=>listen.close(resolve))
const origin='http://127.0.0.1:'+port
const env={...process.env,WS_DATA:join(home,'workspace'),WS_BIND:'127.0.0.1',WS_PORT:String(port),WS_ORIGIN:origin,
 WS_RETENTION:'90',WS_ZONE:'UTC',WS_DEMO:'0',WS_CONFIG:'',WS_TRUST_PROXY:'0',WS_COUNTRY:'0',WS_LOG_DIR:join(home,'logs')}
const options={env,windowsHide:true,timeout:30000}
const cli=(...args)=>execFileSync(process.execPath,['src/cli.mjs',...args],{...options,encoding:'utf8'})
let service
async function stop(){
 if(!service||service.exitCode!==null||service.signalCode!==null)return
 const exit=once(service,'exit')
 service.kill('SIGTERM')
 await exit
}
async function serve(){
 service=spawn(process.execPath,['src/cli.mjs','serve'],{env,windowsHide:true,stdio:'ignore'})
 for(let i=0;i<100&&service.exitCode===null;i++){
  try{
   const res=await fetch(origin+'/healthz',{signal:AbortSignal.timeout(1000)})
   if(res.ok&&(await res.json()).ok)return
  }catch{}
  await wait(100)
 }
 throw Error('Local health check did not pass.')
}
const headers={Origin:origin,'Content-Type':'application/json'}
const post=(path,body,cookie)=>fetch(origin+path,{method:'POST',headers:{...headers,...(cookie?{cookie}:{})},body:JSON.stringify(body)})
const cookie=res=>res.headers.get('set-cookie').split(';')[0]
try{
 env.WS_CONFIG=resolve('collector.example.json')
 cli('validate')
 env.WS_CONFIG=''
 await serve()
 const welcome=cli('welcome')
 assert(welcome.includes(origin))
 const setup=welcome.match(/: ([A-Za-z0-9_-]{43})/)[1]
 execFileSync(process.execPath,['src/check.mjs'],options)
 const owner={login:'local_owner',password:randomUUID()}
 const first=await post('/api/setup',{...owner,code:setup})
 assert.equal(first.status,200)
 const session=cookie(first)
 const repeated=cli('welcome')
 assert(repeated.includes('Already configured')&&!repeated.includes('owner code'))
 const added=await post('/api/v1/sites',{host:'fixture.example',mode:'logs',privacy:'daily'},session)
 assert.equal(added.status,200)
 const date=new Date(Date.now()-86400000).toISOString().slice(0,10)
 const stamp=date.slice(8)+'/'+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(date.slice(5,7))-1]+'/'+date.slice(0,4)
 const line='192.0.2.1 - - ['+stamp+':12:00:00 +0000] "GET /docs?token=never_saved HTTP/1.1" 200 83 "-" "Mozilla/5.0 Chrome/136"\n'
 const log=join(home,'fixture.log')
 writeFileSync(log,line)
 cli('import','1',log)
 cli('import','1',log)
 cli('seal','1',date,'logs')
 const endpoint=origin+'/api/v1/report?site=1&from='+date+'&to='+date
 async function getReport(value){
   const response=await fetch(endpoint,{headers:{cookie:value}})
   assert.equal(response.status,200)
   const body=await response.json()
   assert.equal(body.stats.views,1)
   assert.equal(body.complete,true)
   assert.equal(body.synthetic,false)
   return body
 }
 const before=await getReport(session)
 const reader={site:1,login:'temporary_reader',password:randomUUID()}
 const create=await post('/api/v1/users',reader,session)
 assert.equal(create.status,200)
 const readerId=(await create.json()).id
 const snapshot=join(home,'backup.sqlite')
 cli('backup',snapshot)
 assert(!readFileSync(snapshot).includes('never_saved'))
 assert.equal((await post('/api/v1/revoke',{type:'user',id:readerId},session)).status,204)
 await stop()
 execFileSync(process.execPath,['src/cli.mjs','reset-password'],{...options,input:randomUUID()})
 env.WS_DATA=join(home,'recovered')
 cli('restore',snapshot)
 cli('upgrade')
 await serve()
 assert.equal((await fetch(endpoint,{headers:{cookie:session}})).status,401)
 assert.equal((await post('/api/login',owner)).status,401)
 assert.equal((await post('/api/login',reader)).status,401)
 assert.equal((await post('/api/setup',{...owner,code:setup})).status,403)
 const recoveryCode=cli('setup').match(/: ([A-Za-z0-9_-]{43})/)[1]
 owner.password=randomUUID()
 const second=await post('/api/setup',{...owner,code:recoveryCode})
 assert.equal(second.status,200)
 assert.equal((await post('/api/login',reader)).status,401)
 const access=await fetch(origin+'/api/v1/access',{headers:{cookie:cookie(second)}})
 assert.deepEqual(await access.json(),{tokens:[],users:[]})
 const restored=await getReport(cookie(second))
 for(const key of ['stats','traffic','timeline','measurement','groups'])assert.deepEqual(restored[key],before[key])
 await stop()
 const reset=randomUUID()
 execFileSync(process.execPath,['src/cli.mjs','reset-password'],{...options,input:reset})
 await serve()
 assert.equal((await post('/api/login',owner)).status,401)
 assert.equal((await post('/api/login',{...owner,password:reset})).status,200)
 console.log('PASS isolated install, health, account, CLI import/replay, coverage, online backup, restore, upgrade, report equivalence and password reset')
}finally{
 await stop()
 rmSync(home,{recursive:true,force:true,maxRetries:3})
}
