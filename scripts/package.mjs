import {readFileSync,lstatSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname,join,resolve} from 'node:path'
import {createHash,createPublicKey} from 'node:crypto'
import assert from 'node:assert/strict'

const base=fileURLToPath(new URL('../',import.meta.url))
const allowed=[
 'src/downloads.mjs','src/delivery.mjs','src/releases.mjs','src/download-demo.mjs',
 'web/downloads.js','web/downloads.css','web/journey.js','distribution.example.json',
 'scripts/pages.mjs','scripts/preview.mjs','test/distribution.test.mjs','test/journey.test.mjs','docs/DISTRIBUTION.md',
 'src/insights.mjs','test/insights.test.mjs','scripts/observer.mjs',
 'scripts/country.py','src/geo.mjs',
 '.gitignore','.dockerignore','Dockerfile','compose.yaml','compose.image.yaml','compose.sources.yaml','compose.nginx.yaml','collector.example.json',
 'package.json','package-lock.json','README.md','LICENSE','NOTICE','RELEASE-KEY.pem','CHANGELOG.md','SECURITY.md','THIRD-PARTY-NOTICES.md',
 'docs/API.md','docs/openapi.json','docs/OPERATIONS.md','docs/MEASUREMENTS.md','docs/VALIDATION.md',
 'docs/images/overview.png','docs/images/dark.png','docs/images/mobile.png','docs/images/monitor.png',
 'src/core.mjs','src/collect.mjs','src/costs.mjs','src/demo.mjs','src/monitor.mjs','src/reports.mjs',
 'src/reader.mjs','src/check.mjs','src/jobs.mjs','src/nginx.mjs','src/notifications.mjs','src/server.mjs','src/store.mjs','src/cli.mjs',
 'web/index.html','web/ui.js','web/style.css','web/tracker.js',
 'test/release.test.mjs','test/measurement.test.mjs','test/nginx.test.mjs','test/service.test.mjs','test/tracker.test.mjs','test/browser.mjs',
 'scripts/package.mjs','scripts/container.mjs','scripts/load.mjs','scripts/benchmark.mjs','scripts/smoke.mjs'
]
const checks=[]
const input=allowed.map(name=>{
 const parts=name.split('/')
 let path=base
 for(const part of parts){
   path=join(path,part)
   assert(!lstatSync(path).isSymbolicLink(),'Refusing links')
 }
 assert(lstatSync(path).isFile(),'Only regular files can be packaged')
 const content=readFileSync(path)
 if(name==='RELEASE-KEY.pem'){
   assert(/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\r?\n?$/.test(content.toString()),'Use only the public signing key')
   const der=createPublicKey(content).export({type:'spki',format:'der'})
   assert.equal(createHash('sha256').update(der).digest('hex'),'3c735b56f67150f9fd86429eb52dd82b09af37c59e81fc9aa9f1a64fbf35882f','Unexpected release key fingerprint')
 }
 if(name.endsWith('.png')){
  assert.equal(content.toString('hex',0,8),'89504e470d0a1a0a')
 }else{
  const text=content.toString('utf8')
  assert(!/-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|secret)\s*[:=]\s*['"][A-Za-z0-9_-]{16,}['"]|[A-Za-z]:\\Users\\|file:\/\/\/[A-Z]:/i.test(text),'Check '+name)
 }
 checks.push(createHash('sha256').update(content).digest('hex')+'  '+name)
 return [name,content]
})
const lock=JSON.parse(readFileSync(join(base,'package-lock.json')))
const dependencies=Object.entries(lock.packages).filter(([name])=>name).map(([name,p])=>{
 assert(p.resolved.startsWith('https://registry.npmjs.org/')&&p.integrity.startsWith('sha512-'))
 return {name:name.slice(13),version:p.version,license:p.license,development:!!p.dev,integrity:p.integrity,url:p.resolved}
})
const sbom=JSON.stringify({name:lock.name,version:lock.version,dependencies},null,2)+'\n'
checks.push(createHash('sha256').update(sbom).digest('hex')+'  DEPENDENCIES.json')
const docker=readFileSync(join(base,'Dockerfile'),'utf8')
const images=Array.from(docker.matchAll(/^FROM (\S+@sha256:[a-f0-9]{64}) AS (?:base|runtime)\s*$/gm),m=>m[1])
assert.equal(images.length,2,'Pin the Node and operating system images by digest')
const components=dependencies.map(d=>({
 type:'library',name:d.name,version:d.version,scope:d.development?'excluded':'required',
 'bom-ref':'pkg:npm/'+d.name+'@'+d.version,purl:'pkg:npm/'+d.name+'@'+d.version,
 hashes:[{alg:'SHA-512',content:Buffer.from(d.integrity.slice(7),'base64').toString('hex')}],
 licenses:[{license:{id:d.license}}]
}))
const inventory=JSON.stringify({bomFormat:'CycloneDX',specVersion:'1.6',version:1,
 metadata:{component:{type:'application',name:lock.name,version:lock.version,licenses:[{license:{id:lock.packages[''].license}}]}},
 components:[...components,...images.map(image=>({type:'container',name:image.split(':')[0],version:image.split(':')[1].split('@')[0],
   hashes:[{alg:'SHA-256',content:image.split('@sha256:')[1]}]})),
   ...['Geist','Geist Mono'].map(name=>({type:'data',name,version:'5.3.1',licenses:[{license:{id:'OFL-1.1'}}]}))]},null,2)+'\n'
checks.push(createHash('sha256').update(inventory).digest('hex')+'  sbom.cdx.json')
if(process.argv[2]){
 const dest=resolve(process.argv[2])
 assert(!existsSync(dest),'Use a new empty destination')
 mkdirSync(dest)
 for(const [name,content] of input){
  mkdirSync(dirname(join(dest,name)),{recursive:true})
  writeFileSync(join(dest,name),content,{flag:'wx'})
 }
 writeFileSync(join(dest,'DEPENDENCIES.json'),sbom,{flag:'wx'})
 writeFileSync(join(dest,'sbom.cdx.json'),inventory,{flag:'wx'})
 writeFileSync(join(dest,'SHA256SUMS'),checks.join('\n')+'\n',{flag:'wx'})
}
console.log('Verified '+allowed.length+' source files and '+dependencies.length+' locked packages.')
