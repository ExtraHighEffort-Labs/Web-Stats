'use strict'
// The offline preview and the authenticated screen share the same renderer and aggregate inputs.
function showDownloads(root,data){
 const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const number=n=>n==null?'—':n.toLocaleString('en-US',{maximumFractionDigits:1})
 const size=n=>n==null?'—':n>=1e9?number(n/1e9)+' GB':n>=1e6?number(n/1e6)+' MB':number(n/1000)+' KB'
 const pct=(n,d)=>d?number(100*n/d)+'%':'—'
 const stamp=d=>new Date(d).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'})
 const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
 const labels={product:'Product',purpose:'Download type',channel:'Organic / paid',source:'Source',campaign:'Campaign',medium:'Medium',version:'Version',os:'Target OS',country:'Country',landing:'First page'}
 const names={completed:'Completed downloads',uniques:'Est. unique downloads',bytes:'Bandwidth',rate:'Completion rate',failed:'Failed requests',retries:'Retries',resumed:'Resumes',ranges:'Range requests',duplicates:'Repeat responses',interrupted:'Interrupted',redirects:'GitHub redirects',starts:'Download starts',requests:'File requests',views:'Page views',demos:'Demo interactions',copies:'Setup copies',clicks:'Download clicks',visitors:'Est. visits',clicked:'Visits with clicks',converted:'Converted visits'}
 if(!data?.available){
  root.innerHTML='<section class="box pad flow"><h2>'+(data?.multiple?'Choose one website':'Connect release downloads')+'</h2><p>'+
   (data?.multiple?'Choose a website in the top bar. Each delivery service has its own campaigns, releases and CostWire allocation.':
    'Start the optional delivery service with a product profile for this website. Use the distribution guide to check your first file and stage a tracking script. No download data has been received.')+'</p></section>'
  return
 }
 const {profile,dates,rows,days,estimates,cache}=data
 const label=(key,v)=>['product','landing'].includes(key)?(v==='landing'?'Home / collection':profile.products.find(p=>p.id===v)?.name||v):v
 const from=dates.from,to=dates.to,offset=dates.n
 const totals=input=>{
  const output={}
  for(const k of Object.keys(names))output[k]=0
  for(const r of input)for(const k of Object.keys(names))output[k]+=r[k]||0
  output.rate=output.starts?100*output.completed/output.starts:null
  return output
 }
 const fmt=(k,v)=>v==null?'—':k==='bytes'?size(v):k==='rate'?number(v)+'%':number(v)
 const group=(input,by)=>{
  const map=new Map()
  for(const row of input){
   if(!map.has(row[by]))map.set(row[by],[])
   map.get(row[by]).push(row)
  }
  return new Map([...map].map(([k,v])=>[k,totals(v)]))
 }
 const table=(caption,headers,items)=>`<div class="dl-scroll" role="region" aria-label="${esc(caption)}" tabindex="0"><table>
  <caption class="sr">${esc(caption)}</caption><thead><tr>${headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')}</tr></thead>
  <tbody>${items.map(row=>`<tr><th scope="row">${row[0]}</th>${row.slice(1).map(v=>'<td>'+v+'</td>').join('')}</tr>`).join('')}</tbody></table></div>`
 const options=(entries,selected)=>entries.map(([v,l])=>`<option value="${esc(v)}"${v===selected?' selected':''}>${esc(l)}</option>`).join('')
 const select=(k,title,choices,v)=>`<label class="dl-select" for="dl-${k}">${esc(title)}<select name="${k}" id="dl-${k}">${options(choices,v)}</select></label>`
 const button=(action,text,attrs='')=>`<button type="button" data-dl="${esc(action)}" ${attrs}>${text}</button>`
 const action=(k,v,title)=>button(k+':'+v,title,`aria-pressed="${state[k]===v}"`)
 const state={metric:'completed',interval:'day',by:'product',filters:{},zoom:null,table:false,compare:true,exclude:false}
 const pointText=(a,b)=>a===b?stamp(a):stamp(a)+' – '+stamp(b)
 const duration={day:'Daily',week:'Weekly',month:'Monthly'}
 const productOptions=profile.products.map(p=>[p.id,p.name])
 const metrics=Object.entries(names).filter(([k])=>estimates||!['uniques','visitors','clicked','converted'].includes(k))
 const pills=()=>Object.entries(state.filters).map(([k,v])=>button('clear:'+k,esc(labels[k]+' · '+label(k,v))+' ×','class="btn"')).join('')
 const metric=(k,n,detail)=>button('metric:'+k,`<span>${names[k]}</span><b>${fmt(k,n)}</b><small>${detail}</small>`,`class="dl-kpi" aria-pressed="${state.metric===k}"`)
 const pack=(title,content,extra='')=>`<section class="box dl-card"><div class="dl-head"><h2>${title}</h2>${extra}</div>${content}</section>`
 const chips=(list,m)=>`<div class="dl-chips">${list.map(k=>button('metric:'+k,`${names[k]} <b>${fmt(k,m[k])}</b>`,`aria-pressed="${state.metric===k}"`)).join('')}</div>`
 const activeFilters=()=>Object.keys(state.filters).length||state.zoom||state.exclude
 const automated=r=>['Suspected bot','CI/CD','Agent-assisted','Internal test'].includes(r.purpose)
 const match=(r,skip)=>(!state.exclude||!automated(r))&&Object.entries(state.filters).every(([k,v])=>k===skip||r[k]===v)
 const isWeb=()=>!['version','os'].some(k=>state.filters[k])
 const hasDay=d=>days.includes(d)&&d<dates.today
 function chart(input,prev,current,prior,datesInView,compare){
  const points=[]
  for(const d of datesInView){
   const last=points.at(-1)
   if(!last||state.interval==='day'||state.interval==='week'&&new Date(d).getUTCDay()===1||
    state.interval==='month'&&d.slice(0,7)!==last.a.slice(0,7))points.push({a:d,b:d})
   else last.b=d
  }
  const k=state.metric
  const values=points.map(({a,b})=>{
   const period=(arr,n)=>totals(arr.filter(r=>r.day>=shift(a,n)&&r.day<=shift(b,n)))[k]
   return {a,b,value:period(input,0),previous:compare?period(prev,-offset):null}
  })
  const max=Math.max(1,...values.flatMap(v=>[v.value||0,v.previous||0]))
  const previous=compare?fmt(k,prior[k]):'Unavailable'
  const compareText=!compare?'Incomplete comparison':!prior[k]||current[k]==null?'Previous '+previous:
   k==='rate'?number(current[k]-prior[k])+' pp':(current[k]>prior[k]?'+':'')+number(100*(current[k]/prior[k]-1))+'%'
  const detail=v=>pointText(v.a,v.b)+'  ·  '+fmt(k,v.value)+(compare?'  /  '+fmt(k,v.previous)+' previous':'')
  const plot=`<div class="dl-window" style="--count:${points.length}"><div class="dl-plot">${values.map((v,i)=>button('point:'+i,
   `${compare?'<i class="dl-before" style="height:'+100*(v.previous||0)/max+'%"></i>':''}<i class="dl-now" style="height:${100*(v.value||0)/max}%"></i>`,
   `aria-label="${esc(detail(v))}, inspect period" data-detail="${esc(detail(v))}"`)).join('')}</div>
   <div class="dl-axis"><span>${stamp(points[0].a)}</span><span>${stamp(points.at(-1).b)}</span></div></div>
   <div class="dl-legend"><span><i></i>Selected${compare?' <i></i>Previous':''}</span><output id="dl-inspect">${esc(detail(values.at(-1)))}</output></div>`
  const tabular=table('Trend by period',['Period',names[k],'Previous'],values.map((v,i)=>[button('point:'+i,pointText(v.a,v.b)),fmt(k,v.value),fmt(k,v.previous)]))
  root.dlPoints=points
  return `<section class="panel dl-trend"><div class="dl-head">
   <div><h2>${names[k]}</h2><div class="dl-highlight"><strong>${fmt(k,current[k])}</strong>${state.compare?'<span>'+compareText+'</span>':''}</div></div>
   <div class="dl-interval">${Object.entries(duration).map(([v,l])=>action('interval',v,l)).join('')}${button('table',state.table?'Chart':'Table')}</div>
   </div>${state.table?tabular:plot}</section>`
 }
 function breakdown(current,prior,compare){
  const k=state.by,now=group(current,k),before=group(prior,k),empty=totals([])
  const values=[...new Set([...now.keys(),...(compare?before.keys():[])])].map(v=>({v,a:now.get(v)||empty,b:before.get(v)||empty}))
   .sort((x,y)=>y.a.completed-x.a.completed||y.a.views-x.a.views)
  const max=Math.max(1,...values.map(x=>x.a.completed))
  const web=!['version','os'].includes(k)&&isWeb()
  const title=labels[k]
  const rows=values.filter(x=>web||x.a.requests||x.a.redirects||x.b.requests).map(({v,a,b})=>{
   const first=button('filter:'+k+':'+v,`<span>${esc(label(k,v))}</span><i style="width:${a.completed*100/max}%"></i>`,'class="dl-drill"')
   return [first,number(a.completed),...(compare?[number(b.completed)]:[]),...(estimates?[number(a.uniques)]:[]),
    pct(a.completed,a.starts),number(a.failed),size(a.bytes),...(web?[number(a.views),number(a.demos),number(a.copies),number(a.clicks),...(estimates?[pct(a.converted,a.visitors)]:[])]:[])]
  })
  const heads=[title,'Completed',...(compare?['Previous']:[]),...(estimates?['Est. unique']:[]),'Completion','Failed','Traffic',
    ...(web?['Views','Demos','Copies','Clicks',...(estimates?['Conversion']:[])]:[])]
  return pack('Breakdown',rows.length?table(title+' breakdown',heads,rows):'<p>No matching observations in this period.</p>',
   select('by','Group by',Object.entries(labels),k))
 }
 function funnel(m){
  const available=estimates&&isWeb()
  const stops=available?['visitors','clicked','converted']:['views','clicks']
  const body=stops.map(k=>button('metric:'+k,`<span>${names[k]}</span><b>${number(m[k])}</b><i><em style="width:${Math.min(100,100*m[k]/Math.max(1,m[stops[0]]))}%"></em></i>`,'class="dl-step"')).join('')
  return pack(available?'Visit to download':'Website actions',`${isWeb()?body:'<p>Clear file filters for website actions.</p>'}
   <p>${available?'Ordered per product within 30 minutes. Demo use and copying are optional.':'Visit matching needs estimates enabled and a website dimension.'}</p>
   ${isWeb()?chips(['demos','copies','clicks'],m):''}`,available?`<strong>${pct(m.converted,m.visitors)}</strong>`:'')
 }
 function release(){
  const list=data.github.filter(a=>['product','version','os'].every(k=>!state.filters[k]||a[k]===state.filters[k]))
  const lines=list.map(a=>[button('filter:product:'+a.product,esc(label('product',a.product))),esc(a.name),number(a.count),number(a.change),esc(a.verification),esc(a.day)])
  return pack('GitHub Releases',`<p>Separate cumulative counters for approved files. Includes automation and cache fetches. Never added to measured downloads. Only product, OS and version filters apply here.</p>
   ${lines.length?table('Release assets',['Product','Asset','GitHub total','Period change','Verification','Sample'],lines):'<p>No approved asset snapshots in these dates.</p>'}`)
 }
 function operations(m){
  const c=data.cost
  const price=!activeFilters()&&c.amount!=null?esc(c.currency)+' '+esc(c.perDownload.replace(/(\.\d\d\d*?)0+$/, '$1')):'—'
  const note=activeFilters()?'Remove filters for the full CostWire allocation.':c.amount==null?esc(c.reason):esc(c.currency+' '+c.amount+' allocated to this site. '+c.quality)
  return pack('Delivery health',`<div class="dl-pairs"><span>Est. cost per download</span><b>${price}</b></div><p>${note}</p>
   <div class="dl-pairs"><span>Site cache</span><b>${size(cache.used)} / ${size(cache.limit)}</b><span>Site this month</span><b>${size(cache.month)} / ${size(profile.monthlyBytes)}</b></div>
   ${chips(['retries','resumed','duplicates','interrupted','ranges','redirects'],m)}
   <p>${cache.at?'Last release check '+esc(new Date(cache.at).toISOString().slice(0,16).replace('T',' '))+' UTC.':'Waiting for release discovery.'} ${cache.errors?.length?esc(cache.errors.join(', '))+' unavailable.':''}</p>`)
 }
 function reports(){
  return pack('Weekly reports & alerts',`<p>Site-wide summaries for completed Monday–Sunday weeks. Coverage counts fully sampled delivery days.</p>
   ${data.alerts.length?data.alerts.map(a=>'<p><b>'+esc(a.kind)+'</b> · '+esc(a.detail)+'</p>').join(''):'<p>No open delivery alerts.</p>'}
   <details><summary>${data.weeks.length} weekly reports</summary>
    ${data.weeks.length?table('Delivery reports',['Week ending','Coverage','Completed','Completion','Failed','Traffic','Conversion'],data.weeks.map(w=>[
     w.end,w.days+'/7',number(w.completed),pct(w.completed,w.starts),number(w.failed),size(w.bytes),pct(w.converted,w.visitors)])):'<p>Waiting for a closed week.</p>'}
   </details>`)
 }
 function generator(){
  return `<details class="box dl-card" id="dl-campaign"><summary>Campaign URL generator</summary>
   <p>Use approved campaign names only. Change the list in website settings and rebuild the Pages script.</p>
   ${data.campaigns.length?`<form id="dl-builder" aria-label="Campaign URL" method="get" action="">
    ${select('target','Destination',[['','Home'],...productOptions],state.filters.product)}
    ${select('source','Source',Object.keys(profile.sources).map(s=>[s,s]),'reddit')}
    ${select('medium','Medium',['organic','paid','cpc','social','email','referral'].map(s=>[s,s]),'organic')}
    ${select('campaign','Campaign',data.campaigns.map(s=>[s,s]))}
    <label for="dl-url">Campaign link<input id="dl-url" name="link" readonly></label>
    <button class="primary" type="submit">Copy link</button><output role="status"></output>
   </form>`:'<p>Add an approved campaign under Settings → Configure to create a link.</p>'}</details>`
 }
 function render(focus){
  const datesInView=dates.days.filter(d=>!state.zoom||d>=state.zoom.a&&d<=state.zoom.b)
  const a=datesInView[0],b=datesInView.at(-1),subset=rows.filter(r=>match(r))
  const input=subset.filter(r=>r.day>=a&&r.day<=b)
  const prev=subset.filter(r=>r.day>=shift(a,-offset)&&r.day<=shift(b,-offset))
  const m=totals(input),prior=totals(prev)
  const compare=state.compare&&datesInView.every(d=>hasDay(d)&&hasDay(shift(d,-offset)))
  const issue=datesInView.some(d=>!hasDay(d))
  const period=pointText(a,b)
  const filters=`<div class="dl-head"><div class="dl-tools">
   ${select('product','Product',[['','All products'],...productOptions],state.filters.product)}
   ${select('metric','Trend',metrics,state.metric)}
   ${button('compare','Compare','class="btn" aria-pressed="'+state.compare+'"')}
   ${button('exclude',state.exclude?'Automation & tests hidden':'Hide automation & tests','class="btn" aria-pressed="'+state.exclude+'"')}
   ${button('campaign','Campaign link','class="btn"')}
   </div><small>${esc(profile.host)} · ${period}${data.synthetic?' · Synthetic':''}</small></div>
   ${activeFilters()?`<div class="dl-tools">${pills()}${state.zoom?button('unzoom',period+' ×','class="btn"'):''}${button('reset','Clear all')}</div>`:''}`
  const unknown=input.filter(r=>r.purpose==='Unknown').reduce((v,r)=>v+r.completed,0)
  const auto=input.filter(automated).reduce((v,r)=>v+r.completed,0)
  root.innerHTML=`${filters}
   ${issue?'<p class="dl-notice">Partial coverage or current day. Missing observations can understate totals.</p>':''}
   ${chart(input,prev,m,prior,datesInView,compare)}
   <div class="dl-grid">
    ${metric('completed',m.completed,number(m.starts)+' logical starts')}
    ${estimates?metric('uniques',m.uniques,'30-minute estimate'):metric('requests',m.requests,'No visit matching')}
    ${metric('rate',m.rate,number(m.failed)+' failed requests')}
    ${metric('bytes',m.bytes,'Includes repeats')}
   </div>
   <div class="dl-head dl-hint"><span>A completed transfer does not confirm installation.</span>
     ${button('by:purpose',number(auto)+' automation / test signals · '+number(unknown)+' unknown type ↗')}</div>
   <div class="dl-sources">${['Organic','Paid','Unknown'].map(channel=>{
    const visits=rows.filter(r=>r.day>=a&&r.day<=b&&match(r,'channel')&&r.channel===channel)
    const n=totals(visits).completed
    return button('filter:channel:'+channel,esc(channel==='Unknown'?'Unattributed channel':channel+' campaign')+' <b>'+number(n)+'</b>','aria-pressed="'+(state.filters.channel===channel)+'"')
   }).join('')}</div>
   ${breakdown(input,prev,compare)}
   <div class="dl-columns">${funnel(m)}${operations(m)}</div>
   ${generator()}${release()}${reports()}
   <details class="box dl-card"><summary>How to read these numbers</summary>
   <p>Each start is a file transfer within a short window. Completed means the server finished all bytes, including joined ranges. Repeat responses and clicks stay separate. Estimated uniques group files per product within 30 minutes. A shared connection may merge visitors and a restart may split one. Counts-only measurement can join retries with a file ticket only.</p>
   <p>Organic and paid are campaign labels. Neither proves human activity. Download type uses declared intent and automation signatures. Unknown stays unknown. Website counts are separate from file attributes. Visits count once per product, with the first landing page preserved.</p>
   <p>Previous uses the same number of days immediately before the selected range. Weekly and monthly periods follow the calendar and clip at the range edges. Inspect a period to narrow the report. Comparisons require complete sampling on both sides. A dash means unavailable.</p></details>`
  const form=root.querySelector('#dl-builder')
  const plot=root.querySelector('.dl-window')
  if(plot)plot.scrollLeft=plot.scrollWidth
  if(form){
   function build(){
    const f=form.elements,p=profile.products.find(x=>x.id===f.target.value)
    const url=new URL(p?.path||'/','https://'+profile.host)
    for(const k of ['source','medium','campaign'])url.searchParams.set('utm_'+k,f[k].value)
    f.link.value=url.href;form.querySelector('output').textContent=''
   }
   form.onchange=build;build()
   form.onsubmit=async e=>{
    e.preventDefault()
    try{await navigator.clipboard.writeText(form.elements.link.value);form.querySelector('output').textContent='Link copied'}
    catch{form.elements.link.select();form.querySelector('output').textContent='Link selected. Copy it manually.'}
   }
  }
  if(focus){
   const next=[...root.querySelectorAll('button[data-dl],select')].find(el=>el.dataset.dl===focus||el.id===focus)
   ;(next||root.querySelector('#dl-metric')).focus({preventScroll:true})
  }
 }
 root.onchange=e=>{
  const name=e.target.name
  if(e.target.closest('form'))return
  if(name==='product'){if(e.target.value)state.filters.product=e.target.value;else delete state.filters.product}
  else if(['metric','by'].includes(name))state[name]=e.target.value
  else return
  render(e.target.id)
 }
 root.onclick=e=>{
  const act=e.target.closest('[data-dl]')?.dataset.dl
  if(!act)return
  const [key,val,option]=act.split(':')
  if(key==='campaign'){
   const el=root.querySelector('#dl-campaign');el.open=true;el.querySelector('summary').focus();return
  }
  if(key==='filter'){
   if(state.filters[val]===option)delete state.filters[val]
   else state.filters[val]=option
   state.by=val==='product'?'version':'product'
  }
  else if(key==='clear')delete state.filters[val]
  else if(key==='point')state.zoom=root.dlPoints[+val]
  else if(key==='unzoom')state.zoom=null
  else if(key==='reset'){state.filters={};state.zoom=null;state.exclude=false}
  else if(['table','compare','exclude'].includes(key))state[key]=!state[key]
  else if(['metric','by','interval'].includes(key))state[key]=val
  render(act)
  if(['metric','point','filter'].includes(key))root.querySelector('.dl-trend').scrollIntoView({block:'nearest'})
 }
 root.onpointerover=root.onfocusin=e=>{
  const info=e.target.closest('[data-detail]')?.dataset.detail
  if(info)root.querySelector('#dl-inspect').textContent=info
 }
 render()
}
