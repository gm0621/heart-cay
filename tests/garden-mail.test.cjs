const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {fixture,execute}=require('./preview.cjs')

const call=(db,seat,op,p={})=>execute(db,{seat,op,p})
const routines=async db=>(await db.query(
 "select proname,prosrc,proacl::text as acl,pg_get_functiondef(oid) as ddl from pg_proc "+
 "where pronamespace='heart_private'::regnamespace and proname in ('add_sugar','harvest','plan_days','garden_command') order by proname"
)).rows
const unscoped=/update\s+heart_private\.garden\s+set\s+[^;]+;/gi
const unread=async db=>(await call(db,'a','mail_state')).unread
const reminder=async(db,mid)=>(await call(db,'a','heart_alert',{op:'list',params:{}})).items.find(r=>r.ref===mid)
const island=db=>call(db,'a','heart_island',{op:'visit',token:randomUUID(),detail:'',full_view:true})

for(const nearReward of [false,true])test('scoped garden writes keep bottle opens committed, once · '+(nearReward?'reward':'progress'),async t=>{
 let before,mid
 const db=await fixture(nearReward,null,null,async old=>{
  before=await routines(old)
  assert.equal(before.length,4)
  // PGlite lacks the hosted guard. Fail at the same statement, only if
  // reached, to exercise rollback of both the receipt and the bell update.
  for(const {ddl} of before){
   await old.exec(ddl.replace(unscoped,stmt=>/\bwhere\b/i.test(stmt)?stmt:
    "raise exception 'UPDATE requires a WHERE clause' using errcode='21000';"))
  }
  await old.exec('set role authenticated')
  mid=randomUUID()
  await call(old,'b','insert',{id:mid,sender:'B',recipient:'A',body:'測試',bottle:true})
  assert.equal((await reminder(old,mid)).seen,false)
  await assert.rejects(call(old,'a','bottle_open',{mid}),{code:'21000'})
  assert.ok((await unread(old)).includes(mid))
  assert.equal((await reminder(old,mid)).seen,false)
  await old.exec('reset role')
 })
 t.after(()=>db.close())
 await db.exec('reset role')
 const after=await routines(db)
 let changed=0
 for(const [i,{proname,prosrc,acl}] of before.entries()){
  const expected=prosrc.replace(unscoped,stmt=>{
   if(/\bwhere\b/i.test(stmt))return stmt
   changed++
   return stmt.slice(0,-1)+' where singleton;'
  })
  assert.equal(after[i].proname,proname)
  assert.equal(after[i].acl,acl)
  assert.equal(after[i].prosrc,expected)
 }
 assert.equal(changed,5)
 await db.exec('set role authenticated')
 const prior=await island(db),waiting=await unread(db)
 assert.ok(waiting.includes(mid))
 assert.equal((await reminder(db,mid)).seen,false)
 assert.equal(await call(db,'b','bottle_open',{mid}),false)
 assert.equal(await call(db,'a','bottle_open',{mid}),true)
 assert.equal((await reminder(db,mid)).seen,true)
 const result=await island(db)
 assert.equal(result.points,nearReward?0:10)
 assert.equal(result.hearts,prior.hearts+Number(nearReward))
 assert.equal(result.tickets.length,prior.tickets.length+Number(nearReward))
 assert.equal(result.tasks.bottle,10)
 assert.equal(await call(db,'a','bottle_open',{mid}),true)
 assert.deepEqual(await unread(db),waiting.filter(id=>id!==mid))
 const retry=await island(db)
 for(const key of ['points','hearts','tickets','tasks'])assert.deepEqual(retry[key],result[key])
})

test('all installed garden updates identify the shared row',async t=>{
 const db=await fixture()
 t.after(()=>db.close())
 await db.exec('reset role')
 const sources=(await db.query("select prosrc from pg_proc where pronamespace in ('heart_private'::regnamespace,'public'::regnamespace)")).rows
 const writes=sources.flatMap(r=>r.prosrc.match(unscoped)||[])
 assert.ok(writes.length>=5)
 for(const stmt of writes)assert.match(stmt,/\bwhere\s+singleton\b/i)
})
