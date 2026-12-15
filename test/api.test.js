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
    if (id) headers.cookie = `seas=${id}`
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

test('players cannot use admin controls or see other players', async t => {
  const { call, as } = await boot(t)
  for (const [action, body] of [['price', { stock: 'kah', price: 1 }], ['market', { open: false }], ['balance', { player: 'kah', cash: 1 }]]) {
    assert.equal((await call(action, body, as('kah'))).status, 403)
  }
  const text = await (await call('state', null, as('kah'))).text()
  assert.ok(!text.includes('players') && !text.includes('secret'))
})

test('admin price changes reach players', async t => {
  const { call, as } = await boot(t)
  assert.equal((await call('price', { stock: 'kah', price: 2800 }, as('admin'))).status, 200)
  const state = await (await call('state', null, as('jaco'))).json()
  assert.equal(state.stocks.find(stock => stock.id === 'kah').price, 2800)
  assert.deepEqual(Object.keys(await (await call(`state?v=${state.v}`, null, as('jaco'))).json()), ['v', 'now'])
})

test('simultaneous trades all land', async t => {
  const { call, as } = await boot(t)
  const players = ['gold', 'kah', 'kyl', 'bag', 'tonk', 'tally']
  const results = await Promise.all(players.map(id => call('trade', { side: 'buy', stock: 'jaco', qty: 100, price: 1000 }, as(id))))
  assert.deepEqual(results.map(res => res.status), players.map(() => 200))
  const state = await (await call('state', null, as('admin'))).json()
  for (const id of players) assert.equal(state.players.find(player => player.id === id).pos.jaco.q, 100)
})
