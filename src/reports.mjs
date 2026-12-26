import {dateRange,rate,percentile,total,shift,requireThat} from './core.mjs'
import {monitoring,rules} from './monitor.mjs'
import {costsFor} from './costs.mjs'
import {key,externalStatus,coverageProgress} from './insights.mjs'
import {transaction} from './store.mjs'

// Older browser rows do not prove that the address came from a trusted proxy.
const audienceId="CASE WHEN kind='document' OR identity_source IN ('proxy','synthetic') THEN visitor END AS visitor"
const dimensions=['path','src','device','country','browser','campaign']
const classes=['verified','declared','suspected','monitor']
const counter=(map,key,n=1)=>map.set(key,(map.get(key)||0)+n)
const pairs=map=>[...map].sort((a,b)=>b[1]-a[1])
const metrics=()=>({visitors:0,views:0,visits:0,goals:0,errors:0})
function combine(rows){
  const out=metrics()
  for(const key of Object.keys(out))out[key]=rows.length&&rows.every(r=>r[key]!=null)?total(rows,key):null
  out.rate=rate(out.goals,out.visits)
  return out
}
function origin(){
  return {requests:0,likely:0,unknown:0,bots:0,errors:0,documents:0}
}
function querySites(s,scope,requested){
  const permitted=s.sites().filter(a=>scope==null||a.id===scope)
  if(requested==null||requested==='all')return permitted
  const selected=permitted.filter(a=>String(a.id)===String(requested))
  requireThat(selected.length,'Website not found',404)
  return selected
}
function audienceSites(s,scope,requested,audience){
  const allowed=querySites(s,scope,requested)
  if(audience===undefined)return allowed
  requireThat(audience==='logs'||audience==='browser','Choose browser or logs')
  const sites=allowed.filter(a=>a.mode==='both'||a.mode===audience)
  requireThat(sites.length,'The selected measurement source is unavailable')
  return audience==='logs'?sites.map(a=>({...a,mode:'logs'})):sites
}
export function listSites(s,scope,browserHosts=[]){
  return querySites(s,scope).map(site=>{
    const row=s.db.prepare('SELECT max(at) latest FROM facts WHERE site=?').get(site.id)
    const logs=s.meta('logs:'+site.id)
    const cursor=s.meta('noticeStart')
    const delivery=cursor==null?null:s.db.prepare(
      'SELECT count(*) pending,count(*) FILTER (WHERE n.attempts>=8) failed FROM notices n JOIN deliveries d ON n.sequence=d.sequence '+
      'JOIN incidents i ON i.id=d.incident WHERE n.sequence>? AND n.sent IS NULL AND i.site=?').get(Number(cursor),site.id)
    const browserAt=site.mode==='logs'?null:s.db.prepare("SELECT max(at) t FROM facts WHERE site=? AND kind='view'").get(site.id).t
    return {...site,delivery,nginx:!!s.meta('nginx:'+site.id),latest:row.latest,browserAt,browserProxy:browserHosts.includes(site.host),
      rules:rules(s,site.id),collector:logs?JSON.parse(logs):null,probe:s.meta('probe:'+site.id)??null}
  })
}
function category(path){
  const head=path?.split('/')[1]
  if(path==='/')return 'Home'
  if(!head)return 'Unclassified'
  if(['api','status','health'].includes(head))return 'API & status'
  if(['app','overview','settings','reports','dashboard','tools','teams','projects'].includes(head))return 'Application'
  if(['login','register','sign-in','signup','welcome'].includes(head))return 'Access'
  if(['contact','contact-us','booking','book','quote','demo','download'].includes(head))return 'Contact & intent'
  if(['pricing','features','plans','products','services','inventory','shop','offers','vehicles','cart','models'].includes(head))return 'Products & services'
  return 'Content'
}
function period(s,sites,days,filters,details,investigate=false){
  const group=Object.fromEntries(dimensions.map(k=>[k,new Map()]))
  const events=new Map(),exceptions=new Map(),robots=new Map(),codes=new Map(),routes=new Map()
  const problems=new Map(),times=new Map(),sections=new Map()
  function section(path){
    const name=category(path)
    if(!sections.has(name))sections.set(name,{name,requests:0,views:0,errors:0})
    return sections.get(name)
  }
  function timing(site,metric,path,client,value){
    const label=[site,metric,path,client].join('|')
    if(!times.has(label))times.set(label,{site,metric,path,client,values:[]})
    times.get(label).values.push(value)
  }
  function problem(site,type,path,client,at){
    const label=[site,type,path,client].join('|')
    if(!problems.has(label))problems.set(label,{site,type,path,client,n:0,first:at})
    const p=problems.get(label)
    p.n++;p.last=at
  }
  const vitals={LCP:[],INP:[],CLS:[],server:[]}
  const optedIn=sites.every(site=>site.privacy==='daily')
  let eligible=optedIn
  const identityGaps=[]
  const compatible=sites.every(x=>x.goal&&x.goal===sites[0].goal&&x.mode!=='logs')
  const funnel=sites.length===1&&sites[0].mode!=='logs'&&eligible?['Visit',...sites[0].funnel]:[]
  const steps=funnel.map(()=>0)
  const covered=s.db.prepare('SELECT source FROM coverage WHERE site=? AND day=? AND complete=1')
  const query=s.db.prepare('SELECT at,kind,class,name,path,src,country,device,browser,'+audienceId+',status,value,campaign FROM facts WHERE site=? AND at>=? AND at<? ORDER BY at,id')
  // Most log rows are assets or automated requests. Avoid constructing a named
  // JS object for each one, and only build session dimensions for eligible rows.
  query.setReturnArrays(true)
  const perSite=sites.map(site=>{
    const binding=s.meta('nginx:'+site.id)
    return {requestsOnly:site.mode==='logs'&&binding&&['anonymous','status'].includes(JSON.parse(binding)[1]),
      observed:false,requests:0,bots:0,errors:0,success:0}
  })
  const summary=sites.map(()=>[]),timeline=[],traffic=[]
  let complete=true
  const entries=Object.entries(filters)
  const label=(row,k)=>k==='campaign'&&!row[k]?'Untagged':row[k]
  const matches=fact=>entries.every(([key,v])=>label(fact,key)===v)
  function addVisit(visit){
    if(!details)return
    for(const dim of dimensions){
      const map=group[dim],key=label(visit,dim)
      if(!map.has(key))map.set(key,{label:key,visits:0,views:0,goals:0})
      const r=map.get(key)
      r.visits++
      r.views+=visit.views
      r.goals+=Number(visit.goal)
    }
    if(steps.length)for(let i=0;i<=visit.step;i++)steps[i]++
  }
  for(const day of days){
    const from=s.cal.midnight(day),until=s.cal.midnight(shift(day,1))
    const sum=origin()
    let dayEligible=optedIn
    let anyLogs=false,logsComplete=true
    sites.forEach((site,i)=>{
      const sources=covered.all(site.id,day).map(row=>row.source)
      const primary=site.mode==='logs'?'logs':'browser'
      const full=sources.includes(primary)
      if(site.mode!=='browser'&&!sources.includes('logs'))logsComplete=false
      if(!full)complete=false
      const counts=perSite[i]
      if(sources.includes('logs'))counts.observed=true
      const row=metrics(),people=new Set(),sessions=new Map()
      let seen=false,identityMissing=false
      for(const [at,kind,category,name,path,src,country,device,browser,visitor,status,value,campaign] of query.iterate(site.id,from,until)){
        const http=kind==='document'||kind==='request'
        if(http){
          const bot=classes.includes(category)
          anyLogs=true
          counts.observed=true
          counts.requests++;sum.requests++
          if(status>=200&&status<300)counts.success++
          sum[category==='likely'?'likely':bot?'bots':'unknown']++
          if(bot)counts.bots++
          if(status>=500){counts.errors++;sum.errors++}
          if(kind==='document'&&category==='likely')sum.documents++
          if(details){
            if(bot)counter(robots,category+' · '+name)
            if(status>=500){counter(codes,'HTTP '+status);counter(routes,path)}
            if(value!==null)vitals.server.push(value)
            if(investigate){
              const part=section(path)
              part.requests++
              if(status>=500){part.errors++;problem(site.id,'HTTP '+status,path,category,at)}
              if(value!==null)timing(site.id,'server',path,'Origin',value)
            }
          }
        }
        if(kind==='event'&&category==='server'){
          if(details&&!entries.length)counter(events,'Server · '+name)
          continue
        }
        if((primary==='logs')!==http)continue
        seen=true
        if(category!=='likely')continue
        const view=kind==='view'||kind==='document'
        if(http&&!view)continue
        const fact={at,kind,name,path,src,country,device,browser,value,campaign}
        const id=visitor
        if(!id){identityMissing=true;dayEligible=false}
        let session=id&&sessions.get(id)
        if(session&&fact.at-session.last>=1800000){
          if(session.include)addVisit(session)
          sessions.delete(id);session=null
        }
        if(view&&!session){
          const include=matches(fact)
          session={...fact,views:0,step:0,include,goal:false}
          if(id)sessions.set(id,session)
          if(include)row.visits++
        }
        if(session)session.last=fact.at
        // Without grouping, match the occurrence itself. Never impute a visit from an event.
        if(session?!session.include:entries.length&&(id||!matches(fact)))continue
        if(view){
          row.views++
          if(investigate)section(path).views++
          session.views++
          if(id)people.add(id)
          else addVisit(session)
        }else if(fact.kind==='event'){
          if(details)counter(events,fact.name)
          if(session&&id){
            if(fact.name===site.goal&&!session.goal){session.goal=true;row.goals++}
            if(fact.name===site.funnel[session.step]&&fact.at-session.at<=1800000)session.step++
          }
        }else if(fact.kind==='error'){
          row.errors++
          if(investigate)problem(site.id,name,path,browser+' · '+device,at)
          if(details)counter(exceptions,fact.name+' · '+fact.path)
        }else if(details&&fact.kind==='vital'){
          vitals[fact.name].push(fact.value)
          if(investigate)timing(site.id,name,path,browser+' · '+device,value)
        }
      }
      for(const session of sessions.values())if(session.include)addVisit(session)
      const measured=!counts.requestsOnly&&(seen||full)
      if(site.privacy==='daily'&&identityMissing)identityGaps.push({site:site.id,day})
      row.visitors=site.privacy==='daily'&&!identityMissing?people.size:null
      if(site.privacy!=='daily'||identityMissing)row.visits=null
      if(!site.goal||primary==='logs'||row.visits===null)row.goals=null
      if(primary==='logs')row.errors=null
      if(!measured)for(const k of Object.keys(row))row[k]=null
      summary[i].push({...row,complete:full})
    })
    // Partial observed counts can be displayed. A completely absent day stays unavailable.
    const observed=summary.map(rows=>rows.at(-1)).filter(x=>x.views!==null)
    const dayStats=combine(observed)
    if(!dayEligible){
      eligible=false
      dayStats.visits=dayStats.visitors=null
    }
    if(!dayEligible||!compatible)dayStats.goals=dayStats.rate=null
    timeline.push({day,...dayStats,complete:summary.every(rows=>rows.at(-1).complete)})
    traffic.push({day,complete:logsComplete&&sites.some(x=>x.mode!=='browser'),...(anyLogs||logsComplete&&sites.some(x=>x.mode!=='browser')?sum:
      Object.fromEntries(Object.keys(sum).map(k=>[k,null])))})
  }
  const valid=timeline.filter(d=>d.views!=null)
  const stats=combine(valid)
  if(!eligible){stats.visitors=stats.visits=stats.goals=stats.rate=null}
  const measures={}
  for(const [name,values] of Object.entries(vitals))measures[name]={n:values.length,value:percentile(values,name==='server'?.95:.75)}
  const groups=Object.fromEntries(dimensions.map(k=>[k,[...group[k].values()].map(r=>({...r,
    goals:eligible&&compatible?r.goals:null,rate:eligible&&compatible?rate(r.goals,r.visits):null,
    visits:eligible?r.visits:r.views})).sort((a,b)=>b.visits-a.visits)]))
  return {stats,eligible,identityGaps,complete:complete&&sites.length>0,timeline,traffic,
    sites:sites.map((site,i)=>{
      const {observed,requests,bots,errors,success}=perSite[i]
      return {id:site.id,host:site.host,...combine(summary[i].filter(x=>x.views!=null)),complete:summary[i].every(x=>x.complete),
        origin:observed?{requests,bots,errors}:null,successfulRequests:observed?success:null}
    }),
    groups,events:pairs(events),funnel:eligible?funnel.map((name,i)=>[name,stats.views===null?null:steps[i]]):[],
    sections:[...sections.values()].sort((a,b)=>b.views-a.views||b.requests-a.requests),
    problems:[...problems.values()].sort((a,b)=>b.n-a.n||b.last-a.last).slice(0,50),
    attribution:Object.keys(vitals).flatMap(metric=>[...times.values()].filter(x=>x.metric===metric)
      .sort((a,b)=>b.values.length-a.values.length).slice(0,12).map(({values,...x})=>({...x,n:values.length,value:percentile(values,metric==='server'?.95:.75)}))),
    measures,exceptions:pairs(exceptions),bots:pairs(robots),codes:pairs(codes),routes:pairs(routes)}
}
export function report(s,scope,query={},now=Date.now()){
  return transaction(s.db,()=>{
    const sites=audienceSites(s,scope,query.site,query.audience)
    requireThat(sites.length,'Add a website first',404)
    const dates=dateRange(query,s.cal,now)
    const filters={}
    for(const k of dimensions)if(query[k]){
      requireThat(typeof query[k]==='string'&&query[k].length<=128&&!/[\u0000-\u001f]/.test(query[k]),'Invalid filter')
      filters[k]=query[k]
    }
    requireThat(!query.definition||sites.length===1,'Select one site to use a goal version.')
    const end=s.cal.midnight(shift(dates.to,1))
    const definitions=sites.map(site=>{
      const rule=query.definition?site.definitions.find(v=>String(v.version)===String(query.definition)):
        site.definitions.find(v=>v.created<end)??site.definitions.at(-1)
      requireThat(rule,'Unknown goal version',404)
      site.goal=rule.goal
      site.funnel=rule.funnel
      return {site:site.id,...rule}
    })
    const current=period(s,sites,dates.days,filters,true,true)
    const hasLogs=sites.some(x=>x.mode==='logs')
    const mode=hasLogs?sites.every(x=>x.mode==='logs')?'logs':'mixed':'browser'
    const eligible=current.eligible
    const previous=current.complete&&mode!=='mixed'?period(s,sites,dates.days.map(d=>shift(d,-dates.n)),filters,true):null
    const comparable=!!previous?.complete&&eligible===previous.eligible
    const cost=costsFor(s,sites,dates.from,dates.to,current.complete&&mode!=='mixed'&&!Object.keys(filters).length?current.stats.visitors:null,
      sites.length===1&&definitions[0].created<=s.cal.midnight(dates.from)?current.stats.goals:null)
    const automation=sites.map(site=>{
      const id=site.id
      const weeks=s.db.prepare("SELECT v FROM meta WHERE k GLOB ? ORDER BY k DESC LIMIT 12").all(key(id,'week:*')).map(r=>JSON.parse(r.v))
      return {id,weeks,coverage:coverageProgress(s,site,now),build:!!s.meta(key(id,'release')),
        sync:JSON.parse(s.meta(key(id,'cost'))||'null'),external:externalStatus(s,id,now)}
    })
    return {schema:1,automation,geolocation:"Approximate country · IP Geolocation by DB-IP https://db-ip.com/ · CC BY 4.0",generatedAt:now,synthetic:s.demo,zone:s.cal.zone,dates,site:sites.length===1?sites[0].id:'all',
      measurement:{classifier:'ua-1',audience:mode,visitors:eligible?'estimated visitor-days':'unavailable',
        breakdownUnit:eligible?'Visits':'Views',complete:current.complete,comparable,filters:Object.keys(filters).length,
        definitions,appliedFilters:filters,originComplete:current.traffic.every(d=>d.complete),originSites:sites.filter(x=>x.mode!=='browser').length,
        browserSites:sites.filter(x=>x.mode!=='logs').length,
        goal:sites.every(x=>x.goal===sites[0].goal)?sites[0].goal:null},
      ...current,previous:comparable?{stats:previous.stats,timeline:previous.timeline,groups:previous.groups,traffic:previous.traffic}:null,
      monitoring:monitoring(s,sites,dates,now,query),cost}
  },true)
}
// Weekly snapshots deliberately exclude arrival times, visitor IDs and URLs.
export function weeklyReports(s,sites,now){
  const today=s.cal.day(now)
  if(now-s.cal.midnight(today)<3600000)return
  const monday=shift(today,-((new Date(today).getUTCDay()+6)%7))
  const from=shift(monday,-7),to=shift(monday,-1)
  if(s.cal.midnight(from)<now-s.retention*86400000)return
  for(const site of sites){
    const k=key(site.id,'week:'+from)
    if(s.meta(k)||site.created>=s.cal.midnight(monday))continue
    const r=report(s,site.id,{from,to},now)
    if(r.stats.views==null&&!r.monitoring.summary.checks&&!r.sites[0].origin)continue
    const {checks,scheduled,failed,uptime,p95}=r.monitoring.summary
    s.set(k,JSON.stringify({from,to,at:now,complete:r.complete,originComplete:r.measurement.originComplete,
      goal:r.measurement.goal,...r.stats,serverErrors:r.sites[0].origin?.errors??null,checks,scheduled,failed,uptime,p95}))
  }
}
export function live(s,scope,requested,now=Date.now(),audience){
  const sites=audienceSites(s,scope,requested,audience)
  const rows=[],active=new Set()
  let count=0,missingIdentity=false
  for(const a of sites){
    let latest=0
    const allowed=a.mode==='logs'?'document':'view'
    for(const r of s.db.prepare("SELECT at,"+audienceId+",path,src,country FROM facts WHERE site=? AND kind=? AND class='likely' AND at BETWEEN ? AND ? ORDER BY at DESC").iterate(a.id,allowed,now-300000,now)){
      count++
      if(r.visitor)active.add(r.visitor);else missingIdentity=true
      if(latest++>=16)continue
      rows.push({site:a.id,host:a.host,path:r.path,src:r.src,country:r.country,age:Math.floor((now-r.at)/1000)})
    }
  }
  return {generatedAt:now,views:count||null,estimated:sites.length&&sites.every(a=>a.privacy==='daily')&&count&&!missingIdentity?active.size:null,
    rows:rows.sort((a,b)=>a.age-b.age).slice(0,16),synthetic:s.demo}
}
export function csv(data){
  const rows=[['Web-Stats',data.synthetic?'Synthetic':'Observed inputs',data.zone,data.dates.from,data.dates.to],
   ['scope',data.sites.map(s=>s.host).join(' '),data.measurement.audience,data.complete?'Complete':'Partial'],
   ['day','estimated visitor-days','visits','views','conversions','conversion percent','coverage']]
  for(const [dimension,value] of Object.entries(data.measurement.appliedFilters))rows.splice(rows.length-1,0,['filter',dimension,value])
  for(const rule of data.measurement.definitions)rows.splice(rows.length-1,0,['definition',rule.site,rule.version,rule.goal,rule.funnel.join(' > ')])
  for(const d of data.timeline)rows.push([d.day,d.visitors,d.visits,d.views,d.goals,d.rate,d.complete?'Complete':'Partial'])
  rows.push(['dimension','label',data.measurement.breakdownUnit,'views','goals','goal percent'])
  for(const [dim,items] of Object.entries(data.groups))for(const r of items)rows.push([dim,r.label,r.visits,r.views,r.goals,r.rate])
  rows.push(['day','origin requests','likely browser','bot signals','unknown','5xx','coverage'])
  for(const r of data.traffic)rows.push([r.day,r.requests,r.likely,r.bots,r.unknown,r.errors,r.complete?'Complete':'Partial'])
  if(data.measurement.originSites){
    rows.push(['site','origin requests','bot signals','5xx','views','estimated visitor-days'])
    for(const r of data.sites)rows.push([r.host,r.origin?.requests,r.origin?.bots,r.origin?.errors,r.views,r.visitors])
  }
  for(const k of ['events','funnel','exceptions','bots','codes','routes'])for(const [label,v] of data[k])rows.push([k,label,v])
  rows.push(['day','successful check p95 ms','observed','scheduled','availability percent','failed','maintenance exclusions'])
  data.monitoring.daily.forEach((r,i)=>rows.push([data.dates.days[i],r.p95,r.checks,r.scheduled,r.uptime,r.failed,r.excluded]))
  for(const r of data.monitoring.history)rows.push(['incident',r.site,r.kind,r.started,r.opened,r.ack,r.recovered])
  if(data.monitoring.comparison){
    const selected=data.monitoring.releases.find(r=>r.id===data.monitoring.release)
    rows.push(['Deployment',selected.site,selected.version,selected.at,'UTC milliseconds'])
    for(const [period,metrics]of Object.entries(data.monitoring.comparison))for(const [k,v]of Object.entries(metrics))rows.push([period,k,v])
  }
  for(const [k,v]of Object.entries(data.measures))rows.push([k,'samples',v.n,'percentile',v.value])
  rows.push(['site','issue','route','client or class','count','first ms','last ms'])
  for(const x of data.problems)rows.push([x.site,x.type,x.path,x.client,x.n,x.first,x.last])
  rows.push(['site','metric','route','client','samples','p75 (origin p95)'])
  for(const x of data.attribution)rows.push([x.site,x.metric,x.path,x.client,x.n,x.value])
  rows.push(['geolocation',data.geolocation])
  for(const [k,v] of Object.entries(data.cost))rows.push(['cost',k,v])
  return rows.map(row=>row.map(v=>'"'+String(v??'Unavailable').replace(/^[\x00-\x20]*[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n'
}
