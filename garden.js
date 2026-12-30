// Reconcile both views with one server snapshot. Acknowledging an animation
// never awards a ticket. All notes and custom labels go through textContent.
function createGarden({submit,open,message}){
 const paper=$('#giftForm'),dates=$('#dateForm'),shelf=$('#parcelShelf'),daily=$('#todayTasks')
 let data,mode,version,parcelKey='',taskKey='',requestId,busy=false,offline=false
 const node=(tag,txt,cls)=>{
  const e=document.createElement(tag)
  if(txt!=null)e.textContent=txt
  if(cls)e.className=cls
  return e
 }
 const tiers={daily:'日常',sweet:'甜蜜',rare:'珍藏',special:'特別',birthday:'生日限定',holiday:'節日限定',eternal:'永恆紀念',custom:'親手製作'}
 const jobs=[
  ['invite','送出心動邀請',5,'M12 20C-6 9 6 0 12 7c6-7 18 2 0 13Z',()=>$('#inviteToggle').click()],
  ['answer','回應對方的邀請',10,'M9 5l-6 6 6 6M4 11h10q6 0 6 8',()=>alertsCay.show()],
  ['chat','彼此聊一句或傳貼圖',5,'M4 4h16v12H9l-5 4ZM8 9h8m-8 3h5',()=>chatCay.open()],
  ['beat','一起同步心跳',10,'M2 12h5l3-8 4 16 3-8h5',()=>open('beat')],
  ['bottle','拆開對方的瓶中信',10,'M4 5h16v14H4ZM4 6l8 7 8-7',()=>open16(true)],
  ['voice','語音陪伴 5 分鐘',10,'M5 3h4l2 5-3 2q2 4 6 6l2-3 6 2v4C14 24 0 10 5 3Z',()=>chatCay.open()]
 ]
 const rows=jobs.map(([key,label,points,path,go])=>{
  const row=node('button'),icon=node('i')
  icon.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'
  row.dataset.job=key
  row.append(icon,node('span',label),node('b','+'+points+'%'))
  row.onclick=go
  $('#gardenTasks').append(row)
  return row
 })
 function tasks(){
  const key=data.today+'-'+(data.earned===20)
  if(key!==taskKey){taskKey=key;daily.open=data.earned!==20}
  $('#earnedToday').textContent=data.earned+' / 20%'
  rows.forEach((row,i)=>{
   const [id,label,n]=jobs[i],pts=data.tasks[id],done=pts!==undefined
   row.classList.toggle('did',done)
   row.disabled=offline
   row.children[1].textContent=id==='chat'&&!done&&data.speakers?(data.speakers===data.seat?'等對方聊一句':'回對方一句話'):label
   const pending=id==='invite'&&!data.mutual&&data.points>=95
   row.lastChild.textContent=done?(pts?'✓ +'+pts+'%':'✓ 已完成'):data.earned===20?'已滿':pending?'等回應':'+'+Math.min(n,20-data.earned)+'%'
  })
 }
 function giftIcon(){
  const icon=node('div',null,'ribbonBox')
  icon.setAttribute('aria-hidden','true')
  icon.innerHTML='<svg viewBox="0 0 64 64"><path fill="#cb5963" d="M9 28h46v28q0 4-4 4H13q-4 0-4-4Z"/><path fill="#f59b7c" d="M9 28h23v32H13q-4 0-4-4Z"/><path stroke="#ffda8a" stroke-width="7" d="M32 28v32"/><g><path d="M32 20Q13-10 10 10T32 20Q51-10 54 10T32 20" fill="none" stroke="#ffdda3" stroke-width="5"/><rect x="5" y="18" width="54" height="12" rx="3" fill="#ffb28d"/><path stroke="#fff1ba" stroke-width="8" d="M32 18v12"/></g></svg>'
  return icon
 }
 function parcels(pane){
  shelf.hidden=!data?.presents||!['grow','ticket'].includes(pane)
  if(shelf.hidden){parcelKey='';shelf.replaceChildren();return}
  const fresh=data.tickets.filter(x=>x.fresh)
  const key=JSON.stringify([data.boxes,fresh.map(x=>x.id),offline])
  if(key===parcelKey)return
  parcelKey=key;shelf.replaceChildren()
  const parcels=[...fresh,...data.boxes]
  const more=node('details')
  if(parcels.length>2)more.append(node('summary','還有 '+(parcels.length-2)+' 份禮物'))
  for(const [i,gift] of parcels.entries()){
   const card=node('section',null,'parcel'),body=node('div'),btn=node('button'),isNew=!!gift.id
   const name=isNew?gift.label:gift.occasion+'禮物'
   const text=isNew?(gift.occasion||'愛心 ＋1')+' · '+tiers[gift.tier]:
    gift.mine?'已準備好，等另一半一起拆':gift.theirs?'另一半準備好了':'兩個人都點了就能拆開'
   body.append(node('small',text),node('b',name))
   if(isNew&&gift.wishes)body.append(node('p',gift.wishes))
   if(isNew)card.classList.add('revealed')
   card.append(giftIcon(),body,btn)
   btn.textContent=isNew?'收進券夾':gift.mine?'等對方':'一起拆'
   btn.disabled=offline||(!isNew&&!!gift.mine)
   btn.onclick=async()=>{
    btn.disabled=true
    const result=await submit(isNew?'ack':'unwrap',JSON.stringify(isNew?{id:gift.id}:{code:gift.code}))
    if(!result){btn.disabled=false;return}
    if(isNew)open('ticket',String(gift.id))
   }
   if(i<2)shelf.append(card)
   else more.append(card)
  }
  if(parcels.length>2)shelf.append(more)
 }
 function reset(){
  dates.hidden=paper.hidden=true;dates.reset();paper.reset()
  $('#giftHelp').textContent=''
  mode=null;requestId=null
 }
 function editor(which){
  if(!data||busy)return
  reset();mode=which;version=data.revision;requestId=id16()
  const other=3-data.seat,friend=data.dates['birth'+other]
  if(which==='dates'){
   dates.hidden=false
   const fields=dates.elements
   fields.mine.value=data.dates['birth'+data.seat]||''
   fields.theirs.value=friend||''
   for(const id of ['start','wedding']){
    fields[id].value=data.dates[id]||'';fields[id].max=data.today
   }
   fields.agree.checked=data.wishesOn
  }else{
   const birthday=which==='birthday'
   if(birthday&&!friend){editor('dates');message('先填寫對方的生日，再挑一張生日券。');return}
   paper.hidden=false
   $('#nameRow').hidden=$('#dateRow').hidden=birthday
   $('#birthdayRow').hidden=!birthday
   $('#giftTitle').textContent=birthday?'偷偷準備生日禮物':'做一張專屬的券'
   $('#giftName').required=$('#giftDate').required=!birthday
   $('#giftDate').value=$('#giftDate').min=data.today
   $('#giftDate').max=new Date(Date.parse(data.today)+3660*86400000).toISOString().slice(0,10)
   const plan=data.outgoing.find(x=>x.tier==='birthday')
   $('#birthChoice').replaceChildren(...data.birthdays.map(x=>node('option',x)))
   if(birthday&&plan){$('#birthChoice').value=plan.title;$('#giftWords').value=plan.wishes}
   $('#giftHelp').textContent=birthday?'下次 '+friend+' 生日揭曉，當天前可改選。當天未預選就會隨機獲得一張。':'台灣時間到指定日期才會送進對方的券夾，不消耗愛心。'
  }
  $('#gardenBody').scrollTop=0
 }
 $('#makeGift').onclick=()=>editor('craft')
 $('#planGift').onclick=()=>editor('birthday')
 $('#planDates').onclick=()=>editor('dates')
 for(const form of [paper,dates]){
  form.querySelector('[data-cancel]').onclick=reset
  form.onsubmit=async e=>{
   e.preventDefault()
   if(busy||!data||offline||!mode)return
   const kind=mode,f=dates.elements
   const args=kind==='dates'?{['birth'+data.seat]:f.mine.value,['birth'+(3-data.seat)]:f.theirs.value,
    start:f.start.value,wedding:f.wedding.value,agree:f.agree.checked,revision:version}:
    {title:$(kind==='birthday'?'#birthChoice':'#giftName').value.trim(),wishes:$('#giftWords').value.trim(),due:$('#giftDate').value}
   if(kind==='dates'){
    for(const field of [f.mine,f.theirs]){
     const val=field.value
     if(val&&(!Number.isFinite(Date.parse('2000-'+val))||new Date('2000-'+val).toISOString().slice(5,10)!==val)){
      message('請填有效的月日，例如 02-14。');field.focus();return
     }
    }
   }else if(!args.title){message('幫這張券取個名字吧。');return}
   const button=form.querySelector('.plum')
   busy=button.disabled=true
   const result=await submit(kind,JSON.stringify(args),requestId)
   busy=button.disabled=false
   if(!result)return
   if(!result.done){message('資料已更新或已有預約的生日券，請重開設定確認。');return}
   reset()
   message(kind==='dates'?'紀念日已存好。':kind==='birthday'?'驚喜封好了，等生日當天揭曉。':args.due===data.today?'已送進對方的券夾。':'已封好，等指定日揭曉。')
   $('#gardenBody').scrollTop=0
  }
 }
 function update(next,pane,lost){
  data=next;offline=lost
  daily.hidden=!next?.tasks
  if(!next?.tasks){
   reset();shelf.hidden=true;shelf.replaceChildren();$('#giftPlans').replaceChildren()
   taskKey=parcelKey='';return
  }
  tasks();parcels(pane)
  for(const button of document.querySelectorAll('.giftTools button,.giftPaper .plum'))button.disabled=lost||busy
  const plans=$('#giftPlans')
  plans.replaceChildren(...data.outgoing.map(x=>node('small',x.day+'　'+x.title+' · 等待送出')))
 }
 function style(row,copy,v){
  row.dataset.tier=v.tier||'original'
  if(!v.tier)return
  copy.prepend(node('em',(v.occasion?v.occasion+' · ':'')+tiers[v.tier]))
  if(v.wishes)copy.append(node('p',v.wishes))
 }
 function redeem(){
  const stamp=node('div','已兌換','giftStamp');stamp.setAttribute('aria-hidden','true')
  $('#together').append(stamp);setTimeout(()=>stamp.remove(),1500)
 }
 return {update,style,redeem,reset}
}

function gardenScenery(ctx,n,t,festival,hasGift,dot,line){
 const {sin,cos}=Math
 if(reducedMotion.matches)t=0
 if(n>=5)for(let i=0;i<3;i++){
  const x=53*sin(t*.7+2*i),y=-93+24*sin(t+6*i)+9*cos(i*18+t*2)
  for(const s of [-1,1])dot(x+s*4,y,3+1.5*sin(9*t),6,i===1?'#aaf4ed':'#ffdd87',s*.6)
  line(x,y-1,x,y+4,'#714057',1.6)
 }
 if(n>=20)for(let i=0;i<14;i++){
  const x=62*cos(i*5+t*.5),y=-23+18*sin(i+t)+10*cos(19*i+t/2)
  dot(x,y,5,5,'#fff9c437');dot(x,y,1.4+sin(3*t+i)*.5,1.5,'#fffbb6')
 }
 if(n>=50){
  ctx.fillStyle='#a25d56';ctx.fillRect(-69,-23,30,22)
  for(let i=0;i<5;i++)line(-69,-2-i*4,-39,-2-i*4,'#7c4447',1)
  line(-74,-22,-54,-37,'#542e47',5);line(-54,-37,-34,-22,'#542e47',5)
  ctx.fillStyle='#ffd793';ctx.fillRect(-65,-17,8,9);ctx.fillRect(-51,-17,8,16)
 }
 if(n>=30||['情人節','白色情人節','我愛你日','聖誕節','春節'].includes(festival)){
  for(let i=0;i<19;i++){
   const x=58*sin(i*8)+10*sin(t*2+i),y=(i*37+t*17)%132-132
   if(festival==='我愛你日'){
    for(const s of [-1,1])dot(x+1.5*s,y,2,3.4,'#ff7899',s*.7)
   }else if(festival==='聖誕節')dot(x,y,1.9,1.9,'white')
   else dot(x,y,2,3.7,festival==='春節'?'#ffc962':festival==='白色情人節'?'#fff9ee':'#ffc2d0',i+t)
  }
 }
 if(festival==='元旦'||festival==='跨年夜'||festival==='七夕'){
  for(let i=0;i<13;i++){
   const d=8+15*((t*.72+.28)%1)
   if(festival==='七夕')line(68-i*9,-128+((i*39+14*t)%80),61-i*9,-123+((i*39+14*t)%80),'#fff1bb',1)
   else dot(49+d*sin(i*2.4),-113+d*cos(i*2.4),1.6,1.6,i%2?'#fff3b3':'#ffe7ec')
  }
 }
 if(festival==='中秋節')dot(45,-116,14,14,'#fff1b6')
 if(festival==='萬聖節'){dot(39,-12,10,12,'#fffae6');for(const s of [-1,1])dot(39+s*3,-15,1,2,'#34253c')}
 if(festival==='春節')for(const s of [-1,1]){
  line(47*s,-82,47*s,-44,'#ffdb9a',1);dot(47*s,-53,8,11,'#f03c35');line(47*s,-45,47*s,-39,'#ffc45a',2)
 }
 if(festival==='生日'){
  for(let i=0;i<3;i++){
   const x=44+9*i,y=-44-13*(i%2)+4*sin(t+i)
   line(46,-3,x,y,'#fff2ce',.75);dot(x,y,7,9,['#ff9ea0','#ffdc94','#b1e1e9'][i])
  }
  ctx.fillStyle='#fff1ca';ctx.fillRect(11,-11,18,10);line(10,-11,30,-11,'#ff96b2',4);line(20,-11,20,-18,'#fff1ca',2);dot(20,-21,2,3,'#ffae58')
 }
 if(hasGift){
  ctx.fillStyle='#df4f68';ctx.fillRect(-26,-17,21,16)
  line(-27,-16,-4,-16,'#ff9696',4);line(-15,-17,-15,-2,'#ffdc8a',4)
  for(const s of [-1,1])dot(-15+s*4,-21,5,2.5,'#ffdc8a',-s*.56)
 }
}
