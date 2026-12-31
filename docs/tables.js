import { card } from './casino.js?v=7b96d5dd'
import { EXAMPLES, HANDS } from './hands.js?v=7b96d5dd'

const PHASES = { betting: 'Place your bets', playing: 'Playing', done: 'Hand over', preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown' }
const OUTCOMES = { win: 'Win', blackjack: 'Blackjack', push: 'Push', lose: 'Lose', bust: 'Bust' }

export class Live {
  constructor(root, ctx) {
    this.root = root
    this.ctx = ctx
    this.table = 1
    this.stack = []
    root.innerHTML = `
      <div class="lobby" id="lobby"></div>
      <div class="live-body">
        <section class="felt-wrap">
          <div class="live-felt" id="felt"></div>
          <div class="live-bar" id="liveBar">
            <div class="live-join" id="liveJoin"><input id="buyIn" inputmode="decimal" autocomplete="off" aria-label="Buy in"><button type="button" class="primary" data-l="join">Join</button></div>
            <div class="live-bet" id="liveBet"><input id="liveAmount" inputmode="decimal" autocomplete="off" aria-label="Bet"><button type="button" class="primary" data-l="bet">Bet</button></div>
            <div class="live-moves" id="liveMoves"></div>
            <input id="raiseTo" inputmode="decimal" autocomplete="off" aria-label="Raise to">
            <button type="button" class="plain" data-l="leave" id="liveLeave">Leave</button>
          </div>
          <ol class="table-log" id="tableLog"></ol>
        </section>
        <aside class="hands" id="hands" hidden></aside>
        <aside class="deal-panel" id="dealPanel" hidden>
          <label>Seats</label><div class="stepper"><button type="button" data-l="seats:-1" aria-label="Fewer seats">−</button><b id="seatCount"></b><button type="button" data-l="seats:1" aria-label="More seats">+</button></div>
          <label>Dealer</label><div class="segments" id="dealerPick"></div>
          <label>Rig this hand</label><div class="choices" id="favorPick"></div>
          <label>Next cards</label><div class="mini-cards" id="upcoming"></div>
          <label>Stack the deck</label><div class="mini-cards" id="stacked"></div>
          <div class="deck-grid" id="deckGrid"></div>
          <div class="pair"><button type="button" class="plain" data-l="clearStack">Clear</button><button type="button" class="primary" data-l="stack">Stack</button></div>
          <label>Rig bets</label>
          <div class="rig-row"><span>Everyone</span><div class="choices" id="rigAll"></div></div>
          <div class="rig-list" id="rigList"></div>
          <div class="rig-row"><select id="rigWho" aria-label="Player"></select><input id="rigBets" inputmode="numeric" autocomplete="off" aria-label="Bets"></div>
          <div class="choices" id="rigSet"><button type="button" class="choice" data-l="rig:win">Win</button><button type="button" class="choice" data-l="rig:lose">Lose</button><button type="button" class="choice" data-l="rig:off">Off</button></div>
        </aside>
      </div>`
    root.addEventListener('click', e => this.click(e))
    this.$('deckGrid').innerHTML = Array.from({ length: 52 }, (_, i) => `<button type="button" class="pick-card" data-l="pick:${i}">${card(i)}</button>`).join('')
  }

  $(id) {
    return this.root.querySelector('#' + id)
  }

  current() {
    return this.ctx.data().tables?.find(table => table.id === this.table)
  }

  async click(e) {
    const el = e.target.closest('[data-l]')
    if (!el) return
    const { send, parse, say } = this.ctx
    const [what, arg] = el.dataset.l.split(':')
    const table = this.current()
    if (what === 'open') {
      this.table = Number(arg)
      return this.render()
    }
    if (what === 'join') {
      const amount = parse(this.$('buyIn').value) * 100
      if (!(amount > 0)) return say('Enter how many chips to buy', true)
      return send(el, 'sit', { table: this.table, amount }, table.seated.length < table.seats ? 'Sat down' : 'Joined the queue')
    }
    if (what === 'leave') return send(el, 'leave', { table: this.table }, 'Left the table')
    if (what === 'bet') {
      const amount = parse(this.$('liveAmount').value) * 100
      if (!(amount > 0)) return say('Enter a bet', true)
      return send(el, 'bet', { table: this.table, amount })
    }
    if (what === 'move') return send(el, 'act', { table: this.table, move: arg })
    if (what === 'to') {
      this.$('raiseTo').value = (Number(arg) / 10000).toFixed(2)
      return
    }
    if (what === 'raise') {
      const to = parse(this.$('raiseTo').value) * 100
      if (!(to > 0)) return say('Enter what to raise to', true)
      return send(el, 'act', { table: this.table, move: { raise: to } })
    }
    if (what === 'seats') return send(el, 'table', { table: this.table, seats: table.seats + Number(arg) })
    if (what === 'dealer') return send(el, 'table', { table: this.table, dealer: arg })
    if (what === 'favor') return send(el, 'favor', { table: this.table, who: arg === 'none' ? null : arg })
    if (what === 'pick') {
      this.stack.push(Number(arg))
      return this.renderStack()
    }
    if (what === 'unpick') {
      this.stack.splice(Number(arg), 1)
      return this.renderStack()
    }
    if (what === 'clearStack') {
      this.stack = []
      this.renderStack()
      return send(el, 'stack', { table: this.table, cards: [] })
    }
    if (what === 'stack') {
      if (await send(el, 'stack', { table: this.table, cards: this.stack }, 'Deck stacked')) {
        this.stack = []
        this.renderStack()
      }
      return
    }
    if (what === 'rigAll') return send(el, 'rig', { who: 'all', mode: arg === 'off' ? null : arg })
    if (what === 'rig') {
      const bets = Math.floor(Number(this.$('rigBets').value))
      return send(el, 'rig', { who: this.$('rigWho').value, mode: arg === 'off' ? null : arg, ...(arg !== 'off' && bets > 0 && { bets }) })
    }
    if (what === 'unrig') return send(el, 'rig', { who: arg, mode: null })
  }

  renderStack() {
    this.ctx.html(this.$('stacked'), this.stack.length ? this.stack.map((n, i) => `<button type="button" class="pick-card" data-l="unpick:${i}">${card(n)}</button>`).join('') : '<span class="none">None</span>')
  }

  seatHtml(table, seat, me) {
    const { esc, nameOf, faceOf, cash } = this.ctx
    const round = table.round
    const turn = round?.turn === seat.id
    const left = turn && round.deadline ? Math.max(0, round.deadline - this.ctx.data().now) : 0
    const poker = table.game === 'poker'
    const cards = poker ? seat.hole : seat.cards
    const won = poker ? seat.result?.won : seat.result && ['win', 'blackjack'].includes(seat.result.outcome)
    const status = !poker
      ? seat.result ? `${OUTCOMES[seat.result.outcome]}${seat.result.pay ? ` ${cash(seat.result.pay)}` : ''}` : seat.waiting ? 'Next hand' : ''
      : seat.result?.won ? `Won ${cash(seat.result.won)}` : seat.folded ? 'Folded' : seat.allin ? 'All in' : seat.last ?? (seat.waiting ? 'Next hand' : '')
    const badges = poker && round ? [round.button === seat.id && '<i class="badge dealer-chip">D</i>', round.sb === seat.id && '<i class="badge">SB</i>', round.bb === seat.id && '<i class="badge">BB</i>'].filter(Boolean).join('') : ''
    const chips = poker ? seat.street : round?.phase !== 'betting' || seat.bet ? seat.bet : 0
    const named = seat.name ?? (seat.id === me && poker && seat.rank !== undefined ? HANDS[seat.rank] : null)
    return `<div class="seat ${turn ? 'turn' : ''} ${seat.id === me ? 'mine' : ''} ${seat.folded ? 'folded' : ''} ${won ? 'won' : ''}">
      ${badges ? `<div class="badges">${badges}</div>` : ''}
      <div class="seat-cards">${(cards ?? []).map(n => card(n, n < 0)).join('')}</div>
      <div class="seat-who">${faceOf(seat.id)}<span><b>${esc(nameOf(seat.id))}</b><small>${cash(seat.chips)}</small></span>${!poker && seat.value ? `<em>${seat.value}</em>` : ''}</div>
      ${named ? `<p class="seat-hand">${esc(named)}</p>` : ''}
      <p class="seat-status">${status}</p>
      ${chips ? `<span class="bet-chip">${cash(chips)}</span>` : ''}
      ${turn ? `<div class="timer"><i style="--from:${(left / 25000).toFixed(3)};animation-duration:${left}ms"></i></div>` : ''}
    </div>`
  }

  render() {
    const { esc, nameOf, faceOf, cash, html } = this.ctx
    const data = this.ctx.data()
    if (!data?.tables) return
    const me = data.me.id
    const admin = data.me.role === 'admin'
    html(this.$('lobby'), data.tables.map(table => `<button type="button" class="lobby-table" data-l="open:${table.id}" aria-pressed="${table.id === this.table}">
      <b>${esc(table.name)}</b><small>${table.seated.length}/${table.seats} seated${table.dealer === 'admin' ? ' · Misty deals' : ''}</small>
      <span class="lobby-faces">${table.seated.map(seat => faceOf(seat.id)).join('')}</span>
      ${table.queue.length ? `<span class="lobby-queue">${table.queue.map(id => `<span class="queued">${faceOf(id)}<small>${esc(nameOf(id))}</small></span>`).join('')}</span>` : ''}
    </button>`).join(''))
    const table = this.current()
    if (!table) return
    const round = table.round
    const seat = table.seated.find(item => item.id === me)
    const queued = table.queue.includes(me)
    const center = table.game === 'blackjack'
      ? `<div class="dealer"><div class="seat-cards">${(round?.d ?? []).map(n => card(n, n < 0)).join('')}</div>${round?.dealerValue ? `<em>${round.dealerValue}</em>` : ''}</div>`
      : `<div class="board"><div class="seat-cards">${(round?.board ?? []).map(n => card(n)).join('')}${admin && round?.future ? round.future.slice(round.board.length).map(n => `<span class="future">${card(n)}</span>`).join('') : Array.from({ length: 5 - (round?.board?.length ?? 0) }, () => '<span class="slot"></span>').join('')}</div>${round ? `<p class="pot">Pot ${cash(round.pot)}</p>` : ''}</div>`
    html(this.$('felt'), `<div class="felt-head"><b>${esc(table.name)}</b><span>${round ? PHASES[round.phase] : 'Waiting for players'}</span></div>${center}<div class="seats" style="--n:${table.seats}">${table.seated.map(item => this.seatHtml(table, item, me)).join('')}${Array.from({ length: Math.max(0, table.seats - table.seated.length) }, () => '<div class="seat empty"><p>Open seat</p></div>').join('')}</div>`)
    this.$('liveJoin').hidden = Boolean(seat) || queued
    this.$('liveLeave').hidden = !seat && !queued
    this.$('liveLeave').textContent = queued ? 'Leave queue' : 'Leave'
    this.$('liveBet').hidden = !(table.game === 'blackjack' && seat && round?.phase === 'betting' && !seat.bet)
    const myTurn = seat && round?.turn === me
    let moves = ''
    if (myTurn && table.game === 'blackjack') moves = `<button type="button" class="primary" data-l="move:hit">Hit</button><button type="button" class="plain" data-l="move:stand">Stand</button>${seat.cards.length === 2 && seat.chips >= seat.bet ? '<button type="button" class="plain" data-l="move:double">Double</button>' : ''}`
    if (myTurn && table.game === 'poker') {
      const owe = round.max - seat.street
      const pot = round.pot
      const min = round.max + round.raise
      const quick = [['Min', min], ['½ pot', round.max + Math.round(pot / 2)], ['Pot', round.max + pot]].filter(([, to]) => to >= min && to - seat.street < seat.chips)
      moves = `${quick.map(([label, to]) => `<button type="button" class="chip-btn" data-l="to:${to}">${label}</button>`).join('')}<button type="button" class="plain" data-l="move:fold">Fold</button>${owe > 0 ? `<button type="button" class="primary" data-l="move:call">Call ${cash(Math.min(owe, seat.chips))}</button>` : '<button type="button" class="primary" data-l="move:check">Check</button>'}<button type="button" class="plain" data-l="raise">Raise</button><button type="button" class="plain" data-l="move:allin">All in</button>`
    }
    const yours = myTurn ? `<span class="your-turn">Your turn · ${Math.ceil(Math.max(0, round.deadline - data.now) / 1000)}s</span>` : ''
    html(this.$('liveMoves'), yours + moves)
    this.$('raiseTo').hidden = !(myTurn && table.game === 'poker')
    const turnKey = myTurn ? `${table.id}:${round.phase}:${round.max}:${round.pot}` : ''
    if (myTurn && table.game === 'poker' && this.turnKey !== turnKey) this.$('raiseTo').value = ((round.max + round.raise) / 10000).toFixed(2)
    this.turnKey = turnKey
    html(this.$('tableLog'), (table.log ?? []).map(line => `<li>${esc(line.text.replace(/^(\w+)/, id => (data.players.some(player => player.id === id) ? nameOf(id) : id)))}</li>`).join(''))
    const rank = seat?.rank
    this.$('hands').hidden = table.game !== 'poker'
    if (table.game === 'poker') html(this.$('hands'), HANDS.map((name, i) => [name, i]).reverse().map(([name, i]) => `<div class="hand-row ${rank === i ? 'now' : ''}"><b>${name}</b><span>${EXAMPLES[i].map(n => card(n)).join('')}</span></div>`).join(''))
    this.$('dealPanel').hidden = !admin
    if (admin) this.renderAdmin(table, data)
  }

  renderAdmin(table, data) {
    const { esc, nameOf, html, segments } = this.ctx
    this.$('seatCount').textContent = table.seats
    segments(this.$('dealerPick'), [['House', 'house'], ['Me', 'admin']], table.dealer, key => this.ctx.send(this.$('dealerPick'), 'table', { table: this.table, dealer: key }))
    html(this.$('favorPick'), [['No one', 'none'], ...table.seated.map(seat => [nameOf(seat.id), seat.id])].map(([label, key]) => `<button type="button" class="choice" data-l="favor:${key}" aria-pressed="${(table.favor ?? 'none') === key}">${esc(label)}</button>`).join(''))
    html(this.$('upcoming'), (table.stacked?.length ? table.stacked : table.upcoming ?? []).slice(0, 8).map(n => card(n)).join('') || '<span class="none">None</span>')
    if (!this.$('stacked').innerHTML) this.renderStack()
    const rig = data.rig ?? { all: null, users: {} }
    html(this.$('rigAll'), [['Win', 'win'], ['Lose', 'lose'], ['Off', 'off']].map(([label, key]) => `<button type="button" class="choice" data-l="rigAll:${key}" aria-pressed="${(rig.all ?? 'off') === key}">${label}</button>`).join(''))
    html(this.$('rigList'), Object.entries(rig.users ?? {}).map(([id, rule]) => `<div class="rig-row"><span>${esc(nameOf(id))}</span><b class="${rule.mode === 'win' ? 'up' : 'down'}">${rule.mode === 'win' ? 'Wins' : 'Loses'}${rule.left ? ` · ${rule.left} left` : ''}</b><button type="button" class="x" data-l="unrig:${id}" aria-label="Remove">×</button></div>`).join(''))
    const select = this.$('rigWho')
    const options = data.players.map(player => `<option value="${player.id}">${esc(player.name)}</option>`).join('')
    if (select.dataset.options !== options) {
      const keep = select.value
      select.innerHTML = options
      select.dataset.options = options
      if (keep) select.value = keep
    }
  }
}
