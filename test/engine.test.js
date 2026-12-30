import test from 'node:test'
import assert from 'node:assert/strict'
import { answer, offer, sendMoney, bailout, boost, cancelOrder, chat, create, draw, erase, placeOrder, setCompany, left, moveCash, setOpen, setPrice, totals, trade } from '../lib/engine.js'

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

const people = () => create(['kah', 'jaco'], 0, 'x')

test('trades never move a price', () => {
  const s = fresh()
  order(s, 'buy', 5)
  order(s, 'sell', 5)
  order(s, 'short', 5)
  order(s, 'cover', 5)
  assert.equal(s.stocks.tonk.hist.length, 1)
})

test('100 put into your own stock raises it by 10', () => {
  const s = people()
  boost(s, 'jaco', { amount: 1000000, price: 500 }, 1)
  assert.equal(s.stocks.jaco.price, 1500)
  assert.equal(s.users.jaco.cash, 0)
  assert.equal(s.stocks.kah.price, 7600)
})

test('bad boosts are refused', () => {
  const s = people()
  assert.throws(() => boost(s, 'jaco', { amount: 1001000, price: 500 }, 1), /Not enough cash/)
  assert.throws(() => boost(s, 'jaco', { amount: 1100, price: 500 }, 1), /steps/)
  assert.throws(() => boost(s, 'jaco', { amount: -1000, price: 500 }, 1), /valid amount/)
  assert.throws(() => boost(s, 'jaco', { amount: 1000, price: 400 }, 1), /Price moved/)
  assert.throws(() => boost(fresh(), 'a', { amount: 1000, price: 500 }, 1), /no stock/)
})

test('Misty bails out broke players from 7000 shares', () => {
  const s = people()
  assert.equal(left(s, 'misty'), 700000)
  assert.throws(() => bailout(s, 'kah', 1), /not broke/)
  moveCash(s, 'kah', -950000)
  bailout(s, 'kah', 1)
  assert.equal(s.users.kah.pos.misty.q, 450)
  assert.equal(totals(s, s.users.kah).equity, 500000)
  assert.equal(left(s, 'misty'), 699550)
  assert.throws(() => bailout(s, 'kah', 1), /not broke/)
})

test('Misty shares run out', () => {
  const s = people()
  moveCash(s, 'kah', 1000000000)
  order(s, 'buy', 7000, 'misty', 'kah')
  assert.throws(() => order(s, 'buy', 1, 'misty', 'jaco'), /shares left/)
  moveCash(s, 'jaco', -1000000)
  assert.throws(() => bailout(s, 'jaco', 1), /No shares left/)
})

test('players can rename their own company', () => {
  const s = people()
  setCompany(s, 'jaco', '  Jaco   Motors & Sons ')
  assert.equal(s.stocks.jaco.name, 'Jaco Motors & Sons')
  for (const bad of ['', '<b>x</b>', 'x'.repeat(33), ' - ', 5]) assert.throws(() => setCompany(s, 'jaco', bad), /32 letters/)
  assert.throws(() => setCompany(s, 'nobody', 'X'), /no stock/)
  assert.equal(s.stocks.kah.name, undefined)
})

test('a stop loss sells when the price falls to it', () => {
  const s = fresh()
  order(s, 'buy', 5)
  placeOrder(s, 'a', { side: 'sell', stock: 'tonk', qty: 500, at: 800, thesis: 'cut it' }, 1)
  assert.equal(s.users.a.orders[0].dir, 'below')
  setPrice(s, 'tonk', 900, 2)
  assert.equal(s.users.a.orders.length, 1)
  setPrice(s, 'tonk', 700, 3)
  assert.equal(s.users.a.orders.length, 0)
  assert.deepEqual(s.users.a.pos, {})
  assert.equal(s.users.a.log[0].auto, true)
  assert.equal(s.users.a.log[0].price, 700)
})

test('an auto buy fires when the price rises to it', () => {
  const s = fresh()
  placeOrder(s, 'a', { side: 'buy', stock: 'tonk', qty: 200, at: 1200 }, 1)
  setPrice(s, 'tonk', 1300, 2)
  assert.equal(s.users.a.pos.tonk.q, 200)
})

test('orders that cannot fill are dropped and logged', () => {
  const s = fresh()
  placeOrder(s, 'a', { side: 'buy', stock: 'tonk', qty: 99900, at: 1100 }, 1)
  setPrice(s, 'tonk', 1100, 2)
  assert.equal(s.users.a.orders.length, 0)
  assert.equal(s.users.a.log[0].side, 'missed')
  assert.match(s.users.a.log[0].why, /cash/)
})

test('a closed market holds orders until it opens', () => {
  const s = fresh()
  placeOrder(s, 'a', { side: 'short', stock: 'tonk', qty: 100, at: 1500 }, 1)
  setOpen(s, false, 2)
  setPrice(s, 'tonk', 1600, 3)
  assert.equal(s.users.a.orders.length, 1)
  setOpen(s, true, 4)
  assert.equal(s.users.a.pos.tonk.q, -100)
})

test('bad orders are refused and orders can be cancelled', () => {
  const s = fresh()
  assert.throws(() => placeOrder(s, 'a', { side: 'sell', stock: 'tonk', qty: 100, at: 800 }, 1), /no shares/)
  assert.throws(() => placeOrder(s, 'a', { side: 'cover', stock: 'tonk', qty: 100, at: 800 }, 1), /no short/)
  assert.throws(() => placeOrder(s, 'a', { side: 'buy', stock: 'tonk', qty: 100, at: 1000 }, 1), /above or below/)
  assert.throws(() => placeOrder(s, 'a', { side: 'gift', stock: 'tonk', qty: 100, at: 900 }, 1), /Unknown order/)
  placeOrder(s, 'a', { side: 'buy', stock: 'tonk', qty: 100, at: 900 }, 1)
  cancelOrder(s, 'a', s.users.a.orders[0].id)
  assert.equal(s.users.a.orders.length, 0)
  assert.throws(() => cancelOrder(s, 'a', 5), /gone/)
})

test('a thesis is kept with the trade and posted to chat', () => {
  const s = fresh()
  trade(s, 'a', { side: 'buy', stock: 'tonk', qty: 100, price: 1000, thesis: '  he wins  the fight ' }, 1)
  assert.equal(s.users.a.log[0].thesis, 'he wins the fight')
  assert.equal(s.chat.at(-1).kind, 'trade')
  assert.throws(() => trade(s, 'a', { side: 'buy', stock: 'tonk', qty: 100, price: 1000, thesis: 'x'.repeat(281) }, 1), /280/)
})

test('chat keeps the latest messages and slows spam', () => {
  const s = fresh()
  chat(s, 'a', 'hello', 0)
  assert.throws(() => chat(s, 'a', 'again', 500), /Slow down/)
  assert.throws(() => chat(s, 'a', '   ', 2000), /Write something/)
  for (let i = 0; i < 160; i++) chat(s, 'b', 'm' + i, 2000 + i * 1000)
  assert.equal(s.chat.length, 150)
  assert.equal(s.chat.at(-1).text, 'm159')
})

test('markers are saved per person and stock', () => {
  const s = fresh()
  draw(s, 'a', { stock: 'tonk', note: { kind: 'arrow', t1: 5, p1: 900, t2: 9, p2: 1500 } }, 10)
  draw(s, 'a', { stock: 'tonk', note: { kind: 'text', t1: 5, p1: 900, text: 'sell here' } }, 10)
  assert.equal(s.notes.a.tonk.length, 2)
  assert.notEqual(s.notes.a.tonk[0].id, s.notes.a.tonk[1].id)
  assert.throws(() => draw(s, 'a', { stock: 'tonk', note: { kind: 'circle', t1: 5, p1: 9 } }, 10), /Unknown marker/)
  assert.throws(() => draw(s, 'a', { stock: 'tonk', note: { kind: 'level', t1: 5, p1: -1 } }, 10), /Invalid/)
  erase(s, 'a', { stock: 'tonk', id: s.notes.a.tonk[0].id })
  assert.equal(s.notes.a.tonk.length, 1)
  erase(s, 'a', { stock: 'tonk', id: 'all' })
  assert.equal(s.notes.a.tonk, undefined)
})

test('players can send each other money but not money tied up in stocks', () => {
  const s = fresh()
  sendMoney(s, 'a', { to: 'b', amount: 200000, note: 'rent' }, 1)
  assert.equal(s.users.a.cash, 800000)
  assert.equal(s.users.b.cash, 1200000)
  assert.equal(s.users.b.log[0].side, 'received')
  order(s, 'buy', 8)
  assert.throws(() => sendMoney(s, 'a', { to: 'b', amount: 100000 }, 2), /tied up in stocks/)
  assert.throws(() => sendMoney(s, 'a', { to: 'a', amount: 100 }, 2), /Pick someone/)
})

test('share offers move shares and cash when accepted', () => {
  const s = fresh()
  order(s, 'buy', 4)
  offer(s, 'a', { to: 'b', stock: 'tonk', qty: 300, total: 500000 }, 1)
  assert.throws(() => answer(s, 'x', { id: 1, accept: true }, 2), /not yours/)
  answer(s, 'b', { id: 1, accept: true }, 2)
  assert.equal(s.users.a.pos.tonk.q, 100)
  assert.equal(s.users.a.cash, 600000 + 500000)
  assert.equal(s.users.a.log[0].gain, 200000)
  assert.deepEqual(s.users.b.pos.tonk, { q: 300, basis: 500000 })
  assert.equal(s.users.b.cash, 500000)
  assert.equal(s.offers.length, 0)
  assert.throws(() => offer(s, 'a', { to: 'b', stock: 'tonk', qty: 200, total: 1 }, 3), /own that many/)
  offer(s, 'a', { to: 'b', stock: 'tonk', qty: 100, total: 1 }, 3)
  answer(s, 'b', { id: 2, accept: false }, 4)
  assert.equal(s.offers.length, 0)
})

test('the house is the bank for admin money and boosts', () => {
  const s = create(['jaco'], 0, 'x')
  moveCash(s, 'jaco', -400000)
  assert.equal(s.house.cash, 18000000000 + 400000)
  moveCash(s, 'jaco', 1000000)
  assert.equal(s.house.cash, 18000000000 - 600000)
  moveCash(s, 'house', 50000000)
  assert.equal(s.house.cash, 18050000000 - 600000)
  assert.throws(() => moveCash(s, 'house', -1e11), /can be removed/)
  s.house.cash = 100
  assert.throws(() => moveCash(s, 'jaco', 200), /house only has/)
  s.house.cash = 0
  boost(s, 'jaco', { amount: 1000000, price: 500 }, 1)
  assert.equal(s.house.cash, 1000000)
})
