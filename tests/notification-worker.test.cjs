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
