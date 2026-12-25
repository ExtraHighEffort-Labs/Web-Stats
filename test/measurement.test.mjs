import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,appendFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {database,cleanup} from '../src/store.mjs'
import {logFact,eventFact,importLog,classify,vendorRanges} from '../src/collect.mjs'
import {report,live,csv} from '../src/reports.mjs'
import {sealDay} from '../src/monitor.mjs'
import {calendar,DAY} from '../src/core.mjs'
import {importCost} from '../src/costs.mjs'
const now=Date.UTC(2026,10,30), at=now-DAY,ua='Mozilla/5.0 Chrome/132.0.0 Safari/537.36'
const ip='192.0.2.8'
const query={site:1,from:'2026-11-29',to:'2026-11-29'}
function fixture(t,options={}){
 const root=mkdtempSync(join(tmpdir(),'metrics-'))
 const s=database(join(root,'data.sqlite'))
 t.after(()=>{s.close();rmSync(root,{recursive:true,force:true})})
 const a=s.add({host:'one.example',mode:'both',privacy:'daily',routes:['/','/about','/billing/:id'],...options},now-10*DAY)
 return {s,a,root}
}
function line(d,path,agent=ua,status=200){
 return ip+' - - ['+d+'/Nov/2026:12:00:00 +0000] "GET '+path+' HTTP/2.0" '+status+' 304 "https://google.com/?token=notretained" "'+agent+'" rt=0.123 cc=DE\n'
}
function emit(s,a,when,data={},other={}){
 const f=eventFact(s,a,{kind:'view',id:'demo-event-'+when,path:'/about',...data},{ip,ua,...other},when)
 s.write(f);return f
}
test('audit reproduction: a crawler asset cannot create a visitor or a browser view',async t=>{
 const {s,root}=fixture(t)
 const path=join(root,'site.log')
 const base=[22,23,25,26,27,28].map(d=>line(d,'/')).join('')
 writeFileSync(path,base)
 await importLog(s,1,path,{now})
 const q={from:'2026-11-22',to:'2026-11-28'}
 const first=report(s,null,q,now)
 appendFileSync(path,line(16,'/asset.js','GPTBot/1.0'))
 await importLog(s,1,path,{now})
 const second=report(s,null,q,now)
 assert.equal(second.timeline.length,7)
 assert.equal(second.timeline[2].views,null)
 assert.equal(second.stats.visitors,null)
 assert.equal(second.stats.views,null)
 assert.equal(second.complete,false)
 assert.equal(second.previous,null)
 assert.deepEqual(first.stats,second.stats)
 assert.equal(second.traffic.reduce((n,r)=>n+r.documents,0),6)
})
test('rotated gzip and incremental checkpoints, incomplete final line and replacement',async t=>{
 const {s,root}=fixture(t,{mode:'logs'})
 const f=join(root,'one.log'),data=line(29,'/')+line(29,'/about')
 writeFileSync(f,data+'half')
 assert.equal((await importLog(s,1,f,{now})).pending,4)
 appendFileSync(f,'bad\n'+line(29,'/other'))
 const update=await importLog(s,1,f,{now})
 assert.equal(update.rejected,1)
 assert.equal(update.inserted,1)
 writeFileSync(f+'.gz',gzipSync(data))
 assert.equal((await importLog(s,1,f+'.gz',{now})).duplicates,2)
 assert.equal((await importLog(s,1,f+'.gz',{now})).inserted,0)
 sealDay(s,1,query.from,'logs',now)
 await importLog(s,1,f+'.gz',{now,refresh:true})
 assert.equal(report(s,null,query,now).complete,true)
 writeFileSync(f,line(29,'/replaced'))
 assert.equal((await importLog(s,1,f,{now})).inserted,1)
 const r=report(s,null,query,now)
 assert.equal(r.complete,false)
 assert.equal(r.stats.views,4)
 assert.equal(r.stats.visitors,1)
 assert.equal(r.measures.server.value,123)
 assert.equal(r.measures.LCP.value,null)
 assert.equal(r.stats.goals,null)
})
test('identical requests appended within a second are not lost on replay',async t=>{
 const {s,root}=fixture(t,{mode:'logs'})
 const f=join(root,'one.log'),item=line(29,'/')
 writeFileSync(f,item)
 await importLog(s,1,f,{now})
 appendFileSync(f,item)
 assert.equal((await importLog(s,1,f,{now})).inserted,1)
 await importLog(s,1,f,{now,refresh:true})
 assert.equal(report(s,null,query,now).stats.views,2)
})
test('human estimates rotate by site and local day, do not combine logs with browser views',async t=>{
 const {s,a,root}=fixture(t)
 const b=s.add({host:'two.example',mode:'browser',privacy:'daily'})
 const f=emit(s,a,at+1)
 emit(s,a,at+2)
 const yesterday=emit(s,a,at-1)
 const other=emit(s,b,at+1)
 assert.notEqual(f.visitor,yesterday.visitor)
 assert.notEqual(f.visitor,other.visitor)
 writeFileSync(join(root,'site.log'),line(29,'/'))
 await importLog(s,1,join(root,'site.log'),{now})
 const r=report(s,null,query,now)
 assert.equal(r.stats.views,2);assert.equal(r.stats.visitors,1)
 assert.equal(r.traffic[0].requests,1)
 assert.equal(report(s,null,{...query,site:'all'},now).stats.visitors,2)
 assert.equal(live(s,null,'all',at+20).estimated,3)
 assert.equal(live(s,null,'all',at+301000).estimated,null)
})
test('privacy boundaries, path labels, canaries and retention',async t=>{
 const {s,a,root}=fixture(t,{privacy:'counts'})
 const f=join(root,'site.log')
 const canary='secret-canary@example.invalid'
 writeFileSync(f,line(29,'/billing/'+canary+'?token=notretained',ua+' private-agent'))
 await importLog(s,1,f,{now})
 const row=emit(s,a,at,{path:'/billing/'+canary,title:canary},{ref:'https://unknown.example/'+canary})
 assert.equal(row.visitor,null)
 assert.equal(row.path,'/billing/:id')
 assert.throws(()=>emit(s,a,at+25,{kind:'event',name:canary}))
 const r=report(s,null,query,now)
 assert.equal(r.stats.visits,null);assert.equal(r.stats.visitors,null);assert.equal(r.stats.rate,null)
 const disk=readFileSync(join(root,'data.sqlite-wal')).toString('latin1')
 for(const secret of [canary,ip,'notretained','private-agent','unknown.example']){
   for(const sink of [disk,JSON.stringify(r),csv(r)])assert.equal(sink.includes(secret),false)
 }
 cleanup(s,now+100*DAY)
 assert.equal(s.db.prepare('SELECT count(*) n FROM facts').get().n,0)
})
test('ordered funnels deduplicate retries, enforce inactivity and count goal sessions separately',t=>{
 const {s,a}=fixture(t)
 emit(s,a,at)
 const act=(ms,name)=>emit(s,a,at+ms,{kind:'event',name})
 act(1,'activate');act(2,'signup');act(2,'signup')
 assert.deepEqual(report(s,null,query,now).funnel.map(r=>r[1]),[1,1,0])
 act(3,'activate');act(4,'activate')
 emit(s,a,at+1900000,{path:'/'})
 act(1901000,'signup')
 act(3801000,'activate')
 const data=report(s,null,query,now)
 assert.equal(data.stats.visits,2);assert.equal(data.stats.goals,1)
 assert.equal(data.stats.rate,50)
 assert.deepEqual(data.funnel.map(r=>r[1]),[2,2,1])
 assert.equal(data.events.find(x=>x[0]==='signup')[1],2)
 assert.equal(report(s,null,{...query,path:'/'},now).stats.goals,0)
})
test('verified evidence, declared claims, automation, unknowns, and ordinary 404s',t=>{
 const {s,a}=fixture(t)
 const ranges=vendorRanges([{vendor:'Googlebot',cidr:'192.0.2.0/24',expires:'2090-01-01'}])
 assert.equal(classify('Googlebot',ip,now,ranges)[0],'verified')
 assert.equal(classify('Googlebot','198.51.100.1',now,ranges)[0],'declared')
 assert.equal(classify('Googlebot',ip,Date.UTC(2100,0),ranges)[0],'declared')
 for(const [value,expected]of [[ua,'likely'],['RobotX','unknown'],['curl/8','suspected'],['Web-Stats-Probe','monitor'],['HeadlessChrome/135','suspected'],['GPTBot','declared']])assert.equal(classify(value,ip,now)[0],expected)
 assert.equal(logFact(s,a,line(29,'/lost',ua,404).trim(),now).class,'likely')
 assert.equal(logFact(s,a,line(29,'/api?user=example').trim(),now).kind,'request')
})
test('DST windows, complete zero and previous comparison gating',t=>{
 const c=calendar('America/New_York')
 assert.equal(c.midnight('2026-03-09')-c.midnight('2026-03-08'),23*3600000)
 assert.equal(c.midnight('2026-11-02')-c.midnight('2026-11-01'),25*3600000)
 const {s}=fixture(t)
 sealDay(s,1,query.from,'browser',now)
 assert.equal(report(s,null,query,now).stats.views,0)
 assert.equal(report(s,null,query,now).previous,null)
 sealDay(s,1,'2026-11-28','browser',now)
 assert.equal(report(s,null,query,now).previous.stats.views,0)
 assert.throws(()=>sealDay(s,1,'2026-11-30','browser',now))
})
test('an unidentified observation suppresses visitor estimates while retaining views',t=>{
 const {s,a}=fixture(t)
 emit(s,a,at)
 emit(s,a,at+1,{}, {ip:''})
 const r=report(s,null,query,now)
 assert.equal(r.stats.views,2)
 assert.equal(r.stats.visitors,null)
 assert.equal(r.stats.visits,null)
 assert.equal(r.stats.goals,null)
 assert.equal(r.measurement.breakdownUnit,'Views')
 assert.equal(live(s,null,1,at+10).estimated,null)
})
test('CostWire exact decimals, zero denominator, overlapping and uncertain allocations',t=>{
 const {s,a}=fixture(t)
 const input={project:'Example',confirm:true,report:{report:'projects',period:{from:query.from,to:query.to,running:false},notes:[],code:'demo',options:{basis:'net'},tables:[{id:'projects',rows:[{project:'Example',net:'2.000000003',unit:'USD'}]}]}}
 sealDay(s,1,query.from,'browser',now)
 assert.throws(()=>importCost(s,1,{...input,confirm:false},now))
 importCost(s,1,input,now)
 assert.equal(report(s,null,query,now).cost.perVisitorDay,null)
 emit(s,a,at)
 emit(s,a,at+1,{}, {ip:'192.0.2.2'})
 assert.equal(report(s,null,query,now).cost.perVisitorDay,'1.000000002')
 assert.equal(report(s,null,{...query,device:'Desktop'},now).cost.perVisitorDay,null)
 assert.throws(()=>importCost(s,1,input,now),/overlapping/)
 input.report.notes=[{tone:'warning'}]
 assert.throws(()=>importCost(s,1,input,now),/warnings/)
})
