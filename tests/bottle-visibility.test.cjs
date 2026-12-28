// Run with node --test tests/bottle-visibility.test.cjs and @electric-sql/pglite
// available to Node. This fixture creates only a disposable, in-memory database.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { PGlite } = require('@electric-sql/pglite')

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const [alice, bob, other, first, capsule, normal, reply] = [1, 2, 3, 4, 5, 6, 7].map(id)

test('only the viewer hides a bottle, only its author can recall it', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const migrate = name => db.exec(readFileSync(join(__dirname, '../supabase/migrations', name + '.sql'), 'utf8'))
  const viewer = uid => db.query("select set_config('test.viewer', $1, false)", [uid])
  const value = async (sql, ...args) => (await db.query('select ' + sql + ' as result', args)).rows[0].result
  const state = () => value('public.bottle_state()')
  const manage = (letter, action) => value('public.bottle_manage($1,$2)', letter, action)
  const open = letter => value('public.bottle_open($1)', letter)
  const letters = async () => (await db.query('select id, parent, body from public.heart_letters order by id')).rows

  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz default now(), deleted_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.viewer')::uuid $$;
    grant usage on schema auth to authenticated;
    insert into auth.users(id,email) values
      ('${alice}','a@example.invalid'), ('${bob}','b@example.invalid'), ('${other}','c@example.invalid');
  `)
  await migrate('202612270001_heart_letters')
  await migrate('202612270002_bottles')
  // Existing letters and their relationships must survive the migration.
  await db.exec(`
    insert into heart_private.partners values (1,'a@example.invalid'),(2,'b@example.invalid');
    insert into public.heart_letters(id,author,sender,recipient,body,bottle,opens_at,parent) values
      ('${first}','${alice}','A','B','first',true,null,null),
      ('${capsule}','${alice}','A','B','sealed',true,now()+interval '1 day',null),
      ('${normal}','${alice}','A','B','plain',false,null,null),
      ('${reply}','${bob}','B','A','reply',true,null,'${first}');
  `)
  const originals = await letters()
  await migrate('202612280001_bottle_visibility')
  await db.exec('set role authenticated')
  await viewer(bob)
  assert.equal((await letters()).length, 3)
  assert.deepEqual((await state()).unread, [first])
  assert.equal(await manage(first, 'recall'), false)
  assert.equal(await manage(first, 'hide'), true)
  assert.equal(await manage(first, 'hide'), true)
  assert.deepEqual((await state()).unread, [])
  assert.equal(await open(first), false)
  assert.equal((await letters()).length, 2)

  await viewer(alice)
  assert.deepEqual((await state()).hidden, [])
  assert.equal((await letters()).length, 3)
  await manage(first, 'restore')
  await viewer(bob)
  assert.equal((await state()).hidden.length, 1)
  assert.equal(await manage(first, 'restore'), true)
  assert.deepEqual((await state()).unread, [first])
  assert.equal(await open(first), true)
  await manage(first, 'hide')
  await manage(first, 'restore')
  assert.deepEqual((await state()).unread, [])

  await manage(capsule, 'hide')
  assert.deepEqual((await state()).sealed, [])
  assert.equal((await state()).hidden[0].created, null)
  assert.equal((await state()).hidden[0].body, undefined)
  await manage(capsule, 'restore')
  assert.equal((await state()).sealed.length, 1)
  assert.equal(await open(capsule), false)
  assert.equal(await manage(capsule, 'recall'), false)
  await manage(first, 'hide')
  // Upgrade a populated inbox, including viewer-specific state, in place.
  await db.query("insert into public.heart_letters(id,sender,recipient,body,bottle) values($1,'B','A','old bottle',true)",[id(8)])
  assert.equal(await manage(id(8),'recall'),true)
  const snapshot = async () => {
    const result = []
    for (const viewerId of [alice,bob,other]) {
      await viewer(viewerId)
      result.push([await value('public.heart_access()'),await state(),await letters()])
    }
    return result
  }
  const before = await snapshot()
  await db.exec('reset role')
  await migrate('202612280002_shared_island')
  await db.exec('set role authenticated')
  assert.deepEqual(await snapshot(),before)
  await viewer(alice)
  assert.equal(await manage(normal, 'recall'), false)
  assert.equal(await manage(first, 'recall'), true)
  assert.equal(await manage(capsule, 'recall'), true)
  for (const uid of [alice, bob]) {
    await viewer(uid)
    assert.equal(await manage(first, 'restore'), false)
    assert.deepEqual((await state()).hidden, [])
    assert.deepEqual((await state()).sealed, [])
    assert.deepEqual(await letters(), originals.slice(2))
  }
  await viewer(other)
  assert.equal(await value('public.heart_access()'), false)
  assert.deepEqual(await letters(), [])
  assert.equal(await state(), null)
  assert.equal(await manage(reply, 'hide'), false)
  await db.exec('reset role')
  const stored=await letters()
  assert.deepEqual(stored.slice(0,4), originals)
  assert.equal(stored[4].body,'old bottle')
})
