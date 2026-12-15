import test from 'node:test'
import assert from 'node:assert/strict'
import { create, moveCash, setOpen, setPrice, totals, trade } from '../lib/engine.js'

const fresh = () => create(['a', 'b'], 0, 'x')
const order = (state, side, qty, stock = 'tonk', user = 'a') =>
  trade(state, user, { side, stock, qty: qty * 100, price: state.stocks[stock].price }, 1)

test('everyone starts with 100', () => {
  assert.equal(totals(fresh(), fresh().users.a).equity, 1000000)
})

test('buy then sell at a profit', () => {
  const s = fresh()
  order(s, 'buy', 10)
  assert.equal(s.users.a.cash, 0)
  setPrice(s, 'tonk', 1500, 2)
  order(s, 'sell', 10)
  assert.equal(s.users.a.cash, 1500000)
  assert.equal(s.users.a.log[0].gain, 500000)
  assert.deepEqual(s.users.a.pos, {})
})

test('short then cover at a profit', () => {
  const s = fresh()
  order(s, 'short', 10)
  assert.deepEqual(totals(s, s.users.a), { equity: 1000000, free: 0, short: 1000000 })
  setPrice(s, 'tonk', 500, 2)
  order(s, 'cover', 10)
  assert.equal(s.users.a.cash, 1500000)
  assert.equal(s.users.a.log[0].gain, 500000)
})

test('partial exits keep the average price', () => {
  const s = fresh()
  order(s, 'buy', 4)
  setPrice(s, 'tonk', 2000, 2)
  order(s, 'buy', 2)
  order(s, 'sell', 3)
  assert.deepEqual(s.users.a.pos.tonk, { q: 300, basis: 400000 })
})

test('orders that cannot fill are refused', () => {
  const s = fresh()
  assert.throws(() => order(s, 'buy', 11), /Not enough cash/)
  assert.throws(() => order(s, 'short', 11), /Not enough cash/)
  assert.throws(() => order(s, 'sell', 1), /Not enough units/)
  assert.throws(() => order(s, 'cover', 1), /Not enough units/)
  assert.throws(() => order(s, 'buy', -1), /valid amount/)
  assert.throws(() => order(s, 'buy', NaN), /valid amount/)
  assert.throws(() => trade(s, 'a', { side: 'buy', stock: 'tonk', qty: 100, price: 999 }, 1), /Price moved/)
  assert.throws(() => trade(s, 'a', { side: 'buy', stock: '__proto__', qty: 100, price: 1 }, 1), /Unknown stock/)
  assert.throws(() => trade(s, 'a', { side: 'gift', stock: 'tonk', qty: 100, price: 1000 }, 1), /Unknown order/)
  order(s, 'buy', 1)
  assert.throws(() => order(s, 'short', 1), /Sell your units/)
  assert.equal(Object.keys(s.users.b.pos).length, 0)
})

test('short proceeds cannot be spent', () => {
  const s = fresh()
  order(s, 'short', 5)
  assert.throws(() => order(s, 'buy', 6, 'bag'), /Not enough cash/)
  order(s, 'buy', 5, 'bag')
})

test('a short that wipes out the account is closed at zero', () => {
  const s = fresh()
  order(s, 'short', 10)
  setPrice(s, 'tonk', 5000, 2)
  assert.equal(s.users.a.cash, 0)
  assert.deepEqual(s.users.a.pos, {})
  assert.equal(s.users.a.log[0].side, 'liquidated')
})

test('a closed market refuses trades but still takes prices', () => {
  const s = fresh()
  setOpen(s, false)
  assert.throws(() => order(s, 'buy', 1), /closed/)
  setPrice(s, 'tonk', 0, 2)
  setOpen(s, true)
  assert.throws(() => order(s, 'buy', 1), /at zero/)
})

test('money can be added and removed but not below zero', () => {
  const s = fresh()
  order(s, 'short', 5)
  moveCash(s, 'a', 250000)
  assert.equal(totals(s, s.users.a).free, 750000)
  moveCash(s, 'a', -750000)
  assert.equal(totals(s, s.users.a).free, 0)
  assert.throws(() => moveCash(s, 'a', -100), /Only ₪0.00/)
  assert.throws(() => moveCash(s, 'a', 0), /valid amount/)
  assert.throws(() => moveCash(s, 'nobody', 100), /Unknown player/)
})

test('Kahivi and Jaco keep their prices and history', () => {
  const { kah, jaco, tonk } = fresh().stocks
  assert.equal(kah.price, 7600)
  assert.equal(jaco.price, 500)
  assert.equal(tonk.price, 1000)
  assert.equal(Math.max(...kah.hist.map(point => point[1])), 9000)
  assert.equal(Math.max(...jaco.hist.map(point => point[1])), 2000)
})
