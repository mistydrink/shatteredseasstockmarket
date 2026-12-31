import { randomBytes } from 'node:crypto'
import { ACCOUNTS } from './accounts.js'
import { issue, read, verify } from './auth.js'
import { due, migrate, rampPrice, tick } from './ramp.js'
import { accept as loanAccept, callIn, collect, lend, repay } from './loans.js'
import { announce, comment, dm, heart, inbox, pin, post, profile, repost, seen, uncomment, unpost } from './gram.js'
import { resetAll, rollback } from './rollback.js'
import { RigError, setRig } from './rig.js'
import { act, bet as tableBet, configure, favor, leave, sit, stack, tableDue, tableTick, tableView } from './tables.js'
import { ask, cancel as cancelMarket, headline, lock, settle, stake } from './predict.js'
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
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
const ADMIN_PLAYS = new Set(['sit', 'leave', 'bet', 'act', 'picture', 'lend', 'repay', 'callin', 'answer', 'send', 'plinko', 'dice', 'limbo', 'roulette', 'keno', 'wheel', 'mines', 'pick', 'cashout', 'deal', 'hit', 'stand', 'double'])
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
    const { stock, casino, curve, best } = earned(user)
    return { id, name, ...book(user), picture: user.picture?.v ?? null, log, orders: user.orders ?? [], bets: (user.bets ?? []).map(({ t, game, bet, mult, pay }) => ({ t, game, bet, mult, pay })), earn: { stock, casino, curve, best: best ?? { stock: 0, casino: 0 } } }
  })
  result.trades = trades(state, EVERYONE, account.id)
  result.chat = state.chat ?? []
  result.notes = state.notes?.[account.id] ?? {}
  result.house = houseCash(state)
  result.casino = { open: state.casinoOpen !== false, feed: state.feed ?? [], edge: edgeOf(state) }
  result.posts = state.posts ?? []
  result.tables = tableView(state, account.id, account.role === 'admin')
  if (account.role === 'admin') result.rig = state.rig ?? { all: null, users: {} }
  if (state.notice) result.notice = { id: state.notice.id, t: state.notice.t, title: state.notice.title, text: state.notice.text, mine: state.notice.lines?.[account.id] ?? null, lines: state.notice.lines }
  result.profiles = state.profiles ?? {}
  result.inbox = inbox(state, account.id)
  result.news = state.news ?? []
  result.markets = (state.markets ?? []).map(market => (market.status === 'open' && market.closes && market.closes <= now ? { ...market, status: 'locked' } : market))
  result.loans = (state.loans ?? []).filter(loan => !loan.secret || sees(loan.lender, loan.borrower))
  result.offers = (state.offers ?? []).filter(entry => !entry.secret || sees(entry.from, entry.to))
  if (state.users[account.id]) {
    const user = state.users[account.id]
    result.book = { ...book(user), log: user.log, orders: user.orders ?? [], broke: broke(state, user), bets: user.bets ?? [], mines: peek(user.mines, edgeOf(state)) ?? null, blackjack: peekHand(user.bj) ?? null }
  }
  return result
}

const oops = message => {
  throw new MarketError(message)
}

const UPLOADS = {
  videos: { types: ['video/mp4', 'video/webm', 'video/quicktime'], size: 60 * 1024 * 1024 },
  images: { types: ['image/jpeg', 'image/png', 'image/webp'], size: 4 * 1024 * 1024 },
  banners: { types: ['image/jpeg', 'image/png', 'image/webp'], size: 4 * 1024 * 1024 }
}

const PLAYER = {
  sit: (state, body, now, id) => sit(state, id, body, now),
  leave: (state, body, now, id) => leave(state, id, body, now),
  bet: (state, body, now, id) => tableBet(state, id, body, now),
  act: (state, body, now, id) => act(state, id, body, now),
  trade: (state, body, now, id) => trade(state, id, body, now),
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
  callin: (state, body, now, id) => callIn(state, id, body, now),
  stake: (state, body, now, id) => stake(state, id, body, now)
}

const PLAY = action => (state, body, now, id) => {
  const user = state.users[id]
  const { free } = totals(state, user)
  return GAMES[action](state, id, user, body, now, [free, Object.keys(user.pos).length > 0])
}
for (const action of Object.keys(GAMES)) PLAYER[action] = PLAY(action)

const ANYONE = {
  chat: (state, body, now, id) => chat(state, id, body.text, now),
  post: (state, body, now, id) => ({ id: post(state, id, body, now, oops) }),
  heart: (state, body, now, id) => heart(state, id, body, oops),
  repost: (state, body, now, id) => ({ id: repost(state, id, body, now, oops) }),
  comment: (state, body, now, id) => comment(state, id, body, now, oops),
  unpost: (state, body, now, id, admin) => unpost(state, id, body, admin, oops),
  uncomment: (state, body, now, id, admin) => uncomment(state, id, body, admin, oops),
  profile: (state, body, now, id) => profile(state, id, body, oops),
  pin: (state, body, now, id) => pin(state, id, body, oops),
  dm: (state, body, now, id) => dm(state, id, body, now, PEOPLE.map(person => person.id), oops),
  seen: (state, body, now, id) => seen(state, id, body, now),
  flex: (state, body, now, id) => {
    const boards = { worth: 'Worth', stocks: 'Stock profit', casino: 'Casino profit', trade: 'Best trade', win: 'Biggest win' }
    if (!Object.hasOwn(boards, body.board)) oops('Pick a board')
    if (id === 'admin') oops('Misty Conglomerate is not on the leaderboard')
    const score = user => {
      const tally = earned(user)
      return { worth: totals(state, user).equity, stocks: tally.stock, casino: tally.casino, trade: tally.best?.stock ?? 0, win: tally.best?.casino ?? 0 }[body.board]
    }
    const ranked = PEOPLE.filter(person => person.id !== 'admin').map(person => ({ id: person.id, value: score(state.users[person.id]) })).sort((a, b) => b.value - a.value)
    const rank = ranked.findIndex(item => item.id === id) + 1
    const last = state.posts?.findLast(entry => entry.who === id && entry.kind === 'rank')
    if (last && now - last.t < 60000) oops('You can flex once a minute')
    return { id: announce(state, { t: now, who: id, kind: 'rank', board: boards[body.board], rank, value: ranked[rank - 1].value }) }
  },
  draw: (state, body, now, id) => draw(state, id, body, now),
  erase: (state, body, now, id) => erase(state, id, body)
}

const ADMIN = {
  price: (state, body, now) => {
    const from = state.stocks[body.stock]?.price
    rampPrice(state, body.stock, body.price, now)
    headline(state, body.stock, body.headline, from, body.price, now)
  },
  rig: (state, body) => setRig(state, body, PEOPLE.map(person => person.id)),
  notice: (state, body, now) => {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 80) : ''
    if (!title) oops('Write a title')
    state.noticeId = (state.noticeId ?? 0) + 1
    state.notice = { id: state.noticeId, t: now, title, text: typeof body.text === 'string' ? body.text.trim().slice(0, 1500) : '', lines: {} }
  },
  table: (state, body, now) => configure(state, body, now),
  stack: (state, body) => stack(state, body),
  favor: (state, body) => favor(state, body),
  untax: (state, body) => {
    for (const id of Array.isArray(body.who) ? body.who : []) if (state.users[id]) delete state.users[id].tax
  },
  ask: (state, body, now) => ask(state, body, now),
  lock: (state, body) => lock(state, body),
  settle: (state, body, now) => settle(state, body, now),
  void: (state, body, now) => cancelMarket(state, body, now),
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
    if (current.state && !ensure(current.state, IDS, now) && !WALLETS.some(({ id }) => !current.state.users[id]) && current.state.smoothed === 2 && !due(current.state, now) && !tableDue(current.state, now)) return current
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
      tableTick(state, now)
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
      const picture = EVERYONE.includes(id) ? current.state.users[id]?.picture : null
      if (!picture) throw new HttpError(404, 'Not found')
      return picture
    }

    if (action === 'upload') {
      const body = await readBody(req)
      const rule = Object.hasOwn(UPLOADS, body.kind) ? UPLOADS[body.kind] : null
      if (!rule || !rule.types.includes(body.type)) throw new HttpError(400, 'That file type does not work')
      if (!Number.isSafeInteger(body.size) || body.size <= 0 || body.size > rule.size) throw new HttpError(400, `Files can be up to ${rule.size / 1024 / 1024} MB`)
      if (!process.env.BLOB_READ_WRITE_TOKEN) throw new HttpError(503, 'Uploads are not set up')
      const ext = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[body.type]
      const pathname = `${body.kind}/${account.id}-${now}.${ext}`
      const clientToken = await generateClientTokenFromReadWriteToken({ token: process.env.BLOB_READ_WRITE_TOKEN, pathname, allowedContentTypes: rule.types, maximumSizeInBytes: rule.size, validUntil: now + 15 * 60000, addRandomSuffix: true })
      return { clientToken, pathname }
    }

    if (action === 'rollback') {
      if (account.role !== 'admin') throw new HttpError(403, 'Not allowed')
      const body = await readBody(req, 20000)
      const run = body.reset ? (state, plan) => resetAll(state, { ...plan, cash: Math.max(0, body.reset.cash | 0), price: Math.max(1, body.reset.price | 0), keep: body.reset.keep ?? [], tax: body.tax && { ...plan.tax, who: body.gut ?? [] } }, now) : (state, plan) => rollback(state, plan, now)
      const plan = { cutoff: body.cutoff, gut: body.gut ?? [], stocks: body.stocks ?? [], ...(body.tax && { tax: { rate: Math.min(10000, Math.max(0, body.tax.rate | 0)), trades: Math.min(10000, Math.max(0, body.tax.trades | 0)) } }) }
      if (!Number.isSafeInteger(plan.cutoff) || plan.cutoff > now) throw new HttpError(400, 'Pick a time in the past')
      if (body.dry) return run(structuredClone(current.state), plan)
      if (current.state.rolledBack?.includes(body.key)) throw new HttpError(409, 'That rollback already ran')
      await store.putBlob(`backup:${body.key}`, JSON.stringify(current.state), 90)
      let outcome
      const next = remember(await transact(store, state => {
        if (state.rolledBack?.includes(body.key)) throw new MarketError('That rollback already ran')
        outcome = run(state, plan)
        state.rolledBack = [...(state.rolledBack ?? []), body.key]
        state.noticeId = (state.noticeId ?? 0) + 1
        state.notice = { id: state.noticeId, t: now, title: String(body.title ?? '').slice(0, 80), text: String(body.text ?? '').slice(0, 1500), lines: Object.fromEntries(Object.entries(body.lines ?? {}).map(([id, line]) => [id, String(line).slice(0, 400)])) }
        if (body.post) announce(state, { t: now, who: 'admin', kind: 'post', text: String(body.post).slice(0, 400), image: false })
      }), now)
      return { ...view(next, account, now), result: outcome }
    }

    let change
    if (Object.hasOwn(PLAYER, action)) {
      if (account.role !== 'player' && !ADMIN_PLAYS.has(action)) throw new HttpError(403, 'Not allowed')
      change = (state, body) => PLAYER[action](state, body, now, account.id)
    } else if (Object.hasOwn(ANYONE, action)) {
      change = (state, body) => ANYONE[action](state, body, now, account.id, account.role === 'admin')
    } else if (Object.hasOwn(ADMIN, action)) {
      if (account.role !== 'admin') throw new HttpError(403, 'Not allowed')
      change = (state, body) => ADMIN[action](state, body, now)
    } else throw new HttpError(404, 'Not found')

    const body = await readBody(req, action === 'picture' ? 20000 : action === 'post' ? IMAGE_SIZE + 2000 : undefined)
    if (action === 'post' && typeof body.image === 'string' && body.image.startsWith('data:') && (body.image.length > IMAGE_SIZE || !IMAGE.test(body.image))) throw new HttpError(400, 'That picture does not work')
    if (action === 'post' && body.image !== undefined && body.image !== null && typeof body.image !== 'string') throw new HttpError(400, 'That picture does not work')
    let outcome
    const next = remember(await transact(store, state => { outcome = change(state, body) }), now)
    if (action === 'post' && typeof body.image === 'string' && body.image.startsWith('data:')) await store.putBlob(`img:${outcome.id}`, body.image)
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
      const known = error instanceof HttpError || error instanceof MarketError || error instanceof RigError
      if (!known) console.error(error)
      res.statusCode = error.status ?? (known ? 400 : 500)
      res.end(JSON.stringify({ error: known ? error.message : 'Something went wrong' }))
    }
  }
}
