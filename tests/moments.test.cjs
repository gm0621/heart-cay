const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {fixture,execute}=require('./preview.cjs')
const device=name=>({endpoint:'https://web.push.apple.com/'+name,keys:{auth:'a'.repeat(22),p256dh:'p'.repeat(87)}})

async function setup(t){
 const db=await fixture()
 t.after(()=>db.close())
 const query=async(role,sql)=>{
  await db.exec('reset role;set role '+role)
  try{return (await db.query(sql)).rows}finally{await db.exec('reset role; set role authenticated')}
 }
 const admin=sql=>query('postgres',sql)
 const seat=seat=>{
  const rpc=(op,p)=>execute(db,{seat,op,p})
  const act=(op,gesture_key,token)=>rpc('heart_moment',{op,gesture_key,token})
  return {
   send:(key,id=randomUUID())=>act('send',key,id),
   answer:id=>act('answer',null,id),
   played:id=>act('played',null,id),
   list:()=>act('list'),
   feed:(op='list',params={})=>rpc('heart_alert',{op,params}),
   read:cut=>rpc('heart_alert_seen_all',{through_at:cut}),
   island:(op='visit')=>rpc('heart_island',{op,token:randomUUID(),full_view:true,detail:''})
  }
 }
 const a=seat('a'),b=seat('b')
 const opt=async(s,name)=>{
  await s.feed('subscribe',device(name))
  await s.feed('set',{key:'quiet',value:false})
 }
 await opt(a,'a');await opt(b,'b')
 // Keep the round notice separate from the per-invitation delivery assertions.
 await admin("update heart_private.garden set sugar=50")
 await admin("update heart_private.island set steps=45")
 const jobs=()=>admin('select n.kind from heart_private.push_jobs j join heart_private.notices n on n.id=j.notice order by n.due')
 const claim=async()=> (await query('service_role','select public.heart_push_claim() as q'))[0].q
 return {a,b,db,admin,query,claim,jobs}
}

test('quiet day cards, independent directions, late replies and at most one daily credit per task',async t=>{
 const {a,b,admin,jobs}=await setup(t)
 const before=await a.island()
 assert.equal(before.hearts,4)
 const id=randomUUID()
 const first=await a.send('miss',id)
 await a.send('miss',id)
 for(let i=1;i<8;i++)await a.send('miss')
 const card=await b.list()
 assert.equal(card.items.length,1)
 assert.equal(card.items[0].times,8)
 assert.equal(card.items[0].mine,false)
 assert.equal((await b.feed()).items.length,1)
 assert.deepEqual(await jobs(),[])
 const reverse=await b.send('miss')
 assert.notEqual(reverse.event,first.event)
 await b.read((await b.feed()).items[0].at)
 assert.equal((await b.list()).items.filter(x=>!x.mine&&!x.answered).length,1)
 await assert.rejects(a.answer(first.event),{code:'42501'})
 await assert.rejects(b.played(first.event),{code:'42501'})
 const replies=await Promise.all([b.answer(first.event),b.answer(first.event)])
 assert.equal(replies.filter(x=>x.changed).length,1)
 assert.deepEqual(await jobs(),[{kind:'answer'}])
 assert.equal((await a.send('miss')).times,9)
 assert.equal((await b.answer(first.event)).status,'repeat')
 const after=await a.island()
 assert.equal(after.hearts,4)
 assert.equal(after.points,65)
 assert.deepEqual(after.tickets,before.tickets)
 assert.deepEqual(after.memories,before.memories)
 assert.deepEqual((await b.island()).memories,before.memories)
 const full=await b.island('touch')
 assert.deepEqual([full.hearts,full.points,full.rounds,full.tickets.length],[4,65,4,4])
 await admin("update heart_private.moments set day_key=day_key-1")
 assert.equal((await a.send('miss')).times,1)
 await a.answer(reverse.event)
 assert.equal((await b.island()).hearts,4)
})

test('persistent pending cards, one action per reply, member checks and unchanged mail',async t=>{
 const {a,b,db,admin,jobs,query}=await setup(t)
 const protectedState=()=>admin(`select
  (select jsonb_agg(x order by x.id) from public.heart_letters x) letters,
  (select jsonb_agg(x order by x.slot) from heart_private.partners x) members,
  (select jsonb_agg(x order by x.id) from heart_private.push_devices x) devices,
  (select jsonb_agg(x order by x.owner_id) from heart_private.notice_prefs x) prefs`)
 const before=await protectedState()
 await assert.rejects(a.send('other'))
 await assert.rejects(b.answer(randomUUID()),{code:'42501'})
 for(const table of ['moments','moment_requests']){
  await assert.rejects(db.query('select * from heart_private.'+table),{code:'42501'})
 }
 await assert.rejects(db.query('select heart_private.heart_island()'),{code:'42501'})
 await assert.rejects(query('anon','select public.heart_moment()'),{code:'42501'})
 await db.exec("set test.viewer='00000000-0000-4000-8000-000000000099'")
 await assert.rejects(db.query('select public.heart_moment()'),{code:'42501'})
 assert.equal((await db.query('select * from public.heart_moment_tick')).rows.length,0)
 const originalMemories=(await a.island()).memories
 const keys=['hug','kiss','pat','lean','walk']
 const retry=randomUUID()
 const ids=[]
 for(const key of keys){
  const x=await a.send(key,key==='hug'?retry:randomUUID())
  ids.push(x.event)
  assert.equal((await a.send(key)).status,'merged')
 }
 assert.equal((await jobs()).length,5)
 await admin("delete from heart_private.notices where kind='invite'")
 assert.equal((await b.feed()).items.length,0)
 assert.equal((await b.list()).items.length,5)
 for(const id of ids){
  await assert.rejects(a.answer(id),{code:'42501'})
  await b.answer(id);await b.answer(id)
  await b.played(id)
 }
 assert.equal((await a.send('hug',retry)).status,'repeat')
 assert.equal((await a.island()).hearts,4)
 await a.read((await a.feed()).items[0].at)
 assert.equal((await a.list()).items.length,5)
 assert.equal((await b.list()).items.length,0)
 for(const id of ids){await a.played(id);await a.played(id)}
 assert.equal((await a.list()).items.length,0)
 const final=await b.island()
 assert.equal(final.hearts,4)
 assert.deepEqual(final.memories,originalMemories)
 assert.deepEqual((await a.island()).memories,originalMemories)
 assert.deepEqual(await protectedState(),before)
})

test('personal push preferences, private templates and no stale delivery after a reply',async t=>{
 const {a,b,claim,jobs}=await setup(t)
 await b.feed('set',{key:'invite',value:false})
 await a.send('lean')
 assert.equal((await b.list()).items.length,1)
 assert.deepEqual(await jobs(),[])
 await b.feed('set',{key:'invite',value:true})
 await a.send('kiss')
 const claimed=await claim()
 assert.equal(claimed.length,1)
 assert.equal(claimed[0].kind,'private')
 assert.doesNotMatch(JSON.stringify(claimed),/kiss|親親|example.invalid/)
 const x=await a.send('walk')
 await b.answer(x.event)
 const result=await claim()
 assert.equal(result.length,1)
 assert.equal(result[0].endpoint,device('a').endpoint)
 await a.feed('set',{key:'answer',value:false})
 const y=await a.send('hug')
 await b.answer(y.event)
 assert.equal((await claim()).length,0)
 assert.equal((await a.island()).hearts,4)
})

test('upgrade preserves past rounds plus heartbeats, saved memories, old invitations and push settings',async t=>{
 const snapshot=async db=>{
  const tables=['public.heart_letters','heart_private.partners','heart_private.vouchers','heart_private.keepsakes',
   'heart_private.push_devices','heart_private.notice_prefs','heart_private.notices','heart_private.push_jobs']
  const rows={}
  for(const table of tables){
   const fields=table==='heart_private.vouchers'?'ticket,kind,earned,giver,given,used':'*'
   rows[table]=(await db.query('select '+fields+' from '+table+' x order by to_jsonb(x)')).rows
  }
  return rows
 }
 const alert=(db,seat,op,params)=>execute(db,{seat,op:'heart_alert',p:{op,params}})
 let previous
 const db=await fixture(true,async old=>{
  await old.exec("update heart_private.island set beats=3;insert into heart_private.keepsakes(kind,happened) values('beat',now())")
  await alert(old,'b','subscribe',device('existing'))
  await alert(old,'a','miss',{id:randomUUID()})
  await alert(old,'b','set',{key:'miss',value:false})
  previous=await snapshot(old)
  assert.equal(previous['heart_private.push_jobs'].length,1)
 })
 t.after(()=>db.close())
 await db.exec('reset role')
 assert.deepEqual(await snapshot(db),previous)
 await db.exec('set role authenticated')
 const visit=()=>execute(db,{seat:'b',op:'heart_island',p:{op:'visit',full_view:true}})
 const state=await visit()
 assert.deepEqual([state.points,state.rounds,state.beats,state.hearts],[90,4,3,7])
 assert.equal(state.tickets.length,4)
 assert.ok(state.memories.some(x=>x.kind==='beat'))
 const legacy=(await alert(db,'b','list',{})).items.find(x=>x.kind==='miss')
 assert.ok(legacy)
 await execute(db,{seat:'a',op:'heart_moment',p:{op:'send',gesture_key:'hug',token:randomUUID()}})
 await db.exec('reset role')
 assert.deepEqual((await snapshot(db))['heart_private.push_jobs'],previous['heart_private.push_jobs'])
 await db.exec('set role authenticated')
 assert.equal((await visit()).hearts,7)
})
