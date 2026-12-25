import {dayString,requireThat,mac,span} from './core.mjs'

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
export function importCost(s,id,{report,project,confirm},now){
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
  s.db.prepare('INSERT INTO costs VALUES(?,?,?,?,?,?,?)').run(id,from,to,row.unit,String(amount),key,'Operator-approved CostWire net allocation. May include estimates.')
}
export function costsFor(s,sites,from,to,visitors){
  const unavailable=reason=>({amount:null,perVisitorDay:null,reason})
  if(!visitors)return unavailable('Requires a positive visitor-day estimate with complete coverage and no visit filters.')
  const rows=sites.map(site=>s.db.prepare('SELECT * FROM costs WHERE site=? AND start=? AND end=?').get(site.id,from,to))
  if(!rows.length||rows.some(x=>!x))return unavailable('No matching allocation for every website and date.')
  if(new Set(rows.map(r=>r.currency)).size!==1)return unavailable('Currencies do not match.')
  const sum=rows.reduce((a,r)=>a+BigInt(r.nanos),0n)
  const d=BigInt(visitors)
  return {currency:rows[0].currency,amount:decimal(sum),perVisitorDay:decimal((sum+(sum<0n?-1n:1n)*(d/2n))/d),visitors,quality:rows[0].quality}
}
