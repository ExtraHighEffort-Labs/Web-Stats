import {readFileSync,readdirSync,lstatSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {parentPort,workerData} from 'node:worker_threads'
import {hostname,integer,requireThat,dayString,shift,DAY} from './core.mjs'
import {database,cleanup,transaction} from './store.mjs'
import {importLog,vendorRanges} from './collect.mjs'
import {probe,recordCheck,startChecks,sealDay} from './monitor.mjs'
import {deliver,webhookConfig} from './notifications.mjs'

export function config(filename){
  if(!filename)return {sources:[],vendors:[]}
  const parsed=JSON.parse(readFileSync(filename,'utf8'))
  requireThat(Array.isArray(parsed?.sources)&&parsed.sources.length<=50,'Expected sources')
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
      requireThat(typeof row.probe==='string'&&/^\/[a-zA-Z0-9/_-]{0,99}$/.test(row.probe)&&!row.probe.includes('//'),'Use a path on the configured website')
      integer(row.seconds??60,30,3600)
    }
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
  if(s.demo||!cfg.sources.length)return true
  const sites=s.sites()
  for(const source of cfg.sources){
    const site=sites.find(a=>a.host===source.host)
    if(!site)return false
    if(source.log){
      const log=JSON.parse(s.meta('logs:'+site.id)||'null')
      if(!log||log.state!=='ok'||now-log.at>90000||log.at>now+30000)return false
    }
    if(source.probe){
      const recent=s.db.prepare('SELECT max(at) t FROM checks WHERE site=?').get(site.id).t
      if(!recent||now-recent>=2000*(source.seconds??60)||s.meta('probe:'+site.id)!=='ok')return false
    }
  }
  return true
}
export async function cycle(s,cfg,directory,now=Date.now(),probeFn=probe){
  const sites=s.sites()
  for(const entry of cfg.sources){
    const site=sites.find(x=>x.host===entry.host)
    if(!site)continue
    const id=site.id
    if(entry.probe){
      const schedule=startChecks(s,id,now,entry.seconds??60)
      const at=Math.floor(now/schedule.interval)*schedule.interval
      const last=s.db.prepare('SELECT max(at) t FROM checks WHERE site=?').get(id).t
      if(last==null||last<at){
        try{
          const result=await probeFn(entry.host,entry.probe)
          recordCheck(s,id,{...result,at})
          s.set('probe:'+id,'ok')
        }catch{s.set('probe:'+id,'unavailable')}
      }
    }
    if(entry.log){
      let state='unavailable',rejected=0,pending=0,mismatches=0,safeDirectory=false
      try{
        const root=lstatSync(directory)
        requireThat(root.isDirectory()&&!root.isSymbolicLink(),'Use a real log directory')
        safeDirectory=true
        const names=readdirSync(directory).filter(n=>n===entry.log||
          n.startsWith(entry.log+'.')&&/^\d+(\.gz)?$/.test(n.slice(entry.log.length+1)))
        requireThat(names.length>0&&names.length<200,'No log files or too many files')
        for(const name of names.reverse()){
          const file=join(directory,name)
          const stat=lstatSync(file,{bigint:true})
          requireThat(stat.isFile(),'Log must be a regular file')
          const identity=[id,stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')
          const cached=unchanged.get(file)
          if(cached?.identity===identity){rejected+=cached.rejected;pending+=cached.pending;continue}
          const result=await importLog(s,id,file,{now})
          unchanged.set(file,{identity,rejected:result.rejected,pending:result.pending})
          pending+=result.pending
          rejected+=result.rejected
        }
        state=rejected||pending||!names.includes(entry.log)?'partial':'ok'
      }catch{state='unavailable'}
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
    // A slow probe or a busy log rotation must not delay other websites.
    for(const {host,probe,seconds} of cfg.sources)if(probe){
      loop(()=>cycle(s,{sources:[{host,probe,seconds}]},directory),5000)
    }
    const destination=webhookConfig(cfg.webhook,process.env.WS_WEBHOOK_SECRET_FILE)
    if(destination)loop(()=>deliver(s,destination),5000)
  }else{
    const logs={sources:cfg.sources.filter(row=>row.log).map(row=>({...row,probe:null}))}
    let lastCleanup=0
    loop(async()=>{
      const now=Date.now()
      if(now-lastCleanup>3600000){cleanup(s,now);lastCleanup=now}
      await cycle(s,logs,resolve(directory),now)
      s.set('lastCycle',Date.now())
    },10000)
  }
}
