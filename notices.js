// Cloud events are re-read from the authenticated RPC. No letter body in push data or URLs.
function createNotices(){
 const sheet=$('#notices'),rows=$('#noticeRows'),status=$('#noticeStatus'),bell=$('#bellCay')
 const readAll=$('#nReadAll')
 const enable=$('#nEnable'),test=$('#nTest'),banner=$('#nBanner')
 const miss=$('#missYou'),feedback=$('#missFeedback'),beat=$('#sendBeat')
 const grace=3500
 miss.style.setProperty('--grace',grace+'ms')
 let queuedMiss=null,feedbackTimer,cooldown,beatTimer,sendingMiss=false,selected='miss'
 const demo=!!cfg16.demoSeat
 const apple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
 const home=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true
 const icons={
  love:'M12 21 3 12C-3 4 7-1 12 6c5-7 15-2 9 6Z',
  mail:'M2 5h20v14H2zM3 6l9 7 9-7',
  gift:'M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C0 10 5-4 12 9c7-13 12 1 0 0',
  beat:'M2 12h5l3-8 4 16 3-8h5',
  bell:'M5 10a7 7 0 0 1 14 0c0 4 2 5 2 7H3c0-2 2-3 2-7M10 20q2 3 4 0',
  bottle:'M15 2l7 7M16 4l-5 5-3 1-6 6q-1 2 2 4t4 2l6-6 1-3 5-5M6 13l6 5'
 }
 const kinds={
  thought:['默默想念','有人偷偷想你了','love'],
  invite:['心動邀請','收到一份心動邀請','love'],answer:['心動回應','收到一份心動回應','love'],
  chat:['聊天','收到新的悄悄話','mail'],
  voice:['語音來電','另一半打來了','bell'],missed:['未接來電','未接語音通話','bell'],
  miss:['想念（舊版）','另一半想你了','love'],hug:['回抱（舊版）','收到一個溫暖的擁抱','love'],
  bottle:['瓶中信','有一封漂流瓶靠岸了','bottle'],letter:['一般信','共同信匣有新信','mail'],
  reply:['回信','你收到一封回信','mail'],capsule:['時光膠囊','時光膠囊可以拆開了','bottle'],
  gift:['驚喜券','另一半送來一張驚喜券','gift'],full:['甜蜜度滿 100%','收到一張驚喜券','love'],
  beat:['同步心跳邀請','一起來同步心跳吧','beat'],arrival:['另一半登島','另一半回到小島了','bell'],
  test:['測試','心嶼測試通知','bell']
 }
 const choices={quiet:'夜間勿擾',...Object.fromEntries(Object.entries(kinds).filter(([k])=>!['test','thought','missed'].includes(k)).map(([k,v])=>[k,v[0]]))}
 const defaults={private:true,quiet:true,arrival:false}
 const buttons=new Map()
 const node=(tag,txt)=>{const el=document.createElement(tag);if(txt!=null)el.textContent=txt;return el}
 const idOk=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id)
 let db=null,sub=null,model=null,options=false,busy=false,loading=false,serial=0,noticeTimer,bannerTimer
 let pending=location.hash.startsWith('#notice=')?location.hash.slice(8):''
 if(!idOk(pending))pending=''
 let wantsPanel=false,retryVisit
 const preview=demo&&location.hash==='#preview'
 $('#nDemo').hidden=!preview
 const supported=()=>isSecureContext&&'PushManager'in window&&'Notification'in window&&'serviceWorker'in navigator
 const enabled=()=>model?.enabled&&sub&&(demo||Notification.permission==='granted')
 const categories={全部:null,未讀:null,信件:['letter','bottle','reply','capsule'],聊天:['chat','voice','missed'],心意:['invite','answer','thought','miss','hug','beat','arrival'],獎勵:['gift','full']}
 let filter='全部'
 const matches=item=>filter==='全部'||(filter==='未讀'?item&&!item.seen:categories[filter].includes(item?.kind||'invite'))
 const filters=$('#noticeFilters')
 for(const key of Object.keys(categories)){
  const btn=node('button',key)
  btn.onclick=()=>{selectFilter(key);renderRows()}
  filters.append(btn)
 }
 function selectFilter(key){
  filter=key
  for(const btn of filters.children)btn.setAttribute('aria-pressed',String(btn.textContent===key))
  pairCay.filterCards(matches)
 }
 const privacy=$('#noticePrivacy')
 const localKey=()=>'heartCay.preview.'+user16.id
 function allowPreview(){
  try{return !!user16&&localStorage.getItem(localKey())==='yes'}catch{return false}
 }
 function mode(){return wants('private')?'hidden':allowPreview()?'preview':'type'}
 privacy.onchange=async e=>{
  const value=e.target.value,client=db
  if(!client||!user16||busy)return update()
  const hidden=value==='hidden'
  if(!hidden&&value==='type'){
   try{localStorage.removeItem(localKey())}catch{}
  }
  if(hidden!==wants('private')){
   const data=await perform('set',{key:'private',value:hidden})
   if(client!==db||!data||wants('private')!==hidden){update();return}
  }
  try{
   if(value==='preview')localStorage.setItem(localKey(),'yes')
   else localStorage.removeItem(localKey())
   message({hidden:'已隱藏通知內容。',type:'通知會顯示類型，不顯示內文。',preview:'已在這台裝置開啟內容預覽。'}[value])
  }catch{message('裝置無法儲存偏好，請確認目前選項。')}
  update();renderRows()
 }
 const mailKinds=['letter','bottle','reply','capsule']
 function snippet(item){
  if(mode()!=='preview'||!db||db!==db16)return ''
  let raw=''
  if(item.kind==='chat'&&!item.seen)raw=chatCay.noticeText()
  if(mailKinds.includes(item.kind))raw=online16.find(r=>r.id===item.ref&&r.author!==user16.id)?.words
  const chars=Array.from((raw||'').replace(/\s+/g,' ').trim())
  return chars.slice(0,28).join('')+(chars.length>28?'…':'')
 }
 function relative(date){
  const min=Math.floor((Date.now()-date)/60000)
  return min<1?'剛剛':min<60?min+' 分鐘前':min<1440?Math.floor(min/60)+' 小時前':date.toLocaleDateString('zh-TW',{month:'numeric',day:'numeric'})
 }
 const titleFor=item=>kinds[item.kind]?.[1]||'小島有新消息'
 function message(s='',persistent=false){
  clearTimeout(noticeTimer);status.hidden=!s;status.textContent=s
  if(s&&!persistent)noticeTimer=setTimeout(()=>{status.hidden=true},4500)
 }
 function renderRows(){
  const list=document.createDocumentFragment()
  const visible=(model?.items||[]).filter(item=>matches(item)&&!pairCay.handles(item))
  if(!visible.length&&!pairCay.hasCards()){
   const empty=node('div',filter!=='全部'?'目前沒有'+filter+'消息。':model?'海面很安靜。送一句「想你了」給對方吧。':'正在等海風送來消息…')
   empty.className='nEmpty';list.append(empty)
  }
  for(const item of visible){
   const row=node('div'),btn=node('button'),art=node('span'),copy=node('span')
   const kind=kinds[item.kind]||kinds.test
   row.className='nRow';row.dataset.kind=item.kind;row.dataset.notice=item.id
   row.classList.toggle('unread',!item.seen)
   btn.className='nRead';btn.onclick=()=>visit(item.id,true)
   art.className='nArt'
   art.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[kind[2]]+'"/></svg>'
   const date=new Date(item.at)
   const when=date.toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
   const stamp=node('time',relative(date)+(item.seen?'':'　·　未讀'))
   stamp.title=when
   stamp.dateTime=date.toISOString()
   copy.append(node('small',kind[0].replace('（舊版）','')),node('strong',titleFor(item)))
   const excerpt=snippet(item)
   if(excerpt)copy.append(node('span',excerpt))
   copy.append(stamp)
   btn.append(art,copy);row.append(btn)
   if(item.kind==='miss'){
    const reply=node('button',item.replied?'已回抱':'回抱')
    reply.className='nHug';reply.disabled=item.replied||!cayOnline()||busy
    reply.onclick=()=>signal('hug',item.id)
    row.append(reply)
   }else{
    const action={voice:'查看',missed:'聊天',chat:'聊天',bottle:'拆信',capsule:'拆信',reply:'讀信',letter:'讀信',gift:'看券',beat:'加入'}[item.kind]
    const more=node('i',action||'›')
    if(action)more.className='nAction'
    else more.setAttribute('aria-hidden','true')
    btn.append(more)
   }
   list.append(row)
  }
  rows.replaceChildren(list)
 }
 function update(){
  const count=model?.items.filter(x=>!x.seen).length||0
  bell.querySelector('span').textContent=count||''
  bell.querySelector('span').hidden=!count
  bell.setAttribute('aria-label','島上消息'+(count?'，'+count+' 則未讀':''))
  if(!cayOnline()&&queuedMiss)return cancelMiss('離線中，未送出')
  $('#inviteToggle').disabled=!!queuedMiss||!!cooldown||sendingMiss||busy||!cayOnline()
  beat.disabled=!db||busy||!cayOnline()
  // A refresh must not disable undo, restart its animation or repeat the live announcement.
  miss.disabled=!queuedMiss&&(!!(busy||sendingMiss||cooldown)||!cayOnline())
  const stage=queuedMiss?'undo':sendingMiss?'sending':cooldown?'sent':'idle'
  miss.title=queuedMiss?'撤銷「'+pairCay.label(selected)+'」':'默默想你，不發推播'
  if(miss.dataset.stage!==stage){
   miss.dataset.stage=stage
   miss.querySelector('span').textContent={undo:'撤銷送出',sending:'送出中',sent:'已送出',idle:'想你了'}[stage]
  }
  if(!sheet.open)return
  $('#nLogin').hidden=!!db
  $('#nFeed').hidden=options||!db
  $('#nOptions').hidden=!options||!db
  const blocked=busy||!cayOnline()||!model
  readAll.disabled=blocked||!count
  $('#noticeTip').hidden=!model||!wants('private')||options
  for(const b of sheet.querySelectorAll('[data-sample]'))b.disabled=blocked
  $('#nRefresh').disabled=busy||!cayOnline()
  if(!cayOnline())message('目前離線，連線後才能接收或傳送消息。',true)
  else if(status.textContent.startsWith('目前離線'))message()
  if(!options)return
  privacy.disabled=blocked
  for(const input of privacy.querySelectorAll('input'))input.checked=input.value===mode()
  const active=enabled(),needHome=!demo&&apple&&!home,denied=!demo&&supported()&&Notification.permission==='denied'
  const hint=demo?'本機模擬只在這裡顯示，不會通知手機或真實帳號。':needHome?'請先加入主畫面，從心嶼圖示開啟後再允許通知。':
   !supported()?'這個瀏覽器不支援推播，仍可在島上查看消息。':denied?'已封鎖通知，請到裝置設定允許心嶼傳送通知。':
   !model?'正在檢查裝置…':!model.key?'推播服務尚未啟用，仍可在島上查看消息。':
   active?'已開啟。即使離開小島，也能收到提醒。':'允許後，只有你選擇的消息會通知這台裝置。'
  $('#nSupport').textContent=hint
  enable.textContent=needHome?'查看安裝方式':(active?'關閉':'開啟')+(demo?'模擬通知':'這台裝置的通知')
  enable.disabled=blocked||(!demo&&!needHome&&!active&&(!supported()||denied||!model?.key))
  test.hidden=!active;test.disabled=blocked
  for(const [k,button]of buttons){
   button.setAttribute('aria-checked',String(wants(k)))
   button.disabled=blocked
  }
 }
 for(const [key,label]of Object.entries(choices)){
  const button=node('button'),labelBox=node('span',label)
  if(key==='quiet')$('#nChoices').append(node('h3','勿擾時段'))
  if(key==='invite')$('#nChoices').append(node('h3','想收到的通知'))
  if(key==='invite')labelBox.append(node('small','「想你了」只在島上累積'))
  if(key==='quiet')labelBox.append(node('small','台灣時間 23:00 – 08:00，早上再提醒'))
  button.setAttribute('role','switch')
  button.append(labelBox,node('i'));buttons.set(key,button)
  button.onclick=()=>perform('set',{key,value:button.getAttribute('aria-checked')!=='true'})
  $('#nChoices').append(button)
 }
 function wants(key){
  const fallback={invite:'miss',answer:'hug'}[key]
  return model?.flags[key]??model?.flags[fallback]??defaults[key]??true
 }
 function show(settings=false){
  options=settings;message();selectFilter('全部')
  const title=options?'推播通知':'島上消息'
  $('#noticeTitle').textContent=title
  $('#closeNotices').setAttribute('aria-label','關閉'+title)
  popup(sheet);sheet.scrollTop=0;renderRows();update();sync();if(!options)pairCay.sync()
 }
 function showBanner(item){
  const masked=model?.flags.private!==false&&item.kind!=='test'
  const text=masked?'小島有新消息，回來看看吧。':(kinds[item.kind]?.[0]||'心嶼')+' · '+(snippet(item)||titleFor(item))
  clearTimeout(bannerTimer)
  if(sheet.open){
   message('模擬通知　'+text)
   return
  }
  banner.textContent='心嶼　·　'+text
  banner.onclick=()=>{banner.hidden=true;visit(item.id)}
  banner.hidden=false
  bannerTimer=setTimeout(()=>{banner.hidden=true},5500)
 }
 async function call(client,op,params={}){
  const endpoint=params.endpoint??sub?.endpoint??null
  const {data,error}=op==='seen_all'
   ?await client.rpc('heart_alert_seen_all',{through_at:params.through_at,device_endpoint:endpoint})
   :await client.rpc('heart_alert',{op,params:{...params,endpoint}})
  if(error||!data)throw Error('notice service')
  return data
 }
 // A list request started before the receipt committed can arrive after it.
 // Never revive a confirmed letter reminder in this login.
 const openedMail=new Set()
 function isOpenedMail(item){
  return ['letter','reply','capsule','bottle'].includes(item.kind)&&openedMail.has(item.ref)
 }
 function mailRead(client,id){
  if(client!==db)return
  openedMail.add(id)
  if(!model)return
  let changed=false
  for(const item of model.items){
   if(!item.seen&&isOpenedMail(item)){item.seen=true;changed=true}
  }
  if(changed){renderRows();update()}
 }
 function apply(data){
  for(const item of data.items)if(isOpenedMail(item))item.seen=true
  const old=model
  model=data
  if(data.flags.private&&allowPreview())try{localStorage.removeItem(localKey())}catch{}
  if(demo&&enabled()&&old&&data.items[0]&&!data.items[0].seen&&!old.items.some(x=>x.id===data.items[0].id)){
   const item=data.items[0],h=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',hour:'2-digit',hourCycle:'h23'}).format())
   if(item.kind==='test'||(item.kind!=='thought'&&wants(item.kind)&&(!wants('quiet')||h>=8&&h<23)))showBanner(item)
  }
  pairCay.setNotices(data.items)
  if(!old||sheet.open||JSON.stringify(old.items)!==JSON.stringify(data.items))renderRows()
  update()
 }
 async function sync(){
  if(!db||loading||busy||!cayOnline()||document.hidden)return
  const client=db,seq=++serial
  loading=true
  try{
   const data=await call(client,'list')
   if(seq!==serial||client!==db)return
   apply(data)
   if(pending)await visit(pending)
  }catch{
   if(seq===serial&&sheet.open)message('無法更新消息，請稍後再試。',true)
  }finally{if(client===db)loading=false}
 }
 function resultMessage(op,text){
  if(op==='miss')missResult(text)
  else if(op==='beat')beatResult(text)
  else message(text)
 }
 async function perform(op,params={},task){
  if(!db||busy||!cayOnline())return
  const client=db
  ++serial;busy=true;message();update()
  try{
   const data=task?await task(client):await call(client,op,params)
   if(client!==db)return
   if(data&&op!=='miss')apply(data)
   if(data?.status==='wait'){resultMessage(op,'剛剛已經送過了，等一下再試。');return}
   return data
  }catch(e){
   if(client===db)resultMessage(op,e?.name==='NotAllowedError'?'尚未允許通知，請在裝置設定中開啟。':'這次未能完成，請確認連線後再試。')
  }finally{
   if(client===db){busy=false;update();renderRows()}
  }
 }
 function embrace(received){
  popup();awake();reset();near();kind=2;act=idle=petals=t;finalTime=-100
  words10=received?['收到了嗎？','嗯，好暖。']:['這個擁抱給你。','再抱一下。']
  info(received?'收到另一半的擁抱':'已回送一個擁抱')
 }
 function beatResult(text){
  const label=$('#beatStatus')
  clearTimeout(beatTimer);label.textContent=text;label.hidden=false
  beatTimer=setTimeout(()=>label.hidden=true,4500)
 }
 // Keep the grace period entirely on the device. A cancelled tap makes no RPC.
 function missResult(text=''){
  clearTimeout(feedbackTimer)
  feedback.hidden=!text;feedback.textContent=text
  if(text)feedbackTimer=setTimeout(()=>missResult(),3200)
 }
 function cancelMiss(text=''){
  if(!queuedMiss)return
  clearTimeout(queuedMiss);queuedMiss=null
  missResult(text);update()
 }
 function releaseHearts(){
  if(reducedMotion.matches)return
  for(let i=0;i<7;i++){
   const heart=node('span','♥')
   heart.className='missHeart';heart.setAttribute('aria-hidden','true')
   heart.style.setProperty('--drift',(i-3)*28+'px')
   heart.style.animationDelay=(i%3)*.12+'s'
   miss.append(heart)
   setTimeout(()=>heart.remove(),2300)
  }
 }
 function queueMiss(gesture='miss'){
  if(!db){
   if(user16||loggingIn){info('正在連線，請稍後再試。');return}
   wantsPanel=false;open16(true);after18='miss';return
  }
  if(miss.disabled||queuedMiss||sendingMiss||cooldown||!cayOnline())return
  const client=db
  selected=gesture
  if(gesture==='miss')missResult()
  else missResult('即將送出「'+pairCay.label(gesture)+'」')
  queuedMiss=setTimeout(async()=>{
   queuedMiss=null
   if(client!==db||document.hidden||!cayOnline()||busy||document.querySelector('dialog[open]')){
    missResult('未送出');update();return
   }
   sendingMiss=true
   const data=await perform('miss',{},()=>pairCay.send(gesture))
   if(client!==db)return
   sendingMiss=false
   if(data){
    cooldown=setTimeout(()=>{cooldown=null;update()},1000)
    missResult(gesture==='miss'?'今天已經想你 '+data.times+' 次了':data.status==='merged'?'已保留這份邀請，不會重複提醒':'已送出「'+pairCay.label(gesture)+'」')
    releaseHearts()
   }
   update()
  },grace)
  update()
 }
 window.addEventListener('pagehide',()=>cancelMiss())
 window.addEventListener('offline',()=>cancelMiss('離線中，想念未送出'))
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelMiss('已取消，想念未送出')})
 async function signal(op,id=id16()){
  const data=await perform(op,{id})
  if(!data)return
  if(op==='hug'&&sheet.open)embrace(false)
  if(op==='beat')beatResult('已送出同步心跳邀請')
 }
 async function visit(id,direct=false){
  if(!idOk(id))return
  pending=id
  if(location.hash.startsWith('#notice='))history.replaceState(null,'',location.pathname+location.search)
  if(!db){options=false;wantsPanel=true;open16(true);info('登入後會帶你查看這則消息。');return}
  if(!cayOnline()){show();return}
  if(editor.open||recording||!$('#memoryForm').hidden){
   pending='';info('先完成手上的事，再從鈴鐺查看消息。');return
  }
  if(busy||busy16){
   clearTimeout(retryVisit)
   retryVisit=setTimeout(()=>{if(pending===id)visit(id,direct)},450)
   return
  }
  pending=''
  const activeClient=db
  const data=await perform('seen',{id})
  if(db!==activeClient||pending)return
  if(!data){show();message('無法更新消息，請稍後再試。');return}
  const item=data.items.find(row=>row.id===id)
  if(!item){show();message('這則消息已失效或無法查看，可能已讀取或收回。',true);return}
  if(['chat','voice','missed'].includes(item.kind)){
   if(activeClient===db){
    if(!$('#voicePanel').open)chatCay.open(false,item.kind)
    if(item.kind==='voice')voiceCay.refresh()
   }
   return
  }
  if(['thought','invite','answer'].includes(item.kind)){
   await pairCay.sync()
   if(activeClient!==db||editor.open||recording||!$('#memoryForm').hidden)return
   if(!pairCay.focus(item)){show();message(titleFor(item)+' · 這份心意已收到。')}
   return
  }
  if(['letter','bottle','reply','capsule'].includes(item.kind)){
   const client=db
   if(!await sync16()||client!==db||!db){if(client===db){show();message(titleFor(item)+' · 同步尚未完成，請稍後再點一次。',true)}return}
   const mail=online16.find(row=>row.id===item.ref)
   if(!mail){show();message('這封信已不在共同信匣。');return}
   cloud16=true
   if(mail.bottle&&!direct)await spotlightBottle(mail.id,client)
   else read16(mail)
  }else if(item.kind==='gift')together.open('ticket',item.ref)
  else if(item.kind==='full')together.open('grow')
  else if(item.kind==='beat'||item.kind==='arrival')together.open('beat')
  else if(item.kind==='hug')embrace(true)
  else{
   show()
   const row=Array.from(rows.children).find(el=>el.dataset.notice===item.id)
   row?.classList.add('noticeSpot')
   row?.scrollIntoView({block:'nearest'})
   row?.querySelector('button')?.focus({preventScroll:true})
  }
 }
 async function readSubscription(){
  if(demo)return cfg16.mockPush?.current()||null
  if(!supported())return null
  const reg=await navigator.serviceWorker.getRegistration(new URL('./',location.href).href)
  if(!reg||reg.scope!==new URL('./',location.href).href)return null
  return reg.pushManager.getSubscription()
 }
 async function disable(client){
  const current=sub||await readSubscription().catch(()=>null)
  if(!current)return true
  const remote=client&&cayOnline()?Promise.race([call(client,'off',{endpoint:current.endpoint}).catch(()=>null),new Promise(resolve=>setTimeout(()=>resolve(null),3000))]):null
  let local=false
  try{local=await current.unsubscribe()}catch{}
  const data=await remote
  if(current===sub&&(data||local))sub=null
  return !!(data||local)
 }
 enable.onclick=async()=>{
  if(!demo&&apple&&!home){$('#openCay').click();return}
  const active=enabled()
  const result=await perform('subscribe',{},async client=>{
   if(active){
    if(!await disable(client))throw Error('disable')
    return call(client,'list')
   }
   if(demo)sub=cfg16.mockPush.create()
   else{
    if(await Notification.requestPermission()!=='granted'||client!==db){message('未允許通知，設定保持不變。');return}
    const reg=await navigator.serviceWorker.ready
    if(reg.scope!==new URL('./',location.href).href||client!==db)throw Error('registration')
    const key=Uint8Array.from(atob(model.key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
    if(sub&&!model.enabled)await sub.unsubscribe()
    const created=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
    if(db!==client){await created.unsubscribe();return}
    sub=created
   }
   const current=sub
   try{return await call(client,'subscribe',current.toJSON())}
   catch(e){await current.unsubscribe().catch(()=>{});if(sub===current)sub=null;throw e}
  })
  if(result)message(active?'已關閉這台裝置的通知。':demo?'模擬已開啟，可以傳送測試通知。':'已開啟通知。')
 }
 test.onclick=async()=>{
  if(await perform('test')&&!demo)message('已排入傳送，請查看這台裝置的通知。')
 }
 miss.onclick=()=>queuedMiss?cancelMiss('已撤銷，沒有送出'):queueMiss()
 beat.onclick=()=>signal('beat')
 $('#noticeTip').onclick=()=>show(true)
 bell.onclick=()=>show()
 $('#notificationPrefs').onclick=()=>show(true)
 $('#nRefresh').onclick=()=>{sync();pairCay.sync()}
 readAll.onclick=async()=>{
  // A newly arrived notice must stay unread even if the network is slow.
  const newest=model?.items[0]
  if(!newest||readAll.disabled)return
  const data=await perform('seen_all',{through_at:newest.at})
  if(!data||!sheet.open||options)return
  message(data.marked?'已將 '+data.marked+' 則消息標為已讀。':'消息都已讀取。')
 }
 $('#noticeLogin').onclick=()=>{wantsPanel=true;open16(true)}
 $('#closeNotices').onclick=()=>popup()
 $('#nDemo').onclick=async e=>{
  const sample=e.target.closest('button')?.dataset.sample
  if(!preview||!sample)return
  const result=await perform('sample',{},async client=>{
   const ok=await cfg16.simulate(sample)
   if(!ok){message(sample==='gift'?'範例券已送完。':'剛送過了，稍後再試。');return}
   return call(client,'list')
  })
  if(result){sync16();together.reconnect();if(status.hidden)message('已收到一則範例消息。')}
 }
 async function connect(client){
  db=client
  const existing=await readSubscription().catch(()=>null)
  if(client!==db)return
  sub=existing
  if(wantsPanel){wantsPanel=false;show(options)}else await sync()
 }
 function clear(){
  openedMail.clear()
  cancelMiss();missResult();clearTimeout(cooldown);cooldown=null;sendingMiss=false
  $('#beatStatus').hidden=true
  db=null;model=null;sub=null;pending='';wantsPanel=false;serial++
  busy=loading=false
  banner.hidden=true;rows.replaceChildren();message();update()
  if(sheet.open)sheet.close()
 }
 navigator.serviceWorker?.addEventListener('message',e=>{
  if(!e.source||e.source!==navigator.serviceWorker.controller)return
  if(e.data?.type==='heart-notice')visit(e.data.id)
  if(e.data?.type==='heart-preview'&&e.ports[0]&&idOk(e.data.id)){
   const channel=e.ports[0],client=db
   const respond=async()=>{
    if(!client||mode()!=='preview'||!cayOnline())return ''
    const data=await call(client,'list')
    if(client!==db||data.flags.private!==false)return ''
    const item=data.items.find(x=>x.id===e.data.id&&!x.seen&&x.kind===e.data.kind)
    if(!item)return ''
    if(item.kind==='chat')await chatCay.refresh(true)
    else if(mailKinds.includes(item.kind)&&!snippet(item)&&!busy16)await sync16()
    return client===db?snippet(item):''
   }
   respond().then(text=>channel.postMessage(text),()=>channel.postMessage(''))
  }
 })
 addEventListener('hashchange',()=>{if(location.hash.startsWith('#notice='))visit(location.hash.slice(8))})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
 setInterval(sync,demo?4500:30000)
 if(pending&&!wantsCayLogin())queueMicrotask(()=>visit(pending))
 if(preview&&!wantsCayLogin())queueMicrotask(()=>$('#login16').requestSubmit())
 return {resumeLogin(){if(pending&&!db)visit(pending)},connect,sync,disable,clear,update,cancelMiss,queueMiss,pairFeedback:missResult,renderRows,show,message,visit,mailRead}
}
