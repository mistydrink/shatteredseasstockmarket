import { randomInt } from 'node:crypto'
import { announce } from './gram.js'
import { MarketError, bank as house, earn, HOUSE_START } from './engine.js'
import { EDGE, EDGE_MAX, EDGE_MIN, diceMult, kenoTable, limboResult, minesMult as minesPay, plinkoTable, wheelSegments, WHEEL_SIZE } from '../docs/odds.js'

const fail = message => { throw new MarketError(message) }
const FEED = 30
const MINE = 30
const MIN_BET = 100
const MAX_BET = 1e12
const TILES = 25
const DOUBLE_ZERO = 37
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])

export const edgeOf = state => state.edge ?? EDGE
export const minesMult = (mines, safe, edge = EDGE) => minesPay(mines, safe, edge)

export function setEdge(state, edge) {
  if (!Number.isInteger(edge) || edge < EDGE_MIN || edge > EDGE_MAX) fail(`Pick an edge from ${EDGE_MIN / 100}% to ${EDGE_MAX / 100}%`)
  state.edge = edge
}

export const STREAK = 3
const lucky = user => (user.streak ?? 0) < STREAK
const pick = list => list[randomInt(list.length)]

function stake(state, user, bet, free, holding) {
  if (state.casinoOpen === false) fail('The casino is closed')
  if (!user) fail('Only players can bet')
  if (!Number.isSafeInteger(bet) || bet < MIN_BET || bet > MAX_BET) fail('Enter a valid bet')
  if (bet > Math.floor(house(state).cash / 100)) fail('That bet is bigger than the house allows')
  if (bet > free) fail(holding ? 'Your money is tied up in stocks. Sell some to bet more' : 'Not enough cash')
  const now = Date.now()
  if (now - (user.lastBet ?? 0) < 120) fail('Slow down')
  user.lastBet = now
  user.cash -= bet
  house(state).cash += bet
}

function settle(state, who, user, game, bet, mult, now, detail = {}, exact) {
  const bank = house(state)
  const pay = Math.min(exact ?? Math.floor(bet * mult / 10000), bank.cash)
  bank.cash -= pay
  user.cash += pay
  earn(user, 'casino', pay - bet, now)
  user.streak = pay > bet ? (user.streak ?? 0) + 1 : 0
  user.bets = [{ t: now, game, bet, mult, pay, ...detail }, ...(user.bets ?? [])].slice(0, MINE)
  state.feed = [{ t: now, who, game, bet, mult, pay }, ...(state.feed ?? [])].slice(0, FEED)
  if ((pay >= bet * 10 && pay - bet >= 100000) || (who === 'admin' && pay > bet)) announce(state, { t: now, who, kind: 'win', game, bet, mult, pay })
  if (pay >= bet * 10 && pay - bet >= 100000) {
    state.chat ??= []
    state.chatId = (state.chatId ?? 0) + 1
    state.chat.push({ id: state.chatId, t: now, who, kind: 'win', game, bet, mult, pay })
    if (state.chat.length > 150) state.chat.shift()
  }
  return { mult, pay }
}

function busy(user) {
  if (user?.mines) fail('Finish your Mines game first')
  if (user?.bj) fail('Finish your Blackjack hand first')
}

export function plinko(state, who, user, { bet, rows, risk }, now, wallet) {
  const table = plinkoTable(risk, rows, edgeOf(state))
  if (!table) fail('Pick a board')
  stake(state, user, bet, ...wallet)
  const luck = lucky(user)
  let path
  let slot
  for (let tries = 0; tries < 200; tries++) {
    path = Array.from({ length: rows }, () => randomInt(2))
    slot = path.reduce((sum, step) => sum + step, 0)
    if (luck || table[slot] <= 100) break
  }
  if (!luck && table[slot] > 100) {
    slot = table.indexOf(Math.min(...table))
    path = Array.from({ length: rows }, (_, i) => (i < slot ? 1 : 0))
    for (let i = rows - 1; i > 0; i--) {
      const j = randomInt(i + 1)
      ;[path[i], path[j]] = [path[j], path[i]]
    }
  }
  return { path, slot, ...settle(state, who, user, 'plinko', bet, table[slot] * 100, now, { rows, risk }) }
}

export function dice(state, who, user, { bet, target, over }, now, wallet) {
  if (!Number.isSafeInteger(target) || target < 200 || target > 9800 || typeof over !== 'boolean') fail('Pick a target')
  stake(state, user, bet, ...wallet)
  const luck = lucky(user)
  const chance = over ? 10000 - target : target
  const roll = luck ? randomInt(10001) : over ? randomInt(target + 1) : target + randomInt(10001 - target)
  const win = over ? roll > target : roll < target
  return { roll, ...settle(state, who, user, 'dice', bet, win ? diceMult(chance, edgeOf(state)) : 0, now, { target, over }) }
}

export function limbo(state, who, user, { bet, target }, now, wallet) {
  if (!Number.isSafeInteger(target) || target < 101 || target > 1000000) fail('Pick a target between 1.01× and 10,000×')
  stake(state, user, bet, ...wallet)
  let result = limboResult(randomInt(100000000) / 100000000, edgeOf(state))
  if (!lucky(user) && result >= target) result = 100 + randomInt(Math.max(1, target - 100))
  return { result, ...settle(state, who, user, 'limbo', bet, result >= target ? target * 100 : 0, now, { target }) }
}

const real = n => n >= 1 && n <= 36
const BETS = {
  straight: value => (Number.isInteger(value) && value >= 0 && value <= DOUBLE_ZERO ? n => n === value : null),
  red: () => n => RED.has(n),
  black: () => n => real(n) && !RED.has(n),
  odd: () => n => real(n) && n % 2 === 1,
  even: () => n => real(n) && n % 2 === 0,
  low: () => n => n >= 1 && n <= 18,
  high: () => n => n >= 19 && n <= 36,
  dozen: value => ([1, 2, 3].includes(value) ? n => real(n) && Math.ceil(n / 12) === value : null),
  column: value => ([1, 2, 3].includes(value) ? n => real(n) && (n - 1) % 3 + 1 === value : null)
}
const PAYS = { straight: 36, red: 2, black: 2, odd: 2, even: 2, low: 2, high: 2, dozen: 3, column: 3 }

export function roulette(state, who, user, { bets }, now, wallet) {
  if (!Array.isArray(bets) || !bets.length || bets.length > 60) fail('Place a bet')
  const checks = bets.map(entry => {
    const test = BETS[entry?.type]?.(entry.value)
    if (!test || !Number.isSafeInteger(entry.amount) || entry.amount < MIN_BET) fail('Place a valid bet')
    return { ...entry, test }
  })
  const total = checks.reduce((sum, entry) => sum + entry.amount, 0)
  stake(state, user, total, ...wallet)
  const paid = n => checks.reduce((sum, entry) => sum + (entry.test(n) ? entry.amount * PAYS[entry.type] : 0), 0)
  let number = randomInt(38)
  if (!lucky(user) && paid(number) > total) {
    const safe = Array.from({ length: 38 }, (_, n) => n).filter(n => paid(n) <= total)
    number = safe.length ? pick(safe) : Array.from({ length: 38 }, (_, n) => n).sort((a, b) => paid(a) - paid(b))[0]
  }
  const back = paid(number)
  return { number, ...settle(state, who, user, 'roulette', total, Math.floor(back * 10000 / total), now, { number }, back) }
}

export function keno(state, who, user, { bet, picks }, now, wallet) {
  if (!Array.isArray(picks) || picks.length < 1 || picks.length > 10 || new Set(picks).size !== picks.length || !picks.every(n => Number.isInteger(n) && n >= 1 && n <= 40)) fail('Pick 1 to 10 numbers')
  stake(state, user, bet, ...wallet)
  const table = kenoTable(picks.length, edgeOf(state))
  const luck = lucky(user)
  const draw = () => {
    const pool = Array.from({ length: 40 }, (_, i) => i + 1)
    const out = []
    for (let i = 0; i < 10; i++) out.push(pool.splice(randomInt(pool.length), 1)[0])
    return out
  }
  let drawn = draw()
  let hits = picks.filter(n => drawn.includes(n)).length
  for (let tries = 0; !luck && table[hits] > 100 && tries < 200; tries++) {
    drawn = draw()
    hits = picks.filter(n => drawn.includes(n)).length
  }
  if (!luck && table[hits] > 100) {
    const misses = Array.from({ length: 40 }, (_, i) => i + 1).filter(n => !picks.includes(n))
    drawn = []
    while (drawn.length < 10) drawn.push(misses.splice(randomInt(misses.length), 1)[0])
    hits = 0
  }
  return { drawn, hits, ...settle(state, who, user, 'keno', bet, table[hits] * 100, now, { picks: picks.length }) }
}

export function wheel(state, who, user, { bet, risk }, now, wallet) {
  const segments = wheelSegments(risk, edgeOf(state))
  if (!segments) fail('Pick a risk')
  stake(state, user, bet, ...wallet)
  let index = randomInt(WHEEL_SIZE)
  if (!lucky(user) && segments[index] > 100) {
    const low = segments.map((value, i) => [value, i]).filter(([value]) => value <= 100).map(([, i]) => i)
    if (low.length) index = pick(low)
  }
  return { index, ...settle(state, who, user, 'wheel', bet, segments[index] * 100, now, { risk }) }
}

export function minesStart(state, who, user, { bet, mines }, now, wallet) {
  busy(user)
  if (!Number.isInteger(mines) || mines < 1 || mines > 24) fail('Pick 1 to 24 mines')
  stake(state, user, bet, ...wallet)
  const tiles = Array.from({ length: TILES }, (_, i) => i)
  for (let i = TILES - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[tiles[i], tiles[j]] = [tiles[j], tiles[i]]
  }
  user.mines = { bet, mines, bombs: tiles.slice(0, mines), open: [], t: now, edge: edgeOf(state), ...(!lucky(user) && { doomed: true }) }
  return {}
}

export function minesPick(state, who, user, { tile }, now) {
  const game = user?.mines
  if (!game) fail('Start a game first')
  if (!Number.isInteger(tile) || tile < 0 || tile >= TILES || game.open.includes(tile)) fail('Pick another tile')
  if (game.doomed && !game.bombs.includes(tile)) game.bombs[randomInt(game.bombs.length)] = tile
  if (game.bombs.includes(tile)) {
    delete user.mines
    return { tile, bomb: true, bombs: game.bombs, ...settle(state, who, user, 'mines', game.bet, 0, now, { mines: game.mines }) }
  }
  game.open.push(tile)
  if (game.open.length === TILES - game.mines) return { tile, ...minesCash(state, who, user, {}, now) }
  return { tile }
}

export function minesCash(state, who, user, body, now) {
  const game = user?.mines
  if (!game) fail('Start a game first')
  if (!game.open.length) fail('Pick a tile first')
  delete user.mines
  return { bombs: game.bombs, ...settle(state, who, user, 'mines', game.bet, minesPay(game.mines, game.open.length, game.edge ?? EDGE), now, { mines: game.mines }) }
}

export function hand(cards) {
  let value = 0
  let aces = 0
  for (const card of cards) {
    const rank = card % 13
    value += rank === 0 ? 11 : Math.min(10, rank + 1)
    if (rank === 0) aces++
  }
  while (value > 21 && aces) {
    value -= 10
    aces--
  }
  return { value, soft: aces > 0 }
}

function shoe() {
  const cards = Array.from({ length: 312 }, (_, i) => i % 52)
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[cards[i], cards[j]] = [cards[j], cards[i]]
  }
  return cards
}

const card = rank => rank + 13 * randomInt(4)

function beat(up, player) {
  const goal = Math.min(21, Math.max(17, player + 1))
  const ranks = [...Array(13).keys()]
  const search = cards => {
    const now = hand(cards)
    if (now.value > 21) return null
    const stops = now.value > 17 || (now.value === 17 && !now.soft)
    if (cards.length >= 2 && stops) return now.value >= goal ? cards : null
    if (cards.length > 6) return null
    for (const rank of ranks.sort(() => randomInt(3) - 1)) {
      const found = search([...cards, card(rank)])
      if (found) return found
    }
    return null
  }
  return search([up])
}

function finish(state, who, user, now) {
  const game = user.bj
  delete user.bj
  const mine = hand(game.p)
  const natural = mine.value === 21 && game.p.length === 2 && !game.doubled
  if (game.doomed && mine.value <= 21) {
    const rigged = beat(game.d[0], mine.value)
    if (rigged) game.d = rigged
  }
  if (mine.value <= 21 && !natural && !game.doomed) {
    while (true) {
      const dealer = hand(game.d)
      if (dealer.value > 17 || (dealer.value === 17 && !dealer.soft)) break
      game.d.push(game.shoe.pop())
    }
  }
  const dealer = hand(game.d)
  const dealerNatural = dealer.value === 21 && game.d.length === 2
  let mult = 0
  let outcome = 'lose'
  if (mine.value > 21) outcome = 'bust'
  else if (natural && dealerNatural) { mult = 10000; outcome = 'push' }
  else if (natural) { mult = 22000; outcome = 'blackjack' }
  else if (dealerNatural) outcome = 'lose'
  else if (dealer.value > 21 || mine.value > dealer.value) { mult = 20000; outcome = 'win' }
  else if (mine.value === dealer.value) { mult = 10000; outcome = 'push' }
  return { p: game.p, d: game.d, outcome, ...settle(state, who, user, 'blackjack', game.bet, mult, now) }
}

export function bjDeal(state, who, user, { bet }, now, wallet) {
  busy(user)
  stake(state, user, bet, ...wallet)
  const cards = shoe()
  const doomed = !lucky(user)
  const p = [cards.pop()]
  const d = [cards.pop()]
  p.push(cards.pop())
  d.push(cards.pop())
  while (doomed && hand(p).value === 21) p[1] = cards.pop()
  user.bj = { bet, shoe: cards, p, d, t: now, ...(doomed && { doomed: true }) }
  if (hand(p).value === 21 || hand(d).value === 21) return finish(state, who, user, now)
  return {}
}

export function bjHit(state, who, user, body, now) {
  const game = user?.bj
  if (!game) fail('Deal a hand first')
  game.p.push(game.shoe.pop())
  if (hand(game.p).value >= 21) return finish(state, who, user, now)
  return {}
}

export function bjStand(state, who, user, body, now) {
  if (!user?.bj) fail('Deal a hand first')
  return finish(state, who, user, now)
}

export function bjDouble(state, who, user, body, now, [free, holding]) {
  const game = user?.bj
  if (!game) fail('Deal a hand first')
  if (game.p.length !== 2) fail('You can only double on your first two cards')
  user.lastBet = 0
  stake(state, user, game.bet, free, holding)
  game.bet *= 2
  game.doubled = true
  game.p.push(game.shoe.pop())
  return finish(state, who, user, now)
}

export const GAMES = { plinko, dice, limbo, roulette, keno, wheel, mines: minesStart, pick: minesPick, cashout: minesCash, deal: bjDeal, hit: bjHit, stand: bjStand, double: bjDouble }

export const peek = (game, edge = EDGE) => game && { bet: game.bet, mines: game.mines, open: game.open, mult: minesPay(game.mines, game.open.length, game.edge ?? edge), next: minesPay(game.mines, game.open.length + 1, game.edge ?? edge) }

export const peekHand = game => game && { bet: game.bet, p: game.p, d: [game.d[0]], value: hand(game.p).value }

export const houseCash = state => house(state).cash

export { HOUSE_START }
