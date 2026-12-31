// Invitation state and playback are separate from ordinary notice read state.
function createMoments(){
 const types={
  hug:['想抱抱','給你抱抱',2,'有一個擁抱，等你回來。'],
  kiss:['想親親','親你一下',5,'有一個吻，留給你。'],
  walk:['想牽手','牽緊你',3,'一起去海邊走走吧。'],
  pat:['想撒嬌','摸摸你的頭',9,'想摸摸你的頭。'],
  lean:['需要安慰','我陪著你',1,'肩膀借你，我在這裡。'],
  miss:['想你了','我也想你',0,'你的想念，有了回音。']
 }
 const label=key=>types[key][0]
 const dialog=$('#inviteSheet'),cards=$('#pairCards'),dock=$('#reunion')
 const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text||'';return n}
 const icon=key=>{
  const art=node('span')
  const path=key==='miss'?'M10 19C-9 6 5-2 10 7C15-1 26 7 10 19ZM17 14C19 10 26 15 17 21Q13 18 13 16':
   acts10.find(([id])=>id===types[key][2])[3]
  art.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>'
  art.className='pairArt'
  return art
 }
 let session=null,items=[],today='',notices=[],pendingAnswer='',lastRender='',playing=null
 let timer,connectivity=0,delay,ackTimer
 const choices=new Map()
 const mine=key=>items.find(x=>x.mine&&x.gesture===key&&(key==='miss'?x.day===today:!x.answered))
 const isDue=x=>x.answered&&!x.played&&x.id!==playing?.id
 const isCard=x=>(!x.mine&&(!x.answered||(x.gesture==='miss'&&x.day===today)))||isDue(x)
 const marker=x=>notices.find(n=>n.ref===x.id&&n.kind===(x.mine?'answer':x.gesture==='miss'?'thought':'invite'))
 const belongs=item=>['thought','invite','answer'].includes(item.kind)
 const handles=item=>belongs(item)&&items.some(x=>x.id===item.ref&&isCard(x))
 for(const [key,[title]] of Object.entries(types)){
  const btn=node('button')
  btn.dataset.invite=key;btn.append(icon(key),node('b',title),node('small'))
  btn.onclick=()=>{
   if(!cayOnline())return
   popup()
   alertsCay.queueMiss(key)
  }
  $('#inviteChoices').append(btn);choices.set(key,btn)
 }
 $('#inviteToggle').onclick=()=>{
  if(!session){if(!user16)open16(true);else info('請稍後再試，心動邀請尚未連線。');return}
  render();popup(dialog);sync()
 }
 $('#inviteSheet .closeSheet').onclick=()=>popup()
 let cardFilter=()=>true
 function render(){
  for(const [key,btn] of choices){
   const sent=mine(key)
   btn.querySelector('small').textContent=key==='miss'?(sent?'今天 '+sent.times+' 次':'默默累積'):sent?'已送出':types[key][1]
   btn.disabled=!cayOnline()||!session||!!(sent&&key!=='miss')
  }
  const list=items.filter(x=>isCard(x)&&cardFilter(marker(x)))
  const next=items.find(x=>isCard(x)&&isDue(x))
  $('#nFeed .nHeading strong').textContent=list.length?'島上的心意':'最近 30 天'
  dock.hidden=!next||!!playing
  if(!dock.hidden){
   dock.textContent=types[next.gesture][3]+'　觀看 ›'
   dock.onclick=()=>play(next)
  }else{dock.textContent='';dock.onclick=null}
  const signature=JSON.stringify([list,today,list.map(x=>marker(x)?.seen),pendingAnswer,!!session,cayOnline()])
  if(lastRender===signature)return
  lastRender=signature;cards.replaceChildren()
  for(const x of list){
   const [title,reply]=types[x.gesture]
   const card=node('article'),copy=node('div'),action=node('button')
   const n=marker(x),unread=n&&!n.seen
   card.className='pairCard'+(unread?' fresh':'')
   card.dataset.gesture=x.gesture;card.dataset.event=x.id
   const when=x.day===today?'今天':x.day.replaceAll('-',' / ')
   const text=x.gesture==='miss'&&!x.mine?when+'，有人偷偷想了你 '+x.times+' 次':x.answered?reply:title
   const hint=x.answered?(isDue(x)?'有一份回應等你看':'心意已收到'):x.gesture==='miss'?'一份悄悄的想念':'來自另一半的邀請'
   copy.append(node('small',hint),node('strong',text))
   action.textContent=x.answered?isDue(x)?'觀看':'已回應':reply
   action.disabled=!!pendingAnswer||!!(x.answered&&!isDue(x))||(!x.answered&&!cayOnline())
   action.dataset.response=x.gesture
   action.onclick=()=>x.answered?play(x):answer(x)
   card.append(icon(x.gesture),copy,action)
   cards.append(card)
  }
  if(list.length>3){
   const rest=node('details'),summary=node('summary','還有 '+(list.length-3)+' 份心意')
   rest.append(summary,...Array.from(cards.children).slice(3));cards.append(rest)
  }
 }
 function focus(item){
  if(!handles(item))return false
  alertsCay.show()
  const row=Array.from(cards.querySelectorAll('article')).find(el=>el.dataset.event===item.ref)
  if(row){
   const more=row.closest('details')
   if(more)more.open=true
   row.classList.add('noticeSpot')
   row.scrollIntoView({block:'center'});row.querySelector('button').focus({preventScroll:true})
  }
  return true
 }
 function canStart(){
  return session&&user16&&!document.hidden&&!film&&!quiet&&!orbit&&!recording&&!busy16&&!pts.size&&
   !document.querySelector('dialog[open]')&&$('#memoryForm').hidden&&$('#missYou').dataset.stage!=='undo'
 }
 function finish(){
  clearTimeout(delay);clearTimeout(ackTimer);playing=null
 }
 function begin(x,catchUp=false){
  if(!session||!types[x.gesture])return
  const [first,reply,pose]=types[x.gesture]
  popup();awake();reset();near()
  // The shared response takes priority over the automatic round finale.
  queued=0;finalTime=-100;kind=pose;act=idle=petals=t
  words10=[first,reply]
  mutualScene={start:act,key:x.gesture}
  alertsCay.pairFeedback(catchUp?'收到你的心意了':'心意相通，收到回應了')
  const view=act
  const current=session
  clearTimeout(ackTimer)
  const confirm=()=>{
   if(session!==current)return
   if(document.hidden||act!==view||document.querySelector('dialog[open]')){
    finish();render();return
   }
   if(t-view<4.75){ackTimer=setTimeout(confirm,300);return}
   request('played',null,x.id).catch(()=>{}).finally(()=>{
    if(session===current){finish();render();alertsCay.sync()}
   })
  }
  ackTimer=setTimeout(confirm,4900)
 }
 function play(x){
  if(!session||!isDue(x))return
  finish();playing=x
  render();begin(x,true)
 }
 function schedule(x,age,ownReply){
  if(playing||document.hidden||!cayOnline())return
  if(!ownReply&&(!canStart()||age>4500||reducedMotion.matches))return
  if(ownReply){
   if(!$('#notices').open||!$('#nOptions').hidden)return
   popup()
  }
  if(!canStart())return
  playing=x;const epoch=connectivity
  delay=setTimeout(()=>{
   if(epoch!==connectivity||!canStart()){finish();render();return}
   begin(x)
  },Math.max(0,850-age))
 }
 function apply(data,op,epoch,latency){
  const before=items,prior=today
  items=data.items;today=data.today
  const own=op==='answer'&&data.changed
  const fresh=items.find(x=>isDue(x)&&(own?x.id===data.event:
   before.some(y=>y.id===x.id&&!y.answered)))
  if(fresh&&epoch===connectivity&&(own||prior&&session.live)){
   schedule(fresh,Date.parse(data.now)-Date.parse(fresh.answered)+latency/2,own)
  }
  if(!document.hidden&&epoch===connectivity)session.live=true
  render()
  if(JSON.stringify(before)!==JSON.stringify(items)){
   alertsCay.renderRows()
   if(op==='send'||own||fresh||items.some(x=>x.answered&&!before.find(y=>y.id===x.id&&y.answered)))together.reconnect()
   if(op!=='send')alertsCay.sync()
  }
 }
 // Serialize reads and writes per login. A lost reply retries the same token.
 function request(op='list',gesture_key=null,token=null){
  const current=session,epoch=connectivity
  if(!current||!cayOnline())return Promise.resolve(null)
  const run=async()=>{
   if(current!==session||!cayOnline())return null
   const query=async()=>{
    const start=performance.now()
    const {data,error}=await current.db.rpc('heart_moment',{op,gesture_key,token})
    if(error||!data)throw error||Error('moment')
    return {data,elapsed:performance.now()-start}
   }
   let result
   try{result=await query()}catch(error){
    if(current!==session||!token||!cayOnline()||error.code==='42501')throw error
    result=await query()
   }
   if(current!==session)return null
   apply(result.data,op,epoch,result.elapsed)
   return result.data
  }
  const task=current.tail.then(run)
  current.tail=task.catch(()=>{})
  return task
 }
 async function answer(x){
  if(!session||pendingAnswer||x.mine||x.answered||!cayOnline())return
  const current=session
  pendingAnswer=x.id;render()
  try{
   const result=await request('answer',null,x.id)
   if(current===session&&result?.status==='repeat')alertsCay.message('已回應過，甜蜜度不會重複累積。')
  }catch{
   if(current===session)alertsCay.message('回應尚未確認，連線後可再試一次。')
  }finally{
   if(current===session){pendingAnswer='';render()}
  }
 }
 function sync(){
  if(!session||document.hidden||!cayOnline())return
  if(session.reading){session.again=true;return session.reading}
  const current=session
  current.reading=request().catch(error=>{
   if(current!==session)return
   if(error.code==='42501'){clear();return}
   if($('#notices').open)alertsCay.message('心動邀請暫時無法同步。')
  }).finally(()=>{
   current.reading=null
   if(current===session&&current.again){current.again=false;sync()}
  })
  return current.reading
 }
 function connect(db){
  if(session?.db===db)return
  clear()
  const current=session={db,tail:Promise.resolve(),live:false,linked:false}
  const wake=()=>{if(session===current){sync();alertsCay.sync();together.reconnect()}}
  if(cfg16.demoSeat&&typeof EventSource!=='undefined'){
   const source=new EventSource('/tick')
   source.onmessage=wake
   source.addEventListener('chat',()=>{if(session===current)chatCay.refresh()})
   source.addEventListener('voice',()=>{if(session===current)voiceCay.refresh()})
   source.onopen=()=>{current.linked=true;wake()}
   source.onerror=()=>{current.linked=false}
   current.close=()=>source.close()
  }else if(db.channel){
   const channel=db.channel('moment-tick')
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'heart_moment_tick'},wake)
    .subscribe(status=>{current.linked=status==='SUBSCRIBED';if(current.linked)wake()})
   current.close=()=>db.removeChannel(channel)
  }
  const poll=()=>{
   if(current!==session)return
   sync()
   timer=setTimeout(poll,current.linked?20000:3000)
  }
  poll()
 }
 function clear(){
  clearTimeout(timer);finish();session?.close?.();session=null;connectivity++
  if(mutualScene?.start===act){words10=[];reset()}
  items=[];today='';notices=[];pendingAnswer='';render()
  if(dialog.open)dialog.close()
 }
 function pause(){
  connectivity++;if(session)session.live=false
  finish();render()
 }
 document.addEventListener('visibilitychange',()=>document.hidden?pause():sync())
 // Wait for the PWA's reachability probe before fetching missed replies.
 function reconnect(){render();sync()}
 return {label,connect,clear,sync,focus,handles,pause,reconnect,
  filterCards(fn){cardFilter=fn;lastRender=null;render()},
  hasCards:()=>items.some(x=>isCard(x)&&cardFilter(marker(x))),
  setNotices:list=>{notices=list.filter(belongs);render()},
  send:gesture=>request('send',gesture,id16())}
}

// The same island and character rig are used for live responses and missed responses.
// The camera follows the couple along a shallow arc from the pier onto the sand.
let mutualScene=null,walkCamera=null,walkExit=null
function pairedPose(key){
 return !!mutualScene&&mutualScene.start===act&&mutualScene.key===key&&t-act<5.75
}
function walkingPath(dt){
 const path=smooth10((dt-.25)/5.2),angle=2*pi*path
 const x=-92*(1-cos(angle))*.5,d=191+x*.82+sin(angle)*14
 // Project the tangent onto the beach. Steps shorten as the couple turns.
 const dx=-46*sin(angle),depth=dx*.82+14*cos(angle)
 const direction=dx/Math.hypot(dx,depth*.6,6)
 const phase=6*(angle*.65+2*pi*.35*dt/5.75)
 return {x,d,direction,phase,weight:smooth10(dt/.76)*smooth10((5.75-dt)/.76)}
}
function pairCamera(){
 if(reducedMotion.matches||film){walkCamera=walkExit=null;return}
 const walking=pairedPose('walk')
 if(walking){walkExit=null;walkCamera=walkingPath(t-act);return}
 if(!walkCamera)return
 // If a tap interrupts the walk, settle the camera and feet together.
 if(!walkExit)walkExit={...walkCamera,start:t}
 const p=1-smooth10((t-walkExit.start)/.55)
 if(!p||!walkExit.weight){walkCamera=walkExit=null;return}
 walkCamera={...walkExit,x:walkExit.x*p,d:191+(walkExit.d-191)*p,weight:walkExit.weight*p}
}
function pairedTracks(){
 if(!walkCamera||walkExit)return
 g.save()
 const dt=t-act
 for(let i=0;i<14;i++){
  const age=dt-i*.36
  if(age<0||age>2.45)continue
  const {x,d}=walkingPath(i*.36)
  if(x>-48)continue
  g.globalAlpha=.58*smooth10(age*4)*smooth10((2.45-age)*.6)
  for(const s of [-1,1]){
   const [u,v]=pt(x+s*12+(i%2?4:-4),d+18)
   oval(u,v,3.4,1.15,'#d2926577',.35)
   oval(u+1,v-.6,2.8,.7,'#97533988',.35)
  }
 }
 g.restore()
}
function meetingHearts(y){
 const dt=t-act,still=reducedMotion.matches
 const together=still?1:smooth10((dt-.65)/1.72)
 const merge=still?1:smooth10((dt-2.36)/.36)
 const fade=still?1:smooth10((5.65-dt)/.8)
 function heart(x,v,size,fill,tilt){
  g.save();g.translate(x,v);g.rotate(tilt);g.scale(size,size)
  glow(0,0,22,20,'#ffc4859e')
  art('M0 7C-18 -4 -6 -12 0 -5C6 -12 18 -4 0 7Z',fill,'#fff1ce',.65)
  oval(-4.2,-4.1,1.65,.9,'#fff9dfbb',-.65)
  g.restore()
 }
 if(merge<1){
  for(const s of [-1,1]){
   const x=s*(1-together)*32
   heart(x,y-8*sin(together*pi)+s*2.5*(1-together),1-merge,s<0?'#ff5773':'#ff957d',s*.38*(1-together))
  }
 }
 if(merge>0){
  const u=still?1:smooth10((dt-2.38)/1.7)
  for(let j=0;j<14;j++){
   const angle=j*2*pi/14,r=12+21*u
   const x=cos(angle)*r,v=y+sin(angle)*r*.8
   const q=sin(pi*u)*2
   line(x-q,v,x+q,v,'#fff6ce',.75);line(x,v-q,x,v+q,'#fff6ce',.75)
  }
  const scale=1+fade*(.35+.22*sin(pi*merge)+(still?0:.085*sin(9*dt)))
  heart(0,y,merge*scale,'#f84469',0)
 }
}
