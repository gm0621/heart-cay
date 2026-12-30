// Local-only UI fixture. Run with @electric-sql/pglite available to Node.
// Every process starts with two fictional partners. No account data or credentials are read.
const { PGlite } = require('@electric-sql/pglite')
const { createServer } = require('node:http')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const read = file => readFileSync(join(__dirname, '..', file), 'utf8')
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')

async function fixture(seed=true,beforeMoments,beforeMailNotices,beforeScopedUpdates) {
  const db = new PGlite()
  await db.exec(`
    create role anon;
    create role service_role;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz default now(), deleted_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.viewer')::uuid $$;
    grant usage on schema auth to authenticated;
    insert into auth.users(id,email) values ('${id(1)}','a@example.invalid'), ('${id(2)}','b@example.invalid');
  `)
  for(const file of ['202612270001_heart_letters','202612270002_bottles','202612280001_bottle_visibility','202612280002_shared_island','202612280003_device_progress']){
    await db.exec(read('supabase/migrations/'+file+'.sql'))
  }
  await db.exec(`
    insert into heart_private.partners values (1,'a@example.invalid'),(2,'b@example.invalid');
    insert into public.heart_letters(id,author,sender,recipient,body,since,bottle,created_at,opens_at) values
      ('${id(3)}','${id(2)}','小滿','小嶼','我在小木屋前等你。等太陽落進海裡，我們再一起走回家。',current_date-99,true,now()-interval '7 minutes',null),
      ('${id(4)}','${id(1)}','小嶼','小滿','今天的海是蜜桃色的。路過的時候，想起你最喜歡這樣的傍晚。',current_date-99,true,now()-interval '1 day',null),
      ('${id(5)}','${id(2)}','小滿','小嶼','週末去看海好嗎？我帶咖啡，你決定在哪裡停下來。',current_date-99,false,now()-interval '2 days',null),
      ('${id(6)}','${id(1)}','小嶼','小滿','給未來的我們。',current_date-99,true,now()-interval '3 days',now()+interval '10 days');
  `)
  if(seed)await db.exec(`
    update heart_private.island set steps=49;
    insert into heart_private.keepsakes(kind,happened,first_only) values
      ('arrival',now()-interval '99 days','arrival'),('hug',now()-interval '97 days','hug'),
      ('full',now()-interval '94 days','full');
    insert into heart_private.vouchers(kind,earned,giver,given,used) values
      (2,now()-interval '94 days',1,now()-interval '90 days',now()-interval '89 days'),
      (0,now()-interval '5 days',2,now()-interval '4 days',null),
      (4,now()-interval '3 days',1,now()-interval '2 days',null),
      (6,now()-interval '1 day',null,null,null);
  `)
  await db.exec(read('supabase/migrations/202612280004_island_notices.sql'))
  await db.exec(read('supabase/migrations/202612280005_notice_read_all.sql'))
  if(beforeMoments)await beforeMoments(db)
  await db.exec(read('supabase/migrations/202612290001_mutual_moments.sql'))
  await db.exec(read('supabase/migrations/202612290002_mail_reading.sql'))
  await db.exec(read('supabase/migrations/202612290003_moments_outside_memoir.sql'))
  await db.exec(read('supabase/migrations/202612290004_private_chat.sql'))
  await db.exec(read('supabase/migrations/202612300001_chat_read_receipts.sql'))
  await db.exec(read('supabase/migrations/202612300002_voice_calls.sql'))
  await db.exec(read('supabase/migrations/202612300003_garden_rewards.sql'))
  await db.exec(read('supabase/migrations/202612300004_wish_shells.sql'))
  if(beforeMailNotices)await beforeMailNotices(db)
  await db.exec(read('supabase/migrations/202612300005_mail_notice_receipts.sql'))
  if(beforeScopedUpdates)await beforeScopedUpdates(db)
  await db.exec(read('supabase/migrations/202612300006_garden_scoped_updates.sql'))
  await db.exec('set role authenticated')
  return db
}

async function execute(db,{seat,op,p={}}) {
  if(!['a','b'].includes(seat))throw Error('invalid seat')
  const uid=id(seat==='a'?1:2)
  return db.transaction(async tx=>{
    await tx.query("select set_config('test.viewer',$1,true)",[uid])
    const rpc=async (sql,args=[]) => (await tx.query('select '+sql+' as value',args)).rows[0].value
    if(op==='demo')return {user:{id:uid,email:seat+'@example.invalid'}}
    if(op==='heart_access')return rpc('public.heart_access()')
    if(op==='heart_wishes')return rpc('public.heart_wishes($1,$2)',[p.op,p.params])
    if(op==='heart_chat')return rpc('public.heart_chat($1,$2)',[p.op,p.params])
    if(op==='heart_voice')return rpc('public.heart_voice($1,$2)',[p.op,p.params])
    if(op==='heart_moment')return rpc('public.heart_moment($1,$2,$3)',[p.op,p.gesture_key||null,p.token||null])
    if(op==='heart_island')return rpc('public.heart_island($1,$2,$3,$4)',[p.op,p.token,p.detail,p.full_view])
    if(op==='heart_alert')return rpc('public.heart_alert($1,$2)',[p.op,p.params])
    if(op==='heart_alert_seen_all')return rpc('public.heart_alert_seen_all($1,$2)',[p.through_at,p.device_endpoint??null])
    if(op==='mail_state')return rpc('public.mail_state()')
    if(op==='letter_open')return rpc('public.letter_open($1)',[p.mid])
    if(op==='bottle_state')return rpc('public.bottle_state()')
    if(op==='bottle_open')return rpc('public.bottle_open($1)',[p.mid])
    if(op==='bottle_manage')return rpc('public.bottle_manage($1,$2)',[p.mid,p.action])
    if(op==='inbox')return (await tx.query('select * from public.heart_letters order by created_at desc,id desc limit 200 offset $1',[p.lo])).rows
    if(op==='insert'){
      const {id,body,bottle,sender,recipient,parent,since,opens_at}=p
      await tx.query('insert into public.heart_letters(id,body,bottle,sender,recipient,parent,since,opens_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [id,body,!!bottle,sender,recipient,parent,since,opens_at||null])
      return (await tx.query('select * from public.heart_letters where id=$1',[id])).rows[0]||null
    }
    throw Error('invalid operation')
  })
}

function mockClient(url,key,{auth}){
  const seat=cfg16.demoSeat
  const rpc=async (op,p)=>{
    const resp=await fetch('/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({seat,op,p})})
    if(!resp.ok)throw Error('local fixture error')
    return {data:await resp.json()}
  }
  return {
    auth:{
      async signInWithPassword(){
        const login=await rpc('demo')
        if(auth.persistSession)localStorage.setItem(auth.storageKey,'fixture')
        return login
      },
      getUser(){
        return localStorage.getItem(auth.storageKey)==='fixture'?rpc('demo'):{data:{user:null}}
      },
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
      async signOut(){localStorage.removeItem(auth.storageKey)}
    },
    rpc,
    from(table){
      if(table!=='heart_letters')throw Error('unknown table')
      return {
        select(){return this},order(){return this},range(lo){return rpc('inbox',{lo})},
        insert(item){const res=rpc('insert',item);res.select=()=>({single:()=>res});return res}
      }
    }
  }
}
// Only in this loopback fixture. A mouse cannot press in two windows at once.
function demoPartner(){
  if(location.hash==='#paired'&&parent!==window){
    document.getElementById('demo').remove()
    document.querySelector('style[data-demo]').remove()
  }
  const button=document.querySelector('#demoPartner')
  button.onclick=async()=>{
    const token=crypto.randomUUID(),seat=cfg16.demoSeat==='b'?'a':'b'
    const call=op=>fetch('/data',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({seat,op:'heart_island',p:{op,token,detail:'',full_view:false}})})
    const start=Date.now()
    button.disabled=true
    try{
      while(Date.now()-start<14000&&document.querySelector('#together[open] #beatPane:not([hidden])')){
        button.textContent='範例搭檔正按著，換你了'
        await call('pulse')
        await new Promise(r=>setTimeout(r,350))
      }
    }catch{
      // An offline demo partner just releases its gesture.
    }finally{
      await call('release').catch(()=>{})
      button.textContent='邀請範例搭檔一起按'
      button.disabled=false
    }
  }
}
// Local, non-deliverable device stub. Never ask for system permissions in preview.
function previewNotifications(){
 // Never open a physical microphone in the paired local preview. The test
 // tone goes into the real outbound WebRTC track, not the local speakers.
 cfg16.voiceInput=async()=>{
  const ctx=new AudioContext()
  await ctx.resume()
  const dest=ctx.createMediaStreamDestination()
  const probe=document.createElement('button')
  probe.id='voiceProbe';probe.textContent='傳送試音';probe.hidden=true
  document.querySelector('#voicePanel .vTop').append(probe)
  probe.onclick=()=>{
   const source=ctx.createOscillator(),level=ctx.createGain(),now=ctx.currentTime
   source.frequency.value=523
   level.gain.setValueAtTime(0,now)
   level.gain.linearRampToValueAtTime(.12,now+.03)
   level.gain.linearRampToValueAtTime(0,now+.45)
   source.connect(level).connect(dest)
   source.start();source.stop(now+.46)
  }
  return {stream:dest.stream,probe,close(){probe.remove();ctx.close()}}
 }
 const key='fixture-push-'+cfg16.demoSeat
 const mock=id=>({
  endpoint:'https://web.push.apple.com/'+id,
  toJSON(){return {endpoint:this.endpoint,keys:{auth:'a'.repeat(22),p256dh:'a'.repeat(87)}}},
  async unsubscribe(){sessionStorage.removeItem(key);return true}
 })
 cfg16.mockPush={
  current(){const id=sessionStorage.getItem(key);return id?mock(id):null},
  create(){const id=crypto.randomUUID();sessionStorage.setItem(key,id);return mock(id)}
 }
 cfg16.simulate=async kind=>{
  const seat=cfg16.demoSeat==='b'?'a':'b'
  const post=async(op,p)=>{
   const r=await fetch('/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({seat,op,p})})
   if(!r.ok)throw Error('preview reply')
   return r.json()
  }
  if(kind==='miss')return (await post('heart_alert',{op:'miss',params:{id:crypto.randomUUID()}})).status==='ok'
  if(kind==='bottle')return post('insert',{id:crypto.randomUUID(),bottle:true,sender:seat==='b'?'小滿':'小嶼',recipient:'你',body:'今天的雲很像一顆愛心。拍下來以前，先想到了你。'})
  if(kind==='gift'){
   const island=(op,detail='')=>post('heart_island',{op,detail,full_view:true,token:crypto.randomUUID()})
   const gift=(await island('visit')).tickets.find(t=>!t.given)
   return gift&&(await island('gift',String(gift.id))).done
  }
 }
}
// Explicit loopback demo only. Pair two fictional users in this browser.
// No fixed key, known plaintext in the database, or change to the real client.
async function startDemoChat(){
 if(location.hostname!=='127.0.0.1'||parent===window||location.hash!=='#paired'||!['#chat','#voice','#garden','#shells'].includes(parent.location.hash)){
  $('#login16').requestSubmit()
  return
 }
 async function prepare(){
  async function rpc(seat,op,p){
   const response=await fetch('/data',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({seat,op,p})})
   if(!response.ok)throw Error('chat demo')
   return response.json()
  }
  const call=(seat,op,params={})=>rpc(seat,'heart_chat',{op,params})
  if((await call('a','status')).tag)return
  const bundle=await chatKeys.derive(chatKeys.generate())
  for(const seat of ['a','b']){
   const {user}=await rpc(seat,'demo')
   await chatKeys.device(user.id,bundle.tag,bundle.key)
  }
  await call('a','pair',{tag:bundle.tag})
  if(['#garden','#shells'].includes(parent.location.hash))return
  for(const [seat,msg] of [['a','今天的夕陽好美。'],['b','一起去海邊走走？'],['a','好啊，我在小島上等你 🌅']]){
   const payload=await chatKeys.encrypt({...bundle,seat:seat==='a'?1:2},msg)
   await call(seat,'send',{...payload,tag:bundle.tag})
  }
 }
 parent.pairingDemo??=prepare()
 await parent.pairingDemo
 await connectCayLogin(false)
 if(user16&&parent.location.hash==='#shells')together.open('shells')
 else if(user16&&parent.location.hash==='#garden')together.open()
 else if(user16)chatCay.open()
}
function page(path){
  const pwa=path.startsWith('/heart-cay/')
  const a=path!=='/b'&&!path.endsWith('?seat=b'),name=a?'小嶼':'小滿'
  const partner=pwa?(a?'./?seat=b#preview':'./#preview'):(a?'/b':'/a')
  const html=read('index.html')
    .replace(/cfg16=\{url:[^\n]+/,"cfg16={url:'local',demoSeat:'"+(a?'a':'b')+"'}")
    .replace(/const \{createClient\}=await import\([^\n]+/,'const createClient='+mockClient.toString())
    .replace(/<form id="login16"[^\n]+?(?=<label class="rememberCay")/,'<form id="login16" hidden><input type="hidden"><input type="hidden">')
    .replace('<button class="accent">登入共同信匣</button>',`<button class="accent">進入範例信匣 · ${name}</button>`)
    .replace('使用心嶼專用的信箱與密碼登入。','這裡只有範例信件，不會連線到正式信匣。')
    .replace('<canvas id="view"',`<style data-demo>body header,body aside{top:max(39px,5dvh)}#demo{position:fixed;top:0;z-index:6;width:100%;text-align:center;background:#26213dcd;color:#fff3df;font:12px/29px system-ui}#demo a{color:#ffdaa1;padding:6px 12px}body.cinema #demo{display:none}</style><div id="demo">本機範例 · ${name}　未連雲端<a href="${partner}">切換成${a?'小滿':'小嶼'} ⇄</a></div><canvas id="view"`)
    .replace('const alertsCay=createNotices()',()=>';('+previewNotifications.toString()+')()\nconst alertsCay=createNotices()')
    .replace('<!-- local-partner -->','<button id="demoPartner">邀請範例搭檔一起按</button>')
    .replace('已存到共同小島','已存到本機範例')
    .replace('</script></html>',()=>";("+demoPartner.toString()+")()\n"+(pwa?'':";("+startDemoChat.toString()+")()")+"\n</script></html>")
  if(/supabase\.co|esm\.sh|sb_publishable_|type="password"/.test(html.replace('id="chatSecret" type="password"','')))throw Error('preview isolation failed')
  return html
}
async function start(port=0,seed=true,notices=false,paired=false,mail=false,garden=false,shells=false,updateDemo=false) {
  const db=await fixture(seed)
  if(shells){
   const wishes=['一起烤一盤餅乾','交換手寫的情書','在陽台看星星','一起去野餐','一起去看海','搭慢車去一座陌生的小鎮']
   for(const [i,title] of wishes.entries()){
    const key=id(900+i),call=(seat,op,params={})=>execute(db,{seat,op:'heart_wishes',p:{op,params:{id:key,...params}}})
    await call(i%2?'b':'a','add',{title})
    if(i===5)break
    await call(i%2?'a':'b','agree')
    if(i<4){
     const listed=await call('a','report',{mood:i===3?'草地上有陽光，身邊有你。':''})
     await call('b','confirm',{report:listed.items.find(w=>w.id===key).report})
    }
   }
  }
  if(garden)await db.exec(`
   reset role;
   create table heart_private.test_date(day date);
   insert into heart_private.test_date values('2027-02-14');
   create or replace function heart_private.garden_today() returns date language sql stable set search_path=''
    as $$ select day from heart_private.test_date $$;
   create function heart_private.demo_stamps() returns trigger language plpgsql as $$
   declare stamp timestamptz:=(heart_private.garden_today()+(clock_timestamp() at time zone 'Asia/Taipei')::time) at time zone 'Asia/Taipei';
   begin
    if tg_op='INSERT' then new.earned:=stamp; end if;
    if new.given is not null and (tg_op='INSERT' or old.given is null) then new.given:=stamp; end if;
    if new.used is not null and old.used is null then new.used:=stamp; end if;
    return new;
   end $$;
   create trigger demo_stamp before insert or update on heart_private.vouchers for each row execute function heart_private.demo_stamps();
   update heart_private.garden set dates=jsonb_build_object('birth1','02-15','birth2','02-18',
    'start',date '2027-02-16'-99,'wedding','2026-02-17');
   set role authenticated;
  `)
  if(mail||updateDemo){
    for(const [n,body,parent] of [[31,'今天散步時，海邊的風好溫柔。'],[32,'回家一起看夕陽吧。',id(4)]]){
      await execute(db,{seat:'b',op:'insert',p:{id:id(n),sender:'小滿',recipient:'小嶼',body,parent}})
    }
    if(updateDemo)await execute(db,{seat:'a',op:'bottle_open',p:{mid:id(3)}})
    else await execute(db,{seat:'a',op:'letter_open',p:{mid:id(31)}})
  }
  if(paired){
    for(let i=0;i<8;i++)await execute(db,{seat:'b',op:'heart_moment',p:{op:'send',gesture_key:'miss',token:id(100+i)}})
  }
  if(notices){
    // Only the explicitly requested interactive demo. These are fictional, actionable events.
    await execute(db,{seat:'b',op:'insert',p:{id:id(21),sender:'小滿',recipient:'小嶼',body:'今晚的月亮很好看，留一半月光給你。',bottle:true}})
    await execute(db,{seat:'b',op:'heart_island',p:{op:'gift',detail:'4',token:id(22),full_view:false}})
    await execute(db,{seat:'b',op:'heart_alert',p:{op:'miss',params:{id:id(23)}}})
    await db.exec("reset role; update heart_private.notices set due=now()-case kind when 'miss' then interval '3 minutes' when 'gift' then interval '9 minutes' else interval '25 minutes' end; set role authenticated")
    await db.exec("reset role; insert into heart_private.vouchers(kind,earned) values(2,now()),(4,now()),(6,now());set role authenticated")
  }
  const streams=new Set()
  let revision='',available=true,allowed=true,firstWorker=updateDemo
  const files=new Set(['home.css','chat.js','chat.css','moments.js','moments.css','notices.js','notices.css','pwa.js','pwa.css','sw.js','manifest.webmanifest','together.js','together.css','icons/heart-180.png','icons/heart-192.png','icons/heart-512.png'])
  files.add('icons/otters.webp')
  files.add('icons/geese.webp')
  for(const file of ['garden.js','garden.css','shells.js','shells.css','voice.css','voice.js','voice-relay.js','voice-audio.js','icons/companion.webp'])files.add(file)
  for(const animal of ['otter','goose','cat'])files.add('icons/'+animal+'-duo.webp')
  const types={js:'text/javascript',css:'text/css',png:'image/png',webp:'image/webp',webmanifest:'application/manifest+json'}
  const server=createServer(async (req,res)=>{
    if(!available){req.socket.destroy();return}
    const base='127.0.0.1:'+server.address().port
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; form-action 'none'; frame-src 'self'; frame-ancestors 'self'")
    try{
      if(req.headers.host!==base)throw Error()
      const file=req.url.replace(/^\/(heart-cay\/)?/,'')
      if(garden&&req.url==='/day'&&(req.method==='GET'||req.method==='POST'&&req.headers.origin==='http://'+base)){
        const day=await db.transaction(async tx=>{
          await tx.exec('set local role postgres')
          if(req.method==='POST')await tx.exec('update heart_private.test_date set day=day+1')
          return (await tx.query('select day::text from heart_private.test_date')).rows[0].day
        })
        res.end(day)
        if(req.method==='POST')for(const client of streams)client.write('data: refresh\n\n')
        return
      }
      if(req.method==='GET'&&req.url==='/pair'){
        res.setHeader('Content-Type','text/html;charset=utf-8')
        return res.end(read('tests/pair.html'))
      }
      if(req.method==='GET'&&req.url==='/tick'){
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
        streams.add(res);res.write(': ready\n\n')
        res.on('close',()=>streams.delete(res))
        return
      }
      if(req.method==='HEAD'&&file==='manifest.webmanifest')return res.writeHead(200).end()
      if(req.method==='GET'&&files.has(file)){
        res.setHeader('Content-Type',types[file.split('.').pop()])
        // Show a genuine waiting service worker on this loopback origin only.
        if(file==='sw.js'&&firstWorker){
          firstWorker=false
          return res.end(read(file).replace(/const VERSION='[^']+'/, "const VERSION='local-previous'"))
        }
        if(file==='sw.js'&&revision)return res.end(read(file).replace(/const VERSION='[^']+'/, "const VERSION='"+revision+"'"))
        return res.end(readFileSync(join(__dirname,'..',file)))
      }
      if(req.method==='GET'&&['/','/a','/b','/heart-cay/','/heart-cay/index.html','/heart-cay/?seat=b'].includes(req.url)){
        res.setHeader('Content-Type','text/html;charset=utf-8')
        const html=page(req.url)
        return res.end(updateDemo?html.replace('</script></html>',
          ";if('serviceWorker' in navigator)navigator.serviceWorker.ready.then(r=>r.update()).catch(()=>{})</script></html>"):html)
      }
      if(req.method==='POST'&&req.url==='/data'&&req.headers.origin==='http://'+base&&req.headers['content-type']==='application/json'){
        let body=''
        req.setEncoding('utf8')
        for await(const chunk of req){body+=chunk;if(body.length>205000)throw Error()}
        res.setHeader('Content-Type','application/json')
        const request=JSON.parse(body)
        if(request.op==='heart_access'&&!allowed)return res.end('false')
        const data=await execute(db,request)
        res.end(JSON.stringify(data))
        if(request.op==='heart_island'&&['dates','birthday','craft','unwrap'].includes(request.p.op)&&data.done)
          for(const client of streams)client.write('data: refresh\n\n')
        if(['heart_moment','heart_wishes'].includes(request.op)&&data.changed)for(const client of streams)client.write('data: refresh\n\n')
        if(request.op==='heart_chat'&&data.changed)for(const client of streams)client.write('event: chat\ndata: refresh\n\n')
        if(request.op==='heart_voice'&&data.changed)for(const client of streams)client.write('event: voice\ndata: refresh\n\n')
        return
      }
      res.writeHead(404).end()
    }catch(error){if(process.env.ISLAND_DEBUG)console.warn(error.message);res.writeHead(400).end('Local preview unavailable')}
  })
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
  return {
    url:'http://127.0.0.1:'+server.address().port,
    setRevision(value){revision=value},
    setAvailable(value){available=value},
    setAccess(value){allowed=value},
    close:async()=>{for(const client of streams)client.end();server.close();await db.close()}
  }
}
module.exports={start,fixture,execute}
if(require.main===module){
 const notices=process.argv.includes('--notices'),paired=process.argv.includes('--pair')
 const mail=process.argv.includes('--mail')
 const garden=process.argv.includes('--garden'),shells=process.argv.includes('--shells')
 const update=process.argv.includes('--mail-update')
 start(Number(process.argv[2]||8082),!update,notices,paired,mail,garden,shells,update).then(({url})=>console.log(url+(update?'/heart-cay/#preview':shells?'/pair#shells':garden?'/pair#garden':mail?'/a':paired?'/pair':'/heart-cay/'+(notices?'#preview':'#app'))))
}
