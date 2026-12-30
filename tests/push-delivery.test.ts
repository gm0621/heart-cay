// deno test --allow-env --no-lock tests/push-delivery.test.ts. All network sends are stubs.
import {strict as assert} from 'node:assert'
import {createECDH, randomBytes} from 'node:crypto'
import webpush from 'npm:web-push@3.6.7'
import {sendOne} from '../supabase/functions/heart-push/dispatch.mjs'

Deno.test('VAPID push is sealed before transport, no redirects, status mapped for jobs',async()=>{
 const device=createECDH('prime256v1')
 const job={endpoint:'https://web.push.apple.com/demo',id:crypto.randomUUID(),kind:'private',
  keys:{p256dh:device.generateKeys().toString('base64url'),auth:randomBytes(16).toString('base64url')}}
 const vapid={subject:'mailto:test@example.invalid',...webpush.generateVAPIDKeys()}
 const build=webpush.generateRequestDetails.bind(webpush)
 const sent:RequestInit[]=[]
 for(const [status,expected] of [[201,'ok'],[410,'gone'],[404,'gone'],[503,'retry'],[429,'retry']] as const){
  const result=await sendOne(job,build,vapid,async (_url:unknown,opts:RequestInit={})=>{
   sent.push(opts)
   return new Response(null,{status})
  })
  assert.equal(result,expected)
 }
 assert.equal(sent.length,5)
 const opts=sent[0]
 assert.equal(opts.redirect,'error')
 const headers=new Headers(opts.headers)
 assert.equal(headers.get('Content-Encoding'),'aes128gcm')
 assert.match(headers.get('Authorization')||'',/^vapid /i)
 assert.ok(!new TextDecoder().decode(opts.body as Uint8Array).includes(job.id))
 assert.equal(await sendOne({...job,endpoint:'https://example.invalid/not-a-provider'},build,vapid,async()=>{throw Error('must not run')}),'gone')
})

import {verifyWake} from '../supabase/functions/heart-push/dispatch.mjs'
import {createHmac} from 'node:crypto'
Deno.test('scoped notification wake signature',async()=>{
 const secret=randomBytes(40).toString('hex'),nonce=crypto.randomUUID()
 const sig=createHmac('sha256',secret).update('heart-push:v1:'+nonce).digest('hex')
 const headers=new Headers({'x-heart-signature':sig,'x-heart-wake':nonce})
 assert.equal(await verifyWake(headers,secret),nonce)
 assert.equal(await verifyWake(new Headers(),secret),null)
 headers.set('x-heart-wake',crypto.randomUUID())
 assert.equal(await verifyWake(headers,secret),null)
})

Deno.test('daily thoughts stay on the island and invitation push carries only a template and id',async()=>{
 const id=crypto.randomUUID()
 const job={id,endpoint:'https://web.push.apple.com/demo',keys:{},gesture:'kiss',times:8}
 const bodies:string[]=[]
 const generate=(_device:unknown,body:string)=>{
  bodies.push(body)
  return {endpoint:job.endpoint,headers:{},body:new Uint8Array()}
 }
 let calls=0
 const send=async()=>{calls++;return new Response(null,{status:201})}
 assert.equal(await sendOne({...job,kind:'thought'},generate,{},send),'ok')
 assert.equal(calls,0)
 assert.deepEqual(bodies,[])
 for(const kind of ['invite','answer','private','miss','hug','gift','bottle','chat','kiss']){
  assert.equal(await sendOne({...job,kind},generate,{},send),'ok')
  assert.deepEqual(JSON.parse(bodies.at(-1)!),{id,kind:kind==='kiss'?'private':kind})
 }
 assert.equal(calls,9)
})

Deno.test('incoming call expires promptly even for a masked notification',async()=>{
 const id=crypto.randomUUID()
 for(const kind of ['private','voice']){
  const job={id,kind,ringTTL:12,endpoint:'https://web.push.apple.com/demo',keys:{}}
  let payload='',ttl=0,priority=''
  const build=(_device:unknown,body:string,opts:{TTL:number,urgency:string})=>{
   payload=body;ttl=opts.TTL;priority=opts.urgency
   return {endpoint:job.endpoint,headers:{},body:new Uint8Array()}
  }
  await sendOne(job,build,{},async()=>new Response(null,{status:201}))
  assert.deepEqual(JSON.parse(payload),{id,kind})
  assert.equal(ttl,12)
  assert.equal(priority,'high')
 }
})
