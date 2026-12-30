const {test}=require('node:test')
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {chromium,webkit}=require('playwright')
const {start}=require('./preview.cjs')

async function pair(t,engine,width=940,height=866,beforeOpen){
 const fixture=await start(0,false)
 t.after(fixture.close)
 const browser=await engine.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({viewport:{width,height},hasTouch:true})
 p.setDefaultTimeout(10000)
 const errors=[],wire=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{
  if(r.url().startsWith('http')&&!r.url().startsWith(fixture.url+'/'))errors.push('external')
  if(r.url()===fixture.url+'/data'&&r.postDataJSON().op==='heart_voice')wire.push(r.postData())
 })
 // Inspect virtual streams only. Do not route test tones to the host speakers.
 await p.addInitScript(()=>{
  const RTC=window.RTCPeerConnection
  if(RTC)window.RTCPeerConnection=class extends RTC{
   constructor(config){super(config);window.latestPeer=this}
  }
  document.addEventListener('DOMContentLoaded',()=>{const audio=document.querySelector('#voiceAudio');if(audio)audio.muted=true})
 })
 if(beforeOpen)await beforeOpen(p)
 await p.goto(fixture.url+'/pair#voice')
 const a=p.frameLocator('#a iframe'),b=p.frameLocator('#b iframe')
 await a.locator('#voiceDial').waitFor()
 const shot=async name=>{if(process.env.ISLAND_SHOTS)await p.screenshot({path:join(process.env.ISLAND_SHOTS,'voice-'+engine.name()+'-'+name+'.png')})}
 return {a,b,p,errors,wire,shot}
}
async function listen(f){
 await f.locator('#voiceAudio').evaluate(async audio=>{
  const ctx=window.meterContext=new AudioContext()
  await ctx.resume()
  const node=ctx.createMediaStreamSource(audio.srcObject),meter=ctx.createAnalyser()
  node.connect(meter)
  const samples=new Float32Array(meter.fftSize)
  window.peak=0
  window.listenTimer=setInterval(()=>{
   meter.getFloatTimeDomainData(samples)
   for(const s of samples)window.peak=Math.max(window.peak,Math.abs(s))
  },15)
 })
}
const peak=f=>f.locator('#voiceAudio').evaluate(()=>window.peak)
const click=(f,id)=>f.locator('#voice'+id).tap()
const wait=(f,id,state='visible')=>f.locator('#voice'+id).waitFor({state})
for(const engine of [chromium,webkit])test('paired voice: real WebRTC, chat, stickers, mute, restore, hang up · '+engine.name(),async t=>{
 const {a,b,p,errors,wire,shot}=await pair(t,engine)
 await a.locator('#chatText').fill('留著這句話')
 await click(a,'Dial')
 await wait(b,'Accept')
 await shot('ring')
 assert.equal(await b.locator('#voiceAudio').evaluate(()=>!!window.latestPeer),false)
 await click(b,'Accept')
 for(const f of [a,b])await wait(f,'Clock')
 await shot('companion')
 for(const f of [a,b]){
  assert.equal(await f.locator('#voiceAudio').evaluate(el=>el.srcObject.getAudioTracks().length),1)
  assert.equal(await f.locator('#voiceAudio').evaluate(()=>window.latestPeer.connectionState),'connected')
  await listen(f)
 }
 await click(a,'Probe')
 await click(b,'Probe')
 await p.waitForTimeout(900)
 for(const f of [a,b]){
  assert.ok(await peak(f)>.005,'received test tone')
  await f.locator('#voiceAudio').evaluate(()=>{window.peak=0})
 }
 await click(a,'Mute')
 assert.equal(await a.locator('#voiceAudio').evaluate(()=>window.latestPeer.getSenders()[0].track.enabled),false)
 assert.equal(await a.locator('#voiceProbe').isDisabled(),true)
 await click(a,'Chat')
 await wait(a,'Bar')
 assert.equal(await a.locator('#chatText').inputValue(),'留著這句話')
 await a.locator('#chatSticker').tap()
 await shot('chat')
 await a.locator('#chatStickers button').first().tap()
 await a.locator('#chatSend').tap()
 await b.locator('#chatLog .theirs .chatArt').waitFor({state:'attached'})
 assert.ok(await peak(b)<.005,'muted track is quiet')
 assert.equal(await a.locator('#chatLog .mine').last().locator('.readStamp').count(),0)
 await click(a,'BarMute')
 await click(a,'Expand')
 await wait(a,'Clock')
 assert.equal(await a.locator('#voiceAudio').evaluate(()=>window.latestPeer.getSenders()[0].track.enabled),true)
 assert.notEqual(await a.locator('#voiceClock').textContent(),'00:00')
 await click(b,'Chat')
 await a.locator('#chatLog .mine').last().locator('.readStamp').waitFor()
 await click(b,'BarEnd')
 for(const f of [a,b]){
  await wait(f,'Panel','hidden')
  await wait(f,'Bar','hidden')
  assert.equal(await f.locator('#voiceAudio').evaluate(el=>!el.srcObject&&window.latestPeer.connectionState==='closed'),true)
 }
 assert.doesNotMatch(wire.join(''),/m=audio|candidate:|fingerprint:|ice-pwd|留著這句話/)
 assert.deepEqual(errors,[])
})

test('compact voice: caller cancellation, missed notice, rejection, denied microphone and offline cleanup',async t=>{
 const {a,b,p,errors,shot}=await pair(t,chromium,320,568)
 const select=seat=>p.locator('[data-mode="'+seat+'"]').click()
 await click(a,'Dial')
 await b.locator('#voiceAccept:not([hidden])').waitFor({state:'attached'})
 await click(a,'End')
 await select('b')
 await wait(b,'Panel','hidden')
 await b.locator('#voiceMessage').getByText('未接語音通話',{exact:true}).waitFor()
 await b.locator('#chatClose').click()
 await b.locator('#bellCay').click()
 await b.locator('[data-kind=missed]').waitFor()
 await b.locator('[data-kind=missed] .nRead').click()
 await click(b,'Dial')
 await select('a')
 await wait(a,'Accept')
 await shot('mobile')
 assert.ok(await a.locator('#voicePanel').evaluate(el=>el.scrollHeight<=el.clientHeight&&el.scrollWidth<=el.clientWidth))
 await click(a,'End')
 await select('b')
 await b.getByText('對方婉拒了通話。',{exact:true}).waitFor()
 await b.locator('#voiceDial').evaluate(()=>{const original=cfg16.voiceInput;cfg16.voiceInput=async()=>{cfg16.voiceInput=original;throw new DOMException('denied','NotAllowedError')}})
 await click(b,'Dial')
 await b.getByText(/未允許麥克風/).waitFor()
 assert.equal(await a.locator('#voicePanel[open]').count(),0)
 await click(b,'Dial')
 await select('a')
 await click(a,'Accept')
 await wait(a,'Clock')
 await a.locator('#voiceAudio').evaluate(()=>window.dispatchEvent(new Event('offline')))
 await wait(a,'Panel','hidden')
 await select('b')
 await wait(b,'Panel','hidden')
 assert.deepEqual(errors,[])
})

test('audio-only input is requested on user action, late permission gets released and hangup stops both tracks',async t=>{
 const {a,b,errors,wire}=await pair(t,chromium)
 for(const f of [a,b]){
  await f.locator('#voiceDial').evaluate(()=>{
   delete cfg16.voiceInput
   window.requests=[]
   navigator.mediaDevices.getUserMedia=async opts=>{
    window.requests.push(opts)
    const ctx=new AudioContext(),dest=ctx.createMediaStreamDestination()
    window.virtual=dest.stream.getAudioTracks()[0]
    if(window.slow)await new Promise(resolve=>window.allow=resolve)
    return dest.stream
   }
  })
 }
 const inspect=f=>f.locator('#voiceDial').evaluate(()=>[window.requests.length,window.virtual?.readyState])
 await a.locator('#voiceDial').evaluate(()=>window.slow=true)
 await click(a,'Dial')
 await click(a,'End')
 await a.locator('#voiceDial').evaluate(()=>{window.slow=false;window.allow()})
 assert.deepEqual(await inspect(a),[1,'ended'])
 assert.equal(wire.some(s=>s.includes('"dial"')),false)
 await click(a,'Dial')
 await wait(b,'Accept')
 assert.deepEqual(await inspect(b),[0,undefined])
 await click(b,'Accept')
 await wait(b,'Clock')
 await wait(a,'Clock')
 for(const f of [a,b]){
  assert.ok(await f.locator('#voiceDial').evaluate(()=>window.requests.every(opts=>opts.audio&&opts.video===false)))
 }
 await click(a,'End')
 await wait(b,'Panel','hidden')
 assert.deepEqual(await inspect(a),[2,'ended'])
 assert.deepEqual(await inspect(b),[1,'ended'])
 assert.deepEqual(errors,[])
})

for(const engine of [chromium,webkit])test('forced relay: two encrypted audio directions, mute, companion bar and server limit · '+engine.name(),async t=>{
 const connections=[],frames=[]
 const {a,b,p,errors}=await pair(t,engine,940,866,page=>page.routeWebSocket('**/voice',ws=>{
  connections.push(ws)
  ws.onMessage(data=>{
   if(typeof data==='string')return
   frames.push(data)
   connections.find(peer=>peer!==ws).send(data)
  })
  if(connections.length===2)connections.forEach(peer=>peer.send('ready'))
 }))
 for(const f of [a,b])await f.locator('#voiceDial').evaluate(()=>{
  cfg16.voiceRelayGrant=async seat=>'fixture'+seat
  const RTC=window.RTCPeerConnection
  window.RTCPeerConnection=class extends RTC{get connectionState(){return 'failed'}}
 })
 await click(a,'Dial');await wait(b,'Accept');await click(b,'Accept')
 for(const f of [a,b]){
  await wait(f,'Clock')
  assert.match(await f.locator('#voiceMode').textContent(),/中繼/)
  await listen(f)
 }
 await click(a,'Probe');await click(b,'Probe')
 await p.waitForTimeout(1200)
 for(const f of [a,b])assert.ok(await peak(f)>.005,'relay tone arrived')
 assert.ok(frames.length>5)
 assert.ok(frames.every(buffer=>buffer.length===3232&&new Set(buffer.subarray(16)).size>220))
 await click(a,'Mute');await click(a,'Chat');await wait(a,'Bar')
 await b.locator('#voiceAudio').evaluate(()=>{window.peak=0})
 await p.waitForTimeout(450)
 assert.ok(await peak(b)<.005)
 await Promise.all(connections.map(ws=>ws.close({code:4008})))
 for(const f of [a,b]){
  await wait(f,'Bar','hidden');await wait(f,'Panel','hidden')
  assert.ok(await f.locator('#voiceAudio').evaluate(el=>!el.srcObject))
 }
 assert.ok((await a.locator('#voiceMessage').textContent()).includes('100 GB')||(await b.locator('#voiceMessage').textContent()).includes('100 GB'))
 assert.deepEqual(errors,[])
})
