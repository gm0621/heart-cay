import {DurableObject} from 'cloudflare:workers'
import {Meter,LIMIT,FRAME} from './quota.mjs'
const ORIGIN='https://gm0621.github.io'
// Supabase's public verification key, SPKI. Signing stays in Edge secrets.
const PUBLIC_KEY='MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEs41h38Z3ul7PCBvg1yvDEgHtvyqts2W7jPmYc/Y07rNYgH1VXnM9Qq+bu2NVUsZsqMJTYSGconE2KmAjRg7gRg=='
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0))
const forbidden=()=>new Response(null,{status:403})
let verification
async function verify(ticket){
 if(!ticket||ticket.length>600||!/^[\w-]+\.[\w-]+$/.test(ticket))return
 try{
  const [body,sig]=ticket.split('.')
  verification??=crypto.subtle.importKey('spki',decode(PUBLIC_KEY),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},await verification,decode(sig),new TextEncoder().encode(body)))return
  const grant=JSON.parse(new TextDecoder().decode(decode(body)))
  const {id,seat,nonce,exp}=grant
  if(![1,2].includes(seat)||![id,nonce].every(s=>/^[a-f0-9-]{36}$/.test(s)))return
  if(Number.isSafeInteger(exp)&&exp>Date.now()&&exp<=Date.now()+100000)return grant
 }catch{}
}

export default {
 async fetch(req,env,ctx){
  const path=new URL(req.url).pathname
  if(path==='/health'&&req.method==='GET')return Response.json({version:1,limitBytes:LIMIT,zone:'Asia/Taipei',meter:'both-legs'},{headers:{'Cache-Control':'no-store'}})
  if(path!=='/voice'||req.headers.get('Origin')!==ORIGIN||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return forbidden()
  const parts=req.headers.get('Sec-WebSocket-Protocol')?.split(',').map(x=>x.trim())
  if(parts?.length!==2||parts[0]!=='heart-v1')return forbidden()
  const grant=await verify(parts[1])
  if(!grant)return forbidden()
  // Only verified fields cross the internal boundary. No bearer in URLs.
  const hub=ctx.exports.VoiceHub
  return hub.get(hub.idFromName('heart-cay-v1')).fetch('https://internal/voice',{
   headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'heart-v1','X-Grant':JSON.stringify(grant)}
  })
 }
}

export class VoiceHub extends DurableObject {
 constructor(ctx,env){
  super(ctx,env)
  this.meter=new Meter(ctx.storage.kv)
  this.calls=new Map()
 }
 consume(g){
  const kv=this.ctx.storage.kv, now=Date.now()
  if(!g||g.exp<=now)return false
  const grants=(kv.get('grants')||[]).filter(x=>x.exp>now)
  if(grants.length>=32||grants.some(x=>x.nonce===g.nonce))return false
  grants.push({nonce:g.nonce,exp:g.exp})
  kv.put('grants',grants)
  return true
 }
 fetch(req){
  const g=JSON.parse(req.headers.get('X-Grant'))
  const call=this.calls.get(g.id)||{}
  if(call[g.seat]||!this.consume(g))return forbidden()
  this.calls.set(g.id,call)
  const [client,socket]=Object.values(new WebSocketPair())
  socket.binaryType='arraybuffer'
  socket.accept()
  const self=call[g.seat]={socket}
  const close=code=>{
   if(this.calls.get(g.id)!==call)return
   this.calls.delete(g.id)
   for(const side of Object.values(call)){
    clearTimeout(side.timer)
    try{side.socket.close(code)}catch{}
   }
  }
  const lease=exp=>{
   clearTimeout(self.timer)
   self.exp=exp
   self.timer=setTimeout(()=>close(4003),exp-Date.now())
  }
  lease(g.exp)
  socket.addEventListener('close',()=>close(1000))
  socket.addEventListener('error',()=>close(4010))
  socket.addEventListener('message',async({data})=>{
   try{
    if(this.calls.get(g.id)!==call)return
    if(typeof data==='string'){
     const next=await verify(data)
     if(this.calls.get(g.id)!==call)return
     if(next?.id!==g.id||next.seat!==g.seat||next.exp<=self.exp||!this.consume(next))return close(4003)
     return lease(next.exp)
    }
    const peer=call[3-g.seat], now=Date.now()
    if(data.byteLength!==FRAME||!peer||peer.exp<=now||self.exp<=now)return close(4003)
    if(!this.meter.take(now))return close(4008)
    // Durable Object output gates hold outbound data until writes are committed.
    peer.socket.send(data)
   }catch{close(4010)}
  })
  const other=call[3-g.seat]
  if(other){other.socket.send('ready');socket.send('ready')}
  return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'heart-v1'}})
 }
}
