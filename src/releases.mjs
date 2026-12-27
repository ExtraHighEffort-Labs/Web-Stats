import {createHash,createPublicKey,verify} from 'node:crypto'
import {constants,createWriteStream,readFileSync} from 'node:fs'
import {lstat,mkdir,open,readdir,rename,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {Transform} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {requireThat as check,hostname,integer,token,Problem} from './core.mjs'

const label=/^[a-z][a-z0-9_-]{0,47}$/
const tagPattern=/^v?[0-9]+(?:\.[0-9]+){1,3}(?:[-+][a-zA-Z0-9.-]{1,48})?$/
const filename=/^[A-Za-z0-9][A-Za-z0-9_.+-]{0,159}$/
const builtin={x:['x.com','twitter.com','t.co'],instagram:['instagram.com'],reddit:['reddit.com','redd.it'],
 discord:['discord.com','discord.gg'],hackernews:['news.ycombinator.com'],github:['github.com'],
 google:['google.com'],bing:['bing.com'],newsletter:[],other:[]}

export function configuration(input){
 const {host,origin,products}=input
 check(hostname(host)===host&&new URL(origin).origin===origin&&origin.startsWith('https://'),'Use exact website host and HTTPS delivery origin.')
 check(Array.isArray(products)&&products.length>0&&products.length<=32,'Choose 1–32 products.')
 const sources={...builtin,...input.sources}
 check(Object.keys(sources).length<=40)
 for(const [name,hosts] of Object.entries(sources)){
  check(label.test(name)&&Array.isArray(hosts)&&hosts.length<=10&&hosts.every(d=>hostname(d)===d))
 }
 const ids=new Set(),paths=new Set()
 for(const p of products){
  check(label.test(p.id)&&p.id!=='landing'&&!ids.has(p.id)&&typeof p.name==='string'&&p.name.length>0&&p.name.length<=64)
  check(/^\/(?:[a-z0-9][a-z0-9_-]*\/)+$/.test(p.path)&&![...paths].some(path=>path.startsWith(p.path)||p.path.startsWith(path)))
  check(/^[\w-]+\/[\w-][\w.-]*$/.test(p.repo)&&(!p.tag||tagPattern.test(p.tag)))
  check(!p.prerelease||p.tag,'Prerelease approval requires an exact tag.')
  ids.add(p.id);paths.add(p.path)
  check(Array.isArray(p.assets)&&p.assets.length>0&&p.assets.length<=16)
  for(const a of p.assets){
   check(typeof a.file==='string'&&a.file.includes('{version}')&&filename.test(a.file.replace('{version}','1')))
   check(['Windows','macOS','Linux','Android','iOS','Universal','Unknown'].includes(a.os))
  }
  check(new Set(p.assets.map(a=>a.file)).size===p.assets.length)
  check(!p.manifest||filename.test(p.manifest))
  check([p.prerelease,p.sidecars].every(x=>x===undefined||typeof x==='boolean'))
  if(p.publicKey)check(p.manifest&&createPublicKey(p.publicKey).asymmetricKeyType==='ec')
  if(p.minisign)check(Buffer.from(p.minisign,'base64').length===42)
 }
 return {host,origin,products,sources,cacheBytes:integer(input.cacheBytes??2**31,1,2**40),
  maxFileBytes:integer(input.maxFileBytes??512*2**20,1,2**34),
  monthlyBytes:integer(input.monthlyBytes??10**12,1,Number.MAX_SAFE_INTEGER),
  ttlHours:integer(input.ttlHours??48,1,720),concurrency:integer(input.concurrency??8,1,128)}
}
export const readConfiguration=file=>configuration(JSON.parse(readFileSync(file,'utf8')))
export function publicConfig(cfg){
 return {host:cfg.host,origin:cfg.origin,sources:cfg.sources,
  products:cfg.products.map(({id,path,name,repo,assets,tag})=>({id,path,name,repo,assets,tag}))}
}
export function matchAsset(p,tag,name){
 if(!tagPattern.test(tag)||p.tag&&p.tag!==tag||!p.tag&&/[-+]/.test(tag)||!filename.test(name))return
 return p.assets.find(a=>a.file.replace('{version}',tag.replace(/^v/,''))===name)
}
const releaseURL=(p,tag,name)=>'https://github.com/'+p.repo+'/releases/download/'+tag+'/'+name
const hosts=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'])
async function request(url,api=false){
 const signal=AbortSignal.timeout(api?15000:300000)
 for(let n=0;n<4;n++){
  const u=new URL(url)
  check(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&(api?u.hostname==='api.github.com':hosts.has(u.hostname)))
  const response=await fetch(u,{signal,redirect:'manual',headers:{'user-agent':'web-stats-release-cache',accept:api?'application/vnd.github+json':'application/octet-stream'}})
  if(response.status===200)return response.body
  await response.body?.cancel()
  check(!api&&[301,302,303,307,308].includes(response.status)&&response.headers.has('location'),'Release unavailable',503)
  url=new URL(response.headers.get('location'),u)
 }
 throw Error('Too many redirects')
}
async function small(stream,limit){
 const parts=[]
 let size=0
 for await(const chunk of stream){
  size+=chunk.length
  check(size<=limit,'Response too large')
  parts.push(Buffer.from(chunk))
 }
 return Buffer.concat(parts)
}
const sha=b=>createHash('sha256').update(b).digest('hex')
function digest(asset){
 if(asset.digest==null)return
 check(/^sha256:[a-f0-9]{64}$/.test(asset.digest),'Unsupported GitHub digest')
 return asset.digest.slice(7)
}
function manifestDigest(bytes,name,sidecar=false){
 const matches=[]
 for(const line of bytes.toString().split(/\r?\n/)){
  const m=/^([0-9a-fA-F]{64})[ \t]+\*?(.+?)\s*$/.exec(line)
  if(m&&m[2]===name)matches.push(m[1].toLowerCase())
  else if(sidecar&&/^[a-f0-9]{64}$/i.test(line.trim()))matches.push(line.trim().toLowerCase())
 }
 check(matches.length===1,'Missing or ambiguous checksum')
 return matches[0]
}
function minisign(key,bytes,hash,file,name){
 // Tauri wraps the entire minisign envelope in base64. Bind both the payload and trusted filename.
 const lines=Buffer.from(bytes.toString().trim(),'base64').toString().trimEnd().split(/\r?\n/)
 check(lines.length===4&&lines[0].startsWith('untrusted comment:')&&lines[2].startsWith('trusted comment: '))
 const packet=Buffer.from(lines[1],'base64'),pin=Buffer.from(key,'base64'),comment=lines[2].slice(17)
 check(packet.length===74&&packet.subarray(2,10).equals(pin.subarray(2,10))&&pin.subarray(0,2).toString()==='Ed')
 const pub=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),pin.subarray(10)]),type:'spki',format:'der'})
 const sig=packet.subarray(10),algorithm=packet.subarray(0,2).toString()
 check(algorithm==='ED'||algorithm==='Ed'&&file.size<=64*2**20,'Unsupported minisign format')
 check(verify(null,algorithm==='ED'?hash:readFileSync(file.path),pub,sig)&&
  verify(null,Buffer.concat([sig,Buffer.from(comment)]),pub,Buffer.from(lines[3],'base64')),'Invalid asset signature')
 const names=comment.split('\t').filter(s=>s.startsWith('file:'))
 check(names.length===1&&names[0]==='file:'+name,'Wrong signed filename')
}
async function hashFile(handle){
 const hash=createHash('sha256'),blake=createHash('blake2b512')
 for await(const chunk of handle.createReadStream({start:0,autoClose:false})){hash.update(chunk);blake.update(chunk)}
 return {sha:hash.digest('hex'),blake:blake.digest()}
}
const stamp=st=>[st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join(':')
const blob=/^[a-f0-9]{64}\.blob$/
export async function releaseCache(cfg,dir,{get=request,clock=Date.now}={}){
 await mkdir(dir,{recursive:true,mode:0o700})
 check((await lstat(dir)).isDirectory(),'Use a dedicated cache directory')
 const catalog=new Map(),files=new Map(),leases=new Map(),blocked=new Set(),proofs=new Map()
 let busy,used=0
 for(const name of await readdir(dir)){
  const path=join(dir,name),st=await lstat(path)
  check(st.isFile()&&st.nlink===1,'Unexpected file in download cache')
  if(/^[\w-]{43}\.part$/.test(name)){await unlink(path);continue}
  check(blob.test(name),'Use an empty, dedicated cache directory')
  files.set(name,{path,size:st.size,last:st.mtimeMs});used+=st.size
 }
 async function trim(need=0){
  for(const [key,f] of [...files].sort((a,b)=>a[1].last-b[1].last)){
   if(leases.has(key)||used+need<=cfg.cacheBytes&&clock()-f.last<cfg.ttlHours*3600000)continue
   await unlink(f.path);files.delete(key);used-=f.size
  }
  check(used+need<=cfg.cacheBytes,'Cache full',503)
 }
 async function install(a,expected,signature,p){
  const key=expected+'.blob',path=join(dir,key)
  let file=files.get(key)
  if(!file){
   await trim(a.size)
   const tmp=join(dir,token()+'.part')
   try{
    let length=0
    const hash=createHash('sha256'),blake=createHash('blake2b512')
    await pipeline(await get(a.browser_download_url),new Transform({transform(b,_,cb){
     length+=b.length
     if(length>a.size)return cb(new Problem('Oversized file'))
     hash.update(b);blake.update(b);cb(null,b)
    }}),createWriteStream(tmp,{flags:'wx',mode:0o600}))
    check(length===a.size&&hash.digest('hex')===expected,'Checksum mismatch')
    if(signature)minisign(p.minisign,signature,blake.digest(),{path:tmp,size:a.size},a.name)
    await rename(tmp,path)
   }finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e})}
   file={path,size:a.size,last:clock(),stamp:stamp(await lstat(path,{bigint:true}))}
   files.set(key,file);used+=a.size
  }else{
   const handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
   try{
    const st=await handle.stat({bigint:true})
    check(st.isFile()&&Number(st.size)===a.size)
    const hashes=await hashFile(handle)
    check(hashes.sha===expected,'Cached checksum mismatch')
    if(signature)minisign(p.minisign,signature,hashes.blake,file,a.name)
    file.stamp=stamp(st)
    file.last=clock()
   }catch(e){file.last=-Infinity;throw e}
   finally{await handle.close()}
  }
  return key
 }
 async function discover(p){
  const endpoint='https://api.github.com/repos/'+p.repo+'/releases/'+(p.tag?'tags/'+p.tag:'latest')
  const r=JSON.parse((await small(await get(endpoint,true),2**20)).toString()),tag=r.tag_name
  check(r.draft===false&&r.prerelease===!!p.prerelease&&tagPattern.test(tag)&&(!p.tag||p.tag===tag)&&Array.isArray(r.assets))
  const assets=new Map()
  for(const a of r.assets){
   check(!assets.has(a.name),'Duplicate release asset')
   assets.set(a.name,a)
  }
  function asset(name){
   const a=assets.get(name)
   check(a&&a.state==='uploaded'&&a.browser_download_url===releaseURL(p,tag,name),'Unexpected release URL')
   integer(a.size,1,cfg.maxFileBytes)
   return a
  }
  async function proof(name){
   const a=asset(name)
   check(a.size<=2**20)
   const hash=digest(a)
   // Polling counters must not repeatedly download unchanged signature/checksum assets.
   if(hash&&proofs.get(hash)?.length===a.size)return proofs.get(hash)
   const bytes=await small(await get(a.browser_download_url),a.size)
   check(bytes.length===a.size&&(!hash||sha(bytes)===hash),'Proof checksum mismatch')
   if(hash&&bytes.length<=32768){
    if(proofs.size>=128)proofs.delete(proofs.keys().next().value)
    proofs.set(hash,bytes)
   }
   return bytes
  }
  const manifest=p.manifest||['SHA256SUMS','SHA256SUMS.txt'].find(n=>assets.has(n))
  const sums=manifest&&await proof(manifest)
  if(p.publicKey||assets.has(manifest+'.sig')){
   check(p.publicKey&&sums&&verify('sha256',sums,p.publicKey,await proof(manifest+'.sig')),'Invalid signed manifest')
  }
  if(manifest)check(!assets.has(manifest+'.asc'),'Unsupported manifest signature')
  const items=[]
  for(const spec of p.assets){
   const name=spec.file.replace('{version}',tag.replace(/^v/,''))
   check(matchAsset(p,tag,name))
   const a=asset(name)
   const hashes=[digest(a)]
   if(sums)hashes.push(manifestDigest(sums,name))
   if(p.sidecars||assets.has(name+'.sha256'))hashes.push(manifestDigest(await proof(name+'.sha256'),name,true))
   const expected=hashes.find(Boolean)
   check(expected&&hashes.every(h=>!h||h===expected),'Missing or conflicting checksums')
   check(!assets.has(name+'.asc')&&!assets.has(name+'.minisig'),'Unsupported signature')
   const sig=(p.minisign||assets.has(name+'.sig'))&&await proof(name+'.sig')
   check(!sig||p.minisign,'Unpinned signature')
   const count=integer(a.download_count,0,Number.MAX_SAFE_INTEGER)
   const key=await install(a,expected,sig,p)
   items.push({product:p.id,version:tag,name,os:spec.os,size:a.size,sha:expected,key,count,
    verification:p.publicKey?'Signed manifest':sig?'Signed asset':'SHA-256',at:clock()})
  }
  return items
 }
 const id=(product,tag,name)=>[product,tag,name].join('/')
 async function sync(){
  const errors=[]
  await trim()
  for(const p of cfg.products){
   let rows=[]
   try{rows=await discover(p);blocked.delete(p.id)}
   catch(e){
    errors.push(p.id)
    if(e instanceof Problem&&e.status!==503)blocked.add(p.id)
   }
   // Fail closed on changed policy, withdrawn releases, or any failed verification.
   for(const [k,row] of catalog)if(row.product===p.id)catalog.delete(k)
   for(const row of rows)catalog.set(id(row.product,row.version,row.name),row)
  }
  const assets=[]
  for(const row of catalog.values()){
   if(files.has(row.key))assets.push(row)
   else if(!errors.includes(row.product))errors.push(row.product)
  }
  return {errors,assets,used,limit:cfg.cacheBytes,at:clock()}
 }
 async function acquire(product,tag,name){
  const p=cfg.products.find(x=>x.id===product)
  check(p&&matchAsset(p,tag,name),'Unknown file',404)
  check(!blocked.has(product),'Verification failed',503)
  const a=catalog.get(id(product,tag,name)),f=a&&files.get(a.key)
  const fallback=releaseURL(p,tag,name)
  if(!f||clock()-a.at>cfg.ttlHours*3600000)return {fallback}
  const key=a.key
  leases.set(key,(leases.get(key)||0)+1)
  let handle
  async function close(){
   try{await handle?.close()}finally{
    if(leases.get(key)===1)leases.delete(key)
    else leases.set(key,leases.get(key)-1)
   }
  }
  try{
   handle=await open(f.path,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
   const st=await handle.stat({bigint:true})
   check(st.isFile()&&st.nlink===1n&&stamp(st)===f.stamp,'Cache changed',503)
   f.last=clock()
   return {...a,handle,close,fallback}
  }catch(e){f.last=-Infinity;await close();throw e}
 }
 return {refresh:()=>busy??=sync().finally(()=>{busy=null}),acquire}
}
