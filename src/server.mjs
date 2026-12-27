import http from 'node:http'
import {readFileSync} from 'node:fs'
import {isIP} from 'node:net'
import {hash,mac,token,passwordKey,same,requireThat,Problem,integer,dayString,timestamp,DAY,percentile} from './core.mjs'
import {transaction} from './store.mjs'
import {ingestChecks} from './insights.mjs'
import {eventFact} from './collect.mjs'
import {listSites,live,report,csv} from './reports.mjs'
import {sealDay,setRules,scheduleMaintenance,connection,setProbe} from './monitor.mjs'
import {importCost} from './costs.mjs'
import {downloadsReport} from './downloads.mjs'
import {readCatalog,nginxStatus,connectNginx} from './nginx.mjs'

const assets={
 '/':['index.html','text/html; charset=utf-8'],
 '/ui.js':['ui.js','text/javascript; charset=utf-8'],
 '/downloads.js':['downloads.js','text/javascript; charset=utf-8'],
 '/downloads.css':['downloads.css','text/css; charset=utf-8'],
 '/style.css':['style.css','text/css; charset=utf-8'],
 '/tracker.js':['tracker.js','text/javascript; charset=utf-8']
}
const clientFiles=new Map()
function publicFile(file){
  if(!clientFiles.has(file)){
    let body=readFileSync(new URL('../web/'+file,import.meta.url),'utf8')
    if(file==='tracker.js'){
      const vitals=readFileSync(new URL('../node_modules/web-vitals/dist/web-vitals.iife.js',import.meta.url),'utf8').split('//# sourceMappingURL')[0]
      body="(()=>{\n'use strict';\n"+vitals+'\n'+body+'\n})();'
    }
    clientFiles.set(file,body)
  }
  return clientFiles.get(file)
}
export function issueSetup(s,now=Date.now()){
  requireThat(!s.db.prepare('SELECT 1 FROM users LIMIT 1').get(),'Already configured')
  const code=token()
  transaction(s.db,()=>{s.set('setup',hash(code));s.set('setupExpires',now+900000)})
  return code
}
export async function createUser(s,login,password,site=null,setup=null,ownerSession=null,clock=Date.now){
  requireThat(typeof login==='string'&&/^[a-zA-Z0-9_-]{2,32}$/.test(login),'Use a short account name.')
  if(site!==null)s.site(integer(site,1,10000000))
  const salt=token(),key=await passwordKey(password,salt)
  return transaction(s.db,()=>{
    // Password derivation yields. Accept a reader grant only from a still-active owner.
    if(site!==null){
      const authorized=ownerSession&&s.db.prepare('SELECT 1 FROM sessions x JOIN users u ON x.user=u.id WHERE x.digest=? AND x.expires>? AND u.site IS NULL').get(ownerSession,clock())
      requireThat(authorized,'Owner session expired',401)
      s.site(site)
    }else{
      requireThat(setup&&same(s.meta('setup'),hash(setup.code))&&Number(s.meta('setupExpires'))>clock()&&!s.db.prepare('SELECT id FROM users').get(),'Setup code invalid or expired',403)
      s.db.exec("DELETE FROM meta WHERE k IN ('setup','setupExpires')")
    }
    requireThat(!s.db.prepare('SELECT id FROM users WHERE login=?').get(login),'Account already exists',409)
    return s.db.prepare('INSERT INTO users(login,salt,password,site) VALUES(?,?,?,?)').run(login,salt,key,site).lastInsertRowid
  })
}
export function authenticate(s,req,now){
  const auth=req.headers.authorization
  if(auth){
    const t=/^Bearer ([\w-]{43})$/.exec(auth)
    const row=t&&s.db.prepare('SELECT site,scope FROM tokens WHERE digest=? AND expires>?').get(hash(t[1]),now)
    requireThat(row,'Unauthorized',401)
    return {role:row.scope,site:row.site}
  }
  const id=/(?:^|;\s*)ws_session=([\w-]{43})(?:;|$)/.exec(req.headers.cookie||'')
  const row=id&&s.db.prepare('SELECT u.id,u.login,u.site,s.digest FROM sessions s JOIN users u ON u.id=s.user WHERE s.digest=? AND s.expires>?').get(hash(id[1]),now)
  requireThat(row,'Sign in first',401)
  return {...row,role:row.site===null?'owner':'read'}
}
export function accessToken(s,id,scope,days,now){
  s.site(integer(id,1,10000000))
  requireThat(['read','ingest'].includes(scope),'Use read or ingest')
  const secret=token()
  const result=s.db.prepare('INSERT INTO tokens(digest,site,scope,expires) VALUES(?,?,?,?)').run(hash(secret),id,scope,now+integer(days,1,365)*DAY)
  return {id:result.lastInsertRowid,secret}
}
async function jsonInput(req,limit=16384,collection=false){
  const type=(req.headers['content-type']||'').split(';')[0]
  requireThat(type==='application/json'||collection&&type==='text/plain','Expected JSON',415)
  const chunks=[]
  let size=0
  for await(const chunk of req){
    size+=chunk.length
    requireThat(size<=limit,'Payload too large',413)
    chunks.push(chunk)
  }
  let data
  try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw new Problem('Invalid JSON')}
  requireThat(data&&typeof data==='object'&&!Array.isArray(data))
  return data
}
// Per-service key, separate budgets and bounded lifetime even when the site goes quiet.
export function rateLimits(now,capacity=10000){
  const key=token()
  const pools={auth:new Map(),collect:new Map(),report:new Map(),observer:new Map()}
  function sweep(t=now()){
    let removed=0
    for(const pool of Object.values(pools)){
      for(const [id,bucket] of pool)if(bucket.until<=t){pool.delete(id);removed++}
    }
    return removed
  }
  function allow(kind,identity,count,period){
    const pool=pools[kind]
    const id=mac(key,kind+':'+identity)
    const t=now()
    let row=pool.get(id)
    if(!row||row.until<=t){
      if(pool.size>=capacity)sweep(t)
      requireThat(pool.size<capacity,'Busy',429)
      row={until:t+period,n:0};pool.set(id,row)
    }
    requireThat(++row.n<=count,'Try again later',429)
  }
  return {allow,sweep}
}

export function httpService(s,{origin,frameOrigin,now=Date.now,proxy=false,geo=false,browserHosts=[],sources=[],catalog,readReport,ready=()=>true}={}){
  const base=new URL(origin)
  requireThat(base.origin===origin&&['http:','https:'].includes(base.protocol),'Configure an exact origin without a trailing slash.')
  requireThat(base.protocol==='https:'||['localhost','127.0.0.1','[::1]'].includes(base.hostname),'Use HTTPS outside loopback.')
  const tls=base.protocol==='https:'
  if(frameOrigin!==undefined){
    requireThat(tls&&/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(frameOrigin)&&URL.canParse(frameOrigin)&&
      new URL(frameOrigin).origin===frameOrigin,'Use one exact HTTPS embedding origin and serve over HTTPS.')
  }
  const policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors "
  // Bounded process-local observations. No request contents or identifiers.
  const started=now(),durations=[]
  let failures=0,lastFailure=null
  const db=s.db
  const cookie=(key,max)=>'ws_session='+key+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+max+(tls?'; Secure':'')
  const {allow,sweep}=rateLimits(now)
  let busy=0
  async function passwordJob(fn){
    requireThat(busy<2,'Try again later',429)
    busy++
    try{return await fn()}finally{busy--}
  }
  async function handle(req,res){
    const send=(status,data,type='application/json; charset=utf-8')=>{
      res.writeHead(status,{'Content-Type':type})
      res.end(req.method==='HEAD'||status===204?undefined:Buffer.isBuffer(data)||typeof data==='string'?data:JSON.stringify(data))
    }
    const ok=data=>send(200,data)
    const current=now()
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Content-Security-Policy',policy+"'none'")
    requireThat(req.headers.host===base.host&&!req.url.startsWith('//')&&req.url.length<=4096,'Invalid host or URL',400)
    const url=new URL(req.url,origin)
    requireThat(url.origin===origin)
    const path=url.pathname,query=Object.fromEntries(url.searchParams)
    const post=req.method==='POST',get=req.method==='GET'||req.method==='HEAD'
    if(get&&Object.hasOwn(assets,path)){
      const [file,type]=assets[path]
      if(path==='/'&&frameOrigin){
        res.removeHeader('X-Frame-Options')
        res.setHeader('Content-Security-Policy',policy+frameOrigin)
      }
      if(path==='/tracker.js'){res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Cross-Origin-Resource-Policy','cross-origin')}
      return send(200,publicFile(file),type)
    }
    if(get&&path==='/healthz')return ok({ok:db.prepare('SELECT count(*) n FROM meta').get().n>0})
    if(get&&path==='/readyz'){
      const healthy=ready(current)
      return send(healthy?200:503,{ok:healthy})
    }
    const remote=proxy?req.headers['x-real-ip']:req.socket.remoteAddress
    const ip=isIP(remote)?remote:''
    if(path.startsWith('/collect/')){
      requireThat(/^\/collect\/[1-9][0-9]{0,6}$/.test(path),'Unknown collection route',404)
      requireThat(post,'POST required',405)
      requireThat(!s.demo,'Demo is isolated',403)
      if(req.headers['sec-gpc']==='1'||req.headers.dnt==='1')return send(204)
      const id=Number(path.split('/').at(-1))
      requireThat(Number.isSafeInteger(id))
      const site=s.site(id)
      requireThat(req.headers.origin==='https://'+site.host,'Origin not registered',403)
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin)
      res.setHeader('Vary','Origin')
      allow('collect',id+':'+ip,600,60000)
      const data=await jsonInput(req,4096,true)
      // Only use a client address confirmed by an explicitly trusted, header-rewriting proxy.
      const fact=eventFact(s,site,data,{ip:proxy?ip:'',ua:req.headers['user-agent'],country:proxy&&geo?req.headers['x-country-code']:null},current)
      s.write(fact)
      return send(204)
    }
    requireThat(get||post,'Unsupported method',405)
    if(post){
      const browser=req.headers.origin
      requireThat(browser===origin||(!browser&&req.headers.authorization&&!req.headers.cookie),'Origin mismatch',403)
    }
    if(path==='/api/v1/observer'&&post){
      requireThat(!req.headers.cookie&&!req.headers.origin,'Observer credentials only',403)
      allow('observer',ip,20,60000)
      ingestChecks(s,req.headers.authorization,await jsonInput(req),current)
      return send(204)
    }
    if(path==='/api/status'&&get)return ok({setup:!db.prepare('SELECT 1 FROM users LIMIT 1').get(),synthetic:s.demo})
    if(post&&(path==='/api/setup'||path==='/api/login')){
      allow('auth',ip,12,300000)
      const input=await jsonInput(req,2048)
      const {login,password}=input
      requireThat(typeof login==='string'&&typeof password==='string','Invalid credentials',401)
      let id
      if(path==='/api/setup'){
        requireThat(typeof input.code==='string'&&same(s.meta('setup'),hash(input.code))&&Number(s.meta('setupExpires'))>current,'Invalid or expired setup code',403)
        id=await passwordJob(()=>createUser(s,login,password,null,{code:input.code},null,now))
      }else{
        const user=db.prepare('SELECT * FROM users WHERE login=?').get(login)
        const key=await passwordJob(()=>passwordKey(password,user?.salt??s.secret))
        requireThat(user&&same(user.password,key)&&db.prepare('SELECT 1 FROM users WHERE id=? AND password=?').get(user.id,key),'Invalid credentials',401)
        id=user.id
      }
      const session=token()
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(session),id,current+12*3600000)
      res.setHeader('Set-Cookie',cookie(session,43200))
      return ok({ok:true})
    }
    const auth=authenticate(s,req,current)
    const owner=auth.role==='owner'
    if(path==='/api/logout'&&post){
      requireThat(auth.digest&&!req.headers.authorization,'Use a session for logout',403)
      db.prepare('DELETE FROM sessions WHERE digest=?').run(auth.digest)
      res.setHeader('Set-Cookie',cookie('',0))
      return send(204)
    }
    if(get){
      requireThat(auth.role!=='ingest','Write-only credential',403)
      if(path==='/api/v1/diagnostics'){
        requireThat(owner,'Owner only',403)
        return ok({started,at:current,ready:ready(current),failures,lastFailure,
          reports:{n:durations.length,p50:percentile(durations,.5),p95:percentile(durations,.95),slow:durations.filter(ms=>ms>=500).length}})
      }
      if(path==='/api/v1/sites')return ok({sites:listSites(s,auth.site,browserHosts),nginx:!!catalog&&owner&&!s.demo,browserAddress:proxy||s.demo,role:auth.role,login:auth.login,zone:s.cal.zone,today:s.cal.day(current),synthetic:s.demo})
      if(path==='/api/v1/nginx'){
        requireThat(owner&&!s.demo,'Owner only outside the demo',403)
        allow('report',auth.digest,120,60000)
        return ok(nginxStatus(s,readCatalog(catalog),sources))
      }
      if(path==='/api/v1/connection'){
        requireThat(owner&&!s.demo,'Only available to the workspace owner outside the demo.',403)
        allow('report',auth.digest,120,60000)
        return ok(connection(s,s.site(integer(Number(query.site),1,10000000)),sources,current))
      }
      if(path==='/api/v1/alerts'){
        const site=query.site&&query.site!=='all'?integer(Number(query.site),1,10000000):auth.site
        requireThat(!auth.site||auth.site===site,'Website not found',404)
        if(site)s.site(site)
        const after=integer(Number(query.after??0),0,Number.MAX_SAFE_INTEGER)
        const transitions=db.prepare(`SELECT d.sequence,d.at,d.phase,i.id,i.site,i.kind,i.detail
          FROM deliveries d JOIN incidents i ON i.id=d.incident
          WHERE d.sequence>? AND (? IS NULL OR i.site=?) ORDER BY d.sequence LIMIT 100`).all(after,site,site)
        return ok({transitions,next:transitions.at(-1)?.sequence??after,synthetic:s.demo})
      }
      if(path==='/api/v1/downloads'){
        allow('report',auth.digest||req.headers.authorization,120,60000)
        const result=readReport?await readReport(auth.site,query,current,'downloads'):downloadsReport(s,auth.site,query,current)
        authenticate(s,req,now())
        return ok(result)
      }
      if(path==='/api/v1/live')return ok(live(s,auth.site,query.site,current,query.audience))
      if(path==='/api/v1/report'||path==='/api/v1/export'){
        allow('report',auth.digest||req.headers.authorization,120,60000)
        const before=performance.now()
        const result=readReport?await readReport(auth.site,query,current):report(s,auth.site,query,current)
        // Access may have been revoked while the report waited in the worker queue.
        authenticate(s,req,now())
        const duration=performance.now()-before
        res.setHeader('Server-Timing','report;dur='+duration.toFixed(2))
        if(durations.length===128)durations.shift()
        durations.push(duration)
        if(path.endsWith('/export')){
          const format=query.format||'json'
          requireThat(['json','csv'].includes(format))
          res.setHeader('Content-Disposition','attachment; filename="web-stats-'+result.dates.to+'.'+format+'"')
          if(format==='csv')return send(200,csv(result),'text/csv; charset=utf-8')
        }
        return ok(result)
      }
      if(path==='/api/v1/access'){
        requireThat(owner,'Owner only',403)
        return ok({tokens:db.prepare('SELECT id,site,scope,expires FROM tokens').all(),users:db.prepare('SELECT id,login,site FROM users WHERE site IS NOT NULL').all()})
      }
      throw new Problem('Not found',404)
    }
    requireThat(owner||auth.role==='ingest'&&['/api/v1/events','/api/v1/deployments','/api/v1/coverage'].includes(path),'Permission denied',403)
    if(s.demo)requireThat(!['/api/v1/events','/api/v1/deployments','/api/v1/coverage','/api/v1/costwire'].includes(path),'Demo is isolated',403)
    const data=await jsonInput(req,path==='/api/v1/costwire'?2097152:16384)
    authenticate(s,req,now())
    if(path==='/api/v1/nginx'){
      requireThat(owner&&!s.demo,'Owner only outside the demo',403)
      return ok(connectNginx(s,readCatalog(catalog),sources,data,current))
    }
    if(path==='/api/v1/sites'){
      requireThat(!s.demo,'Use a non-demo installation to add websites.')
      return ok(s.add(data,current))
    }
    if(path==='/api/v1/users'){
      const site=integer(data.site,1,10000000)
      return ok({id:await passwordJob(()=>createUser(s,data.login,data.password,site,null,auth.digest,now))})
    }
    if(path==='/api/v1/tokens')return ok(accessToken(s,data.site,data.scope,data.days,current))
    if(path==='/api/v1/revoke'){
      const id=integer(data.id,1,10000000)
      if(data.type==='user')db.prepare('DELETE FROM users WHERE id=? AND site IS NOT NULL').run(id)
      else if(data.type==='token')db.prepare('DELETE FROM tokens WHERE id=?').run(id)
      else throw new Problem('Invalid credential type')
      return send(204)
    }
    const id=integer(data.site,1,10000000)
    requireThat(owner||auth.site===id,'Wrong site',403)
    const site=s.site(id)
    switch(path){
      case '/api/v1/monitor':
        setProbe(s,id,sources,data,current)
        return ok(connection(s,site,sources,now()))
      case '/api/v1/configure':return ok(s.configure(id,data,current))
      case '/api/v1/events':return ok({accepted:s.write(eventFact(s,site,data,{server:true},current))})
      case '/api/v1/coverage':
        if(data.reopen===true){
          requireThat(owner,'Owner only',403)
          const day=dayString(data.day)
          requireThat(['logs','browser'].includes(data.source)&&day<s.cal.day(now())&&
            (data.source===site.mode||site.mode==='both'),'Choose a closed day and a configured source.')
          db.prepare('INSERT OR REPLACE INTO coverage VALUES(?,?,?,0)').run(id,day,data.source)
        }else{
          requireThat(typeof data.source==='string','Invalid source')
          const day=dayString(data.day)
          requireThat(owner||!db.prepare('SELECT 1 FROM coverage WHERE site=? AND day=? AND source=? AND complete=0').get(id,day,data.source),'An owner must clear a manual hold',403)
          sealDay(s,id,day,data.source,current,data.expected)
        }
        break
      case '/api/v1/maintenance':
        if(data.cancel!==undefined){
          requireThat(db.prepare('DELETE FROM maintenance WHERE id=? AND site=? AND start>?').run(integer(data.cancel,1,Number.MAX_SAFE_INTEGER),id,current).changes,'Only future maintenance can be cancelled.',409)
        }else scheduleMaintenance(s,id,data,current)
        break
      case '/api/v1/rules':setRules(s,id,data);break
      case '/api/v1/ack':
        requireThat(db.prepare('UPDATE incidents SET ack=? WHERE id=? AND site=? AND recovered IS NULL').run(data.reopen?null:current,integer(data.id,1,Number.MAX_SAFE_INTEGER),id).changes,'Incident not open',409);break
      case '/api/v1/deployments':{
        const at=timestamp(data.at,current,s.retention)
        requireThat(typeof data.version==='string'&&/^[a-zA-Z0-9][A-Za-z0-9._-]{0,39}$/.test(data.version),'Invalid version label')
        const prev=db.prepare('SELECT version FROM deployments WHERE site=? AND at=?').get(id,at)
        requireThat(!prev||prev.version===data.version,'Conflicting deployment marker',409)
        if(!prev)db.prepare('INSERT INTO deployments VALUES(?,?,?)').run(id,at,data.version)
        break
      }
      case '/api/v1/costwire':importCost(s,id,data,current);break
      default:throw new Problem('Not found',404)
    }
    return send(204)
  }
  const server=http.createServer({requestTimeout:15000,headersTimeout:8000,maxHeaderSize:16384},(req,res)=>{
    res.once('finish',()=>{
      if(res.statusCode>=500){failures++;lastFailure=now()}
    })
    handle(req,res).catch(error=>{
      if(res.headersSent)return res.destroy()
      const known=error instanceof Problem
      res.writeHead(known?error.status:500,{'Content-Type':'application/json','Cache-Control':'no-store'})
      res.end(JSON.stringify({error:known?error.message:'Request failed'}))
    })
  })
  const expiry=setInterval(sweep,30000)
  expiry.unref()
  server.once('close',()=>clearInterval(expiry))
  server.setTimeout(20000)
  return server
}
