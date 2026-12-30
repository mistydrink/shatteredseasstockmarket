import { PAST } from './past.js'
import { announce } from './gram.js'
import { BAILOUT, BOOST_RATE, STOCKS, START_PRICE, START_CASH } from './roster.js'

const HISTORY = 5000
const LOG = 60
const PICTURE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const PICTURE_SIZE = 16000
export const MAX_PRICE = 100000000
const BAILOUT_WAIT = 864e5
const MAX_CASH = 1e13
const MAX_QTY = 1e9
const ORDERS = 20
const BIG_TRADE = 300000
const CHAT = 150
const NOTES = 40
const SIDES = ['buy', 'sell', 'short', 'cover']
const KINDS = ['level', 'arrow', 'text']

export class MarketError extends Error {}

const fail = message => { throw new MarketError(message) }
const money = cents => '₪' + (cents / 100).toFixed(2)
export const HOUSE_START = 18000000000

export const ADMIN_START = 1000000000

export function openWallet(state, id) {
  if (state.users[id]) return false
  const house = bank(state)
  const cash = Math.min(ADMIN_START, house.cash)
  house.cash -= cash
  state.users[id] = { cash, pos: {}, log: [] }
  return true
}

export const SECRET_RATE = 500
export const SECRET_MIN = 100

export const secretFee = value => Math.max(SECRET_MIN, Math.ceil(value * SECRET_RATE / 10000))

export function hide(state, user, userId, value, spend, now, other) {
  const fee = secretFee(value)
  if (spend + fee > totals(state, user).free) fail(`Keeping it private costs ${(fee / 10000).toFixed(2)} more than you have free`)
  user.cash -= fee
  bank(state).cash += fee
  record(user, { t: now, side: 'hid', stock: null, qty: null, price: null, gain: -fee, other, secret: true })
}

export function bank(state) {
  state.house ??= { cash: HOUSE_START }
  return state.house
}

function words(value, max, what) {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') fail(`Enter a valid ${what}`)
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  if (text.length > max) fail(`Keep your ${what} under ${max} characters`)
  return text
}

function say(state, entry) {
  state.chat ??= []
  state.chatId = (state.chatId ?? 0) + 1
  state.chat.push({ id: state.chatId, ...entry })
  if (state.chat.length > CHAT) state.chat.splice(0, state.chat.length - CHAT)
}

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

const CURVE = 400
const EARNS = new Set(['sell', 'cover', 'liquidated', 'gave'])

export function earned(user) {
  if (!user.earn) {
    const stock = user.log.filter(entry => EARNS.has(entry.side) && typeof entry.gain === 'number').reduce((sum, entry) => sum + entry.gain, 0)
    const casino = (user.bets ?? []).reduce((sum, entry) => sum + entry.pay - entry.bet, 0)
    const best = { stock: Math.max(0, ...user.log.filter(entry => EARNS.has(entry.side) && typeof entry.gain === 'number').map(entry => entry.gain)), casino: Math.max(0, ...(user.bets ?? []).map(entry => entry.pay - entry.bet)) }
    user.earn = { stock, casino, best, curve: [[Math.min(...user.log.map(entry => entry.t), ...(user.bets ?? []).map(entry => entry.t), Date.now()), stock, casino]] }
  }
  return user.earn
}

export function earn(user, kind, amount, now) {
  const tally = earned(user)
  tally[kind] += amount
  tally.best ??= { stock: 0, casino: 0 }
  if (amount > tally.best[kind]) tally.best[kind] = amount
  tally.curve.push([now, tally.stock, tally.casino])
  if (tally.curve.length > CURVE) tally.curve.splice(0, tally.curve.length - CURVE)
}

export function record(user, entry) {
  earned(user)
  user.log.unshift(entry)
  user.log.length = Math.min(user.log.length, LOG)
  if (EARNS.has(entry.side) && typeof entry.gain === 'number') earn(user, 'stock', entry.gain, entry.t)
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

export function trade(state, userId, { side, stock, qty, price, thesis }, now, auto = false) {
  const reason = words(thesis, 280, 'thesis')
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

  record(user, { t: now, side, stock, qty, price: item.price, gain, ...(reason && { thesis: reason }), ...(auto && { auto }) })
  if (user.tax?.left > 0) {
    user.tax.left -= 1
    if (gain > 0) {
      const cut = Math.floor(gain * user.tax.rate / 10000)
      user.cash -= cut
      bank(state).cash += cut
      record(user, { t: now, side: 'taxed', stock, qty: null, price: null, gain: -cut })
    }
    if (!user.tax.left) delete user.tax
  }
  if (reason) say(state, { t: now, who: userId, kind: 'trade', side, stock, qty, price: item.price, text: reason })
  if (reason || value >= BIG_TRADE) announce(state, { t: now, who: userId, kind: reason ? 'thesis' : 'trade', side, stock, qty, price: item.price, ...(reason && { text: reason }) })
}

export function placeOrder(state, userId, { side, stock, qty, at, thesis }, now) {
  const user = state.users[userId]
  const item = Object.hasOwn(state.stocks, stock) ? state.stocks[stock] : null
  if (!user) fail('No trading account')
  if (!item) fail('Unknown stock')
  if (!SIDES.includes(side)) fail('Unknown order')
  if (!Number.isSafeInteger(qty) || qty <= 0 || qty > MAX_QTY) fail('Enter a valid amount')
  if (!Number.isSafeInteger(at) || at <= 0 || at > MAX_PRICE) fail('Enter a valid trigger price')
  if (at === item.price) fail('Pick a price above or below the current one')
  const held = user.pos[stock]?.q ?? 0
  if (side === 'sell' && held <= 0) fail('You have no shares to sell')
  if (side === 'cover' && held >= 0) fail('You have no short to cover')
  user.orders ??= []
  if (user.orders.length >= ORDERS) fail(`You can have ${ORDERS} orders at once`)
  const reason = words(thesis, 280, 'thesis')
  user.lastOrder = Math.max(now, (user.lastOrder ?? 0) + 1)
  user.orders.push({ id: user.lastOrder, t: now, side, stock, qty, at, dir: at < item.price ? 'below' : 'above', ...(reason && { thesis: reason }) })
}

export function cancelOrder(state, userId, id) {
  const user = state.users[userId]
  const index = user?.orders?.findIndex(order => order.id === id) ?? -1
  if (index < 0) fail('That order is gone')
  user.orders.splice(index, 1)
}

function fire(state, now) {
  if (!state.open) return
  for (const [who, user] of Object.entries(state.users)) {
    if (!user.orders?.length) continue
    const due = user.orders.filter(order => {
      const { price } = state.stocks[order.stock]
      return order.dir === 'below' ? price <= order.at : price >= order.at
    })
    if (!due.length) continue
    user.orders = user.orders.filter(order => !due.includes(order))
    for (const order of due) {
      const item = state.stocks[order.stock]
      const held = Math.abs(user.pos[order.stock]?.q ?? 0)
      const qty = order.side === 'sell' || order.side === 'cover' ? Math.min(order.qty, held) : order.qty
      try {
        if (!qty) fail('Nothing left')
        trade(state, who, { side: order.side, stock: order.stock, qty, price: item.price, thesis: order.thesis }, now, true)
      } catch (error) {
        if (!(error instanceof MarketError)) throw error
        record(user, { t: now, side: 'missed', stock: order.stock, qty: order.qty, price: item.price, gain: null, why: error.message, order: order.side })
      }
    }
  }
}

const OFFERS = 20
export const tied = (state, user, amount) => (Object.keys(user.pos).length && totals(state, user).equity >= amount ? 'Your money is tied up in stocks. Sell some to free it up' : 'Not enough cash')

export function sendMoney(state, from, { to, amount, note, secret }, now) {
  const user = state.users[from]
  const target = Object.hasOwn(state.users, to) && to !== from ? state.users[to] : null
  if (!user) fail('No trading account')
  if (!target) fail('Pick someone to send to')
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > MAX_CASH) fail('Enter a valid amount')
  if (amount > totals(state, user).free) fail(tied(state, user, amount))
  const text = words(note, 80, 'note')
  const hidden = secret === true
  if (hidden) hide(state, user, from, amount, amount, now, to)
  user.cash -= amount
  target.cash += amount
  record(user, { t: now, side: 'sent', stock: null, qty: null, price: null, gain: -amount, other: to, ...(text && { note: text }), ...(hidden && { secret: true }) })
  record(target, { t: now, side: 'received', stock: null, qty: null, price: null, gain: amount, other: from, ...(text && { note: text }), ...(hidden && { secret: true }) })
}

export function offer(state, from, { to, stock, qty, total, secret }, now) {
  const user = state.users[from]
  if (!user) fail('No trading account')
  if (!Object.hasOwn(state.users, to) || to === from) fail('Pick someone to trade with')
  if (!Object.hasOwn(state.stocks, stock)) fail('Unknown stock')
  if (!Number.isSafeInteger(qty) || qty <= 0 || qty > MAX_QTY) fail('Enter a valid amount')
  if (!Number.isSafeInteger(total) || total < 0 || total > MAX_CASH) fail('Enter a valid price')
  if ((user.pos[stock]?.q ?? 0) < qty) fail('You do not own that many shares')
  state.offers ??= []
  if (state.offers.filter(entry => entry.from === from).length >= OFFERS) fail(`You can have ${OFFERS} offers out at once`)
  const hidden = secret === true
  if (hidden) hide(state, user, from, Math.max(total, Math.round(qty * state.stocks[stock].price / 100) * 100), 0, now, to)
  state.offerId = (state.offerId ?? 0) + 1
  state.offers.push({ id: state.offerId, t: now, from, to, stock, qty, total, ...(hidden && { secret: true }) })
}

export function answer(state, who, { id, accept }, now) {
  const index = state.offers?.findIndex(entry => entry.id === id) ?? -1
  if (index < 0) fail('That offer is gone')
  const deal = state.offers[index]
  if (who !== deal.to && who !== deal.from) fail('That offer is not yours')
  if (!accept || who === deal.from) return void state.offers.splice(index, 1)
  if (deal.kind === 'loan') {
    if (who !== deal.to) return void state.offers.splice(index, 1)
    loanAccept(state, deal, now)
    return void state.offers.splice(state.offers.indexOf(deal), 1)
  }
  const seller = state.users[deal.from]
  const buyer = state.users[deal.to]
  if ((seller.pos[deal.stock]?.q ?? 0) < deal.qty) {
    state.offers.splice(index, 1)
    fail('They no longer own those shares')
  }
  if ((buyer.pos[deal.stock]?.q ?? 0) < 0) fail('Cover your short first')
  if (deal.total > totals(state, buyer).free) fail(tied(state, buyer, deal.total))
  state.offers.splice(index, 1)
  const gain = reduce(seller, deal.stock, deal.qty, 0)
  seller.cash += deal.total
  buyer.cash -= deal.total
  const pos = buyer.pos[deal.stock] ?? (buyer.pos[deal.stock] = { q: 0, basis: 0 })
  pos.q += deal.qty
  pos.basis += deal.total
  const price = Math.round(deal.total / deal.qty)
  const hidden = deal.secret && { secret: true }
  record(seller, { t: now, side: 'gave', stock: deal.stock, qty: deal.qty, price, gain: gain + deal.total, other: deal.to, ...hidden })
  record(buyer, { t: now, side: 'got', stock: deal.stock, qty: deal.qty, price, gain: null, other: deal.from, ...hidden })
  if (!deal.secret) announce(state, { t: now, who: deal.from, kind: 'deal', other: deal.to, stock: deal.stock, qty: deal.qty, total: deal.total })
  for (const other of state.offers.filter(entry => entry.from === deal.from && entry.stock === deal.stock)) {
    if ((seller.pos[deal.stock]?.q ?? 0) < other.qty) state.offers.splice(state.offers.indexOf(other), 1)
  }
}

export function chat(state, who, text, now) {
  const message = words(text, 300, 'message')
  if (!message) fail('Write something first')
  const last = state.chat?.findLast(entry => entry.who === who && entry.kind === 'text')
  if (last && now - last.t < 1000) fail('Slow down')
  say(state, { t: now, who, kind: 'text', text: message })
}

export function draw(state, who, { stock, note }, now) {
  if (!Object.hasOwn(state.stocks, stock)) fail('Unknown stock')
  if (!note || typeof note !== 'object' || !KINDS.includes(note.kind)) fail('Unknown marker')
  const time = value => (Number.isSafeInteger(value) && value > 0 && value < 1e14 ? value : fail('Invalid marker'))
  const level = value => (Number.isSafeInteger(value) && value >= 0 && value <= MAX_PRICE ? value : fail('Invalid marker'))
  const next = { kind: note.kind, t1: time(note.t1), p1: level(note.p1) }
  if (note.kind === 'arrow') Object.assign(next, { t2: time(note.t2), p2: level(note.p2) })
  if (note.kind === 'text') {
    next.text = words(note.text, 40, 'note')
    if (!next.text) fail('Write something first')
  }
  state.notes ??= {}
  const mine = (state.notes[who] ??= {})
  const list = (mine[stock] ??= [])
  if (list.length >= NOTES) fail(`You can have ${NOTES} markers on a stock`)
  next.id = Math.max(now, (list.at(-1)?.id ?? 0) + 1)
  list.push(next)
}

export function erase(state, who, { stock, id }) {
  const list = state.notes?.[who]?.[stock]
  if (!list) return
  if (id === 'all') return void delete state.notes[who][stock]
  const index = list.findIndex(note => note.id === id)
  if (index >= 0) list.splice(index, 1)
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
  fire(state, now)
  liquidate(state, now)
}

let rampTo = setPrice
export const useRamp = fn => { rampTo = fn }
let loanAccept = () => fail('Loans are off')
export const useLoans = fn => { loanAccept = fn }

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
  bank(state).cash += amount
  record(user, { t: now, side: 'boost', stock: userId, qty: null, price: next, gain: -amount })
  rampTo(state, userId, next, now)
}

export function bailout(state, userId, now) {
  const user = state.users[userId]
  const { stock, upTo } = BAILOUT
  const { price } = state.stocks[stock]
  if (!state.open) fail('Market is closed')
  if (!broke(state, user)) fail('You are not broke')
  if ((state.loans ?? []).some(loan => loan.borrower === userId && loan.defaulted)) fail('Pay off your overdue loan first')
  if (user.bailedOut !== undefined && now - user.bailedOut < BAILOUT_WAIT) fail('You can get one bailout a day')
  if (price <= 0) fail('This stock is at zero')
  if (user.pos[stock]?.q < 0) fail('Cover your short first')
  const qty = Math.min(left(state, stock), Math.floor((upTo - Math.max(0, totals(state, user).equity)) / price))
  if (qty <= 0) fail('No shares left')
  const pos = user.pos[stock] ?? (user.pos[stock] = { q: 0, basis: 0 })
  pos.q += qty
  pos.basis += qty * price
  user.bailedOut = now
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

export const trades = (state, players, viewer) => players
  .flatMap(who => state.users[who].log.filter(entry => SIDES.includes(entry.side) || ['liquidated', 'boost', 'bailout', 'gave'].includes(entry.side)).filter(entry => !entry.secret || who === viewer || entry.other === viewer).map(({ t, side, stock, qty, price, thesis, other }) => ({ t, who, side, stock, qty, price, ...(thesis && { thesis }), ...(other && { other }) })))
  .sort((a, b) => a.t - b.t)

const COMPANY = /^[\p{L}\p{N}][\p{L}\p{N} .,'&!?-]*$/u

export function setCompany(state, userId, name) {
  const item = Object.hasOwn(state.stocks, userId) ? state.stocks[userId] : null
  if (!item) fail('You have no stock')
  const next = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  if (!next || next.length > 32 || !COMPANY.test(next)) fail('Use up to 32 letters, numbers and basic punctuation')
  item.name = next
}

export function setOpen(state, open, now) {
  if (typeof open !== 'boolean') fail('Invalid market state')
  state.open = open
  fire(state, now)
  liquidate(state, now)
}

export function moveCash(state, userId, amount) {
  if (!Number.isSafeInteger(amount) || !amount || Math.abs(amount) > MAX_CASH) fail('Enter a valid amount')
  const house = bank(state)
  if (userId === 'house') {
    if (house.cash + amount < 0) fail(`Only ${money(Math.floor(house.cash / 100))} can be removed`)
    if (house.cash + amount > MAX_CASH) fail('Balance is too high')
    house.cash += amount
    return
  }
  const user = Object.hasOwn(state.users, userId) ? state.users[userId] : null
  if (!user) fail('Unknown player')
  const { free } = totals(state, user)
  if (amount < 0 && free + amount < 0) fail(`Only ${money(Math.max(0, Math.floor(free / 100)))} can be removed`)
  if (amount > house.cash) fail(`The house only has ${money(Math.floor(house.cash / 100))}`)
  if (user.cash + amount > MAX_CASH) fail('Balance is too high')
  user.cash += amount
  house.cash -= amount
}
