// Run node tests/version-shell.cjs after editing files in SHELL.
const VERSION='c9e51f4f27ce89da'
const SHELL=['./','home.css','chat.js','chat.css','moments.js','moments.css','together.js','together.css','pwa.js','pwa.css','notices.js','notices.css','manifest.webmanifest',
 'icons/heart-180.png','icons/heart-192.png','icons/heart-512.png','icons/otters.webp','icons/geese.webp',
 'icons/otter-duo.webp','icons/goose-duo.webp','icons/cat-duo.webp','voice.js','voice-relay.js','voice-audio.js','garden.js','garden.css','shells.js','shells.css','voice.css','icons/companion.webp']
const root=new URL('./',self.location.href)
const cachePrefix='heart-cay-shell:'+root.pathname+':'
const cacheName=cachePrefix+VERSION
const files=new Set(SHELL.map(path=>new URL(path,root).href))
const index=new URL('index.html',root).href

self.addEventListener('install',event=>{
 // Only public immutable shell files. Never copy a user's requests or API responses.
 event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(
  [...files].map(url=>new Request(url,{cache:'reload',credentials:'omit',redirect:'error'}))
 )))
})
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys()
  await Promise.all(keys.filter(k=>k.startsWith(cachePrefix)&&k!==cacheName).map(k=>caches.delete(k)))
  await self.clients.claim()
 })())
})
self.addEventListener('message',event=>{
 if(event.data==='install-update')event.waitUntil(self.skipWaiting())
})
self.addEventListener('fetch',event=>{
 const req=event.request
 if(req.method!=='GET'||req.headers.has('authorization')||req.headers.has('range'))return
 const key=req.url===index?root.href:req.url
 // Exact-match allowlist also excludes query strings, other GitHub Pages sites and all RPCs.
 if(!files.has(key))return
 event.respondWith(caches.match(key,{cacheName}).then(hit=>hit||fetch(req)))
})

const hints={
 voice:'收到語音來電，點開心嶼查看。',
 chat:'收到新的悄悄話。',private:'小島有新消息，回來看看吧。',test:'測試成功，海風能把消息送到這裡。',
 bottle:'有一封漂流瓶靠岸了。',letter:'共同信匣有一封新信。',reply:'你收到一封回信。',
 capsule:'時光膠囊到期了，現在可以拆信。',gift:'另一半送來一張驚喜券。',
 full:'甜蜜度滿了，收到一張驚喜券。',invite:'你收到一份心動邀請。',answer:'對方回應了你的心動邀請。',miss:'另一半想你了，要回一個擁抱嗎？',
 hug:'你收到了一個溫暖的擁抱。',beat:'另一半邀你一起同步心跳。',arrival:'另一半剛剛回到島上。'
}
const validId=id=>typeof id==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)
self.addEventListener('push',event=>{
 let msg
 try{msg=event.data.json()}catch{return}
 if(!validId(msg?.id))return
 const text=Object.hasOwn(hints,msg.kind)?hints[msg.kind]:hints.private
 event.waitUntil(self.registration.showNotification('心嶼',{body:text,
  tag:'cay-'+msg.id,icon:new URL('icons/heart-192.png',root).href,data:{id:msg.id}}))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 const id=event.notification.data?.id
 if(!validId(id))return
 // Reuse a window without navigating away from a draft. The app always rechecks access.
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window'})
  const win=windows.find(w=>w.url.split('#')[0]===root.href)
  if(win){
   try{await win.focus();win.postMessage({type:'heart-notice',id});return}catch{}
  }
  await self.clients.openWindow(root.href+'#notice='+id)
 })())
})
