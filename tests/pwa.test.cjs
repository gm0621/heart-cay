const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {chromium,webkit}=require('playwright')
const {start}=require('./preview.cjs')
const read=p=>readFileSync(join(__dirname,'..',p))

test('relative install manifest, maskable and Apple icons, shell stamp',()=>{
 const manifest=JSON.parse(read('manifest.webmanifest'))
 for(const name of ['id','start_url','scope'])assert.equal(manifest[name],'./')
 assert.equal(manifest.display,'standalone')
 assert.equal(manifest.short_name,'心嶼')
 assert.ok(manifest.icons.some(i=>i.purpose==='maskable'))
 for(const n of [180,192,512]){
  const png=read('icons/heart-'+n+'.png')
  assert.equal(png.readUInt32BE(16),n)
  assert.equal(png.readUInt32BE(20),n)
  if(n!==180)assert.ok(manifest.icons.some(i=>i.sizes===n+'x'+n&&i.purpose==='any'))
 }
 require('node:child_process').execFileSync(process.execPath,[join(__dirname,'version-shell.cjs'),'--check'])
})

for(const engine of [chromium,webkit])test('Heart Cay PWA · '+engine.name(),async t=>{
 const fixture=await start()
 t.after(fixture.close)
 const browser=await engine.launch({headless:true})
 t.after(()=>browser.close())
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
 const url=fixture.url+'/heart-cay/'
 const page=await ctx.newPage(),errors=[],external=[]
 page.on('pageerror',e=>errors.push(e.message))
 ctx.on('request',request=>{if(request.url().startsWith('http')&&new URL(request.url()).origin!==fixture.url)external.push(request.url())})
 page.setDefaultTimeout(7000)
 const shot=async name=>{
  if(process.env.ISLAND_SHOTS&&engine===chromium)await page.screenshot({path:join(process.env.ISLAND_SHOTS,'pwa-'+name+'.jpg'),quality:92})
 }
 const click=s=>page.locator(s).click()
 const visible=s=>page.locator(s).waitFor()
 const text=(s,v)=>page.locator(s).filter({hasText:v}).waitFor()
 const login=async keep=>{
  await click('#treeLink');await click('#treeLogin button')
  await visible('#keepCay');assert.equal(await page.isChecked('#keepCay'),false)
  if(keep)await click('#keepCay')
  await shot('login')
  await click('#login16 .accent');await text('#treeSync','已存到本機範例')
  await text('#growthName','4 顆')
  await click('[data-pane="ticket"]')
  await visible('#coupons article:first-child')
  assert.equal(await page.locator('#coupons article').count(),4)
  await click('#closeTree')
 }
 const anon=async()=>{
  await click('#treeLink')
  await visible('#treeLogin button')
  assert.equal(await page.locator('#letters16 .letter,#coupons article').count(),0)
  await click('#closeTree')
 }
 const cacheList=()=>page.evaluate(async()=>{
  const names=await caches.keys()
  const cache=await caches.open(names.find(k=>k.startsWith('heart-cay-shell:')))
  return (await cache.keys()).map(k=>k.url).sort()
 })
 try{
  await page.goto(url+'#app')
  await visible('#cayPanel[open]')
  await text('#cayReady','已備妥')
  assert.ok(await page.isHidden('#cayUpdateText'))
  await page.waitForFunction(()=>navigator.serviceWorker.controller)
  assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.ready).scope),url)
  assert.equal(await page.getAttribute('link[rel=manifest]','href'),'./manifest.webmanifest')
  await shot('install')
  for(const device of ['apple','android','desktop']){
   await click('[data-device="'+device+'"]')
   assert.equal(await page.locator('#installSteps li').count(),3)
  }
  await click('#playLaunch');await visible('#launchCay[open]')
  await page.waitForTimeout(780);await shot('launch')
  await click('#skipLaunch')
  await click('#checkCay');await text('#cayUpdateText','最新版本')
  await click('#closeCay')
  const expected=['','voice.js','voice-relay.js','voice-audio.js','garden.js','garden.css','shells.js','shells.css','voice.css','icons/companion.webp','chat.css','chat.js','home.css','icons/geese.webp','icons/heart-180.png','icons/heart-192.png','icons/heart-512.png','icons/otters.webp',
   'icons/cat-duo.webp','icons/goose-duo.webp','icons/otter-duo.webp','manifest.webmanifest','moments.css','moments.js','notices.css','notices.js','pwa.css','pwa.js','together.css','together.js'].map(p=>url+p).sort()
  assert.deepEqual(await cacheList(),expected)
  await page.goto(url)
  await login(false)
  await page.reload();await anon()
  await login(true)
  await page.reload();await visible('#mailCount')
  await text('#treeLink','4 顆')
  await click('#book16');await visible('.fresh18');await click('#exit16')
  assert.deepEqual(await cacheList(),expected)
  await ctx.setOffline(true)
  await text('#cayFlag','離線中')
  await ctx.setOffline(false)
  await page.locator('#cayFlag').waitFor({state:'hidden'})
  // WebKit's Playwright offline switch can reject navigation before a worker
  // sees it. Make the actual HTTP server refuse ALL requests for the cold load.
  fixture.setAvailable(false)
  const navigation=await page.reload()
  assert.equal(navigation.fromServiceWorker(),true)
  await visible('#treeLink')
  await text('#cayFlag','離線中')
  await shot('offline')
  await anon()
  await click('#open');await visible('#weatherPane')
  assert.equal(await page.locator('#climate button').count(),4)
  await click('#close');await click('#settingsCay');await click('#openCay')
  await text('#cayReady','離線使用中')
  fixture.setAvailable(true)
  await click('#checkCay');await text('#cayUpdateText','已重新連線');await click('#closeCay')
  await visible('#mailCount');await text('#treeLink','4 顆')
  await click('#settingsCay');await click('#mailSettings summary');await click('#logout16')
  await visible('#login16');await page.reload();await anon()
  await login(true)
  fixture.setAccess(false)
  await page.reload();await text('#toast','未能恢復登入')
  await anon()
  assert.deepEqual(await cacheList(),expected)
  fixture.setAccess(true)
  await page.reload();await anon()
  if(engine===chromium){
   await page.evaluate(async()=>{await caches.open('another-app')})
   fixture.setRevision('test-update')
   await click('#settingsCay');await click('#openCay')
   await click('#checkCay')
   await visible('#applyCay')
   await shot('update')
   await click('#closeCay')
   const flag=page.locator('#cayFlag[data-update]')
   await flag.waitFor()
   for(const [width,height] of [[320,568],[375,667],[390,844],[844,390]]){
    await page.setViewportSize({width,height})
    assert.ok(await page.evaluate(()=>{
     document.body.classList.add('near')
     const count=document.querySelector('#treeLink b'),old=count.textContent
     count.textContent='125 顆'
     const tree=document.querySelector('#treeLink').getBoundingClientRect()
     const flag=document.querySelector('#cayFlag').getBoundingClientRect()
     count.textContent=old
     document.body.classList.remove('near')
     return tree.width===0||tree.right<=flag.left||tree.top>=flag.bottom||tree.bottom<=flag.top
    }))
    for(const id of ['missFeedback','reunion','toast']){
     await page.evaluate(id=>{
      for(const key of ['missFeedback','reunion','toast']){
       const banner=document.getElementById(key)
       banner.hidden=key!==id
       banner.textContent=key===id?'小島有新消息':''
      }
     },id)
     assert.ok(await flag.evaluate(f=>{
      const r=f.getBoundingClientRect()
      return r.height>=44&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&
       f.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
     }))
    }
   }
   await page.setViewportSize({width:320,height:568})
   await click('#cayFlag')
   await visible('#laterCay')
   assert.ok(await page.isHidden('#installSteps'))
   assert.ok(await page.locator('#applyCay').evaluate(b=>b.getBoundingClientRect().bottom<=innerHeight))
   await click('#laterCay')
   await visible('#cayFlag')
   await click('#cayFlag')
   await Promise.all([page.waitForEvent('load'),click('#applyCay')])
   await page.locator('#cayFlag').waitFor({state:'hidden'})
   await page.waitForFunction(async()=> (await caches.keys()).some(name=>name.endsWith('test-update')))
   assert.deepEqual((await page.evaluate(()=>caches.keys())).sort(),['another-app','heart-cay-shell:/heart-cay/:test-update'])
   assert.deepEqual(await cacheList(),expected)
   await page.setViewportSize({width:320,height:568});await page.goto(url+'#app')
   if(!await page.locator('#cayPanel').isVisible()){await click('#settingsCay');await click('#openCay')}
   await shot('small')
   assert.equal(await page.locator('#cayPanel').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
   // Simulate launching from an iOS home screen; do not install on the host.
   const standalone=await ctx.newPage()
   await standalone.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}))
   await standalone.goto(url)
   await standalone.locator('#launchCay[open]').waitFor()
   await standalone.locator('#launchCay').waitFor({state:'hidden',timeout:4500})
   await standalone.click('#settingsCay');await standalone.click('#openCay')
   assert.equal(await standalone.textContent('#cayMode'),'已加入這台裝置')
   assert.ok(await standalone.locator('#installCay').isHidden())
   await standalone.close()
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
 }catch(error){
  await shot('failure')
  console.log({errors,external,dialogs:await page.locator('dialog[open]').allTextContents()})
  throw error
 }
})
