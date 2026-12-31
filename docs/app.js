import { Chart } from './chart.js?v=7b96d5dd'
import { API } from './config.js?v=7b96d5dd'
import { Marks } from './marks.js?v=7b96d5dd'
import { Tools } from './tools.js?v=7b96d5dd'
import { Casino } from './casino.js?v=7b96d5dd'
import { photo, shrink } from './picture.js?v=7b96d5dd'
import { Gram } from './gram.js?v=7b96d5dd'
import { Live } from './tables.js?v=7b96d5dd'
import { coins, enter, pop, reorder, roll, shake, shares, slide } from './motion.js?v=7b96d5dd'

const $ = id => document.getElementById(id)
const number = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const units = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const price = cents => '₪' + number.format(cents / 100)
const cash = raw => (raw < 0 ? '−' : '') + '₪' + number.format(Math.abs(raw) / 10000)
const signed = raw => (raw > 0 ? '+' : '') + cash(raw)
const amount = q => units.format(q / 100)
const tone = n => (n > 0 ? 'up' : n < 0 ? 'down' : '')
const parse = text => Math.round(Number(String(text).replace(/[,₪\s]/g, '')) * 100)
const html = (el, text) => { if (el.dataset.last !== text) { el.innerHTML = text; el.dataset.last = text } }

const RANGES = [['1H', 36e5], ['6H', 216e5], ['1D', 864e5], ['1W', 6048e5], ['All', 0]]
const STYLES = [['Line', 'line'], ['Candles', 'candles']]
const SIDES = [['Buy', 'buy'], ['Sell', 'sell'], ['Short', 'short'], ['Cover', 'cover']]
const TINTS = ['#ffd60a', '#64d2ff', '#ff9f6b', '#b6e36b', '#ff8fa3', '#7ee0c0', '#f2c38b', '#8fb8ff', '#e6a0e8', '#f5f5f7']
const DONE = { buy: 'Bought', sell: 'Sold', short: 'Shorted', cover: 'Covered', liquidated: 'Liquidated', boost: 'Boosted', bailout: 'Bailout', missed: 'Missed', sent: 'Sent', received: 'Received', gave: 'Sold', got: 'Bought', lent: 'Lent', borrowed: 'Borrowed', collected: 'Collected', charged: 'Paid', repaid: 'Repaid', paid: 'Got repaid', hid: 'Kept private', predicted: 'Predicted', 'predicted won': 'Won prediction', refunded: 'Refunded', taxed: 'Taxed' }
const TOWARD = new Set(['sent', 'gave', 'lent', 'charged', 'repaid'])
const LOCK = '<svg class="lock" viewBox="0 0 20 20" aria-label="Private"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/></svg>'
const GAME_NAMES = { plinko: 'Plinko', dice: 'Dice', limbo: 'Limbo', mines: 'Mines', roulette: 'Roulette', blackjack: 'Blackjack', keno: 'Keno', wheel: 'Wheel' }
const KIND = { buy: 'rise', cover: 'rise', bailout: 'rise', boost: 'lift', sell: 'fall', short: 'fall', liquidated: 'fall' }

const ui = { stock: 'kah', side: 'buy', when: 'now', tool: 'move', chat: false, tab: 'holdings', person: null, range: 0, style: 'line' }
let data = null
let chart = null
let marks = null
let tools = null
let casino = null
let gram = null
let live = null
let timer = null
let round = 0

let token = null
try { token = localStorage.getItem('seas') } catch {}

function keep(value) {
  token = value
  try {
    if (value) localStorage.setItem('seas', value)
    else localStorage.removeItem('seas')
  } catch {}
}

async function api(action, body) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body) headers['content-type'] = 'application/json'
  const res = await fetch(`${API}/api/${action}`, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) })
  const result = await res.json().catch(() => ({ error: 'Something went wrong' }))
  if (!res.ok) throw Object.assign(new Error(result.error), { status: res.status })
  return result
}

const current = () => data.stocks.find(stock => stock.id === ui.stock)
const esc = text => String(text).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)
const ticker = stock => stock.id.toUpperCase()
const mine = () => data.me.id === ui.stock
const PAGES = { market: 'Trade', portfolios: 'Portfolios', gram: 'Shatteredgram', predict: 'Predictions', leaders: 'Leaderboard', guide: 'Guide', 'casino/plinko': 'Plinko', 'casino/dice': 'Dice', 'casino/limbo': 'Limbo', 'casino/mines': 'Mines', 'casino/roulette': 'Roulette', 'casino/blackjack': 'Blackjack', 'casino/keno': 'Keno', 'casino/wheel': 'Wheel', 'casino/live': 'Live tables' }
const page = () => {
  const hash = location.hash.slice(1)
  return Object.hasOwn(PAGES, hash) ? hash : hash === 'casino' ? 'casino/plinko' : 'market'
}
const HOUSE = { id: 'house', name: 'House', picture: null }
const pictures = new Map()
const tint = (list, id) => TINTS[list.findIndex(item => item.id === id) % TINTS.length]
const face = player => `<span class="face" style="--face:${tint(data.players, player.id) ?? '#0a84ff'}" aria-hidden="true">${player.picture && pictures.has(player.id) ? `<img src="${pictures.get(player.id).url}" alt="">` : player.name.slice(0, 2)}</span>`
const faceOf = id => face(data.players.find(player => player.id === id) ?? (id === 'house' ? HOUSE : { id, name: 'Admin', picture: null }))
const nameOf = id => data.players.find(player => player.id === id)?.name ?? (id === 'house' ? 'House' : 'Admin')
const sideName = side => SIDES.find(entry => entry[1] === side)[0]
const orderText = order => `${sideName(order.side)} ${amount(order.qty)} at ${price(order.at)}`

function change(stock) {
  const last = stock.hist.at(-2)?.[1] ?? stock.price
  return { last, diff: stock.price - last, pct: last ? (stock.price - last) / last * 100 : 0 }
}

function percent({ diff, pct }) {
  return `${diff > 0 ? '↗ +' : diff < 0 ? '↘ −' : ''}${Math.abs(pct).toFixed(2)}%`
}

function segments(el, options, active, choose) {
  html(el, options.map(([text, value]) => `<button type="button" data-value="${value}">${text}</button>`).join(''))
  for (const button of el.children) button.setAttribute('aria-pressed', button.dataset.value === String(active))
  slide(el)
  el.onclick = e => {
    const button = e.target.closest('button')
    if (button) choose(options[[...el.children].indexOf(button)][1])
  }
}

function act({ who, side, qty, price: at, other }) {
  const name = nameOf(who)
  if (side === 'boost') return `${name} boosted it to ${price(at)}`
  if (side === 'bailout') return `${name} was bailed out with ${amount(qty)}`
  if (side === 'liquidated') return `${name} was wiped out on ${amount(qty)}`
  if (side === 'gave') return `${name} sold ${amount(qty)} to ${nameOf(other)} at ${price(at)}`
  return `${name} ${DONE[side].toLowerCase()} ${amount(qty)} at ${price(at)}`
}

const tell = trade => trade.side === 'news' ? `<b>${esc(trade.text)}</b>` : act(trade) + (trade.thesis ? `<q>${esc(trade.thesis)}</q>` : '')

function spark(stock) {
  const hist = stock.hist.slice(-24)
  const values = hist.length > 1 ? hist.map(point => point[1]) : [stock.price, stock.price]
  const low = Math.min(...values)
  const span = Math.max(...values) - low
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${(i / (values.length - 1) * 68).toFixed(1)} ${(span ? 26 - (v - low) / span * 24 : 14).toFixed(1)}`).join('')
  const diff = stock.price - values[0]
  const color = diff > 0 ? 'var(--up)' : diff < 0 ? 'var(--down)' : 'var(--soft)'
  return `<svg viewBox="0 0 68 28" aria-hidden="true"><path pathLength="1" d="${d}" fill="none" stroke="${color}" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"/></svg>`
}

function renderList(before) {
  const list = $('list')
  if (!list.children.length) {
    list.innerHTML = data.stocks.map((stock, i) => `<button type="button" class="row" style="--i:${i}" data-id="${stock.id}"></button>`).join('')
  }
  data.stocks.forEach((stock, i) => {
    const row = list.children[i]
    const move = change(stock)
    html(row, `<span><b>${ticker(stock)}</b><small>${esc(stock.name)}</small></span>${spark(stock)}<span class="price">${price(stock.price)}<small class="${tone(move.diff)}">${percent(move)}</small></span>`)
    row.setAttribute('aria-pressed', stock.id === ui.stock)
    const old = before?.stocks[i].price
    if (old !== undefined && old !== stock.price) {
      row.classList.remove('flash-up', 'flash-down')
      void row.offsetWidth
      row.classList.add(stock.price > old ? 'flash-up' : 'flash-down')
    }
  })
}

function renderHead() {
  const stock = current()
  const move = change(stock)
  html($('stockName'), `${ticker(stock)}<small>${esc(stock.name)}</small>`)
  $('stockPrice').classList.add('rolls')
  roll($('stockPrice'), price(stock.price))
  $('stockChange').className = 'delta ' + tone(move.diff)
  $('stockChange').textContent = move.diff ? `${percent(move)} from ${price(move.last)}` : ''
  chart.canvas.setAttribute('aria-label', `${ticker(stock)} ${price(stock.price)}`)
  marks.set([...data.trades.filter(trade => trade.stock === stock.id), ...(data.news ?? []).filter(item => item.stock === stock.id).map(item => ({ t: item.t, who: 'admin', side: 'news', stock: item.stock, price: item.to, text: item.text }))].sort((a, b) => a.t - b.t), data.players.filter(player => player.pos[stock.id]).map(player => {
    const { q, basis } = player.pos[stock.id]
    return { who: player.id, q, price: basis / Math.abs(q), label: amount(Math.abs(q)) }
  }))
  if (tools) tools.set(data.notes[stock.id] ?? [], (data.book?.orders ?? []).filter(order => order.stock === stock.id))
  chart.set(stock.id, stock.hist, data.now)
  document.title = page() === 'market' ? `${ticker(stock)} ${price(stock.price)}` : PAGES[page()]
}

function renderBar() {
  $('shout').hidden = data.me.role !== 'admin'
  const admin = data.me.role === 'admin'
  const label = data.open ? 'Market open' : 'Market closed'
  html($('market'), admin
    ? `<button type="button" class="switch" role="switch" aria-label="Market open" aria-checked="${data.open}"></button><span>${label}</span>`
    : `<span class="dot ${data.open ? 'on' : ''}"></span><span>${label}</span>`)
  $('bailout').hidden = !data.book?.broke
  $('me').hidden = admin
  if (!admin) {
    html($('me'), faceOf(data.me.id))
    html($('myFace'), faceOf(data.me.id))
    $('myName').textContent = data.me.name
    const company = $('companyName')
    if (company !== document.activeElement) company.value = data.stocks.find(stock => stock.id === data.me.id).name
    $('drop').hidden = !data.players.find(player => player.id === data.me.id).picture
  }
  const wallet = data.book ? `<div><dt>Cash</dt><dd class="${data.book.free < 0 ? 'down' : ''}">${cash(data.book.free - (casino?.pending() ?? 0))}</dd></div>` : ''
  html($('summary'), admin ? `<div><dt>House</dt><dd>${cash(data.house)}</dd></div>${wallet}` : `<div><dt>${data.me.name}</dt><dd>${cash(data.book.equity)}</dd></div><div><dt>Cash</dt><dd class="${data.book.free < 0 ? 'down' : ''}">${cash(data.book.free - (casino?.pending() ?? 0))}</dd></div>`)
}

function limit(side) {
  const stock = current()
  const held = data.book.pos[stock.id]?.q ?? 0
  const spend = raw => (stock.price ? Math.max(0, Math.floor(raw / stock.price)) : 0)
  if (side === 'boost') return Math.max(0, Math.floor(data.book.free / 1000) * 10)
  if (ui.when === 'at') {
    const at = parse($('at')?.value)
    if (side === 'sell') return Math.max(0, held)
    if (side === 'cover') return Math.max(0, -held)
    if (side === 'buy' && held < 0 || side === 'short' && held > 0) return 0
    return at > 0 ? Math.max(0, Math.floor(data.book.free / at)) : Infinity
  }
  if (side === 'buy') return held < 0 ? 0 : Math.min(spend(data.book.free), stock.left ?? Infinity)
  if (side === 'short') return held > 0 ? 0 : spend(data.book.free)
  if (side === 'sell') return Math.max(0, held)
  return Math.min(Math.max(0, -held), spend(data.book.cash))
}

let hush = null
function say(text, bad) {
  clearTimeout(hush)
  const status = $('status')
  if (text) status.textContent = text
  status.className = 'toast' + (text ? ' show' : '') + (bad ? ' bad' : '')
  if (text) hush = setTimeout(say, 4000)
}

async function send(button, action, body, done) {
  button.disabled = true
  button.dataset.busy = '1'
  try {
    const result = await api(action, body)
    round++
    apply(result)
    if (done) say(done)
    pop(button)
    return true
  } catch (error) {
    if (error.status === 401) return signedOut()
    say(error.status ? error.message : 'Connection lost', true)
    shake(button)
    refresh()
  } finally {
    delete button.dataset.busy
    button.disabled = false
    updateTicket()
    if (data) schedule()
  }
}

function buildTicket() {
  const ticket = $('ticket')
  if (data.me.role === 'admin') {
    ticket.innerHTML = `<form>
      <div class="field"><label for="target">New price</label><input id="target" inputmode="decimal" autocomplete="off"></div>
      <div class="field"><label for="headline">Headline</label><input id="headline" maxlength="120" autocomplete="off"></div>
      <div class="quick six">${[-50, -25, -10, 10, 25, 50].map(n => `<button type="button" data-nudge="${n}">${n > 0 ? '+' : '−'}${Math.abs(n)}%</button>`).join('')}</div>
      <div class="lines"><div><dt>Now</dt><dd id="from"></dd></div><div><dt>Change</dt><dd id="move"></dd></div></div>
      <button class="primary" type="submit" id="submit"></button>
    </form>`
    $('target').value = (current().price / 100).toFixed(2)
    ticket.onclick = e => {
      const nudge = Number(e.target.dataset.nudge)
      if (!nudge) return
      const base = parse($('target').value)
      $('target').value = (Math.max(0, Math.round((base >= 0 ? base : current().price) * (1 + nudge / 100))) / 100).toFixed(2)
      updateTicket()
    }
  } else {
    ticket.innerHTML = `<form>
      <div class="segments" id="sides" role="group" aria-label="Order"></div>
      <div class="segments" id="when" role="group" aria-label="When"></div>
      <div class="field" id="atField" hidden><label for="at">Trigger price</label><input id="at" inputmode="decimal" autocomplete="off"></div>
      <div class="field"><label for="qty" id="unit">Shares</label><input id="qty" inputmode="decimal" autocomplete="off" value="1"></div>
      <div class="quick">${[25, 50, 75, 100].map(n => `<button type="button" data-part="${n}">${n === 100 ? 'Max' : n + '%'}</button>`).join('')}</div>
      <div class="field" id="whyField"><label for="thesis">Thesis</label><textarea id="thesis" maxlength="280" rows="2"></textarea></div>
      <div class="lines"><div><dt id="totalName"></dt><dd id="total"></dd></div><div><dt>Available</dt><dd id="free"></dd></div><div><dt id="extraName"></dt><dd id="extra"></dd></div></div>
      <button class="primary" type="submit" id="submit"></button>
      <div class="pending" id="pending"></div>
    </form>`
    ticket.onclick = e => {
      const cancel = e.target.closest('[data-cancel]')
      if (cancel) return send(cancel, 'cancel', { id: Number(cancel.dataset.cancel) }, 'Order cancelled')
      const part = Number(e.target.dataset.part)
      if (!part) return
      const units = Math.floor(limit(ui.side) * part / 100)
      $('qty').value = String((ui.side === 'boost' ? units - units % 10 : units) / 100)
      updateTicket()
    }
  }
  ticket.oninput = updateTicket
  ticket.onsubmit = submit
  updateTicket()
}

function updateTicket() {
  if (!data || !$('submit')) return
  const stock = current()
  const button = $('submit')
  const busy = Boolean(button.dataset.busy)
  if (data.me.role === 'admin') {
    const next = parse($('target').value)
    const valid = Number.isSafeInteger(next) && next >= 0 && $('target').value.trim() !== ''
    const diff = valid ? next - stock.price : 0
    $('from').textContent = price(stock.price)
    $('move').textContent = diff ? percent({ diff, pct: stock.price ? diff / stock.price * 100 : 100 }) : '0.00%'
    $('move').className = tone(diff)
    button.textContent = valid ? `Set ${ticker(stock)} to ${price(next)}` : `Set ${ticker(stock)}`
    button.disabled = busy || !diff
    return
  }
  if (ui.side === 'boost') ui.side = 'buy'
  segments($('sides'), SIDES, ui.side, side => { ui.side = side; updateTicket() })
  const boosting = ui.side === 'boost'
  const waiting = !boosting && ui.when === 'at'
  $('when').hidden = boosting
  segments($('when'), [['Now', 'now'], ['At price', 'at']], ui.when, when => { ui.when = when; updateTicket() })
  $('atField').hidden = !waiting
  $('whyField').hidden = !(ui.side === 'buy' || ui.side === 'short')
  const at = parse($('at').value)
  const aimed = !waiting || (Number.isSafeInteger(at) && at > 0 && at !== stock.price)
  const qty = parse($('qty').value)
  const valid = Number.isSafeInteger(qty) && qty > 0 && !(boosting && qty % 10) && aimed
  const max = limit(ui.side)
  const held = data.book.pos[stock.id]?.q ?? 0
  $('unit').textContent = boosting ? 'Money' : 'Shares'
  $('totalName').textContent = boosting ? 'New price' : 'Total'
  $('total').textContent = boosting ? price(stock.price + (valid ? qty / 10 : 0)) : cash(valid ? qty * (waiting ? at : stock.price) : 0)
  $('free').textContent = boosting ? price(max) : Number.isFinite(max) ? amount(max) : '—'
  $('extraName').textContent = stock.left === undefined ? (held < 0 ? 'Shorted' : 'Owned') : 'Shares left'
  $('extra').textContent = amount(stock.left ?? Math.abs(held))
  button.className = 'primary ' + ui.side
  button.textContent = !data.open ? 'Market closed'
    : boosting ? `Boost ${ticker(stock)} by ${price(valid ? qty / 10 : 0)}`
    : `${sideName(ui.side)} ${valid ? amount(qty) + ' ' : ''}${ticker(stock)}${waiting && aimed ? ' at ' + price(at) : ''}`
  if (waiting && data.open === false) button.textContent = `${sideName(ui.side)} ${ticker(stock)} at price`
  button.disabled = busy || (!data.open && !waiting) || !valid || qty > max
  html($('pending'), (data.book.orders ?? []).filter(order => order.stock === stock.id).map(order =>
    `<div><span>${orderText(order)}</span><button type="button" class="x" data-cancel="${order.id}" aria-label="Cancel ${orderText(order)}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg></button></div>`).join(''))
}

async function submit(e) {
  e.preventDefault()
  const stock = current()
  const button = $('submit')
  if (button.disabled) return
  if (data.me.role === 'admin') {
    const next = parse($('target').value)
    const line = $('headline').value.trim()
    if (await send(button, 'price', { stock: stock.id, price: next, ...(line && { headline: line }) }, `${ticker(stock)} is moving to ${price(next)}`)) $('headline').value = ''
    return
  }
  const qty = parse($('qty').value)
  if (ui.side === 'boost') {
    const from = button.getBoundingClientRect()
    const done = await send(button, 'boost', { amount: qty * 100, price: stock.price }, `${ticker(stock)} is now ${price(stock.price + qty / 10)}`)
    if (done) coins(from, chart.tip())
    return
  }
  const thesis = ui.side === 'buy' || ui.side === 'short' ? $('thesis').value : ''
  if (ui.when === 'at') {
    const at = parse($('at').value)
    const order = { side: ui.side, stock: stock.id, qty, at }
    if (await send(button, 'order', thesis ? { ...order, thesis } : order, `${orderText(order)} set on ${ticker(stock)}`)) {
      $('thesis').value = ''
      $('at').value = ''
    }
    return
  }
  const done = await send(button, 'trade', { side: ui.side, stock: stock.id, qty, price: stock.price, ...(thesis && { thesis }) },
    `${DONE[ui.side]} ${amount(qty)} ${ticker(stock)} at ${price(stock.price)}`)
  if (done) $('thesis').value = ''
}

const empty = text => `<div class="empty">${text}</div>`
const table = (heads, rows) => `<table><thead><tr>${heads.map(([text, kind]) => `<th scope="col" class="${kind === 1 ? 'l' : kind ?? ''}">${text}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`

function holdings(person) {
  const held = data.stocks.filter(stock => person.pos[stock.id])
  if (!held.length) return empty('No holdings')
  return table([['Stock', 1], ['Side', 1], ['Shares'], ['Average', 'wide'], ['Price', 'wide'], ['Value'], ['Profit']], held.map(stock => {
    const { q, basis } = person.pos[stock.id]
    const size = Math.abs(q)
    const value = size * stock.price
    const gain = q > 0 ? value - basis : basis - value
    return `<tr><td><button type="button" data-open="${stock.id}"><span class="pip" style="--tint:${tint(data.stocks, stock.id)}"></span>${ticker(stock)}</button></td><td class="l">${q > 0 ? 'Long' : 'Short'}</td><td>${amount(size)}</td><td class="wide">${price(basis / size)}</td><td class="wide">${price(stock.price)}</td><td>${cash(value)}</td><td class="${tone(gain)}">${signed(gain)}</td></tr>`
  }))
}

function orders(person) {
  const mine = person.id === data.me.id
  const list = (mine ? data.book.orders : person.orders) ?? []
  if (!list.length) return empty('No orders')
  return table([['Stock', 1], ['Order', 1], ['Trigger'], ['Now', 'wide'], ['']], list.map(order => {
    const stock = data.stocks.find(item => item.id === order.stock)
    return `<tr><td><button type="button" data-open="${stock.id}">${ticker(stock)}</button></td><td class="l">${sideName(order.side)} ${amount(order.qty)}</td><td>${price(order.at)}</td><td class="wide">${price(stock.price)}</td><td>${mine ? `<button type="button" class="x" data-cancel="${order.id}" aria-label="Cancel ${orderText(order)}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg></button>` : ''}</td></tr>`
  }))
}

function curve(person) {
  const points = person.earn?.curve ?? []
  if (!points.length) return ''
  const last = points.at(-1)
  const shown = [ui.flow !== 'casino' && [1, 'var(--blue)'], ui.flow !== 'stocks' && [2, '#ffd60a']].filter(Boolean)
  const all = [...points, [data.now, last[1], last[2]]]
  const t0 = all[0][0]
  const span = Math.max(1, all.at(-1)[0] - t0)
  const values = all.flatMap(point => shown.map(([k]) => point[k]))
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const range = Math.max(1, high - low)
  const x = t => ((t - t0) / span * 1000).toFixed(1)
  const y = v => (8 + (high - v) / range * 144).toFixed(1)
  const lines = shown.map(([k, color]) => `<polyline fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" points="${all.map((point, i) => `${x(point[0])},${y(i && all[i - 1] ? point[k] : point[k])}`).join(' ')}"/>`).join('')
  const totals = `${ui.flow !== 'casino' ? `<span style="--c:var(--blue)">Stocks <b class="${tone(last[1])}">${signed(last[1])}</b></span>` : ''}${ui.flow !== 'stocks' ? `<span style="--c:#ffd60a">Casino <b class="${tone(last[2])}">${signed(last[2])}</b></span>` : ''}`
  return `<div class="earnings"><div class="earn-totals">${totals}</div><svg viewBox="0 0 1000 160" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="1000" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>${lines}</svg></div>`
}

function activity(person) {
  const log = (person.id === data.me.id ? data.book.log : person.log) ?? []
  const bets = ((person.id === data.me.id ? data.book.bets : person.bets) ?? []).map(entry => ({ ...entry, side: 'bet' }))
  const rows = [...(ui.flow === 'casino' ? [] : log), ...(ui.flow === 'stocks' ? [] : bets)].sort((a, b) => b.t - a.t)
  const filter = `<div class="segments flow" id="flow">${[['All', 'all'], ['Stocks', 'stocks'], ['Casino', 'casino']].map(([label, key]) => `<button type="button" data-flow="${key}" aria-pressed="${(ui.flow ?? 'all') === key}">${label}</button>`).join('')}</div>`
  const head = filter + curve(person)
  if (!rows.length) return head + empty('No activity')
  return head + table([['Time', 1], ['Order', 1], [ui.flow === 'casino' ? 'Game' : 'Stock', 1], [ui.flow === 'casino' ? 'Bet' : 'Shares', 'wide'], [ui.flow === 'casino' ? 'Payout' : 'Price'], ['Profit']], rows.map(entry => {
    const time = new Date(entry.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    if (entry.side === 'bet') {
      const net = entry.pay - entry.bet
      return `<tr><td>${time}</td><td class="l">${net > 0 ? 'Won' : net < 0 ? 'Lost' : 'Even'}</td><td class="l">${GAME_NAMES[entry.game] ?? entry.game}</td><td class="wide">${cash(entry.bet)}</td><td>${(entry.mult / 10000).toFixed(2)}×</td><td class="${tone(net)}">${signed(net)}</td></tr>`
    }
    const other = entry.other ? ` ${TOWARD.has(entry.side) ? 'to' : entry.side === 'paid' ? 'by' : entry.side === 'hid' ? 'with' : 'from'} ${esc(nameOf(entry.other))}${entry.why === 'called' ? ', called in' : entry.why === 'due' ? ', due' : ''}` : ''
    const what = `${DONE[entry.side]}${entry.auto ? ' at price' : ''}${entry.side === 'missed' ? ` ${sideName(entry.order).toLowerCase()}` : ''}${other}${entry.secret ? LOCK : ''}`
    return `<tr><td>${time}</td><td class="l">${what}</td><td class="l">${entry.stock ? entry.stock.toUpperCase() : ''}</td><td class="wide">${entry.qty === null ? '' : amount(entry.qty)}</td><td>${entry.price === null ? '' : price(entry.price)}</td><td class="${tone(entry.gain)}">${entry.gain === null ? '' : signed(entry.gain)}</td></tr>`
  }))
}

const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function offers(person) {
  const list = data.offers.filter(entry => entry.to === person.id || entry.from === person.id)
  if (!list.length) return empty('No offers')
  return table([['From', 1], ['To', 1], ['Offer', 1], ['Price'], ['']], list.map(entry => {
    const buttons = entry.to === data.me.id
      ? `<button type="button" class="pill go" data-answer="${entry.id}" data-accept="1">Accept</button><button type="button" class="pill" data-answer="${entry.id}">Decline</button>`
      : entry.from === data.me.id ? `<button type="button" class="pill" data-answer="${entry.id}">Cancel</button>` : ''
    const lock = entry.secret ? LOCK : ''
    if (entry.kind === 'loan') {
      const owed = entry.amount + Math.floor(entry.amount * entry.rate / 10000)
      return `<tr><td>${esc(nameOf(entry.from))}</td><td class="l">${esc(nameOf(entry.to))}</td><td class="l">Loan at ${(entry.rate / 100).toFixed(entry.rate % 100 ? 2 : 0)}%${lock}<small class="each">due ${when(entry.due)}</small></td><td>${cash(entry.amount)}<small class="each">${cash(owed)} back</small></td><td class="acts">${buttons}</td></tr>`
    }
    const stock = data.stocks.find(item => item.id === entry.stock)
    const each = entry.qty ? Math.round(entry.total / entry.qty) : 0
    return `<tr><td>${esc(nameOf(entry.from))}</td><td class="l">${esc(nameOf(entry.to))}</td><td class="l">${amount(entry.qty)} ${ticker(stock)}${lock}</td><td>${cash(entry.total)}<small class="each">${price(each)} each</small></td><td class="acts">${buttons}</td></tr>`
  }))
}

function loans(person) {
  const list = data.loans.filter(loan => loan.lender === person.id || loan.borrower === person.id)
  if (!list.length) return empty('No loans')
  return table([['Lender', 1], ['Borrower', 1], ['Lent'], ['Owed'], ['Due', 'wide'], ['']], list.map(loan => {
    const button = loan.borrower === data.me.id
      ? `<button type="button" class="pill go" data-repay="${loan.id}">Repay</button>`
      : loan.lender === data.me.id ? `<button type="button" class="pill" data-call="${loan.id}">Call in</button>` : ''
    return `<tr><td>${esc(nameOf(loan.lender))}${loan.secret ? LOCK : ''}</td><td class="l">${esc(nameOf(loan.borrower))}</td><td>${cash(loan.principal)}</td><td>${cash(loan.owed)}</td><td class="wide">${loan.defaulted ? '<span class="down">Overdue</span>' : when(loan.due)}</td><td class="acts">${button}</td></tr>`
  }))
}

function renderPeople() {
  const admin = data.me.role === 'admin'
  const house = { ...HOUSE, cash: data.house, equity: data.house, free: data.house, pos: {} }
  const ranked = [...data.players, house].sort((a, b) => b.equity - a.equity)
  ui.person ??= admin ? ranked[0].id : data.me.id
  const person = ranked.find(player => player.id === ui.person) ?? ranked[0]
  reorder($('people'), 'person', () => html($('people'), ranked.map((player, i) =>
    `<button type="button" class="card" style="--i:${i}" data-person="${player.id}" aria-pressed="${player.id === person.id}">${face(player)}<b>${player.name}</b><span>${cash(player.equity)}</span></button>`).join('')))

  html($('person'), `<div class="person-head">${face(person)}<div><h2>${person.name}</h2><p class="rolls" id="worth"></p></div></div>`)
  roll($('worth'), cash(person.equity))

  const free = Math.max(0, person.free)
  let value = 0
  let gain = 0
  const parts = [...data.stocks.map(stock => {
    const { q, basis } = person.pos[stock.id] ?? { q: 0, basis: 0 }
    const size = Math.abs(q) * stock.price
    value += size
    gain += q > 0 ? size - basis : basis - size
    return { size, short: q < 0, color: tint(data.stocks, stock.id) }
  }), { size: free, short: false, color: 'var(--lifted)' }]
  const owes = data.loans.filter(loan => loan.borrower === person.id).reduce((sum, loan) => sum + loan.owed, 0)
  html($('stats'), `<div><dt>Cash</dt><dd class="${person.free < 0 ? 'down' : ''}">${cash(person.free)}</dd></div>${owes ? `<div><dt>Owes</dt><dd class="down">${cash(owes)}</dd></div>` : ''}<div><dt>Holdings</dt><dd>${cash(value)}</dd></div><div><dt>Profit</dt><dd class="${tone(gain)}">${signed(gain)}</dd></div>`)
  const split = $('split')
  if (!split.children.length) {
    split.innerHTML = parts.map(part => `<i style="flex:0 0 0;--tint:${part.color}"></i>`).join('')
    void split.offsetWidth
  }
  const whole = value + free
  parts.forEach((part, i) => {
    split.children[i].style.flexGrow = whole ? part.size / whole : 0
    split.children[i].classList.toggle('short', part.short)
    split.children[i].classList.toggle('none', !part.size)
  })

  $('money').hidden = !admin
  const self = person.id === data.me.id
  $('deals').hidden = self || person.id === 'house'
  $('giveShares').hidden = admin
  $('tabs').hidden = person.id === 'house'
  const waiting = self ? data.offers.filter(entry => entry.to === data.me.id).length : 0
  segments($('tabs'), [['Holdings', 'holdings'], ['Activity', 'activity'], ['Orders', 'orders'], [waiting ? `Offers <i class="count">${waiting}</i>` : 'Offers', 'offers'], ['Loans', 'loans']], ui.tab, tab => { ui.tab = tab; renderPeople() })
  html($('book'), { activity, orders, offers, loans }[ui.tab]?.(person) ?? holdings(person))
}

function enterPerson() {
  const head = $('person')
  head.classList.remove('swap')
  void head.offsetWidth
  head.classList.add('swap')
}

function renderPage() {
  const now = page()
  const moved = document.body.dataset.page !== now
  const gaming = now.startsWith('casino/')
  document.body.dataset.page = now
  document.body.dataset.mode = gaming ? 'casino' : 'market'
  $('marketPage').hidden = now !== 'market'
  $('peoplePage').hidden = now !== 'portfolios'
  $('guidePage').hidden = now !== 'guide'
  $('gramPage').hidden = now !== 'gram'
  $('predictPage').hidden = now !== 'predict'
  $('leadersPage').hidden = now !== 'leaders'
  const tableView = now === 'casino/live'
  $('casinoPage').hidden = !gaming || tableView
  $('livePage').hidden = !tableView
  $('pages').hidden = gaming
  $('games').hidden = !gaming
  $('market').hidden = gaming
  for (const nav of [$('pages'), $('games'), $('modes')]) {
    for (const link of nav.children) {
      const on = nav.id === 'modes' ? link.hash.startsWith('#casino') === gaming : link.hash === '#' + now
      if (on) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    slide(nav)
  }
  if (gaming && !tableView) casino.mount(now.slice(7))
  if (tableView) live?.render()
  if (!moved) return
  if (now === 'gram') gram?.render()
  if (now === 'predict') renderPredict()
  if (now === 'leaders') renderLeaders()
  enter($({ market: 'marketPage', portfolios: 'peoplePage', guide: 'guidePage', gram: 'gramPage', predict: 'predictPage', leaders: 'leadersPage', 'casino/live': 'livePage' }[now] ?? 'casinoPage'))
  if (now === 'guide') guess()
  if (now === 'market' && chart.id) chart.intro()
}

async function loadPictures() {
  const wanted = data.players.filter(player => player.picture && pictures.get(player.id)?.v !== player.picture)
  if (!wanted.length) return
  const found = await Promise.all(wanted.map(async ({ id }) => {
    try {
      const { v, data: source } = await api(`face?id=${id}`)
      const url = URL.createObjectURL(await (await fetch(source)).blob())
      const old = pictures.get(id)
      pictures.set(id, { v, url })
      if (old) setTimeout(() => URL.revokeObjectURL(old.url), 5000)
      return true
    } catch {
      return false
    }
  }))
  if (data && found.some(Boolean)) render()
}

function apply(next) {
  if (!next.stocks || next.v < data?.v) return
  const before = data
  data = next
  loadPictures()
  if (!before) return start()
  const target = $('target')
  const old = before.stocks.find(stock => stock.id === ui.stock).price
  if (target && target !== document.activeElement && parse(target.value) === old) target.value = (current().price / 100).toFixed(2)
  render(before)
}

function seen() {
  try { return Number(localStorage.getItem('seas-seen-' + data.me.id) ?? 0) } catch { return 0 }
}

function markSeen() {
  const last = data.chat.at(-1)?.id ?? 0
  try { localStorage.setItem('seas-seen-' + data.me.id, last) } catch {}
}

function message(entry, prev) {
  const when = new Date(entry.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  if (entry.kind === 'trade') {
    const stock = data.stocks.find(item => item.id === entry.stock)
    return `<div class="card-trade ${KIND[entry.side] ?? ''}" data-msg="${entry.id}">${faceOf(entry.who)}<div><b>${esc(nameOf(entry.who))} ${DONE[entry.side].toLowerCase()} ${amount(entry.qty)} ${ticker(stock)} at ${price(entry.price)}</b><p>${esc(entry.text)}</p><small>${when}</small></div></div>`
  }
  if (entry.kind === 'win') {
    return `<div class="card-trade lift" data-msg="${entry.id}">${faceOf(entry.who)}<div><b>${esc(nameOf(entry.who))} won ${cash(entry.pay)} on ${GAME_NAMES[entry.game]}</b><p>${(entry.mult / 10000).toFixed(2)}× on a ${cash(entry.bet)} bet</p><small>${when}</small></div></div>`
  }
  const cont = prev?.kind === 'text' && prev.who === entry.who && entry.t - prev.t < 300000
  return `<div class="msg${entry.who === data.me.id ? ' mine' : ''}${cont ? ' cont' : ''}" data-msg="${entry.id}">${faceOf(entry.who)}<div><small>${esc(nameOf(entry.who))} · ${when}</small><p>${esc(entry.text)}</p></div></div>`
}

function renderChat() {
  const box = $('messages')
  const last = data.chat.at(-1)
  const unread = Boolean(last && last.id > seen() && last.who !== data.me.id)
  $('unread').hidden = ui.chat || !unread
  if (!ui.chat) return
  const before = Number(box.lastElementChild?.dataset.msg ?? 0)
  const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60
  html(box, data.chat.map((entry, i) => message(entry, data.chat[i - 1])).join('') || empty('No messages'))
  for (const el of box.querySelectorAll('[data-msg]')) if (before && Number(el.dataset.msg) > before) el.classList.add('new-msg')
  if (bottom || !before) box.scrollTop = box.scrollHeight
  markSeen()
}

function openChat(open) {
  ui.chat = open
  $('chat').hidden = !open
  $('chatOpen').setAttribute('aria-expanded', open)
  if (open) {
    delete $('messages').dataset.last
    renderChat()
    $('messages').scrollTop = $('messages').scrollHeight
    $('line').focus()
  } else if (data) renderChat()
}

function notice(before) {
  if (!before?.book || !data.book) return
  const old = new Set(before.offers.map(entry => entry.id))
  for (const entry of data.offers) {
    if (entry.to !== data.me.id || old.has(entry.id)) continue
    say(entry.kind === 'loan' ? `${nameOf(entry.from)} offered to lend you ${cash(entry.amount)}` : `${nameOf(entry.from)} offered you ${amount(entry.qty)} ${entry.stock.toUpperCase()} for ${cash(entry.total)}`)
  }
  const seenAt = before.book.log[0]?.t ?? 0
  for (const entry of data.book.log) {
    if (entry.t <= seenAt) break
    if (entry.side === 'received') say(`${nameOf(entry.other)} sent you ${cash(entry.gain)}`)
    if (entry.side === 'gave') say(`${nameOf(entry.other)} bought ${amount(entry.qty)} ${entry.stock.toUpperCase()} from you`)
    if (entry.side === 'charged') say(entry.why === 'called' ? `${nameOf(entry.other)} called in your loan for ${cash(-entry.gain)}` : `Your loan from ${nameOf(entry.other)} was due: ${cash(-entry.gain)} taken`, true)
    if (entry.side === 'paid') say(`${nameOf(entry.other)} repaid you ${cash(entry.gain)}`)
    if (entry.side === 'borrowed') say(`You borrowed ${cash(entry.gain)} from ${nameOf(entry.other)}`)
  }
}

const BOARDS = [['Worth', 'worth'], ['Stocks', 'stocks'], ['Casino', 'casino'], ['Best trade', 'trade'], ['Biggest win', 'win']]

function scoreOf(player, board) {
  const earn = player.earn ?? { stock: 0, casino: 0, best: { stock: 0, casino: 0 } }
  return { worth: player.equity, stocks: earn.stock, casino: earn.casino, trade: earn.best?.stock ?? 0, win: earn.best?.casino ?? 0 }[board]
}

function renderLeaders() {
  if (page() !== 'leaders') return
  ui.board ??= 'worth'
  segments($('boards'), BOARDS, ui.board, board => { ui.board = board; renderLeaders() })
  const ranked = data.players.filter(player => player.id !== 'admin').map(player => ({ player, value: scoreOf(player, ui.board) })).sort((a, b) => b.value - a.value)
  html($('leaders'), ranked.map(({ player, value }, i) => `<div class="leader ${i < 3 ? 'top' + (i + 1) : ''} ${player.id === data.me.id ? 'mine' : ''}" style="--i:${i}"><span class="rank">${i + 1}</span>${face(player)}<b>${esc(player.name)}</b><span class="score ${ui.board === 'worth' ? '' : tone(value)}">${ui.board === 'worth' ? cash(value) : signed(value)}</span>${player.id === data.me.id ? `<button type="button" class="pill go" data-flex="${ui.board}">Flex</button>` : ''}</div>`).join(''))
}

$('leaders').addEventListener('click', e => {
  const button = e.target.closest('[data-flex]')
  if (button) send(button, 'flex', { board: button.dataset.flex }, 'Posted to Shatteredgram')
})

const stamp = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function renderPredict() {
  if (page() !== 'predict') return
  const admin = data.me.role === 'admin'
  $('ask').hidden = !admin
  const list = [...(data.markets ?? [])].reverse()
  html($('markets'), list.length ? list.map(market => {
    const total = market.pool.reduce((a, b) => a + b, 0)
    const mine = market.bets.find(bet => bet.who === data.me.id)
    const status = { open: market.closes ? `Closes ${stamp(market.closes)}` : 'Open', locked: 'Betting closed', settled: 'Settled', void: 'Cancelled' }[market.status]
    const options = market.options.map((option, i) => {
      const share = total ? market.pool[i] / total : 0
      const odds = market.pool[i] ? total / market.pool[i] : 0
      const canBet = market.status === 'open' && !admin && (!mine || mine.option === i)
      const canSettle = admin && (market.status === 'open' || market.status === 'locked')
      return `<div class="option ${market.winner === i ? 'won' : ''} ${mine?.option === i ? 'picked' : ''}"><div class="fillbar" style="width:${(share * 100).toFixed(1)}%"></div><span>${esc(option)}</span><small>${odds ? odds.toFixed(2) + '×' : ''}</small><b>${cash(market.pool[i])}</b>${canBet ? `<button type="button" class="pill go" data-stake="${market.id}" data-option="${i}">Bet</button>` : ''}${canSettle ? `<button type="button" class="pill" data-settle="${market.id}" data-option="${i}">Won</button>` : ''}</div>`
    }).join('')
    const backers = market.bets.length ? `<div class="backers">${market.bets.map(bet => faceOf(bet.who)).join('')}</div>` : ''
    const live = market.status === 'open' || market.status === 'locked'
    return `<article class="market-card ${market.status}"><header><h3>${esc(market.q)}</h3><small>${status}</small></header>${options}<footer>${backers}<span>${cash(total)} in the pool${mine ? ` · yours ${cash(mine.amount)}` : ''}</span>${admin && market.status === 'open' ? `<button type="button" class="plain" data-lock="${market.id}">Close betting</button>` : ''}${admin && live ? `<button type="button" class="plain" data-void="${market.id}">Cancel and refund</button>` : ''}</footer></article>`
  }).join('') : empty('No predictions yet'))
}

$('markets').addEventListener('click', async e => {
  const el = e.target.closest('[data-stake],[data-settle],[data-lock],[data-void]')
  if (!el) return
  if (el.dataset.stake) {
    ui.staking = { id: Number(el.dataset.stake), option: Number(el.dataset.option) }
    const market = data.markets.find(item => item.id === ui.staking.id)
    $('stakeTitle').textContent = `${market.options[ui.staking.option]}`
    $('stakeAmount').value = ''
    $('stake').showModal()
    return
  }
  if (el.dataset.settle) return send(el, 'settle', { id: Number(el.dataset.settle), option: Number(el.dataset.option) }, 'Settled')
  if (el.dataset.lock) return send(el, 'lock', { id: Number(el.dataset.lock) }, 'Betting closed')
  if (el.dataset.void) return send(el, 'void', { id: Number(el.dataset.void) }, 'Cancelled and refunded')
})

$('stakeForm').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'go') return
  e.preventDefault()
  const amountRaw = parse($('stakeAmount').value) * 100
  if (!(amountRaw >= 100)) return say('Enter a valid amount', true)
  if (await send($('stakeGo'), 'stake', { ...ui.staking, amount: amountRaw }, 'Bet placed')) $('stake').close()
})

$('ask').addEventListener('submit', async e => {
  e.preventDefault()
  const options = $('askOptions').value.split('\n').map(line => line.trim()).filter(Boolean)
  const closes = $('askCloses').value ? new Date($('askCloses').value).getTime() : null
  if (await send($('askGo'), 'ask', { question: $('askQuestion').value, options, ...(closes && { closes }) }, 'Prediction posted')) {
    $('askQuestion').value = ''
    $('askOptions').value = ''
    $('askCloses').value = ''
  }
})

function showNotice() {
  const note = data.notice
  if (!note) return
  let seen = 0
  try {
    seen = Number(localStorage.getItem('seas-notice') ?? 0)
  } catch {}
  if (seen >= note.id || $('notice').open || $('shoutBox').open) return
  $('noticeTitle').textContent = note.title
  html($('noticeBody'), `${note.text ? `<p>${esc(note.text)}</p>` : ''}${note.mine ? `<p class="yours">${esc(note.mine)}</p>` : ''}<dl class="penalties">${Object.entries(note.lines ?? {}).map(([id, line]) => `<div><dt>${esc(nameOf(id))}</dt><dd>${esc(line)}</dd></div>`).join('')}</dl>`)
  $('notice').dataset.id = note.id
  $('notice').showModal()
}

$('notice').addEventListener('close', () => {
  try {
    localStorage.setItem('seas-notice', $('notice').dataset.id)
  } catch {}
})

function render(before) {
  notice(before)
  showNotice()
  gram ??= new Gram($('gram'), { data: () => data, api, send, say, esc, cash, price, amount, ticker, faceOf, nameOf, html, segments, photo, shrink, games: GAME_NAMES, done: DONE, kind: KIND, apply: next => { round++; apply(next) } })
  if (page() === 'gram') gram.render()
  live ??= new Live($('live'), { data: () => data, send, say, esc, cash, faceOf, nameOf, html, segments, parse })
  if (page() === 'casino/live') live.render()
  renderPredict()
  renderLeaders()

  renderBar()
  renderChat()
  casino?.render()
  renderList(before)
  renderHead()
  renderPeople()
  updateTicket()
}

function select(id) {
  if (id === ui.stock) return
  ui.stock = id
  renderList()
  renderHead()
  if (data.me.role === 'admin') $('target').value = (current().price / 100).toFixed(2)
  updateTicket()
}

function start() {
  $('login').hidden = true
  $('app').hidden = false
  chart ??= new Chart($('chart'))
  if (!marks) {
    marks = new Marks($('chart'), chart, { face: faceOf, line: tell })
    chart.overlay = view => marks.place(view)
  }
  casino ??= new Casino({
    data: () => data,
    parse,
    cash,
    esc,
    segments,
    faceOf,
    nameOf,
    api,
    apply: next => { round++; apply(next); schedule() },
    fail: error => {
      if (error.status === 401) return signedOut()
      say(error.status ? error.message : 'Connection lost', true)
    },
    say,
    shake,
    pop,
    send: (button, action, body, done) => send(button, action, body, done),
    refreshBar: () => renderBar(),
    cheer: mult => { if (mult >= 100000) shares(); else pop($('summary')) }
  })
  tools ??= new Tools(chart, $('chart'), {
    save: note => quiet('draw', { stock: ui.stock, note }),
    remove: id => quiet('erase', { stock: ui.stock, id }),
    label: order => orderText(order)
  })
  const ranges = () => segments($('ranges'), RANGES, ui.range, range => { ui.range = range; chart.setRange(range); ranges() })
  const styles = () => segments($('styles'), STYLES, ui.style, style => { ui.style = style; chart.setStyle(style); styles() })
  ranges()
  styles()
  useTool(ui.tool)
  renderPage()
  buildTicket()
  render()
  schedule()
}

function useTool(mode) {
  ui.tool = mode
  tools.use(mode)
  $('chart').classList.toggle('drawing', mode !== 'move')
  for (const button of $('tools').children) button.setAttribute('aria-pressed', button.dataset.tool === mode)
  slide($('tools'))
}

async function quiet(action, body) {
  try {
    const result = await api(action, body)
    round++
    apply(result)
    schedule()
  } catch (error) {
    if (error.status === 401) return signedOut()
    say(error.status ? error.message : 'Connection lost', true)
  }
}

function signedOut() {
  clearTimeout(timer)
  openChat(false)
  round++
  data = null
  $('settings').close()
  keep(null)
  ui.tab = 'holdings'
  ui.person = null
  delete document.body.dataset.page
  ui.side = 'buy'
  ui.when = 'now'
  $('app').hidden = true
  $('login').hidden = false
  document.title = 'Shattered Seas'
  $('loginForm').elements.username.focus()
}

async function refresh() {
  if (!data) return
  clearTimeout(timer)
  const mine = ++round
  try {
    const next = await api('state?v=' + data.v)
    if (mine === round) apply(next)
  } catch (error) {
    if (error.status === 401 && mine === round) return signedOut()
  }
  if (mine === round) schedule()
}

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(() => (document.hidden ? schedule() : refresh()), 1500)
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })

$('list').addEventListener('click', e => {
  const row = e.target.closest('.row')
  if (row) select(row.dataset.id)
})

$('book').addEventListener('click', e => {
  const repayment = e.target.closest('[data-repay]')
  if (repayment) return send(repayment, 'repay', { id: Number(repayment.dataset.repay) }, 'Loan repaid')
  const flow = e.target.closest('[data-flow]')
  if (flow) {
    ui.flow = flow.dataset.flow
    return renderPeople()
  }
  const calling = e.target.closest('[data-call]')
  if (calling) return send(calling, 'callin', { id: Number(calling.dataset.call) }, 'Loan called in')
  const reply = e.target.closest('[data-answer]')
  if (reply) {
    const accept = Boolean(reply.dataset.accept)
    return send(reply, 'answer', { id: Number(reply.dataset.answer), accept }, accept ? 'Offer accepted' : reply.textContent === 'Cancel' ? 'Offer cancelled' : 'Offer declined')
  }
  const cancel = e.target.closest('[data-cancel]')
  if (cancel) return send(cancel, 'cancel', { id: Number(cancel.dataset.cancel) }, 'Order cancelled')
  const button = e.target.closest('[data-open]')
  if (!button) return
  select(button.dataset.open)
  location.hash = 'market'
})

let dealing = null

function openDeal(kind) {
  const person = data.players.find(player => player.id === ui.person)
  dealing = { kind, to: person.id }
  const shares = kind === 'shares'
  const loan = kind === 'loan'
  $('dealTitle').textContent = shares ? `Offer shares to ${person.name}` : loan ? `Lend money to ${person.name}` : `Send money to ${person.name}`
  $('dealStock').hidden = $('dealQty').hidden = !shares
  $('dealRate').hidden = $('dealDue').hidden = !loan
  $('dealNote').hidden = shares || loan
  $('dealAmountName').textContent = shares ? 'Price for all' : 'Amount'
  $('dealGo').textContent = shares || loan ? 'Send offer' : 'Send'
  const tomorrow = new Date(Date.now() + 864e5)
  tomorrow.setMinutes(tomorrow.getMinutes() - tomorrow.getTimezoneOffset())
  $('dealWhen').value = tomorrow.toISOString().slice(0, 16)
  $('dealSecret').checked = false
  dealFee()
  $('dealInterest').value = '10'
  const owned = data.stocks.filter(stock => (data.book.pos[stock.id]?.q ?? 0) > 0)
  $('dealPick').innerHTML = owned.map(stock => `<option value="${stock.id}">${ticker(stock)} · ${amount(data.book.pos[stock.id].q)} owned</option>`).join('')
  for (const id of ['dealShares', 'dealAmount', 'dealText']) $(id).value = ''
  if (shares && !owned.length) return say('You have no shares to offer', true)
  $('deal').showModal()
}

$('giveMoney').addEventListener('click', () => openDeal('money'))
$('giveShares').addEventListener('click', () => openDeal('shares'))
$('giveLoan').addEventListener('click', () => openDeal('loan'))

function dealFee() {
  const amountRaw = (parse($('dealAmount').value) || 0) * 100
  let value = amountRaw
  if (dealing?.kind === 'shares') {
    const stock = data.stocks.find(item => item.id === $('dealPick').value)
    value = Math.max(amountRaw, (parse($('dealShares').value) || 0) * (stock?.price ?? 0))
  }
  $('dealFee').textContent = cash(Math.max(100, Math.ceil(value * 500 / 10000)))
}
for (const id of ['dealAmount', 'dealShares', 'dealPick']) $(id).addEventListener('input', dealFee)
$('dealForm').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'go') return
  e.preventDefault()
  const amountRaw = parse($('dealAmount').value) * 100
  const secret = $('dealSecret').checked ? { secret: true } : {}
  const button = $('dealGo')
  let done
  if (dealing.kind === 'money') {
    if (!(amountRaw >= 100)) return say('Enter a valid amount', true)
    const note = $('dealText').value.trim()
    done = await send(button, 'send', { to: dealing.to, amount: amountRaw, ...(note && { note }), ...secret }, `Sent ${cash(amountRaw)} to ${nameOf(dealing.to)}`)
  } else if (dealing.kind === 'loan') {
    const rate = Math.round(Number($('dealInterest').value) * 100)
    const due = new Date($('dealWhen').value).getTime()
    if (!(amountRaw >= 100)) return say('Enter a valid amount', true)
    if (!Number.isInteger(rate) || rate < 0) return say('Enter the interest', true)
    if (!(due > Date.now())) return say('Pick a due date', true)
    done = await send(button, 'lend', { to: dealing.to, amount: amountRaw, rate, due, ...secret }, `Loan offer sent to ${nameOf(dealing.to)}`)
  } else {
    const qty = parse($('dealShares').value)
    if (!(qty > 0) || !(amountRaw >= 0)) return say('Enter shares and a price', true)
    done = await send(button, 'offer', { to: dealing.to, stock: $('dealPick').value, qty, total: amountRaw, ...secret }, `Offer sent to ${nameOf(dealing.to)}`)
  }
  if (done) $('deal').close()
})

$('people').addEventListener('click', e => {
  const card = e.target.closest('.card')
  if (!card) return
  if (ui.person === card.dataset.person) return
  ui.person = card.dataset.person
  renderPeople()
  enterPerson()
})

$('money').addEventListener('submit', async e => {
  e.preventDefault()
  const input = $('amount')
  const value = parse(input.value)
  const button = e.submitter ?? e.target.querySelector('button')
  const adding = button.value === '1'
  const player = data.players.find(entry => entry.id === ui.person) ?? HOUSE
  if (!Number.isSafeInteger(value) || value <= 0) return say('Enter a valid amount', true)
  const done = await send(button, 'money', { player: player.id, amount: value * (adding ? 100 : -100) },
    adding ? `Added ${price(value)} to ${player.name}` : `Removed ${price(value)} from ${player.name}`)
  if (done) input.value = ''
})

$('bailout').addEventListener('click', async e => {
  if (await send(e.currentTarget, 'bailout', {}, 'Misty Conglomerate bailed you out')) shares()
})

window.addEventListener('hashchange', () => {
  if (!data) return
  renderPage()
  renderHead()
})

$('market').addEventListener('click', async e => {
  const button = e.target.closest('.switch')
  if (!button) return
  await send(button, 'market', { open: !data.open })
})

function guess() {
  const now = Number($('guess').value)
  $('guessPrice').textContent = price(now * 100)
  for (const [id, gain] of [['long', 5 * (now - 10)], ['short', 5 * (10 - now)]]) {
    const el = $(id + 'Gain')
    roll(el, signed(gain * 10000))
    el.classList.toggle('up', gain > 0)
    el.classList.toggle('down', gain < 0)
    $(id + 'Bar').style.setProperty('--s', gain / 100)
    $(id + 'Bar').classList.toggle('down', gain < 0)
  }
}

$('guess').addEventListener('input', guess)

$('faces').addEventListener('click', e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'
  e.currentTarget.setAttribute('aria-pressed', on)
  marks.toggle(on)
})

$('tools').addEventListener('click', e => {
  const button = e.target.closest('[data-tool]')
  if (button) useTool(button.dataset.tool)
})

$('chatOpen').addEventListener('click', () => openChat(!ui.chat))
$('shout').addEventListener('click', () => {
  $('shoutTitle').value = ''
  $('shoutText').value = ''
  $('shoutBox').showModal()
  $('shoutTitle').focus()
})
$('shoutForm').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'go') return
  e.preventDefault()
  const title = $('shoutTitle').value.trim()
  const text = $('shoutText').value.trim()
  if (!title) return say('Write a title', true)
  if (!(await send($('shoutGo'), 'notice', { title, text }, 'Sent to everyone'))) return
  try {
    localStorage.setItem('seas-notice', data.notice?.id ?? 0)
  } catch {}
  if ($('shoutPost').checked) await send($('shoutGo'), 'post', { text: text ? `${title}. ${text}` : title })
  $('shoutBox').close()
})
$('chatClose').addEventListener('click', () => openChat(false))
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.chat && !$('settings').open) openChat(false) })

$('say').addEventListener('submit', async e => {
  e.preventDefault()
  const input = $('line')
  const text = input.value.trim()
  if (!text) return
  const button = e.target.querySelector('button')
  button.disabled = true
  try {
    const result = await api('chat', { text })
    input.value = ''
    round++
    apply(result)
    schedule()
  } catch (error) {
    if (error.status === 401) return signedOut()
    say(error.status ? error.message : 'Connection lost', true)
  }
  button.disabled = false
  input.focus()
})

$('company').addEventListener('submit', async e => {
  e.preventDefault()
  const name = $('companyName').value
  await send(e.target.querySelector('button'), 'company', { name }, `Renamed to ${name.trim()}`)
})

$('me').addEventListener('click', () => $('settings').showModal())
$('done').addEventListener('click', () => $('settings').close())
$('settings').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close() })
$('pick').addEventListener('click', () => $('file').click())
$('drop').addEventListener('click', e => send(e.currentTarget, 'picture', { picture: null }))
$('file').addEventListener('change', async e => {
  const [file] = e.target.files
  e.target.value = ''
  if (!file) return
  let picture
  try {
    picture = await shrink(file)
  } catch {
    return say('That picture does not work', true)
  }
  await send($('pick'), 'picture', { picture })
})

$('logout').addEventListener('click', signedOut)

$('loginForm').addEventListener('submit', async e => {
  e.preventDefault()
  const form = e.target
  const button = form.querySelector('button')
  button.disabled = true
  $('loginError').textContent = ''
  try {
    const next = await api('login', { username: form.elements.username.value, password: form.elements.password.value })
    keep(next.token)
    form.reset()
    apply(next)
  } catch (error) {
    $('loginError').textContent = error.status ? error.message : 'Connection lost'
    shake(form)
  }
  button.disabled = false
})

async function resume() {
  if (!token) return signedOut()
  try {
    apply(await api('state'))
  } catch (error) {
    if (error.status === 401) return signedOut()
    setTimeout(resume, 2000)
  }
}

resume()
