import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { issue } from '../lib/auth.js'
import { createHandler } from '../lib/handler.js'
import { fileStore } from '../lib/store.js'

const boot = async t => {
  const store = fileStore(join(await mkdtemp(join(tmpdir(), 'seas-')), 'market.json'))
  const server = createServer(createHandler(store))
  await new Promise(done => server.listen(0, done))
  t.after(() => server.close())
  const call = (action, body, id) => {
    const headers = { 'content-type': 'application/json' }
    if (id) headers.authorization = `Bearer ${id}`
    return fetch(`http://localhost:${server.address().port}/api/${action}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers })
  }
  await call('state')
  const { secret } = (await store.load()).state
  return { call, as: id => issue(id, secret, Date.now()) }
}

test('signed out and forged sessions are refused', async t => {
  const { call } = await boot(t)
  assert.equal((await call('state')).status, 401)
  assert.equal((await call('state', null, `admin.${Date.now() + 1e6}.forged`)).status, 401)
  assert.equal((await call('login', { username: 'kah', password: 'wrong' })).status, 401)
})

test('players cannot use admin controls', async t => {
  const { call, as } = await boot(t)
  for (const [action, body] of [['price', { stock: 'kah', price: 1 }], ['market', { open: false }], ['money', { player: 'kah', amount: 100 }]]) {
    assert.equal((await call(action, body, as('kah'))).status, 403)
  }
})

test('holdings and trades are public but profits and the secret are not', async t => {
  const { call, as } = await boot(t)
  await call('trade', { side: 'buy', stock: 'bag', qty: 200, price: 1000 }, as('kah'))
  const text = await (await call('state', null, as('jaco'))).text()
  const kah = JSON.parse(text).players.find(player => player.id === 'kah')
  assert.equal(kah.pos.bag.q, 200)
  assert.equal(kah.log[0].side, 'buy')
  const [entry] = JSON.parse(text).trades
  assert.deepEqual(Object.keys(entry), ['t', 'who', 'side', 'stock', 'qty', 'price'])
  assert.equal(entry.who, 'kah')
  assert.ok(!text.includes('secret'))
})

test('the admin can add and remove money', async t => {
  const { call, as } = await boot(t)
  assert.equal((await call('money', { player: 'kah', amount: 500000 }, as('admin'))).status, 200)
  const state = await (await call('money', { player: 'kah', amount: -200000 }, as('admin'))).json()
  assert.equal(state.players.find(player => player.id === 'kah').cash, 1300000)
})

test('admin price changes start a walk that players cannot see ahead of time', async t => {
  const { call, as } = await boot(t)
  assert.equal((await call('price', { stock: 'kah', price: 2800 }, as('admin'))).status, 200)
  const text = await (await call('state', null, as('jaco'))).text()
  assert.ok(!text.includes('ramp') && !text.includes('seed'))
  const state = JSON.parse(text)
  assert.deepEqual(Object.keys(await (await call(`state?v=${state.v}`, null, as('jaco'))).json()), ['v', 'now'])
})

test('simultaneous trades all land', async t => {
  const { call, as } = await boot(t)
  const players = ['gold', 'kah', 'kyl', 'bag', 'tonk', 'tally']
  const results = await Promise.all(players.map(id => call('trade', { side: 'buy', stock: 'bag', qty: 100, price: 1000 }, as(id))))
  assert.deepEqual(results.map(res => res.status), players.map(() => 200))
  const state = await (await call('state', null, as('admin'))).json()
  for (const id of players) assert.equal(state.players.find(player => player.id === id).pos.bag.q, 100)
})

test('Bushgod has an account and his stock', async t => {
  const { call, as } = await boot(t)
  const state = await (await call('state', null, as('bushgod'))).json()
  assert.equal(state.book.cash, 1000000)
  assert.ok(state.stocks.some(stock => stock.id === 'bushgod'))
  assert.ok(state.players.some(player => player.id === 'bushgod'))
})

test('players can change their own picture', async t => {
  const { call, as } = await boot(t)
  const picture = 'data:image/jpeg;base64,' + 'A'.repeat(8000)
  assert.equal((await call('picture', { picture }, as('kah'))).status, 200)
  const text = await (await call('state', null, as('jaco'))).text()
  const { picture: v } = JSON.parse(text).players.find(player => player.id === 'kah')
  assert.ok(v && !text.includes('base64'))
  assert.deepEqual(await (await call('face?id=kah', null, as('jaco'))).json(), { v, data: picture })
  assert.equal((await call('face?id=kah')).status, 401)
  for (const bad of ['data:image/svg+xml;base64,AAAA', 'data:image/png;base64,"><b>', picture + 'A'.repeat(9000), 5]) {
    assert.equal((await call('picture', { picture: bad }, as('kah'))).status, 400)
  }
  await call('picture', { picture: null }, as('kah'))
  assert.equal((await call('face?id=kah', null, as('jaco'))).status, 404)
})

test('a renamed company shows for everyone', async t => {
  const { call, as } = await boot(t)
  assert.equal((await call('company', { name: 'Kahivi Holdings' }, as('kah'))).status, 200)
  const state = await (await call('state', null, as('jaco'))).json()
  assert.equal(state.stocks.find(stock => stock.id === 'kah').name, 'Kahivi Holdings')
  assert.equal((await call('company', { name: 'X' }, as('admin'))).status, 403)
})

test('chat, orders and markers go through the API', async t => {
  const { call, as } = await boot(t)
  assert.equal((await call('chat', { text: 'hi all' }, as('kah'))).status, 200)
  assert.equal((await call('chat', { text: 'market opens soon' }, as('admin'))).status, 200)
  assert.equal((await call('order', { side: 'buy', stock: 'bag', qty: 100, at: 1200 }, as('kah'))).status, 200)
  assert.equal((await call('order', { side: 'buy', stock: 'bag', qty: 100, at: 1200 }, as('admin'))).status, 403)
  await call('draw', { stock: 'bag', note: { kind: 'level', t1: 1, p1: 1200 } }, as('kah'))
  const kah = await (await call('state', null, as('kah'))).json()
  const jaco = await (await call('state', null, as('jaco'))).json()
  assert.deepEqual(jaco.chat.map(entry => entry.text), ['hi all', 'market opens soon'])
  assert.equal(kah.book.orders.length, 1)
  assert.equal(kah.notes.bag.length, 1)
  assert.deepEqual(jaco.notes, {})
  assert.deepEqual(jaco.book.orders, [])
  assert.equal(jaco.players.find(player => player.id === 'kah').orders.length, 1)
})

test('games return a result and the house shows its cash', async t => {
  const { call, as } = await boot(t)
  const res = await (await call('dice', { bet: 10000, target: 5000, over: true }, as('kah'))).json()
  assert.ok(Number.isInteger(res.result.roll))
  assert.equal(res.book.cash + res.house, 1000000 + 17000000000)
  assert.equal((await call('order', { side: 'buy', stock: 'bag', qty: 100, at: 1200 }, as('admin'))).status, 403)
  assert.equal((await call('casino', { open: false }, as('admin'))).status, 200)
  assert.equal((await call('limbo', { bet: 10000, target: 200 }, as('jaco'))).status, 400)
  await call('mines', { bet: 10000, mines: 5 }, as('jaco'))
  const text = await (await call('casino', { open: true }, as('admin'))).text()
  assert.ok(!text.includes('bombs'))
})

test('the admin gets a 100k wallet out of the house and can gamble', async t => {
  const { call, as } = await boot(t)
  const start = await (await call('state', null, as('admin'))).json()
  assert.equal(start.book.cash, 1000000000)
  assert.equal(start.house, 18000000000 - 1000000000)
  const res = await (await call('dice', { bet: 100000, target: 5000, over: true }, as('admin'))).json()
  assert.equal(res.book.cash + res.house, 18000000000)
  assert.ok(res.players.some(player => player.id === 'admin'))
  assert.equal((await call('trade', { side: 'buy', stock: 'bag', qty: 100, price: 1000 }, as('admin'))).status, 403)
  assert.equal((await call('send', { to: 'kah', amount: 100000 }, as('admin'))).status, 200)
})

test('posts with pictures are stored and served separately', async t => {
  const { call, as } = await boot(t)
  const image = 'data:image/jpeg;base64,' + 'B'.repeat(5000)
  const res = await (await call('post', { text: 'harbour at night', image }, as('kah'))).json()
  const id = res.posts.at(-1).id
  assert.ok(!JSON.stringify(res).includes('BBBB'))
  assert.equal((await (await call(`image?id=${id}`, null, as('jaco'))).json()).data, image)
  assert.equal((await call('post', { text: 'x', image: 'javascript:alert(1)' }, as('jaco'))).status, 400)
  const admin = await (await call('dice', { bet: 1000000, target: 200, over: true }, as('admin'))).json()
  if (admin.result.pay > 1000000) assert.equal(admin.posts.at(-1).kind, 'win')
})

test('the admin can lift a trade tax', async t => {
  const { call, as } = await boot(t)
  assert.equal((await call('untax', { who: ['kah'] }, as('admin'))).status, 200)
  assert.equal((await call('untax', { who: ['kah'] }, as('jaco'))).status, 403)
})
