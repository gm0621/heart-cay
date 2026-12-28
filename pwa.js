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
 const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true
 const apple=/iPad|iPod|iPhone/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
 let installed=standalone,registration,available=false,updating=false,launchTimer
 const manual={
  apple:['用 Safari 開啟心嶼，點「分享」。','選擇「加入主畫面」。','開啟「打開為網頁 App」後點「加入」。'],
  android:['用 Chrome 開啟心嶼，點右上角「⋮」。','點「安裝並建立捷徑」或「加到主畫面」。','選擇「安裝」，再從主畫面打開心嶼。'],
  desktop:['在 Chrome 或 Edge 開啟心嶼。','點網址列的安裝圖示，再選擇「安裝」。','使用 Mac 的 Safari 時，可從「檔案」選擇「加入 Dock」。']
 }
 const home=$('#takeHome')
 let deferred=false,wasInstalled=false
 try{wasInstalled=localStorage.getItem('heartCay.installed')==='yes'}catch{}
 try{deferred=Number(localStorage.getItem('heartCay.defer'))>Date.now()}catch{}
 $('#laterInstall').onclick=()=>{
  deferred=true
  try{localStorage.setItem('heartCay.defer',String(Date.now()+7*86400000))}catch{}
  updateFlag()
 }
 function guide(key){
  $('#appleSteps').hidden=key!=='apple'
  for(const btn of $('#cayDevices').children)btn.setAttribute('aria-pressed',String(btn.dataset.device===key))
  $('#installSteps').replaceChildren(...manual[key].map(text=>{
   const li=document.createElement('li');li.textContent=text;return li
  }))
 }
 function updateFlag(){
  const waiting=!!(registration?.waiting&&registration.active)
  flag.hidden=cayOnline()&&!waiting
  flag.textContent=!cayOnline()?'離線中 · 共同功能暫停':'有新版心嶼　›'
  caption.textContent=waiting?'有新版可用':installed?'離線與更新':'安裝、離線與更新'
  check.textContent=cayOnline()?'檢查更新':'重新連線'
  check.disabled=(cayOnline()&&!registration)||updating
  apply.hidden=!waiting;apply.disabled=updating||!cayOnline()
  install.hidden=installed||!installOffer
  home.hidden=installed||deferred||!flag.hidden||(wasInstalled&&!installOffer)
  $('#quickTip').textContent=installOffer?'立即安裝':apple?'加入主畫面':'查看安裝方式'
  $('#cayGuide').hidden=installed
  $('#cayTitle').textContent=installed?'心嶼 App':'安裝心嶼'
  $('#cayMode').textContent=installed?'已加入這台裝置':'從主畫面，一步回到小島。'
  $('#cayHelp').hidden=!installed
  $('#cayHelp').textContent='已啟用獨立視窗。可在共同信匣登入時選擇保持登入。'
  ready.classList.toggle('ready',available)
  if(available)ready.textContent=cayOnline()?'已備妥':'離線使用中'
  if(!cayOnline())report('')
  if(waiting&&!updating)report('新版本已備妥。更新會重新開啟心嶼，未保持登入時需要再登入。')
 }
 function report(text){
  status.textContent=text
  status.hidden=!text
 }
 function showApp(){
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
 $('#openCay').onclick=flag.onclick=showApp
 $('#closeCay').onclick=()=>popup()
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
  try{localStorage.setItem('heartCay.installed','yes')}catch{}
  updateFlag()
 })
 $('#quickInstall').onclick=()=>installOffer?install.onclick():showApp()
 install.onclick=async()=>{
  const offer=installOffer
  if(!offer)return
  installOffer=null
  try{
   await offer.prompt()
   const choice=await offer.userChoice
   if(choice.outcome==='accepted'){home.hidden=true;deferred=true;report('已確認安裝，請依裝置提示完成。')}
   else if(!panelCay.open)info('隨時都能從設定再次安裝。')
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
  if(!registration?.waiting||updating)return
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
   if(user16){poll18();together.reconnect();alertsCay.sync()}else restoreCayLogin()
  }else{
   together.pauseNetwork()
   if(navigator.onLine){
    // An online event can arrive before a newly connected network routes requests.
    retry=setTimeout(connection,retryDelay)
    retryDelay=Math.min(15000,retryDelay*3)
   }
  }
  alertsCay.update()
  if(journal.open)render16()
  if(panel.open)renderPrefs()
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
