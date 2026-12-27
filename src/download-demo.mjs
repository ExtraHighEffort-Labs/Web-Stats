import {shift,requireThat} from './core.mjs'
import {readConfiguration,publicConfig} from './releases.mjs'
import {record,saveInfo} from './downloads.mjs'
import {transaction} from './store.mjs'

// Exercise the actual aggregate tables and reporting code. Never open a network connection.
export function downloadDemo(s,id,now=Date.now()){
 requireThat(s.demo,'Use synthetic storage only')
 const cfg=readConfiguration(new URL('../distribution.example.json',import.meta.url))
 const today=s.cal.day(now),day=i=>shift(today,i)
 const versions=['v0.1.0','v0.6.44','v0.0.105','v0.1.4','v0.1.110','v0.2.0']
 const mix=[
  ['reddit','Organic','organic','Unknown'],['x','Paid','cpc','Unknown'],['instagram','Paid','paid','Unknown'],
  ['discord','Organic','organic','Unknown'],['hackernews','Unknown','referral','Unknown'],['github','Unknown','referral','Unknown'],
  ['Unknown','Unknown','Unknown','Update'],['Unknown','Unknown','Unknown','CI/CD'],['Unknown','Unknown','Unknown','Suspected bot'],
  ['Unknown','Unknown','Unknown','Agent-assisted'],['Unknown','Unknown','Unknown','Internal test'],['Unknown','Unknown','Unknown','New download']]
 const places=['US','DE','GB','JP','BR','Unknown','CA','IN','FR','US']
 transaction(s.db,()=>{
  saveInfo(s,id,'','profile',{...publicConfig(cfg),host:s.site(id).host,monthlyBytes:cfg.monthlyBytes})
  const sums=cfg.products.map((p,i)=>({product:p.id,name:p.assets[0].file.replace('{version}',versions[i].slice(1)),os:p.assets[0].os,
   version:versions[i],count:700+i*235,verification:p.publicKey?'Signed manifest':p.minisign?'Signed asset':'SHA-256'}))
  for(let i=-61;i<0;i++){
   const d=day(i)
   for(const [j,p] of cfg.products.entries()){
    const version=versions[j]
    sums[j].count+=23+(i+61+j)%19
    if(i===-61)continue
    for(let k=0;k<3;k++){
     const seed=(i+64)*47+j*31+k*11
     const [source,channel,medium,purpose]=mix[(seed+(k===0?0:3))%mix.length]
     const web=purpose==='Unknown'
     const count=Math.round((2+(seed*17%19))*(j===1?1.7:1)*(i>=-30?1.27:1)*(i===-7&&j===1?4:1))
     const visitors=web?count*6+seed%21:0,clicks=web?count*2:0
     const dims={product:p.id,source,medium,channel,purpose,country:places[seed%places.length],landing:web?(seed%2?p.id:'landing'):'Unknown',
      campaign:web?(seed%3?'winter':'newsletter'):'Unknown'}
     if(web)record(s,id,d,dims,{views:visitors+count,visitors,clicked:clicks-1,clicks,demos:Math.floor(visitors*.39),
      copies:Math.floor(visitors*.17),converted:Math.floor(count*.86)})
     const failed=+(seed%5===0),retries=+(seed%4===0),ranges=+(seed%7===0)*2
     const os=p.assets[seed%p.assets.length].os
     record(s,id,d,{...dims,version,os},{completed:count,uniques:count-Math.floor(count*.19),starts:count+failed,failed,
      requests:count+failed+retries+ranges/2,ranges,resumed:ranges/2,retries,duplicates:retries,interrupted:failed,
      bytes:Math.round((count+failed*.32+retries)*[196,20,.14,2.5,45,12][j]*1048576)})
    }
   }
   saveInfo(s,id,d,'heartbeat',Array.from({length:(s.cal.midnight(shift(d,1))-s.cal.midnight(d))/300000},(_,n)=>n))
   saveInfo(s,id,d,'github',sums.map(a=>({...a,at:s.cal.midnight(d)+80000000})))
   if(new Date(d).getUTCDay()===0&&i>=-54){
    const start=shift(d,-6)
    const summary=s.db.prepare('SELECT sum(completed) completed,sum(failed) failed,sum(bytes) bytes,sum(starts) starts,sum(visitors) visitors,sum(converted) converted FROM distribution WHERE site=? AND day BETWEEN ? AND ?').get(id,start,d)
    saveInfo(s,id,d,'week',{start,end:d,days:7,...summary})
   }
  }
  saveInfo(s,id,'','sync',{at:now,errors:[],used:577156012,limit:cfg.cacheBytes})
 })
}
