// Private two-person chat. The pairing code is 32 random bytes, never a user
// password. Only its fingerprint, random nonces and authenticated ciphertext
// cross the network. Bind messages to this room, sender seat and client UUID.
const chatKeys=(()=>{
 const bytes=new TextEncoder()
 const encode=data=>btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 const random=n=>crypto.getRandomValues(new Uint8Array(n))
 const aad=(tag,seat,id)=>bytes.encode(['heart-cay/chat/v1',tag,seat,id].join(':'))
 async function derive(code){
  if(!/^[a-zA-Z0-9_-]{43}$/.test(code))throw Error('code')
  const raw=decode(code)
  try{
   if(raw.length!==32||encode(raw)!==code)throw Error('code')
   const hash=await crypto.subtle.digest('SHA-256',raw)
   const tag=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
   const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
   return {key,tag}
  }finally{raw.fill(0)}
 }
 // Structured cloning keeps the CryptoKey non-extractable. Never use web
 // storage, the service worker cache or a plaintext fallback for chat.
 function device(owner,tag,key){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('heart-cay-chat-v1',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('keys')
   req.onerror=()=>reject(req.error)
   req.onsuccess=()=>{
    const db=req.result
    try{
     const tx=db.transaction('keys',key?'readwrite':'readonly'),store=tx.objectStore('keys')
     const name=owner+':'+tag
     const task=key?store.put(key,name):store.get(name)
     tx.oncomplete=()=>{db.close();resolve(task.result)}
     tx.onabort=()=>{db.close();reject(tx.error)}
    }catch(err){db.close();reject(err)}
   }
  })
 }
 async function encrypt(s,text,id=crypto.randomUUID()){
  const iv=random(12)
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(s.tag,s.seat,id)},s.key,bytes.encode(text))
  return {id,nonce:encode(iv),sealed:encode(sealed)}
 }
 async function decrypt(s,item){
  const sender=item.mine?s.seat:3-s.seat
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(item.nonce),additionalData:aad(s.tag,sender,item.id)},s.key,decode(item.sealed))
  return new TextDecoder('utf-8',{fatal:true}).decode(raw)
 }
 return {generate:()=>encode(random(32)),derive,device,encrypt,decrypt}
})()

function createChat(){
 const panel=$('#chatPanel'),link=$('#chatLink'),badge=$('#chatCount'),historyBox=$('#chatHistory')
 const log=$('#chatLog'),blank=$('#chatBlank'),older=$('#chatOlder'),setup=$('#chatSetup')
 const intro=$('#chatIntro'),join=$('#chatJoin'),backup=$('#chatBackup'),secret=$('#chatSecret'),code=$('#chatCode')
 const composer=$('#chatComposer'),input=$('#chatText'),send=$('#chatSend'),status=$('#chatStatus')
 const actions=$('#chatActions'),security=$('#chatSecurity'),latest=$('#chatLatest')
 const receipt=$('#chatReceipt'),sentTime=$('#chatSentTime'),readTime=$('#chatReadTime')
 const emoji=$('#chatEmoji'),picker=$('#chatPicker'),categories=$('#chatCategories'),faces=$('#chatFaces'),limit=$('#chatLimit')
 const sticker=$('#chatSticker'),tray=$('#chatStickerShelf'),preview=$('#chatStickerPreview'),discard=$('#chatDiscardSticker')
 const packs=$('#chatPacks'),grid=$('#chatStickers')
 // Only local artwork can match a sticker. Wordless scenes use pictograms
 // even on older clients. Their descriptive names are for screen readers.
 function pack(title,src,width,prefix,rects,cover=0){
  const tiles=rects.map(([name,x,y,right,bottom,action])=>{
   const fallback=action?prefix+action+prefix:null
   return {title,src,width,name,x,y,w:right-x,h:bottom-y,fallback,
    text:'\u2063'+(fallback||prefix+' '+name)}
  })
  return {title,tiles,cover:tiles[cover]}
 }
 const collections=[
  pack('小貓相伴','./icons/cat-duo.webp',1254,'🐱',[
   ['碰鼻子比愛心',0,0,414,409,'💗'],['幫你踩背',414,0,821,409,'🐾'],['舔舔額頭',821,0,1254,409,'👅'],
   ['一起躲紙箱',0,410,413,813,'📦'],['窩進懷裡',413,410,815,813,'🫂'],['一起玩毛線球',815,410,1254,813,'🧶'],
   ['餵你吃蛋糕',0,814,410,1254,'🍰'],['一起看書',410,814,819,1254,'📖'],['相擁入睡',819,814,1254,1254,'🌙']
  ],0),
  pack('海獺約會','./icons/otter-duo.webp',1254,'🦦',[
   ['牽手漂浮',0,0,415,407,'🤝'],['親親臉頰',415,0,831,407,'💋'],['背著你跑',831,0,1254,407,'💨'],
   ['送你一顆珍珠',0,408,424,827,'🐚'],['抱緊你',424,408,825,827,'🫂'],['為你戴花冠',825,408,1254,827,'🌼'],
   ['摸摸頭安慰你',0,828,399,1254,'🫶'],['一起玩水',399,828,829,1254,'💦'],['月亮上相依',829,828,1254,1254,'🌙']
  ],4),
  pack('白鵝日常','./icons/goose-duo.webp',1254,'🪿',[
   ['嘴碰嘴比愛心',0,0,390,406,'💗'],['追著草莓跑',390,0,826,406,'🍓'],['開心擊掌',826,0,1254,406,'🙌'],
   ['一起吃麵',0,407,414,821,'🍝'],['翅膀抱抱',414,407,815,821,'🫂'],['張翅幫你擋雨',815,407,1254,821,'☔'],
   ['背靠背鬧彆扭',0,822,392,1254,'💢'],['送你一束花',392,822,823,1254,'💐'],['相偎坐小船',823,822,1254,1254,'⛵']
  ],0),
  // Preserve the original otter labels so existing encrypted history still renders.
  pack('海獺','./icons/otters.webp',1254,'[心嶼貼圖]',[
   ['想你了',0,0,405,420],['抱抱',405,0,823,420],['親一個',823,0,1254,420],
   ['早安',0,420,410,825],['收到',410,420,820,825],['晚安',820,420,1254,825],
   ['辛苦了',0,825,414,1254],['對不起',414,825,800,1254],['愛你',800,825,1254,1254]
  ]),
  pack('白鵝','./icons/geese.webp',1254,'[心嶼貼圖 · 白鵝]',[
   ['鵝想你',12,0,408,412],['貼貼',408,0,820,412],['鵝愛你',820,0,1254,412],
   ['鵝餓了',0,412,397,831],['出發囉',397,412,815,831],['到家了',815,412,1254,831],
   ['哼',0,831,400,1254],['哄哄我',400,831,800,1254],['陪你睡',800,831,1254,1254]
  ])
 ]
 const artwork=new Map(collections.flatMap(group=>group.tiles.map(tile=>[tile.text,tile])))
 let choice=null
 const connecting='正在連接兩人的小島…'
 let supported=false
 try{supported=!!(window.isSecureContext&&window.crypto?.subtle&&window.indexedDB)}catch{}
 const node=(name,text)=>{const el=document.createElement(name);el.textContent=text;return el}
 let session,selected='',receiptId='',timer,seenTimer
 const active=s=>s&&s===session&&s.db===db16&&s.owner===user16?.id
 const atBottom=()=>historyBox.scrollHeight-historyBox.clientHeight-historyBox.scrollTop<55
 function report(message=''){
  status.textContent=message;status.hidden=!message
 }
 function count(n){
  badge.textContent=n>99?'99+':String(n);badge.hidden=!n
  link.setAttribute('aria-label',n?'聊天，'+n+' 則未讀訊息':'聊天')
 }
 function buttons(){
  const busy=!!session?.busy
  const hasDraft=tray.hidden?!!input.value.trim():!!choice
  send.disabled=busy||!session?.key||!hasDraft||!cayOnline()
  for(const btn of panel.querySelectorAll('#chatSetup button,#chatRecall,#chatOlder'))btn.disabled=busy||!cayOnline()
 }
 function state(){
  const s=session
  const ready=!!s?.key,locked=!!s?.tag&&!ready
  if(ready)voiceCay.bind(s)
  security.textContent=ready?'端對端加密':locked?'等待這台裝置配對':'端對端加密'
  setup.hidden=!s?.loaded||ready||!supported
  intro.hidden=locked||!!code.textContent
  backup.hidden=!code.textContent
  join.hidden=!locked
  historyBox.hidden=composer.hidden=!ready
  older.hidden=!s?.more
  blank.hidden=!!s?.items.size
  buttons()
 }
 function cancelRecall(){
  selected='';actions.hidden=true
  log.querySelector('.recalling')?.classList.remove('recalling')
 }
 function showRecall(id){
  if(!session?.items.get(id)?.mine||session.items.get(id).removed)return
  hideReceipt()
  setPicker()
  selected=id;actions.hidden=false
  for(const el of log.children)el.classList.toggle('recalling',el.dataset.id===id)
  $('#chatCancel').focus({preventScroll:true})
 }
 const fmtTime=new Intl.DateTimeFormat('zh-TW',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
 const fmtDate=new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'long',day:'numeric'})
 function hideReceipt(){
  if(!receiptId)return
  receiptId=''
  receipt.hidden=true
  for(const el of [sentTime,readTime]){el.textContent='';el.removeAttribute('datetime')}
  log.querySelector('.readStamp[aria-expanded=true]')?.setAttribute('aria-expanded','false')
 }
 function showReceipt(item,button){
  const close=receiptId===item.id
  hideReceipt()
  if(close)return
  setPicker()
  cancelRecall()
  receiptId=item.id
  for(const [el,iso] of [[sentTime,item.sent],[readTime,item.readAt]]){
   const time=new Date(iso)
   el.dateTime=iso
   el.textContent=fmtDate.format(time)+' '+fmtTime.format(time)
  }
  button.setAttribute('aria-expanded','true')
  receipt.hidden=false
  const bounds=button.getBoundingClientRect(),box=historyBox.getBoundingClientRect()
  if(bounds.bottom>box.bottom)historyBox.scrollTop+=bounds.bottom-box.bottom+8
  scheduleRead()
 }
 $('#hideReceipt').onclick=()=>{
  const button=log.querySelector('.readStamp[aria-expanded=true]')
  hideReceipt()
  button?.focus({preventScroll:true})
 }
 // Chat reminders refer to the room, not to an individual message.
 const unreadItems=s=>Array.from(s.items.values()).filter(x=>!x.mine&&!x.removed&&!x.read)
 function noticeText(){
  if(!active(session)||!session.key)return ''
  const item=unreadItems(session).filter(x=>!x.failed).sort((a,b)=>b.seq-a.seq)[0]
  if(!item)return ''
  return artwork.has(item.text)?'傳來一張貼圖':item.text
 }
 function locateNotice(s){
  if(!s.notice||!panel.open||!s.key)return
  const incoming=Array.from(s.items.values()).filter(x=>!x.mine&&!x.removed&&!x.failed).sort((a,b)=>a.seq-b.seq)
  if(s.more&&unreadItems(s).length<s.unread)return
  const aim=incoming.find(x=>!x.read)||incoming.at(-1)
  if(!aim){delete s.notice;return}
  const row=Array.from(log.children).find(el=>el.dataset.id===aim.id)
  if(!row)return
  delete s.notice
  row.classList.add('noticeSpot')
  row.scrollIntoView({block:'center'})
  scheduleRead()
 }
 function drawLog(s,scroll='auto'){
  if(!active(s)||!panel.open||!s.key)return
  if(receiptId&&(!s.items.get(receiptId)?.readAt||s.items.get(receiptId).removed))hideReceipt()
  const jump=scroll==='end'||scroll==='auto'&&atBottom()
  const offset=historyBox.scrollHeight-historyBox.scrollTop
  const list=document.createDocumentFragment()
  let previous=''
  for(const item of Array.from(s.items.values()).sort((a,b)=>a.seq-b.seq)){
   const time=new Date(item.sent),day=fmtDate.format(time)
   if(day!==previous){
    const label=node('div',day===fmtDate.format(new Date())?'今天':day)
    label.className='chatDay';list.append(label);previous=day
   }
   const line=node('div','')
   line.className='chatLine '+(item.mine?'mine':'theirs');line.dataset.id=item.id
   if(selected===item.id)line.classList.add('recalling')
   const tile=!item.removed&&!item.failed&&artwork.get(item.text)
   const bubble=tile?art(tile):node('div',item.removed?(item.mine?'你已收回訊息':'對方已收回訊息'):item.failed?'無法解密這則訊息':item.text)
   bubble.classList.add('bubble');bubble.dir='auto'
   if(item.removed||item.failed)line.classList.add('tombstone')
   const meta=node('div','')
   meta.className='chatMeta'
   let footer=meta
   if(item.mine&&!item.removed){
    const undo=node('button','')
    undo.className='chatUndo'
    undo.type='button';undo.title='收回這則訊息';undo.setAttribute('aria-label',undo.title)
    undo.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h.1m5.9 0h.1m5.9 0h.1"/></svg>'
    undo.onclick=()=>showRecall(item.id)
    meta.append(undo)
    if(item.read&&item.readAt&&Number.isFinite(Date.parse(item.readAt))){
     footer=node('button','')
     footer.type='button';footer.className='readStamp'
     footer.title='查看已讀時間'
     footer.setAttribute('aria-label','已讀，查看送出和已讀時間')
     footer.setAttribute('aria-controls',receipt.id)
     footer.setAttribute('aria-expanded',String(item.id===receiptId))
     footer.onclick=()=>showReceipt(item,footer)
     meta.append(footer)
    }
    footer.append(node('span',item.read?'已讀':item.delivered?'已送達':'已送出'))
   }
   const stamp=node('time',fmtTime.format(time))
   stamp.dateTime=item.sent;footer.append(stamp)
   line.append(bubble,meta);list.append(line)
  }
  log.replaceChildren(list)
  if(selected&&s.items.get(selected)?.removed)cancelRecall()
  state()
  if(s.notice)locateNotice(s)
  else if(jump){historyBox.scrollTop=historyBox.scrollHeight;latest.hidden=true}
  else if(scroll==='older')historyBox.scrollTop=historyBox.scrollHeight-offset
  scheduleRead()
 }
 function errorMessage(error){
  if(!cayOnline())return '目前離線，連線後會自動同步。'
  if(!supported)return '這台裝置無法安全加密，已停止聊天。請使用支援加密的瀏覽器。'
  if(error?.message==='code')return '配對碼不符，請核對完整的 43 個字元。'
  if(error?.message==='device')return '無法在此裝置保存金鑰。請檢查網站儲存權限。'
  return '暫時無法同步，請稍後再試。'
 }
 async function call(s,op,params={}){
  if(!active(s)||!cayOnline())throw Error('offline')
  const {data,error}=await s.db.rpc('heart_chat',{op,params:{tag:s.tag,...params}})
  if(!active(s))throw Error('expired')
  if(error?.code==='42501'){clear();throw Error('access')}
  if(error||!data)throw Error('network')
  return data
 }
 // Serialize reads and writes so late responses cannot restore a recalled message.
 function enqueue(task,manual=false){
  const s=session
  if(!active(s)||manual&&s.busy)return
  if(manual){s.busy=true;buttons();report()}
  s.tail=s.tail.then(async()=>{
   if(!active(s))return
   try{await task(s)}
   catch(error){
    if(active(s)){
     s.retry=true
     report(errorMessage(error))
    }
   }finally{
    if(active(s)&&manual){s.busy=false;buttons()}
   }
  })
  return s.tail
 }
 async function accept(s,page){
  const updates=await Promise.all(page.items.map(async item=>{
   if(!item.removed){
    try{item.text=await chatKeys.decrypt(s,item)}
    catch{item.failed=true}
   }
   return item
  }))
  if(!active(s))return
  for(const item of updates)s.items.set(item.id,item)
 }
 async function deliver(s){
  const ids=Array.from(s.items.values()).filter(x=>!x.mine&&!x.removed&&!x.failed&&!x.delivered).map(x=>x.id)
  while(ids.length)await call(s,'ack',{ids:ids.splice(0,80)})
 }
 async function sync(s,scroll='auto'){
  if(!supported||!cayOnline())throw Error('offline')
  if(!s.key){
   const data=await call(s,'status')
   if(status.textContent===connecting)report()
   s.loaded=true;s.tag=data.tag;s.seat=data.seat;count(data.unread)
   if(s.tag){
    code.textContent=''
    try{s.key=await chatKeys.device(s.owner,s.tag)}catch{throw Error('device')}
    if(!active(s))return
   }
   state()
   if(!s.key)return
   secret.value=''
  }
  let more,dirty=false
  do{
   const page=await call(s,'sync',{since:s.revision})
   // Old receipts and recalls can change outside the loaded window. Do not
   // let such an update advance the pagination cursor past unseen history.
   if(s.more)page.items=page.items.filter(row=>row.seq>=s.first)
   if(panel.open&&!atBottom()&&s.revision!=null&&page.items.some(row=>!row.mine&&!row.removed&&!row.read&&!s.items.has(row.id)))latest.hidden=false
   await accept(s,page)
   if(!active(s))return
   if(s.revision==null){s.more=page.more;s.first=page.items[0]?.seq}
   more=s.revision!=null&&page.more
   dirty=dirty||page.items.length>0
   s.revision=page.revision;s.unread=page.unread;count(page.unread)
   if(!page.unread)latest.hidden=true
  }while(more)
  while(s.notice&&panel.open&&s.more&&unreadItems(s).length<s.unread){
   const page=await call(s,'older',{before:s.first})
   if(!active(s)||!page.items.length||page.items[0].seq>=s.first)break
   await accept(s,page)
   if(!active(s))return
   s.more=page.more;s.first=page.items[0].seq;dirty=true
  }
  if(dirty||s.redraw||s.notice){drawLog(s,scroll);s.redraw=false}
  if(dirty)alertsCay.sync()
  await deliver(s)
  scheduleRead()
 }
 function refresh(forPreview=false){
  const s=session
  buttons()
  if(!active(s)||(document.hidden&&forPreview!==true))return
  if(!supported||!cayOnline()){report(errorMessage());return}
  if(s.refreshing){s.again=true;return s.tail}
  s.refreshing=true
  return enqueue(async current=>{
   try{
    if(current.retry||!current.loaded||status.textContent.startsWith('目前離線'))report()
    current.retry=false
    await sync(current)
   }finally{
    current.refreshing=false
    if(current.again){current.again=false;queueMicrotask(refresh)}
   }
  })
 }
 function visibleIds(s){
  if(s.notice||!panel.open||$('#voicePanel').open||document.hidden||!panel.getClientRects().length||!s.key||!cayOnline())return []
  const box=historyBox.getBoundingClientRect(),ids=[]
  if(box.height<1||box.width<1)return ids
  for(const row of log.querySelectorAll('.theirs')){
   const item=s.items.get(row.dataset.id)
   if(!item||item.failed||item.read||item.removed)continue
   const bubble=row.querySelector('.bubble')
   if(bubble.classList.contains('chatArt')){
    const img=bubble.querySelector('img')
    if(!img?.complete||!img.naturalWidth)continue
   }
   const bounds=bubble.getBoundingClientRect()
   const visible=Math.min(box.bottom,bounds.bottom)-Math.max(box.top,bounds.top)
   if(visible>0&&visible>=Math.min(bounds.height,box.height)*.5)ids.push(item.id)
  }
  return ids.slice(0,80)
 }
 function scheduleRead(){
  clearTimeout(seenTimer)
  if(!session||!panel.open||document.hidden)return
  seenTimer=setTimeout(()=>{
   if(!session||!visibleIds(session).length)return
   enqueue(async s=>{
    const ids=visibleIds(s)
    if(!ids.length)return
    await call(s,'read',{ids})
    await sync(s)
   })
  },260)
 }
 latest.onclick=()=>{latest.hidden=true;historyBox.scrollTop=historyBox.scrollHeight;scheduleRead()}
 historyBox.addEventListener('scroll',()=>{
  if(atBottom())latest.hidden=true
  scheduleRead()
 },{passive:true})
 older.onclick=()=>enqueue(async s=>{
  const page=await call(s,'older',{before:s.first})
  await accept(s,page)
  if(!active(s))return
  s.more=page.more;s.first=page.items[0]?.seq
  drawLog(s,'older')
  await deliver(s)
 },true)

 // Keep the native keyboard down while picking. Each choice edits only the
 // draft, using the same UTF-16 offsets as textarea selection and maxlength.
 function insertEmoji(symbol){
  const start=input.selectionStart,end=input.selectionEnd
  if(input.value.length-(end-start)+symbol.length>input.maxLength){
   limit.hidden=false
   return
  }
  limit.hidden=true
  input.setRangeText(symbol,start,end,'end')
  input.dispatchEvent(new Event('input',{bubbles:true}))
  if(input.selectionEnd===input.value.length)input.scrollTop=input.scrollHeight
 }
 function showCategory(tab,symbols){
  for(const btn of categories.children)btn.setAttribute('aria-pressed',String(btn===tab))
  faces.setAttribute('aria-label',tab.textContent)
  faces.replaceChildren(...symbols.split(' ').map(symbol=>{
   const btn=node('button',symbol)
   btn.type='button'
   btn.onclick=()=>insertEmoji(symbol)
   return btn
  }))
  faces.scrollTop=0
 }
 for(const [name,symbols] of [
  ['甜蜜','🥰 😘 🥺 🫶 🤗 🫂 ❤️ 🩷 💕 💗 💖 💌 😍 💋 🌹 💐 🧸 ✨'],
  ['心情','😊 😆 😂 🤣 😜 🤭 😉 😌 😎 🤩 🥳 🫠 😳 🥹 😭 😤 😴 😇'],
  ['日常','👋 👍 👌 🙌 🙏 💪 ☀️ 🌙 🌈 🌊 🏝️ 🌅 ☕️ 🍰 🍓 🍜 🐶 🐱']
 ]){
  const tab=node('button',name)
  tab.type='button'
  tab.onclick=()=>showCategory(tab,symbols)
  categories.append(tab)
 }
 function art(tile){
  const frame=node('span',''),img=new Image()
  frame.className='chatArt'
  frame.setAttribute('role','img')
  frame.setAttribute('aria-label',tile.title+'貼圖，'+tile.name)
  frame.style.aspectRatio=tile.w+'/'+tile.h
  img.alt='';img.draggable=false
  img.style.width=100*tile.width/tile.w+'%'
  img.style.left=-100*tile.x/tile.w+'%'
  img.style.top=-100*tile.y/tile.h+'%'
  img.onload=()=>{if(log.contains(frame))scheduleRead()}
  img.onerror=()=>{frame.textContent=tile.fallback||'[貼圖] '+tile.name}
  img.src=tile.src
  frame.append(img)
  return frame
 }
 function choose(tile,selectedButton){
  choice=tile
  preview.replaceChildren(...(tile?[art(tile)]:[]))
  preview.hidden=discard.hidden=!tile
  input.hidden=emoji.hidden=sticker.hidden=!!tile
  send.setAttribute('aria-label',tile?'傳送貼圖，'+tile.name:'傳送訊息')
  for(const btn of grid.children)btn.setAttribute('aria-pressed',String(btn===selectedButton))
  buttons()
 }
 function showPack(tab,group){
  if(tab.getAttribute('aria-pressed')==='true')return
  if(choice)choose(null)
  for(const btn of packs.children)btn.setAttribute('aria-pressed',String(btn===tab))
  grid.setAttribute('aria-label',group.title+'貼圖')
  grid.replaceChildren(...group.tiles.map(tile=>{
   const btn=node('button','')
   btn.type='button'
   btn.setAttribute('aria-label',tile.name)
   btn.setAttribute('aria-pressed','false')
   btn.append(art(tile))
   btn.onclick=()=>{
    const stick=atBottom()
    choose(tile,btn)
    if(stick)historyBox.scrollTop=historyBox.scrollHeight
    scheduleRead()
   }
   return btn
  }))
  grid.scrollTop=0
  scheduleRead()
 }
 function preparePacks(){
  for(const group of collections){
   const tab=node('button',''),cover=group.cover
   tab.type='button'
   tab.setAttribute('aria-label',group.title)
   tab.setAttribute('aria-controls',grid.id)
   // A little speech bubble identifies the two captioned collections.
   const icon=art(cover.fallback?cover:{...cover,h:Math.round(cover.h*.65)})
   icon.setAttribute('aria-hidden','true')
   tab.append(icon)
   if(!cover.fallback){
    const badge=node('span','')
    badge.className='captionBadge'
    badge.setAttribute('aria-hidden','true')
    badge.innerHTML='<svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 2h12a5 5 0 0 1 5 5v7a5 5 0 0 1-5 5h-6l-6 4v-4a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Z"/><path stroke="white" stroke-linecap="round" stroke-width="2.6" d="M7 10h.1m4.9 0h.1m4.9 0h.1"/></svg>'
    tab.append(badge)
   }
   tab.onclick=()=>showPack(tab,group)
   packs.append(tab)
  }
 }
 function setPicker(next=null){
  if(!next&&picker.hidden&&tray.hidden&&!choice)return
  const stick=atBottom()
  if(next){hideReceipt();input.blur()}
  if(next===picker&&!faces.childElementCount)categories.firstElementChild.click()
  if(next===tray&&!grid.childElementCount){
   if(!packs.childElementCount)preparePacks()
   packs.firstElementChild.click()
  }
  for(const [btn,box,title] of [[emoji,picker,'表情符號'],[sticker,tray,'貼圖']]){
   box.hidden=box!==next
   btn.setAttribute('aria-expanded',String(!box.hidden))
   btn.setAttribute('aria-label',(box.hidden?'':'收起')+title)
  }
  if(choice)choose(null)
  limit.hidden=true
  buttons()
  if(stick)historyBox.scrollTop=historyBox.scrollHeight
  scheduleRead()
 }
 emoji.onclick=ev=>{
  setPicker(picker.hidden?picker:null)
  if(!picker.hidden&&ev.detail===0)categories.querySelector('[aria-pressed=true]').focus({preventScroll:true})
 }
 sticker.onclick=ev=>{
  setPicker(tray.hidden?tray:null)
  if(!tray.hidden&&ev.detail===0)packs.querySelector('[aria-pressed=true]').focus({preventScroll:true})
 }
 discard.onclick=()=>{setPicker();sticker.focus({preventScroll:true})}
 input.onfocus=()=>{hideReceipt();setPicker()}
 historyBox.addEventListener('click',ev=>{
  if(!ev.target.closest('.readStamp'))hideReceipt()
  setPicker()
 })
 panel.addEventListener('cancel',ev=>{
  if(receiptId){ev.preventDefault();$('#hideReceipt').click();return}
  if(picker.hidden&&tray.hidden)return
  ev.preventDefault()
  const trigger=tray.hidden?emoji:sticker
  setPicker()
  trigger.focus({preventScroll:true})
 })
 function resize(){
  if(!panel.open)return
  const viewport=window.visualViewport
  const stick=atBottom()
  panel.style.setProperty('--chat-height',(viewport?.height||innerHeight)+'px')
  panel.style.setProperty('--chat-y',(viewport?.offsetTop||0)+'px')
  if(!input.hidden){
   input.style.height='auto'
   input.style.height=Math.min(104,input.scrollHeight)+'px'
  }
  if(stick)historyBox.scrollTop=historyBox.scrollHeight
  scheduleRead()
 }
 function open(stacked=false,notice=null){
  if(!user16){open16(true);after18='chat';return}
  if(!session&&db16)connect(db16)
  if(session)session.notice=notice==='chat'
  $('#chatTitle').textContent=({missed:'未接來電',voice:'語音來電',chat:'未讀悄悄話'})[notice]||'悄悄話'
  if(stacked===true){if(!panel.open)panel.showModal()}
  else popup(panel)
  state();resize()
  if(session?.key&&!session.notice)drawLog(session,'end')
  else if(!session?.loaded)report(connecting)
  refresh()
 }
 link.onclick=open
 $('#voicePanel').addEventListener('close',resize)
 $('#chatClose').onclick=()=>panel.close()
 panel.addEventListener('close',()=>{
  hideReceipt()
  setPicker()
  clearTimeout(seenTimer);cancelRecall();latest.hidden=true
  secret.value='';code.textContent=''
  log.replaceChildren()
  $('#chatTitle').textContent='悄悄話'
  if(session){session.redraw=true;delete session.notice}
 })
 $('#chatCreate').onclick=()=>{
  code.textContent=chatKeys.generate()
  state()
 }
 $('#chatCopy').onclick=async()=>{
  try{await navigator.clipboard.writeText(code.textContent);report('已複製。請妥善保管，勿貼在公開場所。')}
  catch{report('請長按配對碼，選擇複製。')}
 }
 function pair(value){
  return enqueue(async s=>{
   const next=await chatKeys.derive(value.trim())
   const room=await call(s,'status')
   if(room.tag&&next.tag!==room.tag){s.tag=room.tag;code.textContent='';state();throw Error('code')}
   try{await chatKeys.device(s.owner,next.tag,next.key)}catch{throw Error('device')}
   const data=room.tag?room:await call(s,'pair',{tag:next.tag})
   if(!active(s))return
   s.tag=data.tag;s.key=next.key;s.seat=data.seat;s.redraw=true
   code.textContent='';secret.value='';report();state();resize()
   await sync(s,'end')
  },true)
 }
 $('#chatConfirm').onclick=()=>pair(code.textContent)
 join.onsubmit=ev=>{ev.preventDefault();pair(secret.value)}
 input.oninput=()=>{buttons();resize()}
 input.onkeydown=ev=>{
  if(ev.key==='Enter'&&!ev.shiftKey&&!ev.isComposing&&ev.keyCode!==229){
   ev.preventDefault()
   if(!send.disabled)composer.requestSubmit()
  }
 }
 composer.onsubmit=ev=>{
  ev.preventDefault()
  const draft=input.value,tile=choice,text=tile?tile.text:draft.trim()
  if(send.disabled||!text||text.length>1000)return
  if(!tile){
   if(picker.hidden)input.focus({preventScroll:true})
   else setPicker()
  }
  enqueue(async s=>{
   // Preserve the encrypted envelope across an ambiguous transport failure.
   if(s.pending?.text!==text)s.pending={text,payload:await chatKeys.encrypt(s,text)}
   const payload=s.pending.payload
   await call(s,'send',payload)
   s.pending=null
   if(tile){
    if(choice===tile)setPicker()
   }else if(input.value===draft)input.value=''
   resize()
   await sync(s,'end')
  },true)
 }
 $('#chatCancel').onclick=cancelRecall
 $('#chatRecall').onclick=()=>{
  const id=selected
  if(id)enqueue(async s=>{
   await call(s,'recall',{id})
   cancelRecall()
   await sync(s)
  },true)
 }
 function connect(db){
  if(session?.db===db)return
  clear()
  const s=session={db,owner:user16.id,items:new Map(),tail:Promise.resolve(),redraw:true}
  if(db.channel&&!cfg16.demoSeat){
   const channel=db.channel('chat-tick')
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'heart_chat_tick'},()=>{
     if(active(s)){refresh();voiceCay.refresh()}
    })
    .subscribe(value=>{
     s.linked=value==='SUBSCRIBED'
     if(active(s)&&s.linked)refresh()
    })
   s.disconnect=()=>db.removeChannel(channel)
  }
  const poll=()=>{
   if(!active(s))return
   refresh()
   timer=setTimeout(poll,s.linked?20000:panel.open?2800:8000)
  }
  poll()
 }
 function clear(){
  voiceCay.clear()
  hideReceipt()
  setPicker()
  grid.replaceChildren()
  for(const tab of packs.children)tab.setAttribute('aria-pressed','false')
  clearTimeout(timer);clearTimeout(seenTimer)
  const old=session
  session=null
  old?.disconnect?.()
  if(old){old.key=old.pending=null;old.items.clear()}
  if(panel.open)panel.close()
  cancelRecall();report();count(0);latest.hidden=true
  input.value=secret.value=code.textContent=''
  log.replaceChildren()
  state()
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
 window.addEventListener('resize',resize)
 window.visualViewport?.addEventListener('resize',resize)
 window.visualViewport?.addEventListener('scroll',resize)
 return {connect,clear,open,refresh,noticeText}
}
