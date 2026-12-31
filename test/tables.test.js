import test from 'node:test'
import assert from 'node:assert/strict'
import { create, bank } from '../lib/engine.js'
import { act, bet, configure, favor, leave, sit, tables, tableTick, tableView, TURN, PAUSE, BETTING } from '../lib/tables.js'
import { setRig } from '../lib/rig.js'
import { best, compare } from '../lib/cards.js'

const fresh = () => {
  const s = create(['a', 'b', 'c'], 0, 'x')
  for (const id of ['a', 'b', 'c']) s.users[id].cash = 1e8
  return s
}
const money = s => ['a', 'b', 'c'].reduce((sum, id) => sum + s.users[id].cash, 0) + bank(s).cash + tables(s).reduce((sum, t) => sum + (t.game === 'poker' ? t.round?.phase === 'done' ? 0 : t.round?.pot ?? 0 : 0) + t.seated.reduce((x, seat) => x + seat.chips, 0), 0)
const BJ = 1
const POKER = 2

test('seats fill from the queue and chips come from cash', () => {
  const s = fresh()
  sit(s, 'a', { table: BJ, amount: 100000 }, 0)
  sit(s, 'b', { table: BJ, amount: 100000 }, 0)
  const table = tables(s)[0]
  assert.equal(table.seated.length, 1)
  assert.deepEqual(table.queue.map(e => e.id), ['b'])
  assert.equal(s.users.a.cash, 1e8 - 100000)
  assert.throws(() => sit(s, 'a', { table: POKER, amount: 300000 }, 0), /other table/)
  configure(s, { table: BJ, seats: 3 }, 1)
  assert.equal(table.seated.length, 2)
  leave(s, 'a', { table: BJ }, 2)
  assert.equal(s.users.a.cash, 1e8)
  assert.throws(() => configure(s, { table: BJ, seats: 7 }, 3), /1 to 6/)
})

test('a blackjack round plays out and keeps money whole', () => {
  const s = fresh()
  const before = money(s)
  configure(s, { table: BJ, seats: 2 }, 0)
  sit(s, 'a', { table: BJ, amount: 500000 }, 0)
  sit(s, 'b', { table: BJ, amount: 500000 }, 0)
  bet(s, 'a', { table: BJ, amount: 10000 }, 1)
  bet(s, 'b', { table: BJ, amount: 20000 }, 2)
  const table = tables(s)[0]
  assert.ok(['playing', 'done'].includes(table.round.phase))
  let t = 3
  while (table.round.phase === 'playing') act(s, table.round.turn, { table: BJ, move: 'stand' }, t++)
  assert.equal(table.round.phase, 'done')
  assert.ok(table.seated.every(seat => seat.result))
  assert.equal(money(s), before)
  const view = tableView(s, 'a', false)[0]
  assert.ok(view.round.d.every(card => card >= 0))
  tableTick(s, t + PAUSE)
  assert.equal(table.round.phase, 'betting')
  tableTick(s, t + PAUSE + BETTING + 1)
  assert.equal(table.round.phase, 'betting')
  assert.ok(table.round.deadline > t + PAUSE + BETTING + 1)
})

test('a favored blackjack player always wins', () => {
  const s = fresh()
  sit(s, 'a', { table: BJ, amount: 1e7 }, 0)
  const table = tables(s)[0]
  for (let i = 0; i < 40; i++) {
    favor(s, { table: BJ, who: 'a' })
    if (!table.round) tableTick(s, i * 1e6)
    if (table.round?.phase === 'done') tableTick(s, i * 1e6 + PAUSE)
    bet(s, 'a', { table: BJ, amount: 10000 }, i * 1e6 + 1)
    while (table.round.phase === 'playing') act(s, 'a', { table: BJ, move: 'stand' }, i * 1e6 + 2)
    assert.ok(table.seated[0].result.pay > 10000, JSON.stringify(table.seated[0].result))
    tableTick(s, i * 1e6 + 2 + PAUSE)
  }
})

test('hold\'em deals, takes turns and pays the best hand', () => {
  const s = fresh()
  const before = money(s)
  configure(s, { table: POKER, seats: 3 }, 0)
  sit(s, 'a', { table: POKER, amount: 1000000 }, 0)
  sit(s, 'b', { table: POKER, amount: 1000000 }, 0)
  const table = tables(s)[1]
  assert.equal(table.round.phase, 'preflop')
  let t = 1
  let hands = 0
  while (hands < 30) {
    if (table.round.phase === 'done') {
      hands++
      tableTick(s, (t += PAUSE + 1))
      continue
    }
    const who = table.round.turn
    const seat = table.seated.find(x => x.id === who)
    const owe = table.round.max - seat.street
    act(s, who, { table: POKER, move: owe ? 'call' : 'check' }, t++)
    assert.equal(money(s), before)
  }
  assert.equal(money(s), before)
})

test('all-ins split into side pots correctly', () => {
  const s = fresh()
  const before = money(s)
  configure(s, { table: POKER, seats: 3 }, 0)
  sit(s, 'a', { table: POKER, amount: 200000 }, 0)
  sit(s, 'b', { table: POKER, amount: 600000 }, 0)
  sit(s, 'c', { table: POKER, amount: 1000000 }, 0)
  const table = tables(s)[1]
  if (!table.round) tableTick(s, 1)
  let t = 2
  while (table.round.phase !== 'done') {
    const who = table.round.turn
    act(s, who, { table: POKER, move: 'allin' }, t++)
  }
  assert.equal(money(s), before)
  const total = table.seated.reduce((sum, seat) => sum + seat.chips, 0)
  assert.equal(total, 1800000)
})

test('a rigged hold\'em player holds the best hand at showdown', () => {
  const s = fresh()
  setRig(s, { who: 'b', mode: 'win' }, ['a', 'b', 'c'])
  configure(s, { table: POKER, seats: 3 }, 0)
  sit(s, 'a', { table: POKER, amount: 1000000 }, 0)
  sit(s, 'b', { table: POKER, amount: 1000000 }, 0)
  sit(s, 'c', { table: POKER, amount: 1000000 }, 0)
  const table = tables(s)[1]
  for (let h = 0; h < 15; h++) {
    if (!table.round || table.round.phase === 'done') tableTick(s, (h + 1) * 1e7)
    const round = table.round
    const score = id => best([...table.seated.find(x => x.id === id).hole, ...round.future])
    const top = round.players.reduce((a, b) => (compare(score(b), score(a)) > 0 ? b : a))
    assert.ok(compare(score('b'), score(top)) >= 0)
    let t = (h + 1) * 1e7 + 1
    while (table.round.phase !== 'done') {
      const who = table.round.turn
      act(s, who, { table: POKER, move: 'fold' }, t++)
    }
  }
})

test('timeouts keep tables moving', () => {
  const s = fresh()
  configure(s, { table: POKER, seats: 2 }, 0)
  sit(s, 'a', { table: POKER, amount: 1000000 }, 0)
  sit(s, 'b', { table: POKER, amount: 1000000 }, 0)
  const table = tables(s)[1]
  tableTick(s, TURN + 1)
  assert.ok(table.round.phase === 'done' || table.round.turn)
  const view = tableView(s, 'a', false)[1]
  const other = view.seated.find(seat => seat.id === 'b')
  assert.ok(other.hole.every(card => card === -1) || other.name)
  const admin = tableView(s, 'admin', true)[1]
  assert.ok(admin.seated.find(seat => seat.id === 'b').hole.every(card => card >= 0))
})
