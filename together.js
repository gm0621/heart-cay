// Shared garden. The inbox owns authentication. No letter text or profile
// information is sent to heart_island, or copied to a second store.
function createTogether(){
 const sheet=$('#together'),pulse=$('#pulse'),body=$('#gardenBody')
 const stages=[[5,'蝴蝶','樹梢蝴蝶'],[10,'鞦韆','雙人鞦韆'],[20,'螢光','林間螢火'],[30,'飛櫻','櫻花雨'],[50,'木屋','雙人小屋'],[99,'永恆','永恆之樹']]
 const garden=createGarden({submit,open,message})
 const gifts=['抱抱券','親親券','甜點券','肩頸按摩券','電影之夜券','今天你決定券','海邊約會券']
 const firsts={arrival:'第一次踏上共同小島',hug:'第一個擁抱',full:'甜蜜度第一次滿 100%',fireworks:'第一次在島上看煙火',beat:'我們的心跳同步了',bottle:'第一封瓶中信'}
 let state=null,session=null,pane='grow',press=null,timeout,offline=false,noticeTimer,comesFromTree=false
 let ticketKey='',storyKey='',drawn=-1,lastFire=false
 const total=()=>state?.hearts??0
 const stage=n=>Math.min(6,Math.max(n>=10?4:n>=5?3:n>=1?2:0,Math.floor((state?.points||0)/20)))
 const phase=()=>['等待萌芽','嫩芽','花苞','盛開','結果','等待回應'][Math.floor((state?.points||0)/20)]
 const datePart=at=>new Date(new Date(at).getTime()+28800000).toISOString().slice(0,10)
 const label=at=>datePart(at).replaceAll('-',' / ')
 const wishes=createWishes({
  active:()=>sheet.open&&pane==='shells',
  changed:()=>{drawn=-1;if(sheet.open&&state)refresh()},
  label
 })
 const el=(tag,txt)=>{const node=document.createElement(tag);if(txt!=null)node.textContent=txt;return node}
 function message(text=''){
  const box=$('#treeMessage')
  clearTimeout(noticeTimer)
  box.textContent=text;box.hidden=!text
  if(text)noticeTimer=setTimeout(()=>message(),4100)
 }
 function updateMeter(){
  $('#treeLink b').textContent=state?total()+' 顆':''
  $('#treeLink').classList.toggle('hasGift',!!state?.presents)
  $('#treeFruit').setAttribute('aria-label',state?.presents?'查看樹下禮物':'打開樹上的回憶')
  sharedRounds=state?.rounds||0
  points=state?.points??localPoints
  if(!user16)return update10()
  update10({notice:offline?'連線中斷，請重新同步。':!state?'正在同步共同進度…':'',unavailable:offline||!state,shared:true})
 }
 function refresh(){
  const n=total(),level=stage(n),active=!!state,unlock=stages.filter(([goal])=>n>=goal).length
  const sync=$('#treeSync')
  const syncLabel=!user16?'目前使用本機進度':offline||!session?'同步失敗，請重新連線':active?sync.dataset.saved:'正在同步…'
  if(sync.textContent!==syncLabel)sync.textContent=syncLabel
  $('#refreshTree').hidden=!user16
  $('#treeLogin').hidden=!!user16
  $('#treeMeter strong').textContent=user16?'共同甜蜜度':'本機甜蜜度'
  $('#treeMeter small').textContent=active?'第 '+(state.rounds+1)+' 輪':''
  $('#treePercent').textContent=points+'%'
  $('.sugar').setAttribute('aria-valuenow',points)
  $('.sugar div').style.width=points+'%'
  $('#growthName').textContent='♥ '+n+' 顆　·　'+phase()
  $('#stepsLeft').textContent=active?(points===100?'等一次雙向互動':'再 '+(100-points)+'% 可得'):
   user16?'等待同步共同進度':'登入後一起累積，滿 100% 可獲得驚喜券。'
  $('#treats').hidden=!active
  $('#lastRound').hidden=!(active&&state.rounds&&points===0&&!state.presents)
  $('#treeActions').textContent=active?'發起心動邀請':'心動時刻'
  $('#treeActions').disabled=!!user16&&(!state||offline)
  $('#toGo').textContent=stages[unlock]?'再 '+(stages[unlock][0]-n)+' 顆 · '+stages[unlock][2]:'已解鎖永恆之樹'
  const renderKey=[n,phase(),state?.feast,state?.presents].join()
  if(drawn!==renderKey){
   drawn=renderKey
   const list=$('#stages');list.replaceChildren()
   for(const [goal,title] of stages){
    const li=el('li')
    if(n>=goal)li.className='grown'
    li.append(el('b',goal),title);list.append(li)
   }
   const cn=$('#sapling'),ctx=cn.getContext('2d')
   ctx.clearRect(0,0,360,300);ctx.save();ctx.translate(180,269)
   ctx.scale(1.83,1.83);tree(ctx,level,0);ctx.restore()
  }
  for(const button of $('#treeTabs').children){
   const selected=pane===button.dataset.pane
   button.setAttribute('aria-pressed',String(selected))
   $('#'+button.dataset.pane+'Pane').hidden=!selected||(!active&&pane!=='grow')
  }
  garden.update(state,pane,offline)
  if(!active)return
  if(pane==='ticket')tickets()
  if(pane==='story')timeline()
  if(pane==='beat'){
   $('#myBeat').classList.toggle('pulsing',!!press)
   $('#otherBeat').classList.toggle('pulsing',state.holding&&!offline)
   $('#presence').classList.toggle('online',state.online&&!offline)
   $('#presence').textContent=offline?'連線中斷':state.holding?'對方正在等你的心跳':state.online?'對方也在島上':'等待對方登島'
   pulse.disabled=offline
   pulse.style.setProperty('--sync',(press?state.ms/30:0)+'%')
   $('#pulse span').textContent=press?(state.ms/1000).toFixed(1)+' 秒':'按住'
   const hint=press?(state.holding?'繼續按住，等兩顆心相遇':'等對方也按住愛心…'):'鬆開手指就會停止'
   if($('#pulseStatus').textContent!==hint)$('#pulseStatus').textContent=hint
  }
 }
 function tickets(){
  const key=JSON.stringify([state.tickets,offline])
  if(ticketKey===key)return
  ticketKey=key
  const list=$('#coupons');list.replaceChildren()
  if(!state.tickets?.length)list.append(el('p','這裡等著你們的第一張券。'))
  // Acquisition time is shared. Gifting never makes an older ticket look new.
  const sorted=[...(state.tickets||[])].sort((a,b)=>
   Number(!!a.used)-Number(!!b.used)||Date.parse(b.earned)-Date.parse(a.earned)||b.id-a.id)
  for(const v of sorted){
   const row=el('article'),copy=el('div'),stub=el('div')
   row.dataset.ticket=v.id
   row.dataset.state=v.used?'used':!v.given?'ready':v.mine?'sent':'received'
   const status={used:'已使用',sent:'已送出',received:'可兌換',ready:'待贈送'}[row.dataset.state]
   const event=v.used?(v.mine?'對方已兌換':'你已兌換'):v.given?(v.mine?'已送給對方':'對方送給你'):'取得'
   const at=v.used||v.given||v.earned
   const when=el('time',datePart(at).replaceAll('-','.'))
   when.dateTime=at
   const title=el('b',v.label||gifts[v.kind])
   if(v===sorted[0]&&!v.used&&!v.given)title.append(el('small','最新'))
   const detail=el('span',event)
   detail.append(when);copy.append(title,detail);garden.style(row,copy,v)
   stub.className='stub';stub.append(el('span',status))
   row.append(copy,stub)
   if(v.used)row.className='spent'
   else if(!v.mine){
    const action=el('button',v.given?'兌換':'贈送')
    action.className='plum';action.disabled=offline
    action.onclick=async()=>{
     if(!action.dataset.confirm){
      action.dataset.confirm='yes'
      action.textContent=v.given?'確認兌換':'確認贈送'
      setTimeout(()=>{delete action.dataset.confirm;action.textContent=v.given?'兌換':'贈送'},4000)
      return
     }
     action.disabled=true
     const answer=await submit(v.given?'use':'gift',String(v.id))
     action.disabled=false
     if(answer?.done&&v.given)garden.redeem()
     if(answer)message(answer.done?(v.given?'兌換成功，約個時間吧！':'已送給對方。'):'這張券已經更新。')
    }
    stub.append(action)
   }
   list.append(row)
  }
 }
 function timeline(){
  // Older servers may still include invitation entries alongside keepsakes.
  const rows=(state.memories||[]).filter(row=>row.kind!=='paired')
  rows.push(...wishes.memories())
  // These markers follow the same current-view rules as the mailbox and
  // day counter. Unread, hidden, sealed and recalled letters cannot appear.
  const visible=online16.filter(r=>!unread18.has(r.id))
  const bottle=visible.filter(r=>r.bottle).at(-1)
  if(bottle)rows.push({kind:'bottle',at:bottle.created})
  const since=state.start||visible.find(r=>r.since)?.since
  if(since){
   const day=Date.parse(since)
   const days=Math.round((Date.parse(state.today||localDay())-day)/86400000)+1
   for(const count of [1,100,365,520,999,1000,1314]){
    if(days>=count)rows.push({kind:'anniversary',count,at:new Date(day+86400000*(count-1)).toISOString()})
   }
  }
  const key=JSON.stringify(rows)
  if(key===storyKey)return
  storyKey=key
  const list=$('#timeline');list.replaceChildren()
  for(const row of rows.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))){
   const item=el('li'),when=el('time',label(row.at))
   when.dateTime=row.at
   item.append(when,row.count?'相伴的第 '+row.count+' 天':row.note||firsts[row.kind])
   if(row.kind==='wish')wishes.decorate(item,row)
   if(row.count||row.kind==='beat'||row.kind==='full'){
    const link=el('a','下載紀念卡 ↓')
    link.href='#';link.download='Heart-Cay-'+datePart(row.at)+'.png'
    link.onclick=()=>{link.href=postcard(row)}
    item.append(link)
   }
   list.append(item)
  }
 }
 function postcard(row){
  const card=el('canvas');card.width=1080;card.height=1350
  const ctx=card.getContext('2d'),sky=ctx.createLinearGradient(0,0,0,1350)
  sky.addColorStop(0,'#252343');sky.addColorStop(.43,'#b35e7e');sky.addColorStop(.7,'#ffbf91');sky.addColorStop(1,'#5d3e62')
  ctx.fillStyle=sky;ctx.fillRect(0,0,1080,1350)
  ctx.fillStyle='#fff0cd'
  for(let i=0;i<130;i++){
   const x=56+(i*827)%960,y=60+(i*349)%880
   ctx.globalAlpha=.45+.4*Math.sin(i);ctx.beginPath();ctx.arc(x,y,i%4+1,0,Math.PI*2);ctx.fill()
  }
  ctx.globalAlpha=1;ctx.strokeStyle='#ffdead';ctx.lineWidth=2;ctx.strokeRect(42,42,996,1266)
  ctx.save();ctx.translate(540,971);ctx.scale(4.6,4.6);tree(ctx,stage(total()),0);ctx.restore()
  ctx.textAlign='center';ctx.fillStyle='#fff5da'
  ctx.font='32px Georgia';ctx.fillText('H E A R T    C A Y     ·     心 嶼',540,164)
  ctx.font='bold 76px "Songti TC",serif';ctx.fillText(row.count?'相伴的第 '+row.count+' 天':firsts[row.kind],540,305,910)
  ctx.font='36px Georgia';ctx.fillText(label(row.at),540,395)
  ctx.font='42px "Songti TC",serif';ctx.fillText('有你的地方，時間慢了一點。',540,1166)
  return card.toDataURL('image/png')
 }
 // Serialize calls per login, including release after the final pulse. Requests
 // from previous logins cannot restore their data after logout.
 function schedule(){
  clearTimeout(timeout)
  if(!session||document.hidden||!cayOnline())return
  const delay=offline?8000:press?320:!sheet.open?14000:pane==='beat'?1100:4500
  timeout=setTimeout(()=>send(press?'pulse':'visit','',press),delay)
 }
 function send(op,detail='',token=null){
  const current=session
  if(!current||!cayOnline())return Promise.resolve(null)
  clearTimeout(timeout)
  async function run(){
   if(session!==current||!cayOnline()||op==='pulse'&&token!==press)return null
   const request=async (op,detail,token)=>{
    const {data,error}=await current.db.rpc('heart_island',{op,detail,token,full_view:op!=='pulse'&&op!=='release'&&(op==='init'||sheet.open)})
    if(error||!data)throw error||Error('sync')
    return data
   }
   try{
    if(!state&&op!=='init'){
     const data=await request('init',String(Math.floor(localPoints/10)),null)
     if(current!==session)return null
     state=data
    }
    let data
    try{data=await request(op,detail,token)}
    catch(err){
     if(current!==session||!token||op==='pulse'||op==='release'||err?.code==='42501')throw err
     data=await request(op,detail,token)
    }
    if(current!==session||!cayOnline())return null
    const old=state,changed=offline||old?.points!==data.points||old?.rounds!==data.rounds||old?.beats!==data.beats||old?.hearts!==data.hearts||old?.presents!==data.presents
    state={...old,...data};offline=false
    if(old?.today!==data.today||old?.start!==data.start){
     sharedCalendar={start:data.start,today:data.today}
     days()
    }
    if(changed)updateMeter()
    if(old&&data.hearts>old.hearts&&!reducedMotion.matches){
     const target=$(sheet.open?'#treeFruit':'#treeLink')
     const bloom=el('i','♥')
     bloom.className='heartBloom';bloom.setAttribute('aria-hidden','true')
     target.append(bloom);setTimeout(()=>bloom.remove(),2000)
    }
    if(old&&data.beats>old.beats&&sheet.open&&pane==='beat'){
     joined()
    }else if(old&&data.rounds>old.rounds){
     if(sheet.open){
      // The growth pane already confirms a completed round below the meter.
      if(pane!=='grow')message('甜蜜度滿 100%！愛心 ＋1、驚喜券 ＋1')
     }
     else if(!document.querySelector('dialog[open]')&&!film&&!recording){
      if(!('answer' in data.tasks))queued=5
      info('滿 100%　愛心 ＋1　驚喜券 ＋1',{round:true})
     }
    }else if(old&&!sharedRounds&&Math.floor(data.points/20)>Math.floor(old.points/20)&&data.points<100)queued=Math.floor(data.points/20)
    if(sheet.open)refresh()
    if(op==='init'||(op==='visit'&&sheet.open&&['shells','story'].includes(pane)))wishes.sync()
    return data
   }catch(error){
    if(current!==session)return null
    if(error?.code==='42501'){disconnect();message('目前無法取得共同小島的權限。');return null}
    offline=true
    if(op==='fireworks')lastFire=false
    if(press)release()
    updateMeter();refresh()
    if(op!=='visit'&&op!=='release'){
     const warning='共同進度尚未確認，請重新同步。'
     if(sheet.open)message(warning);else info(warning)
    }
    return null
   }finally{if(session===current)schedule()}
  }
  current.tail=current.tail.then(run)
  return current.tail
 }
 function connect(db){
  if(session?.db===db)return
  // Re-read this device on login. Never write the shared meter back to legacy storage.
  localPoints=deviceProgress()
  session={db,tail:Promise.resolve()}
  wishes.connect(db)
  send('init',String(Math.floor(localPoints/10)))
 }
 function disconnect(){
  clearTimeout(timeout)
  session=null;state=null;offline=false;lastFire=false;queued=0;press=null
  wishes.clear()
  sharedCalendar=null;days()
  pulse.setAttribute('aria-pressed','false')
  $('#memoryForm').reset();$('#memoryForm').hidden=true
  $('#timeline').replaceChildren();$('#coupons').replaceChildren()
  ticketKey=storyKey=''
  message();updateMeter();refresh()
 }
 function submit(op,detail='',token=id16()){
  if(!cayOnline()){
   if(sheet.open)message('目前離線，請連線後再試。')
   else info('目前離線，這次互動不會計入共同進度。')
   return Promise.resolve(null)
  }
  if(!session){info('請重新登入共同信匣。');return Promise.resolve(null)}
  return send(op,detail,token)
 }
 function fireworks(){
  if(user16&&!lastFire){lastFire=true;send('fireworks')}
 }
 function release(){
  if(!press)return
  const token=press;press=null
  pulse.setAttribute('aria-pressed','false')
  if(state){state.ms=0;refresh()}
  send('release','',token)
 }
 function hold(){
  if(press||offline||!state||document.hidden||!sheet.open||pane!=='beat')return
  press=id16();state.ms=0;pulse.setAttribute('aria-pressed','true')
  refresh();send('pulse','',press)
 }
 function joined(){
  release()
  popup();clearTaps();queued=0
  finalTime=-100;celebrate();near();kind=2;act=idle=petals=t
  words10=['聽見了嗎？','原來，我們的心跳一樣。']
  info('心跳同步了　已收入回憶錄')
  const at=act
  setTimeout(()=>{
   if(act===at&&!film&&!recording&&!document.querySelector('dialog[open]'))celebrate()
  },3500)
 }
 pulse.onpointerdown=ev=>{
  if(!ev.isPrimary||ev.button!==0)return
  ev.preventDefault();pulse.setPointerCapture(ev.pointerId);hold()
 }
 pulse.onpointerup=pulse.onpointercancel=pulse.onlostpointercapture=ev=>{if(ev.isPrimary)release()}
 pulse.oncontextmenu=ev=>ev.preventDefault()
 pulse.onkeydown=ev=>{if([' ','Enter'].includes(ev.key)){ev.preventDefault();if(!ev.repeat)hold()}}
 pulse.onkeyup=ev=>{if([' ','Enter'].includes(ev.key))release()}
 pulse.onblur=release
 window.addEventListener('blur',release)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)release();else if(session)send('visit')})
 sheet.onclose=()=>{wishes.leave();release();schedule()}
 function open(next='grow',ticket=null){
  release()
  if(pane==='shells')wishes.leave()
  pane=next;message();refresh()
  popup(sheet);body.scrollTop=0
  if(next==='grow'||next==='ticket')wishes.sync()
  if(session)send('visit').then(()=>{
   if(!ticket||!sheet.open||pane!=='ticket')return
   const row=Array.from($('#coupons').children).find(el=>el.dataset.ticket===ticket)
   if(row){row.scrollIntoView({block:'nearest'});row.classList.add('fromNotice');setTimeout(()=>row.classList.remove('fromNotice'),3500)}
  })
 }
 $('#treeTabs').onclick=ev=>{
  const btn=ev.target.closest('button')
  if(btn)open(btn.dataset.pane)
 }
 $('#treeLink').onclick=$('#momentTree').onclick=()=>open()
 $('#storyLink').onclick=()=>open('story')
 $('#treeFruit').onclick=()=>open(state?.presents?'grow':'story')
 $('#closeTree').onclick=()=>popup()
 $('#treeActions').onclick=()=>state?$('#inviteToggle').click():openMoments()
 $('#treeLogin button').onclick=()=>{comesFromTree=true;open16(true)}
 journal.addEventListener('close',()=>{comesFromTree=false})
 $('#refreshTree').onclick=async()=>{
  if(!session&&user16)connect(db16)
  const result=await send('visit')
  if(result&&sheet.open){
   const sync=$('#treeSync')
   sync.textContent='已更新 · '+sync.dataset.saved
  }
 }
 $('#addMemory').onclick=()=>{$('#memoryForm').hidden=false;$('#memoryText').focus()}
 $('#noMemory').onclick=()=>{$('#memoryForm').hidden=true;$('#memoryForm').reset()}
 $('#memoryForm').onsubmit=async ev=>{
  ev.preventDefault()
  const text=$('#memoryText').value.trim(),save=$('#memoryForm .plum')
  if(!text||save.disabled)return
  save.disabled=true
  const result=await submit('note',text)
  save.disabled=false
  if(result){$('#noMemory').click();message('回憶已掛在樹上。')}
 }
 function returnToTree(){
  if(!comesFromTree)return false
  comesFromTree=false;open(pane);return true
 }
 // Draw the same tree on the island, its detail sheet and printed cards.
 function tree(ctx,level,time){
  const scale=[.66,.77,.84,.92,1,1,1][level]
  ctx.save();ctx.scale(scale,scale);ctx.lineCap='round'
  function ellipse(x,y,w,h,color,r=0){
   ctx.beginPath();ctx.ellipse(x,y,w,h,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()
  }
  function stroke(x,y,u,v,color,width){
   ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
  }
  function fruit(x,y,size){
   ctx.save();ctx.translate(x,y);ctx.scale(size,size)
   ctx.fillStyle='#ff506e';ctx.strokeStyle='#fff5c9';ctx.lineWidth=1.6
   ctx.beginPath();ctx.moveTo(0,7);ctx.bezierCurveTo(-17,-3,-5,-13,0,-6);ctx.bezierCurveTo(6,-13,16,-3,0,7)
   ctx.fill();ctx.stroke();ellipse(-4,-4,1.5,1,'#ffe3b2',-.6);ctx.restore()
  }
  ellipse(0,1,58,8,'#572d4652')
  for(let i=0;i<32;i++)ellipse(51*Math.sin(i*9),4*Math.cos(i*2),2.8,1.6,['#f3ab70','#fff498','#ff90a0'][i%3],i)
  const top=level===0?-42:level===1?-66:-91
  ctx.save();ctx.rotate(.014*Math.sin(time*1.4))
  stroke(0,0,-3,top*.58,'#804049',level>1?16:7)
  stroke(-3,top*.58,3,top,'#804049',level>1?11:5)
  stroke(3,0,0,top*.55,'#d57b59',level>1?4:2)
  if(level<2){
   for(let i of [-1,1]){
    ellipse(i*15,top+10+i*6,20,9,i<0?'#92b868':'#52986a',-.6*i)
    stroke(1,top+20+i*6,i*26,top+3+i*6,'#ffe091',1.6)
   }
   fruit(0,top-9,1.55)
  }else{
   for(let sign of [-1,1]){
    stroke(-2,-32,sign*37,-66,'#7b3f45',8)
    stroke(-2,-38,sign*33,-64,'#c06c55',2.5)
    stroke(sign*30,-60,sign*48,-87,'#804049',5)
    if(total()>=10){
     const dx=3*Math.sin(time*1.6+sign)
     for(let k of [-8,8])stroke(sign*35+k,-67,sign*35+k+dx,-15,'#ffe69a',1.5)
     stroke(sign*35-11+dx,-15,sign*35+11+dx,-15,'#80344b',6)
     stroke(sign*35-11+dx,-17,sign*35+11+dx,-17,'#ffbc6a',2)
    }
   }
   const palette=total()>=99?['#73527c','#b16b9f','#ef9898','#ffd387','#fff7ba']:level===2?['#376e59','#508c65','#85b660','#bfce75','#f3e895']:['#a83d62','#cd526d','#e96983','#ff98a0','#ffd1af']
   for(let [x,y,r] of [[-40,-78,32],[39,-81,31],[0,-70,32],[-25,-103,32],[26,-104,32],[0,-93,29]]){
    ellipse(x,y,r,r*.91,palette[0])
    for(let i=0;i<25;i++){
     const angle=i*2.4,dist=Math.sqrt(i/25)*r
     const u=x+Math.sin(angle)*dist,v=y+Math.cos(angle)*dist*.8
     ellipse(u,v,10,8,palette[v>y+10?1:v>y?2:3],angle)
     ellipse(u,v-5,6,3,palette[v>y?3:4],angle)
    }
   }
   for(let i=0;i<58;i++){
    const x=Math.sin(i*15)*63,y=-90+Math.cos(i*8)*26
    const size=level>=5?2.5+1.1*Math.sin(i+time*3):1.6
    if(level>=5)ellipse(x,y,6,6,'#fff1a440')
    ellipse(x,y,size,size,level>=5?'#fff9a7':'#fff2cc')
   }
   if((state?.points||0)>=80)for(let [x,y] of [[-48,-80],[45,-72],[-20,-112],[24,-110],[-16,-64]])fruit(x,y,.88)
   else if((state?.points||0)>=40)for(const x of [-46,-19,20,45])ellipse(x,-93+15*Math.cos(x),3.4,5,'#f4888b',.5)
   fruit(0,-87,1.5)
  }
  ctx.restore()
  gardenScenery(ctx,total(),time,state?.feast,state?.presents,ellipse,stroke)
  wishes.paint(ctx,time,ellipse,stroke)
  ctx.restore()
 }
 function hit(x,y){
  const [u,v]=pt(0,-18)
  const level=stage(total())
  if(Math.abs(x-u)>Math.max(22/S,level>=2?64:34)||Math.abs(y-v+(level>=2?73:35))>Math.max(22/S,level>=2?60:31))return false
  open();return true
 }
 function pauseNetwork(){
  if(!session)return
  clearTimeout(timeout);offline=true;release()
  updateMeter();refresh()
 }
 return {open,connect,disconnect,returnToTree,act:submit,fireworks,hit,pauseNetwork,reconnect:()=>send('visit'),paint:()=>tree(g,stage(total()),t)}
}
