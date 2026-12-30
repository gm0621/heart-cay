// One authenticated chat session, one short-lived audio call. Only encrypted
// session descriptions go through Supabase. Microphone tracks never do.
function createVoice(){
 const panel=$('#voicePanel'),chat=$('#chatPanel'),dial=$('#voiceDial'),bar=$('#voiceBar')
 const accept=$('#voiceAccept'),hang=$('#voiceEnd'),mute=$('#voiceMute'),shrink=$('#voiceChat')
 const title=$('#voiceTitle'),mode=$('#voiceMode'),state=$('#voiceState'),clock=$('#voiceClock')
 const message=$('#voiceMessage'),audio=$('#voiceAudio'),play=$('#voicePlay')
 const miniMute=$('#voiceBarMute'),miniEnd=$('#voiceBarEnd')
 miniMute.append(mute.querySelector('svg').cloneNode(true))
 miniEnd.append(hang.querySelector('svg').cloneNode(true))
 let room,current,poll,toastTimer
 const active=c=>!!c&&c===current&&c.room===room
 const errors={NotAllowedError:'未允許麥克風，請檢查網站權限。',NotFoundError:'找不到可用的麥克風。',NotReadableError:'麥克風正忙，請稍後再試。',
  unavailable:'這台裝置無法使用語音通話。',offline:'目前離線，請連線後再撥。',ice:'目前的網路無法連通，請換個網路再試。',
  quota:'本月 100 GB 中繼額度已用完，下月自動恢復。仍可換個網路試試直連。',
  access:'通話權限已失效，請重新登入。',busy:'另一通電話正在進行中。',elsewhere:'已在其他裝置接聽。',expired:'這通來電已結束。'}
 function note(text){
  clearTimeout(toastTimer)
  message.hidden=!text
  message.querySelector('span').textContent=text||''
  if(!text)return
  if(!chat.open)info(text)
  toastTimer=setTimeout(()=>note(),6000)
 }
 message.querySelector('button').onclick=()=>note()
 function timer(c){
  if(!active(c)||!c.started)return
  const sec=Math.floor((performance.now()-c.started)/1000)
  const value=[...(sec>=3600?[Math.floor(sec/3600)]:[]),Math.floor(sec/60)%60,sec%60].map(x=>String(x).padStart(2,'0')).join(':')
  clock.textContent=bar.querySelector('time').textContent=value
 }
 function show(c,phase){
  if(!active(c))return
  const live=phase==='live',incoming=phase==='incoming'
  c.phase=phase
  panel.dataset.phase=phase
  mode.textContent=live?(c.relay?'陪伴模式 · 中繼':'陪伴模式'):'語音通話'
  title.textContent=cfg16.demoSeat?(cfg16.demoSeat==='a'?'小滿':'小嶼'):'另一半'
  state.textContent=({starting:'正在準備語音…',calling:'正在等待接聽…',incoming:'語音來電',answering:'正在接聽…',connecting:'正在連線…',live:''})[phase]
  clock.hidden=mute.hidden=shrink.hidden=!live
  if(c.input?.probe)c.input.probe.hidden=!live
  accept.hidden=!incoming
  hang.querySelector('b').textContent=incoming?'拒接':live||phase==='connecting'?'掛斷':'取消'
  if(!c.small&&!panel.open){document.activeElement?.blur();panel.showModal()}
  if(live)timer(c)
 }
 function setMute(value){
  if(!current)return
  current.muted=value
  for(const track of current.input?.stream.getAudioTracks()||[])track.enabled=!value
  for(const btn of [mute,miniMute])btn.setAttribute('aria-pressed',String(value))
  mute.querySelector('b').textContent=value?'取消靜音':'靜音'
  miniMute.setAttribute('aria-label',mute.querySelector('b').textContent)
  if(current.input?.probe)current.input.probe.disabled=value
 }
 function release(c){
  clearTimeout(c.limit);clearTimeout(c.lost);clearInterval(c.ticker);clearTimeout(c.watchdog)
  clearTimeout(c.directTimer)
  c.relay?.stop()
  c.relayContext?.close().catch(()=>{})
  c.stopIce?.()
  for(const track of c.input?.stream.getTracks()||[])track.stop()
  c.input?.close?.()
  c.pc?.close()
 }
 function finish(c,text){
  if(!active(c))return
  current=null
  release(c)
  audio.pause();audio.srcObject=null
  bar.hidden=play.hidden=true
  if(panel.open)panel.close()
  note(text)
  if(room===c.room)alertsCay.sync()
 }
 function deadline(c,ms,reason){
  clearTimeout(c.limit)
  c.limit=setTimeout(()=>{if(active(c)){end(c,reason);refresh()}},ms)
 }
 async function rpc(r,op,id,packet){
  if(!r||!cayOnline())throw Error('offline')
  const {data,error}=await r.db.rpc('heart_voice',{op,params:{tag:r.tag,device:r.device,id,packet}})
  if(error?.code==='42501')throw Error('access')
  if(error||!data)throw Error('network')
  return data
 }
 function signalEnd(c){
  if(!c.posted&&c.mine)return
  const op=c.mine||c.accepted?'end':'decline'
  rpc(c.room,op,c.id).catch(()=>{}).finally(()=>{if(room===c.room)refresh()})
 }
 function end(c,text){
  if(!active(c))return
  signalEnd(c)
  finish(c,text)
 }
 function fail(c,e){
  if(!active(c))return
  end(c,errors[e.name]||errors[e.message]||'無法建立通話，請確認網路後再試。')
 }
 // Use separate authenticated contexts for voice, binding SDP to the call,
 // sender, and direction. No incoming description is used before acceptance.
 function context(c,type){
  return {key:c.room.key,tag:c.room.tag+'/voice/v1/'+c.id+'/'+type,seat:c.room.seat}
 }
 async function seal(c,type){
  const packet=await chatKeys.encrypt(context(c,type),c.pc.localDescription.sdp,c.id)
  return {nonce:packet.nonce,sealed:packet.sealed}
 }
 async function applyRemote(c,type,packet){
  const sdp=await chatKeys.decrypt(context(c,type),{id:c.id,nonce:packet.nonce,sealed:packet.sealed,mine:false})
  if(!active(c))return
  if(!/^m=audio /m.test(sdp)||/^m=(?!audio )/m.test(sdp))throw Error('type')
  await c.pc.setRemoteDescription({type,sdp})
 }
 async function listen(c){
  try{
   if(c.relay)await c.relayContext.resume()
   await audio.play()
   if(active(c))play.hidden=true
  }
  catch{if(active(c))play.hidden=false}
 }
 play.onclick=()=>{if(current)listen(current)}
 function connected(c){
  if(!active(c))return
  clearTimeout(c.lost);clearTimeout(c.directTimer);clearTimeout(c.limit)
  state.textContent=''
  if(c.started){show(c,'live');return}
  c.started=performance.now()
  watch(c)
  show(c,'live')
  c.ticker=setInterval(()=>timer(c),500)
  refresh()
 }
 function watch(c){
  clearTimeout(c.watchdog)
  c.watchdog=setTimeout(()=>{if(active(c))end(c,'連線中斷，通話已結束。')},60000)
 }
 async function prepare(c){
  if(!window.RTCPeerConnection||(!cfg16.voiceInput&&!navigator.mediaDevices?.getUserMedia))throw Error('unavailable')
  // Unlock audio while the dial or answer gesture is still active.
  try{c.relayContext=new AudioContext();c.relayContext.resume().catch(()=>{})}catch{}
  const input=cfg16.voiceInput?await cfg16.voiceInput():{
   stream:await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false})
  }
  if(!active(c)){input.stream.getTracks().forEach(t=>t.stop());input.close?.();return}
  c.input=input
  setMute(false)
  const iceServers=cfg16.demoSeat?[]:[{urls:'stun:stun.cloudflare.com:3478'}]
  if(!active(c))return
  const pc=c.pc=new RTCPeerConnection({iceServers})
  pc.ontrack=event=>{
   if(!active(c)||c.relay||event.track.kind!=='audio')return
   audio.srcObject=new MediaStream([event.track])
   listen(c)
  }
  pc.onconnectionstatechange=()=>{
   if(!active(c)||c.relay)return
   if(pc.connectionState==='connected')connected(c)
   if(pc.connectionState==='failed'&&c.accepted)requestRelay(c)
   if(pc.connectionState==='disconnected'){
    state.textContent='正在重新連線…'
    clearTimeout(c.lost)
    c.lost=setTimeout(()=>requestRelay(c),4000)
   }
  }
  const track=input.stream.getAudioTracks()[0]
  track.onended=()=>{if(active(c))end(c,'麥克風已停止。')}
  pc.addTrack(track,input.stream)
  if(!c.mine)await applyRemote(c,'offer',c.packet)
  if(!active(c))return
  await pc.setLocalDescription(c.mine?await pc.createOffer():await pc.createAnswer())
  // Send one complete description instead of placing individual candidates
  // into the message history. Gathering is bounded even on restrictive Wi-Fi.
  if(pc.iceGatheringState!=='complete'&&active(c))await new Promise(resolve=>{
   const done=()=>{clearTimeout(timeout);pc.onicegatheringstatechange=null;c.stopIce=null;resolve()}
   const timeout=setTimeout(done,5000)
   c.stopIce=done
   pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')done()}
  })
 }
 function tryDirect(c){
  if(!active(c)||c.started||c.relay||c.directTimer)return
  if(c.pc.connectionState==='failed')return requestRelay(c)
  c.directTimer=setTimeout(()=>{if(!c.started)requestRelay(c)},6000)
 }
 async function requestRelay(c){
  if(!active(c)||!c.accepted||c.relay||c.requesting)return
  c.requesting=true
  try{
   const data=await rpc(c.room,'relay',c.id)
   if(!data.relay)throw Error('expired')
   relay(c)
  }catch(e){if(!c.relay)fail(c,e)}
 }
 function relay(c){
  if(!active(c)||c.relay)return
  clearTimeout(c.directTimer);clearTimeout(c.lost)
  c.pc.onconnectionstatechange=null
  c.pc.close()
  audio.pause();audio.srcObject=null
  state.textContent='正在連接加密中繼…'
  deadline(c,17000,errors.ice)
  c.relay=openVoiceRelay(c,stream=>{
   if(!active(c))return
   audio.srcObject=stream
   listen(c)
   connected(c)
  },code=>end(c,errors[code]))
 }

 async function start(c){
  if(!active(c))return
  note()
  show(c,c.mine?'starting':'answering')
  deadline(c,30000,'沒有連上，請再試一次。')
  try{
   await prepare(c)
   if(!active(c))return
   const packet=await seal(c,c.mine?'offer':'answer')
   if(!active(c))return
   c.posted=true
   const data=await rpc(c.room,c.mine?'dial':'answer',c.id,packet)
   c.accepted=data.state==='talking'
   if(!active(c)){
    if(data.state==='ringing'||c.accepted)signalEnd(c)
    return
   }
   if(data.state==='elsewhere'||data.state==='busy')return finish(c,errors[data.state])
   if(c.mine&&data.state==='ringing'){
    show(c,'calling')
    deadline(c,1000*(data.remaining+1),'對方沒有接聽。')
   }else if(c.accepted){
    if(!c.started){
     show(c,'connecting')
     deadline(c,22000,'無法連上對方，請再試一次。')
    }
    tryDirect(c)
   }else return finish(c,errors.expired)
   alertsCay.sync()
   refresh()
  }catch(e){fail(c,e)}
 }
 async function sync(r){
  const c=current
  if(c&&['starting','answering'].includes(c.phase))return
  const now=Date.now()
  const alive=c?.started&&(!c.heartbeat||now-c.heartbeat>14000)
  const data=await rpc(r,alive?'live':'status',c?.id)
  if(room!==r||current!==c)return
  if(!c){
   if(data.state==='ringing'&&!data.mine&&data.packet){
    const next=current={room:r,id:data.id,mine:false,packet:data.packet,created:now}
    note()
    show(next,'incoming')
    deadline(next,1000*(data.remaining+1),'未接語音通話')
    alertsCay.sync()
   }
   return
  }
  if(c.phase==='answering')return
  c.lastCheck=Date.now()
  if(alive)c.heartbeat=c.lastCheck
  if(data.state==='talking'){
   c.accepted=true
   if(c.started)watch(c)
   if(data.relay)return relay(c)
   if(c.mine&&!c.pc.remoteDescription&&data.packet){
    show(c,'connecting')
    deadline(c,22000,'無法連上對方，請再試一次。')
    try{await applyRemote(c,'answer',data.packet)}catch(e){fail(c,e)}
   }
   tryDirect(c)
   return
  }
  if(data.state!=='ringing'){
   const text={elsewhere:errors.elsewhere,declined:'對方婉拒了通話。',missed:c.mine?'對方沒有接聽。':'未接語音通話'}
   finish(c,text[data.state]||'通話已結束')
  }
 }
 function refresh(){
  const r=room
  if(!r||(!current&&document.hidden))return
  if(r.syncing){r.voiceAgain=true;return}
  clearTimeout(poll)
  r.syncing=true
  sync(r).catch(e=>{
   if(room!==r)return
   if(current&&(e.message==='access'||Date.now()-(current.lastCheck||current.created)>25000))fail(current,e)
  }).finally(()=>{
   if(r!==room)return
   r.syncing=false
   if(r.voiceAgain){r.voiceAgain=false;queueMicrotask(refresh)}
   else poll=setTimeout(refresh,current?(current.started?4500:1800):r.linked?20000:6500)
  })
 }
 function bind(s){
  if(room===s)return
  clear()
  room=s
  s.device=crypto.randomUUID()
  dial.hidden=false
  refresh()
 }
 function clear(){
  leave()
  room=null;clearTimeout(poll)
  dial.hidden=true;note()
 }
 function expand(){
  if(!current?.started)return
  current.small=false;bar.hidden=true
  show(current,'live')
 }
 function minimize(){
  if(!current?.started)return
  current.small=true;bar.hidden=false
  if(panel.open)panel.close()
  if(!chat.open)chatCay.open(true)
 }
 dial.onclick=()=>{
  if(!room||current)return
  if(!cayOnline())return note(errors.offline)
  start(current={room,id:crypto.randomUUID(),mine:true,created:Date.now()})
 }
 accept.onclick=()=>{if(current?.phase==='incoming')start(current)}
 hang.onclick=miniEnd.onclick=()=>{
  if(!current)return
  end(current,current.started?'通話已結束':current.mine?'已取消通話':'已拒接')
 }
 mute.onclick=miniMute.onclick=()=>{if(current?.started)setMute(!current.muted)}
 shrink.onclick=minimize
 $('#voiceExpand').onclick=expand
 chat.addEventListener('close',()=>{if(current?.small)expand()})
 panel.addEventListener('cancel',e=>{e.preventDefault();if(current?.started)minimize();else hang.click()})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
 // Losing one ringing tab must not decline the call on a second device.
 function leave(reason){
  if(!current)return
  if(current.phase==='incoming')finish(current,reason)
  else end(current,reason)
 }
 window.addEventListener('offline',()=>leave('連線中斷，通話已結束。'))
 window.addEventListener('online',refresh)
 window.addEventListener('pagehide',()=>leave())
 window.addEventListener('pageshow',refresh)
 return {bind,clear,refresh}
}
