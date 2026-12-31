import test from 'node:test'
import assert from 'node:assert/strict'
import { create } from '../lib/engine.js'
import { GAMES } from '../lib/casino.js'
import { setRig, forced } from '../lib/rig.js'
import { best, compare, hand } from '../lib/cards.js'

const ids = ['a', 'b', 'admin']
const fresh = () => {
  const s = create(['a', 'b'], 0, 'x')
  s.users.a.cash = 1e12
  return s
}
const play = (s, game, body, who = 'a') => {
  s.users[who].lastBet = 0
  return GAMES[game](s, who, s.users[who], body, 1, [s.users[who].cash, false])
}
const BODIES = {
  dice: { bet: 1000, target: 5000, over: true },
  plinko: { bet: 1000, rows: 8, risk: 'high' },
  wheel: { bet: 1000, risk: 'high' },
  keno: { bet: 1000, picks: [1, 2, 3, 4] },
  limbo: { bet: 1000, target: 300 },
  roulette: { bets: [{ type: 'red', amount: 1000 }] }
}

for (const mode of ['win', 'lose']) {
  test(`every game can be forced to ${mode}`, () => {
    const s = fresh()
    setRig(s, { who: 'a', mode }, ids)
    for (const [game, body] of Object.entries(BODIES)) {
      for (let i = 0; i < 40; i++) {
        const out = play(s, game, body)
        assert.equal(out.pay > 1000, mode === 'win', `${game} ${mode} ${out.pay}`)
      }
    }
    for (let i = 0; i < 40; i++) {
      play(s, 'mines', { bet: 1000, mines: 20 })
      const out = play(s, 'pick', { tile: i % 25 })
      assert.equal(Boolean(out.bomb), mode === 'lose')
      if (!out.bomb) play(s, 'cashout', {})
    }
    for (let i = 0; i < 60; i++) {
      const dealt = play(s, 'deal', { bet: 1000 })
      const out = dealt.outcome ? dealt : play(s, 'stand', {})
      assert.equal(out.pay > 1000, mode === 'win', `blackjack ${mode} ${out.outcome} ${hand(out.p).value} ${hand(out.d).value}`)
    }
  })
}

test('rigging a few bets, everyone, or nobody', () => {
  const s = fresh()
  setRig(s, { who: 'a', mode: 'lose', bets: 2 }, ids)
  assert.equal(forced(s, 'a'), 'lose')
  assert.equal(forced(s, 'a'), 'lose')
  assert.equal(forced(s, 'a'), null)
  setRig(s, { who: 'all', mode: 'win' }, ids)
  assert.equal(forced(s, 'b'), 'win')
  setRig(s, { who: 'b', mode: 'lose' }, ids)
  assert.equal(forced(s, 'b'), 'lose')
  setRig(s, { who: 'b', mode: null }, ids)
  setRig(s, { who: 'all', mode: null }, ids)
  assert.equal(forced(s, 'b'), null)
  assert.throws(() => setRig(s, { who: 'zz', mode: 'win' }, ids), /player/)
})

test('poker hands rank correctly', () => {
  const card = (r, suit) => r + 13 * suit
  const royal = best([card(0, 0), card(12, 0), card(11, 0), card(10, 0), card(9, 0), card(1, 1), card(2, 2)])
  const quads = best([card(5, 0), card(5, 1), card(5, 2), card(5, 3), card(1, 0), card(2, 1), card(3, 2)])
  const wheel = best([card(0, 0), card(1, 1), card(2, 2), card(3, 3), card(4, 0), card(9, 1), card(10, 2)])
  const pair = best([card(4, 0), card(4, 1), card(8, 2), card(10, 3), card(12, 0), card(1, 1), card(2, 2)])
  assert.equal(royal[0], 8)
  assert.equal(quads[0], 7)
  assert.deepEqual(wheel.slice(0, 2), [4, 5])
  assert.ok(compare(royal, quads) > 0 && compare(quads, wheel) > 0 && compare(wheel, pair) > 0)
})

test('hand names work before and after the flop', async () => {
  const { handRank } = await import('../lib/cards.js')
  const { EXAMPLES } = await import('../docs/hands.js')
  EXAMPLES.forEach((cards, i) => assert.equal(handRank(cards), i))
  assert.equal(handRank([0, 13]), 1)
  assert.equal(handRank([0, 14]), 0)
})
