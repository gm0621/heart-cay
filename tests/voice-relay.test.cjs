const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const crypto=require('node:crypto')
const here=resolve(__dirname,'../relay')
test('monthly limit is shared, includes both legs, fails closed and resets at Taipei midnight',async()=>{
 const {Meter,LIMIT,COST,FRAME,taipeiMonth}=await import('../relay/quota.mjs')
 const end=Date.parse('2026-12-31T15:59:59.999Z')
 assert.equal(taipeiMonth(end),'2026-12')
 assert.equal(taipeiMonth(end+1),'2027-01')
 assert.equal(LIMIT,100_000_000_000)
 assert.ok(COST>=FRAME*2)
 const key='reserved:2026-12'
 const kv=new Map([[key,LIMIT-COST*2]])
 kv.put=kv.set
 const m=new Meter(kv)
 assert.ok(m.take(end))
 assert.equal(kv.get(key),LIMIT)
 assert.ok(!new Meter(kv).take(end))
 assert.ok(m.take(end))
 assert.ok(!m.take(end))
 assert.ok(m.take(end+1))
 assert.ok(!m.take(end))
 kv.set(key,LIMIT-COST+1)
 assert.ok(!new Meter(kv).take(end))
 kv.set(key,-1)
 assert.throws(()=>new Meter(kv).take(end))
 assert.throws(()=>new Meter({get(){throw Error('offline')}}).take(end))
 assert.throws(()=>new Meter({get(){},put(){throw Error('offline')}}).take(end))
})
test('local Worker rejects invalid grants, forwards only between live seats, refuses replay, cuts both at cap',async t=>{
 const {Miniflare,convertV4MiniflareOptions}=require('node:module').createRequire(here+'/package.json')('miniflare')
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const pub=publicKey.export({type:'spki',format:'der'}).toString('base64')
 const {FRAME,COST}=await import('../relay/quota.mjs')
 const read=file=>readFileSync(resolve(here,file),'utf8')
 const mf=new Miniflare(convertV4MiniflareOptions({
  cf:false,
  modulesRoot:here,
  modules:[
   {type:'ESModule',path:here+'/worker.mjs',contents:read('worker.mjs').replace(/const PUBLIC_KEY='[^']+'/, "const PUBLIC_KEY='"+pub+"'")},
   {type:'ESModule',path:here+'/quota.mjs',contents:read('quota.mjs').replace('100_000_000_000',String(COST*2))}
  ],
  compatibilityDate:'2026-09-01',
  durableObjects:{HUB:{className:'VoiceHub',useSQLite:true}}
 }))
 t.after(()=>mf.dispose())
 const id=crypto.randomUUID()
 const grant=(seat,exp=Date.now()+80000)=>{
  const body=Buffer.from(JSON.stringify({id,seat,nonce:crypto.randomUUID(),exp})).toString('base64url')
  return body+'.'+crypto.sign('sha256',Buffer.from(body),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url')
 }
 const open=async(ticket,Origin='https://gm0621.github.io')=>mf.dispatchFetch('https://test.invalid/voice',{headers:{Upgrade:'websocket',Origin,'Sec-WebSocket-Protocol':'heart-v1, '+ticket}})
 const once=(ws,type)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('timeout '+type)),3500)
  ws.addEventListener(type,event=>{clearTimeout(timer);resolve(event)},{once:true})
 })
 const ticket=grant(1)
 assert.equal((await open(ticket,'https://invalid.org')).status,403)
 assert.equal((await open(grant(2,Date.now()-10))).status,403)
 assert.equal((await open(ticket+'a')).status,403)
 const first=await open(ticket)
 assert.equal(first.status,101)
 const a=first.webSocket
 const ready=once(a,'message')
 a.accept()
 assert.equal((await open(grant(1))).status,403)
 const b=(await open(grant(2))).webSocket
 const other=once(b,'message')
 b.accept()
 assert.equal((await ready).data,'ready')
 assert.equal((await other).data,'ready')
 const frame=crypto.randomBytes(FRAME)
 a.send(grant(1,Date.now()+90000))
 for(const [one,two] of [[a,b],[b,a]]){
  const msg=once(two,'message')
  one.send(frame)
  assert.deepEqual(Buffer.from((await msg).data),frame)
 }
 const closed=[a,b].map(ws=>once(ws,'close'))
 a.send(frame)
 assert.deepEqual((await Promise.all(closed)).map(x=>x.code),[4008,4008])
 assert.equal((await open(ticket)).status,403)
 a.close();b.close()
})
