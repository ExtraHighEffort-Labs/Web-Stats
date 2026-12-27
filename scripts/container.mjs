// Disposable Linux hosts only. Pass an existing local Docker image tag.
import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {mkdirSync,mkdtempSync,writeFileSync,chmodSync,rmSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {VERSION} from '../src/store.mjs'

const image=process.argv[2]
assert(process.platform==='linux'&&/^[-a-z0-9_.]+:[a-z0-9.-]+$/.test(image),'Use a local Linux test image with an explicit tag.')
assert(existsSync('SHA256SUMS')&&!existsSync('collector.json')&&!existsSync('logs'),'Use a fresh extracted package.')
const root=mkdtempSync(join(tmpdir(),'stats-container-'))
const project='wsdrill'+randomBytes(8).toString('hex')
const fresh=project+'restore'
const safe={PATH:process.env.PATH,HOME:root,WS_ZONE:'UTC',WS_ORIGIN:'https://stats.example',WS_TRUST_PROXY:'1',WS_COUNTRY:'1'}
function docker(args,input){
 return execFileSync('docker',['--host=unix:///var/run/docker.sock',...args],{
  encoding:'utf8',env:safe,stdio:['pipe','pipe','pipe'],input,timeout:120000
 })
}
const compose=(id,args,input)=>docker(['compose','-p',id,'-f',resolve('compose.yaml'),'-f',join(root,'isolated.yml'),...args],input)
const run=(id,args)=>compose(id,['run','--rm','--no-deps','-T','--pull','never','web-stats',...args])
const exec=(id,args,input)=>compose(id,['exec','-T','web-stats',...args],input)
const cli=(id,...args)=>exec(id,['node','src/cli.mjs',...args])
const up=id=>compose(id,['up','--no-build','--pull','never','-d','--wait','--wait-timeout','75'])
const date=new Date(Date.now()-86400000).toISOString().slice(0,10)
const user={login:'test_owner',password:randomBytes(32).toString('hex')}
function request(id,path,body,cookie){
 // Credentials pass over stdin only. Requests stay inside the container.
 const raw=exec(id,['node','--input-type=module','-e',`
  import http from 'node:http'
  import {readFileSync} from 'node:fs'
  const {path,body,cookie}=JSON.parse(readFileSync(0,'utf8'))
  const headers={'Content-Type':'application/json',host:'stats.example',Origin:'https://stats.example',
    'X-Real-IP':'192.0.2.10','X-Country-Code':'GB',...(cookie?{cookie}:{})}
  const req=http.request({hostname:'127.0.0.1',port:4317,method:body?'POST':'GET',path,headers},res=>{
    let value=''
    res.on('data',chunk=>value+=chunk)
    res.on('end',()=>console.log(JSON.stringify({status:res.statusCode,cookie:res.headers['set-cookie']?.[0],value})))
  })
  req.end(body?JSON.stringify(body):undefined)
 `],JSON.stringify({path,body,cookie}))
 return JSON.parse(raw)
}
const read=(id,path,cookie)=>{const res=request(id,path,null,cookie);assert.equal(res.status,200);return JSON.parse(res.value)}
function login(id,code,account=user){
 const r=request(id,code?'/api/setup':'/api/login',{...account,code})
 assert.equal(r.status,200)
 assert(/HttpOnly; SameSite=Strict;.*Secure/.test(r.cookie))
 return r.cookie.split(';')[0]
}
const projects=[]
try{
 const info=JSON.parse(docker(['image','inspect',image]))[0]
 assert.equal(info.Config.User,'node')
 console.log('Testing local image',info.Id)
 mkdirSync(join(root,'logs'))
 const stamp=date.slice(8)+'/'+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(date.slice(5,7))-1]+'/'+date.slice(0,4)
 writeFileSync(join(root,'logs','site.log'),'192.0.2.2 - - ['+stamp+':15:30:00 +0000] "GET /docs?private=canary HTTP/1.1" 200 123 "-" "Mozilla/5.0 Chrome/135" rt=0.123 cc=GB\n')
 writeFileSync(join(root,'logs','site.log.coverage.json'),JSON.stringify({complete:true,days:[{day:date,requests:1}]}))
 writeFileSync(join(root,'source.json'),JSON.stringify({sources:[{host:'fixture.example',log:'site.log',dailyCounts:true}]}))
 for(const name of ['logs','logs/site.log','logs/site.log.coverage.json','source.json'])chmodSync(join(root,name),name==='logs'?0o755:0o644)
 writeFileSync(join(root,'isolated.yml'),[
 'services:','  setup:','    image: '+image,'  web-stats:','    image: '+image,'    ports: !reset []',
 '    extra_hosts: ["fixture.example=192.0.2.1"]','    environment:','      WS_CONFIG: /config/source.json',
 '    volumes:','      - '+root+'/logs:/logs:ro','      - '+root+'/source.json:/config/source.json:ro',
 '      - '+root+'/restore:/restore:ro','networks:','  default:','    internal: true',''].join('\n'))
 mkdirSync(join(root,'restore'))
 for(const id of [project,fresh]){
  assert.equal(docker(['volume','ls','--filter','name='+id,'--quiet']).trim(),'')
  assert.equal(docker(['ps','-aq','--filter','label=com.docker.compose.project='+id]).trim(),'')
 }
 projects.push(project)
 run(project,['node','--input-type=module','-e',`
  import {DatabaseSync} from 'node:sqlite'
  import {migrate} from './src/store.mjs'
  import {settings} from './src/core.mjs'
  const db=new DatabaseSync('/data/web-stats.sqlite')
  migrate(db,3)
  db.prepare('INSERT INTO sites(host,config,created) VALUES(?,?,?)').run('fixture.example',JSON.stringify(settings({mode:'logs',privacy:'daily'})),Date.now()-172800000)
  db.close()
 `])
 assert.throws(()=>run(project,['node','src/cli.mjs','setup']),/upgrade/)
 const upgraded=run(project,['node','src/cli.mjs','upgrade'])
 const versions=[...upgraded.matchAll(/\bversion:\s*(\d+)/g)].map(m=>Number(m[1]))
 assert.deepEqual(versions,[3,VERSION],'Expected upgrade from the fixture schema to the packaged schema')
 const welcome=compose(project,['run','--rm','--pull','never','-T','setup'])
 assert(welcome.includes('https://stats.example'))
 const code=welcome.match(/: ([\w-]{43})/)[1]
 assert(!compose(project,['logs','web-stats']).includes(code))
 const meta=JSON.parse(docker(['inspect',compose(project,['ps','-q','web-stats']).trim()]))[0]
 assert(meta.HostConfig.ReadonlyRootfs&&meta.HostConfig.CapDrop.includes('ALL'))
 assert.equal(meta.Mounts.find(m=>m.Destination==='/logs').RW,false)
 assert.equal(meta.Mounts.find(m=>m.Destination==='/data').RW,true)
 assert.equal(Object.keys(meta.HostConfig.PortBindings||{}).length,0)
 assert.equal(exec(project,['id','-u']).trim(),'1000')
 assert.equal(exec(project,['sh','-c','if command -v npm || command -v yarn; then exit 1; fi; node -v']).trim(),'v24.24.0')
 const old=login(project,code)
 const repeat=compose(project,['run','--rm','--pull','never','-T','setup'])
 assert(repeat.includes('Already configured')&&!repeat.includes('owner code'))
 const report='/api/v1/export?site=1&from='+date+'&to='+date
 assert.equal(request(project,'/readyz').status,200)
 const before=read(project,report,old)
 assert.equal(before.stats.views,1)
 assert.equal(before.complete,true)
 assert.equal(before.measures.server.value,123)
 assert(!JSON.stringify(before).includes('canary'))
 assert.equal(before.measurement.definitions[0].version,1)
 // The documentation-only address is rejected before connecting. No probe can reach a live service.
 const status='/api/v1/connection?site=1'
 const connection=()=>read(project,status,old)
 assert.equal(connection().browserAt,null)
 assert(connection().logsAt)
 const toggle=enabled=>{
   const res=request(project,'/api/v1/monitor',{site:1,enabled},old)
   assert.equal(res.status,200)
   return JSON.parse(res.value).monitor
 }
 assert.equal(toggle(true).enabled,true)
 for(let i=0;i<20&&connection().monitor.state==='pending';i++)await wait(500)
 assert.equal(connection().monitor.state,'unavailable')
 assert.equal(connection().monitor.last,null)
 assert.equal(request(project,'/readyz').status,503)
 assert.equal(toggle(false).state,'off')
 assert.equal(request(project,'/readyz').status,200)
 assert.equal(toggle(true).enabled,true)
 cli(project,'backup','/data/backup.sqlite')
 const copy=join(root,'restore','copy.sqlite')
 compose(project,['cp','web-stats:/data/backup.sqlite',copy])
 chmodSync(copy,0o444)
 compose(project,['stop'])
 projects.push(fresh)
 run(fresh,['node','src/cli.mjs','restore','/restore/copy.sqlite'])
 up(fresh)
 assert.equal(request(fresh,report,null,old).status,401)
 assert.equal(request(fresh,'/api/login',user).status,401)
 const freshCode=cli(fresh,'setup').match(/: ([\w-]{43})/)[1]
 const restoredCookie=login(fresh,freshCode,{login:'restored_owner',password:randomBytes(32).toString('hex')})
 assert.equal(read(fresh,status,restoredCookie).monitor.enabled,false)
 const restored=read(fresh,report,restoredCookie)
 for(const k of ['stats','traffic','timeline','measurement','groups'])assert.deepEqual(restored[k],before[k])
 compose(fresh,['stop'])
 up(project)
 assert.deepEqual(read(project,report,login(project)).stats,before.stats)
 console.log('PASS one-command setup, existing owner, runtime monitoring, restore with checks off, non-root, restricted mounts, v3 upgrade, proxy cookie, import, export, online snapshot, new-volume recovery, old-session rejection and original-volume restart')
}finally{
 try{
  for(const id of projects.reverse())compose(id,['down','--volumes'])
 }finally{rmSync(root,{force:true,recursive:true})}
}
