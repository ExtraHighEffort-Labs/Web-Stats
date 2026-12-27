import {shift,dateRange,requireThat,integer,total} from './core.mjs'
import {signal} from './monitor.mjs'
import {transaction} from './store.mjs'
import {costsFor} from './costs.mjs'

const fields=['product','version','os','country','source','medium','campaign','channel','purpose','landing']
const counters=['views','demos','copies','clicks','visitors','clicked','converted','starts','completed','uniques','requests','failed','interrupted','ranges','retries','resumed','duplicates','bytes','redirects']
const statements=new WeakMap()
// The only durable observations are bounded, daily aggregate cells. No journey or request IDs.
export function record(s,id,day,attributes,values){
 let insert=statements.get(s)
 if(!insert){
  const add=counters.map(c=>c+'='+c+'+excluded.'+c).join(',')
  insert=s.db.prepare('INSERT INTO distribution VALUES(?,?,?'+',?'.repeat(counters.length)+') ON CONFLICT DO UPDATE SET '+add)
  statements.set(s,insert)
 }
 const dims=JSON.stringify(fields.map(k=>attributes[k]||'Unknown'))
 insert.run(id,day,dims,...counters.map(k=>values[k]??0))
}
export function saveInfo(s,id,day,kind,value){
 s.db.prepare('INSERT OR REPLACE INTO distribution_info VALUES(?,?,?,?)').run(id,day,kind,JSON.stringify(value))
}
export function info(s,id,day,kind){
 const row=s.db.prepare('SELECT data FROM distribution_info WHERE site=? AND day=? AND kind=?').get(id,day,kind)
 return row?JSON.parse(row.data):null
}
function coverage(s,id,from,to){
 const rows=s.db.prepare("SELECT day,data FROM distribution_info WHERE site=? AND kind='heartbeat' AND day BETWEEN ? AND ?").all(id,from,to)
 return rows.filter(r=>JSON.parse(r.data).length===(s.cal.midnight(shift(r.day,1))-s.cal.midnight(r.day))/300000).map(r=>r.day)
}
function summary(s,id,from,to){
 return s.db.prepare('SELECT sum(completed) completed,sum(starts) starts,sum(bytes) bytes,sum(failed) failed,sum(requests) requests,sum(visitors) visitors,sum(converted) converted FROM distribution WHERE site=? AND day BETWEEN ? AND ?').get(id,from,to)
}
// Keep one total through the end of the billing month even with seven-day retention.
const monthEnd=day=>new Date(Date.UTC(+day.slice(0,4),+day.slice(5,7),0)).toISOString().slice(0,10)
export const monthUsage=(s,id,day)=>info(s,id,monthEnd(day),'egress')??0
export function addUsage(s,id,day,bytes){
 saveInfo(s,id,monthEnd(day),'egress',monthUsage(s,id,day)+bytes)
}
export function downloadJobs(s,id,now,limit){
 const today=s.cal.day(now),yesterday=shift(today,-1)
 const slot=Math.floor((now-s.cal.midnight(today))/300000)
 transaction(s.db,()=>{
  const beats=info(s,id,today,'heartbeat')||[]
  if(!beats.includes(slot))saveInfo(s,id,today,'heartbeat',[...beats,slot])
  const day=summary(s,id,today,today)
  const prior=summary(s,id,shift(today,-7),yesterday)
  const month=Math.max(monthUsage(s,id,today),summary(s,id,today.slice(0,8)+'01',today).bytes||0)
  const anomaly=(name,active,detail)=>signal(s.db,id,name,s.cal.midnight(today),now,active,detail)
  anomaly('Download failures',day.requests>=10&&day.failed/day.requests>=.2,'At least 20% failed across 10 or more file requests today.')
  anomaly('Download spike',day.completed>=50&&prior.completed>0&&day.completed>3*prior.completed/7&&
    coverage(s,id,shift(today,-7),yesterday).length===7,'More than three times the previous seven-day average.')
  anomaly('Delivery bandwidth',month>=limit*.8,'At least 80% of the configured monthly delivery budget used.')
  const sync=info(s,id,'','sync')
  if(sync?.at)anomaly('Release verification',sync.errors.length>0||now-sync.at>3*3600000,'One or more release checks failed or discovery is stale.')
  // Most recent closed Monday–Sunday, including after a missed Monday run.
  const end=shift(yesterday,-new Date(yesterday).getUTCDay()),start=shift(end,-6)
  const last=info(s,id,end,'week')
  if(s.site(id).created<s.cal.midnight(shift(end,1))&&(!last||end===yesterday&&slot<=12)){
   saveInfo(s,id,end,'week',{start,end,days:coverage(s,id,start,end).length,...summary(s,id,start,end)})
  }
 })
}
function github(s,id,from,to){
 const before=shift(from,-1)
 const rows=s.db.prepare("SELECT day,data FROM distribution_info WHERE site=? AND kind='github' AND day BETWEEN ? AND ? ORDER BY day").all(id,before,to)
 const assets=new Map()
 for(const {day,data} of rows){
  for(const a of JSON.parse(data)){
   const key=[a.product,a.version,a.name,a.sha].join('/')
   const old=assets.get(key)
   assets.set(key,{...a,day,baseline:day===before?a.count:old?.baseline})
  }
 }
 return [...assets.values()].filter(a=>a.day>=from).map(({baseline,...a})=>({...a,
  change:baseline!=null&&a.day===to&&a.count>=baseline?a.count-baseline:null}))
}
export function downloadsReport(s,scope,query,now){
 return transaction(s.db,()=>{
  const dates=dateRange(query,s.cal,now),{from,to,n,today}=dates,previous=shift(from,-n)
  const allowed=s.sites().filter(x=>scope==null||x.id===scope)
  const id=query.site&&query.site!=='all'?integer(Number(query.site),1,1e7):null
  requireThat(!id||allowed.some(a=>a.id===id),'Website not found',404)
  const selected=allowed.filter(a=>!id||a.id===id)
  const badges=s.db.prepare('SELECT id,ack FROM incidents WHERE site=? AND recovered IS NULL')
  const openIncidents=selected.flatMap(site=>badges.all(site.id))
  const sites=selected.filter(a=>info(s,a.id,'','profile'))
  if(sites.length!==1)return {dates,synthetic:s.demo,available:false,multiple:sites.length>1,openIncidents}
  const site=sites[0],profile=info(s,site.id,'','profile')
  const rows=s.db.prepare('SELECT * FROM distribution WHERE site=? AND day BETWEEN ? AND ? ORDER BY day LIMIT 50001').all(site.id,previous,to)
  requireThat(rows.length<=50000,'Choose a shorter period to view all downloads.',413)
  const days=coverage(s,site.id,previous,to)
  const current=rows.filter(r=>r.day>=from)
  const completed=total(current,'completed')
  let cost={amount:null,reason:'Requires closed days with all delivery samples and at least one completed download.'}
  if(to<today&&days.filter(d=>d>=from).length===n&&completed){
   const c=costsFor(s,[site],from,to,completed)
   cost=c.amount==null?{amount:null,reason:c.reason}:{amount:c.amount,currency:c.currency,quality:c.quality,perDownload:c.perVisitorDay}
  }
  const weeks=s.db.prepare("SELECT data FROM distribution_info WHERE site=? AND kind='week' ORDER BY day DESC LIMIT 12").all(site.id).map(a=>JSON.parse(a.data))
  const alerts=s.db.prepare("SELECT kind,detail,opened FROM incidents WHERE site=? AND recovered IS NULL AND kind IN ('Download spike','Download failures','Delivery bandwidth','Release verification')").all(site.id)
  const {at,errors,used,limit}=info(s,site.id,'','sync')||{}
  const month=Math.max(monthUsage(s,site.id,today),summary(s,site.id,today.slice(0,8)+'01',today).bytes||0)
  return {dates,available:true,synthetic:s.demo,generatedAt:now,profile,estimates:site.privacy==='daily',
   campaigns:site.campaigns,days,cost,weeks,alerts,openIncidents,cache:{at,errors,used,limit,month},github:github(s,site.id,from,to),
   rows:rows.map(({site,dimensions,...row})=>{
    const values=JSON.parse(dimensions)
    return {...row,...Object.fromEntries(fields.map((k,i)=>[k,values[i]]))}
   })}
 },true)
}
