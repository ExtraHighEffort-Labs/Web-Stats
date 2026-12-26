import {transaction} from './store.mjs'
import {key} from './insights.mjs'
import {dayString,requireThat,mac,span,shift,Problem} from './core.mjs'

// CostWire exports decimal strings. Never round-trip monetary amounts through Number.
const SCALE=1000000000n
function nanos(v){
  requireThat(typeof v==='string'&&/^-?\d{1,18}(\.\d{1,9})?$/.test(v),'Expected exact decimal text')
  const [a,b='']=v.replace('-','').split('.')
  return (v.startsWith('-')?-1n:1n)*(BigInt(a)*SCALE+BigInt(b.padEnd(9,'0')))
}
function decimal(n){
  const v=n<0n?-n:n
  return (n<0n?'-':'')+String(v/SCALE)+'.'+String(v%SCALE).padStart(9,'0')
}
const automatic='Daily CostWire net allocation. May include estimates.'
export function importCost(s,id,{report,project,confirm},now,quality='Operator-approved CostWire net allocation. May include estimates.'){
  s.site(id)
  requireThat(confirm===true&&report?.report==='projects'&&typeof project==='string'&&project.length<=100&&project.length>0,'Confirm a single complete project allocation.')
  const {from,to,running,through}=report.period||{}
  dayString(from);dayString(to)
  requireThat(span(from,to)>0&&span(from,to)<=90&&to<s.cal.day(now)&&(!through||through===to)&&
    running===false&&report.options?.basis==='net'&&!report.truncated&&!report.partial&&
    Array.isArray(report.notes)&&report.notes.every(x=>x?.tone==='info')&&
    typeof report.code==='string'&&report.code.trim()&&Array.isArray(report.tables)&&
    report.tables.every(t=>t&&Array.isArray(t.rows)&&!t.truncated&&(t.count===undefined||t.count===t.rows.length)),
    'Use a closed net report without warnings or truncation, up to 90 days.')
  const tables=report.tables.filter(t=>t.id==='projects')
  requireThat(tables.length===1,'Select one project table.')
  const rows=tables[0].rows.filter(r=>r?.project===project)
  requireThat(rows.length===1&&typeof rows[0].unit==='string'&&/^[A-Z]{3}$/.test(rows[0].unit),'Select one project with one currency.')
  const row=rows[0],amount=nanos(row.net)
  const key=mac(s.secret,'cost:'+project)
  const conflict=s.db.prepare('SELECT 1 FROM costs WHERE (site=? OR project=?) AND start<=? AND end>=?').get(id,key,to,from)
  requireThat(!conflict,'This project or website already has an overlapping allocation.',409)
  s.db.prepare('INSERT INTO costs VALUES(?,?,?,?,?,?,?)').run(id,from,to,row.unit,String(amount),key,quality)
}
// A reissued or withdrawn report can only replace an automatic allocation.
// Each alias must be unique across the whole mapping, including dormant sites.
export function syncCosts(s,mapping,day,report,now){
  const aliases=Object.values(mapping).flat()
  requireThat(aliases.length&&aliases.every(x=>typeof x==='string'&&x===x.trim().toLowerCase()&&x.length>0)&&
    new Set(aliases).size===aliases.length,'Ambiguous project mapping')
  requireThat(dayString(day)<s.cal.day(now)&&report?.period?.from===day&&report.period.to===day,'Expected a closed daily report')
  const rows=report.tables?.find(t=>t.id==='projects')?.rows||[]
  return transaction(s.db,()=>Object.entries(mapping).map(([site,names])=>{
    const id=s.site(Number(site)).id
    s.db.prepare('DELETE FROM costs WHERE site=? AND start=? AND end=? AND quality=?').run(id,day,day,automatic)
    const matches=rows.filter(row=>typeof row?.project==='string'&&names.includes(row.project.trim().toLowerCase()))
    let state=matches.length?'Multiple matches':'No matching charge'
    if(matches.length===1){
      try{
        importCost(s,id,{report,project:matches[0].project,confirm:true},now,automatic)
        state='Imported'
      }catch(e){
        if(!(e instanceof Problem))throw e
        state=e.status===409?'Existing allocation':'Incomplete report'
      }
    }
    s.set(key(id,'cost'),JSON.stringify({day,at:now,state}))
    return {id,state}
  }))
}
export function costsFor(s,sites,from,to,visitors,conversions=null){
  const unavailable=reason=>({amount:null,perVisitorDay:null,perConversion:null,reason})
  if(!visitors)return unavailable('Requires a positive visitor-day estimate with complete coverage and no visit filters.')
  const query=s.db.prepare('SELECT * FROM costs WHERE site=? AND start>=? AND end<=? ORDER BY start')
  const rows=[]
  for(const site of sites){
    let cursor=from
    for(const row of query.all(site.id,from,to)){
      if(row.start!==cursor)return unavailable('An allocation is missing or overlaps another period.')
      rows.push(row)
      cursor=shift(row.end,1)
    }
    if(cursor!==shift(to,1))return unavailable('No matching allocation for every website and date.')
  }
  if(!rows.length||new Set(rows.map(r=>r.currency)).size!==1)return unavailable('Currencies do not match.')
  const sum=rows.reduce((a,r)=>a+BigInt(r.nanos),0n)
  function ratio(count){
    if(!count)return null
    const d=BigInt(count)
    return decimal((sum+(sum<0n?-1n:1n)*(d/2n))/d)
  }
  return {currency:rows[0].currency,amount:decimal(sum),perVisitorDay:ratio(visitors),visitors,
    perConversion:ratio(conversions),conversions,quality:[...new Set(rows.map(r=>r.quality))].join(' ')}
}
