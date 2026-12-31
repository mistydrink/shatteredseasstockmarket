import { diceMult, kenoTable, limboChance, plinkoTable, wheelSegments, WHEEL_SIZE } from './odds.js?v=fa000d48'

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])
const WHEEL = [0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 37, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2]
const NAMES = { plinko: 'Plinko', dice: 'Dice', limbo: 'Limbo', mines: 'Mines', roulette: 'Roulette', blackjack: 'Blackjack', keno: 'Keno', wheel: 'Wheel' }
const label = n => (n === 37 ? '00' : String(n))
const green = n => n === 0 || n === 37
const SUITS = ['♠', '♥', '♦', '♣']
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
export const card = (n, hidden) => hidden ? '<span class="playing back"></span>' : `<span class="playing ${n % 52 >= 13 && n % 52 < 39 ? 'red' : ''}"><b>${RANKS[n % 13]}</b><i>${SUITS[Math.floor(n % 52 / 13)]}</i></span>`
const total = cards => {
  let v = 0
  let a = 0
  for (const c of cards) { const r = c % 13; v += r === 0 ? 11 : Math.min(10, r + 1); if (!r) a++ }
  while (v > 21 && a) { v -= 10; a-- }
  return v
}
const GEM = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10l4 6-9 12L3 9z" fill="#00d26a"/><path d="M3 9h18M7 3l2 6 3 12 3-12 2-6M9 9l3-6 3 6" fill="none" stroke="#04612f" stroke-width="1.2" stroke-linejoin="round"/></svg>'
const BOMB = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="14" r="7" fill="#ff4d4d"/><path d="M15 8l3-3M18 5l1.500-1.500M19 7h2M17 3V1" stroke="#ffd60a" stroke-width="1.800" stroke-linecap="round"/><circle cx="8.500" cy="11.500" r="2" fill="#ffb3b3"/></svg>'
const still = matchMedia('(prefers-reduced-motion: reduce)')
const wait = ms => new Promise(done => setTimeout(done, still.matches ? 0 : ms))
const multText = mult => (mult / 10000).toFixed(mult >= 1000000 ? 0 : 2) + '×'
const tone = mult => (mult < 10000 ? 'cold' : mult < 30000 ? 'warm' : mult < 100000 ? 'hot' : 'fire')

export class Casino {
  constructor(ctx) {
    this.ctx = ctx
    this.game = null
    this.held = 0
    this.risk = 'medium'
    this.rows = 12
    this.drops = 1
    this.target = 5000
    this.over = true
    this.limbo = 200
    this.mineCount = 3
    this.picks = new Set()
    this.wheelRisk = 'medium'
    this.spinAt = 0
    this.chips = new Map()
    this.history = []
    this.feedTab = 'all'
    this.balls = []
    this.angle = 0
    this.$ = id => document.getElementById(id)
    this.listen()
  }

  pending() { return this.held }

  bet() {
    return this.ctx.parse(this.$('bet').value) * 100
  }

  mount(game) {
    if (this.game === game) return this.render()
    this.game = game
    this.history = []
    cancelAnimationFrame(this.frame)
    this.frame = 0
    for (const b of this.balls) this.held = Math.max(0, this.held - b.out.pay)
    this.balls = []
    this.$('stage').className = 'stage ' + game
    this.$('stage').innerHTML = {
      plinko: '<canvas id="board" role="img" aria-label="Plinko board"></canvas><div class="hits" id="hits"></div>',
      dice: '<p class="big" id="roll">50.00</p><div class="track" id="track"><div class="fill" id="fill"></div><span class="puck" id="puck"></span><input type="range" id="slide" min="2" max="98" step="1" aria-label="Target"></div><div class="ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>',
      limbo: '<p class="big" id="limboShown">1.00×</p><div class="hits" id="hits"></div>',
      mines: `<div class="grid" id="grid">${Array.from({ length: 25 }, (_, i) => `<button type="button" class="tile" data-tile="${i}" aria-label="Tile ${i + 1}"></button>`).join('')}</div>`,
      roulette: '<div class="wheel-wrap"><canvas id="wheel" role="img" aria-label="Roulette wheel"></canvas><p class="landed" id="landed"></p></div><div class="felt" id="felt"></div>',
      blackjack: '<div class="hand" id="dealer"><p class="total" id="dealerTotal"></p><div class="cards" id="dealerCards"></div></div><p class="verdict" id="verdict"></p><div class="hand" id="player"><div class="cards" id="playerCards"></div><p class="total" id="playerTotal"></p></div>',
      keno: `<div class="keno-board" id="keno">${Array.from({ length: 40 }, (_, i) => `<button type="button" class="ball" data-ball="${i + 1}">${i + 1}</button>`).join('')}</div><div class="paytable" id="paytable"></div>`,
      wheel: '<div class="spinner"><canvas id="spinner" role="img" aria-label="Wheel"></canvas><span class="pointer"></span><p class="landed" id="wheelHit"></p></div><div class="legend" id="legend"></div>'
    }[game]
    this.$('options').innerHTML = {
      plinko: '<label>Risk</label><div class="segments" id="risk"></div><label for="rows">Rows</label><input type="range" id="rows" min="8" max="16" step="1"><p class="value" id="rowsShown"></p><label for="balls">Balls</label><input id="balls" inputmode="numeric" autocomplete="off">',
      dice: '<label>Roll</label><div class="segments" id="side"></div><div class="pair"><div><label for="diceTarget">Target</label><input id="diceTarget" inputmode="decimal"></div><div><label>Payout</label><p class="value" id="diceMult"></p></div></div><label>Win chance</label><p class="value" id="diceChance"></p>',
      limbo: '<label for="limboTarget">Target</label><input id="limboTarget" inputmode="decimal"><label>Win chance</label><p class="value" id="limboChance"></p>',
      mines: '<label for="mineCount">Mines</label><input type="range" id="mineCount" min="1" max="24" step="1"><p class="value" id="minesShown"></p><div class="pair" id="minePay"><div><label>Now</label><p class="value" id="mineNow"></p></div><div><label>Next tile</label><p class="value" id="mineNext"></p></div></div>',
      roulette: '<label>Chips down</label><p class="value" id="chipsDown"></p><div class="pair"><button type="button" class="plain" id="undo">Undo</button><button type="button" class="plain" id="clear">Clear</button></div>',
      blackjack: '<div class="moves"><button type="button" class="plain" data-move="hit">Hit</button><button type="button" class="plain" data-move="stand">Stand</button><button type="button" class="plain" data-move="double">Double</button></div>',
      keno: '<label>Picked</label><p class="value" id="picked"></p><div class="pair"><button type="button" class="plain" id="auto">Auto pick</button><button type="button" class="plain" id="unpick">Clear</button></div>',
      wheel: '<label>Risk</label><div class="segments" id="wheelRisk"></div>'
    }[game]
    if (game === 'plinko') {
      this.$('rows').value = this.rows
      this.$('balls').value = this.drops
      new ResizeObserver(() => this.board()).observe(this.$('stage'))
    }
    if (game === 'dice') {
      this.$('slide').value = this.target / 100
      this.$('diceTarget').value = (this.target / 100).toFixed(2)
    }
    if (game === 'limbo') this.$('limboTarget').value = (this.limbo / 100).toFixed(2)
    if (game === 'mines') this.$('mineCount').value = this.mineCount
    if (game === 'roulette') {
      this.felt()
      new ResizeObserver(() => this.wheel()).observe(this.$('stage'))
    }
    if (game === 'wheel') new ResizeObserver(() => this.spinner()).observe(this.$('stage'))
    if (game === 'blackjack') this.deal(this.ctx.data()?.book?.blackjack, null)
    this.render()
  }

  render() {
    const data = this.ctx.data()
    if (!data || !this.game) return
    const admin = data.me.role === 'admin'
    const play = this.$('play')
    const wallet = Boolean(data.book)
    this.$('betField').hidden = !wallet
    this.$('houseLine').hidden = !admin
    this.$('houseCash').textContent = this.ctx.cash(data.house)
    html(this.$('casinoSwitch'), admin ? `<button type="button" class="switch" role="switch" aria-label="Casino open" aria-checked="${data.casino.open}"></button><span>${data.casino.open ? 'Casino open' : 'Casino closed'}</span>` : '')
    const mines = data.book?.mines
    const bj = data.book?.blackjack
    const edge = data.casino.edge
    this.$('edge').value = (edge / 100).toString()
    if (this.game === 'plinko') {
      this.ctx.segments(this.$('risk'), [['Low', 'low'], ['Medium', 'medium'], ['High', 'high']], this.risk, risk => { this.risk = risk; this.render(); this.board() })
      this.$('rowsShown').textContent = this.rows
    }
    if (this.game === 'dice') {
      this.ctx.segments(this.$('side'), [['Over', 'over'], ['Under', 'under']], this.over ? 'over' : 'under', side => { this.over = side === 'over'; this.render() })
      const chance = this.over ? 10000 - this.target : this.target
      this.$('diceMult').textContent = multText(diceMult(chance, edge))
      this.$('diceChance').textContent = (chance / 100).toFixed(2) + '%'
      const fill = this.$('fill')
      fill.style.setProperty('--at', this.target / 100 + '%')
      fill.classList.toggle('under', !this.over)
    }
    if (this.game === 'limbo') this.$('limboChance').textContent = limboChance(this.limbo, edge).toFixed(2) + '%'
    if (this.game === 'blackjack') {
      for (const move of this.$('options').querySelectorAll('[data-move]')) move.disabled = !bj || this.dealing || (move.dataset.move === 'double' && bj.p.length !== 2)
    }
    if (this.game === 'keno') {
      this.$('picked').textContent = `${this.picks.size} of 10`
      for (const ball of this.$('keno').children) ball.classList.toggle('on', this.picks.has(Number(ball.dataset.ball)))
      const table = this.picks.size ? kenoTable(this.picks.size, edge) : []
      html(this.$('paytable'), table.map((m, k) => `<span data-hits="${k}"><b>${m ? multText(m * 100) : '0×'}</b><small>${k} hit${k === 1 ? '' : 's'}</small></span>`).join(''))
    }
    if (this.game === 'wheel') {
      this.ctx.segments(this.$('wheelRisk'), [['Low', 'low'], ['Medium', 'medium'], ['High', 'high']], this.wheelRisk, risk => { this.wheelRisk = risk; this.render(); this.spinner() })
      const segs = wheelSegments(this.wheelRisk, edge)
      const kinds = [...new Set(segs)].sort((a, b) => a - b)
      html(this.$('legend'), kinds.map(m => `<span style="--seg:${segColor(m)}"><b>${multText(m * 100)}</b><small>${Math.round(segs.filter(x => x === m).length / WHEEL_SIZE * 100)}%</small></span>`).join(''))
    }
    if (this.game === 'mines') {
      this.$('minesShown').textContent = mines ? mines.mines : this.mineCount
      this.$('mineCount').disabled = Boolean(mines)
      this.$('minePay').hidden = !mines
      if (mines) {
        this.$('mineNow').textContent = multText(mines.mult)
        this.$('mineNext').textContent = multText(mines.next)
        for (const tile of this.$('grid').children) {
          const open = mines.open.includes(Number(tile.dataset.tile))
          if (open && (!tile.classList.contains('gem') || tile.classList.contains('faded'))) this.flip(tile, 'gem')
          else if (!open && tile.className !== 'tile') this.clear(tile)
        }
      }
      this.$('grid').classList.toggle('live', Boolean(mines))
    }
    if (this.game === 'roulette') {
      const total = [...this.chips.values()].reduce((sum, v) => sum + v, 0)
      this.$('chipsDown').textContent = this.ctx.cash(total)
      for (const spot of this.$('felt').querySelectorAll('[data-key]')) {
        const amount = this.chips.get(spot.dataset.key)
        let chip = spot.querySelector('.chip')
        if (!amount) { chip?.remove(); continue }
        chip ??= spot.appendChild(Object.assign(document.createElement('span'), { className: 'chip' }))
        chip.textContent = short(amount)
      }
    }
    const busy = Boolean(play.dataset.busy)
    if (!wallet) {
      play.hidden = true
    } else {
      play.hidden = false
      play.className = 'primary play' + (mines && this.game === 'mines' ? ' cash' : '')
      play.textContent = this.game === 'blackjack' ? (bj ? 'In play' : 'Deal') : this.game === 'mines' && mines
        ? `Cash out ${this.ctx.cash(Math.floor(mines.bet * mines.mult / 10000))}`
        : { roulette: 'Spin', plinko: this.drops > 1 ? `Drop ${this.drops}` : 'Drop' }[this.game] ?? 'Bet'
      play.disabled = (busy && this.game !== 'plinko') || (this.game === 'plinko' && this.dropping) || !data.casino.open || (this.game === 'mines' && mines && !mines.open.length) || (this.game === 'blackjack' && Boolean(bj)) || (this.game === 'keno' && !this.picks.size)
    }
    this.feed()
  }

  feed() {
    const data = this.ctx.data()
    this.ctx.segments(this.$('feedTabs'), data.book ? [['Live bets', 'all'], ['My bets', 'mine']] : [['Live bets', 'all']], this.feedTab, tab => { this.feedTab = tab; this.feed() })
    const rows = this.feedTab === 'mine' && data.book ? data.book.bets.map(entry => ({ ...entry, who: data.me.id })) : data.casino.feed
    html(this.$('feed'), rows.length ? `<table><thead><tr><th scope="col" class="l">Game</th><th scope="col" class="l">Player</th><th scope="col" class="wide">Time</th><th scope="col">Bet</th><th scope="col">Multiplier</th><th scope="col">Payout</th></tr></thead><tbody>${rows.map(entry =>
      `<tr><td class="l">${NAMES[entry.game]}</td><td class="l"><span class="who">${this.ctx.faceOf(entry.who)}${this.ctx.esc(this.ctx.nameOf(entry.who))}</span></td><td class="wide">${new Date(entry.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</td><td>${this.ctx.cash(entry.bet)}</td><td>${multText(entry.mult)}</td><td class="${entry.pay > entry.bet ? 'up' : ''}">${entry.pay > entry.bet ? '+' : ''}${this.ctx.cash(entry.pay - entry.bet)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No bets yet</div>')
  }

  listen() {
    this.$('controls').addEventListener('submit', e => { e.preventDefault(); this.play() })
    this.$('controls').addEventListener('click', e => {
      const step = e.target.closest('[data-bet]')?.dataset.bet
      if (step) {
        const now = this.ctx.parse(this.$('bet').value)
        const next = step === 'half' ? Math.max(1, Math.floor(now / 2)) : step === 'double' ? now * 2 : Math.floor(Math.max(0, this.ctx.data().book.free) / 100)
        this.$('bet').value = (next / 100).toFixed(2)
      }
      const move = e.target.closest('[data-move]')?.dataset.move
      if (move) this.move(move)
      if (e.target.id === 'auto') {
        const pool = Array.from({ length: 40 }, (_, i) => i + 1).filter(n => !this.picks.has(n))
        while (this.picks.size < 10) this.picks.add(pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
        this.clearDraw()
        this.render()
      }
      if (e.target.id === 'unpick') { this.picks.clear(); this.clearDraw(); this.render() }
      if (e.target.id === 'setEdge') {
        const edge = Math.round(Number(this.$('edge').value) * 100)
        this.ctx.send(e.target, 'edge', { edge }, `House edge is now ${(edge / 100).toFixed(2)}%`)
      }
      if (e.target.id === 'undo') { const keys = [...this.chips.keys()]; if (keys.length) this.chips.delete(keys.at(-1)); this.render() }
      if (e.target.id === 'clear') { this.chips.clear(); this.render() }
      if (e.target.closest('#casinoSwitch .switch')) this.ctx.send(e.target, 'casino', { open: !this.ctx.data().casino.open })
    })
    this.$('controls').addEventListener('input', e => {
      if (e.target.id === 'rows') { this.rows = Number(e.target.value); this.render(); this.board() }
      if (e.target.id === 'balls') {
        const n = Math.floor(Number(e.target.value))
        this.drops = Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : 1
        this.render()
      }
      if (e.target.id === 'mineCount') { this.mineCount = Number(e.target.value); this.render() }
      if (e.target.id === 'diceTarget') {
        const v = Math.round(Number(e.target.value) * 100)
        if (v >= 200 && v <= 9800) { this.target = v; this.$('slide').value = v / 100; this.render() }
      }
      if (e.target.id === 'limboTarget') {
        const v = Math.round(Number(e.target.value) * 100)
        if (v >= 101 && v <= 1000000) { this.limbo = v; this.render() }
      }
    })
    this.$('stage').addEventListener('input', e => {
      if (e.target.id !== 'slide') return
      this.target = Number(e.target.value) * 100
      this.$('diceTarget').value = (this.target / 100).toFixed(2)
      this.render()
    })
    this.$('stage').addEventListener('click', e => {
      const ball = e.target.closest('.ball')
      if (ball && !this.drawing) {
        const n = Number(ball.dataset.ball)
        if (this.picks.has(n)) this.picks.delete(n)
        else if (this.picks.size < 10) this.picks.add(n)
        this.clearDraw()
        this.render()
        return
      }
      const tile = e.target.closest('.tile')
      if (tile && this.ctx.data().book?.mines && !tile.classList.contains('gem')) return this.pick(tile)
      const spot = e.target.closest('[data-key]')
      if (spot && !this.spinning) {
        const amount = this.bet()
        if (!(amount >= 100)) return this.ctx.say('Enter a valid bet', true)
        this.chips.set(spot.dataset.key, (this.chips.get(spot.dataset.key) ?? 0) + amount)
        this.ctx.pop(spot)
        this.render()
      }
    })
  }

  check(amount) {
    const book = this.ctx.data().book
    if (!(amount >= 100)) return 'Enter a valid bet'
    if (amount > Math.max(0, book.free) - this.held) {
      return Object.keys(book.pos).length && book.equity >= amount ? 'Your money is tied up in stocks. Sell some to bet more' : 'Not enough cash'
    }
    return null
  }

  async call(action, body, hold = 0) {
    try {
      const result = await this.ctx.api(action, body)
      this.held += hold ? Math.max(0, Number(result.result?.pay) || 0) : 0
      this.ctx.apply(result)
      return result.result
    } catch (error) {
      this.ctx.fail(error)
      return null
    }
  }

  async play() {
    const data = this.ctx.data()
    const play = this.$('play')
    if (this.game === 'mines' && data.book.mines) return this.cashout()
    const amount = this.game === 'roulette' ? [...this.chips.values()].reduce((sum, v) => sum + v, 0) : this.bet()
    const problem = this.game === 'roulette' && !amount ? 'Place a chip on the table' : this.check(amount)
    if (problem) {
      this.ctx.say(problem, true)
      return this.ctx.shake(play)
    }
    if (this.game !== 'plinko') play.dataset.busy = '1'
    this.render()
    try {
      if (this.game === 'plinko') {
        const count = this.drops
        this.dropping = true
        for (let i = 0; i < count && this.game === 'plinko'; i++) {
          if (i) await new Promise(resolve => setTimeout(resolve, 180))
          const out = await this.call('plinko', { bet: amount, rows: this.rows, risk: this.risk }, true)
          if (!out) break
          this.drop(out, amount)
        }
        this.dropping = false
      }
      if (this.game === 'dice') {
        const out = await this.call('dice', { bet: amount, target: this.target, over: this.over }, true)
        if (out) await this.roll(out)
      }
      if (this.game === 'limbo') {
        const out = await this.call('limbo', { bet: amount, target: this.limbo }, true)
        if (out) await this.count(out)
      }
      if (this.game === 'keno') {
        const out = await this.call('keno', { bet: amount, picks: [...this.picks] }, true)
        if (out) await this.draw(out)
      }
      if (this.game === 'wheel') {
        const out = await this.call('wheel', { bet: amount, risk: this.wheelRisk }, true)
        if (out) await this.turn(out)
      }
      if (this.game === 'blackjack') {
        this.shown = null
        const out = await this.call('deal', { bet: amount }, true)
        if (out) await this.deal(this.ctx.data().book.blackjack, out.outcome ? out : null)
      }
      if (this.game === 'mines') {
        for (const tile of this.$('grid').children) this.clear(tile)
        await this.call('mines', { bet: amount, mines: this.mineCount })
      }
      if (this.game === 'roulette') {
        const bets = [...this.chips].map(([key, value]) => {
          const [type, n] = key.split(':')
          return { type, amount: value, ...(n !== undefined && { value: Number(n) }) }
        })
        const out = await this.call('roulette', { bets }, true)
        if (out) await this.spin(out)
      }
    } finally {
      delete play.dataset.busy
      this.render()
    }
  }

  async move(kind) {
    if (this.dealing) return
    this.dealing = true
    this.render()
    const out = await this.call(kind, {}, true)
    this.dealing = false
    if (out) await this.deal(this.ctx.data().book.blackjack, out.outcome ? out : null)
    this.render()
  }

  async deal(live, done) {
    if (this.game !== 'blackjack') return
    this.queue = (this.queue ?? Promise.resolve()).then(() => this.show(live, done))
    return this.queue
  }

  async show(live, done) {
    const p = done?.p ?? live?.p ?? []
    const d = done?.d ?? live?.d ?? []
    const before = this.shown ?? { p: 0, d: 0 }
    const box = { p: this.$('playerCards'), d: this.$('dealerCards') }
    if (!done && !live) {
      box.p.innerHTML = box.d.innerHTML = ''
      this.$('playerTotal').textContent = this.$('dealerTotal').textContent = ''
      this.shown = null
      return
    }
    this.dealing = true
    if (before.p > p.length || !this.shown) { box.p.innerHTML = ''; box.d.innerHTML = ''; before.p = 0; before.d = 0 }
    if (!done) this.$('verdict').textContent = ''
    box.d.querySelector('.back')?.remove()
    const order = []
    for (let i = before.p; i < p.length; i++) order.push(['p', p[i]])
    for (let i = before.d; i < d.length; i++) order.push(['d', d[i]])
    if (before.p === 0 && before.d === 0 && p.length >= 2) {
      order.length = 0
      order.push(['p', p[0]], ['d', d[0]], ['p', p[1]])
      for (let i = 2; i < p.length; i++) order.push(['p', p[i]])
      if (done) for (let i = 1; i < d.length; i++) order.push(['d', d[i]])
    }
    for (const [side, n] of order) {
      box[side].insertAdjacentHTML('beforeend', card(n))
      await wait(220)
    }
    if (!done) box.d.insertAdjacentHTML('beforeend', card(0, true))
    this.$('playerTotal').textContent = total(p)
    this.$('dealerTotal').textContent = done ? total(d) : total(d.slice(0, 1))
    this.shown = done ? null : { p: p.length, d: d.length }
    this.dealing = false
    if (done) {
      const word = { blackjack: 'Blackjack', win: 'You win', push: 'Push', lose: 'Dealer wins', bust: 'Bust' }[done.outcome]
      const verdict = this.$('verdict')
      verdict.textContent = word
      verdict.className = 'verdict show ' + (done.pay > 0 && done.outcome !== 'push' ? 'win' : done.outcome === 'push' ? '' : 'lose')
      this.land(done.pay, done.mult)
    }
    this.render()
  }

  clearDraw() {
    for (const ball of this.$('keno')?.children ?? []) ball.classList.remove('drawn', 'hit')
    for (const cell of this.$('paytable')?.children ?? []) cell.classList.remove('hit')
  }

  async draw(out) {
    this.drawing = true
    this.clearDraw()
    for (const n of out.drawn) {
      const ball = this.$('keno').children[n - 1]
      ball.classList.add(this.picks.has(n) ? 'hit' : 'drawn')
      await wait(110)
    }
    this.$('paytable').children[out.hits]?.classList.add('hit')
    this.drawing = false
    this.land(out.pay, out.mult)
  }

  spinner() {
    const canvas = this.$('spinner')
    if (!canvas) return
    const size = Math.min(canvas.parentElement.clientWidth, 380)
    if (size < 40) return
    const dpr = devicePixelRatio || 1
    canvas.style.width = canvas.style.height = size + 'px'
    canvas.width = canvas.height = Math.round(size * dpr)
    this.spinSize = { size, dpr }
    this.paintSpinner(this.spinAt)
  }

  paintSpinner(angle) {
    const canvas = this.$('spinner')
    if (!canvas || !this.spinSize) return
    const { size, dpr } = this.spinSize
    const segs = wheelSegments(this.wheelRisk, this.ctx.data().casino.edge)
    const ctx = canvas.getContext('2d')
    const r = size / 2
    const slice = Math.PI * 2 / WHEEL_SIZE
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size, size)
    ctx.translate(r, r)
    segs.forEach((m, i) => {
      const a = angle + i * slice - Math.PI / 2 - slice / 2
      ctx.fillStyle = segColor(m)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.arc(0, 0, r - 2, a + .012, a + slice - .012)
      ctx.fill()
    })
    ctx.fillStyle = '#13262f'
    ctx.beginPath()
    ctx.arc(0, 0, r * .78, 0, 7)
    ctx.fill()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }

  async turn(out) {
    this.spinning = true
    const hit = this.$('wheelHit')
    hit.className = 'landed'
    const slice = Math.PI * 2 / WHEEL_SIZE
    const from = this.spinAt
    const target = from + (still.matches ? 0 : 5) * Math.PI * 2 + ((-(out.index * slice) - from) % (Math.PI * 2) + Math.PI * 4) % (Math.PI * 2)
    const start = performance.now()
    const span = still.matches ? 1 : 2600
    await new Promise(done => {
      const tick = time => {
        const k = Math.min(1, (time - start) / span)
        this.spinAt = from + (target - from) * (1 - (1 - k) ** 4)
        this.paintSpinner(this.spinAt)
        if (k < 1) requestAnimationFrame(tick)
        else done()
      }
      requestAnimationFrame(tick)
    })
    this.spinAt = target % (Math.PI * 2)
    hit.textContent = multText(out.mult)
    hit.style.background = segColor(out.mult / 100)
    hit.className = 'landed show'
    this.spinning = false
    this.land(out.pay, out.mult)
  }

  land(pay, mult) {
    this.held = Math.max(0, this.held - pay)
    this.ctx.refreshBar()
    if (mult >= 20000) this.ctx.cheer(mult)
  }

  async pick(tile) {
    if (this.picking) return
    this.picking = true
    const out = await this.call('pick', { tile: Number(tile.dataset.tile) })
    this.picking = false
    if (!out) return
    if (out.bomb) {
      this.flip(tile, 'bomb')
      this.ctx.shake(this.$('grid'))
      await wait(350)
      this.reveal(out.bombs)
    } else {
      this.flip(tile, 'gem')
      if (out.bombs) this.reveal(out.bombs)
    }
    this.render()
  }

  async cashout() {
    const out = await this.call('cashout', {})
    if (!out) return
    this.reveal(out.bombs)
    this.ctx.say(`Cashed out ${this.ctx.cash(out.pay)} at ${multText(out.mult)}`)
    if (out.mult >= 20000) this.ctx.cheer(out.mult)
    this.render()
  }

  clear(tile) {
    tile.className = 'tile'
    tile.innerHTML = ''
  }

  flip(tile, kind) {
    tile.className = 'tile ' + kind
    tile.innerHTML = kind === 'gem' ? GEM : BOMB
  }

  reveal(bombs) {
    for (const tile of this.$('grid').children) {
      const i = Number(tile.dataset.tile)
      if (tile.classList.contains('gem') || tile.classList.contains('bomb')) continue
      tile.className = 'tile faded ' + (bombs.includes(i) ? 'bomb' : 'gem')
      tile.innerHTML = bombs.includes(i) ? BOMB : GEM
    }
  }

  async roll(out) {
    const puck = this.$('puck')
    puck.textContent = (out.roll / 100).toFixed(2)
    puck.className = 'puck show ' + (out.pay > 0 ? 'win' : 'lose')
    puck.style.setProperty('--at', out.roll / 100 + '%')
    const shown = this.$('roll')
    const from = Number(shown.dataset.v ?? 5000)
    const start = performance.now()
    await new Promise(done => {
      const tick = time => {
        const k = still.matches ? 1 : Math.min(1, (time - start) / 500)
        shown.textContent = ((from + (out.roll - from) * (1 - (1 - k) ** 3)) / 100).toFixed(2)
        if (k < 1) requestAnimationFrame(tick)
        else done()
      }
      requestAnimationFrame(tick)
    })
    shown.dataset.v = out.roll
    shown.className = 'big ' + (out.pay > 0 ? 'win' : 'lose')
    this.land(out.pay, out.mult)
  }

  async count(out) {
    const shown = this.$('limboShown')
    shown.className = 'big'
    const end = out.result / 100
    const start = performance.now()
    const span = Math.min(900, 250 + Math.log10(end) * 260)
    await new Promise(done => {
      const tick = time => {
        const k = still.matches ? 1 : Math.min(1, (time - start) / span)
        shown.textContent = (1 + (end - 1) * k ** 2).toFixed(2) + '×'
        if (k < 1) requestAnimationFrame(tick)
        else done()
      }
      requestAnimationFrame(tick)
    })
    shown.className = 'big ' + (out.pay > 0 ? 'win' : 'lose')
    this.chip(multText(out.result * 100), out.pay > 0 ? 'win' : 'lose')
    this.land(out.pay, out.mult)
  }

  chip(text, kind) {
    const hits = this.$('hits')
    if (!hits) return
    const el = Object.assign(document.createElement('span'), { className: 'hit ' + kind, textContent: text })
    hits.prepend(el)
    while (hits.children.length > 6) hits.lastChild.remove()
  }

  board() {
    const canvas = this.$('board')
    if (!canvas) return
    const box = canvas.parentElement
    const dpr = devicePixelRatio || 1
    const pad = getComputedStyle(box)
    const w = box.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight)
    const h = Math.min(box.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom), w * .95)
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    this.geo = { w, h, dpr }
    this.paint()
  }

  layout() {
    const { w, h } = this.geo
    const n = this.rows
    const slotH = Math.max(26, Math.min(40, h * .07))
    const top = 30
    const gap = Math.min((w - 40) / (n + 2), (h - top - slotH - 30) / n * 1.15)
    const rowGap = (h - top - slotH - 24) / n
    const cx = w / 2
    return { n, gap, rowGap, top, cx, slotH, slotY: top + n * rowGap + 6 }
  }

  paint() {
    if (!this.geo) return
    const canvas = this.$('board')
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const { w, h, dpr } = this.geo
    if (w < 40 || h < 40) return
    const { n, gap, rowGap, top, cx, slotH, slotY } = this.layout()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = '#e6edf3'
    for (let r = 0; r < n; r++) {
      for (let i = 0; i < r + 3; i++) {
        ctx.beginPath()
        ctx.arc(cx + (i - (r + 2) / 2) * gap, top + r * rowGap, Math.max(2.2, gap * .09), 0, 7)
        ctx.fill()
      }
    }
    const table = plinkoTable(this.risk, n, this.ctx.data().casino.edge)
    const now = performance.now()
    ctx.font = `700 ${Math.max(9, Math.min(13, gap * .32))}px Inter, -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (let k = 0; k <= n; k++) {
      const x = cx + (k - n / 2) * gap
      const hitAt = this.slotHits?.[k] ?? -1e9
      const bump = Math.max(0, 1 - (now - hitAt) / 300)
      const y = slotY + Math.sin(bump * Math.PI) * 6
      ctx.fillStyle = SLOT[tone(table[k] * 100)]
      ctx.beginPath()
      ctx.roundRect(x - gap * .45, y, gap * .9, slotH, 6)
      ctx.fill()
      ctx.fillStyle = '#07141c'
      const m = table[k] / 100
      ctx.fillText(m >= 100 ? Math.round(m) : m >= 10 ? m.toFixed(1) : m.toFixed(m < 1 ? 2 : 1), x, y + slotH / 2 + .5, gap * .86)
    }
    for (const ball of this.balls) {
      ctx.fillStyle = '#ffd60a'
      ctx.beginPath()
      ctx.arc(ball.x, ball.y, Math.max(4, gap * .2), 0, 7)
      ctx.fill()
    }
  }

  drop(out, bet) {
    if (!this.geo) this.board()
    this.balls.push({ x: this.layout().cx, y: 0, start: performance.now(), path: out.path, rows: this.rows, out, bet })
    if (!this.frame) this.frame = requestAnimationFrame(() => this.fall())
  }

  fall() {
    this.frame = 0
    if (!this.$('board')) return
    const { gap, rowGap, top, cx, slotY } = this.layout()
    const step = still.matches ? 1 : 90
    const now = performance.now()
    for (const b of [...this.balls]) {
      const t = (now - b.start) / step
      const row = Math.floor(t)
      if (row >= b.rows || b.rows !== this.rows) {
        this.balls.splice(this.balls.indexOf(b), 1)
        if (b.rows === this.rows) (this.slotHits ??= {})[b.out.slot] = now
        this.chip(multText(b.out.mult), b.out.pay >= b.bet ? 'win' : 'lose')
        this.land(b.out.pay, b.out.mult)
        continue
      }
      const k = t - row
      const rights = b.path.slice(0, row).reduce((sum, v) => sum + v, 0)
      const x0 = cx + (rights - row / 2) * gap
      const x1 = cx + (rights + b.path[row] - (row + 1) / 2) * gap
      const y0 = top + (row - .5) * rowGap
      const y1 = row === b.rows - 1 ? slotY : top + (row + .5) * rowGap
      b.x = x0 + (x1 - x0) * k
      b.y = y0 + (y1 - y0) * k * k - Math.sin(k * Math.PI) * rowGap * .3
    }
    this.paint()
    if (this.balls.length || Object.values(this.slotHits ?? {}).some(t => now - t < 300)) this.frame = requestAnimationFrame(() => this.fall())
  }

  felt() {
    const spot = (key, text, cls = '') => `<button type="button" class="spot ${cls}" data-key="${key}">${text}</button>`
    const numbers = []
    for (let row = 3; row >= 1; row--) for (let col = 0; col < 12; col++) {
      const n = col * 3 + row
      numbers.push(spot(`straight:${n}`, n, RED.has(n) ? 'red' : 'black'))
    }
    this.$('felt').innerHTML = `<div class="nums">${`<div class="zeros">${spot('straight:0', 0, 'zero')}${spot('straight:37', '00', 'zero')}</div>`}${numbers.join('')}${[3, 2, 1].map(c => spot(`column:${c}`, '2:1', 'col')).join('')}</div>
      <div class="dozens">${spot('dozen:1', '1 to 12')}${spot('dozen:2', '13 to 24')}${spot('dozen:3', '25 to 36')}</div>
      <div class="outside">${spot('low', '1 to 18')}${spot('even', 'Even')}${spot('red', '<i class="diamond red"></i>', 'pick')}${spot('black', '<i class="diamond black"></i>', 'pick')}${spot('odd', 'Odd')}${spot('high', '19 to 36')}</div>`
    for (const el of this.$('felt').querySelectorAll('[data-key="red"], [data-key="black"]')) el.setAttribute('aria-label', el.dataset.key === 'red' ? 'Red' : 'Black')
  }

  wheel() {
    const canvas = this.$('wheel')
    if (!canvas) return
    const size = Math.min(canvas.parentElement.clientWidth, 300)
    const dpr = devicePixelRatio || 1
    canvas.style.width = canvas.style.height = size + 'px'
    canvas.width = canvas.height = Math.round(size * dpr)
    this.wheelSize = { size, dpr }
    this.spinPaint(this.angle, this.ballAngle ?? null)
  }

  spinPaint(angle, ballAngle) {
    const canvas = this.$('wheel')
    if (!canvas || !this.wheelSize) return
    const { size, dpr } = this.wheelSize
    if (size < 40) return
    const ctx = canvas.getContext('2d')
    const r = size / 2
    const slice = Math.PI * 2 / 38
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size, size)
    ctx.translate(r, r)
    ctx.fillStyle = '#3a2614'
    ctx.beginPath()
    ctx.arc(0, 0, r - 1, 0, 7)
    ctx.fill()
    WHEEL.forEach((n, i) => {
      const a = angle + i * slice - Math.PI / 2 - slice / 2
      ctx.fillStyle = green(n) ? '#11a85a' : RED.has(n) ? '#d8323a' : '#1d1d22'
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.arc(0, 0, r * .9, a, a + slice)
      ctx.fill()
      ctx.save()
      ctx.rotate(a + slice / 2)
      ctx.fillStyle = '#fff'
      ctx.font = `700 ${Math.max(8, r * .075)}px Inter, -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.translate(r * .8, 0)
      ctx.rotate(Math.PI / 2)
      ctx.fillText(label(n), 0, 0)
      ctx.restore()
    })
    ctx.fillStyle = '#2a1b0f'
    ctx.beginPath()
    ctx.arc(0, 0, r * .62, 0, 7)
    ctx.fill()
    ctx.fillStyle = '#c9a25c'
    ctx.beginPath()
    ctx.arc(0, 0, r * .16, 0, 7)
    ctx.fill()
    if (ballAngle !== null) {
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.arc(Math.cos(ballAngle) * r * .69, Math.sin(ballAngle) * r * .69, Math.max(4, r * .045), 0, 7)
      ctx.fill()
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }

  async spin(out) {
    this.spinning = true
    this.$('landed').textContent = ''
    const slice = Math.PI * 2 / 38
    const index = WHEEL.indexOf(out.number)
    const from = this.angle
    const turns = still.matches ? 0 : 4
    const finalBall = -Math.PI / 2
    const target = from + turns * Math.PI * 2 + ((-(index * slice) - from) % (Math.PI * 2) + Math.PI * 4) % (Math.PI * 2)
    const start = performance.now()
    const span = still.matches ? 1 : 3200
    await new Promise(done => {
      const tick = time => {
        const k = Math.min(1, (time - start) / span)
        const e = 1 - (1 - k) ** 3
        this.angle = from + (target - from) * e
        this.ballAngle = finalBall - (1 - e) * Math.PI * 2 * 6
        this.spinPaint(this.angle, this.ballAngle)
        if (k < 1) requestAnimationFrame(tick)
        else done()
      }
      requestAnimationFrame(tick)
    })
    this.angle = target % (Math.PI * 2)
    const landed = this.$('landed')
    landed.textContent = label(out.number)
    landed.className = 'landed show ' + (green(out.number) ? 'zero' : RED.has(out.number) ? 'red' : 'black')
    for (const spot of this.$('felt').querySelectorAll('.spot')) spot.classList.toggle('won', spot.dataset.key === `straight:${out.number}`)
    this.spinning = false
    this.land(out.pay, out.mult)
    if (out.pay) this.ctx.say(`${label(out.number)} — you won ${this.ctx.cash(out.pay)}`)
  }
}

const segColor = m => (m === 0 ? '#2c4a5a' : m < 150 ? '#5d7f93' : m < 200 ? '#00d26a' : m < 400 ? '#ffd60a' : m < 1000 ? '#ff9f3d' : '#ff4d6d')

const SLOT = { cold: '#5d7f93', warm: '#00d26a', hot: '#ffd60a', fire: '#ff6b3d' }

function short(raw) {
  const v = raw / 10000
  return v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : v >= 100 ? Math.round(v) : v % 1 ? v.toFixed(2) : v
}

function html(el, text) {
  if (el.dataset.last !== text) {
    el.innerHTML = text
    el.dataset.last = text
  }
}
