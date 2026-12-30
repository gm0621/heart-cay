// Signalling stays with the existing pair. The fallback sees ciphertext only.
function openVoiceRelay(c,onReady,onError){
 const ctx=c.relayContext,{room,id}=c
 let socket,node,source,output,renew,closed=false,ready=false
 let sequence=0,received=0
 const bytes=new TextEncoder()
 const aad=(seat,n)=>bytes.encode(['heart-cay/relay/v1',id,seat,n].join(':'))
 const stop=()=>{
  closed=true
  clearTimeout(renew)
  if(node){node.port.close();node.disconnect()}
  source?.disconnect()
  output?.stream.getTracks().forEach(track=>track.stop())
  socket?.close()
 }
 const fail=code=>{if(!closed)onError(code===4008?'quota':'ice')}
 async function ticket(){
  if(cfg16.demoSeat){
   if(!cfg16.voiceRelayGrant)throw Error('local')
   return cfg16.voiceRelayGrant(room.seat)
  }
  const {data,error}=await room.db.functions.invoke('heart-ice',{body:{id,device:room.device,tag:room.tag}})
  if(error||!data?.ticket)throw Error('denied')
  return data.ticket
 }
 function renewLater(){
  renew=setTimeout(async()=>{
   try{
    const next=await ticket()
    if(closed)return
    socket.send(next)
    renewLater()
   }catch{fail()}
  },45000)
 }
 async function send(data){
  if(!ready||closed||c.muted||socket.bufferedAmount>9700)return
  const n=++sequence,iv=crypto.getRandomValues(new Uint8Array(12))
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(room.seat,n)},room.key,data)
  const frame=new Uint8Array(16+sealed.byteLength)
  new DataView(frame.buffer).setUint32(0,n)
  frame.set(iv,4);frame.set(new Uint8Array(sealed),16)
  if(!closed&&!c.muted)socket.send(frame)
 }
 async function receive(data){
  if(closed)return
  if(data==='ready'&&!ready){
   ready=true
   source=ctx.createMediaStreamSource(c.input.stream)
   output=ctx.createMediaStreamDestination()
   source.connect(node).connect(output)
   onReady(output.stream)
   return
  }
  if(!ready||data.byteLength!==3232)throw Error('frame')
  const n=new DataView(data).getUint32(0)
  if(n<=received)return
  const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(data,4,12),
   additionalData:aad(3-room.seat,n)},room.key,new Uint8Array(data,16))
  if(closed||n<=received)return
  received=n
  node.port.postMessage(plaintext,[plaintext])
 }
 async function start(){
  if(!ctx?.audioWorklet)throw Error('unavailable')
  await ctx.audioWorklet.addModule('./voice-audio.js')
  if(closed)return
  const token=await ticket()
  if(closed)return
  node=new AudioWorkletNode(ctx,'island-audio',{outputChannelCount:[1]})
  node.onprocessorerror=()=>fail()
  node.port.onmessage=({data})=>send(data).catch(()=>fail())
  const url=cfg16.demoSeat?'ws://'+location.host+'/voice':'wss://heart-cay-voice.jqnets.workers.dev/voice'
  socket=new WebSocket(url,['heart-v1',token])
  socket.binaryType='arraybuffer'
  socket.onopen=()=>{if(!closed)renewLater()}
  socket.onmessage=({data})=>receive(data).catch(()=>fail())
  socket.onclose=({code})=>fail(code)
 }
 start().catch(()=>fail())
 return {stop}
}
