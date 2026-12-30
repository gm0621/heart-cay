const {test}=require('node:test')
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const {start}=require('./preview.cjs')
const {join}=require('node:path')

async function openBottle(page){
 await page.evaluate(async()=>{
  await db16.rpc('bottle_open',{mid:'00000000-0000-4000-8000-000000000003'})
  await together.reconnect()
 })
}
for(const engine of [chromium,webkit])test('replay is separate from earning a round · '+engine.name(),async t=>{
 const fixture=await start()
 t.after(fixture.close)
 const browser=await engine.launch()
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 page.setDefaultTimeout(7500)
 const actions=[],errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',r=>{
  const req=r.request()
  if(new URL(req.url()).origin!==fixture.url){errors.push('external request');return r.abort()}
  if(req.url()===fixture.url+'/data'){
   const {op,p}=req.postDataJSON()
   if(op==='heart_island'&&['hug','touch','gift','use'].includes(p.op))actions.push(p.op)
  }
  return r.continue()
 })
 const shot=async name=>{
  if(engine===chromium&&process.env.ISLAND_SHOTS)await page.screenshot({path:join(process.env.ISLAND_SHOTS,name+'.jpg'),quality:93,animations:'disabled'})
 }
 const open=async()=>{
  await page.tap('#treeLink')
  await page.locator('#treePercent').filter({hasText:'90%'}).waitFor()
  await page.tap('#closeTree');await page.tap('#open');await page.tap('#playTab');await page.tap('#moment')
 }
 await page.goto(fixture.url+'/a')
 await page.locator('#treeLink').filter({hasText:'4 顆'}).waitFor()
 await open()
 await page.getByRole('group',{name:'甜蜜互動'}).waitFor()
 await page.getByRole('group',{name:'回味浪漫時刻'}).waitFor()
 assert.match(await page.innerText('#replayNote'),/重播不增加甜蜜度/)
 assert.equal(await page.locator('#actions10 button').count(),11)
 assert.equal(await page.locator('#actions10 button svg[aria-hidden=true]').count(),11)
 assert.deepEqual(await page.locator('#actions10 button em').allTextContents(),['長按愛心','連點愛心三下','長按男生'])
 assert.deepEqual(await page.locator('#actions10 button').evaluateAll(nodes=>nodes.sort((a,b)=>a.dataset.action-b.dataset.action)
  .map(b=>b.querySelector('span').textContent)),['對望','依偎','擁抱','牽緊手','親臉頰','親吻','送玫瑰','送禮物','撥髮','摸摸頭','吻額頭'])
 assert.equal(await page.locator('#rewards button:enabled').count(),5)
 for(const [width,height] of [[320,568],[375,667],[844,390],[1280,800],[390,844]]){
  await page.setViewportSize({width,height})
  assert.ok(await page.locator('#moments').evaluate(node=>node.scrollWidth<=node.clientWidth+1))
  assert.ok(await page.locator('#moments button').evaluateAll(buttons=>buttons.every(b=>{
   const rect=b.getBoundingClientRect()
   return rect.width>=44&&rect.height>=44&&b.scrollWidth<=b.clientWidth+1
  })),width+'px button size')
  await shot('moments-'+width)
 }
 await page.getByRole('button',{name:'重播告白'}).tap()
 await page.locator('#say.show').waitFor()
 await open()
 assert.deepEqual(actions,[])
 await page.getByRole('button',{name:/擁抱/}).tap()
 await page.waitForTimeout(200)
 assert.equal(await page.innerText('#percent'),'90%')
 await openBottle(page)
 await page.locator('#toast.roundReward').filter({hasText:'驚喜券 ＋1'}).waitFor()
 await page.waitForTimeout(3000) // The award must outlast the standard 2.6s toast.
 assert.ok(await page.isVisible('#toast.roundReward'))
 const subtitle=await page.locator('#say').boundingBox(),reward=await page.locator('#toast').boundingBox()
 assert.ok(reward.y>subtitle.y+subtitle.height&&reward.x>=0&&reward.x+reward.width<=390)
 await shot('round-earned')
 await page.reload()
 await page.locator('#treeLink').filter({hasText:'5 顆'}).waitFor()
 await page.tap('#treeLink')
 await page.tap('#parcelShelf button')
 await page.tap('[data-pane=grow]')
 const receipt=await page.locator('#lastRound').boundingBox(),meter=await page.locator('#treeMeter').boundingBox()
 assert.ok(receipt.y+receipt.height<=meter.y)
 assert.match(await page.innerText('#lastRound'),/已入帳/)
 assert.equal(await page.textContent('#treePercent'),'0%')
 await page.tap('[data-pane=ticket]')
 await page.waitForSelector('#coupons article')
 assert.equal(await page.locator('#coupons article').count(),5)
 assert.equal(await page.getAttribute('#coupons article:first-child','data-ticket'),'5')
 assert.match(await page.innerText('#coupons article:first-child'),/最新/)
 assert.ok(await page.isVisible('#coupons article:last-child.spent'))
 assert.equal(await page.locator('#coupons article.spent button').count(),0)
 assert.deepEqual(actions,['hug'])
 assert.deepEqual(errors,[])
})

test('restored 100% waits for a mutual task across both members and devices',async t=>{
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
  await page.locator('#treeMeter').filter({hasText:'第 1 輪'}).waitFor()
  assert.equal(await page.textContent('#treePercent'),'100%')
  assert.equal(await page.textContent('#stepsLeft'),'等一次雙向互動')
  assert.ok(await page.isHidden('#lastRound'))
  assert.match(await page.textContent('#growthName'),/0 顆/)
  assert.ok(await page.locator('#gardenBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  assert.equal(await page.locator('#gardenTasks button').count(),6)
  await page.tap('[data-pane="ticket"]')
  assert.equal(await page.locator('#coupons article').count(),0)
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
 await first.bringToFront();await first.tap('#refreshTree')
 await first.locator('#treeSync').filter({hasText:'已更新'}).waitFor()
 assert.ok(await first.isHidden('#treeMessage'))
 await check(first)
 await openBottle(first)
 assert.match(await first.textContent('#growthName'),/1 顆/)
 assert.equal(await first.locator('#coupons article').count(),1)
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
  if(process.env.ISLAND_SHOTS&&engine===chromium)await a.screenshot({path:join(process.env.ISLAND_SHOTS,'garden-'+name+'.jpg'),quality:91,animations:'disabled'})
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
  await text(a,'#growthName','結果');await shot('grow')
  assert.equal(await a.getAttribute('.sugar','aria-valuenow'),'90')
  assert.equal(await a.textContent('#stepsLeft'),'再 10% 可得')
  assert.match(await a.innerText('#treats'),/驚喜券 × 1$/)
  assert.ok(await a.isHidden('#lastRound'))
  await a.tap('#treeActions');await a.waitForSelector('#inviteSheet[open]')
  await a.tap('#inviteSheet .closeSheet')
  await openBottle(a)
  await text(a,'#percent','0%')
  await a.tap('#hint')
  await a.waitForSelector('#rewards [data-stage="5"]:enabled')
  await a.tap('#momentTree')
  await text(a,'#growthName','5 顆')
  await a.tap('#parcelShelf button');await tab(a,'grow')
  assert.equal(await a.getAttribute('.sugar','aria-valuenow'),'0')
  assert.ok(await a.isVisible('#lastRound'))
  await text(a,'#treeLink','5 顆')
  await shot('flowers')
  await tab(a,'ticket')
  const gift='#coupons [data-ticket="5"] button'
  await a.waitForSelector(gift)
  for(const [state,status,action] of [['ready','待贈送','贈送'],['received','可兌換','兌換'],['sent','已送出'],['used','已使用']]){
   const row=a.locator('#coupons [data-state='+state+']').first()
   assert.equal(await row.locator('.stub span').innerText(),status)
   assert.match(await row.locator('time').innerText(),/^\d{4}\.\d{2}\.\d{2}$/)
   assert.deepEqual(await row.locator('button').allTextContents(),action?[action]:[])
  }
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
    const grove=await a.locator('#together .grove').evaluate(el=>el.offsetHeight)
    if(section!=='grow')assert.ok(grove<=88,'compact header for '+section)
    else if(height>600)assert.ok(grove>=140)
    if(width===320)await shot(section+'-small')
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
  await text(a,'#treeLink','5 顆')
  await shot('joined')
  await a.tap('#hint');await a.tap('#momentTree')
  await text(a,'#growthName','5 顆')
  // The view can show cached data before its refresh finishes. Do not cancel
  // a loopback request by reloading or going offline in the same frame.
  const completed=op=>a.waitForEvent('requestfinished',request=>
   request.url()===fixture.url+'/data'&&request.postDataJSON()?.p?.op===op)
  await Promise.all([completed('visit'),tab(a,'story')])
  await text(a,'#timeline','心跳同步了')
  assert.equal(await a.locator('#timeline li').filter({hasText:'心跳同步了'}).count(),1)
  if(engine===webkit)await a.waitForFunction(()=>!document.querySelector('#demoPartner').disabled)
  await a.reload();await text(a,'#treeLink','5 顆');await open(a)
  await text(a,'#growthName','5 顆')
  await tab(a,'ticket')
  await text(a,'[data-ticket="5"]','對方已兌換')
  await a.tap('#closeTree');await a.tap('#settingsCay');await a.tap('#mailSettings summary')
  await a.tap('#logout16')
  await a.tap('#exit16');await open(a)
  await a.waitForSelector('#treeLogin button')
  assert.equal(await a.locator('#timeline li,#coupons article').count(),0)
  await a.tap('#treeLogin button')
  await Promise.all([completed('list'),completed('visit'),a.tap('#login16 button')])
  await text(a,'#growthName','5 顆')
  await a.context().setOffline(true)
  await a.tap('#refreshTree')
  await text(a,'#treeSync','同步失敗')
  assert.equal(await a.isDisabled('#treeActions'),true)
  await a.context().setOffline(false)
  await a.tap('#refreshTree')
  await text(a,'#treeSync','已存到本機範例')
  await text(a,'#growthName','5 顆')
  assert.deepEqual(errors,[])
 }catch(err){
  await shot('failure')
  console.log({errors,dialogs:await a.locator('dialog[open]').allTextContents()})
  throw err
 }
})
