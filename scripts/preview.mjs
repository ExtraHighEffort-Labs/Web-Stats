import {readFileSync,writeFileSync} from 'node:fs'
import {database} from '../src/store.mjs'
import {downloadsReport} from '../src/downloads.mjs'
import {downloadDemo} from '../src/download-demo.mjs'
import {shift,requireThat} from '../src/core.mjs'

const [destination,mode]=process.argv.slice(2)
requireThat(destination,'Provide a new HTML destination.')
const inline=mode==='--inline',s=database(':memory:',{demo:true})
const now=Date.now(),today=s.cal.day(now)
s.add({host:'extrahigheffort-labs.github.io',mode:'browser',privacy:'daily',campaigns:['winter','newsletter']},now)
downloadDemo(s,1,now)
s.db.prepare('INSERT INTO costs VALUES(?,?,?,?,?,?,?)').run(1,shift(today,-30),shift(today,-1),'USD','83000000000','sample','Synthetic CostWire allocation')
const data=downloadsReport(s,null,{},now)
s.close()
const read=name=>readFileSync(new URL('../web/'+name,import.meta.url),'utf8')
const css=read('style.css')
const common=css.slice(css.indexOf(':root{'),css.indexOf('.boxhead,'))
const style=inline?common+`
:root{--paper:var(--background);--bg:var(--card);--ink:var(--foreground);--dim:var(--muted-foreground);
 --line:var(--border);--soft:var(--secondary);--hot:var(--primary);--trace:var(--chart-1);--type:var(--font-sans);
 --panel:#363de4;--flare:#e0ff72}
.dl{font-family:var(--font-sans);font-size:14px}.dl input,.dl select,.dl .btn,.dl .primary{border:1px solid var(--border);border-radius:var(--radius);background:var(--card);color:var(--foreground);padding:7px 10px;min-width:0}
.dl .primary{background:var(--primary);color:var(--primary-foreground)}.dl .panel{background:var(--panel);color:white;padding:16px;border-radius:var(--radius)}
.dl .panel :focus-visible{outline-color:white}.dl .dl-card{border-radius:var(--radius)}.dl label{display:grid}
.dl :is(.dl-columns,.dl-card:not(#dl-campaign)):nth-last-child(-n+5),.dl>details:last-child{display:none}
.dl .dl-scroll{max-height:280px}.dl .dl-tools{font-size:12px}
`:css+`
body{background:var(--paper);margin:0 auto;padding:24px clamp(14px,4vw,56px) 48px;max-width:1260px}
header{display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:22px;border-bottom:1px solid var(--line);padding-bottom:18px}
header span{font-weight:600;font-size:16px;letter-spacing:-.04em}header em{font-style:normal;background:var(--fade);color:var(--hot);padding:6px 10px;border-radius:8px}
h1{margin-bottom:20px}
`
// Column encoding keeps the stand-alone artifact small without any external scripts or calls.
const fields=Object.keys(data.rows[0]),dictionary=[],codes=new Map()
const encoded=data.rows.map(row=>fields.map(k=>{
 const v=row[k]
 if(typeof v!=='string')return v
 if(!codes.has(v)){dictionary.push(v);codes.set(v,-dictionary.length)}
 return codes.get(v)
}))
delete data.rows
const json=v=>JSON.stringify(v).replaceAll('<','\\u003c')
const doc=`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Downloads · Web-Stats · Synthetic preview</title>
<style>${style}\n${read('downloads.css')}</style></head><body>
${inline?'':'<header><span>web/stats &nbsp; / &nbsp; ExtraHighEffort Labs</span><em>Offline preview · Synthetic data</em></header><h1>Downloads</h1>'}
<main class="dl" id="downloads" aria-label="Downloads preview"></main><script>
${read('downloads.js')}
const data=${json(data)},keys=${json(fields)},dictionary=${json(dictionary)}
data.rows=${json(encoded)}.map(row=>Object.fromEntries(row.map((v,i)=>[keys[i],v<0?dictionary[-v-1]:v])))
showDownloads(document.getElementById('downloads'),data)
</script></body></html>`
writeFileSync(destination,doc,{flag:'wx'})
console.log('Created offline preview with '+encoded.length+' synthetic daily cells.')
