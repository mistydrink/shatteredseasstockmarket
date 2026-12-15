import { Chart } from './chart.js'
import { API } from './config.js'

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
const DONE = { buy: 'Bought', sell: 'Sold', short: 'Shorted', cover: 'Covered', liquidated: 'Liquidated' }

const ui = { stock: 'kah', side: 'buy', tab: null, player: null, range: 0, style: 'line' }
let data = null
let chart = null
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
const nameOf = id => data.stocks.find(stock => stock.id === id).name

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
  el.onclick = e => {
    const button = e.target.closest('button')
    if (button) choose(options[[...el.children].indexOf(button)][1])
  }
}

function spark(stock) {
  const hist = stock.hist.slice(-24)
  const values = hist.length > 1 ? hist.map(point => point[1]) : [stock.price, stock.price]
  const low = Math.min(...values)
  const span = Math.max(...values) - low
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${(i / (values.length - 1) * 68).toFixed(1)} ${(span ? 26 - (v - low) / span * 24 : 14).toFixed(1)}`).join('')
  const diff = stock.price - values[0]
  const color = diff > 0 ? 'var(--up)' : diff < 0 ? 'var(--down)' : 'var(--soft)'
  return `<svg viewBox="0 0 68 28" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"/></svg>`
}

function renderList(before) {
  const list = $('list')
  if (!list.children.length) {
    list.innerHTML = data.stocks.map(stock => `<button type="button" class="row" data-id="${stock.id}"></button>`).join('')
  }
  data.stocks.forEach((stock, i) => {
    const row = list.children[i]
    const move = change(stock)
    html(row, `<span><b>${stock.name}</b>${stock.full ? `<small>${stock.full}</small>` : ''}</span>${spark(stock)}<span class="price">${price(stock.price)}<small class="${tone(move.diff)}">${percent(move)}</small></span>`)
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
  html($('stockName'), `${stock.name}${stock.full ? `<small>${stock.full}</small>` : ''}`)
  $('stockPrice').textContent = price(stock.price)
  $('stockChange').className = 'delta ' + tone(move.diff)
  $('stockChange').textContent = move.diff ? `${percent(move)} from ${price(move.last)}` : ''
  chart.canvas.setAttribute('aria-label', `${stock.name} ${price(stock.price)}`)
  chart.set(stock.id, stock.hist, data.now)
  document.title = `${stock.name} ${price(stock.price)}`
}

function renderBar() {
  const admin = data.me.role === 'admin'
  const label = data.open ? 'Market open' : 'Market closed'
  html($('market'), admin
    ? `<button type="button" class="switch" role="switch" aria-label="Market open" aria-checked="${data.open}"></button><span>${label}</span>`
    : `<span class="dot ${data.open ? 'on' : ''}"></span><span>${label}</span>`)
  $('who').textContent = data.me.name
  html($('summary'), admin ? '' : `<div><dt>Portfolio</dt><dd>${cash(data.book.equity)}</dd></div><div><dt>Cash</dt><dd>${cash(Math.max(0, data.book.free))}</dd></div>`)
}

function limit(side) {
  const stock = current()
  const held = data.book.pos[stock.id]?.q ?? 0
  const spend = raw => (stock.price ? Math.max(0, Math.floor(raw / stock.price)) : 0)
  if (side === 'buy') return held < 0 ? 0 : spend(data.book.free)
  if (side === 'short') return held > 0 ? 0 : spend(data.book.free)
  if (side === 'sell') return Math.max(0, held)
  return Math.min(Math.max(0, -held), spend(data.book.cash))
}

function say(text, bad) {
  const status = $('status')
  status.textContent = text
  status.className = 'status' + (bad ? ' bad' : '')
}

async function send(button, action, body, done) {
  button.disabled = true
  button.dataset.busy = '1'
  try {
    const result = await api(action, body)
    round++
    apply(result)
    if (done) say(done)
    return true
  } catch (error) {
    if (error.status === 401) return signedOut()
    say(error.status ? error.message : 'Connection lost', true)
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
      <div class="quick six">${[-50, -25, -10, 10, 25, 50].map(n => `<button type="button" data-nudge="${n}">${n > 0 ? '+' : '−'}${Math.abs(n)}%</button>`).join('')}</div>
      <div class="lines"><div><dt>Now</dt><dd id="from"></dd></div><div><dt>Change</dt><dd id="move"></dd></div></div>
      <button class="primary" type="submit" id="submit"></button>
      <p class="status" id="status" role="status"></p>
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
      <div class="field"><label for="qty">Units</label><input id="qty" inputmode="decimal" autocomplete="off" value="1"></div>
      <div class="quick">${[25, 50, 75, 100].map(n => `<button type="button" data-part="${n}">${n === 100 ? 'Max' : n + '%'}</button>`).join('')}</div>
      <div class="lines"><div><dt>Total</dt><dd id="total"></dd></div><div><dt>Available</dt><dd id="free"></dd></div></div>
      <button class="primary" type="submit" id="submit"></button>
      <p class="status" id="status" role="status"></p>
    </form>`
    ticket.onclick = e => {
      const part = Number(e.target.dataset.part)
      if (!part) return
      $('qty').value = String(Math.floor(limit(ui.side) * part / 100) / 100)
      updateTicket()
    }
  }
  ticket.oninput = () => { say(''); updateTicket() }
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
    button.textContent = valid ? `Set ${stock.name} to ${price(next)}` : `Set ${stock.name}`
    button.disabled = busy || !diff
    return
  }
  segments($('sides'), SIDES, ui.side, side => { ui.side = side; say(''); updateTicket() })
  const qty = parse($('qty').value)
  const valid = Number.isSafeInteger(qty) && qty > 0
  const max = limit(ui.side)
  $('total').textContent = cash(valid ? qty * stock.price : 0)
  $('free').textContent = `${amount(max)} units`
  button.className = 'primary ' + ui.side
  button.textContent = data.open ? `${SIDES.find(side => side[1] === ui.side)[0]} ${valid ? amount(qty) + ' ' : ''}${stock.name}` : 'Market closed'
  button.disabled = busy || !data.open || !valid || qty > max
}

async function submit(e) {
  e.preventDefault()
  const stock = current()
  const button = $('submit')
  if (button.disabled) return
  if (data.me.role === 'admin') {
    const next = parse($('target').value)
    await send(button, 'price', { stock: stock.id, price: next }, `${stock.name} is now ${price(next)}`)
    return
  }
  const qty = parse($('qty').value)
  await send(button, 'trade', { side: ui.side, stock: stock.id, qty, price: stock.price },
    `${DONE[ui.side]} ${amount(qty)} ${stock.name} at ${price(stock.price)}`)
}

const empty = text => `<div class="empty">${text}</div>`
const table = (heads, rows) => `<table><thead><tr>${heads.map(([text, kind]) => `<th scope="col" class="${kind === 1 ? 'l' : kind ?? ''}">${text}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`

function positions(book = data.book) {
  const held = data.stocks.filter(stock => book.pos[stock.id])
  if (!held.length) return empty('No positions')
  return table([['Stock', 1], ['Side', 1], ['Units'], ['Average', 'wide'], ['Price', 'wide'], ['Value'], ['Profit']], held.map(stock => {
    const { q, basis } = book.pos[stock.id]
    const size = Math.abs(q)
    const value = size * stock.price
    const gain = q > 0 ? value - basis : basis - value
    return `<tr><td><button type="button" data-open="${stock.id}">${stock.name}</button></td><td class="l">${q > 0 ? 'Long' : 'Short'}</td><td>${amount(size)}</td><td class="wide">${price(basis / size)}</td><td class="wide">${price(stock.price)}</td><td>${cash(value)}</td><td class="${tone(gain)}">${signed(gain)}</td></tr>`
  }))
}

function activity() {
  if (!data.book.log.length) return empty('No trades')
  return table([['Time', 1], ['Order', 1], ['Stock', 1], ['Units'], ['Price'], ['Profit']], data.book.log.map(entry =>
    `<tr><td>${new Date(entry.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td><td class="l">${DONE[entry.side]}</td><td class="l">${nameOf(entry.stock)}</td><td>${amount(entry.qty)}</td><td>${price(entry.price)}</td><td class="${tone(entry.gain)}">${entry.gain === null ? '' : signed(entry.gain)}</td></tr>`))
}

function players() {
  const open = data.players.find(player => player.id === ui.player)
  if (open) return positions(open)
  const admin = data.me.role === 'admin'
  const rows = admin ? data.players : [...data.players].sort((a, b) => b.equity - a.equity)
  const heads = [['Player', 1], ['Holdings', 'l wide'], ['Portfolio'], ['Cash', admin ? 'wide' : '']]
  if (admin) heads.push(['Money'])
  return table(heads, rows.map(player => {
    const held = data.stocks.filter(stock => player.pos[stock.id]).map(stock => {
      const { q } = player.pos[stock.id]
      return `${stock.name} ${amount(Math.abs(q))}${q < 0 ? ' short' : ''}`
    }).join(', ')
    const money = admin ? `<td><form data-player="${player.id}"><input aria-label="Amount for ${player.name}" inputmode="decimal" autocomplete="off"><button type="submit" value="1" aria-label="Add money to ${player.name}">+</button><button type="submit" value="-1" aria-label="Remove money from ${player.name}">−</button></form></td>` : ''
    return `<tr${player.id === data.me.id ? ' class="me"' : ''}><td><button type="button" data-view="${player.id}">${player.name}</button><small class="thin">${held}</small></td><td class="l wide">${held}</td><td>${cash(player.equity)}</td><td${admin ? ' class="wide"' : ''}>${cash(Math.max(0, player.free))}</td>${money}</tr>`
  }))
}

function renderBook() {
  const tabs = data.me.role === 'admin' ? [['Players', 'players']] : [['Portfolio', 'positions'], ['Activity', 'activity'], ['Players', 'players']]
  if (ui.player) tabs.push([data.players.find(player => player.id === ui.player).name, 'player'])
  ui.tab ??= tabs[0][1]
  segments($('tabs'), tabs, ui.player ? 'player' : ui.tab, tab => {
    if (tab === 'player') return
    ui.player = null
    ui.tab = tab
    renderBook()
  })
  const book = $('book')
  if (book.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return
  const view = { positions: () => positions(), activity, players }[ui.tab]
  html(book, view())
}

function apply(next) {
  if (!next.stocks || next.v < data?.v) return
  const before = data
  data = next
  if (!before) return start()
  const target = $('target')
  const old = before.stocks.find(stock => stock.id === ui.stock).price
  if (target && parse(target.value) === old) target.value = (current().price / 100).toFixed(2)
  render(before)
}

function render(before) {
  renderBar()
  renderList(before)
  renderHead()
  renderBook()
  updateTicket()
}

function select(id) {
  if (id === ui.stock) return
  ui.stock = id
  renderList()
  renderHead()
  if (data.me.role === 'admin') $('target').value = (current().price / 100).toFixed(2)
  say('')
  updateTicket()
}

function start() {
  $('login').hidden = true
  $('app').hidden = false
  chart ??= new Chart($('chart'))
  const ranges = () => segments($('ranges'), RANGES, ui.range, range => { ui.range = range; chart.setRange(range); ranges() })
  const styles = () => segments($('styles'), STYLES, ui.style, style => { ui.style = style; chart.setStyle(style); styles() })
  ranges()
  styles()
  buildTicket()
  render()
  schedule()
}

function signedOut() {
  clearTimeout(timer)
  round++
  data = null
  keep(null)
  ui.tab = null
  ui.player = null
  ui.side = 'buy'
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
  const { open, view } = e.target.dataset
  if (open) select(open)
  if (view) {
    ui.player = view
    renderBook()
  }
})

$('book').addEventListener('submit', async e => {
  e.preventDefault()
  const form = e.target
  const input = form.querySelector('input')
  const value = parse(input.value)
  const button = e.submitter ?? form.querySelector('button')
  const adding = button.value === '1'
  const player = data.players.find(entry => entry.id === form.dataset.player)
  if (!Number.isSafeInteger(value) || value <= 0) return say('Enter a valid amount', true)
  document.activeElement.blur()
  const done = await send(button, 'money', { player: player.id, amount: value * (adding ? 100 : -100) },
    adding ? `Added ${cash(value * 100)} to ${player.name}` : `Removed ${cash(value * 100)} from ${player.name}`)
  if (done) input.value = ''
})

$('market').addEventListener('click', async e => {
  const button = e.target.closest('.switch')
  if (!button) return
  await send(button, 'market', { open: !data.open })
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
