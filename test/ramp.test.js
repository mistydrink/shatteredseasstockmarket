import test from 'node:test'
import assert from 'node:assert/strict'
import { create, placeOrder, totals, trade } from '../lib/engine.js'
import { STEP, STEPS, due, migrate, path, rampPrice, tick } from '../lib/ramp.js'
import { accept, callIn, collect, lend, repay } from '../lib/loans.js'
import { answer, useLoans } from '../lib/engine.js'
import { post } from '../lib/gram.js'

useLoans(accept)
const fresh = () => create(['a', 'b'], 0, 'x')
const end = STEP * STEPS

test('a walk starts and ends on the right prices and stays above zero', () => {
  for (const [from, to] of [[1000, 2800], [7600, 0], [500, 510]]) {
    const p = path(from, to, 42)
    assert.equal(p.length, STEPS + 1)
    assert.equal(p[0], from)
    assert.equal(p.at(-1), to)
    assert.ok(p.every(v => Number.isInteger(v) && v >= 0))
    assert.ok(new Set(p).size > 5)
  }
})

test('prices walk step by step and orders fire along the way', () => {
  const s = fresh()
  trade(s, 'a', { side: 'buy', stock: 'tonk', qty: 500, price: 1000 }, 1)
  placeOrder(s, 'a', { side: 'sell', stock: 'tonk', qty: 500, at: 700 }, 1)
  rampPrice(s, 'tonk', 400, 1000)
  assert.equal(s.stocks.tonk.price, 1000)
  assert.ok(due(s, 1000 + STEP * 3))
  tick(s, 1000 + STEP * 3, collect)
  const mid = s.stocks.tonk.price
  tick(s, 1000 + end, collect)
  assert.equal(s.stocks.tonk.price, 400)
  assert.equal(s.stocks.tonk.ramp, undefined)
  assert.ok(s.stocks.tonk.hist.length >= 15)
  assert.notEqual(mid, 1000)
  assert.equal(s.users.a.orders.length, 0)
  assert.ok(s.users.a.log[0].price < 1000 && s.users.a.log[0].price > 400)
  assert.ok(!due(s, 1000 + end + 5000))
})

test('old jumps are smoothed and misty gets a history', () => {
  const t0 = Date.UTC(2026, 11, 15)
  const s = create(['a', 'b'], t0, 'x')
  s.stocks.tonk.hist.push([t0 + 100000, 1500], [t0 + 200000, 900])
  s.stocks.tonk.price = 900
  migrate(s)
  const hist = s.stocks.tonk.hist
  assert.ok(hist.length > 30)
  assert.equal(hist.at(-1)[1], 900)
  assert.ok(hist.every((p, i) => !i || p[0] >= hist[i - 1][0]))
  assert.ok(s.stocks.misty.hist.length > 100)
  assert.equal(s.stocks.misty.hist.at(-1)[1], s.stocks.misty.price)
  assert.equal(migrate(s), false)
})

test('loans move cash, charge interest and can push borrowers into debt', () => {
  const s = fresh()
  lend(s, 'a', { to: 'b', amount: 500000, rate: 2000, due: 1000 + 864e5 }, 1000)
  answer(s, 'b', { id: 1, accept: true }, 2000)
  assert.equal(s.users.a.cash, 500000)
  assert.equal(s.users.b.cash, 1500000)
  assert.equal(s.loans[0].owed, 600000)
  s.users.b.cash = 100000
  callIn(s, 'a', { id: 1 }, 3000)
  assert.equal(s.users.b.cash, 0)
  assert.equal(s.users.a.cash, 600000)
  assert.equal(s.loans[0].owed, 500000)
  assert.throws(() => trade(s, 'b', { side: 'buy', stock: 'tonk', qty: 100, price: 1000 }, 4), /Not enough cash/)
})

test('loans are collected on the due date and can be repaid early', () => {
  const s = fresh()
  lend(s, 'a', { to: 'b', amount: 100000, rate: 1000, due: 70000 }, 0)
  answer(s, 'b', { id: 1, accept: true }, 1)
  assert.ok(due(s, 70000))
  tick(s, 70000, collect)
  assert.equal(s.loans.length, 0)
  assert.equal(s.users.b.log[0].why, 'due')
  lend(s, 'a', { to: 'b', amount: 100000, rate: 0, due: 864e5 }, 0)
  answer(s, 'b', { id: 2, accept: true }, 1)
  repay(s, 'b', { id: 2 }, 2)
  assert.equal(s.loans.length, 0)
  assert.throws(() => lend(s, 'a', { to: 'b', amount: 100, rate: 0, due: 10 }, 0), /due date/)
  assert.throws(() => callIn(s, 'b', { id: 2 }, 3), /not yours/)
})

test('big trades, theses and posts show up on shatteredgram', () => {
  const s = fresh()
  trade(s, 'a', { side: 'buy', stock: 'tonk', qty: 400, price: 1000 }, 1)
  trade(s, 'a', { side: 'sell', stock: 'tonk', qty: 100, price: 1000, thesis: 'locking in' }, 2)
  trade(s, 'b', { side: 'buy', stock: 'tonk', qty: 100, price: 1000 }, 3)
  assert.deepEqual(s.posts.map(p => p.kind), ['trade', 'thesis'])
  post(s, 'a', { text: 'gm', image: 'data:image/jpeg;base64,AAAA' }, 10000, m => { throw new Error(m) })
  assert.throws(() => post(s, 'a', { text: 'again' }, 11000, m => { throw new Error(m) }), /Slow down/)
  assert.throws(() => post(s, 'b', { text: '' }, 20000, m => { throw new Error(m) }), /Write something/)
  assert.equal(s.posts.at(-1).image, true)
})

test('a misty spike is cleared and its history filled in', () => {
  const t0 = Date.UTC(2026, 11, 15)
  const s = create(['a', 'b'], t0, 'x')
  const misty = s.stocks.misty
  misty.hist = [[t0, 1000], ...Array.from({ length: 60 }, (_, i) => [t0 + 1000 * (i + 1), 1000 + i * 1000]), ...[3454245, 38803413].map((p, i) => [t0 + 70000 + i, p]), [t0 + 80000, 64500]]
  misty.price = 64500
  s.smoothed = 1
  migrate(s)
  assert.ok(Math.max(...misty.hist.map(p => p[1])) < 100000)
  assert.ok(misty.hist[0][0] < Date.UTC(2023, 1, 1))
  assert.equal(misty.hist.at(-1)[1], 64500)
  assert.equal(migrate(s), false)
})

test('private deals cost a fee and stay between the two people', async () => {
  const { hide, secretFee, sendMoney, offer } = await import('../lib/engine.js')
  const s = fresh()
  s.house = { cash: 0 }
  sendMoney(s, 'a', { to: 'b', amount: 100000, secret: true }, 1)
  assert.equal(secretFee(100000), 5000)
  assert.equal(secretFee(2000000), 100000)
  assert.equal(s.users.a.cash, 1000000 - 100000 - 5000)
  assert.equal(s.house.cash, 5000)
  assert.ok(s.users.a.log.every(e => e.secret))
  lend(s, 'a', { to: 'b', amount: 200000, rate: 0, due: 864e5, secret: true }, 2)
  answer(s, 'b', { id: s.offerId, accept: true }, 3)
  assert.equal(s.loans[0].secret, true)
  assert.ok(!(s.posts ?? []).some(p => p.kind === 'loan'))
  assert.throws(() => sendMoney(s, 'b', { to: 'a', amount: s.users.b.cash, secret: true }, 4), /private/)
})

test('stock and casino earnings are tallied over time', async () => {
  const { dice } = await import('../lib/casino.js')
  const s = fresh()
  trade(s, 'a', { side: 'buy', stock: 'tonk', qty: 100, price: 1000 }, 1)
  s.stocks.tonk.price = 1500
  trade(s, 'a', { side: 'sell', stock: 'tonk', qty: 100, price: 1500 }, 2)
  const tally = s.users.a.earn
  assert.equal(tally.stock, 50000)
  assert.equal(tally.casino, 0)
  assert.equal(tally.curve.at(-1)[1], 50000)
})

test('walks near the price cap never break', () => {
  const s = fresh()
  const max = 100000000
  for (let seed = 0; seed < 200; seed++) assert.ok(path(max - 500, max, seed).every(v => v <= max && v >= 0))
  s.stocks.tonk.ramp = { from: 1000, to: max, start: 0, seed: 3, at: 0 }
  tick(s, STEP * STEPS, collect)
  assert.equal(s.stocks.tonk.price, max)
})

test('a trade tax takes a cut of profits for a set number of trades', () => {
  const s = fresh()
  s.house = { cash: 0 }
  s.users.a.tax = { rate: 2000, left: 2 }
  trade(s, 'a', { side: 'buy', stock: 'tonk', qty: 100, price: 1000 }, 1)
  s.stocks.tonk.price = 2000
  trade(s, 'a', { side: 'sell', stock: 'tonk', qty: 100, price: 2000 }, 2)
  assert.equal(s.house.cash, 20000)
  assert.equal(s.users.a.tax, undefined)
  trade(s, 'a', { side: 'buy', stock: 'tonk', qty: 100, price: 2000 }, 3)
  assert.equal(s.house.cash, 20000)
})

test('rollback restores everyone to how they stood before a cutoff', async () => {
  const { rollback } = await import('../lib/rollback.js')
  const { sendMoney } = await import('../lib/engine.js')
  const { dice } = await import('../lib/casino.js')
  const s = create(['a', 'b', 'c'], 0, 'x')
  trade(s, 'b', { side: 'buy', stock: 'tonk', qty: 300, price: 1000 }, 10)
  trade(s, 'b', { side: 'short', stock: 'kyl', qty: 100, price: 1000 }, 11)
  const snap = structuredClone({ cash: s.users.b.cash, pos: s.users.b.pos })
  s.users.a.cash = 1e12
  sendMoney(s, 'a', { to: 'b', amount: 5e10 }, 100)
  s.stocks.tonk.price = 5000
  trade(s, 'b', { side: 'sell', stock: 'tonk', qty: 200, price: 5000 }, 101)
  s.stocks.kyl.price = 500
  trade(s, 'b', { side: 'cover', stock: 'kyl', qty: 100, price: 500 }, 102)
  trade(s, 'b', { side: 'buy', stock: 'jaco', qty: 1000, price: s.stocks.jaco.price }, 103)
  s.users.b.lastBet = 0
  dice(s, 'b', s.users.b, { bet: 10000, target: 5000, over: true }, 104, [s.users.b.cash, false])
  const out = rollback(s, { cutoff: 50, gut: ['a'], stocks: ['tonk'], tax: { rate: 2000, trades: 100 } }, 200)
  assert.deepEqual(out.report.b.problems, [])
  assert.equal(s.users.b.cash, snap.cash)
  assert.deepEqual(s.users.b.pos, snap.pos)
  assert.equal(s.users.a.cash, 0)
  assert.deepEqual(s.users.a.tax, { rate: 2000, left: 100 })
  assert.equal(s.stocks.tonk.price, 1000)
})

test('a full reset puts everyone back to the start', async () => {
  const { resetAll } = await import('../lib/rollback.js')
  const s = create(['a', 'b'], 0, 'x')
  s.users.a.cash = 9e15
  trade(s, 'b', { side: 'buy', stock: 'tonk', qty: 100, price: s.stocks.tonk.price }, 5)
  s.stocks.kah.price = 99999999
  s.stocks.misty.price = 64500
  resetAll(s, { cutoff: 3, cash: 1000000, price: 1000, keep: ['misty'], tax: { rate: 2000, trades: 100, who: ['a'] } }, 10)
  assert.equal(s.users.a.cash, 1000000)
  assert.deepEqual(s.users.b.pos, {})
  assert.equal(s.stocks.kah.price, 1000)
  assert.equal(s.stocks.misty.price, 64500)
  assert.deepEqual(s.users.a.tax, { rate: 2000, left: 100 })
  assert.equal(s.users.b.tax, undefined)
})

test('called-in loans only pay out what the borrower has, and debt is collected later', () => {
  const s = fresh()
  lend(s, 'a', { to: 'b', amount: 100000, rate: 50000, due: 864e5 }, 0)
  answer(s, 'b', { id: s.offerId, accept: true }, 1)
  s.users.b.cash = 50000
  const total = () => s.users.a.cash + s.users.b.cash
  const before = total()
  callIn(s, 'a', { id: s.offerId }, 2)
  assert.equal(total(), before)
  assert.equal(s.users.b.cash, 0)
  assert.equal(s.loans[0].owed, 550000)
  assert.equal(s.loans[0].defaulted, true)
  assert.ok(!due(s, 3))
  lend(s, 'a', { to: 'b', amount: 1000, rate: 0, due: 864e5 }, 3)
  assert.throws(() => answer(s, 'b', { id: s.offerId, accept: true }, 4), /overdue/)
  s.users.b.cash = 200000
  assert.ok(due(s, 5))
  tick(s, 5, collect)
  assert.equal(s.users.b.cash, 0)
  assert.equal(s.loans[0].owed, 350000)
})

test('bailouts come once a day', async () => {
  const { bailout, setOpen } = await import('../lib/engine.js')
  const s = fresh()
  setOpen(s, true, 0)
  s.users.a.cash = 0
  bailout(s, 'a', 1000)
  s.users.a.pos = {}
  assert.throws(() => bailout(s, 'a', 2000), /once a day|one bailout a day/)
  bailout(s, 'a', 1000 + 864e5)
})
