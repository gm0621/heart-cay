const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {fixture,execute}=require('./preview.cjs')
async function setup(t){
 const db=await fixture()
 t.after(()=>db.close())
 const seat=s=>(op='list',params={})=>execute(db,{seat:s,op:'heart_wishes',p:{op,params}})
 async function inspect(sql){
  await db.exec('reset role')
  try{return (await db.query(sql)).rows}finally{await db.exec('set role authenticated')}
 }
 const snapshot=()=>inspect("select "+['heart_letters','mail_receipts','bottle_hides','partners','island','garden','vouchers','keepsakes','notices','push_jobs','push_devices'].map(name=>
  '(select jsonb_agg(t) from '+(name==='heart_letters'?'public':'heart_private')+'.'+name+' t) as '+name).join(','))
 return {a:seat('a'),b:seat('b'),db,inspect,snapshot}
}
test('agreement, distinct confirmation, stale devices, privacy and preservation',async t=>{
 const {a,b,db,inspect,snapshot}=await setup(t),initial=await snapshot()
 const id=randomUUID(),title='明天看海'
 assert.equal((await a('add',{id,title})).changed,true)
 assert.equal((await a('add',{id,title})).changed,false)
 assert.equal((await b('add',{id:randomUUID(),title})).changed,false)
 assert.equal((await a('agree',{id})).changed,false)
 assert.equal((await b('report',{id})).changed,false)
 assert.equal((await b('agree',{id})).changed,true)
 assert.equal((await a('withdraw',{id})).changed,false)
 await assert.rejects(b('report',{id,photo:'data:text/plain;base64,BB'}))
 const old=(await b('report',{id,mood:'海風'})).items[0]
 assert.ok(old.reported&&!old.at)
 assert.equal((await b('confirm',old)).changed,false)
 assert.equal((await a('undo',old)).changed,true)
 const current=(await b('report',{id,mood:'暖暖的'})).items[0]
 assert.equal((await a('confirm',old)).changed,false)
 const race=await Promise.all([a('confirm',current),a('confirm',current)])
 assert.equal(race.filter(x=>x.changed).length,1)
 assert.equal((await a('undo',current)).changed,false)
 assert.equal((await b()).items[0].number,1)
 assert.equal((await a()).items[0].mood,'暖暖的')
 assert.deepEqual(await snapshot(),initial)
 const other=randomUUID()
 await b('add',{id:other,title:'夜遊'})
 assert.ok(!(await a('withdraw',{id:other})).changed)
 assert.ok((await b('withdraw',{id:other})).changed)
 assert.equal((await a('add',{id:other,title:'夜遊'})).changed,false)
 assert.equal((await b()).items.length,1)
 for(const name of ['wishes','shell_packs'])await assert.rejects(db.query('select * from heart_private.'+name),{code:'42501'})
 await db.exec("set test.viewer='"+randomUUID()+"'")
 await assert.rejects(db.query('select public.heart_wishes()'),{code:'42501'})
 await assert.rejects(db.query("select public.heart_wishes('photo',jsonb_build_object('id',$1::text))",[id]),{code:'42501'})
 await db.exec('reset role; set role anon')
 await assert.rejects(db.query('select public.heart_wishes()'),{code:'42501'})
 await inspect("update auth.users set id=gen_random_uuid() where email='b@example.invalid'")
 assert.equal((await a()).items.length,0)
})
test('5/10/20/50/100 unlock once, shared contents, no auto-push, max 100 and only a future voucher upgraded',async t=>{
 const {a,b,inspect,snapshot}=await setup(t),initial=await snapshot(),goals=[5,10,20,50,100]
 for(let i=1;i<=100;i++){
  const id=randomUUID()
  await a('add',{id,title:'一起去第 '+i+' 個地方'})
  await b('agree',{id})
  const pending=(await a('report',{id})).items.find(x=>x.id===id)
  const {packs,items}=await b('confirm',pending)
  assert.equal(items[0].number,i)
  assert.deepEqual(packs.map(p=>p.goal),goals.filter(g=>g<=i))
  if(goals.includes(i)){
   assert.equal(packs.at(-1).variant,null)
   const results=await Promise.all([a('open',{goal:i}),b('open',{goal:i})])
   assert.equal(results.filter(x=>x.changed).length,1)
   assert.ok(Number.isInteger(results[0].packs.at(-1).variant))
   assert.deepEqual(results[0].packs,results[1].packs)
  }else assert.equal((await b('open',{goal:100})).changed,false)
 }
 assert.deepEqual(await snapshot(),initial)
 assert.equal((await a('add',{id:randomUUID(),title:'第 101 件'})).changed,false)
 const draw=async()=>{await inspect('select heart_private.harvest()');return (await inspect('select tier from heart_private.vouchers order by ticket desc limit 1'))[0].tier}
 await inspect('update heart_private.garden set streak=9')
 assert.equal(await draw(),'rare')
 assert.equal((await b()).packs[2].redeemed,null)
 for(let i=0;i<15;i++){
  assert.equal(await draw(),'rare')
  if((await b()).packs[2].redeemed)break
 }
 const at=(await b()).packs[2].redeemed
 assert.ok(at)
 await a('open',{goal:20});await draw()
 assert.equal((await a()).packs[2].redeemed,at)
})
