'use strict';

const $ = (q,root=document)=>root.querySelector(q)
const root = document.documentElement, modal = $('#overlay'), report = $('#report')
root.classList.add('standalone')
const esc = x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const fmt = n=>n==null?'—':n.toLocaleString('en-US',{maximumFractionDigits:1})
const percent = (n,d)=>d&&n!=null?fmt(100*n/d)+'%':'—'
const paths={
 downloads:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 copy:'M9 9h12v12H9zM15 6V3H3v12h3',
 overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 live:'M2 12h5l3-9 4 18 3-9h5', traffic:'M3 18l6-7 4 3 8-10M14 4h7v7',
 pages:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4',
 sources:'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM16 8l-2.5 5.5L8 16l2.5-5.5Z',
 audience:'M9 12a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm-7 8a7 6 0 0 1 14 0M16 5a3 3 0 0 1 0 6m2 4q4 1 4 5',
 bots:'M4 8h16v12H4zM12 8V4m-2 0h4M8 13v2m8-2v2M2 12v4m20-4v4',
 goals:'M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5m0 5 8-8m-3-1v4h4',
 funnel:'M3 4h18v3H3zm3 7h12v3H6zm3 7h6v3H9z',
 monitor:'M3 5h18v13H3zM6 12h3l2-4 3 7 2-3h2M9 21h6',
 health:'M3 18a10 10 0 1 1 18 0ZM12 15l5-6m-5-2v1m-6 4h1m10 0h1',
 alerts:'M5 10a7 7 0 0 1 14 0v5l2 3H3l2-3Zm5 11h4',
 costs:'M3 6h18v14H3zM3 6l14-3v3m4 5h-6v4h6',
 settings:'M4 7h7m4 0h5M4 17h3m4 0h9M11 4h4v6h-4zM7 14h4v6H7z',
 down:'m7 10 5 5 5-5',switch:'m8 9 4-4 4 4m-8 6 4 4 4-4',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
 menu:'M3 6h18M3 12h18M3 18h18',moon:'M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
 compare:'M3 8h17l-4-4M21 16H4l4 4',filter:'M3 6h18M6 12h12M10 18h4',
 export:'M12 3v12M7 10l5 5 5-5M4 15v5h16v-5',close:'M6 6l12 12M18 6 6 18',
 line:'M3 19V5M3 19h18M6 14l4-5 4 3 6-7',bar:'M5 19V9m7 10V4m7 15v-7',
 table:'M3 4h18v16H3zM3 10h18M3 15h18M10 4v16',arrow:'M4 12h16m-6-6 6 6-6 6',
 code:'M9 3H7q-2 0-2 2v4q0 3-3 3 3 0 3 3v4q0 2 2 2h2M15 3h2q2 0 2 2v4q0 3 3 3-3 0-3 3v4q0 2-2 2h-2',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 4v-5m0-4v.3',
 check:'M4 12l5 5L20 6',plus:'M4 12h16M12 4v16',link:'M10 8 13 5a4 4 0 0 1 6 6l-3 3M14 16l-3 3a4 4 0 0 1-6-6l3-3m-1 5 10-10',
 globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3q-9 9 0 18 9-9 0-18Z',
 device:'M3 4h18v13H3zM8 21h8m-4-4v4',phone:'M7 2h10v20H7zM11 18h2',
 play:'M6 4l14 8-14 8Z',pause:'M8 5v14m8-14v14',left:'M18 12H5l6-6m-6 6 6 6',
 layer:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'
}
const icon = (id,w=16)=>`<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[id]}"/></svg>`
const btn=(act,body,cl='btn',extra='')=>`<button type="button" class="${cl}" data-act="${esc(act)}" ${extra}>${body}</button>`
const ib=(act,id,label,cl='iconbtn')=>btn(act,icon(id),cl,`title="${esc(label)}" aria-label="${esc(label)}"`)
const press=v=>`aria-pressed="${v}"`
const screens={overview:'Overview',live:'Live traffic',pages:'Pages',sources:'Sources',audience:'Audience',bots:'Bot traffic',goals:'Events & goals',funnel:'Funnels',downloads:'Downloads',monitor:'Monitor production',health:'Performance & errors',alerts:'Alerts',costs:'Costs',settings:'Settings'}
let distribution
const mark=(id)=>id?`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18"><rect width="18" height="18" rx="5" fill="${['','#6c52e4','#126d67','#ae423b'][id]||'#646b77'}"/><path fill="white" d="${id===1?'M4 4h10l-2 3H4zM4 8h7l-2 3H4zM4 12h3v3H4z':id===2?'m3 11 7-8h4l-7 8zm4 4 7-8v5l-3 3z':'M3 13V5h3l3 4 3-4h3v8h-3V9l-3 4-3-4v4Z'}"/></svg>`:icon('layer',18)
const dims={path:'Entry page',src:'Source',campaign:'Campaign',country:'Country',device:'Device',browser:'Browser'}
let keys,diagnostics,account,sites=[],siteList=[],D,L,owner=false,today
const S={site:1,screen:'overview',metric:0,from:0,to:0,compare:true,chart:'line',filters:{},gap:false,paused:false,window:1,deployment:''}
const DAY=86400000,ordinal=str=>Math.round(Date.parse(str)/DAY)
const day=n=>new Date(n*DAY),iso=n=>day(n).toISOString().slice(0,10)
const stamp=n=>day(n).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
const range=(a,b)=>a===b?stamp(a):stamp(a)+' – '+stamp(b)
const join=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
const dark=()=>root.dataset.mode?root.dataset.mode==='dark':matchMedia('(prefers-color-scheme: dark)').matches
const length=()=>S.to-S.from+1
const selected=()=>siteList.find(s=>s.id===S.site)
const isEmpty=()=>!siteList.length
const totalOf=(rows,k)=>rows.reduce((n,r)=>n+(r[k]||0),0)
const sum=(rows,k)=>rows.some(r=>r[k]!=null)?totalOf(rows,k):null
const compare=()=>!!(S.compare&&D?.previous)
const stampTime=ms=>ms?new Date(ms).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:account.zone}):'Unavailable'
const value=(v,i)=>v==null?'—':fmt(v)+(i==='rate'||keys[i]==='rate'?'%':'')
let totals={},prev={},series=[],prevseries=[],days=[],raw=[],incidents=[],choices={},metricNames=[],inboxFilter='all'
const titledGoal=()=>D?.measurement.goal||'No common goal'
const missing=d=>dailyOrigin(d).requests==null
const dailyOrigin=d=>raw[d-S.from]
function peakBotDay(){
 return raw.map((row,i)=>({...row,d:S.from+i})).sort((a,b)=>(b.bots??-1)-(a.bots??-1))[0]
}
function compute(){
 incidents=(S.screen==='downloads'?distribution?.openIncidents:D?.monitoring.alerts)||[]
 S.ack=new Set(incidents.filter(r=>r.ack).map(r=>r.id))
 if(!D)return
 keys=['visitors','views','goals','rate']
 totals=D.stats;prev=D.previous?.stats||{}
 S.gap=!D.complete
 series=D.timeline;prevseries=D.previous?.timeline||[]
 days=D.dates.days.map(ordinal);raw=D.traffic
 metricNames=['Est. visitor-days',D.measurement.audience==='logs'?'Document requests':D.measurement.audience==='mixed'?'Views · mixed':'Pageviews','Conversions','Conversion rate']
 if(D.measurement.audience==='logs'){
   // Keep site-wide HTTP counters separate from filtered audience metrics.
   const append=(stats,rows)=>({...stats,requests:sum(rows,'requests'),bots:sum(rows,'bots'),http5xx:sum(rows,'errors')})
   const joinDays=period=>period.timeline.map((day,i)=>append(day,[period.traffic[i]]))
   totals=append(totals,raw);series=joinDays(D)
   if(D.previous){prev=append(prev,D.previous.traffic);prevseries=joinDays(D.previous)}
   keys=totals.visitors!=null?['visitors','views','requests','http5xx']:
     totals.views!=null?['requests','views','bots','http5xx']:['requests','http5xx']
   const names={visitors:'Est. visitor-days',views:'Document requests',bots:'Bot signals',requests:'Total requests',http5xx:'HTTP 5xx'}
   metricNames=keys.map(k=>names[k])
 }
 if(S.metric>=keys.length)S.metric=0
 if(totals[keys[S.metric]]==null&&totals.views!=null&&S.metric===0)S.metric=1
 for(const k of Object.keys(dims))choices[k]=D.groups[k].map(r=>r.label)
}
function grouped(k){
 const rows=new Map(D.groups[k].map(r=>[r.label,{...r,base:0,baseGoals:0}]))
 if(compare())for(const r of D.previous.groups[k]){
  if(!rows.has(r.label))rows.set(r.label,{label:r.label,visits:0,goals:0})
  const a=rows.get(r.label)
  a.base=r.visits;a.baseGoals=r.goals
 }
 return [...rows.values()].map(r=>({...r,change:r.visits-r.base,growth:r.base?r.visits/r.base:-1,goalChange:r.goals==null?null:r.goals-r.baseGoals}))
}
// A reverse proxy may mount the workspace in a directory on a private host.
const pageAPI='api/v1/'
let pending=0,active=false,sessionEpoch=0
async function api(path,body){
 const started=sessionEpoch
 const r=await fetch(path,{method:body?'POST':'GET',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined})
 const payload=r.status===204?null:await r.json().catch(()=>null)
 if(started!==sessionEpoch)throw Error('Session changed.')
 if(!r.ok){
  if(r.status===401&&active)login(false,account?.synthetic)
  throw Error(payload?.error||'Request failed (HTTP '+r.status+'). Try again.')
 }
 if(payload==null&&r.status!==204)throw Error('Unexpected server response. Try again.')
 return payload
}
function sourceChoice(){
 if(account?.synthetic)return null
 if(!['overview','pages','audience','sources','live'].includes(S.screen))return null
 const rows=selected()?[selected()]:siteList
 if(!rows.some(a=>a.mode==='both'))return null
 return {logs:rows.filter(a=>a.mode!=='browser').length,browser:rows.filter(a=>a.mode!=='logs').length}
}
const scopeParams=()=>({site:S.site||'all',...(sourceChoice()?{audience:S.audience}:{})})
const liveEndpoint=()=>pageAPI+'live?'+new URLSearchParams(scopeParams())
const endpoint=()=>new URLSearchParams({...scopeParams(),from:iso(S.from),to:iso(S.to),window:S.window,deployment:S.deployment,definition:S.definition||'',...(isReport()?S.filters:{})})
function login(setup,demo){
 sessionEpoch++;pending++;active=false;D=L=distribution=diagnostics=null;siteList=[];sites=[];account=null;owner=false
 dismissPicker()
 if(modal.open)modal.close()
 modal.innerHTML='';reportPicker.innerHTML='';siteMenu.innerHTML='';navMenu.innerHTML='';exportMenu.innerHTML=''
 $('#rail').innerHTML=''
 report.removeAttribute('aria-busy')
 report.innerHTML=`<div class="login-wrap"><div class="entry"><div class="brand">${glyph} Web-Stats</div>
 <div><h1>${setup?'Create the owner account':'Welcome back'}</h1><p class="dim">${demo?'Synthetic demo workspace':'Private analytics · EffortKit 05'}</p></div>
 <form id="account" method="post">
 ${setup?'<label>One-time setup code<input name="code" required autocomplete="one-time-code" spellcheck="false" autocapitalize="none" aria-describedby="code-help"></label><small id="code-help">Use the code from your terminal within 15 minutes. To get a new code, run <code>docker compose run --rm setup</code> or <code>npm run setup</code> on your host.</small>':''}
 <label>Account name<input required name="login" autocomplete="username" minlength="2" maxlength="32" pattern="[A-Za-z0-9_\\-]+"></label>
 <label>Password<input type="password" name="password" minlength="14" maxlength="256" required autocomplete="${setup?'new-password':'current-password'}"></label>
 ${setup?'<small>Use at least 14 characters. Save the password in your password manager.</small>':''}
 <p class="form-error" role="alert"></p><button class="primary">${setup?'Create account':'Sign in'} ${icon('arrow')}</button></form></div></div>`
 $('#account').onsubmit=async e=>{
  e.preventDefault()
  const button=$('button',e.target)
  button.disabled=true
  try{
   await api(setup?'api/setup':'api/login',Object.fromEntries(new FormData(e.target)))
   e.target.reset()
   await start()
  }catch(err){$('.form-error',e.target).textContent=err.message}
  finally{button.disabled=false}
 }
}
async function start(){
 try{
  const status=await api('api/status')
  if(status.setup)return login(true,status.synthetic)
  try{account=await api(pageAPI+'sites')}catch(e){
   if(e.message==='Sign in first')return login(false,status.synthetic)
   throw e
  }
  sessionEpoch++;active=true;owner=account.role==='owner'
  siteList=account.sites;sites=['All websites']
  for(const site of siteList)sites[site.id]=site.host
  today=ordinal(account.today)
  const to=account.synthetic?today-1:today
  const fleet=siteList.length>1&&siteList.every(a=>a.mode==='logs'||a.nginx)
  S.audience=fleet?'logs':'browser'
  Object.assign(S,{site:fleet?0:siteList[0]?.id||0,from:to-29,to,screen:'overview',filters:{},metric:0,deployment:'',definition:'',paused:false})
  await refresh()
 }catch(e){showFailure(e)}
}
function showFailure(e){
 if(!active&&$('#account'))return
 report.innerHTML=`<div class="login-wrap"><section class="entry"><h1>Report unavailable</h1><p>${esc(e.message)}</p>${btn('retry','Try again','primary')}</section></div>`
}
async function refresh(action='',navigate=false,source=action){
 if(!active)return
 const revision=++pending
 report.setAttribute('aria-busy','true')
 try{
  if(S.screen==='settings'){
   const [info,health]=await Promise.all([api(pageAPI+'sites'),owner?api(pageAPI+'diagnostics'):null])
   if(revision!==pending)return
   setSites(info);diagnostics=health
  }else if(!siteList.length){D=null;L=null}
  else if(S.screen==='downloads'){
   const data=await api(pageAPI+'downloads?'+endpoint())
   if(revision!==pending)return
   distribution=data;D=null;L=null
  }
  else if(S.screen==='live'){
   const live=await api(liveEndpoint())
   if(revision!==pending)return
   L=live
  }
  else{
   const [data,live]=await Promise.all([api(pageAPI+'report?'+endpoint()),S.screen==='overview'?api(liveEndpoint()):null])
   if(revision!==pending)return
   D=data;L=live
  }
  if(revision===pending){render(action,navigate,source);return true}
 }catch(e){if(revision===pending)showFailure(e)}
 finally{if(revision===pending)report.removeAttribute('aria-busy')}
}
async function reloadSites(){setSites(await api(pageAPI+'sites'))}
function setSites(info){
 account=info
 siteList=account.sites;sites=['All websites']
 for(const site of siteList)sites[site.id]=site.host
}
function footer(){
 return `<footer class="between foot"><div class="meta row">${glyph}<span>ExtraHighEffort Labs · EffortKit 05 &nbsp; / &nbsp; ${account.synthetic?'Synthetic demo · ':''}${esc(account.zone)}${D?' · '+iso(S.from)+' – '+iso(S.to):''}</span></div><div class="row">${btn('method',icon('info',14)+'Metric guide','plain')}${btn('logout','Sign out','plain')}</div></footer>`
}
function filters(){
 if(!D||!dates())return ''
 const activeFilters=Object.entries(S.filters)
 let line=activeFilters.length?(isReport()?`<div class="row wrap">${activeFilters.map(([k,v])=>btn('remove:'+k,`${dims[k]} · ${esc(v)}${icon('close',13)}`,'chip')).join('')}${btn('clear','Clear all','plain')}</div>`:'<small>Audience filters are paused on this site-wide report.</small>'):''
 const warnings=[]
 if(!account.browserAddress&&D.sites.some(a=>siteList.some(x=>x.id===a.id&&x.privacy==='daily'&&x.mode!=='logs'))){
  warnings.push('Browser visitor estimates require a trusted address source. New views are counted without visitor IDs.')
 }
 if(D.identityGaps.length&&account.browserAddress)warnings.push('Some days have no confirmed browser identity source. Visitor totals are unavailable for this period.')
 if(!D.complete)warnings.push(`Partial coverage · ${series.filter(d=>d.complete).length}/${length()} closed days confirmed. Counts include observed data only.`)
 if(D.measurement.originSites&&!D.measurement.originComplete&&['overview','monitor','health','bots'].includes(S.screen))warnings.push('Origin counts are partial.')
 if(D.measurement.originSites&&D.measurement.originSites<D.sites.length)warnings.push('Origin data covers '+D.measurement.originSites+' of '+D.sites.length+' sites.')
 if(D.measurement.audience==='mixed')warnings.push('Mixed view sources. Select one website to compare.')
 if(D.measurement.audience==='logs'){
   warnings.push('Document requests count successful likely-browser loads where supported. HTTP totals include all requests.')
   if(activeFilters.length)warnings.push('Audience filters leave HTTP totals and bot signals unchanged.')
 }
 if(!compare()&&S.compare&&D.complete&&isReport())warnings.push('No complete comparison window.')
 if(isReport()&&selected()?.definitions.length>1){
   const version=D.measurement.definitions[0].version
   line+='<div class="between wrap definition"><small>Goal v'+version+' applies to both periods.</small><select aria-label="Goal version" id="definition"><option value="">As of end date</option>'+
    selected().definitions.map(d=>'<option value="'+d.version+'" '+(String(d.version)===S.definition?'selected':'')+'>v'+d.version+' · '+esc(d.goal||'No goal')+' · '+stampTime(d.created)+'</option>').join('')+'</select></div>'
 }
 return line+(warnings.length?`<div class="note">${esc(warnings.join(' '))}</div>`:'')
}
const isReport=()=>['overview','pages','sources','audience','goals','funnel','health'].includes(S.screen)
const dates=()=>!['live','settings','alerts'].includes(S.screen)
const routeBtn=(screen,content,cl='')=>btn('go:'+screen,content,cl)
const glyph=`<svg aria-hidden="true" class="brandmark" width="35" height="28" viewBox="0 0 38 30"><path fill="currentColor" d="M1 3h7l4 14L16 3h6l4 14L30 3h7l-7 24h-7l-4-13-4 13H8z"/><path d="m12 17 1.9 6-1 4h-2l-1.8-6.3zm14 0 1.8 6L27 27h-2l-1.7-6.4z" fill="#151584" opacity=".38"/></svg>`
const brand=()=>btn('go:overview',glyph+'<span>Web-Stats</span>','brand','aria-label="Web-Stats overview"')
const groups=[
 ['Traffic',['live','sources','pages','audience','bots']],
 ['Conversions',['goals','funnel']],
 ['Monitor',['monitor','health','alerts']]
]
let sorts={}
let detail={by:'src',geo:'country',mix:'likely'}
const markArrow=(positive=true)=>`<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${positive?'M3 12 12 3M4 3h8v8':'m3 4 9 9m-8 0h8V5'}"/></svg>`
const diff=(x,y,mode='percent',lowerIsBetter=false)=>{
 if(!compare())return ''
 if(x==null||y==null||(!y&&mode==='percent'))return '<span class="diff dim">—</span>'
 const num=mode==='percent'?100*(x-y)/y:x-y,abs=Math.abs(num)
 const sign=lowerIsBetter?-num:num
 return `<span class="diff ${sign>0?'good':sign<0?'bad':'dim'}" aria-label="${num>0?'up':num<0?'down':'unchanged'} ${fmt(abs)}${mode==='percent'?' percent':''}">${num?markArrow(num>0):''}${abs>0&&abs<.05?'&lt;0.1':fmt(abs)}${mode==='percent'?'%':''}</span>`
}
function navLink(k){return btn('go:'+k,icon(k,17)+screens[k]+(k==='alerts'?`<span class="end">${incidents.length-S.ack.size} open</span>`:''),'choice',S.screen===k?'aria-current="page"':'')}
function pickerAttrs(id){
 return `aria-haspopup="${id==='report-picker'?'dialog':'menu'}" aria-controls="${id}" aria-expanded="false" popovertarget="${id}"`
}
function rail(mobile=false){
 if(mobile)return `<nav aria-label="All views">${btn('search',icon('search')+'Find or jump <kbd class="end">Ctrl K</kbd>','choice')}${Object.keys(screens).map(navLink).join('')}</nav>`
 const tab=(label,act,current,group=false)=>btn(act,label+(group?icon('down',14):''),'',(current?'aria-current="page" ':'')+(group?pickerAttrs('nav-menu'):''))
 return `<div id="bar" class="row">
 ${ib('menu','menu','Navigation','mobile')}
 <div class="ident row">${brand()}<i class="divider"></i>${btn('sites',mark(S.site)+`<span class="cut">${esc(sites[S.site])}</span>`+icon('switch',14),'switcher',pickerAttrs('site-menu'))}</div>
 <nav aria-label="Reports">${tab('Overview','nav:overview',S.screen==='overview',true)}${groups.map(([name,items],i)=>tab(name,'nav:'+i,items.includes(S.screen),true)).join('')}${tab('Downloads','go:downloads',S.screen==='downloads')}${tab('Costs','go:costs',S.screen==='costs')}</nav>
 <div class="row utilities end">
 ${account.synthetic?btn('demo','Demo','demo','aria-label="Synthetic data"'):''}
 ${ib('search','search','Find or jump (Ctrl K)','utilitySearch')}
 ${ib('go:alerts','alerts',`Alerts, ${incidents.length-S.ack.size} open`,S.ack.size<incidents.length?'flag':'')}
 ${ib('theme',dark()?'sun':'moon',dark()?'Use light mode':'Use dark mode','')}
 ${ib('go:settings','settings','Settings','wide')}</div></div>`
}
function header(){
 const active=Object.keys(S.filters).length
 const counts=sourceChoice()
 const selector=counts?tabs('audienceSource',Object.entries(counts).map(([k,n])=>[k,(k==='logs'?'Server logs':'Browser')+(S.site?'':' · '+n)]),S.audience):''
 const action=dates()&&!isEmpty()?`
 ${btn('dates',icon('calendar')+(S.to===today&&length()===1?'Today':range(S.from,S.to))+icon('down',14),'btn',pickerAttrs('report-picker'))}
 ${isReport()?btn('filter',icon('filter')+'Filter'+(active?' ('+active+')':''),'btn',pickerAttrs('report-picker')):''}
 ${isReport()&&!['funnel','health'].includes(S.screen)?btn('compare',icon('compare')+'<span class="compact">Compare</span>','btn',`aria-label="Compare previous period" title="Compare previous period" ${press(S.compare)}`):''}
 ${S.screen==='downloads'?btn('reloadDownloads','Refresh','btn'):btn('export',icon('export')+'<span>Export</span>','primary','aria-label="Export report" '+pickerAttrs('export-menu'))}`
 : S.screen==='live'&&!isEmpty()?btn('pause',icon(S.paused?'play':'pause')+(S.paused?'Resume':'Pause')):S.screen==='settings'&&owner&&!account.synthetic?btn('add',icon('plus')+'Add website','primary'):S.screen==='alerts'&&selected()&&owner?btn('newrule',icon('settings')+'Edit rules','primary'):''
 return `<header class="between title wrap"><div class="row"><h1>${screens[S.screen]}</h1>
 ${S.screen==='overview'&&!isEmpty()?routeBtn('live',liveStatus(),'live'):''}</div>${selector}${action?`<div class="actions">${action}</div>`:''}</header>`
}
const box=(title,action,body)=>`<section class="box"><div class="boxhead"><h2>${title}</h2>${action}</div>${body}</section>`
const pad=body=>`<div class="pad">${body}</div>`
const stat=(title,v,sub='')=>`<div><div class="mname">${title}</div><div class="num">${v}</div><small>${sub}</small></div>`
const statbar=body=>`<section class="stats box pad">${body}</section>`
const row=(title,detail,v)=>`<div class="pair"><div class="flex"><b>${title}</b><div class="meta">${detail}</div></div>${v}</div>`
const table=(caption,heads,rows,cl='')=>`<div class="tablewrap"><table class="${cl}"><caption class="sr">${caption}</caption><thead><tr>${heads.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr><th scope="row">${r[0]}</th>${r.slice(1).map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
function flag(label){
 const parts={
 'United States':'<path fill="#bc3447" d="M0 0h18v12H0z"/><path stroke="white" stroke-width="1.4" d="M0 2.1h18M0 6h18M0 9.9h18"/><path fill="#314475" d="M0 0h8v6.8H0z"/><path stroke="white" d="M1 2h1m1 0h1m1 0h1M2 4.5h1m1 0h1m1 0h1"/>',
 'Germany':'<path fill="#1b1b1b" d="M0 0h18v4H0z"/><path fill="#ed3937" d="M0 4h18v4H0z"/><path fill="#f7c546" d="M0 8h18v4H0z"/>',
 'United Kingdom':'<path fill="#204476" d="M0 0h18v12H0z"/><path stroke="white" stroke-width="3" d="M0 0l18 12M0 12 18 0"/><path stroke="#db293c" stroke-width="1" d="M0 0l18 12M0 12 18 0"/><path stroke="white" stroke-width="4" d="M0 6h18M9 0v12"/><path stroke="#db293c" stroke-width="2" d="M0 6h18M9 0v12"/>',
 'Canada':'<path fill="#df2734" d="M0 0h4v12H0zm14 0h4v12h-4zM9 1.5l1.3 3.6 2.2-.7-.6 2.1 1 .4L9.5 9v1.9h-1V9L5.1 7l1.2-.5-.8-2.1 2.3.7z"/>',
 'France':'<path fill="#224883" d="M0 0h6v12H0z"/><path fill="#e33247" d="M12 0h6v12h-6z"/>',
 'India':'<path fill="#ee8f3d" d="M0 0h18v4H0z"/><path fill="#188045" d="M0 8h18v4H0z"/><circle cx="9" cy="6" r="1.5" fill="#23336e"/>',
 'Japan':'<circle cx="9" cy="6" r="3.6" fill="#c12340"/>',
 'Australia':'<rect fill="#1c3f78" width="18" height="12"/><path stroke="white" d="m0 0 8 6M0 6 8 0M0 3h8M4 0v6"/><path stroke="#df3343" d="M0 3h8M4 0v6"/><g fill="white"><circle cx="4" cy="9" r="1.1"/><circle cx="13" cy="2" r=".8"/><circle cx="10" cy="5" r=".8"/><circle cx="16" cy="5" r=".8"/><circle cx="13" cy="9" r=".8"/></g>'}
 return parts[label]?`<span class="country-mark" aria-hidden="true"><svg width="100%" height="100%" viewBox="0 0 18 12" preserveAspectRatio="none"><rect width="18" height="12" fill="white"/>${parts[label]}</svg></span>`:icon('globe',14)
}
function funnelView(counts,first){
 const events=D.funnel.map(r=>r[0])
 const steps=counts.slice(first),base=steps[0],size=steps.length
 const heights=steps.map(n=>base?100*n/base:0)
 const cells=steps.map((n,i)=>`<div class="stagecell"><span>${esc(events[first+i])}</span><div class="row"><b>${fmt(n)}</b><small>${percent(n,base)}</small></div></div>`).join('')
 const flow=heights.map((height,i)=>{
  const x=i*100,top=100-height,next=100-(heights[i+1]??height)
  return `<path d="M${x} 100V${top}H${x+58}C${x+79} ${top} ${x+79} ${next} ${x+100} ${next}V100Z" fill="var(--flare)" opacity="${1-i*.11}"/>
  <path d="M${x} 0V100" stroke="white" stroke-width="1" opacity=".35" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>`
 }).join('')
 return `<section class="panel stageview" style="--stages:${size}">
 <div class="stagetop"><h2>Ordered funnel</h2>${owner?btn('editgoal',icon('settings',14)+'Edit funnel','pill-link'):''}</div>
 <div class="stages">${cells}</div>
 <div class="stagechart"><svg viewBox="0 0 ${size*100} 100" preserveAspectRatio="none" aria-hidden="true">${flow}</svg></div>
 <div class="stagehint">Each step is a share of starting sessions. Only steps completed in sequence within 30 minutes count.</div></section>
 ${box('Where visits ended','<small>Session counts</small>',table('Drop-off by step',['Step','Continued','Dropped off','Step rate'],steps.slice(1).map((n,i)=>[esc(events[first+i])+' → '+esc(events[first+i+1]),fmt(n),fmt(steps[i]-n),percent(n,steps[i])])))}`
}
const symbol=(k,label)=>{
 if(k==='country')return flag(label)
 if(k==='src'&&['GitHub','LinkedIn','Hacker News','Reddit'].includes(label)){
  const code=({'GitHub':['github','GH'],'LinkedIn':['linkedin','in'],'Hacker News':['hn','Y'],'Reddit':['reddit','r/']})[label]
  return `<span class="symbol badge ${code[0]}" aria-hidden="true">${code[1]}</span>`
 }
 if(k==='src'){
  if(!['Google','Direct'].includes(label))return icon('link',14)
  const color='var(--hot)'
  if(label==='Direct')return icon('link',14)
  if(label==='Google')return '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke-width="3"><path d="M3 5A6 6 0 0 1 12 3.8" stroke="#e54638"/><path d="M3 5Q1.2 8 3 11" stroke="#f1ae12"/><path d="M3 11A6 6 0 0 0 12 12.5" stroke="#2b9d55"/><path d="M12 12.5Q14 11 14 8H8" stroke="#4285ec"/></g></svg>'
  return icon('link',14)
 }
 if(k==='device')return icon(label==='Desktop'?'device':'phone',15)
 return k==='browser'?icon('globe',14):''
}
// Horizontal tangents at local extrema keep the drawn curve within adjacent observations.
function linePath(points){
 if(!points.length)return ''
 const start=points[0]
 let path=`M${start[0]},${start[1]}`
 const slope=points.map((p,i)=>i? p[1]-points[i-1][1]:0)
 const tang=points.map((p,i)=>{
  const a=slope[i],b=slope[i+1]
  return i===0?b:i===points.length-1?a:a*b<=0?0:2*a*b/(a+b)
 })
 for(let i=1;i<points.length;i++){
  const [x,y]=points[i-1],[x1,y1]=points[i],dx=(x1-x)/3
  path+=`C${x+dx} ${y+tang[i-1]/3} ${x1-dx} ${y1-tang[i]/3} ${x1} ${y1}`
 }
 return path
}
function runs(data,x,y){
 const paths=[];let points=[]
 for(let j=0;j<=data.length;j++){
  if(data[j]!=null)points.push([x(j),y(data[j])])
  else if(points.length){paths.push(points);points=[]}
 }
 return paths
}
function spark(vals,stroke='var(--trace)'){
 const real=vals.filter(v=>v!=null)
 if(!real.length)return ''
 const lo=Math.min(...real),hi=Math.max(...real)
 const pts=runs(vals,i=>2+i*116/Math.max(1,vals.length-1),v=>hi===lo?24:41-(v-lo)*34/(hi-lo))
 return `<svg class="spark" aria-hidden="true" viewBox="0 0 120 50" preserveAspectRatio="none">${pts.map(p=>p.length<2?`<circle cx="${p[0][0]}" cy="${p[0][1]}" r="2" fill="${stroke}"/>`:`<path d="${linePath(p)}L${p.at(-1)[0]} 49H${p[0][0]}Z" fill="${stroke}" opacity=".075"/><path d="${linePath(p)}" fill="none" stroke="${stroke}" stroke-width="1.55" stroke-linecap="round"/>`).join('')}</svg>`
}
function chartControls(){
 return `<div class="chartctrl"><div class="toggle" role="group" aria-label="Chart style">${['line','bar','table'].map((k,i)=>btn('chart:'+k,icon(k,16),'',press(S.chart===k)+` aria-label="${['Line chart','Bar chart','Data table'][i]}"`)).join('')}</div>
 <div class="legend"><span><i class="solid"></i>${range(S.from,S.to)}</span>${compare()?`<span><i class="dash"></i>${range(S.from-length(),S.from-1)}</span>`:''}</div></div>`
}
function primary(){
 const m=S.metric,k=keys[m]
 return `<div class="chartgrid"><section class="panel" aria-label="Traffic trend">
 <div class="cap"><div><div class="attr">${btn('metrics',metricNames[m]+icon('down',15),'labelbtn','aria-haspopup="dialog"')}</div>
 <div class="row headnum"><span class="heroNum">${value(totals[k],m)}</span>${diff(totals[k],prev[k],'percent',k==='http5xx')}</div></div>${chartControls()}</div>
 ${S.chart==='table'?table(metricNames[m],['Date',metricNames[m],...(compare()?['Prior date','Previous']:[])],days.map((d,i)=>[btn('day:'+d,stamp(d),'plain'),value(series[i]?.[k],m),...(compare()?[stamp(d-length()),value(prevseries[i]?.[k],m)]:[])])):
 `<figure class="plot"><figcaption class="sr" id="trend-help">${metricNames[m]}, ${range(S.from,S.to)}. Move between days with the arrow keys. Press Enter to inspect. Select the data table for all values.</figcaption><div id="trend" tabindex="0" role="slider" aria-label="Inspect day" aria-describedby="trend-help" aria-valuemin="1" aria-valuemax="${days.length}"></div></figure>`}
 </section><div class="mini" role="group" aria-label="Other metrics">${keys.map((key,i)=>i===m?'':btn('metric:'+i,`<span class="mname">${metricNames[i]}${icon('arrow',13)}</span><span class="row"><span class="num">${value(totals[key],i)}</span>${diff(totals[key],prev[key],'percent',key==='http5xx')}</span>${spark(series.map(v=>v?.[key]),'var(--trace)')}`,'smallmetric',`title="Plot ${metricNames[i]}"`)).join('')}</div></div>`
}
function drawChart(){
 const el=$('#trend')
 if(!el)return
 const w=Math.floor(el.clientWidth)
 if(!w||el.dataset.plottedWidth===String(w))return
 const selected=Number(el.getAttribute('aria-valuenow'))
 el.dataset.plottedWidth=String(w)
 const m=S.metric,k=keys[m],currentData=series.map(a=>a?.[k]),previous=prevseries.map(a=>a?.[k])
 const h=w<460?196:w<760?222:244,l=w<460?34:42,r=w-8,t=29,b=h-29
 const high=Math.max(1,...currentData.map(v=>v||0),...previous.map(v=>compare()&&v||0))
 const power=Math.pow(10,Math.floor(Math.log10(high/4)))
 const step=Math.ceil(high/4/power*2)*power/2
 const bars=S.chart==='bar'||days.length===1,u=(r-l)/(days.length-(bars?0:1))
 const X=i=>l+(i+(bars?.5:0))*u,Y=v=>b-(b-t)*v/(step*4)
 let svg=`<svg aria-hidden="true" width="100%" height="${h}" viewBox="0 0 ${w} ${h}"><defs>
 <linearGradient id="fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--flare)" stop-opacity=".24"/><stop offset="100%" stop-color="var(--flare)" stop-opacity=".005"/></linearGradient>
 <pattern id="signal" width="5" height="4" patternUnits="userSpaceOnUse"><path d="M1 0V4" stroke="white" stroke-width=".75" opacity=".13"/></pattern></defs>`
 svg+=join(5,i=>`<line x1="${l}" x2="${r}" y1="${Y(i*step)}" y2="${Y(i*step)}" stroke="white" opacity="${i?.22:.36}" stroke-dasharray="${i?'2 4':'0'}"/><text x="${l-8}" y="${Y(i*step)+3.5}" text-anchor="end">${value(i*step,m)}</text>`)
 const n=Math.min(days.length,w<370?4:w<510?5:w<750?7:9)
 svg+=join(n,i=>{
   const j=Math.round(i*(days.length-1)/Math.max(1,n-1))
   return `<text x="${X(j)}" y="${h-6}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}">${stamp(days[j])}</text>`
 })
 if(!bars)for(const p of runs(currentData,X,Y)){
  const d=linePath(p)+`L${p.at(-1)[0]} ${b}H${p[0][0]}Z`
  svg+=`<path d="${d}" fill="url(#fade)"/><path d="${d}" fill="url(#signal)"/>`
 }
 for(const old of compare()?[true,false]:[false]){
  const a=old?previous:currentData,c=old?'#d3d5ff':'var(--flare)'
  if(bars){
   const bw=Math.min(34,u*(compare()?.37:.62))
   a.forEach((v,i)=>{if(v!=null)svg+=`<rect x="${X(i)+(compare()?(old?-bw-.6:.6):-bw/2)}" y="${Y(v)}" width="${bw}" height="${b-Y(v)}" rx="1.5" fill="${c}" opacity="${old?.55:.98}"/>`})
  }else{
   for(const run of runs(a,X,Y)){
    svg+=`<path d="${linePath(run)}" stroke="${c}" stroke-width="${old?1.6:w<450?2.5:3}" fill="none" stroke-linecap="round" ${old?'opacity=".8" stroke-dasharray="4 5"':''}/>`
    if(run.length===1)svg+=`<circle cx="${run[0][0]}" cy="${run[0][1]}" r="3" fill="${c}"/>`
   }
  }
 }
 el.innerHTML=svg+'<g class="probe"></g></svg>'
const probe=$('.probe',el)
probe.innerHTML=`<g class="cursor-x">
 <line y1="${t}" y2="${b}" stroke="white" opacity=".72" stroke-dasharray="2 3"/>
 <g class="point-cursor prior"><circle r="3.5" fill="white" stroke="var(--panel)" stroke-width="1.5"/></g>
 <g class="point-cursor selected"><circle r="9" fill="var(--flare)" opacity=".23"/><circle r="4.5" fill="var(--panel)" stroke="var(--flare)" stroke-width="2.5"/></g></g>
 <g class="cursor-tip"><rect rx="5" fill="#f9faf9"/><text class="tagtxt" y="16" text-anchor="middle"></text><text class="tagtxt" y="31" text-anchor="middle"></text></g>`
 const guide=$('.cursor-x',probe),tip=$('.cursor-tip',probe),dot=$('.selected',probe),priorDot=$('.prior',probe)
 const tipRect=$('rect',tip),[first,second]=all('text',tip)
 const start=Math.max(0,currentData.indexOf(Math.max(...currentData.map(v=>v??-1))))
 let active=-1,expanded=false
 function markDay(i,detail){
  if(active===i&&expanded===detail)return
  active=i;expanded=detail
  const x=X(i),v=currentData[i],y=v==null?b:Y(v),p=previous[i],priorY=p==null?b:Y(p)
  const txt=stamp(days[i])+'  /  '+(v==null?'—':value(v,m))
  const width=Math.min(w,Math.max(97,txt.length*6.9+20))
  const tx=Math.max(0,Math.min(w-width,x-width/2))
  const label=detail&&compare()?'Prior    '+value(p,m):''
  const height=label?40:24
  const top=Math.min(y,label?priorY:b)
  const ty=top>height+8?top-height-9:Math.min(b-height,top+10)
  guide.style.transform=`translateX(${x}px)`
  dot.style.transform=`translateY(${y}px)`
  dot.style.opacity=v==null?'0':'1'
  priorDot.style.transform=`translateY(${priorY}px)`
  priorDot.style.opacity=label&&p!=null?'1':'0'
  tip.style.transform=`translate(${tx}px,${ty}px)`
  tipRect.setAttribute('width',width)
  tipRect.setAttribute('height',height)
  first.setAttribute('x',width/2);second.setAttribute('x',width/2)
  first.textContent=txt;second.textContent=label
  el.setAttribute('aria-valuenow',i+1)
  el.setAttribute('aria-valuetext',`${stamp(days[i])}, ${metricNames[m]} ${v==null?'unavailable':value(v,m)}${compare()?', previous '+value(p,m):''}`)
 }
 const at=e=>Math.min(days.length-1,Math.max(0,Math.round((e.clientX-el.getBoundingClientRect().left-X(0))/u)))
 el.onpointermove=e=>{if(e.pointerType!=='touch')markDay(at(e),true)}
 el.onpointerleave=()=>{if(document.activeElement!==el)markDay(start,false)}
 el.onfocus=()=>markDay(active,true)
 el.onblur=()=>markDay(start,false)
 el.onclick=e=>inspectDay(days[e.detail?at(e):active])
 el.onkeydown=e=>{
  if(e.key==='Enter'||e.key===' '){e.preventDefault();inspectDay(days[active]);return}
  const target={ArrowLeft:active-1,ArrowRight:active+1,ArrowUp:active+1,ArrowDown:active-1,Home:0,End:days.length-1}[e.key]
  if(target!=null){e.preventDefault();markDay(Math.min(days.length-1,Math.max(0,target)),true)}
 }
 markDay(selected?selected-1:start,document.activeElement===el)
}
const sign=n=>n>0?'+'+fmt(n):n<0?'−'+fmt(Math.abs(n)):'0'
const sectionLink=(label,key)=>`<h2>${btn('go:'+key,label+markArrow(),'titlelink')}</h2>`
const tabs=(prefix,items,selected)=>`<div class="pills" role="group" aria-label="${prefix==='inbox'?'Alert status':prefix==='audienceSource'?'Audience source':'Breakdown'}">${items.map(([key,name])=>btn(prefix+':'+key,name,'',press(key===selected))).join('')}</div>`
function ranks(k,title,max=20,slot=''){
 const goals=D.measurement.audience!=='logs'
 const {field,asc}=sorts[k]||{field:'visits',asc:false}
 const selected=(!compare()&&field==='growth')||(slot&&field==='goals')?'visits':field
 const values=grouped(k).filter(r=>r.visits).sort((a,b)=>(asc?1:-1)*(a[selected]-b[selected])||b.visits-a.visits)
 const peak=Math.max(1,...values.map(r=>r.visits))
 const dest={src:'sources',campaign:'sources',path:'pages',device:'audience',browser:'audience',country:'audience'}[k]
 const sort=(field,label)=>btn('sort:'+k+':'+field,label+(selected===field?(asc?' ↑':' ↓'):''),'',`aria-label="Sort by ${label}" ${selected===field?'data-order="'+(asc?'ascending':'descending')+'"':''}`)
 const rows=values.slice(0,max).map(r=>[
  btn(`pick:${k}:${r.label}`,`${symbol(k,r.label)}<span class="cut ${k==='path'?'mono':''}">${esc(r.label)}</span>`,'rowbtn',`title="${esc(r.label)}" aria-label="Filter by ${esc(dims[k])} ${esc(r.label)}"`),
  `<span class="share"><span aria-hidden="true" class="track"><i style="width:${r.visits/peak*100}%"></i></span><b>${fmt(r.visits)}</b></span>`,
  ...(!slot?[`<span class="ratio">${percent(r.visits,totalOf(values,'visits'))}</span>`]:[]),
  ...(compare()?[r.base?diff(r.visits,r.base):'<small>New</small>']:[]),
  ...(!goals||slot?[]:[fmt(r.goals)]),
  ...(goals?[percent(r.goals,r.visits)]:[])])
 const heading=slot==='by'?tabs('by',[['src','Sources'],['path','Pages']],k):slot==='geo'?tabs('geo',[['country','Country'],['device','Device'],['browser','Browser']],k):`<small>${fmt(values.length)} ${values.length===1?'row':'rows'}</small>`
 const titles=[dims[k],sort('visits',D.measurement.breakdownUnit),...(!slot?['Share']:[]),...(compare()?[sort('growth','Change')]:[]),...(!slot&&goals?[sort('goals','Goals')]:[]),...(goals?[sort('rate','Goal rate')]:[])]
 return `<section class="data-block split" data-section="${slot==='by'?'acquisition':slot==='geo'?'audience':''}" data-heading="${esc(title)}" data-slot="${slot}"><div class="subhead">${slot?sectionLink(title,dest):`<h2>${title}</h2>`}${heading}</div>
 ${table(title,titles,rows,slot?'ranking':'ranking full')}${slot?routeBtn(dest,`View ${values.length>max?'all '+values.length+' ':''}${{src:'sources',path:'pages',device:'devices',country:'countries',browser:'browsers'}[k]} `+icon('arrow',14),'more'):''}</section>`
}
function trafficMix(){
 if(!sum(raw,'requests'))return '<section class="data-block" data-section="origin"><div class="subhead">'+sectionLink('Origin traffic','bots')+'</div><p class="dim">No origin requests observed. Check the site’s access-log source.</p></section>'
 const data=[['likely','Likely browser','var(--purple)'],['bots','Bot signals','var(--orange)'],['unknown','Unknown','var(--steel)']].map(([key,name,c])=>({key,name,c,n:sum(raw,key)}))
 const total=sum(raw,'requests'),pick=data.find(a=>a.key===detail.mix),peak=peakBotDay()
 const segments=data.map(()=>[])
 for(let i=0;i<120;i++){
  const a=(i+.5)/120,j=a<data[0].n/total?0:a<1-data[2].n/total?1:2
  segments[j].push(`<line x1="100" x2="100" y1="9" y2="32" stroke-width="2.95" stroke="${data[j].c}" transform="rotate(${i*3} 100 100)"/>`)
 }
 const dial=data.map((r,i)=>`<g class="arc ${r.key===detail.mix?'is-active':''}" data-segment="${r.key}">${segments[i].join('')}</g>`).join('')
 return `<section class="data-block" data-section="origin"><div class="subhead">${S.screen==='bots'?'<h2>Origin traffic</h2>':sectionLink('Origin traffic','bots')}<small title="Includes all audiences in the selected sites">${fmt(total)} requests</small></div>
 <div class="mixbody"><div class="gauge"><svg viewBox="0 0 200 200" aria-hidden="true">${dial}</svg><div class="gaugelabel" aria-live="polite"><b>${percent(pick.n,total)}</b><small>${pick.name}</small></div></div>
 <div class="keylist" role="group" aria-label="Inspect traffic share">${data.map(r=>btn('mix:'+r.key,`<i style="background:${r.c}"></i><span>${r.name}</span><b>${fmt(r.n)}</b>`,'keyrow',press(r.key===detail.mix))).join('')}</div></div>
 <div class="requestnote">${icon('bots',17)}<span class="flex">Bot signals peaked at <b>${fmt(peak.bots)}</b> on ${stamp(peak.d)}.</span>${btn('day:'+peak.d,'Inspect '+icon('arrow',14),'plain')}</div>
 ${Object.keys(S.filters).length?'<small>Includes all audiences on the selected sites.</small>':''}</section>`
}
function overview(){
 if(D.measurement.audience==='logs'){
  const origin=trafficMix()
  const summary=totals.views==null?'<p class="dim">These logs provide HTTP counts only. Visitor and document estimates are unavailable.</p>':story()
  const breakdown=totals.views?'<div class="overgrid">'+ranks(detail.by,'Acquisition',5,'by')+origin+ranks(detail.geo,'Audience',5,'geo')+ranks('path','Entry pages',5)+'</div>':
    '<div class="duo">'+origin+pairsTable('HTTP 5xx by route',D.routes)+'</div>'
  return primary()+summary+(S.site===0?portfolio():'')+breakdown
 }
 return primary()+story()+(S.site===0?portfolio():'')+`<div class="overgrid">${ranks(detail.by,'Acquisition',5,'by')}${trafficMix()}${ranks(detail.geo,'Audience',5,'geo')}${conversion()}</div>`
}
function inspectDay(d){
 const item=series[d-S.from],r=dailyOrigin(d),p=D.monitoring.daily[d-S.from]
 openBox('Inspect a day',`<label>Report date<select id="pointdate">${days.map(n=>`<option value="${n}" ${n===d?'selected':''}>${iso(n)}</option>`).join('')}</select></label>
 <div><h3>Origin · all audiences</h3>${row('Requests','All HTTP responses',fmt(r.requests))}${row('Bot signals','Includes monitors',fmt(r.bots))}${row('HTTP 5xx','Server errors',fmt(r.errors))}</div>
 <div><h3>Audience · ${item.complete?'complete':'partial coverage'}</h3>${row(D.measurement.audience==='logs'?'Document requests':metricNames[1],fmt(item.visitors)+' estimated visitor-days',fmt(item.views))}${D.measurement.audience==='logs'?'':row('Conversions',esc(titledGoal()),fmt(item.goals)+' · '+value(item.rate,'rate'))}</div>
 <div><h3>Monitoring</h3>${row('Availability',fmt(p.checks)+' observed checks',uptimeText(p.uptime))}${row('Response p95','Successful checks',msText(p.p95))}</div>
 ${routeBtn('monitor','Monitor production '+icon('arrow',14),'btn')}`,'inspect')
 $('#pointdate').onchange=e=>inspectDay(+e.target.value)
}
function story(){
 const unit=D.measurement.breakdownUnit.toLowerCase(),now=unit==='visits'?totals.visits:totals.views
 const base=unit==='visits'?prev.visits:prev.views
 let line='Select a day to inspect the measurement sources.'
 if(compare()&&now!=null&&base!=null){
  const diff=now-base
  line=diff?`<b>${fmt(Math.abs(diff))} ${diff>0?'more':'fewer'} ${unit}</b> than the previous period.`:`${fmt(now)} ${unit} in both periods.`
  if(totals.rate!=null&&prev.rate!=null)line+=` Goal rate moved from ${value(prev.rate,'rate')} to ${value(totals.rate,'rate')}.`
 }else if(D.groups.src.length)line=`<b>${esc(D.groups.src[0].label)}</b> led with ${fmt(D.groups.src[0].visits)} ${unit}.`
 return `<div class="story">${icon('traffic',20)}<p>${line}</p>${compare()?btn('drivers','See breakdown '+icon('arrow',14),'plain'):btn('method','Metric guide '+icon('info',14),'plain')}</div>`
}
function drivers(k='src'){
 const rows=grouped(k).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change))
 openBox('What changed?',`<small>${range(S.from,S.to)} compared with ${range(S.from-length(),S.from-1)}</small>
 ${tabs('driversBy',[['src','Sources'],['path','Entry pages'],['device','Devices']],k)}
 ${table('Changes by '+dims[k],[dims[k],'Δ '+D.measurement.breakdownUnit,'Δ goals'],rows.map(r=>[r.visits?btn('pick:'+k+':'+r.label,esc(r.label),'rowbtn'):esc(r.label),sign(r.change),r.goalChange==null?'—':sign(r.goalChange)]))}
 <small>Only comparable windows are included. Filter a row to investigate.</small>`)
}
function conversion(){
 const steps=D.funnel
 const content=steps.length?`<div class="meter">${steps.map(([label,n],i)=>`<div class="meterline"><div class="between"><span>${esc(label)}</span><b>${fmt(n)} · ${percent(n,steps[0][1])}</b></div><div class="funnel"><div style="width:${steps[0][1]?100*n/steps[0][1]:0}%;opacity:${Math.min(1,.52+i*.15)}"></div></div></div>`).join('')}</div>`:
 '<p class="dim">Choose one browser-enabled website with daily estimates to see session funnels.</p>'
 return `<section class="data-block" data-section="conversion"><div class="subhead">${sectionLink('Conversion path','funnel')}<small>30 min · ordered</small></div>${content}${routeBtn('goals',esc(titledGoal())+' · goal '+icon('arrow',14),'more')}</section>`
}
function portfolio(){
 if(D.measurement.audience==='browser'&&D.sites.every(a=>a.origin||siteList.find(x=>x.id===a.id)?.nginx)){
   return box('Websites','<small>Browser measurements</small>',table('Browser activity',
     ['Website','Pageviews','Visitor-days · est.','Exceptions'],
     [...D.sites].sort((a,b)=>(b.views??-1)-(a.views??-1)).map(a=>[
       btn('site:'+a.id,mark(a.id)+esc(a.host),'rowbtn'),fmt(a.views),fmt(a.visitors),fmt(a.errors)])))
 }
 if(D.measurement.audience==='logs'){
  const rows=[...D.sites].sort((a,b)=>(b.origin?.requests??-1)-(a.origin?.requests??-1))
  return box('Websites','<small>By request volume · all traffic</small>',table('Websites',
    ['Website','Requests','HTTP 5xx','Bot signals','Documents','Visitor-days · est.'],
    rows.map(a=>[btn('site:'+a.id,mark(a.id)+esc(a.host),'rowbtn'),fmt(a.origin?.requests),fmt(a.origin?.errors),
      fmt(a.origin?.bots),fmt(a.views),fmt(a.visitors)])))
 }
 return box('Websites',btn('sites','Switch site '+icon('switch',14),'plain',pickerAttrs('site-menu')),table('Websites',['Website','Visitor-days · est.','Views','Goals'],D.sites.map(a=>[btn('site:'+a.id,mark(a.id)+esc(a.host),'rowbtn'),fmt(a.visitors),fmt(a.views),fmt(a.goals)])))
}
function pairsTable(title,rows,label='Count'){
 return box(title,'',rows.length?table(title,['Group',label],rows.map(([name,count])=>[esc(name),fmt(count)])):pad('<p class="dim">No matching observations.</p>'))
}
function live(){
 const rows=L?.rows||[]
 return statbar(stat('Estimated active',fmt(L?.estimated),'Distinct daily estimates · 5 min')+stat('Views observed',fmt(L?.views),'Last five minutes')+stat('Last check',L?new Date(L.generatedAt).toLocaleTimeString():'—',S.paused?'Paused':'Refreshing every 5 seconds'))+
 box('Latest arrivals','<small>Normalized routes only</small>',rows.length?table('Recent observations',['Page','Source','Country','Age'],rows.map(r=>[esc(r.host)+' · '+esc(r.path),esc(r.src),esc(r.country),r.age+'s']),'live-list'):pad('<p>No recent observations. Verify the collector before inferring inactivity.</p>'))
}
function investigation(){
 const rows=D.problems.map(x=>[esc(x.type)+' · '+esc(x.path),esc(sites[x.site]),esc(x.client),fmt(x.n),stampTime(x.first),stampTime(x.last)])
 const speeds=D.attribution.map(x=>[esc(x.path),esc(sites[x.site]),esc(x.client),x.metric==='server'?'Origin p95':esc(x.metric)+' p75',fmt(x.n),x.metric==='CLS'?x.value.toFixed(3):fmt(x.value)+' ms'])
 return (rows.length?box('Error details','<small>Top 50 groups</small>',table('Errors by route and client',['Issue','Website','Client','Count','First seen','Last seen'],rows)):'')+
 (speeds.length?box('Performance by route','<small>Top samples per metric</small>',table('Timing by route and client',['Route','Website','Client','Measure','Samples','Value'],speeds)):'')
}
function automation(){
 const ext=[],coverage=[],weeks=[]
 for(const a of D.automation){
   const site=esc(sites[a.id]),x=a.external
   if(x)ext.push([site,x.stale?'Stale':x.ok?'Up':'Failed',x.code||'No response',x.code?msText(x.ms):'—',fmt(x.failed)+' / '+fmt(x.observed),stampTime(x.at)])
   for(const c of a.coverage)coverage.push([site,c.source==='logs'?'Origin':'Tracker',fmt(c.passed)+' / '+fmt(c.total)+(c.failed?' · Gap':''),c.yesterday,a.build?'Watching':'—'])
   for(const w of a.weeks)weeks.push([esc(w.from)+' – '+esc(w.to),site,w.complete?'Confirmed':'Partial',fmt(w.views),fmt(w.goals),fmt(w.serverErrors)+(w.originComplete?'':' *'),uptimeText(w.uptime),msText(w.p95)])
 }
 const fold=(title,sub,content,opened=false)=>`<details class="box pad evidence" ${opened?'open':''}><summary><b>${title}</b> <small>${sub}</small></summary>${content}</details>`
 return (ext.length?fold('External checks',ext.filter(r=>r[1]==='Up').length+' of '+ext.length+' up · past hour',table('Independent observer',['Website','Status','HTTP','Last time','Failed / seen','Last check'],ext),ext.length===1||ext.some(r=>r[1]!=='Up')):'')+
 fold('Daily verification','Today · '+esc(account.zone),table('Today’s audit',['Website','Source','Passed slots','Yesterday','Build marker'],coverage)+'<small>Origin totals are reconciled after midnight. Browser verification samples the tracker and receiver and requires an observed view. It cannot measure blocked visits.</small>')+
 fold('Weekly reports',weeks.length?'Closed weeks · unfiltered':'No saved weeks yet',weeks.length?table('Weekly snapshots',['Week','Website','Audience','Views','Goals','5xx','Uptime','Check p95'],weeks)+'<small>* Partial origin records. These snapshots use the definitions and data available when generated.</small>':'<p>With automation enabled, reports are saved here after each week closes on Sunday.</p>')
}
function health(){
 const metric=(k,label,unit)=>{
  const v=D.measures[k]
  const display=v.value==null?'—':(k==='CLS'?v.value.toFixed(3):fmt(v.value)+unit)
  return stat(label,display,fmt(v.n)+' samples')
 }
 return statbar(metric('LCP','LCP p75',' ms')+metric('INP','INP p75',' ms')+metric('CLS','CLS p75','')+metric('server','Origin p95',' ms'))+
 `<div class="duo">${pairsTable('Server 5xx · all requests',D.codes)}${pairsTable('Browser exceptions',D.exceptions)}</div>`+
 investigation()+pairsTable('Routes returning 5xx',D.routes)+`<small>Browser measurements require the optional tracker. Origin latency requires timed log rows.</small>`
}
const uptimeText=v=>v==null?'—':v.toFixed(3)+'%'
const msText=v=>v==null?'—':fmt(v)+' ms'
function latestChecks(probes){
 if(!probes.length||account.synthetic)return ''
 const state=p=>p.paused?'Paused':!p.last?'Pending':p.stale?'Stale':p.last.ok?'Up':'Down'
 const priority={Down:0,Stale:1,Pending:2,Paused:3,Up:4}
 const rows=[...probes].sort((a,b)=>priority[state(a)]-priority[state(b)]||(b.last?.ms||0)-(a.last?.ms||0))
 const up=rows.filter(p=>state(p)==='Up').length
 return box('Latest checks · '+up+' of '+rows.length+' up',btn('refreshChecks','Refresh','plain'),
   table('Latest checks',['Website','State','Last HTTP','Time','Check slot'],rows.map(p=>[
     btn('site:'+p.site,esc(sites[p.site]),'rowbtn'),state(p),p.last?.code||'—',
     p.last?.code?msText(p.last.ms):'—',stampTime(p.last?.at)]))+
   '<small>Latest scheduled checks, independent of the date range. Availability requires a complete period.</small>')
}
function monitor(){
 const m=D.monitoring,p=m.summary
 const max=Math.max(1,...m.daily.map(a=>a.p95||0))
 const bars=m.daily.map((v,i)=>{
  const grade=!v.complete?'gap':v.failed?'down':v.p95>(selected()?.rules.slow??400)?'slow':'ok'
  const info=`${iso(days[i])} · ${uptimeText(v.uptime)} · ${msText(v.p95)}`
  return btn('day:'+days[i],`${v.p95!=null?`<i style="height:${v.p95/max*77}%"></i>`:''}<span></span>`,'',`title="${info}" aria-label="${info}" data-grade="${grade}"`)
 }).join('')
 const rows=m.comparison
 const list=[['uptime','Availability',uptimeText],['p95','Probe p95',msText],['errors','HTTP 5xx',fmt],['requests','Requests',fmt],
  ['serverErrorPercent','5xx share',v=>value(v,'rate')],['exceptions','Browser errors',fmt],['views','Browser views',fmt],['exceptionsPer100Views','Errors / 100 views',fmt]]
 const impact=rows?table('Deployment impact',['Metric','Before','After','Change'],list.map(([k,label,show])=>{
  const a=rows.before[k],b=rows.after[k]
  return [label,show(a),show(b),a==null||b==null?'—':['uptime','serverErrorPercent'].includes(k)?(b-a).toFixed(3)+' pp':sign(b-a)]
 }),'deploy-table'):'<p class="mon-empty">No comparable release. Check the dates, overlapping releases and coverage.</p>'
 const controls=m.releases.length?`<div class="row wrap"><select aria-label="Deployment" id="deployment">${m.releases.map(r=>`<option value="${r.id}" ${r.id===m.release?'selected':''}>${esc(sites[r.site])} · ${esc(r.version)} · ${stampTime(r.at)}</option>`).join('')}</select>${tabs('deployDays',[[1,'24h'],[3,'3d']],S.window)}</div>`:''
 return `<div class="monitoring"><section class="panel telemetry">
 <div class="metrics4"><div><span>Availability</span><strong>${uptimeText(p.uptime)}</strong><small>${fmt(p.failed)} failed checks</small></div>
 <div><span>Response p95</span><strong>${msText(p.p95)}</strong><small>${fmt(p.success)} successful checks</small></div>
 <div><span>Server errors</span><strong>${fmt(sum(raw,'errors'))}</strong><small>HTTP 5xx</small></div>
 <div><span>Browser exceptions</span><strong>${fmt(totals.errors)}</strong><small>Likely browsers</small></div></div>
 ${p.scheduled?`<div class="between wrap"><small>Daily p95</small><div class="key"><span><i></i>Healthy</span><span><i class="delay"></i>Slow</span><span><i class="down"></i>Down</span><span>– Partial</span></div></div><div class="probeDays">${bars}</div><div class="between probeDates">${stamp(S.from)}<span>${stamp(S.to)}</span></div>`:'<p>No scheduled checks for this period.</p>'}
 </section>
 <div class="between wrap sitewide"><small>${fmt(p.checks)} observed · ${fmt(p.scheduled)} scheduled · ${esc(account.zone)}${m.probes.length?' · Local probe':''}${m.probes.some(x=>x.paused)?' · Checks paused':''}${!D.synthetic&&m.probes.some(x=>!x.paused&&x.stale)?' · Missing recent checks':''}</small>${btn('method','Method '+icon('info',13),'plain')}</div>
 ${owner&&!account.synthetic&&selected()?`<div class="between wrap uptime-action"><b>${esc(selected().host)}</b>${btn('uptime:'+S.site,icon('monitor')+'Uptime checks')}</div>`:''}
 ${latestChecks(m.probes)}${automation()}
 ${maintenanceView(m)}
 <div class="mon-columns"><section class="deployment"><div class="mon-head"><h2>Deployment impact</h2>${controls}</div>${impact}
 <p class="meta">Equal windows around release time. Observed versions use the first detected build change. Timing alone cannot establish cause.</p></section>
 <section><div class="mon-head"><h2>Incident history</h2>${routeBtn('alerts','Alerts '+markArrow(),'plain')}</div>
 <div class="mon-history">${m.history.map(e=>row(esc(e.kind),`${esc(sites[e.site])} · ${stampTime(e.started)}`,btn('incident:'+e.id,(e.recovered?'Recovered':'Open')+markArrow(),'plain'))).join('')||'<p class="mon-empty">No recorded incidents in this period.</p>'}</div>
 </section></div><div class="mon-columns">${pairsTable('Server errors',D.codes)}${pairsTable('Browser exceptions',D.exceptions)}</div></div>`
}
function maintenanceView(m){
 if(!m.probes.length)return ''
 const canPlan=owner&&selected()&&!account.synthetic
 const rows=m.maintenance.map(w=>row(esc(sites[w.site]),stampTime(w.start)+' – '+stampTime(w.end),
  canPlan&&w.start>D.generatedAt?btn('cancelmaint:'+w.id,'Cancel','plain'):'')).join('')
 const notes=m.probes.map(p=>{
  const last=p.last, result=!last?'Awaiting a check':(last.code?'HTTP '+last.code:'Connection failure')+' · '+msText(last.ms)+' · '+stampTime(last.at)
  return row(esc(sites[p.site]),result,p.paused?'Paused':String(p.interval/1000)+'s')
 }).join('')
 return '<details class="probe-info"><summary>Probe schedule &amp; maintenance · '+fmt(m.summary.excluded)+' excluded checks</summary>'+
   notes+rows+(canPlan?btn('maintenance','Schedule maintenance'):'')+'</details>'
}
function incident(id){
 const r=[...incidents,...D.monitoring.history].find(e=>e.id===id)
 if(!r)return
 openBox(esc(r.kind),`<b>${esc(sites[r.site])}</b><p>${esc(r.detail)}</p><div>${row('First observed','',stampTime(r.started))}${row('Opened','',stampTime(r.opened))}${row('Acknowledged','',r.ack?stampTime(r.ack):'—')}${row('Recovery','',r.recovered?stampTime(r.recovered):'Unconfirmed')}</div>`,'inspect')
}
function alerts(){
 const active=incidents.filter(r=>inboxFilter==='all'||(inboxFilter==='open'?!r.ack:r.ack))
 const list=active.map(r=>`<article class="incident ${r.ack?'is-ack':''}" data-event="${r.id}">${icon('alerts',17)}<div><div class="row wrap"><h2>${esc(r.kind)}</h2><time>${stampTime(r.opened)}</time><span class="alert-state">${r.ack?'Acknowledged':'Open'}</span></div><p>${esc(sites[r.site])} · ${esc(r.detail)}</p></div>
 <div class="act">${btn('incident:'+r.id,'Inspect '+markArrow())}${owner?btn('ack:'+r.id,r.ack?'Reopen':'Acknowledge','plain'):''}</div></article>`).join('')
 const n=S.ack.size
 const r=selected()?.rules
 return `<section class="inbox"><div class="inbox-head">${tabs('inbox',[['all','All '+incidents.length],['open','Open '+(incidents.length-n)],['ack','Acknowledged '+n]],inboxFilter)}</div>
 <div class="items">${list||'<p class="inbox-empty">No matching incidents.</p>'}</div><div class="inbox-foot">In-app alerts. Acknowledging an alert does not confirm recovery.</div></section>`+
 (r?`<section class="rules"><h2>Alert rules</h2>${row('Downtime',r.fail+' failed checks · '+r.recover+' healthy to recover','')}${row('Latency','Five checks over '+r.slow+' ms','')}${row('Daily server errors','At least '+r.threshold+'% of 100+ requests','')}${row('Traffic anomaly','At least three comparable weekdays with sufficient volume','')}</section>`:'<p class="meta">Select one site to see its rules.</p>')
}
function blank(title,text,action=''){
 return `<section class="box blank"><h2>${title}</h2><p class="dim">${text}</p><div class="row wrap">${action}</div></section>`
}
function goalView(){
 if(D.measurement.audience==='logs'){
   const rows=D.sites.filter(a=>a.origin).map(a=>[esc(a.host),fmt(a.successfulRequests),fmt(a.origin.requests),fmt(a.origin.errors)])
   return box('Origin outcomes','<small>Includes automated traffic</small>',(rows.length?table('Request outcomes',['Website','HTTP 2xx','Requests','HTTP 5xx'],rows):'')+
    pad('<small>HTTP success measures a server response. It cannot confirm an individual action or sale.</small>'))+
    pairsTable('Server events',D.events)
 }
 const edit=owner&&selected()?btn('editgoal','Configure events'):''
 if(S.screen==='funnel'){
  if(!D.funnel.length||!D.funnel[0][1])return blank('No eligible funnel sessions','Select one browser-enabled site with daily visitor estimates and session data.',edit)
  return funnelView(D.funnel.map(r=>r[1]),0)
 }
 return statbar(stat('Conversions',fmt(totals.goals),esc(titledGoal()))+stat('Goal rate',value(totals.rate,'rate'),'Of eligible visits')+stat('Visits',fmt(totals.visits),'30 min inactivity'))+
 (selected()?.auto?.length?box('Automatic actions','',pad(selected().auto.map(name=>row(esc(name),esc(({visible_30s:'Page visible continuously for 30 seconds',app_open:'Application shell rendered',outbound_click:'Link clicked to another host',form_submit:'Form submission attempt',contact_click:'Phone or email link clicked',article_open:'Article route opened'})[name]||''),name===D.measurement.goal?'Goal':'Event')).join('')+'<small>These actions do not verify a completed sale.</small>')):'')+
 box('Events',edit,D.events.length?table('Event counts',['Event','Occurrences'],D.events.map(([name,n])=>[esc(name),fmt(n)])):pad('<p>No matching events. Server events are counted separately from sessions.</p>'))
}
function costs(){
 const c=D.cost
 const imports=D.automation.filter(a=>a.sync).map(a=>[esc(sites[a.id]),esc(a.sync.day),esc(a.sync.state),stampTime(a.sync.at)])
 const feeds=imports.length?box('CostWire sync','<small>Closed days only</small>',table('CostWire import status',['Website','Day','Result','Last sync'],imports)):''
 const add=owner&&selected()&&!account.synthetic?btn('costimport','Import CostWire report','primary'):''
 if(c.amount==null)return blank('Cost per visitor-day unavailable',esc(c.reason),add)+feeds
 return `<section class="metricband panel"><div class="flow"><div>Estimated cost per visitor-day</div><b class="bigvalue">${esc(c.currency)} ${esc(c.perVisitorDay)}</b><p>${esc(c.amount)} allocated across ${fmt(c.visitors)} estimated visitor-days.</p></div>${icon('costs',52)}</section>
 ${box('Cost per converted visit','',pad(row(esc(D.measurement.goal||'Choose one website with a goal'),c.perConversion?fmt(c.conversions)+' visits reached the goal':'Requires a stable goal and converted visits for the entire period.',c.perConversion?esc(c.currency)+' '+esc(c.perConversion):'—')))}
 <div class="between wrap"><p class="dim">${esc(c.quality)}</p>${add}</div>${feeds}`
}
function body(){
 if(!siteList.length&&S.screen!=='settings')return blank('Connect your first website',account.nginx?'Choose a site from Nginx or add a domain to install the browser script.':'Enter your domain, copy one script and visit your site. Web-Stats will show when the first pageview arrives.',owner?discoverButton()+btn('add',icon('plus')+'Add website',account.nginx?'btn':'primary'):'')
 const content={
  overview,live,bots:()=>trafficMix()+pairsTable('Classification evidence',D.bots)+pairsTable('HTTP errors by route',D.routes),
  downloads:()=>'<div class="dl" id="downloads"></div>',goals:goalView,funnel:goalView,monitor,health,alerts,costs,settings,
  pages:()=>box('Route categories','<small>Origin counts ignore visit filters</small>',table('Safe route categories',['Category','Views','Requests','5xx'],D.sections.map(x=>[esc(x.name),fmt(totals.views==null?null:x.views),fmt(totals.requests==null?null:x.requests),fmt(totals.requests==null?null:x.errors)])))+ranks('path','Entry pages'),sources:()=>ranks('src','Acquisition sources',100)+
   (D.groups.campaign.some(r=>r.label!=='Untagged')||selected()?.campaigns?.length?ranks('campaign','Campaigns',100):''),
  audience:()=>`<div class="duo">${ranks('country','Countries')}<div class="stack">${ranks('device','Devices')}${ranks('browser','Browsers')}</div></div>`
 }
 const httpOverview=S.screen==='overview'&&D?.measurement.audience==='logs'&&totals.requests!=null&&!Object.keys(S.filters).length
 if(D&&!httpOverview&&!(S.screen==='pages'&&D.sections.length)&&['overview','pages','sources','audience'].includes(S.screen)&&!totals.views){
  const filtered=Object.keys(S.filters).length>0
  const setup=owner&&selected()&&!account.synthetic?btn('instructions:'+S.site,'Check setup'):btn('go:settings','Check sources')
  return blank(filtered?'No matching views':'No qualifying views yet',filtered?'Clear filters to see all observed views.':'Check your source and reporting dates. Your setup screen listens for incoming data.',filtered?btn('clear','Clear filters'):setup)+(S.screen==='overview'?trafficMix():'')
 }
 return content[S.screen]()+(D&&!account.synthetic?'<footer class="meta geo-credit">Approximate country · <a href="https://db-ip.com/" rel="noopener noreferrer" target="_blank">IP Geolocation by DB-IP</a> · <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer" target="_blank">CC BY 4.0</a></footer>':'')
}
const motionPreference=matchMedia('(prefers-reduced-motion: no-preference)')
const canMove=()=>motionPreference.matches&&!document.hidden&&typeof Element.prototype.animate==='function'
const ease='cubic-bezier(.2,.8,.2,1)'
const all=(query,node=document)=>Array.from(node.querySelectorAll(query))
const moving=new Set()
motionPreference.addEventListener?.('change',()=>{
 if(!motionPreference.matches)for(const animation of moving)animation.cancel()
})
function play(el,frames,duration=210,delay=0){
 if(!el||!canMove())return
 const animation=el.animate(frames,{duration,delay,easing:ease,fill:'backwards'})
 moving.add(animation)
 const done=()=>moving.delete(animation)
 animation.onfinish=animation.oncancel=done
 return animation
}
function enter(el,distance=5,ms=210,delay=0){
 play(el,[{opacity:.28,transform:`translateY(${distance}px)`},{opacity:1,transform:'none'}],ms,delay)
}
function grow(el,axis='X',delay=0){
 play(el,[{transform:`scale${axis}(.08)`,opacity:.25},{transform:'none',opacity:1}],280,delay)
}
function measure(el){return el?.getBoundingClientRect()}
function slide(el,from){
 if(!el||!from?.width||!canMove())return
 const to=measure(el)
 if(!to.width)return
 const dx=from.left-to.left,sx=from.width/to.width
 if(Math.abs(dx)+Math.abs(sx-1)<.01)return
 play(el,[{transform:`translateX(${dx}px) scaleX(${sx})`},{transform:'none'}],220)
}
// A separate background travels between buttons, without moving their labels.
function indicator(node,from){
 if(!node)return
 const current=$('button[aria-pressed=true],button[aria-current=page]',node)
 if(!current)return
 const bar=document.createElement('span')
 bar.className='selection'
 bar.setAttribute('aria-hidden','true')
 current.prepend(bar)
 slide(bar,from)
}
function restoreControl(action,scope=document){
 const target=all('button[data-act]',scope).find(b=>b.dataset.act===action&&!modal.contains(b)&&b.getClientRects().length)
 ;(target||report).focus({preventScroll:true})
}
function prepareTables(scope){
 for(const ranked of all('table.ranking.full',scope)){
  const count=ranked.tHead.rows[0].cells.length
  for(const row of ranked.rows){row.cells[2].classList.add('optional');row.cells[count-2].classList.add('optional')}
 }
 for(const b of all('[data-order]',scope))b.closest('th').setAttribute('aria-sort',b.dataset.order)
}
function chartMotion(previous,kind){
 if(!canMove())return
 const chart=$('#trend'),table=$('.chartgrid .tablewrap')
 if(table){enter(table,4,170);return}
 if(!chart)return
 if(kind==='compare'&&S.chart==='line'){
  for(const line of all('svg>path[stroke-dasharray]',chart))play(line,[{opacity:0},{opacity:.8}],220)
  enter($('.legend span:nth-child(2)'),2,165)
  return
 }
 const bars=all('svg>rect',chart)
 if(bars.length){
  for(const bar of bars){
   bar.style.transformBox='fill-box'
   bar.style.transformOrigin='center bottom'
   grow(bar,'Y',105*Number(bar.getAttribute('x'))/Math.max(1,chart.clientWidth))
  }
 }else{
  // Only interpolate compatible series. Never bridge a coverage gap or tween reported numbers.
  const curves=all('svg>path',chart)
  const paths=previous?.paths
  const morph=paths&&paths.length===curves.length&&kind==='metric'&&!S.gap&&
   window.CSS?.supports('d','path("M0 0L1 1")')&&curves.every((p,i)=>p.getAttribute('d').replace(/[^A-Z]/g,'')===paths[i].replace(/[^A-Z]/g,''))
  if(morph){
   curves.forEach((p,i)=>play(p,[{d:`path("${paths[i]}")`},{d:`path("${p.getAttribute('d')}")`}],315))
  }else{
   for(const p of curves)play(p,[{opacity:0,clipPath:'inset(0 95% 0 0)'},{opacity:1,clipPath:'inset(0 -6px 0 0)'}],325)
  }
 }
 const probe=$('.probe',chart)
 play(probe,[{opacity:0},{opacity:1}],120,185)
 // Scrubbing immediately settles geometry on the actual selected data.
 const finish=()=>{for(const a of chart.getAnimations({subtree:true}))if(moving.has(a))a.cancel()}
 chart.onpointerenter=finish
 chart.addEventListener('keydown',finish,{once:true})
}
function updatePlot(action,focus){
 const grid=$('.chartgrid')
 const previous={paths:all('#trend svg>path').map(p=>{
  // A second click can arrive partway through an earlier curve transition.
  const path=canMove()&&p.getAnimations().length?getComputedStyle(p).d:null
  return path?.startsWith('path("')?path.slice(6,-2):p.getAttribute('d')
 })}
 const tab=measure($('.toggle .selection'))
 const oldScroll=$('.tablewrap',grid)?.scrollTop||0
 const isMetric=action.startsWith('metric:')
 const previousMetrics=all('.smallmetric',grid).map(b=>b.dataset.act)
 const node=fragment(primary())
 // Preserve the chart's neighbours and current scroll position.
 grid.replaceWith(node)
 drawChart()
 indicator($('.toggle',node),tab)
 if(isMetric){
  enter($('.cap>div',node),4)
  all('.smallmetric',node).forEach(b=>{if(!previousMetrics.includes(b.dataset.act))enter(b,-4)})
  const table=$('.tablewrap',node)
  if(table)table.scrollTop=oldScroll
 }
 chartMotion(previous,isMetric?'metric':'mode')
 restoreControl(focus,node)
}
function fragment(html){
 const tpl=document.createElement('template')
 tpl.innerHTML=html
 return tpl.content.firstElementChild
}
function updateRank(button,kind,k,action){
 const old=button.closest('.split')
 const prior=measure($('.selection',old))
 const before=new Map()
 if(kind==='sort'&&canMove()){
  for(const row of all('tbody tr',old))before.set($('.rowbtn',row).dataset.act,measure(row).top)
 }
 const slot=old.dataset.slot
 const next=fragment(ranks(slot?detail[slot]:k,old.dataset.heading,slot?5:100,slot))
 if(kind==='sort'){
  // Keep the existing row and its focus target when the row is still visible.
  const existing=new Map(all('tbody tr',old).map(r=>[$('.rowbtn',r).dataset.act,r]))
  for(const row of all('tbody tr',next)){
   const reusable=existing.get($('.rowbtn',row).dataset.act)
   if(reusable){reusable.getAnimations?.().forEach(a=>a.cancel());row.replaceWith(reusable)}
  }
 }
 old.replaceWith(next)
 prepareTables(next)
 indicator($('.pills',next),prior)
 if(kind==='sort'&&canMove()){
  const rows=all('tbody tr',next).map(row=>[row,before.get($('.rowbtn',row).dataset.act)-measure(row).top])
  for(const [row,y] of rows){
   if(Number.isNaN(y))enter(row,4,165)
   else if(Math.abs(y)>.5)play(row,[{transform:`translateY(${y}px)`,opacity:.68},{transform:'none',opacity:1}],245)
  }
 }else if(kind!=='sort')enter($('.tablewrap',next),4,185)
 restoreControl(action,next)
}
function selectTraffic(key){
 const block=$('.mixbody')
 for(const b of all('.keyrow',block))b.setAttribute('aria-pressed',b.dataset.act==='mix:'+key)
 for(const arc of all('.arc',block))arc.classList.toggle('is-active',arc.dataset.segment===key)
 const label=$('.gaugelabel',block)
 $('b',label).textContent=percent(sum(raw,key),sum(raw,'requests'))
 $('small',label).textContent=$('.keyrow[aria-pressed=true] span',block).textContent
 enter(label,3,175)
}
let themeTimer
function changeTheme(trigger){
 if(canMove()){
  root.classList.add('theme-shift')
  clearTimeout(themeTimer)
  themeTimer=setTimeout(()=>root.classList.remove('theme-shift'),235)
 }
 root.dataset.mode=dark()?'light':'dark'
 const toggle=$('#bar [data-act=theme]')
 toggle.innerHTML=icon(dark()?'sun':'moon')
 toggle.title=dark()?'Use light mode':'Use dark mode'
 toggle.setAttribute('aria-label',toggle.title)
 play($('svg',toggle),[{opacity:.35,transform:'rotate(-50deg) scale(.75)'},{opacity:1,transform:'none'}],220)
 if(S.screen==='settings')$('#body').innerHTML=settings()
 if(modal.contains(trigger)||!trigger.isConnected)restoreControl('theme')
}
function revealReport(first){
 if(!canMove())return
 if(!first){
  enter($('.title h1'),4,180)
  enter($('#body'),6,235)
 }
 chartMotion(null,'arrive')
 all('.origin-bars button,.health-bars button,.probeDays i').forEach((b,i)=>{
  b.style.transformOrigin='bottom';grow(b,'Y',i*3)
 })
 all('.meterline .funnel div').forEach((el,i)=>{
  el.style.transformOrigin='left';grow(el,'X',18*i)
 })
 const flow=$('.stagechart svg')
 if(flow)play(flow,[{clipPath:'inset(0 98% 0 0)'},{clipPath:'inset(0 0 0 0)'}],350)
}
function updateLive(){
 const body=$('#body')
 const before=$('tbody tr',body)?.cells[0].textContent
 const age=$('tbody tr',body)?.cells[3].textContent
 body.innerHTML=live()
 const rows=all('tbody tr',body)
 if(!before||!rows.length||!canMove())return
 const arrived=rows[0].cells[0].textContent!==before||parseInt(rows[0].cells[3].textContent)<parseInt(age)
 if(!arrived)return
 const height=measure(rows[0]).height
 enter(rows[0],-5,200)
 for(const row of rows.slice(1))play(row,[{transform:`translateY(-${height}px)`},{transform:'none'}],235)
}

function render(action='',focusTitle=false,source=action){
 dismissPicker()
 const from=report.dataset.screen
 const nav=measure($('#bar nav .selection'))
 const tab=measure($('.inbox-head .selection'))
 const kind=source.split(':')[0]
 const previousTop=$('.chartgrid .tablewrap')?.scrollTop||0
 compute()
 report.dataset.screen=S.screen
 $('#rail').innerHTML=rail()
 report.innerHTML=header()+`<div class="stack">${filters()}<div class="stack" id="body">${body()}</div></div>
 ${footer()}`
 document.title=`${screens[S.screen]} · Web-Stats`
 if($('#downloads'))showDownloads($('#downloads'),distribution)
 drawChart()
 prepareTables(report)
 indicator($('#bar nav'),nav)
 for(const group of all('.toggle,.pills',report))indicator(group,kind==='inbox'?tab:null)
 const table=$('.chartgrid .tablewrap')
 if(table&&kind==='compare')table.scrollTop=previousTop
 if(focusTitle){
  report.focus({preventScroll:true})
  window.scrollTo(0,0)
 }else if(action)restoreControl(action)
 if(!from){if(root.classList.contains('standalone'))revealReport(true);return}
 if(!canMove())return
 if(from!==S.screen||['site','reset','focusday'].includes(kind))revealReport(false)
 else if(kind==='ack'){
  const target=$(`[data-event="${source.split(':')[1]}"]`)
  if(target)enter($('.alert-state',target),3,170)
  else enter($('.items'),4,170)
  enter($('.inbox-head .pills .tally'),2,140)
 }
 else if(kind==='inbox')enter($('.items'),4,185)
 else if(kind==='delrule'||kind==='newrule')enter($('.rules'),3,180)
 else if(kind==='deployDays'||kind==='deployment')enter($('.deploy-table,.mon-empty'),3,180)
 else if(kind==='pause')enter($('.status'),2,140)
 else if(kind==='compare'){
  chartMotion(null,'compare')
  for(const d of all('.diff',report))enter(d,2,160)
 }else{
  enter($('#body'),4,200)
  enter($('.chip,.note',report),3,160)
  revealReport(true)
 }
}

let noticeTimer
function notify(msg){
 $('#toast').textContent=msg;clearTimeout(noticeTimer)
 noticeTimer=setTimeout(()=>$('#toast').textContent='',2600)
}
let closeToken=0
function closeBox(){
 if(!modal.open||modal.hasAttribute('data-closing'))return
 if(!canMove()||window.CSS?.supports('overlay','auto')||!modal.getAnimations){modal.close();return}
 // Browsers without top-layer exit transitions need the dialog open during the fade.
 const token=++closeToken
 modal.dataset.closing=''
 const finish=()=>{
  if(closeToken!==token)return
  if(modal.open)modal.close()
  delete modal.dataset.closing
 }
 const leaving=modal.getAnimations()
 if(leaving.length)Promise.allSettled(leaving.map(a=>a.finished)).then(finish)
 else finish()
}
modal.addEventListener('close',()=>{
 if(!modal.open){
  const refreshMonitor=connectionWatch?.changed&&active&&S.screen==='monitor'
  stopWatching()
  modal.replaceChildren()
  if(refreshMonitor)refresh('uptime:'+S.site)
 }
})
modal.addEventListener('cancel',e=>{
 if(!canMove())return
 e.preventDefault()
 closeBox()
})
modal.addEventListener('click',e=>{
 if(e.target!==modal||!modal.open)return
 const rect=measure(modal)
 if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)closeBox()
})
function openBox(title,inside,kind='form'){
 stopWatching()
 dismissPicker(true)
 const wasOpen=modal.open
 const same=wasOpen&&$('#dialog-title',modal)?.textContent===title
 const active=same?document.activeElement:null
 const old=same?measure($('.pills .selection',modal)):null
 ++closeToken
 delete modal.dataset.closing
 modal.dataset.kind=kind
 modal.innerHTML=`<div class="between dialoghead"><h2 id="dialog-title">${title}</h2>${ib('close','close','Close dialog','plain')}</div><div class="pad stack">${inside}</div>`
 if(!wasOpen)modal.showModal()
 modal.scrollTop=0
 indicator($('.pills',modal),old)
 let focus=active?.id?document.getElementById(active.id):null
 if(!focus&&active?.dataset.act)focus=all('button',modal).find(b=>b.dataset.act===active.dataset.act)
 ;(focus||$('[autofocus]',modal)||$('[aria-pressed=true],[aria-current=page]',modal)||$('input,select,.choice',modal)||$('button',modal)).focus({preventScroll:true})
 if(wasOpen){
  if(kind==='connection')play($('.pad',modal),[{transform:'translateY(4px)'},{transform:'none'}],175)
  else enter(same&&$('.tablewrap',modal)||$('.pad',modal),4,175)
 }
}
function options(values,pick){
 return values.map(v=>`<option ${String(pick)===String(v)?'selected':''}>${esc(v)}</option>`).join('')
}
const choice=(id,text,active=false)=>btn(id,`${text}${active?`<span class="end good">${icon('check')}</span>`:''}`,'choice',active?'aria-pressed="true"':'')
const form=(key,content,action)=>`<form class="stack" data-form="${key}" method="post">${content}<div class="form-error" role="alert"></div><div class="form-actions">${btn('close','Cancel','plain')}<button type="submit" class="primary">${action}</button></div></form>`
const select=(label,k,values,pick)=>`<label>${label}<select name="${k}">${options(values,pick)}</select></label>`
function findMenu(){
 const choices=[...Object.entries(screens).map(([k,v])=>['go:'+k,v,icon(k)]),...sites.flatMap((v,i)=>[['site:'+i,v,mark(i)]]),...(owner&&!account.synthetic?[['add','Add website',icon('plus')]]:[]),['theme','Switch theme',icon('moon')],['method','Metric guide',icon('info')]]
 const show=()=>{
  const results=choices.filter(([,title])=>title.toLowerCase().includes($('#query').value.trim().toLowerCase()))
  $('#results').innerHTML=results.map(([act,title,img])=>choice(act,img+esc(title))).join('')||'<small>No matching commands</small>'
 }
 openBox('Find or jump',`<input autofocus id="query" type="search" placeholder="Find a report, site or action" aria-label="Search commands"><div id="results"></div>`)
 show();$('#query').oninput=show
}
function editFilter(){
 const keys=Object.keys(dims)
 const k=keys.find(key=>!S.filters[key])||keys[0]
 showReportPicker(D.eligible?'Filter visits':'Filter observations',form('filter',`<div class="fieldgrid"><label>Dimension<select name="dim" autofocus>${keys.map(d=>`<option value="${d}" ${k===d?'selected':''}>${dims[d]}</option>`).join('')}</select></label>${select('Matches','val',choices[k],S.filters[k])}</div>
 <small>${D.eligible?'Filters match the first view of a visit.':'Filters use each observation’s own details.'} Origin totals stay site-wide.</small>`,'Apply filter'),'filter')
 const dim=$('[name=dim]',reportPicker)
 dim.onchange=()=>{
  const val=$('[name=val]',reportPicker)
  val.innerHTML=options(choices[dim.value],S.filters[dim.value])
  enter(val,3,150)
 }
}
const input=(name,label,val='',extra='')=>`<label>${label}<input name="${name}" value="${esc(val)}" ${extra}></label>`
const discoverButton=()=>account.nginx&&owner&&!account.synthetic?btn('nginx',icon('search')+'Discover sites','primary'):''
async function discoverSites(){
 openBox('Nginx websites','<p id="inventory-progress" role="status">Reading the latest inventory…</p>','discovery')
 const loading=$('#inventory-progress',modal)
 try{
  const data=await api(pageAPI+'nginx')
  if(!modal.open||!loading.isConnected||modal.hasAttribute('data-closing'))return
  const reasons={managed:'Managed by host',shared:'Needs a separate log',ambiguous:'Check log ownership',browser:'Browser only',
    connected:'Connected',anonymous:'Requires counts only',changed:'Log mapping changed',missing:'No longer detected',permission:'Needs read access',
    unsupported:'Unsupported format',outside:'Outside log directory','no-log':'No access log',existing:'Use existing settings'}
  const available=data.sites.filter(r=>['available','existing'].includes(r.state))
  const others=data.sites.filter(r=>!available.includes(r))
  const rows=others.map(r=>`<li><span>${esc(r.host)}</span><small class="${r.state==='connected'?'good':''}">${esc(reasons[r.state]||'Check configuration')}</small></li>`).join('')
  const summary=`<div class="between wrap"><b>${available.length} available · ${data.sites.filter(x=>x.state==='connected').length} connected</b>${btn('nginx','Refresh','plain')}</div>`
  const rest=rows?`<ul class="nginx-list">${rows}</ul>`:''
  if(!available.length)return openBox('Nginx websites',summary+(rest||'<p>No websites found. Check the discovery job on your host.</p>'),'discovery')
  const choices=available.map(r=>`<label><input name="hosts" type="checkbox" value="${esc(r.host)}"><span>${esc(r.host)}</span><small>${r.privacy?'Existing · '+esc(r.privacy):r.estimates?'Access log':'Anonymous · counts'}</small></label>`).join('')
  openBox('Nginx websites',summary+form('nginx',`
   <input type="hidden" name="revision" value="${esc(data.revision)}">
   <fieldset class="nginx-choices"><legend>Choose websites to connect</legend>
   <label><input id="nginx-all" type="checkbox" autofocus>Select all available</label>${choices}</fieldset>
   <label>Privacy for new sites<select name="privacy"><option value="counts">Counts only</option><option value="daily">Daily estimates where supported</option></select></label>
   <small>Daily estimates group an address and browser signature for one site and day. Anonymous logs only count requests. Existing settings stay unchanged. No tracking script is installed.</small>
   ${rows?`<details class="setup-help"><summary>Other sites (${others.length})</summary>${rest}</details>`:''}`,'Connect selected'),'discovery')
  const allSites=$('#nginx-all',modal),checks=all('[name=hosts]',modal)
  const update=()=>{
   const count=checks.filter(el=>el.checked).length
   allSites.indeterminate=count>0&&count<checks.length
   allSites.checked=count===checks.length
   $('[type=submit]',modal).textContent=count?'Connect '+count+(count===1?' website':' websites'):'Connect selected'
  }
  allSites.onchange=()=>{for(const box of checks)box.checked=allSites.checked;update()}
  for(const box of checks)box.onchange=update
 }catch(error){
  if(loading.isConnected&&modal.open)openBox('Nginx websites',`<p role="alert" class="form-error">${esc(error.message)}</p>${btn('nginx','Try again')}`,'discovery')
 }
}
function logState(a){
 const age=diagnostics?.at-a.collector?.at
 if(!a.collector)return 'pending'
 if(a.collector.state==='ok'&&(age>90000||age< -30000))return 'stale'
 return a.collector.state
}
function workspaceHealth(){
 if(!owner||!diagnostics)return ''
 const {started,at,ready,failures,lastFailure,reports:r}=diagnostics
 const logs=siteList.filter(a=>a.nginx||a.collector)
 const healthy=logs.filter(a=>logState(a)==='ok')
 const timing=n=>n==null?'—':n<1?'&lt;1 ms':fmt(Math.round(n))+' ms'
 return box('Web-Stats health',btn('diagnostics','Refresh','plain'),pad(
  row(ready?'Ready':'Needs attention',logs.length?healthy.length+' of '+logs.length+' log imports current':'Application readiness',stampTime(at))+
  row('Report time',r.n?'Queue and processing · last '+r.n+' reads · '+r.slow+' at or above 500 ms':'No reports measured since startup',
    r.n?'p50 '+timing(r.p50)+' · p95 '+timing(r.p95):'—')+
  row('Web-Stats HTTP 5xx','Since '+stampTime(started)+(lastFailure?' · Last '+stampTime(lastFailure):''),fmt(failures))))
}
function settings(){
 const rows=siteList.map(a=>row(esc(a.host),`#${a.id} · ${a.mode} · ${a.privacy} · ${a.mode!=='logs'?(a.browserAt?'Last pageview '+stampTime(a.browserAt):'Waiting for pageviews'):a.latest?'Last request '+stampTime(a.latest):'Waiting for data'}${a.nginx||a.collector?' · Log import '+esc(logState(a))+(a.collector?.rejected?' · '+a.collector.rejected+' rejected':''):''}${a.probe?' · '+(a.probe==='ok'?'Check recorded':'Checks '+a.probe):''}${a.delivery?' · Webhook · '+(a.delivery.pending-a.delivery.failed)+' pending · '+a.delivery.failed+' failed':''}`,
  `<div class="row wrap">${btn('instructions:'+a.id,'Setup')}${owner&&!account.synthetic?btn('coverage:'+a.id,'Coverage','plain'):''}${owner?btn('config:'+a.id,'Configure','plain'):''}</div>`)).join('')
 return `<div class="settings-list stack">${workspaceHealth()}${box('Websites',discoverButton()||(owner&&!account.synthetic?btn('add',icon('plus')+'Add website','plain'):''),pad(rows||'<small>No sites configured</small>'))}
 ${box('Account','',pad(row(esc(account.login),owner?'Owner':'Single-site reader',btn('logout','Sign out'))+
 row('Appearance',dark()?'Dark':'Light',btn('theme','Switch theme'))+
 (owner?row('Access','Manage read-only members and API credentials',btn('access','Manage')):'')))}
 ${account.synthetic?'<small>This isolated workspace uses synthetic observations. Start the normal service to connect real websites.</small>':''}</div>`
}
function configure(id){
 const s=siteList.find(x=>x.id===id)
 const initial=s||{routes:['/','/about','/pricing','/docs'],events:['signup','activate'],funnel:['signup','activate'],goal:'activate',referrers:[]}
 const fields=input('routes','Allowed routes, separated by commas',initial.routes.join(', '))+
  '<small>Use /items/:id for variable paths. Never include personal data.</small>'+
  `<label>Route discovery<select name="discover"><option value="off">Only listed routes</option><option value="safe" ${initial.discover?'selected':''}>Also group known sections and mask IDs</option></select></label>`+
  input('referrers','Additional referral domains',initial.referrers.join(', '))+
  input('campaigns','Allowed utm_campaign labels',(initial.campaigns||[]).join(', '))+
  '<small>Only these lowercase campaign labels can be retained. Leave blank to disable.</small>'+
  input('events','Allowed events',initial.events.join(', '))+
  input('auto','Automatic actions from allowed events',(initial.auto||[]).join(', '))+
  '<small>contact_click, form_submit, outbound_click, article_open or visible_30s. Update the script after changes. These signals do not confirm a sale.</small>'+
  input('goal','Conversion event',initial.goal||'')+
  input('funnel','Ordered steps after entry',initial.funnel.join(', '))+
  '<small>Use lowercase event names with underscores. Changes to the goal or funnel create a new version.</small>'
 if(s)return openBox('Configure '+esc(s.host),form('config',`<input type="hidden" name="site" value="${s.id}">`+fields,'Save changes'))
 openBox('Add a website',form('add',`
  <label for="new-domain">Website domain</label>
  <input name="host" id="new-domain" inputmode="url" required autofocus placeholder="shop.example" autocapitalize="none" spellcheck="false" autocomplete="off" aria-describedby="domain-help">
  <small id="domain-help">Use the exact domain visitors see, including www if present.</small>
  <details class="setup-options"><summary>Collection <span id="setup-mode"></span></summary>
  <div class="stack"><div class="duo">
    <label>Source<select name="mode"><option value="browser">Browser script</option><option value="both">Script + logs</option><option value="logs">Server logs</option></select></label>
    <label>Privacy<select name="privacy"><option value="counts">Counts only</option><option value="daily">Daily estimates</option></select></label>
  </div>
  <small>Choose logs for bots and server errors. Counts store no visitor ID. Daily estimates group an address and browser signature per day for visits and funnels. Browser estimates need a trusted proxy.</small></div></details>
  <small>Source and privacy are fixed once you connect.</small>
  <details class="setup-options"><summary>Routes &amp; events</summary><div class="stack">${fields}</div></details>`,'Connect website'),'connect')
 const f=$('[data-form=add]',modal)
 const summarize=()=>{
  $('#setup-mode',f).textContent=['mode','privacy'].map(key=>f.elements[key].selectedOptions[0].text).join(' · ')
 }
 f.elements.mode.onchange=f.elements.privacy.onchange=summarize
 summarize()
}
function trackerTag(a){
 const src=new URL('tracker.js',location.href).href
 return `<script defer referrerpolicy="no-referrer" src="${esc(src)}" data-site="${a.id}" data-routes="${a.routes.join(',')}"${a.discover?' data-discover':''}${a.auto?.length?` data-auto="${a.auto.join(',')}"`:''} data-events="${a.events.join(',')}"${a.referrers.length?` data-referrers="${a.referrers.join(',')}"`:''}${a.campaigns.length?` data-campaigns="${a.campaigns.join(',')}"`:''} data-spa data-errors data-vitals><\/script>`
}
function instructions(id,monitorOnly=false){
 const a=siteList.find(x=>x.id===id)
 if(!a)return
 const control=owner&&!account.synthetic
 const script=a.mode!=='logs'&&!monitorOnly
 const logs=a.mode!=='browser'&&!monitorOnly
 const config={sources:[{host:a.host,log:a.host+'.log'}]}
 const step=(name,title,body)=>`<section class="setup-step"><h3>${icon(name)}${title}</h3>${body}</section>`
 const local=location.protocol!=='https:'
 const tracking=script&&a.browserProxy?step('code','Browser tracking','<p>Your reverse proxy supplies the script. Check for incoming pageviews below. Do not install a second copy.</p>'):script?step('code','Install the script',`
  <p>Paste this once inside the shared <code>&lt;head&gt;</code> after any required consent.</p>
  ${local?'<p class="setup-warning">Local preview only. For public visitors, set WS_ORIGIN to your HTTPS analytics address and reopen Setup there.</p>':''}
  <pre id="install-code" tabindex="0">${esc(trackerTag(a))}</pre>
  <div class="row wrap">${btn('copy-script',icon('copy')+(local?'Copy local script':'Copy script'),'primary')}
  <small id="copy-result" role="status"></small>
  <a class="open-site" href="https://${esc(a.host)}/" target="_blank" rel="noopener noreferrer">Visit site ${icon('arrow',14)}</a></div>
  <details class="setup-help"><summary>Routes &amp; events</summary>
   <p>Listed routes appear by name. Other paths become (other). Edit allowed routes and events in Settings → Configure, then replace this snippet.</p>
   ${a.events.length?`<p>Example event <code>window.webStats?.('${esc(a.events[0])}')</code></p>`:''}</details>`):''
 const logSetup=!logs?'':a.nginx?step('pages','Nginx access log','<p>The importer reads the linked log automatically. Check the latest activity below.</p>'):
   step('pages','Connect access logs',`<p>Mount a dedicated combined log read-only. Merge this source into your collector file and restart Web-Stats.</p><pre>${esc(JSON.stringify(config))}</pre>`)
 openBox((monitorOnly?'Uptime for ':'Collect from ')+esc(a.host),`
  <div class="setup-flow" tabindex="-1" autofocus>
   ${tracking}${logSetup}
   ${control?step('monitor','Uptime checks','<div id="setup-monitor"><small>Reading settings…</small></div>')+
   step('live','Connection status',`<div id="signals" role="status"></div>
    <small id="signal-hint"></small><p class="form-error" id="connection-error" role="alert"></p>`):
   `<small>${account.synthetic?'Demo data is synthetic. Live collection and uptime checks are off.':'Ask the owner to manage checks and verify incoming data.'}</small>`}
  </div>
  <div class="form-actions">${control?btn('verify:'+id,'Refresh status','plain'):''}
   ${btn('connected:'+id,monitorOnly?'Back to monitor':'Open dashboard'+icon('arrow',14))}</div>`,'connection')
 if(control)watchConnection(a,monitorOnly)
}
async function copyScript(){
 const code=$('#install-code',modal),message=$('#copy-result',modal)
 try{
  await navigator.clipboard.writeText(code.textContent)
  message.textContent='Copied'
 }catch{
  if(!code.isConnected)return
  code.focus()
  const range=document.createRange()
  range.selectNodeContents(code)
  const selection=window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
  message.textContent='Script selected. Use Copy on your device.'
 }
}
function monitorControl(a,m){
 const target=`https://${esc(a.host)}${esc(m.path)}`
 if(m.source==='file')return `<p>Managed in the collector file · every ${m.seconds}s</p><code>${target}</code>`
 const action=m.enabled?'Pause checks':m.locked?'Resume checks':'Enable checks'
 return `<form data-form="monitor" method="post" class="stack">
   <div class="between wrap"><div class="flex"><code>${target}</code><small>HTTPS HEAD every ${m.seconds}s</small></div>
   <button type="submit" class="btn">${action}</button></div>
   ${m.locked?'':`<details class="setup-help"><summary>Check settings</summary>
    <div class="duo">${input('path','Path',m.path,'required maxlength="100" spellcheck="false" autocapitalize="none"')}
    ${input('seconds','Interval in seconds',m.seconds,'type="number" min="30" max="3600" required')}</div>
    <small>Path and interval are fixed after the first check is enabled.</small></details>`}
   <small>${m.enabled?'Pausing leaves a gap in availability history.':'Optional. Only enable checks for a site you control.'}</small>
   <p class="form-error" role="alert"></p></form>`
}
function showSignals(a,info,monitorOnly){
 const {now,browserAt,logsAt,collector,monitor:m}=info
 const signals=[],tips=[]
 const add=(label,text,style='')=>signals.push(`<div class="between"><span>${label}</span><b class="${style}">${esc(text)}</b></div>`)
 const recent=at=>at!=null&&at<=now&&now-at<300000
 const arrival=at=>recent(at)?'Received · '+stampTime(at):at?'Last seen '+stampTime(at):'Waiting for data'
 if(!monitorOnly&&a.mode!=='logs'){
  add('Browser pageview',arrival(browserAt),recent(browserAt)?'good':'')
  if(!recent(browserAt))tips.push('Visit a tracked page. Consent, privacy settings or blockers can prevent collection.')
 }
 if(!monitorOnly&&a.mode!=='browser'){
  add('Server request',arrival(logsAt),recent(logsAt)?'good':'')
  if(collector&&(collector.state!=='ok'||now-collector.at>90000))tips.push('Review the collector. The latest scan is '+(now-collector.at>90000?'stale':collector.state)+'.')
  else if(!recent(logsAt))tips.push('Check the log mount and generate a new request.')
 }
 const last=m.last
 const result=last?.code?'HTTP '+last.code+' · '+last.ms+' ms':'Connection failed'
 add('Uptime',({off:m.locked?'Paused':'Off',pending:last?'Awaiting next check':'Waiting for first check',stale:'No recent check',unavailable:'Check unavailable',up:result,down:result})[m.state],
  m.state==='up'?'good':['down','unavailable','stale'].includes(m.state)?'bad':'')
 if(m.state==='unavailable')tips.push('Check public IPv4 DNS and outbound access from Web-Stats.')
 if(m.state==='down')tips.push('Check that the HTTPS endpoint accepts HEAD and returns HTTP 200–399.')
 const panel=$('#signals',modal),html=signals.join('')
 if(panel.innerHTML!==html){
  panel.innerHTML=html
  play(panel,[{transform:'translateY(2px)'},{transform:'none'}],150)
 }
 $('#signal-hint',modal).textContent='Updates automatically. '+(tips.join(' ')||'Recent arrivals cover the last five minutes.')
}
let connectionWatch
function stopWatching(){
 connectionWatch?.stop()
 connectionWatch=null
}
function watchConnection(a,monitorOnly){
 const region=$('#setup-monitor',modal)
 let timer,revision=0,controlKey='',saving=false
 const live=()=>modal.open&&region.isConnected&&!modal.hasAttribute('data-closing')
 const present=info=>{
  const m=info.monitor
  const key=JSON.stringify([m.enabled,m.path,m.seconds,m.source,m.locked])
  if(key!==controlKey){
   if(controlKey)connectionWatch.changed=true
   controlKey=key
   const focused=region.contains(document.activeElement)
   region.innerHTML=monitorControl(a,m)
   const form=$('form',region)
   if(form){
    if(focused)$('button',form).focus({preventScroll:true})
    form.onsubmit=async event=>{
     event.preventDefault()
     event.stopPropagation()
     if(saving)return
     const button=$('button',form)
     saving=true
     button.setAttribute('aria-disabled','true')
     const data={site:a.id,enabled:!m.enabled}
     if(!m.locked){
      data.path=form.elements.path.value.trim()
      data.seconds=Number(form.elements.seconds.value)
     }
     await update(data)
     saving=false
     button.removeAttribute('aria-disabled')
    }
    if(!m.locked)form.oninput=()=>{
     $('code',form).textContent='https://'+a.host+form.elements.path.value
     $('.flex small',form).textContent='HTTPS HEAD every '+form.elements.seconds.value+'s'
    }
   }
  }
  showSignals(a,info,monitorOnly)
  $('#connection-error',modal).textContent=''
 }
 async function update(data){
  if(!live()||saving&&!data)return
  clearTimeout(timer)
  const seq=++revision
  try{
   if(!data&&document.hidden)return
   const info=await api(pageAPI+(data?'monitor':'connection?site='+a.id),data)
   if(live()&&seq===revision)present(info)
  }catch(error){
   if(!live()||seq!==revision)return
   const output=data&&$('.form-error',region)
   if(output)output.textContent=error.message
   else{
    $('#signals',modal).replaceChildren()
    $('#signal-hint',modal).textContent=''
    $('#connection-error',modal).textContent='Could not verify this connection. '+error.message
   }
  }finally{
   if(live()&&seq===revision&&!document.hidden)timer=setTimeout(update,4000)
  }
 }
 const visibility=()=>{clearTimeout(timer);if(!document.hidden)update()}
 document.addEventListener('visibilitychange',visibility)
 connectionWatch={update,monitorOnly,stop(){
  revision++
  clearTimeout(timer)
  document.removeEventListener('visibilitychange',visibility)
 }}
 update()
}
async function access(){
 const d=await api(pageAPI+'access')
 const actions=siteList.length?`<div class="row">${btn('user','Add reader')}${btn('token','Issue API token')}</div>`:'<p>Add a site before granting access.</p>'
 openBox('Manage access',actions+`<div>${d.users.map(r=>row(esc(r.login),esc(sites[r.site]),btn('revoke:user:'+r.id,'Revoke','plain'))).join('')}
 ${d.tokens.map(r=>row('Token #'+r.id+' · '+r.scope,esc(sites[r.site])+' · until '+stampTime(r.expires),btn('revoke:token:'+r.id,'Revoke','plain'))).join('')}</div>`)
}
function permission(token){
 const site=`<label>Website<select name="site">${siteList.map(r=>`<option value="${r.id}">${esc(r.host)}</option>`).join('')}</select></label>`
 openBox(token?'New API credential':'Add read-only member',form(token?'token':'user',site+(token?
  select('Permission','scope',['read','ingest'],'read')+input('days','Lifetime in days','30','type="number" min="1" max="365" required'):
  input('login','Account name','','required autocomplete="off"')+input('password','Password','','required type="password" minlength="14" autocomplete="new-password"')),token?'Issue token':'Create member'))
}
function editDates(){
 const quick=[1,7,14,30].map(n=>choice('range:'+n,n===1?'Today':`Last ${n} full days`,n===length()&&S.to===(n===1?today:today-1))).join('')
 const date=(label,name,d)=>input(name,label,iso(d),`type="date" max="${iso(today)}" required`)
 showReportPicker('Reporting period',`<div class="datechoices">${quick}</div><hr>`+form('dates',`<div class="duo">${date('From','start',S.from)}${date('Through','end',S.to)}</div>
 <small>${esc(account.zone)} · Up to 90 days</small><div class="bad" id="date-error" role="alert"></div>`,'Apply dates'),'dates')
}
function downloadLink(format){
 const params=endpoint()
 params.set('format',format)
 const href=esc(pageAPI+'export?'+params)
 return `<a role="menuitem" tabindex="-1" data-act="save:${format}" href="${href}" download="web-stats-${iso(S.to)}.${format}">${icon(format==='csv'?'table':'code')}Download ${format.toUpperCase()}</a>`
}
function pop(action){
 const [k,v,extra]=action.split(':')
 switch(k){
  case 'menu':openBox('Web-Stats',rail(true),'menu');break
  case 'search':findMenu();break
  case 'drivers':case 'driversBy':drivers(v||'src');break
  case 'metrics':openBox('Plot a metric',`<div>${metricNames.map((n,i)=>choice('metric:'+i,n,i===S.metric)).join('')}</div>${btn('method',icon('info')+'Metric guide','plain')}`,'list');break
  case 'demo':case 'method':openBox('Metric guide',`<p>${account.synthetic?'This workspace contains only synthetic observations. ':''}Each visitor-day estimates one likely browser signature per website per calendar day. Returning on another day or visiting another site counts again. A shared address may merge visitors.</p>
   <p>Visits expire after 30 minutes of inactivity or at midnight. Sessions may be estimated only when daily grouping is enabled. Counts-only sites use views as their breakdown unit.</p>
   <p>Logs count server requests. A log-only site uses likely-browser document requests as a proxy for views. With both sources, only browser views enter the audience report. A browser signature is never proof of a human.</p>
   <p>Dates without coverage confirmation can show partial counts. A dash means unavailable. Changes require matching complete periods. P95 response times here measure successful checks. Collection outages never count as successful probes.</p>`);break
  case 'instructions':instructions(+v);break
  case 'uptime':instructions(+v,true);break
  case 'copy-script':copyScript();break
  case 'verify':connectionWatch?.update();break
  case 'add':configure();break
  case 'nginx':discoverSites();break
  case 'config':configure(+v);break
  case 'editgoal':configure(S.site);break
  case 'access':access().catch(e=>notify(e.message));break
  case 'user':case 'token':permission(k==='token');break
  case 'revoke':openBox('Revoke access?',form('revoke',`<input type="hidden" name="type" value="${v}"><input type="hidden" name="id" value="${extra}"><p>This credential will stop working immediately.</p>`,'Revoke'));break
  case 'incident':incident(+v);break
  case 'maintenance':{
   const dateTime=(name,label)=>input(name,label,'','type="datetime-local" required')
   openBox('Schedule maintenance',form('maintenance',dateTime('start','From · UTC')+dateTime('end','Until · UTC')+
     '<small>Checks continue. These slots are excluded from availability and incident rules. Only future windows can be cancelled.</small>','Schedule'))
   break
  }
  case 'cancelmaint':openBox('Cancel maintenance?',form('cancelmaint','<input type="hidden" name="cancel" value="'+Number(v)+'"><p>Checks during this window will count toward availability and alert rules.</p>','Cancel maintenance'));break
  case 'coverage':{
   const a=siteList.find(r=>r.id===Number(v))
   openBox('Confirm coverage',form('coverage','<input type="hidden" name="site" value="'+a.id+'"><b>'+esc(a.host)+'</b>'+
     select('Source','source',a.mode==='both'?['logs','browser']:[a.mode],a.mode==='both'?'logs':a.mode)+
     input('day','Closed day · '+esc(account.zone),iso(today-1),'type="date" required max="'+iso(today-1)+'"')+
     select('Action','operation',['Confirm','Reopen'],'Confirm')+
     '<label><input type="checkbox" required> I checked source continuity, gaps and rejected rows. Reopen if coverage is uncertain.</label>','Update day'))
   break
  }
  case 'newrule':{
   const r=selected().rules
   const field=(key,label)=>input(key,label,r[key],'type="number" required step="any"')
   openBox('Alert rules',form('rules',field('fail','Failures before alert')+field('recover','Successes before recovery')+field('slow','Slow response threshold (ms)')+field('threshold','Daily 5xx threshold (%)'),'Save rules'));break
  }
  case 'costimport':openBox('Import from CostWire',form('cost',`<label>Projects report (JSON)<input required type="file" name="file" accept=".json"></label>
   ${input('project','Exact project name','','required')}
   <label><input type="checkbox" required> I verified a complete, non-overlapping allocation for this site and matching billing dates. Estimates will remain labeled.</label>
   <small>Only the allocation is stored. Import requires a closed net report without warnings.</small>`,'Import allocation'));break
  default:return false
 }
 return true
}
async function submitForm(e){
 e.preventDefault()
 const target=e.target,container=e.currentTarget,started=sessionEpoch
 const f=new FormData(target),get=k=>String(f.get(k)||'').trim()
 const items=k=>get(k).split(',').map(a=>a.trim()).filter(Boolean)
 const button=$('[type=submit]',target)
 if(button.disabled)return
 button.disabled=true
 let after
 try{
  switch(target.dataset.form){
   case 'nginx':{
    const hosts=f.getAll('hosts')
    if(!hosts.length)throw Error('Choose at least one available website.')
    const r=await api(pageAPI+'nginx',{hosts,privacy:get('privacy'),revision:get('revision')})
    await reloadSites()
    S.screen='settings'
    if(!S.site&&siteList.length===1)S.site=siteList[0].id
    after=()=>notify(r.connected.length+' connected. Waiting for the next scan.')
    break
   }
   case 'filter':if(get('val'))S.filters[get('dim')]=get('val');break
   case 'dates':{
    const a=ordinal(get('start')),b=ordinal(get('end'))
    if(!Number.isFinite(a+b)||a>b||b-a>=90||b>today)throw Error('Choose up to 90 days in chronological order.')
    S.from=a;S.to=b;S.deployment='';break
   }
   case 'config':case 'add':{
    const adding=target.dataset.form==='add'
    const host=get('host').replace(/^https:\/\//i,'').replace(/\/$/,'')
    const r=await api(pageAPI+(adding?'sites':'configure'),{site:+get('site'),host,mode:get('mode'),privacy:get('privacy'),discover:get('discover')==='safe',auto:items('auto'),routes:items('routes'),referrers:items('referrers'),campaigns:items('campaigns'),events:items('events'),goal:get('goal')||null,funnel:items('funnel')})
    await reloadSites()
    S.site=r.id;S.filters={};S.definition='';S.deployment=''
    if(adding){
     S.screen='overview';S.from=S.to=ordinal(account.today)
     if(modal.open&&target.isConnected&&!modal.hasAttribute('data-closing'))instructions(r.id)
     await refresh('add')
     return
    }
    break
   }
   case 'maintenance':case 'cancelmaint':{
    const data=get('cancel')?{cancel:+get('cancel')}:{start:Date.parse(get('start')+'Z'),end:Date.parse(get('end')+'Z')}
    await api(pageAPI+'maintenance',{site:S.site,...data})
    after=()=>notify(data.cancel?'Maintenance cancelled':'Maintenance scheduled')
    break
   }
   case 'coverage':await api(pageAPI+'coverage',{site:+get('site'),source:get('source'),day:get('day'),reopen:get('operation')==='Reopen'});after=()=>notify('Coverage updated');break
   case 'rules':await api(pageAPI+'rules',{site:S.site,fail:+get('fail'),recover:+get('recover'),slow:+get('slow'),threshold:+get('threshold')});await reloadSites();break
   case 'user':await api(pageAPI+'users',{site:+get('site'),login:get('login'),password:f.get('password')});after=access;break
   case 'revoke':await api(pageAPI+'revoke',{type:get('type'),id:+get('id')});after=access;break
   case 'token':{
    const r=await api(pageAPI+'tokens',{site:+get('site'),days:+get('days'),scope:get('scope')})
    // Never present a one-time secret after the originating session or dialog has changed.
    after=async()=>{
     const access=await api(pageAPI+'access')
     if(active&&owner&&started===sessionEpoch&&!modal.open&&access.tokens.some(t=>t.id===r.id)){
       openBox('API credential',`<p>Store this token securely. It is displayed once.</p><pre>${esc(r.secret)}</pre>`,'credential')
     }
    };break
   }
   case 'cost':{
    const file=f.get('file')
    if(!file||file.size>2000000)throw Error('Choose a project report under 2 MB.')
    await api(pageAPI+'costwire',{site:S.site,report:JSON.parse(await file.text()),project:get('project'),confirm:true})
    after=()=>notify('Allocation imported. Select matching dates.');break
   }
  }
  if(!active||started!==sessionEpoch||!target.isConnected)return
  if(container===reportPicker)dismissPicker()
  else{
   if(!modal.open||modal.hasAttribute('data-closing'))return
   modal.close()
  }
  const updated=await refresh(target.dataset.form)
  if(after&&updated&&active&&started===sessionEpoch)await after()
 }catch(error){
  const output=$('[role=alert]',target)
  if(output)output.textContent=error instanceof SyntaxError?'Invalid JSON file.':error.message
  else notify(error.message)
 }finally{button.disabled=false}
}
const siteMenu=$('#site-menu'),navMenu=$('#nav-menu'),reportPicker=$('#report-picker')
const exportMenu=$('#export-menu')
const nativePicker=typeof siteMenu.showPopover==='function'
const anchored=nativePicker&&window.CSS?.supports('top:anchor(bottom)')&&CSS.supports('position-area:block-end')
let pickerTrigger=null,pickerPanel=null
function positionPicker(){
 if(!pickerTrigger)return
 const rect=measure(pickerTrigger)
 const width=document.documentElement.clientWidth||innerWidth
 const height=document.documentElement.clientHeight||innerHeight
 const below=height-rect.bottom-14,above=rect.top-14
 if(rect.bottom<=0||rect.top>=height||(!rect.width&&getComputedStyle(pickerTrigger.parentElement).display==='none')){dismissPicker();return}
 const size=Math.max(50,Math.min(360,Math.max(below,above)))
 pickerPanel.style.setProperty('--picker-height',size+'px')
 if(anchored)return
 const w=pickerPanel.offsetWidth,h=Math.min(size,pickerPanel.scrollHeight+2)
 const left=pickerPanel===reportPicker?rect.left+(rect.width-w)/2:pickerPanel.hasAttribute('data-end')?rect.right-w:rect.left
 const top=below<h&&above>below?rect.top-h-6:rect.bottom+6
 pickerPanel.style.setProperty('--picker-left',Math.max(8,Math.min(left,width-w-8))+'px')
 pickerPanel.style.setProperty('--picker-top',Math.max(8,top)+'px')
}
function clearPicker(){
 pickerTrigger?.setAttribute('aria-expanded','false')
 pickerTrigger=pickerPanel=null
}
function dismissPicker(restore=false){
 const button=pickerTrigger
 if(!button)return
 if(nativePicker){
  if(pickerPanel.matches(':popover-open'))pickerPanel.hidePopover()
 }else pickerPanel.hidden=true
 clearPicker()
 if(restore)button.focus({preventScroll:true})
}
for(const panel of [siteMenu,navMenu,reportPicker,exportMenu]){
 if(nativePicker)panel.setAttribute('popover','auto')
 panel.addEventListener('beforetoggle',event=>{
  if(event.newState!=='closed'||pickerPanel!==panel)return
  if(anchored){
   // Keep the resolved insets through the fade, even when rendering replaces the button.
   const {left,top}=getComputedStyle(panel)
   panel.style.setProperty('--picker-left',left)
   panel.style.setProperty('--picker-top',top)
  }
  clearPicker()
 })
}
function fillExport(){
 const filtered=isReport()&&Object.keys(S.filters).length
 exportMenu.innerHTML=`<div class="export-scope" role="presentation">
  <b>${screens[S.screen]} · ${esc(sites[S.site])}</b>
  <small>${range(S.from,S.to)} · ${esc(account.zone)} · ${S.gap?'Partial coverage':account.synthetic?'Synthetic data':'Complete'}</small>
  ${filtered?'<small>Visit filters apply. Origin totals stay site-wide.</small>':''}
 </div><hr role="separator">
 ${downloadLink('csv')}${downloadLink('json')}`
}
function fillSites(){
 siteMenu.innerHTML=sites.map((s,i)=>btn('site:'+i,
  `<span class="markslot">${mark(i)}</span><span class="cut flex">${esc(s)}</span>${i===S.site?`<span class="selected">${icon('check',15)}</span>`:''}`,
  '',`role="menuitemradio" aria-checked="${i===S.site}" tabindex="-1"`)).join('')+
  (owner&&!account.synthetic?`<hr role="separator">${btn('add',icon('plus',18)+'Add website','dialogadd','role="menuitem" tabindex="-1"')}`:'')
}
const overviewLinks=[
 ['acquisition','Acquisition','sources'],['origin','Origin traffic','bots'],
 ['audience','Audience','audience'],['conversion','Conversion path','funnel']
]
function fillNav(action){
 const overview=action==='nav:overview'
 const [title,items]=overview?['Overview',['overview']]:groups[Number(action.split(':')[1])]
 navMenu.setAttribute('aria-label',title)
 navMenu.innerHTML=items.map(navLink).join('')
 if(overview&&!isEmpty()&&D?.stats.views){
   const links=overviewLinks.filter(([id])=>id!=='conversion'||D.measurement.audience!=='logs')
   navMenu.insertAdjacentHTML('beforeend','<hr role="separator">'+links.map(([id,label,symbol])=>btn('jump:'+id,icon(symbol,17)+label,'choice')).join(''))
 }
 for(const b of all('button',navMenu)){
  b.setAttribute('role','menuitem')
  b.tabIndex=-1
 }
}
function showReportPicker(title,inside,kind){
 reportPicker.dataset.kind=kind
 reportPicker.innerHTML=`<div class="between dialoghead"><h2 id="picker-title">${title}</h2>${ib('close','close','Close','plain')}</div><div class="pad stack">${inside}</div>`
}
function togglePicker(button,focusItem){
 const wasOpen=pickerTrigger===button
 dismissPicker()
 if(wasOpen)return
 if(modal.open)modal.close()
 pickerTrigger=button
 const action=button.dataset.act
 pickerPanel=document.getElementById(button.getAttribute('popovertarget'))
 button.setAttribute('aria-expanded','true')
 pickerPanel.toggleAttribute('data-end',action==='export'||(action==='sites'&&!button.classList.contains('switcher')))
 if(action==='sites')fillSites()
 else if(action==='export')fillExport()
 else if(action==='filter')editFilter()
 else if(action==='dates')editDates()
 else fillNav(action)
 pickerPanel.hidden=false
 // In the fallback, measure the settled trigger if opened during a navigation transition.
 if(!anchored)for(const a of button.closest('#body,.title')?.getAnimations?.()||[])if(moving.has(a))a.finish()
 if(nativePicker)pickerPanel.showPopover({source:button})
 else enter(pickerPanel,-4,140)
 positionPicker()
 if(!pickerTrigger)return
 pickerPanel.scrollTop=0
 if(pickerPanel===reportPicker){
  const field=$('[autofocus],[aria-pressed=true]',reportPicker)||$('.choice',reportPicker)
  field?.focus({preventScroll:true})
 }else if(focusItem)all('button,a',pickerPanel).at(focusItem==='last'?-1:0).focus({preventScroll:true})
 else button.focus({preventScroll:true})
}
function leavePicker(event){
 if(pickerTrigger&&!pickerPanel.contains(event.target)&&!pickerTrigger.contains(event.target))dismissPicker()
}
document.addEventListener('pointerdown',leavePicker)
document.addEventListener('focusin',leavePicker)
document.addEventListener('keydown',event=>{
 const trigger=event.target.closest?.('button[popovertarget]')
 const down=event.key==='ArrowDown',up=event.key==='ArrowUp'
 if(!pickerTrigger){
  if(trigger&&(down||up)){event.preventDefault();togglePicker(trigger,up?'last':'first')}
  return
 }
 if(event.key==='Escape'){event.preventDefault();dismissPicker(true);return}
 if(pickerPanel===reportPicker)return
 if(event.key==='Tab'){dismissPicker(true);return}
 if(event.key===' '&&event.target.matches('#export-menu a')){event.preventDefault();event.target.click();return}
 if(!up&&!down&&!['Home','End'].includes(event.key))return
 event.preventDefault()
 const items=all('button,a',pickerPanel),index=items.indexOf(document.activeElement)
 const next=event.key==='Home'?0:event.key==='End'?items.length-1:
  index<0?(up?items.length-1:0):(index+(down?1:-1)+items.length)%items.length
 items[next].focus({preventScroll:true})
 // Keep focus inside the list without scrolling the page away from the trigger.
 const item=measure(items[next]),panel=measure(pickerPanel)
 if(item.top<panel.top)pickerPanel.scrollTop+=item.top-panel.top
 else if(item.bottom>panel.bottom)pickerPanel.scrollTop+=item.bottom-panel.bottom
})
window.addEventListener('resize',positionPicker)
window.addEventListener('scroll',positionPicker,{passive:true})
report.addEventListener('change',async event=>{
 if(event.target.id==='definition'){
  S.definition=event.target.value
  await refresh('definition')
  $('#definition')?.focus({preventScroll:true})
 }
 if(event.target.id==='deployment'){
  S.deployment=event.target.value
  await refresh('deployment')
  $('#deployment')?.focus({preventScroll:true})
 }
})
modal.addEventListener('submit',submitForm)
reportPicker.addEventListener('submit',submitForm)
document.addEventListener('click',async e=>{
 if(e.target.closest('#export-menu a[download]')){
  setTimeout(()=>{if(pickerPanel===exportMenu)dismissPicker(true)},0)
  return
 }
 const button=e.target.closest('button[data-act]')
 if(!button)return
 const action=button.dataset.act
 if(button.hasAttribute('popovertarget')){
  e.preventDefault()
  togglePicker(button,e.detail===0?'first':null)
  return
 }
 if(pickerTrigger){
  const inside=pickerPanel.contains(button)
  dismissPicker(inside)
  if(inside&&action==='close')return
 }
 if(pop(action))return
 if(action==='close'){closeBox();return}
 if(modal.open)modal.close()
 const [k,v,extra]=action.split(':')
if(k==='retry'){await start();return}
 if(k==='logout'){
  try{await api('api/logout',{});login(false,account?.synthetic);location.reload()}catch(e){notify(e.message)}
  return
 }
 if(!active)return
 let focus=action,navigate=false
 switch(k){
  case 'day':inspectDay(+v);return
  case 'jump':{
   if(S.screen!=='overview'){S.screen='overview';await refresh('',true)}
   const section=$(`[data-section="${v}"]`,report)
   if(section){
    $('h2 button',section)?.focus({preventScroll:true})
    section.scrollIntoView?.({block:'start',behavior:canMove()?'smooth':'instant'})
   }
   return
  }
  case 'go':S.screen=v;navigate=true;break
  case 'reloadDownloads':break
  case 'site':S.site=Number(v);S.metric=0;S.definition='';if(!['monitor','downloads'].includes(S.screen))S.screen='overview';S.filters={};S.deployment='';navigate=true;break
  case 'diagnostics':break
  case 'audienceSource':S.audience=v;S.filters={};S.definition='';S.metric=0;break
  case 'refreshChecks':break
  case 'metric':S.metric=Number(v);focus='metrics';break
  case 'by':case 'geo':detail[k]=v;updateRank(button,k,v,action);return
  case 'mix':detail.mix=v;selectTraffic(v);return
  case 'inbox':inboxFilter=v;break
  case 'sort':sorts[v]={field:extra,asc:(sorts[v]?.field||'visits')===extra?!sorts[v]?.asc:false};updateRank(button,k,v,action);return
  case 'compare':S.compare=!S.compare;if(!D.previous)notify('Complete periods are required for comparison');render(focus);return
  case 'chart':S.chart=v;break
  case 'theme':changeTheme(button);return
  case 'range':S.to=today-(+v===1?0:1);S.from=S.to+1-Number(v);S.deployment='';focus='dates';break
  case 'pick':S.filters[v]=action.split(':').slice(2).join(':');S.screen='overview';navigate=true;break
  case 'remove':delete S.filters[v];focus='filter';break
  case 'clear':S.filters={};focus='filter';break
  case 'deployDays':S.window=Number(v);break
  case 'pause':S.paused=!S.paused;render(action);return
  case 'ack':{
   const a=incidents.find(a=>a.id===+v)
   if(!a)return
   try{await api(pageAPI+'ack',{site:a.site,id:a.id,reopen:!!a.ack})}catch(e){notify(e.message);return}
   break
  }
  case 'connected':{
   const monitor=connectionWatch?.monitorOnly
   stopWatching()
   try{await reloadSites()}catch(e){notify(e.message);return}
   S.site=+v;S.filters={};S.deployment='';S.definition=''
   S.screen=monitor?'monitor':'overview'
   if(!monitor)S.from=S.to=ordinal(account.today)
   navigate=true
   break
  }
  default:return
 }
 if((k==='metric'||k==='chart')&&$('.chartgrid')){updatePlot(action,focus);return}
 if(k==='ack'&&inboxFilter!=='all')focus='inbox:'+inboxFilter
 await refresh(focus,navigate,action)

})
document.addEventListener('keydown',e=>{
 if(active&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();findMenu();return}
 if(!modal.open)return
 if($('#query',modal)){
  const controls=[$('#query'),...modal.querySelectorAll('#results button')],i=controls.indexOf(document.activeElement)
  if(e.key==='Enter'&&i===0){e.preventDefault();controls[1]?.click()}
  if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();controls[(i+(e.key==='ArrowDown'?1:-1)+controls.length)%controls.length].focus()}
 }
})
let polling=false
setInterval(async()=>{
 if(!active||polling||document.hidden||isEmpty()||modal.open||pickerTrigger||!['live','overview'].includes(S.screen)||S.screen==='live'&&S.paused)return
 const revision=pending
 polling=true
 try{
  const data=await api(liveEndpoint())
  if(revision!==pending||!active)return
  L=data
  if(S.screen==='live'&&!S.paused)updateLive()
  const button=$('.title .live')
  if(button)button.innerHTML=liveStatus()
 }catch{
  if(active&&revision===pending){
   const b=$('.title .live');if(b)b.textContent='Live unavailable'
   if(S.screen==='live')$('#body').innerHTML=blank('Live data unavailable','Check the connection. Retrying in five seconds.')
  }
 }finally{polling=false}
},5000)
function liveStatus(){
 return L?.estimated==null?'Live traffic':`<i class="dot"></i>${fmt(L.estimated)} active · est.`
}
let resizeFrame
window.addEventListener('resize',()=>{
 cancelAnimationFrame(resizeFrame)
 resizeFrame=requestAnimationFrame(drawChart)
})

start()
