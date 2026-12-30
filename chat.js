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
 async function encrypt(s,text){
  const id=crypto.randomUUID(),iv=random(12)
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
 const emoji=$('#chatEmoji'),picker=$('#chatPicker'),categories=$('#chatCategories'),faces=$('#chatFaces'),limit=$('#chatLimit')
 const connecting='正在連接兩人的小島…'
 let supported=false
 try{supported=!!(window.isSecureContext&&window.crypto?.subtle&&window.indexedDB)}catch{}
 const node=(name,text)=>{const el=document.createElement(name);el.textContent=text;return el}
 let session,selected='',timer,seenTimer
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
  send.disabled=busy||!session?.key||!input.value.trim()||!cayOnline()
  for(const btn of panel.querySelectorAll('#chatSetup button,#chatRecall,#chatOlder'))btn.disabled=busy||!cayOnline()
 }
 function state(){
  const s=session
  const ready=!!s?.key,locked=!!s?.tag&&!ready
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
  setPicker(false)
  selected=id;actions.hidden=false
  for(const el of log.children)el.classList.toggle('recalling',el.dataset.id===id)
  $('#chatCancel').focus({preventScroll:true})
 }
 const fmtTime=new Intl.DateTimeFormat('zh-TW',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
 const fmtDate=new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'long',day:'numeric'})
 function drawLog(s,scroll='auto'){
  if(!active(s)||!panel.open||!s.key)return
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
   const bubble=node('div',item.removed?(item.mine?'你已收回訊息':'對方已收回訊息'):item.failed?'無法解密這則訊息':item.text)
   bubble.className='bubble';bubble.dir='auto'
   if(item.removed||item.failed)line.classList.add('tombstone')
   const meta=node('div','')
   meta.className='chatMeta'
   if(item.mine&&!item.removed){
    const undo=node('button','')
    undo.type='button';undo.title='收回這則訊息';undo.setAttribute('aria-label',undo.title)
    undo.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h.1m5.9 0h.1m5.9 0h.1"/></svg>'
    undo.onclick=()=>showRecall(item.id)
    meta.append(undo)
    meta.append(node('span',item.read?'已讀':item.delivered?'已送達':'已送出'))
   }
   const stamp=node('time',fmtTime.format(time))
   stamp.dateTime=item.sent;meta.append(stamp)
   line.append(bubble,meta);list.append(line)
  }
  log.replaceChildren(list)
  if(selected&&s.items.get(selected)?.removed)cancelRecall()
  state()
  if(jump){historyBox.scrollTop=historyBox.scrollHeight;latest.hidden=true}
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
   s.revision=page.revision;count(page.unread)
   if(!page.unread)latest.hidden=true
  }while(more)
  if(dirty||s.redraw){drawLog(s,scroll);s.redraw=false}
  if(dirty)alertsCay.sync()
  await deliver(s)
  scheduleRead()
 }
 function refresh(){
  const s=session
  buttons()
  if(!active(s)||document.hidden)return
  if(!supported||!cayOnline()){report(errorMessage());return}
  if(s.refreshing){s.again=true;return}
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
  if(!panel.open||document.hidden||!panel.getClientRects().length||!s.key||!cayOnline())return []
  const box=historyBox.getBoundingClientRect(),ids=[]
  if(box.height<1||box.width<1)return ids
  for(const row of log.querySelectorAll('.theirs')){
   const item=s.items.get(row.dataset.id)
   if(!item||item.failed||item.read||item.removed)continue
   const bounds=row.getBoundingClientRect()
   if(Math.min(box.bottom,bounds.bottom)-Math.max(box.top,bounds.top)>=Math.min(24,bounds.height))ids.push(item.id)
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
 function setPicker(open){
  const hidden=!open
  if(picker.hidden===hidden)return
  const stick=atBottom()
  if(open){
   input.blur()
   if(!faces.childElementCount)categories.firstElementChild.click()
  }
  limit.hidden=true
  picker.hidden=hidden
  emoji.setAttribute('aria-expanded',String(open))
  emoji.setAttribute('aria-label',open?'收起表情符號':'表情符號')
  if(stick)historyBox.scrollTop=historyBox.scrollHeight
  scheduleRead()
 }
 emoji.onclick=ev=>{
  setPicker(picker.hidden)
  if(!picker.hidden&&ev.detail===0)categories.querySelector('[aria-pressed=true]').focus({preventScroll:true})
 }
 input.onfocus=()=>setPicker(false)
 historyBox.addEventListener('click',()=>setPicker(false))
 panel.addEventListener('cancel',ev=>{
  if(picker.hidden)return
  ev.preventDefault()
  setPicker(false)
  emoji.focus({preventScroll:true})
 })
 function resize(){
  if(!panel.open)return
  const viewport=window.visualViewport
  const stick=atBottom()
  panel.style.setProperty('--chat-height',(viewport?.height||innerHeight)+'px')
  panel.style.setProperty('--chat-y',(viewport?.offsetTop||0)+'px')
  input.style.height='auto'
  input.style.height=Math.min(104,input.scrollHeight)+'px'
  if(stick)historyBox.scrollTop=historyBox.scrollHeight
  scheduleRead()
 }
 function open(){
  if(!user16){open16(true);after18='chat';return}
  if(!session&&db16)connect(db16)
  popup(panel);state();resize()
  if(session?.key)drawLog(session,'end')
  else if(!session?.loaded)report(connecting)
  refresh()
 }
 link.onclick=open
 $('#chatClose').onclick=()=>panel.close()
 panel.addEventListener('close',()=>{
  setPicker(false)
  clearTimeout(seenTimer);cancelRecall();latest.hidden=true
  secret.value='';code.textContent=''
  log.replaceChildren()
  if(session)session.redraw=true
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
  const draft=input.value,text=draft.trim()
  if(send.disabled||!text||text.length>1000)return
  if(picker.hidden)input.focus({preventScroll:true})
  else setPicker(false)
  enqueue(async s=>{
   // Preserve the encrypted envelope across an ambiguous transport failure.
   if(s.pending?.text!==text)s.pending={text,payload:await chatKeys.encrypt(s,text)}
   const payload=s.pending.payload
   await call(s,'send',payload)
   s.pending=null
   if(input.value===draft)input.value=''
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
     if(active(s))refresh()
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
 return {connect,clear,open,refresh}
}
