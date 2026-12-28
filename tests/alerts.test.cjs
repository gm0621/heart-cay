const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {fixture,execute}=require('./preview.cjs')
const owner=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const device=name=>({endpoint:'https://web.push.apple.com/'+name,keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}})
async function arrange(t){
 const db=await fixture()
 t.after(()=>db.close())
 const call=seat=>(op='list',params={})=>execute(db,{seat,op:'heart_alert',p:{op,params}})
 const as=async(role,sql,args=[])=>{
  await db.exec('reset role; set role '+role)
  try{return (await db.query(sql,args)).rows}finally{await db.exec('reset role; set role authenticated')}
 }
 const admin=(...args)=>as('postgres',...args)
 const claim=async()=> (await as('service_role','select public.heart_push_claim() as batch'))[0].batch
 const done=(lease,status)=>as('service_role','select public.heart_push_complete($1,$2)',[lease,status])
 const send=async(fields={})=>{
  const row={id:randomUUID(),bottle:true,body:'fixture text',sender:'B',recipient:'A',...fields}
  await execute(db,{seat:'b',op:'insert',p:row})
  return row.id
 }
 const act=(op,detail='',token=randomUUID())=>execute(db,{seat:'b',op:'heart_island',p:{op,detail,token,full_view:true}})
 const a=call('a'),b=call('b')
 await a('subscribe',device('first'))
 await a('set',{key:'quiet',value:false})
 return {db,a,b,admin,send,act,claim,done}
}
test('device ownership, partner-only actions, one reply, unsubscribe, leases and retry',async t=>{
 const {a,b,db,admin,claim,done}=await arrange(t)
 assert.equal((await a()).items.length,0)
 await assert.rejects(b('subscribe',device('first')),{code:'42501'})
 await assert.rejects(b('test',device('first')),{code:'42501'})
 await assert.rejects(a('subscribe',{...device('bad'),endpoint:'https://example.invalid/none'}))
 await assert.rejects(db.query('select * from heart_private.push_devices'),{code:'42501'})
 await assert.rejects(db.query('select public.heart_push_claim()'),{code:'42501'})
 await db.exec("set test.viewer='"+owner(9)+"'")
 await assert.rejects(db.query("select public.heart_alert('miss')"),{code:'42501'})
 const id=randomUUID()
 await b('miss',{id})
 assert.equal((await b('miss',{id})).status,'sent')
 assert.equal((await b('miss',{id:randomUUID()})).status,'wait')
 assert.equal((await b()).items.length,0)
 const item=(await a()).items[0]
 assert.equal(item.kind,'miss')
 await assert.rejects(b('hug',{id:item.id}),{code:'42501'})
 const [one]=await claim()
 assert.equal(one.kind,'private')
 assert.deepEqual(await claim(),[])
 await done(one.lease,'retry')
 assert.deepEqual(await claim(),[])
 await admin("update heart_private.push_jobs set ready=now()")
 const [retry]=await claim()
 assert.equal(retry.id,one.id)
 await done(one.lease,'ok')
 await done(retry.lease,'ok')
 assert.equal((await a('hug',{id:item.id})).items[0].replied,true)
 await a('hug',{id:item.id})
 assert.deepEqual((await b()).items.map(i=>i.kind),['hug'])
 await a('test',device('first'))
 assert.equal((await claim())[0].kind,'test')
 await a('off',device('first'))
 assert.equal((await a('list',device('first'))).enabled,false)
 assert.equal((await admin('select count(*)::int as n from heart_private.push_jobs'))[0].n,0)
})
test('one delivery per device, no letter text, deadlines, revoked access, hide and recall',async t=>{
 const {a,b,db,admin,send,claim,done}=await arrange(t)
 await a('subscribe',device('second'));await a('set',{key:'private',value:false})
 const id=await send()
 const state=await a()
 assert.equal(state.items[0].ref,id)
 assert.equal(state.items[0].kind,'bottle')
 assert.doesNotMatch(JSON.stringify(state),/fixture text|endpoint|keys/)
 assert.equal((await b()).items.length,0)
 const batch=await claim()
 assert.equal(batch.length,2)
 assert.ok(batch.every(job=>job.kind==='bottle'&&job.id===state.items[0].id))
 await done(batch[0].lease,'gone');await done(batch[1].lease,'ok')
 assert.equal((await admin('select count(*)::int as n from heart_private.push_devices'))[0].n,1)
 const hide=await send(),recall=await send()
 await execute(db,{seat:'a',op:'bottle_manage',p:{mid:hide,action:'hide'}})
 await execute(db,{seat:'b',op:'bottle_manage',p:{mid:recall,action:'recall'}})
 assert.equal((await a()).items.length,1)
 const future=await send({opens_at:'2099-01-01T00:00:00Z'})
 assert.deepEqual(await claim(),[])
 assert.ok(!(await a()).items.find(row=>row.ref===future))
 await admin("update public.heart_letters set opens_at=now() where id=$1",[future])
 await admin("update heart_private.notices set due=now() where kind='capsule'")
 await admin("update heart_private.push_jobs set ready=now()")
 assert.equal((await claim())[0].kind,'capsule')
 await send({parent:id,bottle:false})
 assert.equal((await a()).items[0].kind,'reply')
 await admin("update auth.users set deleted_at=now() where id=$1",[owner(1)])
 assert.deepEqual(await claim(),[])
 await assert.rejects(a(),{code:'42501'})
})
test('round completion, gift, beats, quiet hours and preferences without altering rewards',async t=>{
 const {a,b,act,claim,admin}=await arrange(t)
 await a('set',{key:'private',value:false})
 await act('init','0')
 const token=randomUUID()
 await act('touch','',token);await act('touch','',token)
 await act('gift','4');await act('gift','4')
 assert.deepEqual((await a()).items.map(n=>n.kind).sort(),['full','gift'])
 assert.deepEqual((await b()).items.map(n=>n.kind),['full'])
 assert.deepEqual((await claim()).map(n=>n.kind).sort(),['full','gift'])
 await a('set',{key:'miss',value:false})
 await b('miss',{id:randomUUID()})
 assert.deepEqual(await claim(),[])
 await a('set',{key:'quiet',value:true})
 await b('beat',{id:randomUUID()})
 const [{night}]=await admin("select ((now() at time zone 'Asia/Taipei')::time not between time '08:00' and time '22:59:59.999999') night")
 assert.equal((await claim()).length,night?0:1)
 const island=await act('visit')
 assert.equal(island.rounds,5);assert.equal(island.points,0);assert.equal(island.tickets.length,5)
})

test('local schedule harness signals on commit and preserves mail if dispatch is unavailable',async t=>{
 const {db,admin,send,a}=await arrange(t)
 await db.exec('reset role')
 await db.exec(`
  create schema vault; create schema net; create schema cron; create schema if not exists extensions;
  create function extensions.hmac(text,text,text) returns bytea language sql as $$ select decode(repeat('ab',32),'hex') $$;
  create table vault.decrypted_secrets(name text, decrypted_secret text);
  insert into vault.decrypted_secrets values
   ('heart_function_url','https://example.supabase.co/functions/v1/heart-push'),
   ('heart_dispatch_token',repeat('t',40)),('heart_vapid_public','example-only');
  create table net.calls(num boolean);
  create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int)
  returns int language plpgsql as $$
   begin
    if body='{}'::jsonb and headers->>'x-heart-signature'=repeat('ab',32)
     and headers->>'x-heart-wake' is not null and headers::text not like '%'||repeat('t',40)||'%' then insert into net.calls values(true);end if;
    return 1;
   end $$;
  create table cron.jobs(name text, interval_expr text, command text);
  create function cron.schedule(text,text,text) returns int language sql as $$
   insert into cron.jobs values ($1,$2,$3);select 1
  $$;
 `)
 await db.exec(require('node:fs').readFileSync(require('node:path').join(__dirname,'../supabase/setup/enable-push.sql'),'utf8'))
 await db.exec('set role authenticated')
 assert.equal((await a()).key,'example-only')
 assert.equal((await admin('select * from cron.jobs')).length,2)
 await send()
 assert.equal((await admin('select * from net.calls')).length,1)
 const [{id}]=await admin('select id from heart_private.push_wakes')
 await assert.rejects(db.query('select public.heart_push_take($1)',[id]),{code:'42501'})
 const take=async()=> (await admin('select public.heart_push_take($1) as result',[id]))[0].result
 assert.equal((await take()).length,1)
 assert.equal(await take(),null)
 await admin("insert into heart_private.push_wakes values($1,now()-interval '1 second')",[id])
 assert.equal(await take(),null)
 await admin('drop function net.http_post(text,jsonb,jsonb,int)')
 await send()
 assert.equal((await a()).items.length,2)
})
