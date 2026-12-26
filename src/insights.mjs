import {createReadStream,constants,fstatSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {hash,same,shift,integer,requireThat,dayString} from './core.mjs'
import {sealDay,signal} from './monitor.mjs'
import {transaction} from './store.mjs'

export const key=(id,field)=>'insight:'+id+':'+field
const minutes=60000
const slotSize=source=>source!=='browser'?5*minutes:15*minutes
function slots(s,id,day,source){
  const k=key(id,'slots:'+source+':'+day)
  const start=s.cal.midnight(day),width=slotSize(source)
  const total=Math.ceil((s.cal.midnight(shift(day,1))-start)/width)
  const bits=s.meta(k)||'-'.repeat(total)
  return {k,start,width,total,bits,passed:bits.split('1').length-1}
}
export function sample(s,id,source,now,ok){
  const {k,start,width,bits}=slots(s,id,s.cal.day(now),source)
  const pos=Math.floor((now-start)/width)
  // A failure is sticky. A retry must not hide a known blind spot.
  if(bits[pos]==='0'||(ok&&bits[pos]==='1'))return
  s.set(k,bits.slice(0,pos)+(ok?'1':'0')+bits.slice(pos+1))
}
function due(s,id,source,now){
  const today=s.cal.day(now),day=shift(today,-1)
  if(s.cal.midnight(day)<now-s.retention*86400000||now-s.cal.midnight(today)<15*minutes||s.db.prepare('SELECT 1 FROM coverage WHERE site=? AND day=? AND source=?').get(id,day,source))return
  const {passed,total}=slots(s,id,day,source)
  if(passed===total)return day
}
// Count dated lines in an independent pass over the active and most recent
// rotated descriptors. Never use the checkpoint, dedupe keys or parser output.
export async function recount(s,day,format,directory,names,files){
  const start=s.cal.midnight(dayString(day)),end=s.cal.midnight(shift(day,1))
  let n=0
  for(const name of names){
    const fd=files?.get(name),path=join(directory,name)
    const info=files?fstatSync(fd):lstatSync(path)
    requireThat(info.isFile()&&info.size<=4*1024**3,'Invalid audit input')
    if(!info.size)continue
    const stream=createReadStream(files?null:path,{start:0,end:info.size-1,fd,autoClose:!files,flags:constants.O_RDONLY|constants.O_NOFOLLOW})
    const lines=createInterface({input:stream,crlfDelay:Infinity})
    try{
      for await(const line of lines){
        requireThat(line.length<=16384,'Oversized audit line')
        const stamp=format==='combined'?line.match(/^\S+ \S+ \S+ \[([^\]]+)\]/)?.[1]?.replace(/^(\d\d)\/(\w{3})\/(\d{4}):/,'$1 $2 $3 '):
          format==='extended'?line.match(/^\S+ \S+ \S+ \d{3} \S+ \S+ \S+ (\S+)/)?.[1]:line.split(' ',1)[0]
        const at=Date.parse(stamp)
        requireThat(Number.isFinite(at),'Unverifiable log timestamp')
        if(at>=start&&at<end)n++
      }
    }finally{lines.close();if(!files)stream.destroy()}
  }
  return n
}
export async function auditLogs(s,id,entry,now,ok,directory,names,files){
  sample(s,id,'logs',now,ok)
  const day=ok&&due(s,id,'logs',now)
  if(!day)return
  const k=key(id,'audit')
  const prior=JSON.parse(s.meta(k)||'null')
  if(prior?.day===day&&now-prior.at<10*minutes)return
  try{
    const paths=names.filter(n=>n===entry.log||n===entry.log+'.1')
    requireThat(paths.includes(entry.log)&&!names.includes(entry.log+'.1.gz'),'Active and plain rotation required')
    const n=await recount(s,day,entry.format,directory,paths,files)
    sealDay(s,id,day,'logs',now,n,{automatic:true})
    s.set(k,JSON.stringify({at:now,day,matched:true}))
  }catch{s.set(k,JSON.stringify({at:now,day,matched:false}))}
}
export function browserEvidence(s,id,now,ok){
  requireThat(typeof ok==='boolean'&&s.site(id).mode!=='logs','Browser evidence required')
  sample(s,id,'browser',now,ok)
  const day=ok&&due(s,id,'browser',now)
  if(!day)return
  // Cross-check the receiver heartbeat and require a real observation.
  const heart=slots(s,id,day,'receiver')
  if(heart.total!==heart.passed)return
  const view=s.db.prepare("SELECT 1 FROM facts WHERE site=? AND kind='view' AND class='likely' AND at>=? AND at<? LIMIT 1")
  if(view.get(id,s.cal.midnight(day),s.cal.midnight(shift(day,1))))sealDay(s,id,day,'browser',now,undefined,{automatic:true})
}
export function coverageProgress(s,site,now){
  const today=s.cal.day(now),yesterday=shift(today,-1)
  return ['logs','browser'].filter(source=>site.mode==='both'||site.mode===source).map(source=>{
    const {passed,total,bits}=slots(s,site.id,today,source)
    const closed=s.db.prepare('SELECT complete FROM coverage WHERE site=? AND day=? AND source=?').get(site.id,yesterday,source)
    return {source,passed,total,failed:bits.includes('0'),yesterday:closed?closed.complete?'Confirmed':'On hold':'Unconfirmed'}
  })
}
// Fingerprints must come from an operator-selected build marker. Two samples
// confirm a change, and the first observation is only a baseline.
export function observeBuild(s,id,digest,at){
  requireThat(typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest),'Invalid build fingerprint')
  s.site(id)
  const k=key(id,'release')
  transaction(s.db,()=>{
    const r=JSON.parse(s.meta(k)||'null')
    if(!r||r.active===digest){
      if(!r||r.pending)s.set(k,JSON.stringify({active:digest}))
    }else if(r.pending!==digest||at-r.first>3600000){
      s.set(k,JSON.stringify({active:r.active,pending:digest,first:at}))
    }else if(at-r.first>=minutes){
      s.db.prepare('INSERT OR IGNORE INTO deployments VALUES(?,?,?)').run(id,r.first,'observed-'+digest.slice(0,12))
      s.set(k,JSON.stringify({active:digest}))
    }
  })
}
export function externalStatus(s,id,now){
  const rows=JSON.parse(s.meta(key(id,'external'))||'[]')
  const last=rows.at(-1)
  if(!last)return null
  const recent=rows.filter(r=>r.at>now-3600000)
  return {site:id,...last,stale:last.at>now||now-last.at>150000,observed:recent.length,failed:recent.filter(r=>!r.ok).length}
}
export function registerObserver(s,digest,sites){
  requireThat(!s.demo&&typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest)&&Array.isArray(sites)&&sites.length,'Invalid observer grant')
  for(const id of sites)s.site(integer(id,1,10000000))
  s.set('observerHash',JSON.stringify({digest,sites}))
}
export function ingestChecks(s,authorization,input,now){
  const grant=JSON.parse(s.meta('observerHash')||'null')
  requireThat(!s.demo&&grant&&/^Bearer [\w-]{43}$/.test(authorization)&&same(grant.digest,hash(authorization.slice(7))),'Invalid observer',403)
  const {at,samples}=input||{}
  requireThat(Array.isArray(samples)&&samples.every(r=>r&&typeof r==='object'&&!Array.isArray(r)),'Invalid observations')
  requireThat(Number.isSafeInteger(at)&&at<=now+15000&&at>=now-90000&&Array.isArray(samples)&&samples.length>0&&samples.length<=50,'Submit recent observations')
  transaction(s.db,()=>{
    for(const {id,code,ms} of samples){
      requireThat(grant.sites.includes(id),'Unknown target',403)
      s.site(id)
      integer(ms,0,60000);integer(code,0,599)
      requireThat(!code||code>=100,'Invalid response')
      const k=key(id,'external')
      const rows=JSON.parse(s.meta(k)||'[]').filter(r=>r.at>at-3600000).slice(-59)
      requireThat(!rows.length||at-rows.at(-1).at>=30000,'Duplicate or stale observation',409)
      const pause=s.db.prepare('SELECT max(end) until FROM maintenance WHERE site=? AND start<=?').get(id,at).until
      rows.push({at,code,ms,ok:code>=200&&code<400})
      s.set(k,JSON.stringify(rows))
      const every=(n,ok)=>rows.length>=n&&rows.slice(-n).every((r,i)=>r.ok===ok&&r.at>=pause&&(!i||r.at-rows[rows.length-n+i-1].at<=120000))
      if(every(3,false))signal(s.db,id,'External unavailable',rows.at(-3).at,at,true,'Three failed checks from the external observer')
      if(every(2,true))signal(s.db,id,'External unavailable',null,at,false)
    }
  })
}
