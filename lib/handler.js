import { randomBytes } from 'node:crypto'
import { ACCOUNTS } from './accounts.js'
import { issue, read, verify } from './auth.js'
import { due, migrate, rampPrice, tick } from './ramp.js'
import { accept as loanAccept, callIn, collect, lend, repay } from './loans.js'
import { post } from './gram.js'
import { useLoans, useRamp } from './engine.js'
import { GAMES, edgeOf, houseCash, peek, peekHand, setEdge } from './casino.js'
import { MarketError, answer, earned, offer, sendMoney, bailout, boost, broke, cancelOrder, chat, create, draw, erase, placeOrder, ensure, left, moveCash, setCompany, openWallet, setOpen, setPicture, setPrice, totals, trade, trades } from './engine.js'
import { STOCKS } from './roster.js'
import { transact } from './store.js'

useRamp(rampPrice)
useLoans(loanAccept)

const IMAGE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const IMAGE_SIZE = 300000

const PLAYERS = ACCOUNTS.filter(account => account.role === 'player')
const IDS = PLAYERS.map(account => account.id)
const WALLETS = ACCOUNTS.filter(account => account.role !== 'player')
const PEOPLE = [...PLAYERS, ...WALLETS]
const EVERYONE = PEOPLE.map(account => account.id)
const ADMIN_PLAYS = new Set(['lend', 'repay', 'callin', 'answer', 'send', 'plinko', 'dice', 'limbo', 'roulette', 'keno', 'wheel', 'mines', 'pick', 'cashout', 'deal', 'hit', 'stand', 'double'])
const wallets = state => WALLETS.reduce((changed, { id }) => openWallet(state, id) || changed, false)

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function readBody(req, limit = 4096) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'Expected JSON')
  let body = req.body
  if (body === undefined) {
    let text = ''
    for await (const chunk of req) {
      text += chunk
      if (text.length > limit) throw new HttpError(413, 'Request too large')
    }
    try {
      body = JSON.parse(text)
    } catch {
      throw new HttpError(400, 'Invalid request')
    }
  }
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Invalid request')
  return body
}

function view({ state, v }, account, now) {
  const result = {
    v,
    now,
    open: state.open,
    me: { id: account.id, name: account.name, role: account.role },
    stocks: STOCKS.map(stock => {
      const { ramp, ...item } = state.stocks[stock.id]
      return { ...stock, ...item, ...(stock.supply && { left: left(state, stock.id) }) }
    })
  }
  const book = user => {
    const { equity, free } = totals(state, user)
    return { cash: user.cash, equity, free, pos: user.pos }
  }
  const sees = (a, b) => a === account.id || b === account.id
  result.players = PEOPLE.map(({ id, name }) => {
    const user = state.users[id]
    const log = id === account.id ? user.log : user.log.filter(entry => !entry.secret || entry.other === account.id)
    const { stock, casino, curve } = earned(user)
    return { id, name, ...book(user), picture: user.picture?.v ?? null, log, orders: user.orders ?? [], bets: (user.bets ?? []).map(({ t, game, bet, mult, pay }) => ({ t, game, bet, mult, pay })), earn: { stock, casino, curve } }
  })
  result.trades = trades(state, EVERYONE, account.id)
  result.chat = state.chat ?? []
  result.notes = state.notes?.[account.id] ?? {}
  result.house = houseCash(state)
  result.casino = { open: state.casinoOpen !== false, feed: state.feed ?? [], edge: edgeOf(state) }
  result.posts = state.posts ?? []
  result.loans = (state.loans ?? []).filter(loan => !loan.secret || sees(loan.lender, loan.borrower))
  result.offers = (state.offers ?? []).filter(entry => !entry.secret || sees(entry.from, entry.to))
  if (state.users[account.id]) {
    const user = state.users[account.id]
    result.book = { ...book(user), log: user.log, orders: user.orders ?? [], broke: broke(state, user), bets: user.bets ?? [], mines: peek(user.mines, edgeOf(state)) ?? null, blackjack: peekHand(user.bj) ?? null }
  }
  return result
}

const PLAYER = {
  trade: (state, body, now, id) => trade(state, id, body, now),
  boost: (state, body, now, id) => boost(state, id, body, now),
  bailout: (state, body, now, id) => bailout(state, id, now),
  picture: (state, body, now, id) => setPicture(state, id, body.picture, now),
  company: (state, body, now, id) => setCompany(state, id, body.name),
  order: (state, body, now, id) => placeOrder(state, id, body, now),
  cancel: (state, body, now, id) => cancelOrder(state, id, body.id),
  send: (state, body, now, id) => sendMoney(state, id, body, now),
  offer: (state, body, now, id) => offer(state, id, body, now),
  answer: (state, body, now, id) => answer(state, id, body, now),
  lend: (state, body, now, id) => lend(state, id, body, now),
  repay: (state, body, now, id) => repay(state, id, body, now),
  callin: (state, body, now, id) => callIn(state, id, body, now)
}

const PLAY = action => (state, body, now, id) => {
  const user = state.users[id]
  const { free } = totals(state, user)
  return GAMES[action](state, id, user, body, now, [free, Object.keys(user.pos).length > 0])
}
for (const action of Object.keys(GAMES)) PLAYER[action] = PLAY(action)

const ANYONE = {
  chat: (state, body, now, id) => chat(state, id, body.text, now),
  post: (state, body, now, id) => ({ id: post(state, id, body, now, message => { throw new MarketError(message) }) }),
  draw: (state, body, now, id) => draw(state, id, body, now),
  erase: (state, body, now, id) => erase(state, id, body)
}

const ADMIN = {
  price: (state, body, now) => rampPrice(state, body.stock, body.price, now),
  market: (state, body, now) => setOpen(state, body.open, now),
  money: (state, body) => moveCash(state, body.player, body.amount),
  casino: (state, body) => {
    if (typeof body.open !== 'boolean') throw new MarketError('Invalid casino state')
    state.casinoOpen = body.open
  },
  edge: (state, body) => setEdge(state, body.edge)
}

export function createHandler(store) {
  const misses = new Map()
  let recent = null

  const remember = (current, now) => {
    recent = { current, now }
    return current
  }

  const load = async now => {
    const current = await store.load()
    if (current.state && !ensure(current.state, IDS, now) && !WALLETS.some(({ id }) => !current.state.users[id]) && current.state.smoothed === 2 && !due(current.state, now)) return current
    return transact(store, state => {
      if (!state) {
        const fresh = create(IDS, now, randomBytes(32).toString('hex'))
        wallets(fresh)
        migrate(fresh)
        return fresh
      }
      ensure(state, IDS, now)
      wallets(state)
      migrate(state)
      tick(state, now, collect)
    })
  }

  const route = async req => {
    if (!store) throw new HttpError(503, 'Market storage is not connected')
    const url = new URL(req.url, 'http://local')
    const action = url.pathname.split('/').pop()
    const now = Date.now()

    if (action === 'state' || action === 'face' || action === 'image') {
      if (req.method !== 'GET') throw new HttpError(405, 'Not allowed')
    } else if (req.method !== 'POST') throw new HttpError(405, 'Not allowed')

    if (action === 'login') {
      const body = await readBody(req)
      const ip = String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress).split(',')[0]
      const tries = (misses.get(ip) ?? []).filter(t => now - t < 60000)
      if (tries.length >= 10) throw new HttpError(429, 'Too many tries, wait a minute')
      const account = await verify(body.username, body.password)
      if (!account) {
        misses.set(ip, [...tries, now])
        throw new HttpError(401, 'Wrong username or password')
      }
      misses.delete(ip)
      const current = await load(now)
      return { ...view(current, account, now), token: issue(account.id, current.state.secret, now) }
    }

    const fresh = action === 'state' && recent && now - recent.now < 1000
    const current = fresh ? recent.current : remember(await load(now), now)
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
    const account = read(token, current.state.secret, now)
    if (!account) throw new HttpError(401, 'Sign in')

    if (action === 'state') {
      if (url.searchParams.get('v') === String(current.v)) return { v: current.v, now }
      return view(current, account, now)
    }

    if (action === 'image') {
      const id = Number(url.searchParams.get('id'))
      const data = Number.isSafeInteger(id) ? await store.getBlob(`img:${id}`) : null
      if (!data) throw new HttpError(404, 'Not found')
      return { data }
    }

    if (action === 'face') {
      const id = url.searchParams.get('id')
      const picture = IDS.includes(id) ? current.state.users[id].picture : null
      if (!picture) throw new HttpError(404, 'Not found')
      return picture
    }

    let change
    if (Object.hasOwn(PLAYER, action)) {
      if (account.role !== 'player' && !ADMIN_PLAYS.has(action)) throw new HttpError(403, 'Not allowed')
      change = (state, body) => PLAYER[action](state, body, now, account.id)
    } else if (Object.hasOwn(ANYONE, action)) {
      change = (state, body) => ANYONE[action](state, body, now, account.id)
    } else if (Object.hasOwn(ADMIN, action)) {
      if (account.role !== 'admin') throw new HttpError(403, 'Not allowed')
      change = (state, body) => ADMIN[action](state, body, now)
    } else throw new HttpError(404, 'Not found')

    const body = await readBody(req, action === 'picture' ? 20000 : action === 'post' ? IMAGE_SIZE + 2000 : undefined)
    if (action === 'post' && body.image !== undefined && body.image !== null && (typeof body.image !== 'string' || body.image.length > IMAGE_SIZE || !IMAGE.test(body.image))) throw new HttpError(400, 'That picture does not work')
    let outcome
    const next = remember(await transact(store, state => { outcome = change(state, body) }), now)
    if (action === 'post' && body.image) await store.putBlob(`img:${outcome.id}`, body.image)
    return { ...view(next, account, now), ...(outcome && { result: outcome }) }
  }

  return async (req, res) => {
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.setHeader('access-control-allow-origin', '*')
    if (req.method === 'OPTIONS') {
      res.setHeader('access-control-allow-methods', 'GET, POST')
      res.setHeader('access-control-allow-headers', 'authorization, content-type')
      res.setHeader('access-control-max-age', '7200')
      res.statusCode = 204
      return res.end()
    }
    try {
      const result = await route(req)
      res.statusCode = 200
      res.end(JSON.stringify(result))
    } catch (error) {
      const known = error instanceof HttpError || error instanceof MarketError
      if (!known) console.error(error)
      res.statusCode = error.status ?? (known ? 400 : 500)
      res.end(JSON.stringify({ error: known ? error.message : 'Something went wrong' }))
    }
  }
}
