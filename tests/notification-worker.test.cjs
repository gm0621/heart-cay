const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const {join}=require('node:path')
test('worker uses only allowlisted text, scoped routes and opaque ids',async()=>{
 const root='https://example.invalid/heart-cay/',actions={},shown=[],opened=[],messages=[]
 let windows=[]
 const self={location:{href:root+'sw.js'},addEventListener:(k,f)=>{actions[k]=f},
  registration:{showNotification:(title,opts)=>shown.push({title,...opts})},
  clients:{matchAll:async()=>windows,openWindow:url=>opened.push(url)}}
 vm.runInNewContext(fs.readFileSync(join(__dirname,'../sw.js'),'utf8'),{self,URL})
 async function fire(name,fields){
  let done
  actions[name]({...fields,waitUntil:p=>{done=p}})
  await done
 }
 const id='11111111-2222-4333-8444-555555555555'
 await fire('push',{data:{json:()=>({id,kind:'private',body:'sample private text',url:'https://other.invalid'})}})
 assert.equal(shown.length,1)
 assert.equal(shown[0].title,'心嶼')
 assert.doesNotMatch(JSON.stringify(shown),/sample private text|other.invalid/)
 assert.equal(shown[0].tag,'cay-'+id)
 const notification={...shown[0],close(){}}
 await fire('notificationclick',{notification})
 assert.deepEqual(opened,[root+'#notice='+id])
 windows=[{url:root,focus:async()=>{},postMessage:msg=>messages.push(msg)}]
 await fire('notificationclick',{notification})
 assert.equal(messages[0].id,id)
 assert.equal(opened.length,1)
 await fire('push',{data:{json:()=>({id:'invalid'})}})
 assert.equal(shown.length,1)
 await fire('push',{data:{json:()=>({id,kind:'chat',body:'not for the lock screen',sealed:'encrypted content'})}})
 assert.equal(shown[1].body,'收到新的悄悄話。')
 assert.doesNotMatch(JSON.stringify(shown[1]),/lock screen|encrypted content/)
 await fire('push',{data:{json:()=>({id,kind:'voice',name:'private partner',packet:'not allowed'})}})
 assert.equal(shown[2].body,'收到語音來電，點開心嶼查看。')
 assert.doesNotMatch(JSON.stringify(shown[2]),/private partner|not allowed/)
})

test('typed pushes, local opt-in snippets and safe fallback on versioned pages',async()=>{
 const root='https://example.invalid/heart-cay/',actions={},shown=[],requests=[]
 const id='11345678-1234-4567-8123-123456789abc'
 let preview=''
 const win={url:root+'?v=old',focus:async()=>{},postMessage:(msg,ports)=>{
  requests.push(msg)
  if(ports){ports[0].postMessage(preview);ports[0].close()}
 }}
 const self={location:{href:root+'sw.js'},addEventListener:(key,fn)=>actions[key]=fn,
  registration:{showNotification:(title,opts)=>shown.push({title,...opts})},
  clients:{matchAll:async()=>[{url:'https://other.invalid/heart-cay/',focused:true},win],openWindow:()=>assert.fail()}}
 vm.runInNewContext(fs.readFileSync(join(__dirname,'../sw.js'),'utf8'),{self,URL,MessageChannel,setTimeout,clearTimeout})
 async function send(kind){
  let wait
  actions.push({data:{json:()=>({kind,id,body:'untrusted'})},waitUntil:p=>wait=p})
  await wait
  return shown.at(-1)
 }
 assert.equal((await send('private')).title,'心嶼')
 assert.equal(requests.length,0)
 const bottle=await send('bottle')
 assert.equal(bottle.title,'心嶼 · 瓶中信')
 assert.match(bottle.body,/海浪/)
 preview='今晚一起看星星'
 const chat=await send('chat')
 assert.equal(chat.body,preview)
 assert.deepEqual(Object.keys(chat.data),['id'])
 assert.equal((await send('unknown')).title,'心嶼')
 assert.doesNotMatch(JSON.stringify(shown),/untrusted/)
 let task
 actions.notificationclick({notification:{...chat,close(){}},waitUntil:p=>task=p})
 await task
 assert.equal(requests.at(-1).type,'heart-notice')
})
