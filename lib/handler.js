import { randomBytes } from 'node:crypto'
import { ACCOUNTS } from './accounts.js'
import { cookie, issue, read, verify } from './auth.js'
import { MarketError, create, ensure, setCash, setOpen, setPrice, totals, trade } from './engine.js'
import { STOCKS } from './roster.js'
import { transact } from './store.js'

const PLAYERS = ACCOUNTS.filter(account => account.role === 'player')
const IDS = PLAYERS.map(account => account.id)

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function readBody(req) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'Expected JSON')
  let body = req.body
  if (body === undefined) {
    let text = ''
    for await (const chunk of req) {
      text += chunk
      if (text.length > 4096) throw new HttpError(413, 'Request too large')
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
    stocks: STOCKS.map(stock => ({ ...stock, ...state.stocks[stock.id] }))
  }
  const book = user => {
    const { equity, free } = totals(state, user)
    return { cash: user.cash, equity, free, pos: user.pos }
  }
  if (account.role === 'admin') {
    result.players = PLAYERS.map(({ id, name }) => ({ id, name, ...book(state.users[id]) }))
  } else {
    const user = state.users[account.id]
    result.book = { ...book(user), log: user.log }
  }
  return result
}

const ADMIN = {
  price: (state, body, now) => setPrice(state, body.stock, body.price, now),
  market: (state, body) => setOpen(state, body.open),
  balance: (state, body) => setCash(state, body.player, body.cash)
}

export function createHandler(store) {
  const misses = new Map()

  const load = async now => {
    const current = await store.load()
    if (current.state && !ensure(current.state, IDS, now)) return current
    return transact(store, state => {
      if (!state) return create(IDS, now, randomBytes(32).toString('hex'))
      ensure(state, IDS, now)
    })
  }

  const route = async (req, res) => {
    if (!store) throw new HttpError(503, 'Market storage is not connected')
    const url = new URL(req.url, 'http://local')
    const action = url.pathname.split('/').pop()
    const secure = req.headers['x-forwarded-proto'] === 'https'
    const now = Date.now()

    if (action === 'state') {
      if (req.method !== 'GET') throw new HttpError(405, 'Not allowed')
    } else if (req.method !== 'POST') throw new HttpError(405, 'Not allowed')

    if (action === 'logout') {
      res.setHeader('set-cookie', cookie('', secure, 0))
      return {}
    }

    if (action === 'login') {
      const body = await readBody(req)
      const ip = String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress).split(',')[0]
      const recent = (misses.get(ip) ?? []).filter(t => now - t < 60000)
      if (recent.length >= 10) throw new HttpError(429, 'Too many tries, wait a minute')
      const account = await verify(body.username, body.password)
      if (!account) {
        misses.set(ip, [...recent, now])
        throw new HttpError(401, 'Wrong username or password')
      }
      misses.delete(ip)
      const current = await load(now)
      res.setHeader('set-cookie', cookie(issue(account.id, current.state.secret, now), secure))
      return view(current, account, now)
    }

    const current = await load(now)
    const token = /(?:^|;\s*)seas=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
    const account = read(token, current.state.secret, now)
    if (!account) throw new HttpError(401, 'Sign in')

    if (action === 'state') {
      if (url.searchParams.get('v') === String(current.v)) return { v: current.v, now }
      return view(current, account, now)
    }

    let change
    if (action === 'trade') {
      if (account.role !== 'player') throw new HttpError(403, 'Not allowed')
      change = (state, body) => trade(state, account.id, body, now)
    } else if (Object.hasOwn(ADMIN, action)) {
      if (account.role !== 'admin') throw new HttpError(403, 'Not allowed')
      change = (state, body) => ADMIN[action](state, body, now)
    } else throw new HttpError(404, 'Not found')

    const body = await readBody(req)
    return view(await transact(store, state => { change(state, body) }), account, now)
  }

  return async (req, res) => {
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    try {
      const result = await route(req, res)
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
