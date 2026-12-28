const {test}=require('node:test')
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const {start}=require('./preview.cjs')
const {join}=require('node:path')

test('device switch from 0% to 100%, repeat login and second partner share a single reward',async t=>{
 const fixture=await start(0,false)
 t.after(fixture.close)
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const device=async (seat,percent)=>{
  const ctx=await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true,
   storageState:{cookies:[],origins:[{origin:fixture.url,localStorage:[{name:'heartCay.moments.10',value:String(percent)}]}]}})
  await ctx.route('**/*',route=>new URL(route.request().url()).origin===fixture.url?route.continue():route.abort())
  const page=await ctx.newPage()
  page.setDefaultTimeout(6000)
  await page.goto(fixture.url+'/'+seat)
  await page.waitForSelector('#mailCount')
  return page
 }
 const open=async page=>{
  await page.tap('#treeLink')
  await page.locator('#treeSync').filter({hasText:'已存到本機範例'}).waitFor()
 }
 const check=async page=>{
  await page.locator('#treeMeter').filter({hasText:'第 2 輪'}).waitFor()
  assert.equal(await page.textContent('#treePercent'),'0%')
  assert.match(await page.textContent('#growthName'),/1 顆/)
  assert.match(await page.textContent('#nextTreat'),/上一輪已滿 100%/)
  assert.ok(await page.locator('#gardenBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await page.tap('[data-pane="ticket"]')
  await page.waitForSelector('#coupons article')
  assert.equal(await page.locator('#coupons article').count(),1)
 }
 const first=await device('a',0)
 await open(first)
 assert.match(await first.textContent('#growthName'),/0 顆/)
 const second=await device('a',100)
 await open(second)
 if(process.env.ISLAND_SHOTS)await second.screenshot({path:join(process.env.ISLAND_SHOTS,'device-merged.jpg'),quality:90})
 await check(second)
 await second.reload();await second.waitForSelector('#mailCount');await open(second);await check(second)
 const partner=await device('b',100)
 await open(partner);await check(partner)
 await first.bringToFront();await first.tap('#refreshTree');await check(first)
})

for(const engine of [chromium,webkit])test('shared garden · '+engine.name(),async t=>{
 const fixture=await start()
 t.after(fixture.close)
 const browser=await engine.launch()
 t.after(()=>browser.close())
 const errors=[]
 const make=async seat=>{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,acceptDownloads:true})
  page.setDefaultTimeout(6500)
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',r=>{
   if(new URL(r.request().url()).origin===fixture.url)return r.continue()
   errors.push('remote request');return r.abort()
  })
  await page.goto(fixture.url+'/'+seat)
  await page.locator('#treeLink').filter({hasText:'4 顆'}).waitFor()
  return page
 }
 const a=await make('a')
 const shot=async name=>{
  if(process.env.ISLAND_SHOTS&&engine===chromium)await a.screenshot({path:join(process.env.ISLAND_SHOTS,'garden-'+name+'.jpg'),quality:91})
 }
 const open=async page=>{await page.tap('#treeLink');await page.waitForSelector('#together[open]')}
 const tab=(page,name)=>page.tap('[data-pane="'+name+'"]')
 const text=(page,selector,word)=>page.locator(selector).filter({hasText:word}).first().waitFor()
 const hold=async page=>{
  const {x,y,width,height}=await page.locator('#pulse').boundingBox()
  await page.mouse.move(x+width/2,y+height/2);await page.mouse.down()
 }
 try{
  await a.touchscreen.tap(194,404)
  await text(a,'#growthName','枝葉');await shot('grow')
  await a.tap('#treeActions');await a.tap('[data-action="2"]')
  await text(a,'#percent','0%')
  await a.tap('#hint')
  await a.waitForSelector('#rewards [data-stage="5"]:enabled')
  await a.tap('#momentTree')
  await text(a,'#growthName','5 顆')
  await text(a,'#treeLink','5 顆')
  await shot('flowers')
  await tab(a,'ticket')
  const gift='#coupons [data-ticket="5"] button'
  await a.waitForSelector(gift)
  await shot('tickets')
  await a.tap(gift);await a.tap(gift)
  await text(a,'[data-ticket="5"]','已送給對方')
  assert.equal(await a.locator(gift).count(),0)
  await tab(a,'story')
  await a.tap('#addMemory');await a.fill('#memoryText','一起看海 <b>紀念</b>')
  await a.tap('#memoryForm .plum')
  await text(a,'#timeline','一起看海 <b>紀念</b>')
  assert.equal(await a.locator('#timeline b').count(),0)
  assert.doesNotMatch(await a.textContent('#timeline'),/小木屋|未來的我們|蜜桃色/)
  await shot('story')
  const [download]=await Promise.all([a.waitForEvent('download'),a.locator('#timeline a').first().click()])
  assert.match(download.suggestedFilename(),/\.png$/)
  for(const [width,height] of [[320,568],[844,390],[1280,800],[390,844]]){
   await a.setViewportSize({width,height})
   for(const section of ['grow','ticket','story','beat']){
    await tab(a,section)
    assert.equal(await a.locator('#gardenBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,section+' overflows '+width)
   }
  }
  const b=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
  b.setDefaultTimeout(6500)
  b.on('pageerror',err=>errors.push(err.message))
  await b.goto(fixture.url+'/b')
  await b.waitForSelector('#mailCount')
  await open(b)
  await text(b,'#growthName','5 顆')
  await tab(b,'ticket')
  await text(b,gift,'兌換')
  await b.tap(gift);await b.tap(gift)
  await text(b,'[data-ticket="5"]','你已兌換')
  await tab(b,'story')
  await text(b,'#timeline','一起看海')
  await tab(b,'beat');await tab(a,'beat')
  await text(a,'#presence','對方也在');await shot('beat')
  await hold(a);await a.waitForTimeout(500);await a.mouse.up()
  await a.waitForSelector('#pulse[aria-pressed="false"]')
  if(engine===chromium){
   await Promise.all([hold(a),hold(b)])
   await a.waitForTimeout(1700)
   await shot('press')
   await Promise.all([a,b].map(page=>page.locator('#together').waitFor({state:'hidden'})))
   await b.mouse.up()
  }else{
   await a.tap('#demoPartner')
   await hold(a)
   await a.locator('#together').waitFor({state:'hidden'})
  }
  await a.mouse.up()
  await text(a,'#treeLink','6 顆')
  await shot('joined')
  await a.tap('#hint');await a.tap('#momentTree')
  await text(a,'#growthName','6 顆')
  await tab(a,'story');await text(a,'#timeline','心跳同步了')
  assert.equal(await a.locator('#timeline li').filter({hasText:'心跳同步了'}).count(),1)
  await a.reload();await a.waitForSelector('#mailCount');await open(a)
  await text(a,'#growthName','6 顆')
  await tab(a,'ticket')
  await text(a,'[data-ticket="5"]','對方已兌換')
  await a.tap('#closeTree');await a.tap('#settingsCay');await a.tap('#mailSettings summary')
  await a.tap('#logout16')
  await a.tap('#exit16');await open(a)
  await a.waitForSelector('#treeLogin button')
  assert.equal(await a.locator('#timeline li,#coupons article').count(),0)
  await a.tap('#treeLogin button');await a.tap('#login16 button')
  await text(a,'#growthName','6 顆')
  await a.context().setOffline(true)
  await a.tap('#refreshTree')
  await text(a,'#treeSync','同步失敗')
  assert.equal(await a.isDisabled('#treeActions'),true)
  await a.context().setOffline(false)
  await a.tap('#refreshTree')
  await text(a,'#treeSync','已存到本機範例')
  await text(a,'#growthName','6 顆')
  assert.deepEqual(errors,[])
 }catch(err){
  await shot('failure')
  console.log({errors,dialogs:await a.locator('dialog[open]').allTextContents()})
  throw err
 }
})
