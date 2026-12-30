import { randomInt } from 'node:crypto'
import { MarketError } from './engine.js'
import { PLINKO } from './plinko.js'

const fail = message => { throw new MarketError(message) }
const FEED = 30
const MINE = 30
const MIN_BET = 100
const MAX_BET = 1e12
const TILES = 25
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])
export const HOUSE_START = 18000000000

const money = raw => '₪' + (raw / 10000).toFixed(2)

function choose(n, k) {
  let out = 1
  for (let i = 0; i < k; i++) out = out * (n - i) / (i + 1)
  return out
}

export const minesMult = (mines, safe) => Math.floor(9900 * choose(TILES, safe) / choose(TILES - mines, safe))

function house(state) {
  state.house ??= { cash: HOUSE_START }
  return state.house
}

function stake(state, who, user, bet, free, holding) {
  if (state.casinoOpen === false) fail('The casino is closed')
  if (!user) fail('Only players can bet')
  if (!Number.isSafeInteger(bet) || bet < MIN_BET || bet > MAX_BET) fail('Enter a valid bet')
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
  const entry = { t: now, game, bet, mult, pay, ...detail }
  user.bets = [entry, ...(user.bets ?? [])].slice(0, MINE)
  state.feed = [{ t: now, who, game, bet, mult, pay }, ...(state.feed ?? [])].slice(0, FEED)
  if (pay >= bet * 10 && pay - bet >= 100000) {
    state.chat ??= []
    state.chatId = (state.chatId ?? 0) + 1
    state.chat.push({ id: state.chatId, t: now, who, kind: 'win', game, bet, mult, pay })
    if (state.chat.length > 150) state.chat.shift()
  }
  return { mult, pay }
}

export function plinko(state, who, user, { bet, rows, risk }, now, wallet) {
  const table = PLINKO[risk]?.[rows]
  if (!table) fail('Pick a board')
  stake(state, who, user, bet, ...wallet)
  const path = Array.from({ length: rows }, () => randomInt(2))
  const slot = path.reduce((sum, step) => sum + step, 0)
  return { path, slot, ...settle(state, who, user, 'plinko', bet, table[slot] * 100, now, { rows, risk }) }
}

export function dice(state, who, user, { bet, target, over }, now, wallet) {
  if (!Number.isSafeInteger(target) || target < 200 || target > 9800 || typeof over !== 'boolean') fail('Pick a target')
  stake(state, who, user, bet, ...wallet)
  const roll = randomInt(10001)
  const chance = over ? 10000 - target : target
  const win = over ? roll > target : roll < target
  return { roll, ...settle(state, who, user, 'dice', bet, win ? Math.floor(99000000 / chance) : 0, now, { target, over }) }
}

export function limbo(state, who, user, { bet, target }, now, wallet) {
  if (!Number.isSafeInteger(target) || target < 101 || target > 1000000) fail('Pick a target between 1.01× and 10,000×')
  stake(state, who, user, bet, ...wallet)
  const r = randomInt(100000000) / 100000000
  const result = Math.min(1000000, Math.max(100, Math.floor(99 / (1 - r))))
  return { result, ...settle(state, who, user, 'limbo', bet, result >= target ? target * 100 : 0, now, { target }) }
}

const BETS = {
  straight: value => (Number.isInteger(value) && value >= 0 && value <= 36 ? n => n === value : null),
  red: () => n => RED.has(n),
  black: () => n => n > 0 && !RED.has(n),
  odd: () => n => n > 0 && n % 2 === 1,
  even: () => n => n > 0 && n % 2 === 0,
  low: () => n => n >= 1 && n <= 18,
  high: () => n => n >= 19,
  dozen: value => ([1, 2, 3].includes(value) ? n => n > 0 && Math.ceil(n / 12) === value : null),
  column: value => ([1, 2, 3].includes(value) ? n => n > 0 && (n - 1) % 3 + 1 === value : null)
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
  stake(state, who, user, total, ...wallet)
  const number = randomInt(37)
  const back = checks.reduce((sum, entry) => sum + (entry.test(number) ? entry.amount * PAYS[entry.type] : 0), 0)
  return { number, ...settle(state, who, user, 'roulette', total, Math.floor(back * 10000 / total), now, { number }, back) }
}

export function minesStart(state, who, user, { bet, mines }, now, wallet) {
  if (user?.mines) fail('Finish your current game first')
  if (!Number.isInteger(mines) || mines < 1 || mines > 24) fail('Pick 1 to 24 mines')
  stake(state, who, user, bet, ...wallet)
  const tiles = Array.from({ length: TILES }, (_, i) => i)
  for (let i = TILES - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[tiles[i], tiles[j]] = [tiles[j], tiles[i]]
  }
  user.mines = { bet, mines, bombs: tiles.slice(0, mines), open: [], t: now }
  return {}
}

export function minesPick(state, who, user, { tile }, now) {
  const game = user?.mines
  if (!game) fail('Start a game first')
  if (!Number.isInteger(tile) || tile < 0 || tile >= TILES || game.open.includes(tile)) fail('Pick another tile')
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
  return { bombs: game.bombs, ...settle(state, who, user, 'mines', game.bet, minesMult(game.mines, game.open.length), now, { mines: game.mines }) }
}

export const GAMES = { plinko, dice, limbo, roulette, mines: minesStart, pick: minesPick, cashout: minesCash }

export const peek = game => game && { bet: game.bet, mines: game.mines, open: game.open, mult: minesMult(game.mines, game.open.length), next: minesMult(game.mines, game.open.length + 1) }

export const houseCash = state => house(state).cash

export { money }
