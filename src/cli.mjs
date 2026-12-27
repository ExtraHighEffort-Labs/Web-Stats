import {resolve,join} from 'node:path'
import {mkdirSync,existsSync} from 'node:fs'
import {Worker} from 'node:worker_threads'
import {database,snapshot,restore,integrity,eraseSite} from './store.mjs'
import {config,ready,collectNginx,inheritedLogs} from './jobs.mjs'
import {discoverNginx,readCatalog,connectNginx,nginxStatus} from './nginx.mjs'
import {activateWebhook,webhookConfig} from './notifications.mjs'
import {seed} from './demo.mjs'
import {issueSetup,httpService} from './server.mjs'
import {reader} from './reader.mjs'
import {syncCosts} from './costs.mjs'
import {registerObserver,observeBuild,browserEvidence} from './insights.mjs'
import {countries} from './geo.mjs'
import {startDelivery} from './delivery.mjs'
import {readConfiguration} from './releases.mjs'
import {importLog,vendorRanges} from './collect.mjs'
import {sealDay} from './monitor.mjs'
import {integer,Problem,requireThat,dayString,token,passwordKey} from './core.mjs'

process.umask(0o077)
const env=process.env
const [cmd='help',...args]=process.argv.slice(2)
const demo=cmd==='demo'||env.WS_DEMO==='1'
const dir=resolve(env.WS_DATA||'data')
const file=join(dir,demo?'demo.sqlite':'web-stats.sqlite')
const options={demo,zone:env.WS_ZONE,retention:Number(env.WS_RETENTION||90)}
async function main(){
  if(cmd==='help'){
    console.log('Web-Stats · setup | serve | deliver | demo | validate | discover-nginx [LOG_ROOT] | connect-nginx counts|daily HOST... | collect-nginx [--inherited] | import SITE FILE | evidence | observer SHA256 SITE... | seal SITE DAY SOURCE | backup NEW_FILE | restore BACKUP | upgrade | reset-password | erase-site SITE EXACT_HOST')
    return
  }
  if(cmd==='discover-nginx'){
    requireThat(!process.stdin.isTTY&&args.length<=1,'Pipe nginx -T into discover-nginx.')
    const chunks=[]
    let size=0
    for await(const chunk of process.stdin){
      size+=chunk.length
      requireThat(size<=16*1024*1024,'Configuration exceeds 16 MiB')
      chunks.push(chunk)
    }
    console.log(JSON.stringify(discoverNginx(Buffer.concat(chunks).toString(),args[0])))
    return
  }
  if(cmd==='validate'){
    config(env.WS_CONFIG);readCatalog(env.WS_NGINX_CATALOG)
    if(env.WS_DISTRIBUTION)readConfiguration(env.WS_DISTRIBUTION)
    console.log('Configuration parsed');return
  }
  if(cmd==='restore'){
    requireThat(args[0],'Specify a backup.')
    mkdirSync(dir,{recursive:true,mode:0o700})
    console.log(await restore(resolve(args[0]),file))
    console.log('Restore cleared all accounts and credentials. After any upgrade, run setup locally and reauthorize readers.')
    return
  }
  if(cmd==='backup'){
    requireThat(args[0],'Specify a new backup file.')
    console.log(await snapshot(file,resolve(args[0])));return
  }
  if(cmd==='upgrade'){
    const previous=integrity(file)
    const recovery=file+'.before-'+Date.now()
    await snapshot(file,recovery)
    const s=database(file,{...options,upgrade:true})
    s.close()
    console.log({before:previous,after:integrity(file),backup:recovery});return
  }
  if(cmd==='deliver'){
    requireThat(!demo&&env.WS_DISTRIBUTION&&existsSync(file),'Configure a real workspace and WS_DISTRIBUTION first.')
    const store=database(file,options)
    try{store.country=countries(env.WS_COUNTRY_DB);await startDelivery(store,dir,env)}
    catch(e){store.close();throw e}
    return
  }
  requireThat(['evidence','observer','serve','setup','welcome','demo','reset-password','import','seal','erase-site','connect-nginx','collect-nginx'].includes(cmd),'Unknown command')
  const cfg=demo?{sources:[]}:config(env.WS_CONFIG)
  if(!demo){cfg.catalog=env.WS_NGINX_CATALOG;cfg.external=env.WS_NGINX_EXTERNAL==='1'}
  const s=database(file,options)
  if(!demo&&['serve','collect-nginx','import'].includes(cmd))s.country=countries(env.WS_COUNTRY_DB)
  try{
    if(cmd==='evidence'){
      requireThat(!demo&&!process.stdin.isTTY,'Pipe local evidence to the normal database')
      const parts=[]
      let size=0
      for await(const chunk of process.stdin){
        size+=chunk.length
        requireThat(size<=2097152,'Input exceeds 2 MiB')
        parts.push(chunk)
      }
      const item=JSON.parse(Buffer.concat(parts).toString('utf8')),now=Date.now()
      if(item.kind==='costs'){
        requireThat(s.cal.zone==='UTC','Daily CostWire sync requires UTC')
        console.log(JSON.stringify(syncCosts(s,item.mapping,item.day,item.report,now)))
      }else{
        const id=integer(item.site,1,10000000)
        requireThat(Math.abs(integer(item.at,0,Number.MAX_SAFE_INTEGER)-now)<=60000,'Use fresh evidence')
        if(item.kind==='build')observeBuild(s,id,item.digest,now)
        else if(item.kind==='browser')browserEvidence(s,id,now,item.ok)
        else requireThat(false,'Unknown evidence kind')
      }
      return
    }
    if(cmd==='observer'){
      if(args[0]==='off')s.db.exec("DELETE FROM meta WHERE k='observerHash'")
      else registerObserver(s,args[0],args.slice(1).map(Number))
      return
    }
    if(cmd==='connect-nginx'){
      const catalog=readCatalog(cfg.catalog)
      requireThat(!demo&&catalog,'Configure a non-demo Nginx inventory.')
      const [privacy,...hosts]=args
      const list=nginxStatus(s,catalog,cfg.sources)
      const selected=hosts.length===1&&hosts[0]==='--all'?list.sites.filter(r=>r.state==='available').map(r=>r.host):hosts
      requireThat(['counts','daily'].includes(privacy)&&hosts.length>0,'Choose privacy and a site list.')
      const result=selected.length?connectNginx(s,catalog,cfg.sources,{privacy,hosts:selected,revision:list.revision}):{connected:[]}
      console.log(JSON.stringify({connected:result.connected.length}))
      return
    }
    if(cmd==='collect-nginx'){
      requireThat(!demo&&cfg.catalog&&args.length<=1&&(!args.length||args[0]==='--inherited'),'Choose an Nginx inventory and collector mode.')
      s.ranges=vendorRanges(cfg.vendors)
      const result=await collectNginx(s,cfg,resolve(env.WS_LOG_DIR||'logs'),Date.now(),args.length?inheritedLogs(env):undefined)
      console.log(JSON.stringify(result))
      return
    }
    if(cmd==='erase-site'){
      requireThat(args.length===2,'Supply the site ID and hostname.')
      eraseSite(s,Number(args[0]),args[1])
      console.log('Site erased. Retire any separate source logs, exports and backups according to your policy.')
      return
    }
    if(cmd==='welcome'||cmd==='setup'){
      if(cmd==='welcome'){
        console.log('Open '+(env.WS_ORIGIN||'http://127.0.0.1:4317')+(demo?' (synthetic demo)':''))
        if(s.db.prepare('SELECT 1 FROM users LIMIT 1').get()){
          console.log('Already configured. Sign in with your existing account.')
          return
        }
      }
      console.log('One-time owner code (15 minutes): '+issueSetup(s))
      return
    }
    if(cmd==='reset-password'){
      requireThat(!process.stdin.isTTY,'Pipe the new owner password through standard input.')
      let pw=''
      for await(const chunk of process.stdin){pw+=chunk;requireThat(pw.length<=258)}
      const salt=token(),key=await passwordKey(pw.replace(/\r?\n$/,''),salt)
      s.db.exec('BEGIN IMMEDIATE')
      requireThat(s.db.prepare('UPDATE users SET salt=?,password=? WHERE site IS NULL').run(salt,key).changes===1,'Owner not configured')
      s.db.exec('DELETE FROM sessions;DELETE FROM tokens;COMMIT')
      console.log('Owner reset. Sessions and tokens revoked.');return
    }
    if(cmd==='import'||cmd==='seal'){
      requireThat(!demo,'Keep demo data isolated')
      const id=integer(Number(args[0]),1,1e7)
      s.ranges=vendorRanges(cfg.vendors)
      if(cmd==='import'){
        requireThat(args[1],'Supply a file')
        console.log(await importLog(s,id,resolve(args[1])))
      }else sealDay(s,id,dayString(args[1]),args[2],Date.now())
      return
    }
    if(demo&&!s.sites().length)seed(s)
    const port=integer(Number(env.WS_PORT||4317),1,65535)
    const origin=env.WS_ORIGIN||'http://127.0.0.1:'+port
    const host=env.WS_BIND||'127.0.0.1'
    const activated=env.WS_SOCKET_ACTIVATION==='1'
    if(activated)requireThat(process.platform==='linux'&&env.LISTEN_PID===String(process.pid)&&env.LISTEN_FDS==='1',
      'Expected exactly one inherited systemd socket. Refusing to open a TCP listener.')
    requireThat(['127.0.0.1','0.0.0.0'].includes(host),'Invalid bind address')
    requireThat(host!=='0.0.0.0'||env.WS_CONTAINER==='1'||origin.startsWith('https://'),'Use HTTPS with a public bind.')
    s.ranges=vendorRanges(cfg.vendors)
    const server=httpService(s,{origin,frameOrigin:env.WS_FRAME_ORIGIN,browserHosts:cfg.browserHosts,sources:cfg.sources,catalog:cfg.catalog,proxy:env.WS_TRUST_PROXY==='1',geo:env.WS_COUNTRY==='1',ready:now=>reports.available()&&ready(s,cfg,now),readReport:(...args)=>reports.read(...args)})
    const reports=reader(file,options,()=>{
      if(!closing){console.error('Report service stopped. Restart required.');process.exitCode=1;stop()}
    })
    const roles=demo?[]:['logs','monitor']
    if(!demo)activateWebhook(s,webhookConfig(cfg.webhook,env.WS_WEBHOOK_SECRET_FILE))
    const jobs=roles.map(role=>new Worker(new URL('./jobs.mjs',import.meta.url),
      {workerData:{file,options,cfg,role,directory:env.WS_LOG_DIR||'logs'}}))
    let closing=false
    const stop=()=>{
      if(closing)return
      closing=true
      server.close(async()=>{await Promise.all(jobs.map(job=>job.terminate()));await reports.close();s.close()})
    }
    server.on('error',()=>{console.error('Could not bind Web-Stats. Check the configured address.');process.exitCode=1;stop()})
    for(const job of jobs){
      job.on('error',()=>{console.error('Collector stopped. Restart required.');process.exitCode=1;stop()})
      job.on('exit',()=>{if(!closing){process.exitCode=1;stop()}})
    }
    server.listen(activated?{fd:3}:{port,host},()=>{
      console.log('Web-Stats '+(demo?'(synthetic) ':'')+origin)
      if(!s.db.prepare('SELECT 1 FROM users LIMIT 1').get()){
        if(demo&&process.stdout.isTTY)console.log('One-time demo setup code: '+issueSetup(s))
        else console.log('Run the setup command locally'+(demo?' with WS_DEMO=1':'')+' to obtain an owner code.')
      }
    })
    process.once('SIGTERM',stop)
    process.once('SIGINT',stop)
  }finally{if(!['serve','demo'].includes(cmd))s.close()}
}
main().catch(e=>{
  console.error(e instanceof Problem?e.message:'Operation failed. Check file permissions, configuration and data integrity.')
  process.exitCode=1
})
