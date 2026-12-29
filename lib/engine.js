import { PAST } from './past.js'
import { BAILOUT, BOOST_RATE, STOCKS, START_PRICE, START_CASH } from './roster.js'

const HISTORY = 5000
const LOG = 60
const PICTURE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const PICTURE_SIZE = 16000
const MAX_PRICE = 100000000
const MAX_CASH = 1e13
const MAX_QTY = 1e9

export class MarketError extends Error {}

const fail = message => { throw new MarketError(message) }
const money = cents => '₪' + (cents / 100).toFixed(2)

export function ensure(state, players, now) {
  let changed = false
  for (const { id } of STOCKS) {
    if (state.stocks[id]) continue
    const hist = PAST[id]?.map(point => [...point]) ?? [[now, START_PRICE]]
    state.stocks[id] = { price: hist.at(-1)[1], hist }
    changed = true
  }
  for (const id of players) {
    if (state.users[id]) continue
    state.users[id] = { cash: START_CASH, pos: {}, log: [] }
    changed = true
  }
  return changed
}

export const create = (players, now, secret) => {
  const state = { open: true, secret, stocks: {}, users: {} }
  ensure(state, players, now)
  return state
}

export function totals(state, user) {
  let long = 0
  let short = 0
  for (const [id, { q }] of Object.entries(user.pos)) {
    const value = q * state.stocks[id].price
    if (q > 0) long += value
    else short -= value
  }
  return { equity: user.cash + long - short, free: user.cash - 2 * short, short }
}

export function left(state, stock) {
  const supply = STOCKS.find(item => item.id === stock)?.supply
  if (supply === undefined) return Infinity
  return Object.values(state.users).reduce((rest, user) => rest - Math.max(0, user.pos[stock]?.q ?? 0), supply)
}

export const broke = (state, user) => totals(state, user).equity < BAILOUT.below

function record(user, entry) {
  user.log.unshift(entry)
  user.log.length = Math.min(user.log.length, LOG)
}

function reduce(user, id, units, price) {
  const pos = user.pos[id]
  const held = Math.abs(pos.q)
  const basis = units === held ? pos.basis : Math.round(pos.basis * units / held)
  const value = units * price
  const gain = pos.q > 0 ? value - basis : basis - value
  user.cash += pos.q > 0 ? value : -value
  pos.q += pos.q > 0 ? -units : units
  pos.basis -= basis
  if (!pos.q) delete user.pos[id]
  return gain
}

export function trade(state, userId, { side, stock, qty, price }, now) {
  const user = state.users[userId]
  const item = Object.hasOwn(state.stocks, stock) ? state.stocks[stock] : null
  if (!user) fail('No trading account')
  if (!item) fail('Unknown stock')
  if (!state.open) fail('Market is closed')
  if (!Number.isSafeInteger(qty) || qty <= 0 || qty > MAX_QTY) fail('Enter a valid amount')
  if (item.price <= 0) fail('This stock is at zero')
  if (price !== item.price) fail(`Price moved to ${money(item.price)}`)

  const pos = user.pos[stock]
  const held = pos?.q ?? 0
  const value = qty * item.price
  let gain = null

  if (side === 'buy' || side === 'short') {
    if (side === 'buy' && held < 0) fail('Cover your short first')
    if (side === 'short' && held > 0) fail('Sell your units first')
    if (value > totals(state, user).free) fail('Not enough cash')
    if (side === 'buy' && qty > left(state, stock)) fail('Not enough shares left')
    const next = pos ?? (user.pos[stock] = { q: 0, basis: 0 })
    const sign = side === 'buy' ? 1 : -1
    next.q += sign * qty
    next.basis += value
    user.cash -= sign * value
  } else if (side === 'sell') {
    if (held < qty) fail('Not enough units')
    gain = reduce(user, stock, qty, item.price)
  } else if (side === 'cover') {
    if (-held < qty) fail('Not enough units')
    if (user.cash < value) fail('Not enough cash')
    gain = reduce(user, stock, qty, item.price)
  } else fail('Unknown order')

  record(user, { t: now, side, stock, qty, price: item.price, gain })
}

function liquidate(state, now) {
  for (const user of Object.values(state.users)) {
    const { equity, short } = totals(state, user)
    if (!short || equity > 0) continue
    for (const [id, { q }] of Object.entries(user.pos)) {
      const price = state.stocks[id].price
      const gain = reduce(user, id, Math.abs(q), price)
      record(user, { t: now, side: 'liquidated', stock: id, qty: Math.abs(q), price, gain })
    }
    user.cash = Math.max(0, user.cash)
  }
}

export function setPrice(state, stock, price, now) {
  const item = Object.hasOwn(state.stocks, stock) ? state.stocks[stock] : null
  if (!item) fail('Unknown stock')
  if (!Number.isSafeInteger(price) || price < 0 || price > MAX_PRICE) fail('Enter a valid price')
  if (price === item.price) return
  item.price = price
  item.hist.push([now, price])
  if (item.hist.length > HISTORY) item.hist.splice(0, item.hist.length - HISTORY)
  liquidate(state, now)
}

export function boost(state, userId, { amount, price }, now) {
  const user = state.users[userId]
  const item = Object.hasOwn(state.stocks, userId) ? state.stocks[userId] : null
  if (!user || !item) fail('You have no stock')
  if (!state.open) fail('Market is closed')
  const rate = BOOST_RATE * 100
  if (!Number.isSafeInteger(amount) || amount < rate) fail('Enter a valid amount')
  if (amount % rate) fail(`Use steps of ${money(BOOST_RATE)}`)
  if (price !== item.price) fail(`Price moved to ${money(item.price)}`)
  if (amount > totals(state, user).free) fail('Not enough cash')
  const next = item.price + amount / rate
  if (next > MAX_PRICE) fail('Price is too high')
  user.cash -= amount
  record(user, { t: now, side: 'boost', stock: userId, qty: null, price: next, gain: -amount })
  setPrice(state, userId, next, now)
}

export function bailout(state, userId, now) {
  const user = state.users[userId]
  const { stock, upTo } = BAILOUT
  const { price } = state.stocks[stock]
  if (!state.open) fail('Market is closed')
  if (!broke(state, user)) fail('You are not broke')
  if (price <= 0) fail('This stock is at zero')
  if (user.pos[stock]?.q < 0) fail('Cover your short first')
  const qty = Math.min(left(state, stock), Math.floor((upTo - totals(state, user).equity) / price))
  if (qty <= 0) fail('No shares left')
  const pos = user.pos[stock] ?? (user.pos[stock] = { q: 0, basis: 0 })
  pos.q += qty
  pos.basis += qty * price
  record(user, { t: now, side: 'bailout', stock, qty, price, gain: null })
}

export function setPicture(state, userId, picture, now) {
  const user = state.users[userId]
  if (picture === null) {
    delete user.picture
    return
  }
  if (typeof picture !== 'string' || picture.length > PICTURE_SIZE || !PICTURE.test(picture)) fail('That picture does not work')
  user.picture = { v: now, data: picture }
}

export const trades = (state, players) => players
  .flatMap(who => state.users[who].log.map(({ t, side, stock, qty, price }) => ({ t, who, side, stock, qty, price })))
  .sort((a, b) => a.t - b.t)

const COMPANY = /^[\p{L}\p{N}][\p{L}\p{N} .,'&!?-]*$/u

export function setCompany(state, userId, name) {
  const item = Object.hasOwn(state.stocks, userId) ? state.stocks[userId] : null
  if (!item) fail('You have no stock')
  const next = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  if (!next || next.length > 32 || !COMPANY.test(next)) fail('Use up to 32 letters, numbers and basic punctuation')
  item.name = next
}

export function setOpen(state, open) {
  if (typeof open !== 'boolean') fail('Invalid market state')
  state.open = open
}

export function moveCash(state, userId, amount) {
  const user = Object.hasOwn(state.users, userId) ? state.users[userId] : null
  if (!user) fail('Unknown player')
  if (!Number.isSafeInteger(amount) || !amount || Math.abs(amount) > MAX_CASH) fail('Enter a valid amount')
  const { free } = totals(state, user)
  if (amount < 0 && free + amount < 0) fail(`Only ${money(Math.max(0, Math.floor(free / 100)))} can be removed`)
  if (user.cash + amount > MAX_CASH) fail('Balance is too high')
  user.cash += amount
}
