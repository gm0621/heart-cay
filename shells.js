// Only completed wishes count. The two views and memoir use the same server rows.
function createWishes({active,changed,label}){
 const home=$('#wishHome'),page=$('#wishPage'),issue=$('#wishIssue'),flash=$('#wishFlash')
 const body=$('#gardenBody'),tab=$('[data-pane="shells"]')
 const packs=[
  [5,'小小驚喜包','一封小情話和一件今天就能做到的小事。'],
  [10,'浪漫驚喜包','一場約會靈感，還有一片專屬的流星雨。'],
  [20,'豪華驚喜包','貝殼風鈴掛上愛情之樹，還能升級一次驚喜券。'],
  [50,'永恆驚喜包','解鎖樹梢的月光星河，收藏雙人紀念卡。'],
  [100,'百件幸福紀念包','把我們完成的 100 件事和日期，珍藏在一張長卷裡。']
 ]
 const notes=['你牽起我的手，平凡的一天就有了名字。','一想到週末有你，星期一也可愛了一點。','和你一起發呆，也是我喜歡的約會。','我記得那天的風，還有你笑起來的樣子。','我想把每天最好笑的事，都留到見面時說給你聽。','如果日子是一片海，我想和你慢慢撿貝殼。']
 const tasks=['互相說一件今天謝謝對方的事','一起拍一張做鬼臉的合照','輪流畫下對方今天的樣子','各挑一首歌，一起聽完','交換手機裡最喜歡的一張風景照','睡前互道一個小小的願望']
 const dates=['坐公車到沒去過的站，一起找晚餐','一起去市場，替彼此挑野餐的食材','在書店各挑一本想送給對方的書','帶一壺熱茶去海邊等夕陽','在家布置一間只坐兩個人的電影院','回到第一次約會的地方，再拍一張合照']
 const ideas=[
  ['日常','一起煮一頓晚餐','在家看一部老電影','互寫一封情書','一起去買花','為對方做早餐','一起散步到天黑','各畫一張對方的肖像','養一盆香草','一起拼完一幅拼圖','互相拍一張生活照'],
  ['約會','探索一家沒去過的咖啡廳','一起看夕陽','在公園野餐','搭渡輪去看港口','一起逛夜市','看一場露天電影','回到第一次約會的地方','一起看展覽','互挑一套約會穿搭','在雨裡共撐一把傘'],
  ['旅行','一起搭火車去旅行','在山上看日出','去一座離島','一起看海','寄一張明信片給未來的我們','去泡溫泉','一起去露營','住一晚海邊的小屋','拍一組旅行合照','一起去看雪'],
  ['自然','一起看螢火蟲','找一片四葉草','去海邊撿貝殼','聽一晚雨聲','種一棵樹','去植物園認識三種花','一起賞櫻','追一場流星雨','看候鳥飛過濕地','一起踩秋天的落葉'],
  ['美食','一起烤餅乾','學做一道家鄉菜','一起吃早午餐','一起包水餃','調一杯專屬的果汁','去果園採水果','做一個生日蛋糕','試吃三家冰淇淋','一起煮火鍋','做兩份愛心便當'],
  ['手作','做一對陶杯','一起寫春聯','畫一幅海邊的水彩畫','設計我們的相簿封面','一起做香氛蠟燭','為對方編手環','一起摺紙星星','做一枚旅行磁鐵','做一盞小夜燈','一起完成一幅刺繡'],
  ['挑戰','一起騎完一段河濱單車道','學會一支雙人舞','一起跑完五公里','去玩一次攀岩','一起去溜冰','一起划獨木舟','爬一座小山','學一句彼此喜歡的外語','一起學游泳','參加一次公益活動'],
  ['回憶','重拍一張舊照片','交換小時候的故事','整理一份我們的歌單','一起做時間膠囊','選出今年最愛的十張照片','畫出第一次見面的樣子','帶你去看我的母校','一起整理旅行票根','錄一段給明年的我們的話','重走第一次牽手的路'],
  ['陪伴','陪對方完成一件拖了很久的小事','一起過一個無手機的下午','分享三件最近的小確幸','交換最近最想聽的一句話','一起學一道療癒的湯品','陪你去一個一直想去的地方','一起幫家裡換個擺設','互相讀一首詩','交換一個不曾說過的夢想','一起為朋友準備一份禮物'],
  ['儀式','一起倒數跨年','創造一個專屬的紀念日','在月圓時合照','一起過一個手作聖誕節','在日曆上圈出下一次約會','一起寫下今年的願望','訂一個每年的合照地點','交換一份自己做的生日禮物','為彼此準備一場小驚喜','寫一封給十年後的我們的信']
 ]
 const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e}
 const button=(text,click,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=click;return b}
 const status=w=>w.at?2:w.agreed?1:0
 const count=()=>items.filter(w=>w.at).length
 const pack=goal=>rewards.find(p=>p.goal===goal)
 const unlocked=goal=>!!pack(goal)?.opened
 const waiting=w=>!w.at&&(w.report?!w.reported:!w.agreed&&!w.mine)
 let session=null,items=[],rewards=[],key='',filter=null,view=null,flashTimer
 function error(text=''){
  issue.textContent=text;issue.hidden=!text
  if(text&&active())body.scrollTop=0
 }
 function say(text=''){
  clearTimeout(flashTimer);flash.textContent=text;flash.hidden=!text
  if(text)flashTimer=setTimeout(()=>say(),5800)
 }
 function leave(){
  view=null;page.replaceChildren();page.hidden=true;home.hidden=!key
 }
 function back(){
  leave();body.scrollTop=0
 }
 function detail(title,meta=''){
  view={};page.replaceChildren();page.hidden=false;home.hidden=true;say()
  page.append(button('‹  返回清單',back,'wishBack'))
  if(meta)page.append(el('div',meta,'wishMeta'))
  const heading=el('h3',title);heading.tabIndex=-1;page.append(heading)
  body.scrollTop=0;heading.focus({preventScroll:true})
  return view
 }
 function clear(){
  session=null;items=[];rewards=[];key='';filter=null;leave();error();say()
  for(const id of ['wishRows','wishFilters','shellJar','shellTrack'])$('#'+id).replaceChildren()
  tab.classList.remove('shellReady')
  $('#shellCount').textContent='0';$('#shellNext').textContent=''
 }
 function connect(db){
  clear();session={db,tail:Promise.resolve()};error('正在讀取共同清單…')
 }
 // Serialize responses within a login. A queued refresh cannot overwrite a newer write.
 function request(op='list',params={}){
  const current=session
  if(!current)return Promise.resolve(null)
  async function run(){
   if(current!==session)return null
   try{
    if(!cayOnline())throw Error()
    const {data,error:problem}=await current.db.rpc('heart_wishes',{op,params})
    if(current!==session)return null
    if(problem||!data)throw problem||Error()
    if(op==='photo')return data
    error()
    const nextKey=JSON.stringify([data.items,data.packs])
    if(key!==nextKey){
     const before=key?count():null
     items=data.items;rewards=data.packs;key=nextKey
     const gained=before!==null&&count()>before
     if(filter===null)filter=items.some(w=>status(w)===1)?1:items.some(w=>!w.at)||!items.length?0:2
     if(gained&&active()&&!view)filter=2
     render(gained)
     if(view?.goal&&unlocked(view.goal)&&!view.opened)gift(view.goal)
     if(op==='list'&&view?.id&&!items.some(w=>w.id===view.id&&!w.report)){
      back();say('這個約定已更新。')
     }
     if(gained&&active()){
      say('存入第 '+count()+' 顆貝殼'+(pack(count())?'，解鎖'+packs.find(p=>p[0]===count())[1]+'！':'，已寫進回憶錄。'))
      if(!view)body.scrollTop=0
     }
     changed()
    }
    return data
   }catch(err){
    if(current!==session)return null
    if(err?.code==='42501'){clear();changed();error('目前沒有這份雙人清單的權限。');return null}
    if(op!=='photo')error(op==='list'?'清單尚未同步，請重新連線。':'尚未確認是否儲存，請連線後重新同步。')
    return null
   }
  }
  current.tail=current.tail.then(run,run)
  return current.tail
 }
 async function mutate(op,params,next){
  const current=session,origin=view
  if(!current||current.busy)return
  current.busy=true
  const data=await request(op,params)
  current.busy=false
  if(!data||session!==current||!active()||view!==origin)return
  if(op==='open'){gift(params.goal);return}
  if(!data.changed){
   if(op==='add'){error('這件事已在清單裡，或已經寫滿 100 件了。');return}
   back();say('進度已更新，請看最新的清單。');return
  }
  if(next!=null){filter=next;render(false)}
  back()
  if(op==='add')say('已寫進清單，等對方一起約定。')
  if(op==='agree')say('約好了！完成後，任一人都能先打勾。')
  if(op==='report')say('等對方確認，就能存入 1 顆貝殼。')
 }
 function sync(){
  const current=session
  if(!current||current.reading)return
  current.reading=true
  request().finally(()=>{current.reading=false})
 }
 const memories=()=>items.filter(w=>w.at).map(w=>({...w,kind:'wish',note:'第 '+w.number+' 顆貝殼 · '+w.title}))
 function decorate(node,w){
  if(w.mood)node.append(el('div',w.mood,'wishMood'))
  if(!w.photo)return
  const show=button('看合照',async()=>{
   show.disabled=true
   const data=await request('photo',{id:w.id})
   if(!show.isConnected)return
   show.disabled=false
   if(!data?.photo){show.textContent='重新讀取照片';return}
   const image=el('img',null,'wishPhoto');image.alt='一起完成的照片';image.src=data.photo
   show.replaceWith(image)
  },'wishPhotoLink')
  node.append(show)
 }
 function compose(prefill=''){
  const origin=detail('想和你一起…','寫下願望')
  const input=el('input');input.maxLength=60;input.placeholder='例如，一起去看海';input.value=prefill
  input.setAttribute('aria-label','願望內容')
  const id=id16(),save=button('放進清單',()=>{if(view===origin&&input.value.trim())mutate('add',{id,title:input.value.trim()},0)},'plum')
  input.oninput=()=>save.disabled=!input.value.trim();input.oninput()
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)save.click()}
  page.append(input,el('p','對方也答應後，這件事就成為我們的約定。'),save)
  const menu=el('select'),choices=el('div',null,'wishIdeas')
  menu.setAttribute('aria-label','靈感分類')
  for(const [i,[name]] of ideas.entries())menu.add(new Option(name,i))
  menu.onchange=()=>{
   choices.replaceChildren()
   for(const title of ideas[menu.value].slice(1)){
    const used=items.some(w=>w.title===title)
    const pick=button(title+(used?' ✓':''),()=>{
     input.value=title;input.oninput();body.scrollTop=0;input.focus({preventScroll:true})
    })
    pick.disabled=used;choices.append(pick)
   }
  }
  menu.onchange()
  const row=el('div',null,'twigRow ideaMenu')
  row.append(el('strong','100 個靈感'),menu);page.append(row,choices)
 }
 async function compress(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>16000000)throw Error()
  const url=URL.createObjectURL(file),image=new Image()
  try{
   image.src=url;await image.decode()
   const canvas=el('canvas')
   for(const max of [900,680,480,320]){
    const ratio=Math.min(1,max/Math.max(image.width,image.height))
    canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio))
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fffaf4';ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    const data=canvas.toDataURL('image/jpeg',.78)
    if(data.startsWith('data:image/jpeg;')&&data.length<=195000)return data
   }
   throw Error()
  }finally{URL.revokeObjectURL(url)}
 }
 function report(w){
  const origin=detail(w.title,'我們完成了')
  origin.id=w.id
  const mood=el('textarea'),picker=el('input'),image=el('img',null,'wishPhoto'),label=el('label','＋ 放一張照片','wishPick')
  mood.rows=3;mood.maxLength=120;mood.placeholder='記下這一刻的心情（選填）';mood.setAttribute('aria-label','心情')
  image.alt='照片預覽';image.hidden=true;picker.type='file';picker.accept='image/jpeg,image/png,image/webp'
  label.append(picker)
  let photo='',version=0
  const remove=button('移除照片',()=>{version++;photo='';picker.value='';image.removeAttribute('src');image.hidden=remove.hidden=true;save.disabled=false})
  remove.hidden=true
  const save=button('請對方確認',()=>{if(view===origin)mutate('report',{id:w.id,mood:mood.value.trim(),photo},1)},'plum')
  picker.onchange=async()=>{
   const file=picker.files[0]
   if(!file)return
   const current=++version
   save.disabled=true;error()
   try{
    const result=await compress(file)
    if(view!==origin||version!==current)return
    photo=result;image.src=photo;image.hidden=remove.hidden=false
   }catch{
    if(view===origin&&version===current)error('照片讀取失敗，請選 16 MB 以內的 JPEG、PNG 或 WebP。')
   }finally{if(current===version)save.disabled=false}
  }
  page.append(el('p','兩人都看得到。對方確認後，貝殼和這段回憶就會一起存好。'),mood,label,image,remove,save)
 }
 function row(w){
  const li=el('div',null,'wishItem'),head=el('div',null,'wishInfo'),id=w.id
  const act=(name,fn,cls='plum')=>li.append(button(name,fn,cls))
  const meta=w.at?'第 '+w.number+' 顆貝殼 · '+label(w.at):w.report?w.reported?'等對方確認':'等你確認':''
  const progress=w.agreed?'我們約好了':w.mine?'我提出的 · 等對方答應':'對方想和你一起'
  head.append(el('div',meta||progress,'wishMeta'),el('b',w.title));li.append(head)
  if(waiting(w))li.classList.add('waiting')
  if(w.at||w.report)decorate(head,w)
  if(w.at)return li
  if(!w.agreed){
   if(w.mine)act('收回',()=>mutate('withdraw',{id}),'wishSub')
   else act('好，約好了',()=>mutate('agree',{id},1))
  }else if(!w.report)act('我們完成了',()=>report(w))
  else{
   const params={id,report:w.report}
   if(!w.reported)act('確認完成',()=>mutate('confirm',params))
   act(w.reported?'撤回確認':'還沒完成',()=>{
    if(!w.photo&&!w.mood)return mutate('undo',params)
    detail(w.title,'先回到約定')
    page.append(el('p','這次附上的心情和照片會一起移除，約定仍會保留。'),
     button('保留這次紀錄',back,'plum'),button('移除紀錄，回到約定',()=>mutate('undo',params,1),'wishSub'))
   },'wishSub')
  }
  return li
 }
 function render(gained){
  home.hidden=!!view
  const n=count(),upcoming=packs.find(([g])=>n<g),ready=packs.find(([g])=>pack(g)&&!unlocked(g))
  tab.classList.toggle('shellReady',!!ready||items.some(waiting))
  $('#shellCount').textContent=n
  $('#shellNext').textContent=ready?ready[1]+'，拆開看看！':upcoming?'再 '+(upcoming[0]-n)+' 顆解鎖'+upcoming[1]:'100 件事，都和你做到了。'
  const jar=$('#shellJar')
  if(jar.dataset.count!==String(n)||!jar.firstChild){
   jar.dataset.count=n;jar.innerHTML=jarArt(n,gained&&active())
  }
  const track=$('#shellTrack');track.replaceChildren()
  for(const [goal,name] of packs){
   const reward=pack(goal),state=reward?.opened?'已拆開':reward?'可拆開':'尚未解鎖'
   const b=button('',()=>gift(goal),reward?.opened?'collected':reward?'ready':'')
   b.dataset.goal=goal;b.setAttribute('aria-label',goal+' 顆 · '+name+' · '+state)
   b.innerHTML=boxArt(!!reward?.opened)
   b.append(el('span',reward&&!reward.opened?'拆開':goal));track.append(b)
  }
  const filters=$('#wishFilters'),rows=$('#wishRows')
  filters.replaceChildren();rows.replaceChildren()
  const groups=[0,1,2].map(i=>items.filter(w=>status(w)===i))
  for(const [i,name] of ['想一起','約好了','做到了'].entries()){
   const b=button(name+' '+groups[i].length,()=>{filter=i;render(false);say()})
   b.setAttribute('aria-pressed',String(i===filter));b.dataset.filter=i
   if(groups[i].some(waiting))b.classList.add('waiting')
   filters.append(b)
  }
  $('#wishAdd').hidden=items.length>=100
  const shown=groups[filter].sort((a,b)=>Number(waiting(b))-Number(waiting(a)))
  if(!shown.length){
   rows.append(el('p',['有什麼想和對方一起做的事？','對方答應願望後，約定就會出現在這裡。','雙方確認完成後，每件事都會存入一顆貝殼。'][filter]))
   if(filter===0&&items.length<100)rows.append(button('從 100 個靈感挑一件',()=>compose(),'wishSub'))
  }
  for(const w of shown)rows.append(row(w))
 }
 $('#wishAdd').onclick=()=>compose()
 function gift(goal){
  const [,name,teaser]=packs.find(([g])=>g===goal)
  const reward=pack(goal),opened=!!reward?.opened
  const current=detail(name,goal+' 顆貝殼 · '+(opened?'共同收藏':reward?'已解鎖':'還差 '+(goal-count())+' 顆'))
  Object.assign(current,{goal,opened})
  const art=el('div',null,'giftArt'+(opened?' opening':''))
  art.innerHTML=boxArt(opened)
  page.append(art)
  if(!opened){
   page.append(el('p',teaser))
   if(reward)page.append(button('拆開驚喜包',()=>mutate('open',{goal}),'plum'),el('p','兩人共享一份，拆開後隨時都能回來看。'))
   return
  }
  if(goal===5||goal===10){
   const title=(goal===5?tasks:dates)[reward.variant]
   if(goal===10)for(let i=0;i<8;i++){
    const star=el('i');star.style.setProperty('--i',i);art.append(star)
   }
   page.append(el('p',goal===5?notes[reward.variant]:'把下一次約會，交給今晚的流星。'),el('div',goal===5?'今天的小任務':'下一場約會','wishMeta'),el('h4',title))
   if(items.length<100&&!items.some(w=>w.title===title))page.append(button('寫成願望',()=>compose(title),'plum'))
  }else if(goal===20){
   page.append(el('h4','貝殼風鈴 · 稀有券升級'),el('p','風鈴已掛上愛情之樹。'+(reward.redeemed?'已升級一張稀有券。':'下一次抽到日常或甜蜜券，會自動升級成稀有券一次。')))
  }else{
   page.append(el('p',goal===50?'月光星河會一直陪著你們的愛情之樹。':'從第一個約定到第 100 顆貝殼，每一件都是我們一起的日子。'))
   const link=el('a',goal===50?'下載雙人紀念卡 ↓':'下載百件幸福長卷 ↓','wishDownload')
   link.href='#';link.download='Heart-Cay-'+goal+'.png'
   link.onclick=()=>{link.href=keepsake(goal)}
   page.append(link)
  }
  page.append(el('div',label(reward.opened)+' 拆開','wishMeta'))
 }
 function keepsake(goal){
  const canvas=el('canvas'),ctx=canvas.getContext('2d')
  const ordered=items.filter(w=>w.number&&w.number<=goal).reverse()
  const rows=goal===50?[ordered[0],ordered[49]]:ordered
  const wrap=title=>{
   const parts=['']
   for(const ch of title){
    if(ctx.measureText(parts.at(-1)+ch).width>690)parts.push('')
    parts[parts.length-1]+=ch
   }
   return parts
  }
  ctx.font='25px system-ui'
  const entries=rows.map(w=>({...w,lines:wrap(w.title)}))
  canvas.width=1080;canvas.height=goal===50?1250:640+entries.reduce((n,w)=>n+35*w.lines.length+29,0)
  const bg=ctx.createLinearGradient(0,0,0,540)
  bg.addColorStop(0,'#382944');bg.addColorStop(.58,'#ac5971');bg.addColorStop(1,'#fff1dd')
  ctx.fillStyle=bg;ctx.fillRect(0,0,1080,canvas.height)
  ctx.fillStyle='#fff1ce'
  for(let i=0;i<75;i++){
   ctx.beginPath();ctx.arc((83*i)%1080,280+113*Math.sin(2.48*i),i%3+1,0,Math.PI*2);ctx.fill()
  }
  ctx.textAlign='center';ctx.font='28px Georgia';ctx.fillText('H E A R T   C A Y',540,82)
  ctx.font='bold 54px serif';ctx.fillText('我們一起完成的 '+goal+' 件事',540,172)
  ctx.beginPath();ctx.arc(540,331,69,0,Math.PI*2);ctx.fill()
  for(const [i,color] of ['#dd8a89','#b06b80','#68415f'].entries()){
   ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,366+44*i)
   ctx.bezierCurveTo(400,480+20*i,660,255+80*i,1080,385+36*i);ctx.lineTo(1080,515);ctx.lineTo(0,515);ctx.fill()
  }
  ctx.fillStyle='#5a354c';let y=goal===50?697:580
  for(const w of entries){
   ctx.textAlign='left';ctx.font='italic 28px Georgia';ctx.fillText(String(w.number).padStart(2,'0'),64,y)
   ctx.textAlign='right';ctx.font='22px Georgia';ctx.fillText(label(w.at),1016,y)
   ctx.textAlign='left';ctx.font='25px system-ui'
   for(const line of w.lines){ctx.fillText(line,144,y);y+=35}
   y+=goal===50?98:29
  }
  ctx.textAlign='center';ctx.font='26px serif';ctx.fillText('想和你一起，繼續把日子過成回憶。',540,canvas.height-55)
  return canvas.toDataURL('image/png')
 }
 function paint(ctx,t,dot,line){
  if(reducedMotion.matches)t=0
  if(unlocked(50)){
   dot(-54,-117,17,17,'#fff5c13b');dot(-54,-117,11,11,'#fff7cd')
   for(let i=0;i<22;i++){
    const x=-67+i*6,y=-121+Math.sin(i*.5+t*.4)*8+(i%4)*4
    dot(x,y,1+Math.sin(i+t)*.5,1,'#ffefb9')
   }
  }
  if(unlocked(20)){
   line(40,-77,55,-61,'#ffe8ab',1.4)
   for(const s of [-1,0,1]){
    const x=55+s*8,y=-25-9*Math.abs(s),dx=3*Math.sin(t*2+s)
    line(x,-60,x+dx,y,'#fff1d9',1)
    dot(x+dx,y,4,5,s?'#ffcca2':'#ffc3ce',-.25)
    dot(x+dx-1,y-1,1,2,'#fff9df')
   }
   line(44,-61,66,-61,'#ffdb89',3)
  }
 }
 // Static artwork. Titles, captions and task text are always text nodes.
 function boxArt(open){
  return '<svg aria-hidden="true" viewBox="0 0 36 36"><g stroke="currentColor" stroke-width="1.7"><path fill="var(--wrap)" d="M5 15h26v17H5z"/><path d="M15 15v17h6V15" fill="#fff3cc"/><g transform="'+(open?'translate(-3 -6) rotate(-12 18 13)':'')+'"><path d="M18 11C1 11 10-5 18 11 26-5 35 11 18 11" fill="#ffe1aa"/><rect x="3" y="10" width="30" height="7" rx="2" fill="var(--lid)"/><path d="M15 10v7h6v-7" fill="#fff1bd"/></g>'+(open?'<path fill="#fff5db" d="m9 22 6 5 11-10-2-2-9 8-4-3Z"/>':'')+'</g></svg>'
 }
 function jarArt(n,drop){
  let shells=''
  const colors=['#f08786','#ffcc84','#fff1c9','#e0b0d0','#79c8bd']
  for(let i=0;i<Math.min(n,24);i++){
   const row=Math.floor(i/4),x=38+(i%4)*18+(row%2)*5,y=109-row*10-(i%3)*2
   shells+='<g transform="translate('+x+' '+y+') rotate('+((i*47)%55-24)+')"><g class="'+(drop&&i===Math.min(n,24)-1?'fallingShell':'')+'"><path fill="'+colors[i%5]+'" stroke="#ab6459" stroke-width="1.1" d="M-3 6-10-2Q-12-7-7-7Q-6-11-3-9Q0-13 3-9Q7-11 7-7Q12-7 10-2L3 6Z"/><path d="m-7-6 6 10-2-12M7-6 1 4 3-8" stroke="#fff9da" stroke-width="1.4"/></g></g>'
  }
  return '<svg viewBox="0 0 132 142"><defs><linearGradient id="seaGlass"><stop stop-color="#d7f8ed" stop-opacity=".87"/><stop offset=".5" stop-color="#fffdf0" stop-opacity=".45"/><stop offset="1" stop-color="#80cec7" stop-opacity=".7"/></linearGradient></defs>'+
   '<ellipse cx="66" cy="124" rx="52" ry="8" fill="#9f616b" opacity=".19"/><g transform="rotate(-7 64 70)">'+
   '<path fill="#cd895e" stroke="#975e51" d="m43 14 3 18h39l3-18Q63 8 43 14Z"/><ellipse cx="65.5" cy="14" rx="22" ry="5" fill="#f7c98c" stroke="#ac7758"/><path d="M50 21v3m6-3v2m20-1v2" stroke="#98574c"/>'+
   '<path fill="url(#seaGlass)" stroke="#528e93" stroke-width="2" d="M43 32v9Q23 47 23 65v42Q23 123 43 123h44Q107 123 107 107V65Q107 48 87 41v-9Z"/>'+
   '<rect x="38" y="26" width="54" height="9" rx="4" fill="#d4ede0" stroke="#619399"/><path d="M44 29h39M32 79V62q0-9 13-15" stroke="#fff" stroke-width="4"/>'+
   '<path d="M42 37q22 8 47 0m-48 4q24 5 48-1" stroke="#af7358" stroke-width="2"/>'+
   '<path d="M84 39q15-19 19-8t-19 8q18 6 13 13t-13-13m1 1 2 15m2-16 15 4" stroke="#bd5d60" stroke-width="2.8"/>'+
   '<path fill="#d4656d" stroke="#fff2d0" d="M65 63c-29-17-7-28 0-17 9-10 27 0 0 17Z"/>'+
   shells+'<path d="M99 71v28m-65 8q1 6 8 7" stroke="#fff" opacity=".78" stroke-width="3"/></g>'+
   '<path stroke="#fffbed" stroke-width="2.5" d="M15 43h12m-6-6v12m90 34h14m-7-7v14M9 92h6m-3-3v6"/></svg>'
 }
 return {connect,clear,leave,sync,memories,decorate,paint}
}
