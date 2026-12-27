import {shift,mac,DAY} from './core.mjs'
import {transaction} from './store.mjs'
import {downloadDemo} from './download-demo.mjs'

// Generate local fixtures through the same schema and report queries as a normal install.
export function seed(s,now=Date.now()){
  if(!s.demo||s.sites().length)throw new Error('Demo requires an empty, isolated demo database')
  const {db,cal}=s
  const today=cal.day(now),day=i=>shift(today,i)
  let seed=173
  function random(){seed=seed*16807%2147483647;return seed/2147483647}
  const pick=items=>items[Math.floor(random()*items.length)]
  const docs=['/','/','/pricing','/docs','/templates','/about','/guide','/changelog']
  transaction(db,()=>{
    const checks=db.prepare('INSERT INTO checks VALUES(?,?,?,?,?)')
    const cov=db.prepare('INSERT INTO coverage VALUES(?,?,?,1)')
    const incident=db.prepare('INSERT INTO incidents(site,kind,started,opened,recovered,detail) VALUES(?,?,?,?,?,?)')
    for(const [i,host] of ['forma.example','relay.example','margin.example'].entries()){
      const {id}=s.add({host,mode:'both',privacy:'daily',campaigns:['winter','newsletter'],events:['view_pricing','start_trial','activate'],routes:docs},now-64*DAY)
      db.prepare('INSERT INTO monitors VALUES(?,?,?)').run(id,cal.midnight(day(-60)),300000)
      let serial=0
      function fact(event){s.write({...event,site:id,dedupe:'sample-'+(++serial)})}
      for(let j=-60;j<0;j++){
        const date=day(j),base=cal.midnight(date),end=cal.midnight(day(j+1))
        const spike=j===-13+i
        const slow=j===-6+i
        for(const source of ['browser','logs'])cov.run(id,date,source)
        const amount=Math.floor((210-58*i)*(j>=-30?1.13:1)*(.65+random()*.56)*(spike?1.55:1))
        for(let n=0;n<amount;n++){
          const at=base+Math.floor(random()*(end-base-600000))
          const path=pick(docs),src=pick(['Google','Google','Google','Direct / unknown','Direct / unknown','GitHub','Hacker News','LinkedIn','Bing'])
          const attr={campaign:n%7===0?'winter':n%9===0?'newsletter':null,visitor:mac(s.secret,id+'@'+date+'#'+n),device:pick(['Mobile','Tablet','Desktop','Desktop','Desktop']),country:pick(['US','US','US','DE','GB','FR','CA','IN','JP','Unknown']),browser:pick(['Chrome','Chrome','Safari','Firefox','Edge']),path,src,class:'likely'}
          const views=1+Math.floor(random()*4)
          for(let v=0;v<views;v++)fact({...attr,at:at+v*2300,kind:'view',name:'pageview',path:v?pick(docs):path})
          if(random()<.39){
            fact({...attr,at:at+20000,kind:'event',name:'view_pricing'})
            if(random()<.4){
              fact({...attr,at:at+42000,kind:'event',name:'start_trial'})
              if(random()<(spike?.1:.39))fact({...attr,at:at+84000,kind:'event',name:'activate'})
            }
          }
          if(random()<(spike?.15:.008))fact({...attr,at:at+6000,kind:'error',name:pick(['TypeError','RangeError'])})
          fact({...attr,at:at+8000,kind:'vital',name:'LCP',value:Math.floor(800+random()*1900)})
          if(n%3===0)fact({...attr,at:at+9000,kind:'vital',name:'INP',value:Math.floor(42+random()*190)})
          fact({...attr,at:at+9000,kind:'vital',name:'CLS',value:Math.round(random()*120)/1000})
          const failed=random()<(spike?.12:.009)
          fact({...attr,at,kind:'document',name:'Browser signature',value:Math.floor(72+random()*185),status:failed?pick([500,502,503]):200})
          if(random()<(spike?.84:.19)){
            const [cl,name]=pick([['declared','OpenAI'],['verified','Googlebot'],['suspected','Automation signature'],['monitor','Monitor signature']])
            fact({at,kind:'request',class:cl,name,path,status:random()<.2?403:200})
          }
          if(random()<.04)fact({at,kind:'request',class:'unknown',name:'No matching signal',path,status:404})
        }
        for(let at=base;at<end;at+=300000){
          const minute=(at-base)/60000,down=spike&&minute>=840&&minute<855
          const delayed=(slow||spike)&&minute>=420&&minute<600
          checks.run(id,at,down?0:1,Math.floor(118+random()*165+(delayed?470:0)),down?503:200)
        }
        if(spike||slow){
          db.prepare('INSERT INTO deployments VALUES(?,?,?)').run(id,base,spike?'2.8.0':'2.8.1')
          if(spike)incident.run(id,'Unavailable',base+840*60000,base+850*60000,base+860*60000,'Three failed demo checks')
          incident.run(id,'Slow responses',base+420*60000,base+440*60000,base+605*60000,'Response p95 increased in the demo')
        }
        if(j===-1)incident.run(id,'Unusual traffic',base,end,null,'Sample anomaly for exploring acknowledgement')
      }
      db.prepare('INSERT INTO costs VALUES(?,?,?,?,?,?,?)').run(id,day(-30),day(-1),'USD',String((83+i*14)*1e9),'fixture-'+id,'Synthetic allocation')
      db.prepare("INSERT INTO deliveries(incident,phase,at) SELECT id,'opened',opened FROM incidents WHERE site=? ORDER BY opened").run(id)
      db.prepare("INSERT INTO deliveries(incident,phase,at) SELECT id,'recovered',recovered FROM incidents WHERE site=? AND recovered IS NOT NULL ORDER BY recovered").run(id)
      for(let k=0;k<8;k++)fact({at:now-(k+1)*19000,kind:'view',visitor:mac(s.secret,host+':live:'+k),path:pick(docs),class:'likely',name:'pageview',src:'Google',country:'DE',device:'Desktop',browser:'Chrome'})
    }
  })
  downloadDemo(s,1,now)
}
