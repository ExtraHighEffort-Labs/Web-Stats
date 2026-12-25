import {posix} from 'node:path'
import {openSync,closeSync,fstatSync,readFileSync,constants} from 'node:fs'
import {hostname,requireThat,hash,Problem} from './core.mjs'
import {transaction} from './store.mjs'

// Parse a bounded "nginx -T" stream offline. Never execute directives or open paths from the dump.
function parse(text){
  const root=[],stack=[root]
  let word='',words=[],quote='',started=false
  const finish=()=>{if(started)words.push(word);word='';started=false}
  for(let i=0;i<text.length;i++){
    const c=text[i]
    if(c==='\\'&&i+1<text.length){word+=text[++i];started=true;continue}
    if(quote){if(c===quote)quote='';else word+=c;continue}
    if(c==='"'||c==="'"){quote=c;started=true;continue}
    if(c==='#'&&!started){while(i<text.length&&text[i]!=='\n')i++;continue}
    if(/\s/.test(c)){finish();continue}
    if(c==='{'&&word.endsWith('$')){
      const end=text.indexOf('}',i)
      requireThat(end>i,'Incomplete variable in Nginx configuration')
      word+=text.slice(i,end+1);i=end;continue
    }
    if(c===';'||c==='{'){
      finish()
      const [name,...args]=words,children=[]
      if(name)stack.at(-1).push({name,args,children})
      if(c==='{'){requireThat(stack.length<64);stack.push(children)}
      words=[];continue
    }
    if(c==='}'&&!started){
      requireThat(!words.length&&stack.length>1,'Invalid Nginx block')
      stack.pop();continue
    }
    started=true;word+=c
  }
  requireThat(!quote&&stack.length===1&&!words.length&&!started,'Incomplete Nginx configuration')
  return root
}
function expanded(text){
  const parts=text.split(/^# configuration file (\/[^\r\n]+):\r?$/m)
  const files=new Map()
  if(parts.length===1)files.set('/nginx.conf',parse(text))
  else for(let i=1;i<parts.length;i+=2){
    requireThat(!files.has(parts[i])&&files.size<2048,'Invalid configuration file list')
    files.set(parts[i],parse(parts[i+1]))
  }
  const [entry,nodes]=files.entries().next().value,root=posix.dirname(entry)
  let budget=200000
  function expand(rows,depth){
    requireThat(depth<64,'Nginx include nesting is too deep')
    const out=[]
    for(const row of rows){
      requireThat(--budget>=0,'Nginx configuration is too large')
      if(row.name!=='include'){
        out.push({...row,children:row.children.length?expand(row.children,depth+1):[]})
        continue
      }
      const pattern=posix.resolve(root,row.args[0]||'')
      const matches=files.has(pattern)?[pattern]:[...files.keys()].filter(p=>posix.matchesGlob(p,pattern))
      requireThat(matches.length||/[*?[]/.test(pattern),'Missing include. Supply the complete nginx -T output.')
      for(const file of matches)out.push(...expand(files.get(file),depth+1))
    }
    return out
  }
  return expand(nodes,0)
}
const named=(rows,name)=>rows.filter(r=>r.name===name)
const plainLog=name=>typeof name==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,122}\.log$/.test(name)
const formats=['combined','extended','anonymous','status']
export const anonymous=kind=>kind==='anonymous'||kind==='status'
function identify(format){
  const normalized=format.replaceAll('$request_method $uri $server_protocol','$request')
    .replace('$remote_addr - - [','$remote_addr - $remote_user [')
    .replaceAll('$request_method $request_uri $server_protocol','$request')
    .replace(/\$request_method \$[a-zA-Z0-9_]+_access_path \$server_protocol/g,'$request')
    .replaceAll('"$http_referer"','"-"').replace(/ rt=\$request_time( cc=\$\w+)?$/,'')
  if(normalized==='$remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent "-" "$http_user_agent"')return 'combined'
  if(format==='$request_method $uri $server_protocol $status $body_bytes_sent $request_time $request_id $time_iso8601 $remote_addr "$http_user_agent"')return 'extended'
  if(format==='$time_iso8601 "$request_method $uri $server_protocol" $status $body_bytes_sent rid=$request_id rt=$request_time')return 'anonymous'
  if(format==='$time_iso8601 $status $request_time')return 'status'
}
function validHost(value){
  try{return hostname(value)}catch{return null}
}
function destinations(rows){
  return named(rows,'access_log').filter(x=>x.args[0]!=='off')
}
function redirect(rows){
  return named(rows,'return').some(r=>['301','302','303','307','308'].includes(r.args[0]))
}
export function discoverNginx(text,directory='/var/log/nginx'){
  requireThat(typeof text==='string'&&Buffer.byteLength(text)<=16*1024*1024&&posix.isAbsolute(directory),'Provide nginx -T and an absolute log directory')
  const [http]=named(expanded(text),'http')
  requireThat(http,'Expected an HTTP configuration from nginx -T')
  const dir=posix.normalize(directory).replace(/\/$/,'')
  const types=new Map([['combined','combined']]),conditions=new Map()
  for(const r of named(http.children,'log_format')){
    const [name,...segments]=r.args
    types.set(name,identify(segments.join('')))
  }
  // Accept only exact, one-host, default-off conditions for inherited dedicated logs.
  for(const map of named(http.children,'map')){
    const [key,flag]=map.args
    const off=map.children.find(x=>x.name==='default'&&x.args[0]==='0')
    const on=map.children.find(x=>x.args[0]==='1'&&validHost(x.name))
    if(key==='$server_name'&&off&&on&&map.children.length===2)conditions.set('if='+flag,on.name.toLowerCase())
  }
  const usage=new Map(),hosts=new Map()
  const global=destinations(http.children)
  for(const server of named(http.children,'server')){
    const rows=server.children
    const names=named(rows,'server_name').flatMap(r=>r.args)
    const host=validHost(names[0])
    const canonical=host&&names.every(n=>validHost(n)?.replace(/^www\./,'')===host.replace(/^www\./,''))
    const alias=redirect(rows)||named(rows,'location').some(r=>['/','~ ^/','~* ^/'].includes(r.args.join(' '))&&redirect(r.children))
    const owner=canonical?(alias?host.replace(/^www\./,''):host):null
    const local=named(rows,'access_log').length>0
    const logs=local?destinations(rows):global
    function note(r){
      const path=r.args[0],condition=r.args.find(x=>x.startsWith('if='))
      if(!path?.startsWith('/'))return
      if(condition&&conditions.has(condition)&&conditions.get(condition)!==host)return
      const k=posix.normalize(path)
      if(!usage.has(k))usage.set(k,new Set())
      usage.get(k).add(owner)
    }
    logs.forEach(note)
    function nested(children){
      for(const r of children)if(r.children.length){destinations(r.children).forEach(note);nested(r.children)}
    }
    nested(rows)
    if(!host||alias)continue
    const candidates=[]
    let reason='no-log'
    for(const {args} of logs){
      const [path,fmt='combined']=args,cond=args.find(k=>k.startsWith('if='))
      if(cond&&conditions.get(cond)!==host)continue
      if(!local&&!cond){reason='shared';continue}
      if(!path||posix.dirname(path)!==dir||!plainLog(posix.basename(path))){reason='outside';continue}
      const format=types.get(fmt)
      if(!format){reason='unsupported';continue}
      candidates.push({log:posix.basename(path),format})
    }
    const secure=named(rows,'listen').some(r=>r.args.includes('ssl')||/(^|:)443$/.test(r.args[0]))
    const site={host,secure,candidates,reason:canonical?reason:'ambiguous'}
    const prior=hosts.get(host)
    if(!prior||secure&&!prior.secure)hosts.set(host,site)
    else if(secure===prior.secure&&JSON.stringify(prior.candidates)!==JSON.stringify(candidates))prior.reason='ambiguous'
  }
  const sites=[]
  for(const {host,candidates,reason} of hosts.values()){
    const single=candidates.filter(c=>{
      const owners=usage.get(dir+'/'+c.log)
      return owners?.size===1&&owners.has(host)
    })
    if(reason==='ambiguous'||single.length>1)sites.push({host,reason:'ambiguous'})
    else if(single.length===1)sites.push({host,...single[0]})
    else sites.push({host,reason:candidates.length?'shared':reason})
  }
  return {version:1,sites:sites.sort((a,b)=>a.host.localeCompare(b.host))}
}

export function readCatalog(file){
  if(!file)return null
  try{
    const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
    let data
    try{
      const st=fstatSync(fd)
      requireThat(st.isFile()&&st.size<=256*1024)
      data=JSON.parse(readFileSync(fd,'utf8'))
    }finally{closeSync(fd)}
    requireThat(data.version===1&&Array.isArray(data.sites)&&data.sites.length<=500)
    const used=new Set(),seen=new Set()
    for(const r of data.sites){
      requireThat(hostname(r.host)===r.host&&!seen.has(r.host))
      seen.add(r.host)
      if(r.reason){
        requireThat(['shared','unsupported','ambiguous','outside','no-log','permission'].includes(r.reason)&&!r.log)
      }else{
        requireThat(plainLog(r.log)&&formats.includes(r.format)&&!used.has(r.log))
        used.add(r.log)
      }
    }
    if(data.expires!==undefined)requireThat(Number.isSafeInteger(data.expires)&&data.expires>Date.now())
    return {sites:data.sites,revision:hash(JSON.stringify(data.sites))}
  }catch{throw new Problem('Nginx inventory unavailable. Check the discovery job.',503)}
}
const binding=(s,id)=>s.meta('nginx:'+id)
const signature=r=>JSON.stringify([r.log,r.format])
export function nginxStatus(s,catalog,sources=[]){
  requireThat(!s.demo,'Demo is isolated',403)
  if(!catalog)return {enabled:false,sites:[]}
  const existing=s.sites(),claimed=new Set(existing.map(x=>binding(s,x.id)))
  const sites=catalog.sites.map(r=>{
    const site=existing.find(x=>x.host===r.host)
    const saved=site&&binding(s,site.id)
    const disabled=sources.some(x=>x.log&&(x.host===r.host||x.log===r.log))
    const reason=r.reason|| (disabled?'managed':site?.mode==='browser'?'browser':
      saved&&saved!==signature(r)?'changed':!saved&&claimed.has(signature(r))?'managed':
      saved?'connected':site?.privacy==='daily'&&anonymous(r.format)?'anonymous':site?'existing':'available')
    return {host:r.host,state:reason,estimates:!!r.format&&!anonymous(r.format),privacy:site?.privacy??null}
  })
  for(const site of existing)if(binding(s,site.id)&&!sites.some(r=>r.host===site.host)){
    sites.push({host:site.host,state:'missing',estimates:false,privacy:site.privacy})
  }
  return {enabled:true,revision:catalog.revision,sites}
}
export function connectNginx(s,catalog,sources,{hosts,privacy,revision},now=Date.now()){
  requireThat(!s.demo&&catalog,'Nginx discovery is disabled',403)
  requireThat(revision===catalog.revision,'Inventory changed. Reopen discovery.',409)
  requireThat(Array.isArray(hosts)&&hosts.length>0&&hosts.length<=50&&new Set(hosts).size===hosts.length&&
    ['counts','daily'].includes(privacy),'Choose sites and a privacy mode.')
  return transaction(s.db,()=>{
    const status=nginxStatus(s,catalog,sources)
    const connected=[]
    for(const host of hosts){
      const row=status.sites.find(r=>r.host===host)
      requireThat(row&&['connected','available','existing'].includes(row.state),'One or more sites cannot be connected.',409)
      if(row.state==='connected')continue
      const entry=catalog.sites.find(r=>r.host===host)
      const site=s.sites().find(r=>r.host===host)||s.add({host,mode:'logs',privacy:row.estimates?privacy:'counts',events:[]},now)
      s.set('nginx:'+site.id,signature(entry))
      connected.push(site.id)
    }
    return {connected}
  })
}
export function linkedSources(s,catalog,sources=[]){
  const result=[]
  if(s.demo)return result
  for(const site of s.db.prepare('SELECT id,host FROM sites').all()){
    const saved=binding(s,site.id)
    if(!saved)continue
    const entry=catalog?.sites.find(r=>r.host===site.host)
    const matches=entry?.log&&signature(entry)===saved&&!sources.some(x=>x.log&&(x.host===site.host||x.log===entry.log))
    result.push({...site,log:matches?entry.log:null,format:matches?entry.format:null})
  }
  return result
}
