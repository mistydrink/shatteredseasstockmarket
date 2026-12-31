import { best, compare, deck, dealerTo, hand, handRank, HANDS } from './cards.js'
import { forced, peekRig } from './rig.js'
import { MarketError, bank, earn, totals, tied } from './engine.js'

export const MAX_SEATS = 6
export const TURN = 25000
export const BETTING = 15000
export const PAUSE = 5000
export const SMALL = 10000
export const BIG = 20000
export const BUY_MIN = { blackjack: 10000, poker: 200000 }
export const BUY_MAX = 1e11
const LOG = 30

const fail = message => {
  throw new MarketError(message)
}

const TABLES = [
  { id: 1, game: 'blackjack', name: 'Blackjack' },
  { id: 2, game: 'poker', name: 'Poker' }
]

export function tables(state) {
  state.tables ??= TABLES.map(table => ({ ...table, seats: 1, seated: [], queue: [], dealer: 'house', round: null, log: [] }))
  for (const table of state.tables) table.name = TABLES.find(item => item.id === table.id)?.name ?? table.name
  return state.tables
}

const find = (state, id) => tables(state).find(table => table.id === id) ?? fail('Pick a table')
const seatOf = (table, who) => table.seated.find(seat => seat.id === who)
const chip = n => `₪${(n / 10000).toFixed(2)}`
const note = (table, now, text) => {
  table.log = [{ t: now, text }, ...(table.log ?? [])].slice(0, LOG)
}

function buyIn(state, table, who, amount) {
  const user = state.users[who]
  if (!Number.isSafeInteger(amount) || amount < BUY_MIN[table.game] || amount > BUY_MAX) fail(`Buy in for at least ₪${BUY_MIN[table.game] / 10000}`)
  if (amount > totals(state, user).free) fail(tied(state, user, amount))
  user.cash -= amount
  const late = Boolean(table.round) && !(table.game === 'blackjack' && table.round.phase === 'betting')
  table.seated.push({ id: who, chips: amount, bought: amount, waiting: late, ...(table.game === 'blackjack' && { bet: 0, cards: [], done: false, result: null }) })
}

function fill(state, table, now) {
  while (table.seated.length < table.seats && table.queue.length) {
    const next = table.queue.shift()
    const user = state.users[next.id]
    if (!user || next.amount > totals(state, user).free) {
      note(table, now, `${next.id} left the queue without enough cash`)
      continue
    }
    buyIn(state, table, next.id, next.amount)
    note(table, now, `${next.id} sat down`)
  }
}

export function sit(state, who, { table: id, amount }, now) {
  const table = find(state, id)
  if (seatOf(table, who) || table.queue.some(entry => entry.id === who)) fail('You are already at this table')
  if (tables(state).some(other => other !== table && (seatOf(other, who) || other.queue.some(entry => entry.id === who)))) fail('Leave your other table first')
  if (!Number.isSafeInteger(amount) || amount < BUY_MIN[table.game] || amount > BUY_MAX) fail(`Buy in for at least ₪${BUY_MIN[table.game] / 10000}`)
  if (amount > totals(state, state.users[who]).free) fail(tied(state, state.users[who], amount))
  if (table.seated.length < table.seats) {
    buyIn(state, table, who, amount)
    note(table, now, `${who} sat down`)
  } else {
    table.queue.push({ id: who, amount, t: now })
  }
  start(state, table, now)
}

function cashOut(state, table, seat, now) {
  const user = state.users[seat.id]
  user.cash += seat.chips
  earn(user, 'casino', seat.chips - seat.bought, now)
  table.seated.splice(table.seated.indexOf(seat), 1)
}

export function leave(state, who, { table: id }, now) {
  const table = find(state, id)
  const queued = table.queue.findIndex(entry => entry.id === who)
  if (queued >= 0) {
    table.queue.splice(queued, 1)
    return
  }
  const seat = seatOf(table, who) ?? fail('You are not at this table')
  if (table.round && table.game === 'poker' && table.round.players?.includes(who) && !seat.folded) fold(state, table, seat, now)
  if (table.round && table.game === 'blackjack') seat.bet = 0
  cashOut(state, table, seat, now)
  note(table, now, `${who} left`)
  fill(state, table, now)
  if (table.round?.players) table.round.players = table.round.players.filter(id => id !== who)
  if (table.game === 'poker' && table.round) advancePoker(state, table, now)
  if (table.game === 'blackjack' && table.round?.phase === 'playing') nextBlackjack(state, table, now)
}

export function configure(state, { table: id, seats, dealer }, now) {
  const table = find(state, id)
  if (seats !== undefined) {
    if (!Number.isInteger(seats) || seats < 1 || seats > MAX_SEATS) fail(`Pick 1 to ${MAX_SEATS} seats`)
    if (seats < table.seated.length) fail('Wait until people leave before removing seats')
    table.seats = seats
    fill(state, table, now)
  }
  if (dealer !== undefined) {
    if (!['house', 'admin'].includes(dealer)) fail('Pick who deals')
    table.dealer = dealer
  }
  if (table.game === 'poker' && dealer !== undefined) table.favor = null
  start(state, table, now)
}

export function stack(state, { table: id, cards }) {
  const table = find(state, id)
  if (!Array.isArray(cards) || cards.length > 20 || !cards.every(card => Number.isInteger(card) && card >= 0 && card < 52)) fail('Pick up to 20 cards')
  table.stacked = cards
}

export function favor(state, { table: id, who }) {
  const table = find(state, id)
  if (who !== null && !seatOf(table, who)) fail('Pick someone at the table')
  table.favor = who
}

function draw(table, round) {
  if (table.stacked?.length) return table.stacked.shift()
  if (!round.deck.length) round.deck = deck(table.game === 'blackjack' ? 6 : 1)
  return round.deck.pop()
}

function start(state, table, now) {
  if (table.round) return
  fill(state, table, now)
  for (const seat of table.seated) seat.waiting = false
  if (table.game === 'blackjack' && table.seated.length) {
    table.round = { phase: 'betting', deadline: now + BETTING, deck: deck(6), d: [] }
    for (const seat of table.seated) Object.assign(seat, { bet: 0, cards: [], done: false, result: null, doubled: false })
  }
  if (table.game === 'poker' && table.seated.filter(seat => seat.chips >= BIG).length >= 2) dealPoker(state, table, now)
}

export function bet(state, who, { table: id, amount }, now) {
  const table = find(state, id)
  if (table.game !== 'blackjack') fail('This table has no bets to place')
  const seat = seatOf(table, who) ?? fail('Sit down first')
  if (table.round?.phase !== 'betting') fail('Wait for the next hand')
  if (seat.bet) fail('You already bet this hand')
  if (!Number.isSafeInteger(amount) || amount < 1000 || amount > seat.chips) fail('Bet what you have in chips')
  if (amount > Math.floor(bank(state).cash / 100)) fail('That bet is bigger than the house allows')
  seat.chips -= amount
  seat.bet = amount
  bank(state).cash += amount
  note(table, now, `${who} bet ${chip(amount)}`)
  if (table.seated.every(item => item.bet || item.waiting)) dealBlackjack(state, table, now)
}

function dealBlackjack(state, table, now) {
  const round = table.round
  const players = table.seated.filter(seat => seat.bet)
  if (!players.length) {
    table.round = null
    return start(state, table, now)
  }
  round.players = players.map(seat => seat.id)
  for (const seat of players) {
    seat.force = table.favor === seat.id ? 'win' : forced(state, seat.id)
    seat.cards = [draw(table, round)]
  }
  round.d = [draw(table, round)]
  for (const seat of players) seat.cards.push(draw(table, round))
  round.d.push(draw(table, round))
  for (const seat of players) {
    if (seat.force === 'lose') while (hand(seat.cards).value === 21) seat.cards[1] = draw(table, round)
  }
  if (players.some(seat => seat.force === 'win')) while (hand(round.d).value === 21) round.d[1] = draw(table, round)
  round.phase = 'playing'
  round.turn = 0
  if (hand(round.d).value === 21) return settleBlackjack(state, table, now)
  for (const seat of players) if (hand(seat.cards).value === 21) seat.done = true
  nextBlackjack(state, table, now)
}

function nextBlackjack(state, table, now) {
  const round = table.round
  if (!round || round.phase !== 'playing') return
  const players = round.players.map(id => seatOf(table, id)).filter(Boolean)
  const next = players.find(seat => !seat.done)
  if (!next) return settleBlackjack(state, table, now)
  round.turn = next.id
  round.deadline = now + TURN
}

export function act(state, who, { table: id, move }, now) {
  const table = find(state, id)
  if (table.game === 'poker') return actPoker(state, table, who, move, now)
  const round = table.round
  if (round?.phase !== 'playing' || round.turn !== who) fail('It is not your turn')
  const seat = seatOf(table, who)
  if (move === 'hit') {
    const safe = seat.force === 'win' ? round.deck.findLastIndex(card => hand([...seat.cards, card]).value <= 21) : -1
    seat.cards.push(safe >= 0 && !table.stacked?.length ? round.deck.splice(safe, 1)[0] : draw(table, round))
    if (hand(seat.cards).value >= 21) seat.done = true
    note(table, now, `${who} hit`)
  } else if (move === 'stand') {
    seat.done = true
    note(table, now, `${who} stood`)
  } else if (move === 'double') {
    if (seat.cards.length !== 2) fail('You can only double on your first two cards')
    if (seat.chips < seat.bet) fail('Not enough chips to double')
    seat.chips -= seat.bet
    bank(state).cash += seat.bet
    seat.bet *= 2
    seat.doubled = true
    seat.cards.push(draw(table, round))
    seat.done = true
    note(table, now, `${who} doubled`)
  } else fail('Pick hit, stand or double')
  nextBlackjack(state, table, now)
}

function settleBlackjack(state, table, now) {
  const round = table.round
  const players = round.players.map(id => seatOf(table, id)).filter(Boolean)
  const live = players.filter(seat => hand(seat.cards).value <= 21)
  const favored = live.find(seat => seat.force === 'win')
  const doomed = live.filter(seat => seat.force === 'lose')
  if (favored || doomed.length) {
    const target = favored ? hand(favored.cards).value : Math.max(...doomed.map(seat => hand(seat.cards).value))
    const rigged = dealerTo([round.d[0]], value => (favored ? value > 21 || value < target : value <= 21 && value > target))
    if (rigged) round.d = rigged
  } else if (live.length) {
    while (!(hand(round.d).value > 17 || (hand(round.d).value === 17 && !hand(round.d).soft))) round.d.push(draw(table, round))
  }
  const dealer = hand(round.d)
  const dealerNatural = dealer.value === 21 && round.d.length === 2
  const house = bank(state)
  for (const seat of players) {
    const mine = hand(seat.cards)
    const natural = mine.value === 21 && seat.cards.length === 2 && !seat.doubled
    let mult = 0
    let result = 'lose'
    if (mine.value > 21) result = 'bust'
    else if (natural && dealerNatural) { mult = 10000; result = 'push' }
    else if (natural) { mult = 22000; result = 'blackjack' }
    else if (dealerNatural) result = 'lose'
    else if (dealer.value > 21 || mine.value > dealer.value) { mult = 20000; result = 'win' }
    else if (mine.value === dealer.value) { mult = 10000; result = 'push' }
    const pay = Math.min(Math.floor(seat.bet * mult / 10000), house.cash)
    house.cash -= pay
    seat.chips += pay
    seat.result = { outcome: result, pay, bet: seat.bet }
    state.feed = [{ t: now, who: seat.id, game: 'blackjack', bet: seat.bet, mult, pay }, ...(state.feed ?? [])].slice(0, 30)
    delete seat.force
  }
  if (table.favor && players.some(seat => seat.id === table.favor)) table.favor = null
  round.phase = 'done'
  round.turn = null
  round.deadline = now + PAUSE
}

function dealPoker(state, table, now) {
  const players = table.seated.filter(seat => seat.chips >= BIG && !seat.waiting)
  if (players.length < 2) return
  const button = ((table.button ?? -1) + 1) % players.length
  table.button = button
  const order = [...players.slice(button + 1), ...players.slice(0, button + 1)]
  const round = { phase: 'preflop', deck: deck(1), board: [], future: [], pot: 0, max: 0, players: order.map(seat => seat.id), acted: [] }
  table.round = round
  for (const seat of table.seated) Object.assign(seat, { hole: [], folded: false, street: 0, put: 0, allin: false, result: null, shown: null, last: null })
  for (let i = 0; i < 2; i++) for (const seat of order) seat.hole.push(draw(table, round))
  for (let i = 0; i < 5; i++) round.future.push(draw(table, round))
  rigPoker(state, table, order)
  const sb = order.length === 2 ? order[order.length - 1] : order[0]
  const bb = order.length === 2 ? order[0] : order[1]
  Object.assign(round, { button: order[order.length - 1].id, sb: sb.id, bb: bb.id })
  blind(round, sb, SMALL)
  blind(round, bb, BIG)
  round.max = BIG
  round.raise = BIG
  const first = order.length === 2 ? order.indexOf(sb) : 2 % order.length
  round.turn = order[first].id
  round.deadline = now + TURN
  note(table, now, 'New hand')
}

function blind(round, seat, amount) {
  const paid = Math.min(seat.chips, amount)
  seat.chips -= paid
  seat.street += paid
  seat.put += paid
  round.pot += paid
  if (!seat.chips) seat.allin = true
}

function rigPoker(state, table, order) {
  const round = table.round
  const score = seat => best([...seat.hole, ...round.future])
  const want = order.find(seat => seat.id === table.favor) ?? order.find(seat => forced(state, seat.id) === 'win')
  const losers = order.filter(seat => seat !== want && peekRig(state, seat.id) === 'lose')
  const winner = () => order.reduce((top, seat) => (compare(score(seat), score(top)) > 0 ? seat : top))
  if (want) {
    const top = winner()
    if (top !== want) [want.hole, top.hole] = [top.hole, want.hole]
  }
  for (const seat of losers) {
    const top = winner()
    if (top === seat && order.length > 1) {
      const other = order.filter(item => item !== seat && item !== want).sort((a, b) => compare(score(a), score(b)))[0]
      if (other) [seat.hole, other.hole] = [other.hole, seat.hole]
    }
  }
}

const active = (table, round) => round.players.map(id => seatOf(table, id)).filter(seat => seat && !seat.folded)

function fold(state, table, seat, now, late) {
  seat.folded = true
  seat.last = 'Fold'
  note(table, now, `${seat.id} folded${late ? ' (timed out)' : ''}`)
}

function actPoker(state, table, who, move, now, late) {
  const round = table.round
  if (!round || round.phase === 'done' || round.turn !== who) fail('It is not your turn')
  const seat = seatOf(table, who)
  const owe = round.max - seat.street
  const tag = late ? ' (timed out)' : ''
  if (move === 'fold') fold(state, table, seat, now, late)
  else if (move === 'check') {
    if (owe > 0) fail('You have to call or fold')
    seat.last = 'Check'
    note(table, now, `${who} checked${tag}`)
  } else if (move === 'call') {
    const paid = Math.min(owe, seat.chips)
    seat.chips -= paid
    seat.street += paid
    seat.put += paid
    round.pot += paid
    if (!seat.chips) seat.allin = true
    seat.last = owe > 0 ? `Call ${chip(paid)}` : 'Check'
    note(table, now, owe > 0 ? `${who} called ${chip(paid)}` : `${who} checked`)
  } else if (move?.raise !== undefined || move === 'allin') {
    const target = move === 'allin' ? seat.street + seat.chips : move.raise
    if (!Number.isSafeInteger(target) || target <= round.max) fail('Raise above the current bet')
    const add = target - seat.street
    if (add > seat.chips) fail('Not enough chips')
    if (target - round.max < round.raise && add < seat.chips) fail(`Raise by at least ₪${round.raise / 10000}`)
    round.raise = Math.max(round.raise, target - round.max)
    round.max = target
    seat.chips -= add
    seat.street = target
    seat.put += add
    round.pot += add
    if (!seat.chips) seat.allin = true
    seat.last = seat.allin ? 'All in' : `Raise to ${chip(target)}`
    note(table, now, seat.allin ? `${who} went all in for ${chip(target)}` : `${who} raised to ${chip(target)}`)
    round.acted = []
  } else fail('Pick fold, check, call or raise')
  round.acted.push(who)
  advancePoker(state, table, now)
}

function advancePoker(state, table, now) {
  const round = table.round
  if (!round || round.phase === 'done') return
  const live = active(table, round)
  if (live.length <= 1) return showdown(state, table, now)
  const movers = live.filter(seat => !seat.allin)
  const settled = movers.every(seat => round.acted.includes(seat.id) && seat.street === round.max)
  if (!settled && movers.length) {
    const order = round.players
    const at = order.indexOf(round.turn)
    for (let i = 1; i <= order.length; i++) {
      const id = order[(at + i) % order.length]
      const seat = seatOf(table, id)
      if (seat && !seat.folded && !seat.allin && (!round.acted.includes(id) || seat.street < round.max)) {
        round.turn = id
        round.deadline = now + TURN
        return
      }
    }
  }
  for (const seat of table.seated) {
    seat.street = 0
    if (!seat.folded && !seat.allin) seat.last = null
  }
  round.max = 0
  round.raise = BIG
  round.acted = []
  const next = { preflop: 'flop', flop: 'turn', turn: 'river', river: 'showdown' }[round.phase]
  round.phase = next
  round.board = round.future.slice(0, { flop: 3, turn: 4, river: 5, showdown: 5 }[next])
  if (next === 'showdown' || live.filter(seat => !seat.allin).length <= 1) {
    round.board = round.future.slice(0, 5)
    return showdown(state, table, now)
  }
  const first = round.players.map(id => seatOf(table, id)).find(seat => seat && !seat.folded && !seat.allin)
  round.turn = first.id
  round.deadline = now + TURN
}

function showdown(state, table, now) {
  const round = table.round
  const everyone = round.players.map(id => seatOf(table, id)).filter(Boolean)
  const live = everyone.filter(seat => !seat.folded)
  if (live.length === 1) {
    live[0].chips += round.pot
    live[0].result = { won: round.pot }
    note(table, now, `${live[0].id} won ₪${(round.pot / 10000).toFixed(2)}`)
  } else {
    round.board = round.future.slice(0, 5)
    const scores = new Map(live.map(seat => [seat.id, best([...seat.hole, ...round.board])]))
    for (const seat of live) seat.shown = { hole: seat.hole, name: HANDS[scores.get(seat.id)[0]] }
    const levels = [...new Set(everyone.map(seat => seat.put).filter(Boolean))].sort((a, b) => a - b)
    let floor = 0
    for (const level of levels) {
      const pot = everyone.reduce((sum, seat) => sum + Math.max(0, Math.min(seat.put, level) - floor), 0)
      const eligible = live.filter(seat => seat.put >= level)
      if (pot && eligible.length) {
        const top = eligible.reduce((a, b) => (compare(scores.get(b.id), scores.get(a.id)) > 0 ? b : a))
        const winners = eligible.filter(seat => compare(scores.get(seat.id), scores.get(top.id)) === 0)
        winners.forEach((seat, i) => {
          const share = Math.floor(pot / winners.length) + (i === 0 ? pot % winners.length : 0)
          seat.chips += share
          seat.result = { won: (seat.result?.won ?? 0) + share }
        })
      }
      floor = level
    }
    const champ = live.filter(seat => seat.result?.won).map(seat => `${seat.id} won ₪${(seat.result.won / 10000).toFixed(2)} with ${seat.shown.name.toLowerCase()}`)
    for (const line of champ) note(table, now, line)
  }
  if (table.favor && everyone.some(seat => seat.id === table.favor)) table.favor = null
  round.phase = 'done'
  round.turn = null
  round.deadline = now + PAUSE
}

export const tableDue = (state, now) => (state.tables ?? []).some(table => table.round?.deadline && table.round.deadline <= now)

export function tableTick(state, now) {
  for (const table of state.tables ?? []) {
    let guard = 0
    while (table.round?.deadline && table.round.deadline <= now && guard++ < 20) {
      const round = table.round
      if (round.phase === 'done') {
        for (const seat of table.seated) if (table.game === 'blackjack') Object.assign(seat, { bet: 0, cards: [], done: false, result: null })
        table.round = null
        for (const seat of [...table.seated]) if (seat.chips < (table.game === 'poker' ? BIG : 1000)) {
          cashOut(state, table, seat, now)
          note(table, now, `${seat.id} ran out of chips`)
        }
        start(state, table, now)
      } else if (table.game === 'blackjack' && round.phase === 'betting') {
        dealBlackjack(state, table, now)
      } else if (table.game === 'blackjack' && round.phase === 'playing') {
        const seat = seatOf(table, round.turn)
        if (seat) {
          seat.done = true
          note(table, now, `${seat.id} stood (timed out)`)
        }
        nextBlackjack(state, table, now)
      } else if (table.game === 'poker') {
        const seat = seatOf(table, round.turn)
        if (!seat) {
          round.deadline = now + TURN
          advancePoker(state, table, now)
          continue
        }
        actPoker(state, table, round.turn, seat.street >= round.max ? 'check' : 'fold', now, true)
      } else break
    }
  }
}

export function tableView(state, who, admin) {
  return tables(state).map(table => {
    const round = table.round
    const revealDealer = admin || !round || round.phase !== 'playing'
    return {
      id: table.id,
      game: table.game,
      name: table.name,
      seats: table.seats,
      dealer: table.dealer,
      queue: table.queue.map(entry => entry.id),
      log: table.log ?? [],
      ...(admin && { favor: table.favor ?? null, stacked: table.stacked ?? [], upcoming: round?.deck?.slice(-8).reverse() ?? [] }),
      seated: table.seated.map(seat => {
        const mine = seat.id === who
        const out = { id: seat.id, chips: seat.chips, waiting: seat.waiting }
        if (table.game === 'blackjack') Object.assign(out, { bet: seat.bet ?? 0, cards: seat.cards ?? [], done: seat.done, result: seat.result ?? null, value: seat.cards?.length ? hand(seat.cards).value : 0 })
        if (table.game === 'poker' && mine && seat.hole?.length && !seat.folded) out.rank = handRank([...seat.hole, ...(round?.board ?? [])])
        if (table.game === 'poker') Object.assign(out, { last: seat.last ?? null, folded: seat.folded, allin: seat.allin, street: seat.street ?? 0, result: seat.result ?? null, hole: mine || admin || seat.shown ? seat.hole ?? [] : (seat.hole ?? []).map(() => -1), name: seat.shown?.name ?? null })
        return out
      }),
      round: round && {
        phase: round.phase,
        turn: round.turn ?? null,
        deadline: round.deadline ?? null,
        ...(table.game === 'blackjack' && { d: revealDealer ? round.d : round.d.map((card, i) => (i === 1 ? -1 : card)), dealerValue: revealDealer && round.d.length ? hand(round.d).value : null }),
        ...(table.game === 'poker' && { board: round.board, pot: round.pot, max: round.max, raise: round.raise, players: round.players, button: round.button ?? null, sb: round.sb ?? null, bb: round.bb ?? null, ...(admin && { future: round.future }) })
      }
    }
  })
}
