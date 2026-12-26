import {readFileSync,readdirSync,lstatSync,fstatSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {parentPort,workerData} from 'node:worker_threads'
import {hostname,integer,requireThat,dayString,shift,DAY} from './core.mjs'
import {database,cleanup,transaction} from './store.mjs'
import {importLog,vendorRanges} from './collect.mjs'
import {probe,probePath,probeSettings,recordCheck,startChecks,sealDay} from './monitor.mjs'
import {deliver,webhookConfig} from './notifications.mjs'
import {linkedSources,readCatalog} from './nginx.mjs'
import {auditLogs,sample} from './insights.mjs'
import {weeklyReports} from './reports.mjs'
import {countries} from './geo.mjs'

export function config(filename){
  if(!filename)return {sources:[],vendors:[]}
  const parsed=JSON.parse(readFileSync(filename,'utf8'))
  requireThat(Array.isArray(parsed?.sources)&&parsed.sources.length<=50,'Expected sources')
  if(parsed.browserHosts!==undefined)requireThat(Array.isArray(parsed.browserHosts)&&parsed.browserHosts.length<=50&&
    parsed.browserHosts.every(h=>hostname(h)===h),'Expected a list of proxy-managed browser hosts.')
  const seen=new Set(),hosts=new Set()
  for(const row of parsed.sources){
    hostname(row.host)
    requireThat(row.host===row.host.toLowerCase()&&!hosts.has(row.host),'Duplicate site or invalid host')
    hosts.add(row.host)
    if(row.log){
      requireThat(typeof row.log==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,122}\.log$/.test(row.log)&&!seen.has(row.log),'Use one distinct log basename per site')
      seen.add(row.log)
    }
    if(row.dailyCounts!==undefined)requireThat(row.log&&typeof row.dailyCounts==='boolean','Daily count confirmation needs a log.')
    if(row.probe){
      probePath(row.probe)
      integer(row.seconds??60,30,3600)
    }
    if(row.externalProbe!==undefined)requireThat(row.probe&&typeof row.externalProbe==='boolean','An external probe needs an operator-defined check.')
    requireThat(row.log||row.probe,'Missing source')
  }
  vendorRanges(parsed.vendors)
  webhookConfig(parsed.webhook,process.env.WS_WEBHOOK_SECRET_FILE)
  return parsed
}

function confirmCounts(s,id,directory,base,now,canConfirm){
  const file=join(directory,base+'.coverage.json')
  const info=lstatSync(file)
  requireThat(info.isFile()&&info.size<=16384,'Expected a small daily count file')
  const counts=JSON.parse(readFileSync(file,'utf8'))
  requireThat(counts?.complete===true&&Array.isArray(counts.days)&&counts.days.length>0&&counts.days.length<=90)
  const {db,cal}=s
  const selected=new Map()
  let invalid=0
  for(const item of counts.days){
    let day
    try{day=dayString(item?.day)}catch{invalid++;continue}
    const n=item.requests
    if(selected.has(day)||day>=cal.day(now)||cal.midnight(day)<now-s.retention*DAY||!Number.isSafeInteger(n)||n<0){
      selected.set(day,null)
    }else selected.set(day,n)
  }
  const pending=[]
  // Invalidate every contradicted day before evaluating any alerts or promoting new days.
  transaction(db,()=>{
    const prior=db.prepare("SELECT complete FROM coverage WHERE site=? AND day=? AND source='logs'")
    const withdraw=db.prepare("DELETE FROM coverage WHERE site=? AND day=? AND source='logs' AND complete=1")
    const actual=db.prepare("SELECT count(*) n FROM facts WHERE site=? AND at>=? AND at<? AND kind IN ('document','request')")
    for(const [day,requests] of selected){
      const confirmed=prior.get(id,day)?.complete
      if(confirmed===0)continue
      if(requests===null||actual.get(id,cal.midnight(day),cal.midnight(shift(day,1))).n!==requests){
        withdraw.run(id,day)
        invalid++
      }else if(confirmed===undefined)pending.push({day,requests})
    }
  })
  if(canConfirm&&!invalid){
    for(const {day,requests} of pending.sort((a,b)=>a.day.localeCompare(b.day))){
      sealDay(s,id,day,'logs',now,requests,{automatic:true})
    }
  }
  return invalid
}
const unchanged=new Map()
export function ready(s,cfg,now){
  if(s.demo)return true
  const sites=s.db.prepare('SELECT id,host FROM sites').all()
  for(const {id} of sites){
    if(!s.meta('nginx:'+id))continue
    const log=JSON.parse(s.meta('logs:'+id)||'null')
    if(!log||log.state!=='ok'||now-log.at>90000||log.at>now+30000)return false
  }
  for(const source of cfg.sources){
    const site=sites.find(a=>a.host===source.host)
    if(!site)return false
    if(source.log){
      const log=JSON.parse(s.meta('logs:'+site.id)||'null')
      if(!log||log.state!=='ok'||now-log.at>90000||log.at>now+30000)return false
    }
  }
  for(const site of sites){
    const settings=probeSettings(s,site,cfg.sources)
    if(!settings.enabled)continue
    const recent=s.db.prepare('SELECT max(at) t FROM checks WHERE site=?').get(site.id).t
    if(!recent||recent>now||now-recent>=2000*settings.seconds||s.meta('probe:'+site.id)!=='ok')return false
  }
  return true
}
async function runCheck(s,site,settings,now,probeFn){
  const {id,host}=site
  const {interval}=startChecks(s,id,now,settings.seconds)
  const at=Math.floor(now/interval)*interval
  // Reserve even unsuccessful DNS attempts. Never retry an unreachable host every worker tick.
  if(Number(s.meta('probeSlot:'+id))>=at)return
  const last=s.db.prepare('SELECT max(at) t FROM checks WHERE site=?').get(id).t
  if(last!=null&&last>=at)return
  s.set('probeSlot:'+id,at)
  let result
  try{result=await probeFn(host,probePath(settings.path))}catch{}
  // The owner can pause, resume or erase the site while a request is in flight.
  const current=()=>{
    if(!s.db.prepare('SELECT 1 FROM sites WHERE id=?').get(id))return false
    return settings.source==='file'||probeSettings(s,site,[]).generation===settings.generation
  }
  transaction(s.db,()=>{
    if(!current())return
    if(result)recordCheck(s,id,{...result,at})
    s.set('probe:'+id,result?'ok':'unavailable')
  })
}
export async function checkSites(s,sources,now=Date.now(),probeFn=probe,{external=false}={}){
  if(s.demo)return
  // An isolated runner must never inherit dashboard targets or accept a
  // user-supplied path. The ordinary worker retains its public-only DNS policy.
  if(external)requireThat(probeFn!==probe,'Provide an isolated check transport.')
  const delegated=new Set(sources.filter(r=>r.probe&&r.externalProbe===true).map(r=>r.host))
  const sites=s.db.prepare('SELECT id,host FROM sites').all()
  await Promise.all(sites.map(async site=>{
    if(delegated.has(site.host)!==external)return
    const setting=probeSettings(s,site,sources)
    if(setting.enabled)await runCheck(s,site,setting,now,probeFn)
  }))
}
export function inheritedLogs(env){
  const names=env.LISTEN_FDNAMES?.split(':')??[]
  requireThat(env.LISTEN_PID===String(process.pid)&&names.length>0&&names.length===Number(env.LISTEN_FDS)&&
    new Set(names).size===names.length,'Expected named log descriptors from systemd')
  return new Map(names.map((name,index)=>[name,3+index]))
}
export async function collectNginx(s,cfg,directory,now=Date.now(),files){
  let catalog
  try{catalog=readCatalog(cfg.catalog)}catch{catalog=null}
  const sources=linkedSources(s,catalog,cfg.sources)
  const available=sources.filter(x=>x.log)
  for(const {id,log} of sources)if(!log)s.set('logs:'+id,JSON.stringify({at:now,state:'unavailable'}))
  await cycle(s,{sources:available},directory,now,probe,files)
  return {configured:sources.length,ready:sources.filter(r=>JSON.parse(s.meta('logs:'+r.id)||'null')?.state==='ok').length}
}
export async function cycle(s,cfg,directory,now=Date.now(),probeFn=probe,files){
  if(cfg.sources.some(row=>row.probe))await checkSites(s,cfg.sources,now,probeFn)
  const sites=s.sites()
  for(const entry of cfg.sources){
    const site=sites.find(x=>x.host===entry.host)
    if(!site)continue
    const id=site.id
    if(entry.log){
      let state='unavailable',rejected=0,pending=0,mismatches=0,safeDirectory=false,names=[]
      try{
        if(!files){
          const root=lstatSync(directory)
          requireThat(root.isDirectory()&&!root.isSymbolicLink(),'Use a real log directory')
          safeDirectory=true
        }
        names=(files?[...files.keys()]:readdirSync(directory)).filter(n=>n===entry.log||
          n.startsWith(entry.log+'.')&&/^\d+(\.gz)?$/.test(n.slice(entry.log.length+1)))
        requireThat(names.length>0&&names.length<200,'No log files or too many files')
        for(const name of names.reverse()){
          const file=join(directory,name)
          const fd=files?.get(name)
          const stat=files?fstatSync(fd,{bigint:true}):lstatSync(file,{bigint:true})
          requireThat(stat.isFile(),'Log must be a regular file')
          const identity=[id,entry.format,stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')
          const cached=unchanged.get(file)
          if(cached?.identity===identity){rejected+=cached.rejected;pending+=cached.pending;continue}
          const result=await importLog(s,id,file,{now,fd,format:entry.format})
          unchanged.set(file,{identity,rejected:result.rejected,pending:result.pending})
          pending+=result.pending
          rejected+=result.rejected
        }
        state=rejected||pending||!names.includes(entry.log)?'partial':'ok'
      }catch{state='unavailable'}
      if(process.env.WS_AUTOMATION==='1'&&!s.demo&&!entry.dailyCounts){
        await auditLogs(s,id,entry,now,state==='ok',directory,names,files)
      }
      // An independently readable total can disprove coverage even when import failed.
      if(entry.dailyCounts&&safeDirectory){
        try{
          mismatches=confirmCounts(s,id,directory,entry.log,now,state==='ok')
          if(mismatches&&state==='ok')state='count check failed'
        }catch{if(state==='ok')state='count check failed'}
      }
      s.set('logs:'+id,JSON.stringify({at:now,rejected,pending,mismatches,state}))
    }
  }
}
if(parentPort){
  const {file,options,cfg,directory,role}=workerData
  const s=database(file,options)
  if(role==='logs'&&!cfg.external)s.country=countries(process.env.WS_COUNTRY_DB)
  s.ranges=vendorRanges(cfg.vendors)
  function loop(work,delay){
    async function run(){
      try{await work()}
      catch{console.error('Background task failed. Check local configuration.')}
      setTimeout(run,delay)
    }
    run()
  }
  if(role==='monitor'){
    // Never silently reactivate an older dashboard check after removing a file override.
    transaction(s.db,()=>{
      for(const site of s.db.prepare('SELECT id,host FROM sites').all()){
        const settings=probeSettings(s,site,cfg.sources)
        if(settings.source==='file'){
          if(s.db.prepare("DELETE FROM meta WHERE k=?").run('uiProbe:'+site.id).changes)s.set('probe:'+site.id,'pending')
        }else if(!settings.enabled&&s.meta('probe:'+site.id))s.set('probe:'+site.id,'paused')
      }
    })
    loop(()=>checkSites(s,cfg.sources),5000)
    const destination=webhookConfig(cfg.webhook,process.env.WS_WEBHOOK_SECRET_FILE)
    if(destination)loop(()=>deliver(s,destination),5000)
  }else{
    const logs={sources:cfg.sources.filter(row=>row.log).map(row=>({...row,probe:null}))}
    let lastCleanup=0,nextReports=0
    loop(async()=>{
      const now=Date.now()
      if(now-lastCleanup>3600000){cleanup(s,now);lastCleanup=now}
      await cycle(s,logs,resolve(directory),now)
      if(cfg.catalog&&!cfg.external)await collectNginx(s,cfg,resolve(directory),now)
      if(!s.demo&&process.env.WS_AUTOMATION==='1'){
        const sites=s.sites()
        for(const a of sites)if(a.mode!=='logs')sample(s,a.id,'receiver',now,true)
        if(nextReports<=now){weeklyReports(s,sites,now);nextReports=now+1800000}
      }
      s.set('lastCycle',Date.now())
    },10000)
  }
}
