import {BlockList,isIP} from 'node:net'
import {createGunzip} from 'node:zlib'
import {open} from 'node:fs/promises'
import {constants,createReadStream,fstatSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {basename} from 'node:path'
import {mac,requireThat,timestamp,DAY} from './core.mjs'
import {transaction} from './store.mjs'

const agents=[
 [/googlebot|google-inspectiontool/i,'Googlebot'],[/bingbot/i,'Bingbot'],
 [/gptbot|chatgpt-user|oai-searchbot/i,'OpenAI'],[/claudebot|claude-user/i,'Anthropic'],
 [/perplexitybot/i,'Perplexity'],[/facebookexternalhit|twitterbot|slackbot/i,'Link preview'],
 [/spider|crawler|bot\b|slurp/i,'Other crawler']
]
export function vendorRanges(rows=[]){
  requireThat(Array.isArray(rows)&&rows.length<=20000,'Invalid vendor data')
  return rows.map(({vendor,cidr,expires})=>{
    requireThat(agents.slice(0,5).some(a=>a[1]===vendor)&&typeof cidr==='string'&&Number.isFinite(Date.parse(expires)),'Invalid vendor range')
    const [address,n]=cidr.split('/'),family=isIP(address)===6?'ipv6':'ipv4'
    requireThat(isIP(address)&&/^\d+$/.test(n)&&Number(n)>0,'Invalid network')
    const list=new BlockList()
    list.addSubnet(address,Number(n),family)
    return {list,vendor,expires:Date.parse(expires)}
  })
}
export function classify(ua,address,at,ranges=[]){
  const agent=agents.find(([re])=>re.test(ua))?.[1]
  if(agent){
    const family=isIP(address)===6?'ipv6':'ipv4'
    const verified=!!isIP(address)&&ranges.some(r=>r.vendor===agent&&at<r.expires&&Date.now()<r.expires&&r.list.check(address,family))
    return [verified?'verified':'declared',agent]
  }
  if(/web-stats-probe|kube-probe|uptimerobot|prometheus|pingdom/i.test(ua))return ['monitor','Monitor signature']
  if(/HeadlessChrome|phantomjs|python-requests|curl\/|wget\/|go-http-client|selenium|scrapy/i.test(ua))return ['suspected','Automation signature']
  if(/(?:chrome|chromium|crios|safari|firefox|fxios|edg|opr)\//i.test(ua)&&/Mozilla\//i.test(ua))return ['likely','Browser signature']
  return ['unknown','No matching signal']
}
// Only a known first segment and a depth marker can leave the page.
// Keep this function identical in the standalone tracker and the collector.
function discovered(raw){
  if(!raw.startsWith('/')||raw.length>1000)return '(other)'
  const [,key,...more]=raw.toLowerCase().split('/')
  if(key===''&&!more.length)return '/'
  if(!/^(about|about-us|api|app|articles?|blog|book|booking|careers|cart|categories|changelog|compare|contact|contact-us|dashboard|demo|docs|download|faq|features|fleet|gallery|guides|health|help|home|inventory|jobs|learn|login|map|models|news|offers|overview|plans|portfolio|posts?|pricing|privacy|products?|projects|quote|register|releases|reports|resources|search|services|settings|shop|sign-in|signup|status|support|teams|terms|tools|vehicles|welcome|work)$/.test(key))return '(other)'
  return '/'+key+(more.some(Boolean)?'/:id':'')
}
export function route(input,patterns,discover=false){
  const raw=typeof input==='string'?input.split(/[?#]/,1)[0]:''
  if(!raw.startsWith('/')||raw.length>1000)return '(other)'
  const parts=raw.split('/')
  for(const pattern of patterns){
    const pieces=pattern.split('/')
    if(pieces.length===parts.length&&pieces.every((p,i)=>p===':id'?!!parts[i]:p===parts[i]))return pattern
  }
  return discover?discovered(raw):'(other)'
}
function source(url,site){
  if(!url||url==='-')return 'Direct / unknown'
  try{
    const u=new URL(url)
    if(!['http:','https:'].includes(u.protocol))return 'Other referrals'
    const host=u.hostname.replace(/^www\./,'')
    if(host===site.host||host===site.host.replace(/^www\./,''))return 'Internal'
    if(site.referrers.includes(host))return host
    for(const [domain,name] of Object.entries({'google.com':'Google','bing.com':'Bing','github.com':'GitHub','news.ycombinator.com':'Hacker News','linkedin.com':'LinkedIn','reddit.com':'Reddit','duckduckgo.com':'DuckDuckGo'})){
      if(host===domain||host.endsWith('.'+domain))return name
    }
  }catch{}
  return 'Other referrals'
}
function dimensions(s,site,a,at){
  const ua=String(a.ua||'').slice(0,768)
  const [cls,reason]=classify(ua,a.ip,at,s.ranges)
  const browser=/edg\//i.test(ua)?'Edge':/firefox|fxios/i.test(ua)?'Firefox':/chrome|crios/i.test(ua)?'Chrome':/safari/i.test(ua)?'Safari':'Other'
  const device=/ipad|tablet/i.test(ua)?'Tablet':/mobile|android|iphone/i.test(ua)?'Mobile':cls==='likely'?'Desktop':'Unknown'
  const visitor=site.privacy==='daily'&&cls==='likely'&&isIP(a.ip)?
    mac(s.secret,[site.id,s.cal.day(at),a.ip,ua].join('\n')):null
  const campaign=typeof a.campaign==='string'&&site.campaigns.includes(a.campaign)?a.campaign:null
  return {site:site.id,at,campaign,class:cls,name:reason,visitor,device,browser,src:source(a.ref,site),
    country:typeof a.country==='string'&&/^[A-Z]{2}$/.test(a.country)?a.country:
      (site.privacy==='daily'&&cls==='likely'&&s.country?.(a.ip))||'Unknown',path:route(a.path,site.routes,site.discover)}
}
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
function nginxTime(raw){
  const m=/^(\d\d)\/([A-Z][a-z]{2})\/(\d{4}):(\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d)$/.exec(raw)
  if(!m)return NaN
  const mo=String(months.indexOf(m[2])+1).padStart(2,'0')
  const date=m[3]+'-'+mo+'-'+m[1]
  if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)return NaN
  return Date.parse(date+'T'+m[4]+m[5]+':'+m[6])
}
const combined=/^(\S+) \S+ \S+ \[([^\]]{1,50})\] "([A-Z]+) ([^"]+) HTTP\/[\d.]+" (\d{3}) (?:\d+|-) "([^"]*)" "([^"]*)"(?: rt=(\d+(?:\.\d+)?|-))?(?: cc=([A-Z]{2}|-))?$/
const extended=/^([A-Z]+) (\/[^"]*) HTTP\/[\d.]+ (\d{3}) (?:\d+|-) ([\d.]+) \S+ (\S+) (\S+) "([^"]*)"$/
const anonymousLog=/^(\S+) "[A-Z]+ (\/[^"]*) HTTP\/[\d.]+" (\d{3}) (?:\d+|-) rid=\S+ rt=([\d.]+)$/
const statusLog=/^(\S+) (\d{3}) ([\d.]+)$/
// A rejected request may have no parsed method, URI or protocol. Only an explicit
// Nginx placeholder with a real HTTP error is countable. It has no audience signal.
const missingRequest=/^(\S+) \S+ \S+ \[([^\]]{1,50})\] "-(?: (?:-|\/other)? -)?" ([45]\d\d) (?:\d+|-) "[^"]*" "[^"]*"(?: rt=(\d+(?:\.\d+)?|-))?(?: cc=(?:[A-Z]{2}|-))?$/
const missingExtended=/^- - - ([45]\d\d) (?:\d+|-) ([\d.]+) \S+ (\S+) (\S+) "[^"]*"$/
export function logFact(s,site,line,now=Date.now(),format='combined'){
  let ip='',ts,method,path='/',code,ref,ua,rt,country
  if(format==='combined'){
    const row=combined.exec(line)
    if(row)[,ip,ts,method,path,code,ref,ua,rt,country]=row
    else{
      const missing=missingRequest.exec(line)
      if(!missing)return null
      ;[,ip,ts,code,rt]=missing
    }
  }else if(format==='extended'){
    const row=extended.exec(line)
    if(row)[,method,path,code,rt,ts,ip,ua]=row
    else{
      const missing=missingExtended.exec(line)
      if(!missing)return null
      ;[,code,rt,ts,ip]=missing
    }
  }else if(format==='anonymous'){
    const row=anonymousLog.exec(line)
    if(!row)return null
    ;[,ts,path,code,rt]=row
  }else if(format==='status'){
    const row=statusLog.exec(line)
    if(!row)return null
    ;[,ts,code,rt]=row
  }else return null
  const at=format==='combined'?nginxTime(ts):/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/.test(ts)?Date.parse(ts):NaN
  if(!Number.isFinite(at)||(ip&&!isIP(ip))||!path.startsWith('/')||+code<100||+code>599||at>now+30000)return null
  if(rt&&rt!=='-'&&!/^\d+(\.\d+)?$/.test(rt))return null
  if(at<now-s.retention*DAY)return 'expired'
  const campaign=site.campaigns.length&&path.includes('?')?new URLSearchParams(path.slice(path.indexOf('?')+1).split('#')[0]).get('utm_campaign'):null
  const f=dimensions(s,site,{ip,path,ref,ua,country,campaign},at)
  if(!method&&format!=='anonymous')f.path='(unavailable)'
  const doc=method==='GET'&&[200,304].includes(+code)&&
    !/^\/(?:api|assets|static|_next)(?:\/|$)/i.test(path.split(/[?#]/)[0])&&!/\.(?!html?$)[a-z0-9]{1,12}$/i.test(path.split(/[?#]/)[0])
  return {...f,kind:doc?'document':'request',status:+code,value:rt&&rt!=='-'&&+rt<=3600?Math.round(+rt*1000):null}
}
const bounds={LCP:3600000,INP:3600000,CLS:100}
export function eventFact(s,site,data,context,now=Date.now()){
  requireThat(data&&typeof data==='object'&&!Array.isArray(data),'Invalid event')
  const server=!!context.server
  const at=server&&data.at!==undefined?timestamp(data.at,now,s.retention):now
  const kind=data.kind
  requireThat(['view','event','error','vital'].includes(kind)&&(!server||kind==='event'),'Invalid event type')
  requireThat(server||site.mode!=='logs','Browser measurement disabled')
  requireThat(typeof data.id==='string'&&/^[A-Za-z0-9_-]{12,96}$/.test(data.id),'Supply a unique event ID')
  const f=dimensions(s,site,{...context,path:data.path,ref:data.ref,campaign:data.campaign},at)
  if(server){f.visitor=null;f.class='server';f.country='Unknown'}
  const name=data.name
  if(kind==='event')requireThat(site.events.includes(name),'Event is not allowed')
  if(kind==='error')requireThat(['Error','TypeError','RangeError','SyntaxError','ReferenceError','UnhandledRejection'].includes(name),'Unsupported exception class')
  if(kind==='vital'){
    requireThat(typeof name==='string'&&Object.hasOwn(bounds,name)&&Number.isFinite(data.value)&&data.value>=0&&data.value<=bounds[name],'Invalid vital')
    f.value=Math.round(data.value*1000)/1000
  }
  return {...f,kind,identitySource:f.visitor?'proxy':null,name:kind==='view'?'pageview':name,dedupe:mac(s.secret,[site.id,server?'api':'browser',data.id].join(':'))}
}

// Each file is mapped by the operator to exactly one site. Checkpoint only complete lines.
// A digest of the committed prefix detects copy-truncate, replacement and gzip rotation.
export async function importLog(s,id,path,{now=Date.now(),refresh=false,format='combined',fd}={}){
  const site=s.site(id)
  requireThat(site.mode!=='browser','This site accepts browser data only')
  // A named descriptor is independent of the versioned install directory.
  const file=mac(s.secret,fd===undefined?String(path):'nginx-fd:'+basename(path)),gzip=path.endsWith('.gz')
  const stats={inserted:0,duplicates:0,expired:0,rejected:0,pending:0}
  const {db}=s
  // An isolated collector may inherit only operator-approved, read-only file descriptors.
  const fh=fd===undefined?await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0)):null
  const info=()=>fh?fh.stat():fstatSync(fd)
  try{
    const start=await info()
    requireThat(start.isFile(),'Expected a regular file')
    const checkpoint=db.prepare('SELECT * FROM inputs WHERE site=? AND file=?').get(id,file)
    let offset=0
    const digest=createHash('sha256')
    let batch=[],occurrences=new Map(),lastStamp=0
    function commit(){
      const saved=mac(s.secret,digest.copy().digest('hex'))
      transaction(db,()=>{
        const changed=new Set()
        for(const fact of batch){
          if(s.write(fact)){stats.inserted++;changed.add(s.cal.day(fact.at))}
          else stats.duplicates++
        }
        // Late rows require a fresh coverage check before the affected day can be compared.
        const invalidate=db.prepare("DELETE FROM coverage WHERE site=? AND day=? AND source='logs' AND complete=1")
        for(const day of changed)invalidate.run(id,day)
        // Remember multiplicity at the last second, including across append boundaries.
        db.prepare('INSERT OR REPLACE INTO inputs(site,file,offset,anchor,rejected,updated,tail) VALUES(?,?,?,?,?,?,?)')
          .run(id,file,offset,saved,stats.rejected,now,JSON.stringify([lastStamp,[...occurrences],3]))
      })
      batch=[]
    }
    function accept(buf){
      const line=buf.toString('utf8').replace(/\r$/,'')
      const fact=buf.length<=16384?logFact(s,site,line,now,format):null
      if(!fact){stats.rejected++;return}
      if(fact==='expired'){stats.expired++;return}
      if(fact.at!==lastStamp){occurrences.clear();lastStamp=fact.at}
      requireThat(occurrences.size<50000,'Too many requests in a second')
      const key=mac(s.secret,id+'\n'+line)
      const nth=(occurrences.get(key)||0)+1
      occurrences.set(key,nth)
      fact.dedupe=key+':'+nth
      batch.push(fact)
    }
    if(!start.size)return stats
    // Verify prior bytes without parsing them. If the prefix changes, restart once.
    // Retry previously rejected input once after the parser upgrade. Existing
    // observations use the same dedupe key and remain unchanged.
    const tail=checkpoint?.tail&&JSON.parse(checkpoint.tail)
    const useCheckpoint=!refresh&&tail&&checkpoint.offset>0&&(gzip||checkpoint.offset<=start.size)&&(!checkpoint.rejected||tail[2]===3)
    let prefix=useCheckpoint?checkpoint.offset:0,carry=Buffer.alloc(0)
    let matched=!prefix,replaced=false,read=0
    const options={start:0,end:start.size-1,autoClose:false}
    const input=fh?fh.createReadStream(options):createReadStream(null,{...options,fd})
    const stream=gzip?input.pipe(createGunzip()):input
    if(gzip)input.on('error',err=>stream.destroy(err))
    for await(const bytes of stream){
      read+=bytes.length
      requireThat(read<=4*1024**3,'Split input into smaller files')
      // Returning early from a stream iterator destroys it, closing even a
      // borrowed descriptor. Drain the bounded input before replaying from zero.
      if(replaced)continue
      const chunk=carry.length?Buffer.concat([carry,bytes]):bytes
      let from=0,end=0
      while((end=chunk.indexOf(10,from))!==-1){
        const full=chunk.subarray(from,end+1)
        digest.update(full)
        offset+=full.length
        from=end+1
        if(!matched){
          if(offset<prefix)continue
          matched=offset===prefix&&mac(s.secret,digest.copy().digest('hex'))===checkpoint.anchor
          if(!matched){replaced=true;break}
          stats.rejected=checkpoint.rejected
          const [last,counts]=tail
          lastStamp=last;occurrences=new Map(counts)
          continue
        }
        accept(full.subarray(0,-1))
        if(batch.length>=2000&&!gzip)commit()
        if(gzip)requireThat(batch.length<=250000,'Split compressed input into smaller files')
      }
      if(replaced)continue
      carry=chunk.subarray(from)
      requireThat(carry.length<=65536,'Unbounded log line')
    }
    if(!matched)return await importLog(s,id,path,{now,refresh:true,format,fd})
    requireThat((await info()).size>=start.size,'Log truncated during import')
    stats.pending=carry.length
    if(offset)commit()
    return stats
  }finally{await fh?.close()}
}
