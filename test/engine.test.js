import test from 'node:test'
import assert from 'node:assert/strict'
import { create, setCash, setOpen, setPrice, totals, trade } from '../lib/engine.js'

const fresh = () => create(['a', 'b'], 0, 'x')
const order = (state, side, qty, stock = 'kah', user = 'a') =>
  trade(state, user, { side, stock, qty: qty * 100, price: state.stocks[stock].price }, 1)

test('everyone starts with 100', () => {
  assert.equal(totals(fresh(), fresh().users.a).equity, 1000000)
})

test('buy then sell at a profit', () => {
  const s = fresh()
  order(s, 'buy', 10)
  assert.equal(s.users.a.cash, 0)
  setPrice(s, 'kah', 1500, 2)
  order(s, 'sell', 10)
  assert.equal(s.users.a.cash, 1500000)
  assert.equal(s.users.a.log[0].gain, 500000)
  assert.deepEqual(s.users.a.pos, {})
})

test('short then cover at a profit', () => {
  const s = fresh()
  order(s, 'short', 10)
  assert.deepEqual(totals(s, s.users.a), { equity: 1000000, free: 0, short: 1000000 })
  setPrice(s, 'kah', 500, 2)
  order(s, 'cover', 10)
  assert.equal(s.users.a.cash, 1500000)
  assert.equal(s.users.a.log[0].gain, 500000)
})

test('partial exits keep the average price', () => {
  const s = fresh()
  order(s, 'buy', 4)
  setPrice(s, 'kah', 2000, 2)
  order(s, 'buy', 2)
  order(s, 'sell', 3)
  assert.deepEqual(s.users.a.pos.kah, { q: 300, basis: 400000 })
})

test('orders that cannot fill are refused', () => {
  const s = fresh()
  assert.throws(() => order(s, 'buy', 11), /Not enough cash/)
  assert.throws(() => order(s, 'short', 11), /Not enough cash/)
  assert.throws(() => order(s, 'sell', 1), /Not enough units/)
  assert.throws(() => order(s, 'cover', 1), /Not enough units/)
  assert.throws(() => order(s, 'buy', -1), /valid amount/)
  assert.throws(() => order(s, 'buy', NaN), /valid amount/)
  assert.throws(() => trade(s, 'a', { side: 'buy', stock: 'kah', qty: 100, price: 999 }, 1), /Price moved/)
  assert.throws(() => trade(s, 'a', { side: 'buy', stock: '__proto__', qty: 100, price: 1 }, 1), /Unknown stock/)
  assert.throws(() => trade(s, 'a', { side: 'gift', stock: 'kah', qty: 100, price: 1000 }, 1), /Unknown order/)
  order(s, 'buy', 1)
  assert.throws(() => order(s, 'short', 1), /Sell your units/)
  assert.equal(Object.keys(s.users.b.pos).length, 0)
})

test('short proceeds cannot be spent', () => {
  const s = fresh()
  order(s, 'short', 5)
  assert.throws(() => order(s, 'buy', 6, 'jaco'), /Not enough cash/)
  order(s, 'buy', 5, 'jaco')
})

test('a short that wipes out the account is closed at zero', () => {
  const s = fresh()
  order(s, 'short', 10)
  setPrice(s, 'kah', 5000, 2)
  assert.equal(s.users.a.cash, 0)
  assert.deepEqual(s.users.a.pos, {})
  assert.equal(s.users.a.log[0].side, 'liquidated')
})

test('a closed market refuses trades but still takes prices', () => {
  const s = fresh()
  setOpen(s, false)
  assert.throws(() => order(s, 'buy', 1), /closed/)
  setPrice(s, 'kah', 0, 2)
  setOpen(s, true)
  assert.throws(() => order(s, 'buy', 1), /at zero/)
})

test('setting a balance sets spendable cash', () => {
  const s = fresh()
  order(s, 'short', 5)
  setCash(s, 'a', 2500000)
  assert.equal(totals(s, s.users.a).free, 2500000)
  assert.throws(() => setCash(s, 'a', -1), /valid balance/)
})
