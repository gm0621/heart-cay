import {strict as assert} from 'node:assert'
import {issue} from '../supabase/functions/heart-ice/handler.ts'
Deno.test('relay grants require the correct device in a live relayed call and expire within 90 seconds',async()=>{
 const site='https://example.invalid'
 const id=crypto.randomUUID(),device=crypto.randomUUID(),tag='paired'
 const req=()=>new Request(site,{method:'POST',headers:{Origin:site,Authorization:'Bearer fixture'},body:JSON.stringify({id,tag,device})})
 const env:Record<string,string>={HEART_SITE_ORIGIN:site,SUPABASE_URL:site,SUPABASE_ANON_KEY:'test'}
 const get=(k:string)=>env[k]||''
 const status={id,state:'talking',seat:1,relay:true}
 const paired=async(_url:unknown,opts?:RequestInit)=>{
  assert.equal(opts?.body,JSON.stringify({op:'status',params:{tag,device,id}}))
  return Response.json(status)
 }
 assert.equal((await issue(new Request(site),get,paired)).status,403)
 for(const bad of [{id:'other'},{seat:0},{state:'elsewhere'},{state:'ringing'},{state:'ended'},{relay:false}]){
  assert.equal((await issue(req(),get,async()=>Response.json({...status,...bad}))).status,403)
 }
 assert.equal((await issue(req(),get,async()=>new Response('',{status:401}))).status,403)
 assert.equal((await issue(req(),get,paired)).status,503)
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
 env.HEART_RELAY_SIGNER=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey))))
 const first=await issue(req(),get,paired)
 assert.match(first.headers.get('cache-control')||'',/no-store/)
 const {ticket}=await first.json(),[body,sig]=ticket.split('.')
 const decode=(s:string)=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pair.publicKey,decode(sig),new TextEncoder().encode(body)))
 const data=JSON.parse(new TextDecoder().decode(decode(body)))
 assert.equal(data.id,id)
 assert.equal(data.seat,1)
 assert.ok(data.exp>Date.now()&&data.exp<=Date.now()+90000)
 assert.notEqual(ticket,(await (await issue(req(),get,paired)).json()).ticket)
})
