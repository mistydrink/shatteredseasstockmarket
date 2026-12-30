import test from 'node:test'
import assert from 'node:assert/strict'
import { create, order, totals } from './helpers.js'
import { GAMES, minesMult } from '../lib/casino.js'
import { PLINKO } from '../lib/plinko.js'

const play = (s, game, body, who = 'a') => {
  s.users[who].lastBet = 0
  return GAMES[game](s, who, s.users[who], body, 1, [totals(s, s.users[who]).free, Object.keys(s.users[who].pos).length > 0])
}

test('the house starts with 1.8 million and money only moves between it and players', () => {
  const s = create(['a', 'b'], 0, 'x')
  const start = 2000000 + 18000000000
  for (let i = 0; i < 300; i++) {
    play(s, 'plinko', { bet: 1000, rows: 16, risk: 'high' })
    play(s, 'dice', { bet: 1000, target: 5000, over: true })
    play(s, 'limbo', { bet: 1000, target: 200 })
    play(s, 'roulette', { bets: [{ type: 'red', amount: 500 }, { type: 'straight', value: 17, amount: 500 }] })
  }
  assert.equal(s.users.a.cash + s.users.b.cash + s.house.cash, start)
  assert.equal(s.users.a.bets.length, 30)
  assert.equal(s.feed.length, 30)
})

test('every plinko board returns close to 99%', () => {
  for (const [risk, boards] of Object.entries(PLINKO)) {
    for (const [rows, table] of Object.entries(boards)) {
      let rtp = 0
      for (let k = 0; k <= rows; k++) {
        let c = 1
        for (let i = 0; i < k; i++) c = c * (rows - i) / (i + 1)
        rtp += c / 2 ** rows * table[k] / 100
      }
      assert.ok(rtp <= 0.99 + 1e-9 && rtp > 0.985, `${risk} ${rows} ${rtp}`)
    }
  }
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
  assert.throws(() => play(s, 'mines', { bet: 10000, mines: 3 }), /Finish/)
  const safe = [...Array(25).keys()].filter(i => !s.users.a.mines.bombs.includes(i))
  play(s, 'pick', { tile: safe[0] })
  play(s, 'pick', { tile: safe[1] })
  const done = play(s, 'cashout', {})
  assert.equal(done.mult, minesMult(3, 2))
  assert.equal(done.pay, Math.floor(10000 * minesMult(3, 2) / 10000))
  play(s, 'mines', { bet: 10000, mines: 3 })
  const lost = play(s, 'pick', { tile: s.users.a.mines.bombs[0] })
  assert.equal(lost.bomb, true)
  assert.equal(lost.pay, 0)
  assert.equal(s.users.a.mines, undefined)
})

test('roulette pays 35 to 1 on a number and the house never goes negative', () => {
  const s = create(['a'], 0, 'x')
  s.house = { cash: 5000 }
  const out = play(s, 'roulette', { bets: Array.from({ length: 37 }, (_, value) => ({ type: 'straight', value, amount: 100 })) })
  assert.equal(out.pay, Math.min(3600, 5000 + 3700))
  assert.ok(s.house.cash >= 0)
  assert.throws(() => play(s, 'roulette', { bets: [{ type: 'straight', value: 37, amount: 100 }] }), /valid bet/)
})

test('a closed casino takes no bets', () => {
  const s = create(['a'], 0, 'x')
  s.casinoOpen = false
  assert.throws(() => play(s, 'limbo', { bet: 1000, target: 200 }), /closed/)
})
