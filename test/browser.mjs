import {chromium,firefox,webkit} from 'playwright-core'
import {createRequire} from 'node:module'
import {randomBytes} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import net from 'node:net'
import assert from 'node:assert/strict'
import {database} from '../src/store.mjs'
import {httpService,issueSetup} from '../src/server.mjs'
import {seed} from '../src/demo.mjs'
import {checkSites} from '../src/jobs.mjs'
import {reader} from '../src/reader.mjs'

if(process.platform==='win32'&&process.env.WS_ISOLATED_DESKTOP!=='1')throw Error('Use an isolated Windows desktop.')
const engine=process.env.WS_ENGINE||'chromium'
assert(['chromium','firefox','webkit'].includes(engine))
const driver={chromium,firefox,webkit}[engine]
const home=mkdtempSync(join(tmpdir(),'ws-'))
const output=process.env.WS_EVIDENCE
const log=[]
const emit=msg=>{log.push(msg);if(output)writeFileSync(join(output,'browser.json'),JSON.stringify(log,null,2));else console.log(msg)}
const failures=[]
const check=(result,name)=>{if(!result)failures.push(name)}
async function run(ctx,demo,fleet=false){
 const root=join(home,demo?'demo.sqlite':fleet?'fleet.sqlite':'main.sqlite')
 const opts={demo}
 const store=database(root,opts)
 if(demo)seed(store)
 const readerWorker=reader(root,opts)
 const code=issueSetup(store)
 if(fleet)for(let site=1;site<=22;site++){
   const limited=site>20
   store.add({host:'app'+site+'.example',mode:site<=19?'both':'logs',privacy:limited?'counts':'daily'})
   if(site===1){
     store.write({site,at:Date.now(),kind:'view',class:'likely',identitySource:'proxy',path:'/',country:'DE',
       device:'Desktop',browser:'Firefox',src:'Direct',visitor:'day-1',dedupe:'browser'})
   }
   store.set('nginx:'+site,JSON.stringify(['host'+site+'.log',limited?'status':'combined']))
   store.set('logs:'+site,JSON.stringify({state:'ok',at:Date.now()}))
   if(site!==20)store.write({site,kind:limited?'request':'document',at:Date.now(),class:limited?'unknown':'likely',
     visitor:limited?null:'day-'+site,path:'/docs',country:'DE',device:'Desktop',browser:'Firefox',src:'Direct / unknown',
     status:limited?503:200,dedupe:'one'})
 }
 const reserve=net.createServer()
 reserve.listen(0,'127.0.0.1');await once(reserve,'listening')
 const {port}=reserve.address();await new Promise(resolve=>reserve.close(resolve))
 const origin='http://127.0.0.1:'+port
 const catalog=join(home,'nginx.json')
 if(!demo)writeFileSync(catalog,JSON.stringify({version:1,sites:[
  {host:'alpha.example',log:'alpha.log',format:'combined'},
  {host:'status.example',log:'status.log',format:'status'},
  {host:'shared.example',reason:'shared'}
 ]}))
 const srv=httpService(store,{origin,readReport:readerWorker.read,catalog:demo?undefined:catalog})
 const prefix=process.env.WS_TEST_SUBPATH==='1'?'/tools/analytics':''
 const base=origin+prefix
 if(prefix)srv.prependListener('request',req=>{
   if(req.url.startsWith(prefix+'/'))req.url=req.url.slice(prefix.length)
   else req.url='/outside-mount'
 })
 srv.listen(port,'127.0.0.1');await once(srv,'listening')
 const page=await ctx.newPage()
 page.setDefaultTimeout(12000)
 const requestIssues=[]
 await page.route('**/*',r=>{
   const target=new URL(r.request().url())
   if(target.origin!==origin||!target.pathname.startsWith(prefix+'/')){requestIssues.push('outside mount');return r.abort()}
   return r.continue()
 })
 page.on('pageerror',e=>requestIssues.push(e.name+' '+e.message.slice(0,90)))
 page.on('response',r=>{if(r.status()>=400&&!([401,403].includes(r.status())))requestIssues.push('HTTP '+r.status())})
 const button=act=>page.locator('[data-act="'+act+'"]:visible').first()
 const click=async act=>button(act).click()
 const field=name=>page.locator('input[name="'+name+'"]:visible').first()
 // WebKit's automatic scroll-before-click can move the document under a fixed popover.
 // Wait for the real menu to settle, then hit-test the visible target inside the page.
 const clickVisibleItem=async item=>{
   await item.waitFor()
   const {x,y}=await item.evaluate(async el=>{
     const panel=el.closest('.dropdown')
     await Promise.allSettled(panel.getAnimations().map(animation=>animation.finished))
     const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2
     if(!el.contains(document.elementFromPoint(x,y)))throw Error('Menu item is clipped or obstructed')
     return {x,y}
   })
   await page.mouse.click(x,y)
 }
 const submit=async()=>{
   const el=page.locator('form:visible button[type=submit],#account button').first()
   if(await el.evaluate(b=>!!b.closest('.dropdown')))await clickVisibleItem(el)
   else await el.click()
 }
 const idle=async()=>{await page.waitForFunction(()=>!document.querySelector('#report[aria-busy]')&&!document.querySelector('dialog[open]'))}
 const axe=async label=>{
   // Check the settled controls, including the dialog and any content transition.
   await page.evaluate(()=>Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished)).then(()=>{}))
   const v=await page.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})
    return r.violations.map(x=>({id:x.id,n:x.nodes.length,target:x.nodes[0].target.join(' '),why:x.nodes[0].failureSummary.slice(0,180)}))})
   emit({axe:label,violations:v})
   if(v.length)failures.push(label+' accessibility')
 }
 const audit=async label=>{
   const state=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,
     broken:/undefined|NaN|Infinity|Report unavailable/.test(document.querySelector('main').innerText),
     unnamed:[...document.querySelectorAll('button')].some(b=>b.getClientRects().length&&!b.getAttribute('aria-label')&&!b.textContent.trim())}))
   if(state.overflow>1||state.broken||state.unnamed){emit({label,state});failures.push(label)}
 }
 try{
   await page.goto(base+'/')
   // Inject the accessibility evaluator through the test harness, independently of the app CSP.
   if(!await page.evaluate(()=>!!window.axe)){
     const {readFileSync}=await import('node:fs')
     await page.evaluate(readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'),'utf8'))
   }
   await page.locator('#account').waitFor()
   if(!demo)await axe('setup')
   await field('code').focus()
   await field('code').fill(code)
   await page.keyboard.press('Tab')
   assert.equal(await page.evaluate(()=>document.activeElement.name),'login')
   await field('login').fill('example_owner')
   const password=randomBytes(20).toString('hex')
   await field('password').fill(password)
   await page.keyboard.press('Enter')
   await page.locator('main h1').waitFor()
   await idle()
   await page.waitForTimeout(450)
   if(fleet){
     await page.locator('#trend').waitFor()
     assert.equal(await page.locator('.heroNum').innerText(),'21')
     assert.equal(await page.locator('#body button[data-act^="site:"]').count(),22)
     assert.equal(await page.locator('.smallmetric').count(),3)
     await click('metric:3')
     assert.equal(await page.locator('.heroNum').innerText(),'2')
     await audit('fleet');await axe('fleet')
     await click('audienceSource:browser');await idle()
     assert.equal(await page.locator('#body button[data-act^="site:"]').count(),19)
     assert.equal(await page.locator('.heroNum').innerText(),'1')
     await page.setViewportSize({width:390,height:800})
     await audit('mobile browser overview');await axe('mobile browser overview')
     await click('audienceSource:logs');await idle()
     await page.setViewportSize({width:1366,height:930})
     assert.equal(await page.locator('.heroNum').innerText(),'21')
     await click('site:22');await idle()
     assert.equal(await page.locator('.heroNum').innerText(),'1')
     await page.getByText(/HTTP counts only/).waitFor()
     await click('sites');await clickVisibleItem(button('site:1'));await idle()
     assert.equal(await button('metrics').innerText(),'Est. visitor-days')
     let reports=0
     page.on('request',req=>{if(req.url().includes('/api/v1/report?'))reports++})
     await click('go:settings');await idle()
     await page.getByText('Web-Stats health').waitFor()
     await page.getByText(/Last pageview/).first().waitFor()
     await click('diagnostics');await idle()
     assert.equal(reports,0)
     await page.setViewportSize({width:390,height:800})
     await audit('mobile health');await axe('mobile health')
     assert.deepEqual(requestIssues,[])
     emit('PASS fleet start, mixed privacy, count-only metrics, site switch and owner diagnostics')
     return
   }
   if(!demo){
     await page.getByText('Connect your first website').waitFor()
     await click('add');await field('host').fill('https://hello.example/')
     await axe('connect')
     await page.locator('.setup-options summary').first().click()
     assert(await page.locator('.setup-options').first().evaluate(el=>el.open),'Clicking Collection should reveal source and privacy choices')
     await page.locator('[name=mode]').selectOption('both')
     assert.match(await page.locator('#setup-mode').textContent(),/Script \+ logs/)
     await page.locator('.setup-options summary').last().click()
     await field('campaigns').fill('winter')
     await submit()
     await page.getByText('Collect from hello.example').waitFor()
     const signalsPanel=page.locator('#signals')
     await page.getByRole('button',{name:'Enable checks'}).waitFor()
     assert.equal(await signalsPanel.getByText('Waiting for data').count(),2)
     await axe('script and checks')
     await page.getByText('Check settings',{exact:true}).click()
     await field('path').fill('/health')
     await page.getByRole('button',{name:'Enable checks'}).click()
     await page.getByRole('button',{name:'Pause checks'}).waitFor()
     assert.equal(store.meta('probe:1'),'pending')
     const destinations=[]
     await checkSites(store,[],Date.now(),async(host,path)=>{
       destinations.push([host,path])
       return {code:204,ms:82}
     })
     assert.deepEqual(destinations,[['hello.example','/health']])
     await signalsPanel.getByText('HTTP 204 · 82 ms').waitFor()
     assert.equal(await signalsPanel.getByText('Waiting for data').count(),2)
     await click('close');await idle()
     await page.getByText('No qualifying views yet').waitFor()
     await click('go:settings');await idle()
     await page.getByText('Account',{exact:true}).waitFor()
     await click('coverage:1')
     await page.locator('[data-form=coverage] [type=checkbox]').check()
     await submit();await idle()
     assert.equal(store.db.prepare('SELECT count(*) n FROM coverage').get().n,1)
     await click('config:1')
     await field('goal').fill('signup')
     await submit();await idle()
     assert.equal(store.site(1).definitions.length,2)
     await click('go:overview');await idle()
     await page.locator('#definition').selectOption('1')
     await idle()
     await page.keyboard.press('Control+k')
     await page.locator('#query').fill('Monitor production');await page.keyboard.press('Enter')
     await click('uptime:1')
     await page.getByRole('button',{name:'Pause checks'}).click()
     await page.getByRole('button',{name:'Resume checks'}).click()
     await page.getByRole('button',{name:'Pause checks'}).waitFor()
     await click('connected:1');await idle()
     await page.getByRole('heading',{name:'Monitor production'}).waitFor()
     await page.locator('.probe-info summary').click()
     await click('maintenance')
     const next=new Date(Date.now()+3600000).toISOString().slice(0,16)
     await field('start').fill(next)
     await field('end').fill(new Date(Date.now()+7200000).toISOString().slice(0,16))
     await submit();await idle()
     assert.equal(store.db.prepare('SELECT count(*) n FROM maintenance').get().n,1)
     await page.locator('.probe-info summary').click()
     await click('cancelmaint:1');await submit();await idle()
     assert.equal(store.db.prepare('SELECT count(*) n FROM maintenance').get().n,0)
     await click('go:settings');await idle()
     await click('access');await page.getByText('Manage access').waitFor()
     await click('token');await submit()
     await page.locator('#overlay[data-kind=credential] pre').waitFor()
     await click('close');await idle()
     await page.waitForFunction(()=>!document.querySelector('#overlay pre'))
     // A one-time secret cannot outlive the session in which it was requested.
     await page.route(base+'/api/v1/tokens',async route=>{
       const response=await route.fetch()
       store.db.exec('DELETE FROM sessions')
       await route.fulfill({response})
     },{times:1})
     await click('access');await click('token');await submit()
     await page.locator('#account').waitFor()
     await page.waitForTimeout(250)
     assert.equal(await page.locator('#overlay pre,dialog[open]').count(),0)
     assert.equal(store.db.prepare('SELECT count(*) n FROM tokens').get().n,2)
     await field('login').fill('example_owner')
     await field('password').fill(password)
     await submit()
     await page.getByText('No qualifying views yet').waitFor()
     await click('go:settings');await idle()
     await page.setViewportSize({width:390,height:800})
     await click('add')
     await field('host').fill('store.example')
     await page.keyboard.press('Enter')
     await page.getByText('Collect from store.example').waitFor()
     await signalsPanel.getByText('Waiting for data').waitFor()
     assert.equal(store.site(2).mode,'browser')
     assert.equal(store.site(2).privacy,'counts')
     assert.equal(await page.locator('#overlay').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
     await axe('mobile setup')
     await page.emulateMedia({colorScheme:'dark'})
     await axe('mobile setup dark')
     await page.emulateMedia({colorScheme:'light'})
     // Exercise both clipboard results without touching the user's system clipboard.
     await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
       async writeText(text){window.copied=text}
     }}))
     await click('copy-script')
     const copied=await page.evaluate(()=>window.copied)
     assert.equal(copied,await page.locator('#install-code').textContent())
     assert(copied.includes('data-site="2"')&&copied.includes(base+'/tracker.js')&&!copied.includes('token'))
     await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}))
     await click('copy-script')
     assert.equal(await page.evaluate(()=>getSelection().toString()),copied)
     const observed=await fetch(base+'/collect/2',{method:'POST',headers:{Origin:'https://store.example','User-Agent':'Mozilla/5.0 Chrome/135','Content-Type':'text/plain'},
       body:JSON.stringify({id:randomBytes(16).toString('hex'),kind:'view',path:'/'})})
     assert.equal(observed.status,204)
     await signalsPanel.getByText(/Received ·/).waitFor()
     assert.equal(store.db.prepare('SELECT count(*) n FROM coverage WHERE site=2').get().n,0)
     await click('connected:2');await idle()
     await page.locator('#trend').waitFor()
     await page.setViewportSize({width:1366,height:930})
     emit('PASS domain-only setup, explicit checks, independent automatic verification, script copy and selection fallback')
     await click('go:settings');await idle()
     await click('nginx')
     const list=page.locator('[data-form="nginx"]')
     await list.waitFor()
     assert.equal(await list.locator('[name=hosts]').count(),2)
     await list.locator('[name=hosts]').first().check()
     assert(await page.locator('#nginx-all').evaluate(el=>el.indeterminate))
     await page.locator('#nginx-all').focus()
     await page.keyboard.press('Space')
     assert.equal(await list.locator('[name=hosts]:checked').count(),2)
     await list.locator('[name=privacy]').selectOption('daily')
     await page.setViewportSize({width:390,height:800})
     await list.locator('summary').click()
     await list.getByText('Needs a separate log').waitFor()
     await axe('nginx discovery')
     assert(await page.locator('#overlay').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
     await submit();await idle()
     assert.equal(store.site(3).privacy,'daily')
     assert.equal(store.site(4).privacy,'counts')
     await click('nginx')
     await page.getByText('0 available · 2 connected').waitFor()
     await page.keyboard.press('Escape');await idle()
     await page.setViewportSize({width:1366,height:930})
     emit('PASS keyboard multi-select, restricted shared site, anonymous mode and mobile discovery')
     await click('logout');await page.locator('#account').waitFor()
     emit('PASS credential display, clearing on close and interrupted session during issuance')
     emit('PASS owner bootstrap, empty workspace, onboarding, access and sign-out')
     const client=await ctx.newPage(),signals=[]
     try{
       const tracker=await (await fetch(base+'/tracker.js')).text()
       await client.route('**/*',async route=>{
         const req=route.request()
         if(req.url()==='https://hello.example/products/hidden?private=1&utm_campaign=winter'){
           return route.fulfill({contentType:'text/html',body:'<script defer src="https://stats.example/tracker.js" data-site="1" data-routes="/products/:id,/pricing" data-events="signup" data-campaigns="winter" data-spa data-vitals data-errors></script>'})
         }
         if(req.url()==='https://stats.example/tracker.js')return route.fulfill({contentType:'text/javascript',body:tracker})
         if(req.url()==='https://stats.example/collect/1'&&req.method()==='POST'){
           const headers=await req.allHeaders()
           signals.push({data:JSON.parse(req.postData()),origin:headers.origin,ref:headers.referer,cookie:headers.cookie})
           return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'https://hello.example'}})
         }
         return route.abort()
       })
       await client.goto('https://hello.example/products/hidden?private=1&utm_campaign=winter')
       await client.evaluate(()=>{history.pushState({},'', '/pricing');window.webStats('signup')})
       await client.waitForTimeout(450)
       const views=signals.filter(x=>x.data.kind==='view')
       assert.deepEqual(views.map(x=>x.data.path).sort(),['/pricing','/products/:id'])
       assert(signals.some(x=>x.data.name==='signup'))
       assert.equal(views.find(x=>x.data.path==='/products/:id').data.campaign,'winter')
       for(const x of signals){
         assert.equal(x.origin,'https://hello.example')
         assert(!x.ref&&!x.cookie)
       }
       assert(!/hidden|private=/.test(JSON.stringify(signals)))
       emit('PASS browser tracker on intercepted synthetic origins')
       const journeyScript=readFileSync(new URL('../web/journey.js',import.meta.url),'utf8')
       const events=[]
       const sample={host:'products.example',origin:'https://files.example',sources:{reddit:['reddit.com']},
        products:[{id:'tool',path:'/tool/',repo:'owner/tool',assets:[{file:'tool-{version}.zip'}]}],campaigns:['launch'],delivery:true,estimates:true}
       await client.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url())
        if(url.origin==='https://products.example'){
         if(url.pathname==='/tag.js')return route.fulfill({contentType:'text/javascript',body:journeyScript+'\ntrackDistribution('+JSON.stringify(sample)+')'})
         return route.fulfill({contentType:'text/html',body:`<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src https://files.example">
          <script defer src="/tag.js"></script><a href="/tool/">Product</a><div id="demo"><button>Play</button></div>
          <div data-agent-setup><button class="agent-copy">Copy</button></div>
          <a href="https://github.com/owner/tool/releases/download/v1.2.3/tool-1.2.3.zip">Download</a>`})
        }
        if(url.origin==='https://files.example'&&url.pathname==='/events'){
         const h=await req.allHeaders()
         assert(!h.referer&&!h.cookie)
         events.push(JSON.parse(req.postData()))
         return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'https://products.example'}})
        }
        if(url.origin==='https://files.example'&&url.pathname==='/files/tool/v1.2.3/tool-1.2.3.zip'){
         assert.equal(url.searchParams.get('t'),events.at(-1).ticket)
         return route.fulfill({body:'synthetic',headers:{'Content-Disposition':'attachment; filename="sample.zip"'}})
        }
        return route.abort()
       })
       await client.goto('https://products.example/?utm_source=reddit&utm_campaign=launch&utm_medium=organic')
       await client.getByText('Product',{exact:true}).click()
       await client.getByText('Play',{exact:true}).click()
       await client.evaluate(()=>document.querySelector('.agent-copy').setAttribute('data-copied',''))
       const [delivery]=await Promise.all([client.waitForEvent('download',{timeout:7000}),client.getByText('Download',{exact:true}).click()])
       assert.equal(readFileSync(await delivery.path(),'utf8'),'synthetic')
       assert.deepEqual(events.map(e=>e.action),['view','view','demo','copy','click'])
       assert.equal(new Set(events.map(e=>e.journey)).size,1)
       assert.equal(events[0].campaign,'launch')
       emit('PASS synthetic marketing journey, CSP, demo, successful copy and ticketed file handoff')
     }finally{await client.close()}
   }else{
     const nav=async screen=>{
       await page.keyboard.press('Control+k')
       await page.locator('#query').fill(screen)
       await page.keyboard.press('Enter')
       await page.waitForFunction(v=>document.querySelector('main h1')?.textContent===v,screen)
       await idle()
       await page.waitForTimeout(350)
     }
     const screenshot=async name=>{if(output&&process.env.WS_CAPTURE==='1')await page.screenshot({path:join(output,name+'.png'),fullPage:true,animations:'disabled'})}
     await page.getByText('Est. visitor-days',{exact:true}).first().waitFor()
     await audit('overview');await axe('overview-light')
     await screenshot('overview')
     await click('theme')
     await page.waitForFunction(()=>!document.documentElement.classList.contains('theme-shift')&&
       !document.getAnimations().some(a=>a.playState==='running'&&a.effect?.getTiming().iterations!==Infinity))
     await axe('overview-dark')
     await screenshot('dark')
     for(const key of ['sites','dates','filter','export','nav:overview','nav:0','nav:1','nav:2']){
       await click(key)
       const pos=await button(key).evaluate(async b=>{
         const p=document.getElementById(b.getAttribute('aria-controls'))
         // WebKit can install the starting style a frame after opening a popover.
         // Flush layout and check its painted state, even when getAnimations() is initially empty.
         const started=performance.now()
         const initial=p.getBoundingClientRect().top-b.getBoundingClientRect().bottom
         let settled=0
         do{
           await new Promise(requestAnimationFrame)
           const style=getComputedStyle(p)
           const still=style.opacity==='1'&&['none','0px','0px 0px'].includes(style.translate)&&!p.getAnimations().some(a=>a.playState==='running')
           settled=still?settled+1:0
         }while(settled<3&&performance.now()-started<1200)
         const rect=p.getBoundingClientRect()
         return {initial,gap:rect.top-b.getBoundingClientRect().bottom,visible:rect.width>0&&rect.left>=0&&rect.right<=innerWidth,settled:settled===3}
       })
       if(key==='sites')emit({siteMenu:pos})
       check(pos.settled&&Math.abs(pos.gap-6)<1&&pos.visible,'position '+key+' '+JSON.stringify(pos))
       if(key==='sites')check(!await page.locator('#site-menu [data-act="add"]').count(),'demo add disabled')
       await page.keyboard.press('Escape')
       await page.waitForTimeout(180)
       check(await button(key).evaluate(el=>document.activeElement===el&&el.getAttribute('aria-expanded')==='false'),'focus return '+key)
     }
     await click('dates');await clickVisibleItem(button('range:7'));await idle()
     await click('chart:table');assert.equal(await page.locator('.panel tbody tr').count(),7)
     await click('dates');await clickVisibleItem(button('range:30'));await idle()
     await click('metric:1');await click('chart:bar');await click('chart:table')
     assert.equal(await page.locator('.panel tbody tr').count(),30)
     await click('chart:line')
     await click('filter');await page.locator('[name=dim]').selectOption('device')
     await page.locator('[name=val]').selectOption('Mobile')
     await submit()
     await button('remove:device').waitFor();await click('clear');await idle()
     for(const format of ['json','csv']){
       await click('export')
       const action=button('save:'+format)
       await action.waitFor()
       const [download]=await Promise.all([page.waitForEvent('download'),clickVisibleItem(action)])
       assert(download.suggestedFilename().endsWith('.'+format))
       await action.waitFor({state:'hidden'})
       const {readFileSync}=await import('node:fs')
       const text=readFileSync(await download.path(),'utf8')
       assert(text.includes('forma.example'))
       if(format==='json')assert(JSON.parse(text).stats.views>0)
     }
     for(const [key,format] of [['Enter','csv'],['Space','json']]){
       await button('export').focus()
       await page.keyboard.press(format==='csv'?'ArrowDown':'ArrowUp')
       assert(await button('save:'+format).evaluate(a=>document.activeElement===a))
       const [d]=await Promise.all([page.waitForEvent('download'),page.keyboard.press(key)])
       assert(d.suggestedFilename().endsWith('.'+format))
       assert.equal(await d.failure(),null)
       await button('save:'+format).waitFor({state:'hidden'})
     }
     await nav('Downloads')
     await page.locator('#dl-product').waitFor()
     await audit('downloads');await axe('downloads')
     const beforeExclusion=await page.locator('.dl-highlight strong').innerText()
     await page.locator('[data-dl="exclude"]').click()
     assert.notEqual(await page.locator('.dl-highlight strong').innerText(),beforeExclusion)
     await page.locator('[data-dl="reset"]').click()
     assert.equal(await page.locator('.dl-highlight strong').innerText(),beforeExclusion)
     await page.locator('[data-dl="interval:week"]').click()
     assert(await page.locator('.dl-plot button').count()<=6)
     await page.locator('[data-dl="interval:month"]').click()
     assert(await page.locator('.dl-plot button').count()<=3)
     await page.locator('[data-dl="table"]').click()
     await page.getByRole('table',{name:'Trend by period'}).waitFor()
     await page.locator('[data-dl="point:0"]').click()
     await page.locator('[data-dl="reset"]').click()
     await page.locator('#dl-by').selectOption('country')
     await page.locator('.dl-drill').first().click()
     await page.locator('[data-dl="reset"]').click()
     await page.locator('#dl-product').selectOption('costwire')
     await page.locator('[data-dl="campaign"]').click()
     await page.locator('#dl-source').selectOption('hackernews')
     assert.match(await page.locator('#dl-url').inputValue(),/\/costwire\/\?utm_source=hackernews&/i)
     await axe('campaign link')
     await page.locator('[data-dl="clear:product"]').click()
     emit('PASS download reports, calendar groups, comparison table, period and country drill-downs, campaign URL')
     await nav('Monitor production');await screenshot('monitor');await axe('monitor')
     await page.getByText('Daily verification',{exact:true}).click()
     await page.getByRole('table',{name:'Today’s audit'}).waitFor()
     await page.getByText('Weekly reports',{exact:true}).click()
     await axe('monitor-details')
     await nav('Performance & errors');await axe('investigation')
     await nav('Pages');await axe('categories')
     await nav('Monitor production')
     await click('deployDays:3');await idle()
     await nav('Alerts');await click('ack:'+store.db.prepare('SELECT id FROM incidents WHERE recovered IS NULL AND site=1').get().id);await idle()
     await page.setViewportSize({width:390,height:850})
     for(const title of ['Overview','Live traffic','Pages','Sources','Audience','Bot traffic','Events & goals','Funnels','Downloads','Monitor production','Performance & errors','Alerts','Costs','Settings']){
       await nav(title)
       await audit(title)
       if(title==='Overview'){await screenshot('mobile');await axe('mobile')}
       if(title==='Downloads'){await axe('mobile downloads');await page.locator('[data-dl="campaign"]').click();await audit('mobile campaign')}
     }
     await page.emulateMedia({reducedMotion:'reduce'})
     await nav('Overview')
     await page.setViewportSize({width:683,height:465})
     await audit('half width')
     if(engine==='chromium'){
       await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'})
       await audit('forced colors')
       await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'})
     }
     await page.locator('#trend').focus()
     await page.keyboard.press('Home')
     assert.equal(await page.locator('#trend').getAttribute('aria-valuenow'),'1')
     await page.keyboard.press('End')
     assert.equal(await page.locator('#trend').getAttribute('aria-valuenow'),'30')
     await page.keyboard.press('Enter')
     await page.locator('#pointdate').waitFor()
     await page.keyboard.press('Escape')
     await idle()
     emit('PASS demo navigation, dropdowns, filters, metric views, keyboard, reduced motion, CSV and JSON downloads and phone layout')
   }
   if(requestIssues.length){emit({requestIssues});failures.push('script or network')}
 }finally{
   await page.close()
   srv.closeAllConnections();await new Promise(resolve=>srv.close(resolve))
   await readerWorker.close();store.close()
 }
}
let browser
try{
 const binary=process.env.WS_BROWSER||driver.executablePath()
 assert(existsSync(binary),'Missing preinstalled browser')
 browser=await driver.launch({headless:true,executablePath:binary,args:engine==='chromium'?['--disable-background-networking','--disable-sync','--no-first-run']:[]})
 emit({engine,version:browser.version()})
 for(const [demo,fleet] of [[false,true],[false,false],[true,false]]){
  const ctx=await browser.newContext({viewport:{width:1366,height:930},colorScheme:'light',reducedMotion:'no-preference'})
  try{await run(ctx,demo,fleet)}finally{await ctx.close()}
 }
 if(failures.length)throw Error(failures.join(', '))
 emit('PASS')
}catch(e){
 emit({failure:e.message.split('\n')[0].replace(/([A-Za-z]:\\)[^ ]*/g,'[path]').slice(0,185),stage:e.stack.split('\n').filter(x=>x.includes('browser.mjs:')).map(x=>x.split('browser.mjs:').at(-1))})
 process.exitCode=1
}finally{
 await browser?.close()
 rmSync(home,{recursive:true,force:true})
}
