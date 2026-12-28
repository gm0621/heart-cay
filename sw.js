// Run node tests/version-shell.cjs after editing files in SHELL.
const VERSION='dac7bdd1f87602c3'
const SHELL=['./','together.js','together.css','pwa.js','pwa.css','manifest.webmanifest',
 'icons/heart-180.png','icons/heart-192.png','icons/heart-512.png']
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
