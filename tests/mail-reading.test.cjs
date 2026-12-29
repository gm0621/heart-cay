const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {fixture,execute}=require('./preview.cjs')

test('only the recipient opening a letter changes its read state, across devices',async t=>{
 const db=await fixture()
 t.after(()=>db.close())
 const account=seat=>{
  const rpc=(op,p)=>execute(db,{seat,op,p})
  return {
   list:()=>rpc('mail_state'),
   open:mid=>rpc('letter_open',{mid}),
   send:async (id,parent=null)=>rpc('insert',{id,parent,body:'一封範例信',sender:'我',recipient:'你'}),
   inbox:()=>rpc('inbox',{lo:0}),
   alerts:()=>rpc('heart_alert',{op:'list',params:{}}),
   mark:through_at=>rpc('heart_alert_seen_all',{through_at})
  }
 }
 const a=account('a'),b=account('b'),second=account('b')
 const before=await a.list()
 assert.equal(before.legacy_mail.length,1)
 assert.deepEqual(before.unread_mail,[])
 assert.equal(before.unread.length,1)
 assert.equal(await a.open(before.unread[0]),false)
 assert.equal(await a.open(before.sealed[0].id),false)
 const mail=randomUUID(),reply=randomUUID()
 await a.send(mail);await a.send(reply,mail)
 assert.deepEqual((await a.list()).unread_mail,[])
 assert.equal(await a.open(mail),false)
 assert.equal(await b.open(randomUUID()),false)
 const rows=await b.inbox()
 const newMail=await b.list()
 assert.deepEqual(new Set(newMail.unread_mail),new Set([mail,reply]))
 const alerts=await b.alerts()
 await b.mark(alerts.items[0].at)
 const afterMark=await b.list()
 assert.deepEqual(new Set(afterMark.unread_mail),new Set(newMail.unread_mail))
 assert.deepEqual(afterMark.unread,newMail.unread)
 assert.equal(await b.open(mail),true)
 assert.deepEqual((await second.list()).unread_mail,[reply])
 assert.equal(await second.open(mail),true)
 assert.equal(await b.open(reply),true)
 assert.deepEqual((await b.list()).unread_mail,[])
 assert.deepEqual(await a.list(),before)
 assert.equal(await a.open(before.legacy_mail[0]),true)
 assert.deepEqual((await a.list()).legacy_mail,[])
 assert.deepEqual((await a.list()).unread,before.unread)
 assert.deepEqual(await b.inbox(),rows)
 assert.ok((await b.alerts()).items.every(x=>x.seen))
 await assert.rejects(db.query('select * from heart_private.mail_receipts'),{code:'42501'})
 await db.exec("set test.viewer='00000000-0000-4000-8000-000000000099'")
 assert.equal((await db.query('select public.mail_state() as s')).rows[0].s,null)
 assert.equal((await db.query('select public.letter_open($1) as s',[mail])).rows[0].s,false)
 await db.exec('reset role;set role anon')
 await assert.rejects(db.query('select public.mail_state()'),{code:'42501'})
 await assert.rejects(db.query('select public.letter_open($1)',[mail]),{code:'42501'})
})
