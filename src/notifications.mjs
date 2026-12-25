import {readFileSync} from 'node:fs'
import {request} from 'node:https'
import {createHmac} from 'node:crypto'
import {hostname,requireThat,hash,mac} from './core.mjs'
import {publicAddress} from './monitor.mjs'
import {transaction} from './store.mjs'

// Only the filesystem operator can enable workspace-wide delivery.
export function webhookConfig(value,file){
  if(value===undefined)return null
  requireThat(typeof value==='string'&&/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9/_-]{0,160}$/.test(value),
    'Use an HTTPS webhook without credentials, port, fragment or query.')
  const {hostname:host,pathname:path}=new URL(value)
  hostname(host)
  requireThat(file,'Provide WS_WEBHOOK_SECRET_FILE to enable notifications.')
  const key=readFileSync(file,'utf8').trim()
  requireThat(Buffer.byteLength(key)>=32&&Buffer.byteLength(key)<=256,'Use a 32–256 byte webhook key.')
  return {host,path,key}
}
export function activateWebhook(store,config){
  const {db}=store
  if(!config||store.demo){
    db.exec("DELETE FROM meta WHERE k IN ('sink','noticeStart')")
    return
  }
  transaction(db,()=>{
    const dest=hash(config.host+config.path)
    if(store.meta('sink')!==dest){
      // A new destination must never receive incidents from a prior configuration.
      store.set('noticeStart',db.prepare('SELECT coalesce(max(sequence),0) n FROM deliveries').get().n)
      store.set('sink',dest)
    }
  })
}
export async function postNotification(config,body,headers,resolveAddress,send=request){
  const address=await publicAddress(config.host,resolveAddress)
  return new Promise(resolve=>{
    const req=send({hostname:config.host,path:config.path,method:'POST',port:443,agent:false,family:4,
      lookup:(_,options,done)=>done(null,address,4),
      headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),...headers}},res=>{
        finish(res.statusCode>=200&&res.statusCode<300)
        res.destroy()
      })
    const timer=setTimeout(()=>req.destroy(),8000)
    function finish(result){clearTimeout(timer);resolve(result)}
    req.once('error',()=>finish(false))
    req.once('close',()=>finish(false))
    req.end(body)
  })
}
export async function deliver(store,config,now=Date.now(),post=postNotification){
  if(!config||store.demo||store.meta('sink')!==hash(config.host+config.path))return 0
  const {db}=store
  // Continue using legacy IDs for existing queues until the first restore.
  const generation=store.meta('deliveryGeneration')
  const rows=db.prepare(
    'SELECT n.sequence,n.attempts,d.phase,d.at,i.id AS incident,i.kind,s.host FROM notices n '+
    'JOIN deliveries d ON n.sequence=d.sequence JOIN incidents i ON i.id=d.incident JOIN sites s ON s.id=i.site '+
    'WHERE n.sequence>? AND n.sent IS NULL AND n.attempts<8 AND n.retry<=? '+
    'AND NOT EXISTS (SELECT 1 FROM deliveries p JOIN notices q ON p.sequence=q.sequence '+
    'WHERE p.incident=d.incident AND p.sequence<d.sequence AND q.sequence>? AND q.sent IS NULL AND q.attempts<8) '+
    'ORDER BY n.sequence LIMIT 4').all(Number(store.meta('noticeStart')),now,Number(store.meta('noticeStart')))
  await Promise.all(rows.map(async({attempts,...event})=>{
    const id=mac(store.secret,'alert:'+(generation?generation+':':'')+event.sequence)
    const body=JSON.stringify({schema:1,id,...event})
    const signature=createHmac('sha256',config.key).update(now+'.'+body).digest('hex')
    const headers={'X-Web-Stats-Time':String(now),'X-Web-Stats-Signature':'sha256='+signature,'Idempotency-Key':id}
    const sent=await post(config,body,headers).catch(()=>false)
    db.prepare('UPDATE notices SET attempts=attempts+1,sent=?,retry=? WHERE sequence=?')
      .run(sent?now:null,now+Math.min(3600000,30000*2**attempts),event.sequence)
  }))
  return rows.length
}
