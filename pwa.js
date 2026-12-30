// The install prompt is a browser capability, not a prerequisite for offline use.
let installOffer=null
let reachableCay=navigator.onLine
function cayOnline(){return navigator.onLine&&reachableCay}
window.addEventListener('beforeinstallprompt',event=>{
 event.preventDefault()
 installOffer=event
 window.dispatchEvent(new Event('cay-installable'))
})
function createCayApp(){
 const panelCay=$('#cayPanel'),launch=$('#launchCay'),flag=$('#cayFlag')
 const install=$('#installCay'),ready=$('#cayReady'),check=$('#checkCay')
 const apply=$('#applyCay'),status=$('#cayUpdateText'),caption=$('#appCaption')
 const upgrade=$('#cayUpgrade'),body=upgrade.parentElement,flagText=$('#cayFlagText')
 const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true
 const apple=/iPad|iPod|iPhone/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
 let installed=standalone,registration,available=false,updating=false,launchTimer
 const manual={
  apple:['用 Safari 開啟心嶼，點「分享」。','選擇「加入主畫面」。','開啟「打開為網頁 App」後點「加入」。'],
  android:['用 Chrome 開啟心嶼，點右上角「⋮」。','點「安裝並建立捷徑」或「加到主畫面」。','選擇「安裝」，再從主畫面打開心嶼。'],
  desktop:['在 Chrome 或 Edge 開啟心嶼。','點網址列的安裝圖示，再選擇「安裝」。','使用 Mac 的 Safari 時，可從「檔案」選擇「加入 Dock」。']
 }
 const quick=$('#quickInstall')
 function guide(key){
  $('#appleSteps').hidden=key!=='apple'
  for(const btn of $('#cayDevices').children)btn.setAttribute('aria-pressed',String(btn.dataset.device===key))
  $('#installSteps').replaceChildren(...manual[key].map(text=>{
   const li=document.createElement('li');li.textContent=text;return li
  }))
 }
 function updateFlag(){
  const waiting=!!(registration?.waiting&&registration.active)
  const showUpdate=waiting&&cayOnline()
  flag.hidden=cayOnline()&&!waiting
  flag.toggleAttribute('data-update',showUpdate)
  const text=showUpdate?'更新':'離線中 · 共同功能暫停'
  if(flagText.textContent!==text)flagText.textContent=text
  flag.setAttribute('aria-label',showUpdate?'心嶼有新版，查看更新':text)
  if(showUpdate&&body.firstElementChild!==upgrade)body.prepend(upgrade)
  if(!showUpdate&&body.lastElementChild!==upgrade)body.append(upgrade)
  panelCay.toggleAttribute('data-update',showUpdate)
  if(showUpdate&&apply.hidden&&panelCay.open)panelCay.scrollTop=0
  check.hidden=showUpdate
  caption.textContent=waiting?'有新版可用':installed?'離線與更新':'安裝、離線與更新'
  check.textContent=cayOnline()?'檢查更新':'重新連線'
  check.disabled=(cayOnline()&&!registration)||updating
  apply.hidden=!waiting;apply.disabled=updating||!cayOnline()
  install.hidden=installed||!installOffer
  quick.hidden=install.hidden
  $('#cayGuide').hidden=installed
  $('#cayTitle').textContent=showUpdate?'新版心嶼已備妥':installed?'心嶼 App':'安裝心嶼'
  $('#cayMode').textContent=showUpdate?'現在更新，或等一下再回來。':installed?'已加入這台裝置':'從主畫面，一步回到小島。'
  $('#laterCay').hidden=!showUpdate||updating
  $('#closeCay').setAttribute('aria-label',showUpdate?'稍後再更新':'關閉安裝設定')
  $('#cayHelp').hidden=!installed
  $('#cayHelp').textContent='已啟用獨立視窗。可在共同信匣登入時選擇保持登入。'
  ready.classList.toggle('ready',available)
  if(available)ready.textContent=cayOnline()?'已備妥':'離線使用中'
  if(!cayOnline())report('')
  if(showUpdate&&!updating)report('更新會重新開啟心嶼。若沒勾選「保持登入」，更新後需重新登入。')
 }
 function report(text){
  status.textContent=text
  status.hidden=!text
 }
 function showApp(shortcut=false){
  panelCay.classList.toggle('updateOnly',shortcut===true)
  updateFlag();popup(panelCay);panelCay.scrollTop=0
 }
 function opening(preview){
  clearTimeout(launchTimer)
  if(!launch.open)launch.showModal()
  launchTimer=setTimeout(()=>{if(launch.open)launch.close()},preview?4200:1650)
 }
 launch.onclose=()=>{clearTimeout(launchTimer);wakeIsland()}
 $('#skipLaunch').onclick=()=>launch.close()
 $('#playLaunch').onclick=()=>opening(true)
 $('#openCay').onclick=()=>showApp()
 flag.onclick=()=>showApp(flag.hasAttribute('data-update'))
 $('#laterCay').onclick=$('#closeCay').onclick=()=>popup()
 panelCay.addEventListener('close',()=>{
  if(location.hash==='#app')history.replaceState(null,'',location.pathname+location.search)
 })
 $('#cayDevices').onclick=event=>{
  const btn=event.target.closest('button')
  if(btn)guide(btn.dataset.device)
 }
 guide(apple?'apple':/Android/.test(navigator.userAgent)?'android':'desktop')
 window.addEventListener('cay-installable',updateFlag)
 window.addEventListener('appinstalled',()=>{
  installed=true;installOffer=null
  updateFlag()
 })
 quick.onclick=()=>installOffer?install.onclick():showApp()
 install.onclick=async()=>{
  const offer=installOffer
  if(!offer)return
  installOffer=null
  try{
   await offer.prompt()
   const choice=await offer.userChoice
   if(choice.outcome==='accepted'){
    if(!panelCay.open)showApp()
    report('已確認安裝，請依裝置提示完成。')
   }
  }catch{showApp();report('可依下方步驟加入主畫面。')}
  updateFlag()
 }
 function watch(worker){
  if(!worker)return
  worker.addEventListener('statechange',()=>{
   if(worker.state==='installed'||worker.state==='activated')updateFlag()
   if(worker.state==='redundant'){
    if(!available)ready.textContent='暫未備妥'
    report('未能下載完整版本，請稍後再試。')
   }
  })
 }
 async function register(){
  if(!('serviceWorker' in navigator)||!isSecureContext){ready.textContent='此瀏覽器暫不支援';return}
  // Preview fixture routes /a and /b are intentionally outside the app.
  if(!location.pathname.endsWith('/')&&!location.pathname.endsWith('/index.html'))return
  const sw=navigator.serviceWorker
  let wasControlled=!!sw.controller
  sw.addEventListener('controllerchange',()=>{
   if(updating){location.reload();return}
   if(wasControlled)report('新版本已在其他視窗啟用。下次開啟時會自動套用。')
   wasControlled=!!sw.controller
   updateFlag()
  })
  try{
   const scope=new URL('./',location.href).href
   const prior=await sw.getRegistration(scope)
   if(prior?.scope===scope&&prior.active){
    registration=prior
    available=true
   }else registration=await sw.register('./sw.js',{scope,updateViaCache:'none'})
   registration.addEventListener('updatefound',()=>watch(registration.installing))
   watch(registration.installing)
   updateFlag()
   if(available&&cayOnline()&&!registration.waiting)registration.update().catch(()=>{})
   const active=await sw.ready
   if(active.scope!==scope)return
   available=true
   updateFlag()
  }catch{ready.textContent='暫未備妥';report('離線檔案尚未備妥，請連線後重試。')}
 }
 check.onclick=async()=>{
  if(!cayOnline()){
   check.disabled=true
   await connection()
   report(cayOnline()?'已重新連線。':'仍然離線，請檢查裝置的網路。')
   return
  }
  if(!registration)return
  check.disabled=true;report('正在檢查更新…')
  try{
   await registration.update()
   report(registration.installing?'正在準備新版…':'目前是最新版本。')
  }catch{report('暫時無法檢查更新，請確認網路。')}
  updateFlag()
 }
 apply.onclick=()=>{
  if(!registration?.waiting||updating||!cayOnline())return
  if($('#voicePanel').open||!$('#voiceBar').hidden){report('請先結束通話，再更新心嶼。');return}
  if($('#chatText').value.trim()){report('聊天還有未送出的草稿，請先處理再更新。');return}
  if(opening16.size||retryReads16.size){report('正在同步拆信紀錄，請稍後再更新。');poll18();return}
  if(busy16||recording||editor.open||$('#memoryText').value.trim()){
   report('請先完成寫信、回憶草稿或錄影，再更新。');return
  }
  updating=true;updateFlag();report('正在更新心嶼…')
  registration.waiting.postMessage('install-update')
 }
 let probeId=0,retry,retryDelay=1000
 async function connection(){
  const id=++probeId
  clearTimeout(retry)
  let online=navigator.onLine
  // A shell served by a worker may start on a network with no internet.
  // HEAD bypasses the offline allowlist and never transmits account data.
  if(online&&navigator.serviceWorker?.controller){
   const controller=new AbortController()
   const timer=setTimeout(()=>controller.abort(),4500)
   try{
    const response=await fetch('./manifest.webmanifest',{method:'HEAD',credentials:'omit',cache:'no-store',signal:controller.signal})
    online=response.ok
   }catch{online=false}finally{clearTimeout(timer)}
  }
  if(id!==probeId)return
  reachableCay=online
  updateFlag()
  if(cayOnline()){
   retryDelay=1000
   if(user16){poll18();together.reconnect();alertsCay.sync();pairCay.reconnect();chatCay.refresh()}else restoreCayLogin()
  }else{
   together.pauseNetwork();pairCay.pause();chatCay.refresh()
   if(navigator.onLine){
    // An online event can arrive before a newly connected network routes requests.
    retry=setTimeout(connection,retryDelay)
    retryDelay=Math.min(15000,retryDelay*3)
   }
  }
  alertsCay.update()
  if(journal.open)render16()
  if(prefs.open)renderPrefs()
 }
 window.addEventListener('online',()=>{retryDelay=1000;connection();if(!registration)register()})
 window.addEventListener('offline',connection)
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&cayOnline()&&registration&&!registration.waiting)
   registration.update().catch(()=>{})
 })
 updateFlag()
 if(standalone)opening(false)
 else if(location.hash==='#app')showApp()
 register()
 connection()
}
