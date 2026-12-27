import http from 'node:http'
import {isIP} from 'node:net'
import {pipeline} from 'node:stream/promises'
import {join} from 'node:path'
import {requireThat as check,Problem,token,mac,integer} from './core.mjs'
import {eventFact,classify} from './collect.mjs'
import {transaction} from './store.mjs'
import {record,saveInfo,info,downloadJobs,monthUsage,addUsage} from './downloads.mjs'
import {releaseCache,readConfiguration,matchAsset,publicConfig} from './releases.mjs'

const windowMs=1800000,opaque=/^[a-f0-9]{32}$/
const actions={view:'views',demo:'demos',copy:'copies',click:'clicks'}
const purposes={agent:'Agent-assisted',update:'Update',ci:'CI/CD',internal:'Internal test',new:'New download'}
function evidence(ua,intent){
 if(/github-actions|gitlab-runner|jenkins|circleci|azure-pipelines/i.test(ua))return 'CI/CD'
 if(/webstats-internal-test/i.test(ua))return 'Internal test'
 if(/webstats-agent|codex-cli|claude-code/i.test(ua))return 'Agent-assisted'
 if(/webstats-updater|electron-updater|sparkle\//i.test(ua))return 'Update'
 if(['internal','ci','agent','update'].includes(intent))return purposes[intent]
 if(['declared','verified','suspected','monitor'].includes(classify(ua,'',0)[0]))return 'Suspected bot'
 return Object.hasOwn(purposes,intent)?purposes[intent]:'Unknown'
}
function parseRange(value,size){
 if(value===undefined)return [0,size-1]
 const m=/^bytes=(\d{0,16})-(\d{0,16})$/.exec(value)
 if(!m||(!m[1]&&!m[2]))return
 const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
 const end=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1
 if(start<=end)return [start,end]
}
// Half-open intervals. Overlaps and repeated bytes contribute to egress, never to coverage twice.
function merge(parts,lo,hi){
 const result=[]
 for(const [a,b] of [...parts,[lo,hi]].sort((l,r)=>l[0]-r[0])){
  const prev=result.at(-1)
  if(prev&&prev[1]>=a)prev[1]=Math.max(prev[1],b)
  else result.push([a,b])
 }
 return result
}
async function input(req){
 check(req.headers['content-type']?.split(';')[0]==='text/plain','Expected text/plain',415)
 const chunks=[]
 let length=0
 for await(const b of req){length+=b.length;check(length<=2048,'Payload too large',413);chunks.push(b)}
 let data
 try{data=JSON.parse(Buffer.concat(chunks).toString())}catch{}
 check(data&&Object.hasOwn(actions,data.action)&&typeof data.action==='string')
 return data
}
export function deliveryService(s,cfg,cache,{proxy=false,geo=false,clock=Date.now}={}){
 const site=s.sites().find(a=>a.host===cfg.host)
 check(site&&!s.demo&&site.mode!=='logs','Connect a browser website first, outside demo mode.')
 const id=site.id,estimates=site.privacy==='daily',base=new URL(cfg.origin)
 const memory=new Map(),secret=token()
 let active=0,reserved=0
 const current=()=>{const row=s.site(id);check(row.host===cfg.host,'Site changed',503);return row}
 saveInfo(s,id,'','profile',{...publicConfig(cfg),monthlyBytes:cfg.monthlyBytes})
 function expire(){
  const now=clock()
  for(const [key,r] of memory)if(r.until<=now)memory.delete(key)
 }
 function entry(key,init,ttl=windowMs){
  const row=memory.get(key),now=clock()
  if(row&&row.until>now)return row
  if(!init)return
  check(memory.size<30000,'Busy',429)
  const next={...init(),until:now+ttl}
  memory.set(key,next)
  return next
 }
 function event(currentSite,data,ua,country,now){
  const p=cfg.products.find(x=>x.id===data.product)
  check(p||data.product==='landing'&&['view','copy'].includes(data.action))
  const source=Object.hasOwn(cfg.sources,data.source)&&typeof data.source==='string'?data.source:'Unknown'
  const campaign=currentSite.campaigns.includes(data.campaign)?data.campaign:'Unknown'
  const medium=['organic','referral','social','paid','cpc','email'].includes(data.medium)?data.medium:'Unknown'
  const channel=['paid','cpc'].includes(medium)?'Paid':medium==='organic'?'Organic':'Unknown'
  const key=estimates&&typeof data.journey==='string'&&opaque.test(data.journey)?mac(secret,'journey:'+data.journey):null
  const day=s.cal.day(now),product=p?.id||'landing'
  const init=()=>({first:{source,campaign,medium,channel,landing:product},path:new Map()})
  const journey=key?entry(key,init):init()
  const dims={...journey.first,product,country,purpose:evidence(ua)}
  const counts={[actions[data.action]]:1}
  const browser=key&&dims.purpose==='Unknown'
  if(browser&&p&&data.action==='view'&&!journey.path.has(product)){
   counts.visitors=1
   journey.path.set(product,{day,dims,clicked:false,converted:false})
  }
  const step=browser&&journey.path.get(product)
  if(data.action==='click'){
   if(step&&!step.clicked){record(s,id,step.day,step.dims,{clicked:1});step.clicked=true}
   if(key&&typeof data.ticket==='string'&&opaque.test(data.ticket)&&p&&typeof data.version==='string'&&typeof data.name==='string'&&matchAsset(p,data.version,data.name)){
    entry('ticket:'+data.ticket,()=>({key,step,dims,version:data.version,name:data.name}),Math.min(windowMs,journey.until-now))
   }
  }
  record(s,id,day,dims,counts)
  // Mirror only configured action names into ordinary Pages / Events, without a persistent visitor key.
  const name={click:'download_click',copy:'setup_copy',demo:'demo_engage'}[data.action]
  if(!name||currentSite.events.includes(name)){
   const fact=eventFact(s,currentSite,{kind:name?'event':'view',name,id:token(),path:p?p.path.slice(0,-1):'/',campaign:dims.campaign},{ua,country},now)
   fact.src=dims.source
   s.write(fact)
  }
 }
 async function handle(req,res){
  const now=clock(),day=s.cal.day(now)
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'")
  check(req.headers.host===base.host&&req.url.length<=512&&req.url.startsWith('/')&&!req.url.startsWith('//'))
  const url=new URL(req.url,base)
  check(url.origin===base.origin)
  const ip=proxy?req.headers['x-real-ip']:req.socket.remoteAddress
  check(isIP(ip),'Missing address',400)
  const ua=String(req.headers['user-agent']||'').slice(0,512)
  const country=proxy&&geo&&/^[A-Z]{2}$/.test(req.headers['x-country-code'])?req.headers['x-country-code']:s.country?.(ip)||'Unknown'
  const exclude=req.headers.dnt==='1'||req.headers['sec-gpc']==='1'
  const send=(status,headers={})=>{res.writeHead(status,headers);res.end()}
  if(url.pathname==='/readyz'&&req.method==='GET'){
   current()
   const state=info(s,id,'','sync')
   return send(state&&!state.errors.length&&now-state.at<10800000?204:503)
  }
  const budget=entry(mac(secret,'rate:'+ip),()=>({hits:0}),60000)
  check(++budget.hits<=360,'Rate limited',429)
  const registered=current()
  if(url.pathname==='/events'){
   check(req.method==='POST'&&req.headers.origin==='https://'+site.host,'Unregistered origin',403)
   res.setHeader('Access-Control-Allow-Origin',req.headers.origin);res.setHeader('Vary','Origin')
   if(!exclude){
    const data=await input(req)
    transaction(s.db,()=>event(registered,data,ua,country,now))
   }
   return send(204)
  }
  const parts=/^\/files\/([a-z0-9_-]+)\/([\w.+-]+)\/([\w.+-]+)$/.exec(url.pathname)
  check(parts&&['GET','HEAD'].includes(req.method),'Unknown route',404)
  const [,product,version,name]=parts,p=cfg.products.find(x=>x.id===product)
  const spec=p&&matchAsset(p,version,name)
  check(spec,'Unknown file',404)
  const head=req.method==='HEAD',t=url.searchParams.get('t')
  const hit=estimates&&!exclude&&opaque.test(t)&&entry('ticket:'+t)
  const ticket=hit&&hit.dims.product===product&&hit.name===name&&hit.version===version?hit:null
  const dims={...ticket?.dims,product,version,os:spec.os,country,purpose:evidence(ua,req.headers['x-webstats-purpose'])}
  const log=values=>{if(!head&&!exclude)record(s,id,day,dims,values)}
  let a
  try{a=await cache.acquire(product,version,name)}
  catch(e){log({requests:1,failed:1});throw e}
  const redirect=()=>{
   if(!a.handle)dims.version='Unknown'
   log({redirects:1});send(302,{Location:a.fallback})
  }
  if(!a.handle)return redirect()
  let allocated=0
  try{
   if(exclude)return redirect()
   const etag='"'+a.sha+'"'
   const range=head||req.headers['if-range']&&req.headers['if-range']!==etag?undefined:req.headers.range
   const span=parseRange(range,a.size)
   const headers={'Accept-Ranges':'bytes','ETag':etag,'Content-Type':'application/octet-stream',
    'Content-Disposition':'attachment; filename="'+name+'"'}
   if(!span){log({requests:1,failed:1});return send(416,{...headers,'Content-Range':'bytes */'+a.size})}
   const [start,end]=span,length=end-start+1
   headers['Content-Length']=length
   if(head)return send(200,headers)
   if(range)headers['Content-Range']='bytes '+start+'-'+end+'/'+a.size
   const month=monthUsage(s,id,day)
   if(active>=cfg.concurrency||month+reserved+length>cfg.monthlyBytes)return redirect()
   // Network fallback is a short-lived, process-keyed estimate scoped to this service only.
   const identity=estimates?(ticket?.key||mac(secret,[ip,ua,dims.purpose].join('\n'))):
    (opaque.test(t)?mac(secret,'transfer:'+t):token())
   const key=mac(secret,[identity,product,version,name,a.sha].join('/'))
   const row=entry(key,()=>({day,dims,parts:[],attempts:0,complete:false}))
   const unique=estimates?entry('unique:'+product+':'+identity,()=>({seen:false})):{seen:true}
   const retry=row.attempts>0&&(row.complete||!range||row.parts.some(([lo,hi])=>lo<=start&&start<hi))
   const resume=!!range&&!row.complete&&row.attempts>0&&!retry
   log({starts:+!row.attempts,requests:1,ranges:+!!range,retries:+retry,resumed:+resume})
   row.attempts++
   active++;allocated=length;reserved+=length
   const socket=req.socket
   res.writeHead(range?206:200,headers);res.flushHeaders()
   const before=socket.bytesWritten
   let finished=false
   try{
    await pipeline(a.handle.createReadStream({start,end,autoClose:false}),res)
    finished=res.writableFinished&&socket.bytesWritten-before===length
   }catch{res.destroy()}
   const bytes=finished?length:Math.max(0,Math.min(length,socket.bytesWritten-before))
   // Never infer a successful response from a close. A later successful range must fill the union.
   const written=finished?length:Math.min(bytes,length-1)
   if(written>0){
    const union=merge(row.parts,start,start+written)
    if(union.length<=128)row.parts=union
   }
   const covered=row.parts.length===1&&row.parts[0][0]===0&&row.parts[0][1]===a.size
   const complete=finished&&covered&&!row.complete
   transaction(s.db,()=>{
    log({bytes,failed:+!finished,interrupted:+!finished,duplicates:+(finished&&row.complete)})
    addUsage(s,id,day,bytes)
    if(!complete)return
    record(s,id,row.day,row.dims,{completed:1,uniques:+(estimates&&!unique.seen)})
    row.complete=unique.seen=true
    if(ticket?.step?.clicked&&!ticket.step.converted&&['Unknown','New download'].includes(dims.purpose)){
     record(s,id,ticket.step.day,ticket.step.dims,{converted:1})
     ticket.step.converted=true
    }
   })
  }finally{
   if(allocated){active--;reserved-=allocated}
   await a.close()
  }
 }
 const server=http.createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},(req,res)=>{
  handle(req,res).catch(e=>{
   if(res.headersSent)return res.destroy()
   res.writeHead(e instanceof Problem?e.status:503,{'Cache-Control':'no-store'});res.end()
  })
 })
 server.setTimeout(60000)
 const timer=setInterval(expire,30000);timer.unref()
 server.once('close',()=>clearInterval(timer))
 return server
}

export async function startDelivery(s,dir,env,options={}){
 const port=integer(Number(env.WS_DELIVERY_PORT||4318),1,65535)
 const cfg=readConfiguration(env.WS_DISTRIBUTION)
 const cache=await releaseCache(cfg,join(dir,'release-cache'),options)
 const srv=deliveryService(s,cfg,cache,{proxy:env.WS_TRUST_PROXY==='1',geo:env.WS_COUNTRY==='1'})
 const {id}=s.sites().find(x=>x.host===cfg.host)
 saveInfo(s,id,'','sync',{at:0,errors:cfg.products.map(p=>p.id),limit:cfg.cacheBytes})
 let closing=false,refreshing,next=0
 function tick(){
  const now=Date.now()
  try{
   s.site(id)
   downloadJobs(s,id,now,cfg.monthlyBytes)
   if(now>=next&&!refreshing){
    next=now+3600000
    refreshing=cache.refresh().then(({assets,...state})=>{
     if(closing)return
     transaction(s.db,()=>{
      saveInfo(s,id,'','sync',state)
      saveInfo(s,id,s.cal.day(state.at),'github',assets)
     })
    }).catch(()=>{
     console.error('Release discovery failed. Check cache and configuration.')
     if(!closing)saveInfo(s,id,'','sync',{at:Date.now(),errors:cfg.products.map(p=>p.id),limit:cfg.cacheBytes})
    }).finally(()=>{refreshing=null})
   }
  }catch{console.error('Delivery accounting unavailable. Check website configuration.')}
 }
 const timer=setInterval(tick,60000)
 const stop=()=>{
  if(closing)return
  closing=true;clearInterval(timer)
  process.off('SIGINT',stop);process.off('SIGTERM',stop)
  srv.close(async()=>{await refreshing;s.close()})
 }
 srv.on('error',()=>{console.error('Delivery listener failed.');process.exitCode=1;stop()})
 srv.listen(port,'127.0.0.1',tick)
 process.once('SIGINT',stop);process.once('SIGTERM',stop)
 return {srv,stop}
}
