import { announce } from './gram.js'
import { MarketError, bank, record, tied, totals } from './engine.js'

export const CUT = 500
const MARKETS = 60
const NEWS = 150

const fail = message => {
  throw new MarketError(message)
}

const words = (value, max, what) => {
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : ''
  if (!text) fail(`Write the ${what}`)
  if (text.length > max) fail(`Keep the ${what} under ${max} characters`)
  return text
}

export function ask(state, { question, options, closes }, now) {
  const q = words(question, 140, 'question')
  if (!Array.isArray(options) || options.length < 2 || options.length > 6) fail('Give 2 to 6 answers')
  const list = options.map(option => words(option, 40, 'answer'))
  if (new Set(list.map(option => option.toLowerCase())).size !== list.length) fail('Answers must be different')
  if (closes !== undefined && closes !== null && (!Number.isSafeInteger(closes) || closes < now + 60000)) fail('Pick a closing time at least a minute away')
  state.markets ??= []
  state.marketId = (state.marketId ?? 0) + 1
  state.markets.push({ id: state.marketId, t: now, q, options: list, pool: list.map(() => 0), bets: [], status: 'open', ...(closes && { closes }) })
  if (state.markets.length > MARKETS) {
    const old = state.markets.findIndex(market => market.status === 'settled' || market.status === 'void')
    if (old >= 0) state.markets.splice(old, 1)
  }
  announce(state, { t: now, who: 'admin', kind: 'market', market: state.marketId, text: q })
}

const open = (state, id) => {
  const market = state.markets?.find(item => item.id === id)
  if (!market) fail('That prediction is gone')
  return market
}

export function lockDue(state, now) {
  for (const market of state.markets ?? []) if (market.status === 'open' && market.closes && market.closes <= now) market.status = 'locked'
}

export function stake(state, who, { id, option, amount }, now) {
  const market = open(state, id)
  lockDue(state, now)
  if (market.status !== 'open') fail('Betting on that is closed')
  if (!Number.isInteger(option) || option < 0 || option >= market.options.length) fail('Pick an answer')
  if (!Number.isSafeInteger(amount) || amount < 100) fail('Enter a valid amount')
  const user = state.users[who]
  if (amount > totals(state, user).free) fail(tied(state, user, amount))
  if (market.bets.some(bet => bet.who === who && bet.option !== option)) fail('You already picked another answer')
  user.cash -= amount
  market.pool[option] += amount
  const mine = market.bets.find(bet => bet.who === who)
  if (mine) mine.amount += amount
  else market.bets.push({ who, option, amount, t: now })
  record(user, { t: now, side: 'predicted', stock: null, qty: null, price: null, gain: -amount, market: id, option })
}

export function lock(state, { id }) {
  const market = open(state, id)
  if (market.status !== 'open') fail('That is not open')
  market.status = 'locked'
}

export function settle(state, { id, option }, now) {
  const market = open(state, id)
  if (market.status === 'settled' || market.status === 'void') fail('That is already done')
  if (!Number.isInteger(option) || option < 0 || option >= market.options.length) fail('Pick the answer that won')
  const total = market.pool.reduce((a, b) => a + b, 0)
  const winners = market.bets.filter(bet => bet.option === option)
  const backed = market.pool[option]
  const house = bank(state)
  if (!backed) return refund(state, market, now, option)
  const prize = total - Math.floor((total - backed) * CUT / 10000)
  house.cash += total - prize
  let paid = 0
  winners.forEach((bet, i) => {
    const pay = i === winners.length - 1 ? prize - paid : Math.floor(prize * bet.amount / backed)
    paid += pay
    state.users[bet.who].cash += pay
    record(state.users[bet.who], { t: now, side: 'predicted won', stock: null, qty: null, price: null, gain: pay, market: id, option })
  })
  market.status = 'settled'
  market.winner = option
  announce(state, { t: now, who: 'admin', kind: 'settled', market: id, text: market.q, answer: market.options[option] })
}

function refund(state, market, now, option) {
  for (const bet of market.bets) {
    state.users[bet.who].cash += bet.amount
    record(state.users[bet.who], { t: now, side: 'refunded', stock: null, qty: null, price: null, gain: bet.amount, market: market.id })
  }
  market.status = option === undefined ? 'void' : 'settled'
  if (option !== undefined) market.winner = option
}

export function cancel(state, { id }, now) {
  const market = open(state, id)
  if (market.status === 'settled' || market.status === 'void') fail('That is already done')
  refund(state, market, now)
}

export function headline(state, stock, text, from, to, now) {
  if (text === undefined || text === null || text === '') return
  const line = words(text, 120, 'headline')
  state.news ??= []
  state.newsId = (state.newsId ?? 0) + 1
  state.news.push({ id: state.newsId, t: now, stock, text: line, from, to })
  if (state.news.length > NEWS) state.news.shift()
  announce(state, { t: now, who: 'admin', kind: 'news', stock, text: line, from, to })
}
