import test from 'node:test'
import assert from 'node:assert/strict'
import { create, order, totals } from './helpers.js'
import { GAMES, hand, minesMult, setEdge } from '../lib/casino.js'
import { PLINKO } from '../docs/plinko.js'
import { kenoTable, plinkoTable, wheelSegments } from '../docs/odds.js'

const play = (s, game, body, who = 'a') => {
  s.users[who].lastBet = 0
  return GAMES[game](s, who, s.users[who], body, 1, [totals(s, s.users[who]).free, Object.keys(s.users[who].pos).length > 0])
}

const C = (n, k) => {
  if (k < 0 || k > n) return 0
  let x = 1
  for (let i = 0; i < k; i++) x = x * (n - i) / (i + 1)
  return x
}

test('money only moves between players and the house', () => {
  const s = create(['a', 'b'], 0, 'x')
  s.users.a.cash = 1e9
  const start = 1e9 + 1000000 + 18000000000
  for (let i = 0; i < 200; i++) {
    play(s, 'plinko', { bet: 1000, rows: 16, risk: 'high' })
    play(s, 'dice', { bet: 1000, target: 5000, over: true })
    play(s, 'limbo', { bet: 1000, target: 200 })
    play(s, 'roulette', { bets: [{ type: 'red', amount: 500 }, { type: 'straight', value: 37, amount: 500 }] })
    play(s, 'keno', { bet: 1000, picks: [1, 2, 3, 4, 5] })
    play(s, 'wheel', { bet: 1000, risk: 'medium' })
    const dealt = play(s, 'deal', { bet: 1000 })
    if (!dealt.outcome) play(s, 'stand', {})
  }
  assert.equal(s.users.a.cash + s.users.b.cash + s.house.cash, start)
})

test('every game keeps the 8% edge', () => {
  for (const [risk, boards] of Object.entries(PLINKO)) {
    for (const rows of Object.keys(boards).map(Number)) {
      const t = plinkoTable(risk, rows, 800)
      const rtp = t.reduce((sum, m, k) => sum + C(rows, k) / 2 ** rows * m / 100, 0)
      assert.ok(rtp <= 0.92 + 1e-9 && rtp > 0.9, `plinko ${risk} ${rows} ${rtp}`)
    }
  }
  for (let n = 1; n <= 10; n++) {
    const t = kenoTable(n, 800)
    const rtp = t.reduce((sum, m, k) => sum + C(10, k) * C(30, n - k) / C(40, n) * m / 100, 0)
    assert.ok(rtp <= 0.92 + 1e-9 && rtp > 0.9, `keno ${n} ${rtp}`)
  }
  for (const risk of ['low', 'medium', 'high']) {
    const s = wheelSegments(risk, 800)
    const rtp = s.reduce((a, b) => a + b, 0) / s.length / 100
    assert.ok(rtp <= 0.92 + 1e-9 && rtp > 0.9, `wheel ${risk} ${rtp}`)
  }
})

test('the admin can change the edge', () => {
  const s = create(['a'], 0, 'x')
  setEdge(s, 1500)
  assert.equal(s.edge, 1500)
  assert.throws(() => setEdge(s, 50), /edge from/)
  assert.throws(() => setEdge(s, 9000), /edge from/)
})

test('money in stocks cannot be bet', () => {
  const s = create(['a'], 0, 'x')
  order(s, 'buy', 9)
  assert.throws(() => play(s, 'dice', { bet: 200000, target: 5000, over: true }), /tied up in stocks/)
  assert.throws(() => play(s, 'dice', { bet: 50, target: 5000, over: true }), /valid bet/)
})

test('mines pays more for each safe tile and ends on a bomb', () => {
  const s = create(['a'], 0, 'x')
  play(s, 'mines', { bet: 10000, mines: 3 })
  assert.throws(() => play(s, 'deal', { bet: 10000 }), /Mines game first/)
  delete s.users.a.mines.doomed
  const safe = [...Array(25).keys()].filter(i => !s.users.a.mines.bombs.includes(i))
  play(s, 'pick', { tile: safe[0] })
  play(s, 'pick', { tile: safe[1] })
  const done = play(s, 'cashout', {})
  assert.equal(done.mult, minesMult(3, 2, 800))
  play(s, 'mines', { bet: 10000, mines: 3 })
  const lost = play(s, 'pick', { tile: s.users.a.mines.bombs[0] })
  assert.equal(lost.pay, 0)
})

test('roulette has a double zero and pays 35 to 1', () => {
  const s = create(['a'], 0, 'x')
  const out = play(s, 'roulette', { bets: Array.from({ length: 38 }, (_, value) => ({ type: 'straight', value, amount: 100 })) })
  assert.equal(out.pay, 3600)
  assert.throws(() => play(s, 'roulette', { bets: [{ type: 'straight', value: 38, amount: 100 }] }), /valid bet/)
})

test('keno and wheel check their inputs', () => {
  const s = create(['a'], 0, 'x')
  const out = play(s, 'keno', { bet: 1000, picks: [3, 9, 27] })
  assert.equal(out.drawn.length, 10)
  assert.equal(new Set(out.drawn).size, 10)
  assert.throws(() => play(s, 'keno', { bet: 1000, picks: [1, 1] }), /Pick 1 to 10/)
  assert.throws(() => play(s, 'keno', { bet: 1000, picks: [41] }), /Pick 1 to 10/)
  assert.throws(() => play(s, 'wheel', { bet: 1000, risk: 'wild' }), /Pick a risk/)
})

test('blackjack totals, doubles and pays 6 to 5', () => {
  assert.deepEqual(hand([0, 12]), { value: 21, soft: true })
  assert.deepEqual(hand([0, 0, 8]), { value: 21, soft: true })
  assert.deepEqual(hand([9, 10, 4]), { value: 25, soft: false })
  const s = create(['a'], 0, 'x')
  s.users.a.bj = { bet: 10000, shoe: [5, 9, 9], p: [0, 12], d: [9, 6], t: 0 }
  s.house = { cash: 1e9 }
  const natural = GAMES.stand(s, 'a', s.users.a, {}, 1)
  assert.equal(natural.outcome, 'blackjack')
  assert.equal(natural.pay, 22000)
  s.users.a.cash = 100000
  s.users.a.bj = { bet: 10000, shoe: [9, 9, 2], p: [4, 3], d: [9, 6], t: 0 }
  const doubled = GAMES.double(s, 'a', s.users.a, {}, 1, [100000, false])
  assert.equal(doubled.p.length, 3)
  assert.equal(hand(doubled.p).value, 12)
  assert.ok(['win', 'lose', 'push'].includes(doubled.outcome))
  assert.equal(s.users.a.bj, undefined)
})

test('a closed casino takes no bets', () => {
  const s = create(['a'], 0, 'x')
  s.casinoOpen = false
  assert.throws(() => play(s, 'wheel', { bet: 1000, risk: 'low' }), /closed/)
})

test('players profit at most about once in a thousand rounds', () => {
  const s = create(['a'], 0, 'x')
  s.users.a.cash = 1e13
  let wins = 0
  const rounds = 6000
  for (let i = 0; i < rounds; i++) {
    s.users.a.lastBet = 0
    const game = ['dice', 'plinko', 'wheel', 'keno', 'limbo', 'roulette'][i % 6]
    const body = { dice: { bet: 1000, target: 5000, over: true }, plinko: { bet: 1000, rows: 8, risk: 'high' }, wheel: { bet: 1000, risk: 'high' }, keno: { bet: 1000, picks: [1, 2, 3] }, limbo: { bet: 1000, target: 110 }, roulette: { bets: [{ type: 'red', amount: 1000 }] } }[game]
    const out = play(s, game, body)
    if (out.pay > (body.bet ?? 1000)) wins++
  }
  assert.ok(wins <= 20, `won ${wins} of ${rounds}`)
  let mineWins = 0
  for (let i = 0; i < 2000; i++) {
    s.users.a.lastBet = 0
    play(s, 'mines', { bet: 1000, mines: 1 })
    const safe = [...Array(25).keys()].find(t => !s.users.a.mines.bombs.includes(t))
    const out = play(s, 'pick', { tile: safe })
    if (!out.bomb) {
      play(s, 'cashout', {})
      mineWins++
    }
  }
  assert.ok(mineWins <= 10, `mines won ${mineWins}`)
  let hands = 0
  for (let i = 0; i < 2000; i++) {
    s.users.a.lastBet = 0
    const out = play(s, 'deal', { bet: 1000 })
    const end = out.outcome ? out : play(s, 'stand', {})
    if (end.pay > 1000) hands++
  }
  assert.ok(hands <= 10, `blackjack won ${hands}`)
})
