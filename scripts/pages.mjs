import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync,lstatSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {publicConfig,configuration} from '../src/releases.mjs'
import {settings,requireThat} from '../src/core.mjs'

const [profile,input,output,...flags]=process.argv.slice(2)
requireThat(profile&&input&&output&&flags.every(a=>['--delivery','--estimates'].includes(a)),
 'Supply a profile, a local Pages source directory and a NEW overlay directory.')
const raw=JSON.parse(readFileSync(profile,'utf8')),cfg=configuration(raw)
const config={...publicConfig(cfg),campaigns:settings({campaigns:raw.campaigns}).campaigns,
 estimates:flags.includes('--estimates'),delivery:flags.includes('--delivery')}
const root=resolve(input),dest=resolve(output)
requireThat(!existsSync(dest)&&!existsSync(join(root,'web-stats-journey.js')),'Use a new destination and unmodified source.')
const files=new Map()
function stage(path,p){
 const file=join(root,path,'index.html')
 requireThat(lstatSync(file).isFile())
 let html=readFileSync(file,'utf8')
 requireThat(html.includes('</head>')&&!html.includes('web-stats-journey.js'),'Unexpected template')
 const nl=html.includes('\r\n')?'\r\n':'\n'
 if(/Content-Security-Policy/i.test(html)){
  requireThat(/connect-src [^";]+/.test(html),'Review CSP manually.')
  html=html.replace(/connect-src ([^";]+)/,(_,v)=>'connect-src '+(v.trim()==="'none'"?'':v.trim()+' ')+config.origin)
 }
 html=html.replace('</head>','  <script defer fetchpriority="low" referrerpolicy="no-referrer" src="/web-stats-journey.js"></script>'+nl+'</head>')
 if(p&&config.delivery&&p.tag&&!html.includes('/releases/download/'+p.tag+'/'+p.assets[0].file.replace('{version}',p.tag.slice(1)))){
  const tagURL='https://github.com/'+p.repo+'/releases/tag/'+p.tag
  requireThat(html.includes('href="'+tagURL+'"')&&html.includes('</main>'),'Review version-specific download choices.')
  const choices=p.assets.map(a=>{
   const name=a.file.replace('{version}',p.tag.replace(/^v/,''))
   return '<li><a href="https://github.com/'+p.repo+'/releases/download/'+p.tag+'/'+name+'">'+name+'</a></li>'
  })
  html=html.replace('</main>','<details><summary>Download individual files · '+p.tag+'</summary><ul>'+choices.join(nl)+
    '</ul><a href="'+tagURL+'" data-ws-direct>All files and verification on GitHub</a></details>'+nl+'</main>')
 }
 files.set(join(path,'index.html'),html)
}
stage('')
for(const path of raw.landings||[]){
 requireThat(/^\/(?:[a-z0-9_-]+\/)+$/.test(path))
 stage(path.slice(1))
}
function demos(path){
 if(!existsSync(join(root,path)))return
 requireThat(lstatSync(join(root,path)).isDirectory())
 for(const e of readdirSync(join(root,path),{withFileTypes:true})){
  if(e.name==='index.html')stage(path)
  else if(e.isDirectory())demos(join(path,e.name))
 }
}
for(const p of cfg.products){
 const path=p.path.slice(1)
 stage(path,p);demos(join(path,'demo'))
}
files.set('web-stats-journey.js',readFileSync(new URL('../web/journey.js',import.meta.url),'utf8')+
 '\ntrackDistribution('+JSON.stringify(config)+')\n')
mkdirSync(dest)
for(const [path,content] of files){
 const target=join(dest,path)
 mkdirSync(dirname(target),{recursive:true})
 writeFileSync(target,content,{flag:'wx'})
}
console.log('Staged '+(files.size-1)+' HTML files and one script. Source unchanged. No publication.')
