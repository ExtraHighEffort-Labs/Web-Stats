import {lookup} from 'node:dns/promises'
import {request} from 'node:https'
import {BlockList,isIPv4} from 'node:net'
import {integer,requireThat,percentile,rate,shift,DAY,total,token} from './core.mjs'
import {transaction} from './store.mjs'

export const defaults={fail:3,recover:2,slow:400,threshold:1}
export function rules(s,id){
  return s.db.prepare('SELECT fail,recover,slow,threshold FROM rules WHERE site=?').get(id)??defaults
}
export function setRules(s,id,data){
  s.site(id)
  const {fail,recover,slow,threshold}={...rules(s,id),...data}
  integer(fail,1,20);integer(recover,1,20);integer(slow,10,60000)
  requireThat(Number.isFinite(threshold)&&threshold>0&&threshold<=100,'Invalid error threshold')
  s.db.prepare('INSERT OR REPLACE INTO rules VALUES(?,?,?,?,?)').run(id,fail,recover,slow,threshold)
}
export function signal(db,id,kind,start,at,opened,detail){
  const current=db.prepare('SELECT id FROM incidents WHERE site=? AND kind=? AND recovered IS NULL').get(id,kind)
  if(!!current===opened)return
  const key=opened?db.prepare('INSERT INTO incidents(site,kind,started,opened,detail) VALUES(?,?,?,?,?)').run(id,kind,start,at,detail).lastInsertRowid:current.id
  if(!opened)db.prepare('UPDATE incidents SET recovered=? WHERE id=?').run(at,key)
  db.prepare('INSERT INTO deliveries(incident,phase,at) VALUES(?,?,?)').run(key,opened?'opened':'recovered',at)
}
export function startChecks(s,id,at,seconds=60){
  s.site(id)
  integer(seconds,30,3600)
  const previous=s.db.prepare('SELECT * FROM monitors WHERE site=?').get(id)
  if(previous){
    requireThat(previous.interval===seconds*1000,'Changing an active check schedule would alter historical coverage.')
    return previous
  }
  const started=Math.floor(at/(seconds*1000))*seconds*1000
  s.db.prepare('INSERT INTO monitors VALUES(?,?,?)').run(id,started,seconds*1000)
  return {started,interval:seconds*1000}
}
export function probePath(path){
  requireThat(typeof path==='string'&&/^\/[a-zA-Z0-9/_-]{0,99}$/.test(path)&&!path.includes('//'),'Use a path on the configured website')
  return path
}
// A host configured by the operator always wins, including before its first check.
export function probeSettings(s,site,sources){
  const file=sources.find(row=>row.host===site.host&&row.probe)
  if(file)return {source:'file',enabled:true,path:file.probe,seconds:file.seconds??60}
  const saved=s.meta('uiProbe:'+site.id)
  if(saved)return {source:'dashboard',...JSON.parse(saved)}
  const history=s.db.prepare('SELECT interval FROM monitors WHERE site=?').get(site.id)
  return {source:'dashboard',enabled:false,path:'/',seconds:history?history.interval/1000:60}
}
export function setProbe(s,id,sources,data,now){
  requireThat(!s.demo,'Demo is isolated',403)
  requireThat(typeof data.enabled==='boolean'&&Object.keys(data).every(k=>['site','enabled','path','seconds'].includes(k)),'Choose whether to enable uptime checks.')
  const save=()=>{
    const previous=probeSettings(s,s.site(id),sources)
    requireThat(previous.source==='dashboard','This check is managed in the collector file.',409)
    const path=probePath(data.path===undefined?previous.path:data.path)
    const seconds=integer(data.seconds===undefined?previous.seconds:data.seconds,30,3600)
    requireThat(!s.meta('uiProbe:'+id)||previous.path===path&&previous.seconds===seconds,'Keep the original path and interval for this history.',409)
    if(previous.enabled===data.enabled)return
    if(data.enabled)startChecks(s,id,now,seconds)
    s.set('uiProbe:'+id,JSON.stringify({enabled:data.enabled,path,seconds,generation:token()}))
    s.set('probe:'+id,data.enabled?'pending':'paused')
  }
  return s.db.isTransaction?save():transaction(s.db,save)
}
export function connection(s,site,sources,now){
  const {id,mode}=site
  const latest=s.db.prepare('SELECT max(at) at FROM facts WHERE site=? AND kind=? AND at<=?')
  const at=kind=>latest.get(id,kind,now).at
  const {source,enabled,path,seconds,generation}=probeSettings(s,site,sources)
  const last=s.db.prepare('SELECT at,ok,code,ms FROM checks WHERE site=? ORDER BY at DESC LIMIT 1').get(id)??null
  const status=s.meta('probe:'+id)
  const state=!enabled?'off':status==='unavailable'?'unavailable':
    status!=='ok'||!last?'pending':last.at>now||now-last.at>=seconds*2000?'stale':last.ok?'up':'down'
  return {site:id,now,browserAt:mode==='logs'?null:at('view'),
    logsAt:mode==='browser'?null:Math.max(at('request'),at('document'))||null,
    collector:mode==='browser'?null:JSON.parse(s.meta('logs:'+id)||'null'),
    monitor:{source,enabled,path,seconds,locked:!!generation||source==='file',state,last}}
}
export function scheduleMaintenance(s,id,{start,end},now){
  const schedule=s.db.prepare('SELECT interval FROM monitors WHERE site=?').get(id)
  requireThat(schedule,'Enable scheduled checks first.')
  requireThat(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>now&&end>start&&
    end-start<=7*DAY&&end<=now+366*DAY&&Math.ceil(start/schedule.interval)*schedule.interval<end,
    'Use future UTC times, at least one scheduled slot and at most seven days.')
  return transaction(s.db,()=>{
    const overlap=s.db.prepare('SELECT 1 FROM maintenance WHERE site=? AND start<? AND end>?').get(id,end,start)
    requireThat(!overlap,'Overlapping maintenance window',409)
    return s.db.prepare('INSERT INTO maintenance(site,start,end) VALUES(?,?,?)').run(id,start,end).lastInsertRowid
  })
}
export function recordCheck(s,id,{at,ms,code}){
  const db=s.db,monitor=db.prepare('SELECT * FROM monitors WHERE site=?').get(id)
  requireThat(monitor&&Number.isSafeInteger(at)&&at>=monitor.started&&at%monitor.interval===0,'Check does not match its schedule')
  integer(code,0,599);integer(ms,0,60000)
  const ok=code>=200&&code<400?1:0
  const save=()=>{
    const last=db.prepare('SELECT at FROM checks WHERE site=? ORDER BY at DESC LIMIT 1').get(id)
    if(last&&at<=last.at)return false
    db.prepare('INSERT INTO checks VALUES(?,?,?,?,?)').run(id,at,ok,ms,code)
    const rule=rules(s,id)
    const pause=db.prepare('SELECT max(end) until FROM maintenance WHERE site=? AND start<=?').get(id,at).until
    if(pause>at)return true
    const recent=db.prepare('SELECT * FROM checks WHERE site=? AND at>=? ORDER BY at DESC LIMIT 20').all(id,pause??0)
    const every=(n,fn)=>recent.length>=n&&recent.slice(0,n).every((r,i)=>r.at===at-i*monitor.interval&&fn(r))
    if(every(rule.fail,r=>!r.ok))signal(db,id,'Unavailable',recent[rule.fail-1].at,at,true,rule.fail+' failed checks')
    if(every(rule.recover,r=>r.ok))signal(db,id,'Unavailable',null,at,false)
    if(every(5,r=>r.ok&&r.ms>rule.slow))signal(db,id,'Slow responses',recent[4].at,at,true,'Five checks above '+rule.slow+' ms')
    if(every(rule.recover,r=>r.ok&&r.ms<=rule.slow))signal(db,id,'Slow responses',null,at,false)
    return true
  }
  return db.isTransaction?save():transaction(db,save)
}
export function sealDay(s,id,day,source,now,expected,{automatic=false}={}){
  const site=s.site(id)
  requireThat(['logs','browser'].includes(source)&&(site.mode===source||site.mode==='both'),'Invalid source')
  const {db,cal}=s
  requireThat(day<cal.day(now)&&cal.midnight(day)>=now-s.retention*DAY,'Only retained closed days may be confirmed.')
  transaction(db,()=>{
    // Recheck under the write lock so a concurrent operator hold cannot be overwritten.
    if(automatic&&db.prepare('SELECT 1 FROM coverage WHERE site=? AND day=? AND source=? AND complete=0').get(id,day,source))return
    if(expected!==undefined){
      integer(expected,0,Number.MAX_SAFE_INTEGER)
      const count=db.prepare("SELECT count(*) n FROM facts WHERE site=? AND at>=? AND at<? AND kind IN ('request','document')").get(id,cal.midnight(day),cal.midnight(shift(day,1))).n
      requireThat(source==='logs'&&count===expected,'Log total differs from the attested count',409)
    }
    db.prepare('INSERT OR REPLACE INTO coverage VALUES(?,?,?,1)').run(id,day,source)
    if(source!=='logs')return
    const stats=d=>db.prepare("SELECT count(*) n,coalesce(sum(status>=500),0) errors FROM facts WHERE site=? AND at>=? AND at<? AND kind IN ('request','document')").get(id,cal.midnight(d),cal.midnight(shift(d,1)))
    const isComplete=d=>db.prepare("SELECT 1 FROM coverage WHERE site=? AND day=? AND source='logs' AND complete=1").get(id,d)
    const current=stats(day),start=cal.midnight(day),end=cal.midnight(shift(day,1))
    const later=db.prepare("SELECT 1 FROM coverage WHERE site=? AND source='logs' AND day>? AND complete=1").get(id,day)
    if(later)return
    if(current.n>=100){
      const limit=rules(s,id).threshold
      signal(db,id,'Server errors',start,end,rate(current.errors,current.n)>=limit,current.errors+' of '+current.n+' origin requests returned 5xx')
    }
    const history=[7,14,21,28].map(n=>shift(day,-n)).filter(isComplete).map(d=>stats(d).n)
    if(history.length>=3){
      const median=percentile(history,.5)
      const mad=percentile(history.map(n=>Math.abs(n-median)),.5)
      if(median>=100)signal(db,id,'Unusual traffic',start,end,Math.abs(current.n-median)>Math.max(50,4*mad,median*.5),
        current.n+' requests vs weekday median '+median+' across '+history.length+' complete days')
    }
  })
}
export function checkStats(s,ids,start,end){
  const times=[]
  let planned=0,failed=0,observed=0,excluded=0,configured=true
  for(const id of ids){
    const schedule=s.db.prepare('SELECT * FROM monitors WHERE site=?').get(id)
    if(!schedule){configured=false;continue}
    const first=Math.ceil(start/schedule.interval)*schedule.interval
    planned+=Math.ceil(end/schedule.interval)-Math.ceil(start/schedule.interval)
    if(schedule.started>first)configured=false
    const windows=s.db.prepare('SELECT start,end FROM maintenance WHERE site=? AND start<? AND end>? ORDER BY start').all(id,end,start)
    for(const w of windows){
      const n=Math.ceil(Math.min(w.end,end)/schedule.interval)-Math.ceil(Math.max(w.start,start)/schedule.interval)
      excluded+=n
      planned-=n
    }
    let i=0
    for(const c of s.db.prepare('SELECT at,ok,ms FROM checks WHERE site=? AND at>=? AND at<? ORDER BY at').iterate(id,start,end)){
      while(i<windows.length&&c.at>=windows[i].end)i++
      if(windows[i]&&c.at>=windows[i].start)continue
      observed++
      if(c.ok)times.push(c.ms)
      else failed++
    }
  }
  const complete=configured&&observed===planned&&planned>0
  return {checks:observed,excluded,scheduled:planned||excluded?planned:null,failed:observed?failed:null,success:times.length,complete,
   uptime:complete?rate(times.length,planned):null,p50:percentile(times,.5),p95:percentile(times,.95)}
}
export function monitoring(s,sites,dates,now,query){
  const {db,cal}=s,ids=sites.map(s=>s.id)
  const start=cal.midnight(dates.from),end=cal.midnight(shift(dates.to,1))
  const history=[],alerts=[],releases=[],probes=[],maintenance=[]
  for(const id of ids){
    const schedule=db.prepare('SELECT started,interval FROM monitors WHERE site=?').get(id)
    if(schedule){
      const last=db.prepare('SELECT at,code,ms,ok FROM checks WHERE site=? ORDER BY at DESC LIMIT 1').get(id)
      maintenance.push(...db.prepare('SELECT * FROM maintenance WHERE site=? AND end>? AND (start<? OR end>?) ORDER BY start LIMIT 100').all(id,Math.min(now,start),end,now))
      const status=s.meta('probe:'+id)
      probes.push({site:id,location:'local host',...schedule,last:last??null,paused:status==='paused',
        stale:!!(status&&status!=='ok')||!last||last.at>now||now-last.at>=2*schedule.interval})
    }
    history.push(...db.prepare('SELECT * FROM incidents WHERE site=? AND started<? AND (recovered IS NULL OR recovered>=?) ORDER BY started DESC LIMIT 100').all(id,end,start))
    alerts.push(...db.prepare('SELECT * FROM incidents WHERE site=? AND recovered IS NULL ORDER BY started DESC').all(id))
    releases.push(...db.prepare('SELECT * FROM deployments WHERE site=? AND at>=? AND at<? ORDER BY at DESC LIMIT 100').all(id,start,end))
  }
  releases.sort((a,b)=>b.at-a.at)
  const window=Number(query.window||1)
  requireThat([1,3].includes(window),'Choose a 1 or 3 day window')
  const key=r=>r.site+'-'+r.at
  const release=query.deployment?releases.find(r=>key(r)===query.deployment):releases[0]
  let comparison=null
  if(release){
    const site=sites.find(s=>s.id===release.site),pivot=release.at,lo=pivot-window*DAY,hi=pivot+window*DAY
    const overlap=db.prepare('SELECT 1 FROM deployments WHERE site=? AND at>=? AND at<? AND at<>?').get(site.id,lo,hi,pivot)
    if(lo>=start&&hi<=Math.min(now,end)&&!overlap){
      const range=(a,b)=>{
        const checked=checkStats(s,[site.id],a,b)
        function covered(source){
          if(![source,'both'].includes(site.mode))return false
          for(let day=cal.day(a);day<=cal.day(b-1);day=shift(day,1)){
            if(!db.prepare('SELECT 1 FROM coverage WHERE site=? AND source=? AND day=? AND complete=1').get(site.id,source,day))return false
          }
          return true
        }
        const facts=db.prepare(`SELECT sum(kind IN ('request','document')) requests,sum(status>=500) errors,sum(kind='view' AND class='likely') views,sum(kind='error' AND class='likely') exceptions FROM facts WHERE site=? AND at>=? AND at<?`).get(site.id,a,b)
        const logs=covered('logs'),browser=covered('browser')
        const requests=logs?facts.requests??0:null,errors=logs?facts.errors??0:null
        const views=browser?facts.views??0:null,exceptions=browser?facts.exceptions??0:null
        return {start:a,end:b,uptime:checked.uptime,p95:checked.complete?checked.p95:null,
          checks:checked.checks,scheduled:checked.scheduled,excluded:checked.excluded,successful:checked.success,
          requests,errors,serverErrorPercent:rate(errors,requests),views,exceptions,exceptionsPer100Views:rate(exceptions,views)}
      }
      comparison={before:range(lo,pivot),after:range(pivot,hi)}
    }
  }
  // A workspace without scheduled probes has no availability data in any window.
  const stats=(a,b)=>checkStats(s,probes.length?ids:[],a,b)
  return {summary:stats(start,end),daily:dates.days.map(d=>stats(cal.midnight(d),cal.midnight(shift(d,1)))),
    probes,maintenance,history:history.sort((a,b)=>b.started-a.started),alerts,releases:releases.map(r=>({...r,id:key(r)})),release:release?key(release):null,comparison}
}

// Only operator-selected HTTPS targets are eligible. Resolve once and pin the address for the request.
const reserved=new BlockList()
for(const [ip,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])reserved.addSubnet(ip,bits)
export async function publicAddress(host,resolve=lookup){
  let timer
  try{
    const {address}=await Promise.race([resolve(host,{family:4}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('No DNS result')),4000)})])
    requireThat(isIPv4(address)&&!reserved.check(address,'ipv4'),'Probe target is not publicly routable')
    return address
  }finally{clearTimeout(timer)}
}
export async function probe(host,path,resolve=lookup,send=request,timeout=8000){
  const start=performance.now()
  const address=await publicAddress(host,resolve)
  return await new Promise(resolve=>{
    const req=send({hostname:host,path,method:'HEAD',port:443,family:4,agent:false,
      lookup:(_,opts,cb)=>cb(null,address,4),headers:{'User-Agent':'Web-Stats-Probe/1'}},response=>{
      response.resume()
      finish(response.statusCode)
    })
    const timer=setTimeout(()=>{finish(0);req.destroy()},timeout)
    function finish(code){clearTimeout(timer);resolve({code,ms:Math.min(60000,Math.round(performance.now()-start))})}
    req.once('error',()=>finish(0))
    req.once('close',()=>finish(0))
    req.end()
  })
}
